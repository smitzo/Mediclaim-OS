from __future__ import annotations
import logging
import hmac
import secrets
from typing import Literal, get_args

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, UploadFile, Request, Response
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.core.schemas import (
    ClaimBatchSubmitResponse,
    ClaimJob,
    ClaimJobSubmitResponse,
    ClaimResponse,
    ClaimReview,
    ClaimReviewUpdate,
    AuthRegisterRequest,
    AuthSession,
    AuthSigninRequest,
    AuthMemberRequest,
    JobStatus,
)
from app.services.processor import process_claim_pdf
from app.services.auth import auth_store
from app.services.storage import storage
from app.services.attempts import AttemptService
from app.services.documents import DocumentMissing
from app.utils.pdf_utils import get_page_count
from app.workers.dispatcher import wake
from app.workers.tasks import process_claim_job

logger = logging.getLogger(__name__)

SESSION_COOKIE = "claimops_session"
CSRF_COOKIE = "claimops_csrf"
READ_METHODS = {"GET", "HEAD", "OPTIONS"}
ClaimState = Literal["queued", "processing", "needs_review", "succeeded", "partial", "failed"]


def _same(left: str, right: str) -> bool:
    """Constant-time comparison that also accepts non-ASCII header bytes."""
    return hmac.compare_digest(left.encode("utf-8", "surrogatepass"), right.encode("utf-8", "surrogatepass"))


def _client_addresses(request: Request) -> tuple[str, str]:
    """The address the client claims (first X-Forwarded-For entry behind a trusted proxy), and the
    one the nearest proxy saw. Only the second cannot be forged by a direct caller."""
    address = request.client.host if request.client else "unknown"
    forwarded = request.headers.get("x-forwarded-for", "")
    return address, forwarded.rsplit(",", 1)[-1].strip() or address


async def _csrf_guard(request: Request) -> None:
    if request.method in READ_METHODS:
        return
    origin = request.headers.get("origin")
    allowed = {v.strip() for v in settings.allowed_origins.split(",")}
    if origin and origin not in allowed:
        raise HTTPException(status_code=403, detail="Request origin is not allowed.")
    cookie = request.cookies.get(CSRF_COOKIE, "")
    header = request.headers.get("X-CSRF-Token", "")
    if not cookie or not header or not _same(cookie, header):
        raise HTTPException(status_code=403, detail="Valid CSRF protection is required.")


router = APIRouter(dependencies=[Depends(_csrf_guard)])


def _session_response(response: Response, session: AuthSession) -> AuthSession:
    for key, value in ((SESSION_COOKIE, session.token), (CSRF_COOKIE, session.csrf_token)):
        response.set_cookie(key, value, max_age=settings.auth_token_ttl_seconds,
                            httponly=True, secure=settings.auth_cookie_secure, samesite="lax", path="/")
    response.headers["Cache-Control"] = "no-store"
    return session


@router.get("/auth/csrf", tags=["Auth"])
async def csrf(request: Request, response: Response):
    token = request.cookies.get(CSRF_COOKIE) or secrets.token_urlsafe(32)
    response.set_cookie(CSRF_COOKIE, token, httponly=True, secure=settings.auth_cookie_secure, samesite="lax")
    response.headers["Cache-Control"] = "no-store"
    return {"csrf_token": token}


@router.post("/auth/register-company", response_model=AuthSession, tags=["Auth"])
def register_company(payload: AuthRegisterRequest, request: Request, response: Response) -> AuthSession:
    address, network = _client_addresses(request)
    auth_store.limit_auth(address, payload.username, network)
    return _session_response(response, auth_store.register(payload.company_name, payload.username, payload.password))


@router.post("/auth/sign-in", response_model=AuthSession, tags=["Auth"])
def sign_in(payload: AuthSigninRequest, request: Request, response: Response) -> AuthSession:
    address, network = _client_addresses(request)
    auth_store.limit_auth(address, payload.username, network)
    session = auth_store.signin(payload.username, payload.password)
    auth_store.forgive_auth(address, payload.username, network)
    return _session_response(response, session)


