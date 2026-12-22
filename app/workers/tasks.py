"""Background execution with atomic leases and fenced result writes."""
import logging
import httpx
from celery.signals import worker_init
from sqlalchemy.exc import InterfaceError, OperationalError
from app.services.documents import DocumentMissing
from app.services.processor import process_claim_pdf
from app.services.storage import storage
from app.services.attempts import AttemptService
from app.workers.celery_app import celery_app

logger = logging.getLogger(__name__)
TRANSIENT = (TimeoutError, ConnectionError, httpx.TimeoutException, httpx.NetworkError, OperationalError, InterfaceError)


@worker_init.connect
def load_pipeline(**_):
    """Load the pipeline before the worker forks: its processes then share that memory and start fast."""
    import app.core.graph  # noqa: F401


@celery_app.task(name="claims.process", bind=True, autoretry_for=(), max_retries=0)
def process_claim_job(self, job_id: str):
    service = AttemptService(storage)
    attempt = service.acquire(job_id)
    if not attempt: return {"job_id": job_id, "status": "ignored"}
    try:
        with service.keep_alive(attempt["fence"]):
            job = storage.get_job(job_id, attempt["tenant_id"])
            response = process_claim_pdf(job.claim_id, storage.read_pdf(job_id, attempt["tenant_id"]))
            committed = service.complete(attempt["fence"], response)
        return {"job_id": job_id, "status": "completed" if committed else "stale"}
    except DocumentMissing:
        service.fail(attempt["fence"], error="The PDF is no longer stored. Upload it again.")
        logger.error("Claim document is missing", extra={"job_id": job_id})
        return {"job_id": job_id, "status": "failed"}
    except Exception as exc:
        retryable = isinstance(exc, TRANSIENT)
        service.fail(attempt["fence"], retryable=retryable, error="The extraction service was unavailable. Try again later." if retryable else "This PDF could not be processed.")
        logger.error("Claim attempt failed (%s)", type(exc).__name__, extra={"job_id": job_id})
        return {"job_id": job_id, "status": "failed"}