@router.post("/auth/sign-out", tags=["Auth"])
def sign_out(request: Request, response: Response) -> dict[str, str]:
    token = request.cookies.get(SESSION_COOKIE)
    if token and not auth_store.verify_csrf(token, request.headers.get("X-CSRF-Token", "")):
        raise HTTPException(status_code=403, detail="Invalid session CSRF token.")
    auth_store.signout(token)
    response.delete_cookie(SESSION_COOKIE, secure=settings.auth_cookie_secure, httponly=True, samesite="lax")
    response.delete_cookie(CSRF_COOKIE, secure=settings.auth_cookie_secure, httponly=True, samesite="lax")
    return {"status": "signed_out"}


def _current_session(
    request: Request,
    tenant_id: str | None = Header(default=None, alias="X-Tenant-ID"),
) -> AuthSession:
    token = request.cookies.get(SESSION_COOKIE)
    session = auth_store.authenticate(token)
    csrf = request.cookies.get(CSRF_COOKIE, "")
    if request.method not in READ_METHODS:
        if not auth_store.verify_csrf(token, csrf):
            raise HTTPException(status_code=403, detail="Invalid session CSRF token.")
        if session.demo:
            raise HTTPException(status_code=403, detail="The sample workspace is read-only. Create a company account to process your own claims.")
    if tenant_id is not None and tenant_id.strip() != session.tenant_id:
        raise HTTPException(status_code=403, detail="Tenant header conflicts with the authenticated session.")
    return session.model_copy(update={"csrf_token": csrf})


def require_role(*allowed: str):
    def authorized(session: AuthSession = Depends(_current_session)) -> AuthSession:
        if session.role not in allowed:
            raise HTTPException(status_code=403, detail="Your role does not permit this operation.")
        return session
    return authorized


_upload_session = require_role("uploader", "administrator")
_review_session = require_role("reviewer", "administrator")


@router.post("/auth/users", tags=["Auth"])
def create_member(payload: AuthMemberRequest, session: AuthSession = Depends(require_role("administrator"))):
    return auth_store.add_member(session, payload.username, payload.password, payload.role)


@router.get("/me", response_model=AuthSession, tags=["Auth"])
def me(session: AuthSession = Depends(_current_session)) -> AuthSession:
    return session


@router.post(
    "/process",
    response_model=ClaimResponse,
    summary="Process a medical insurance claim PDF",
    tags=["Claims"],
)
async def process_claim(
    claim_id: str = Form(..., description="Unique claim identifier"),
    file: UploadFile = File(..., description="Multi-page PDF claim document"),
    session: AuthSession = Depends(_upload_session),
) -> JSONResponse:
    """
    Upload a multi-page PDF insurance claim and receive structured extracted data.

    The pipeline:
    1. Segregator classifies every page into one of 9 document types.
    2. Three specialist agents extract data in parallel from their assigned pages.
    3. Aggregator combines all results into a single JSON response.
    """
    pdf_bytes, page_count = await _validated_pdf(file)
    # The whole pipeline is blocking (model calls take seconds to minutes): keep it off the event loop.
    response = await run_in_threadpool(_process_now, claim_id, file.filename, pdf_bytes, page_count, session.tenant_id)
    return JSONResponse(content=response.model_dump(mode="json"))


def _process_now(claim_id: str, filename: str, pdf_bytes: bytes, page_count: int, tenant_id: str) -> ClaimResponse:
    job = storage.create_job(claim_id, filename, pdf_bytes, page_count, tenant_id, enqueue=False)
    attempts = AttemptService(storage)
    attempt = attempts.acquire(job.job_id)
    try:
        with attempts.keep_alive(attempt["fence"]):
            response = process_claim_pdf(claim_id, pdf_bytes)
            if not attempts.complete(attempt["fence"], response):
                raise HTTPException(status_code=409, detail="Processing ownership changed.")
    except HTTPException: raise
    except Exception:
        attempts.fail(attempt["fence"])
        raise HTTPException(status_code=500, detail="Claim processing failed.")
    return response


@router.post(
    "/claims",
    response_model=ClaimJobSubmitResponse,
    status_code=202,
    summary="Submit one claim PDF for background processing",
    tags=["Claims"],
)
async def submit_claim_job(
    claim_id: str = Form(..., description="Business claim identifier"),
    file: UploadFile = File(..., description="PDF claim document"),
    session: AuthSession = Depends(_upload_session),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> ClaimJobSubmitResponse:
    pdf_bytes, page_count = await _validated_pdf(file)
    job = await run_in_threadpool(_store_and_enqueue, claim_id, file.filename, pdf_bytes, page_count, session.tenant_id, idempotency_key)
    return ClaimJobSubmitResponse(job=job)


@router.post(
    "/claims/batch",
    response_model=ClaimBatchSubmitResponse,
    status_code=202,
    summary="Submit many claim PDFs for background processing",
    tags=["Claims"],
)
async def submit_claim_batch(
    files: list[UploadFile] = File(..., description="One or more PDF claim documents"),
    claim_ids: list[str] | None = Form(None, description="Optional claim IDs matching upload order"),
    session: AuthSession = Depends(_upload_session),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> ClaimBatchSubmitResponse:
    if len(files) > settings.max_batch_files:
        raise HTTPException(status_code=413, detail="Batch contains too many files.")
    if sum(file.size or 0 for file in files) > settings.max_batch_bytes:
        raise HTTPException(status_code=413, detail="Batch exceeds the configured total size limit.")
    jobs: list[ClaimJob] = []
    rejected: list[dict[str, str]] = []

    for index, upload in enumerate(files):
        claim_id = _claim_id_for_upload(upload, index, claim_ids)
        try:
            pdf_bytes, page_count = await _validated_pdf(upload)
            job = await run_in_threadpool(_store_and_enqueue, claim_id, upload.filename, pdf_bytes, page_count,
                                          session.tenant_id, f"{idempotency_key}:{index}" if idempotency_key else None)
            jobs.append(job)
        except HTTPException as exc:
            if exc.status_code == 409: raise
            rejected.append({
                "filename": upload.filename or f"file-{index}",
                "reason": str(exc.detail),
            })
        except Exception as exc:
            logger.error("Batch submission failed")
            rejected.append({
                "filename": upload.filename or f"file-{index}",
                "reason": "Unable to store this upload.",
            })

    if not jobs and rejected:
        logger.warning("Batch rejected all %d upload(s)", len(rejected))
    return ClaimBatchSubmitResponse(jobs=jobs, rejected=rejected)


@router.get("/limits", tags=["Claims"], summary="Upload limits, so a client can check files before sending them")
def upload_limits() -> dict[str, int]:
    return {"max_upload_bytes": settings.max_upload_bytes, "max_pdf_pages": settings.max_pdf_pages, "max_batch_files": settings.max_batch_files}


@router.get("/claims/summary", tags=["Claims"], summary="Count claims by state")
def claim_summary(session: AuthSession = Depends(_current_session)) -> dict:
    counts = storage.state_counts(session.tenant_id)
    return {"total": sum(counts.values()), "states": {state: counts.get(state, 0) for state in get_args(ClaimState)}}


@router.get("/claims/overview", tags=["Claims"], summary="Claims received per day, why claims need review, and the oldest ones waiting")
def claim_overview(timezone: str = Query(default="UTC", max_length=64), session: AuthSession = Depends(_current_session)) -> dict:
    return storage.overview(session.tenant_id, timezone)


@router.get(
    "/claims",
    response_model=list[ClaimJob],
    summary="List claims, newest first; X-Total-Count holds the number that match",
    tags=["Claims"],
)
def list_claim_jobs(
    response: Response,
    limit: int = 100,
    offset: int = 0,
    status: JobStatus | None = None,
    q: str | None = None,
    review_required: bool | None = None,
    state: list[ClaimState] | None = Query(default=None, description="Any of these states; needs_review is a succeeded claim with open findings"),
    session: AuthSession = Depends(_current_session),
) -> list[ClaimJob]:
    bounded_limit = max(1, min(limit, 500))
    bounded_offset = max(0, min(offset, 1_000_000))
    found, total = storage.find_jobs(
        limit=bounded_limit,
        tenant_id=session.tenant_id,
        status=status,
        query=q,
        offset=bounded_offset,
        review_required=review_required,
        states=state,
    )
    response.headers["X-Total-Count"] = str(total)
    return found


@router.get(
    "/claims/{job_id}",
    response_model=ClaimJob,
    summary="Get claim job status",
    tags=["Claims"],
)
def get_claim_job(job_id: str, session: AuthSession = Depends(_current_session)) -> ClaimJob:
    return storage.get_job(job_id, session.tenant_id)


@router.delete("/claims/{job_id}", tags=["Claims"])
def delete_claim_job(job_id: str, session: AuthSession = Depends(require_role("administrator"))):
    from app.services.lifecycle import delete_claim
    return delete_claim(storage, job_id, session.tenant_id, session.username)


@router.get("/claims/{job_id}/document", tags=["Claims"])
def get_claim_document(job_id: str, session: AuthSession = Depends(_current_session)):
    try: content = storage.read_pdf(job_id, session.tenant_id)
    except DocumentMissing: raise HTTPException(status_code=410, detail="The PDF is no longer stored. The extracted data is still available.")
    return Response(content, media_type="application/pdf", headers={"Cache-Control": "no-store", "Content-Disposition": 'inline; filename="claim.pdf"', "X-Content-Type-Options": "nosniff"})


@router.get(
    "/claims/{job_id}/result",
    response_model=ClaimResponse,
    summary="Get a completed claim extraction result",
    tags=["Claims"],
)
def get_claim_result(job_id: str, session: AuthSession = Depends(_current_session)) -> ClaimResponse:
    return storage.get_result(job_id, session.tenant_id)


@router.get(
    "/claims/{job_id}/review",
    response_model=ClaimReview,
    summary="Get the human review state for a claim",
    tags=["Claims"],
)
def get_claim_review(job_id: str, session: AuthSession = Depends(_current_session)) -> ClaimReview:
    return storage.get_review(job_id, session.tenant_id)


@router.put(
    "/claims/{job_id}/review",
    response_model=ClaimReview,
    summary="Save the human review state for a claim",
    tags=["Claims"],
)
def save_claim_review(
    job_id: str,
    payload: ClaimReviewUpdate,
    session: AuthSession = Depends(_review_session),
) -> ClaimReview:
    return storage.save_review(job_id, session.tenant_id, payload.model_copy(update={"reviewer": session.username}))


@router.post(
    "/claims/{job_id}/retry",
    response_model=ClaimJob,
    status_code=202,
    summary="Retry a failed or partial claim job",
    tags=["Claims"],
)
def retry_claim_job(job_id: str, session: AuthSession = Depends(_upload_session)) -> ClaimJob:
    job = storage.retry_job(job_id, session.tenant_id)
    _enqueue_job(job)
    return job


async def _validated_pdf(file: UploadFile) -> tuple[bytes, int]:
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted.")
    if len(file.filename) > 180:
        raise HTTPException(status_code=400, detail="Uploaded filename is too long.")

    pdf_bytes = await file.read(settings.max_upload_bytes + 1)
    if not pdf_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if not pdf_bytes.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="Uploaded file does not look like a PDF.")
    if len(pdf_bytes) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Uploaded PDF exceeds the configured size limit.")

    try:
        page_count = await run_in_threadpool(get_page_count, pdf_bytes)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Uploaded file is not a valid supported PDF.") from exc

    if page_count > settings.max_pdf_pages:
        raise HTTPException(
            status_code=413,
            detail=f"PDF has {page_count} pages; maximum allowed is {settings.max_pdf_pages}.",
        )
    return pdf_bytes, page_count


def _store_and_enqueue(claim_id, filename, pdf_bytes, page_count, tenant_id, idempotency_key) -> ClaimJob:
    job = storage.create_job(claim_id, filename, pdf_bytes, page_count, tenant_id, idempotency_key)
    _enqueue_job(job)
    return job


def _enqueue_job(job: ClaimJob) -> None:
    # The durable outbox owns delivery; broker failure must not lose the accepted job.
    storage.dispatch_outbox(process_claim_job.delay, job_id=job.job_id)
    wake()


def _claim_id_for_upload(upload: UploadFile, index: int, claim_ids: list[str] | None) -> str:
    if claim_ids and index < len(claim_ids) and claim_ids[index].strip():
        return claim_ids[index].strip()
    stem = (upload.filename or f"claim-{index + 1}").rsplit(".", 1)[0]
    return stem or f"claim-{index + 1}"
