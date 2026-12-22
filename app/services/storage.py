"""Tenant-scoped transactional records; private documents use a separate adapter."""
from __future__ import annotations
import hashlib
import json
import re
import uuid
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
from fastapi import HTTPException
from sqlalchemy import select, insert, update, func, or_, and_, case
from app.core.config import settings
from app.core.schemas import ClaimJob, ClaimResponse, ClaimReview
from app.db.database import Database
from app.services.documents import document_store, object_key
from app.services.evidence import evidence_maps
from app.db.schema_v1 import jobs, results, reviews, tenants, outbox, idempotency, audits


# The demo login's workspace. Nothing may be stored in it: every visitor shares it.
DEMO_TENANT = "tenant-demo"

_FLAGGED = func.coalesce(jobs.c.data["review_required"].as_boolean(), False)
# What a person sees for a job; a succeeded job with open findings is "needs_review".
_STATE = case((and_(jobs.c.status == "succeeded", _FLAGGED), "needs_review"), else_=jobs.c.status)


def clean_claim_id(value: str) -> str:
    """One printable line. The ID is shown, searched and exported, so control characters are dropped."""
    value = " ".join("".join(ch if ch.isprintable() else " " for ch in value).split())
    if not value or len(value) > 200:
        raise HTTPException(status_code=400, detail="Claim ID must be 1–200 characters.")
    return value


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def update_job(connection, row, status=None, **changes) -> bool:
    """Write a job row read in this transaction, with its next version. False if it changed since."""
    status = status or row["status"]
    data = {**row["data"], **changes, "status": status, "updated_at": utc_now()}
    return connection.execute(update(jobs).where(jobs.c.id == row["id"], jobs.c.version == row["version"]).values(
        status=status, version=row["version"]+1, data=data)).rowcount == 1


def queue_job(connection, job_id, tenant_id, available_at=None):
    """Record that a job has to be delivered to a worker, in the transaction that queues it."""
    connection.execute(insert(outbox).values(id=uuid.uuid4().hex, job_id=job_id, tenant_id=tenant_id, published=False,
        available_at=time.time() if available_at is None else available_at, attempts=0))


def result_version(connection, job_id) -> int:
    """The newest result's version; 0 when there is none."""
    return connection.execute(select(func.max(results.c.version)).where(results.c.job_id == job_id)).scalar() or 0


def pack_result(response: ClaimResponse) -> dict:
    """What is stored for a result: everything except empty evidence values and what unpack_result rebuilds."""
    data = response.model_dump(mode="json", exclude={"field_evidence": True, "processing_summary": {"field_confidence", "field_citations"}})
    return {**data, "field_evidence": {path: item.model_dump(mode="json", exclude_none=True) for path, item in response.field_evidence.items()}}


def unpack_result(data: dict) -> ClaimResponse:
    response = ClaimResponse(**data)
    response.processing_summary = {**evidence_maps(response.field_evidence), **response.processing_summary}
    return response


def add_result(connection, row, response):
    connection.execute(insert(results).values(job_id=row["id"], version=result_version(connection, row["id"])+1, tenant_id=row["tenant_id"], data=pack_result(response)))


def record_audit(connection, tenant_id, job_id, **data):
    connection.execute(insert(audits).values(id=uuid.uuid4().hex, tenant_id=tenant_id, job_id=job_id, created_at=utc_now(), data=data))


class ClaimStorage:
    def __init__(self, base_dir: str | Path, database: Database | None = None):
        self.base_dir = Path(base_dir)
        self.db = database or Database(settings.database_url or f"sqlite:///{self.base_dir}/claims.sqlite3", initialize=settings.app_env != "production")
        self.documents = document_store(self.base_dir, self.db)

    def _job(self, connection, job_id: str, tenant_id: str | None = None, lock=False):
        query = select(jobs).where(jobs.c.id == job_id, jobs.c.deleted.is_(False))
        if tenant_id is not None:
            query = query.where(jobs.c.tenant_id == tenant_id)
        if lock: query = query.with_for_update()
        row = connection.execute(query).mappings().first()
        if row is None:
            raise HTTPException(status_code=404, detail="Claim job not found.")
        return row

    @staticmethod
    def _tenant_usage(connection, tenant_id):
        """Active jobs, stored bytes and runs in the last 24h, aggregated in the database.
        Deleted claims and manual retries still count as runs: they used the extraction provider.
        created_at is a UTC ISO-8601 string, so string order is time order."""
        since = datetime.fromtimestamp(time.time()-86400, timezone.utc).isoformat()
        row = connection.execute(select(
            func.count().filter(jobs.c.status.in_(("queued", "processing"))),
            func.coalesce(func.sum(jobs.c.data["file_size_bytes"].as_integer()).filter(jobs.c.deleted.is_(False)), 0),
            func.coalesce(func.sum(1+func.coalesce(jobs.c.data["retry_count"].as_integer(), 0)).filter(jobs.c.created_at > since), 0),
        ).where(jobs.c.tenant_id == tenant_id)).one()
        return int(row[0]), int(row[1]), int(row[2])

    def _check_run_quota(self, connection, tenant_id):
        active, stored, today = self._tenant_usage(connection, tenant_id)
        if active >= settings.max_tenant_active_jobs:
            raise HTTPException(status_code=429, detail=f"{active} claims are already in progress. Wait for one to finish, then try again.")
        if today >= settings.max_tenant_jobs_per_day:
            raise HTTPException(status_code=429, detail="Your company has reached its daily processing limit. Try again tomorrow.")
        if settings.max_total_jobs_per_day:
            since = datetime.fromtimestamp(time.time()-86400, timezone.utc).isoformat()
            total = connection.execute(select(func.coalesce(func.sum(1+func.coalesce(jobs.c.data["retry_count"].as_integer(), 0)), 0)).where(jobs.c.created_at > since)).scalar()
            if int(total) >= settings.max_total_jobs_per_day:
                raise HTTPException(status_code=429, detail="This service has reached its daily processing limit. Try again tomorrow.")
        return stored

    def _submitted(self, connection, tenant_id, key, fingerprint) -> ClaimJob | None:
        """The job an earlier request with this idempotency key created."""
        previous = connection.execute(select(idempotency).where(idempotency.c.tenant_id == tenant_id, idempotency.c.key == key)).mappings().first()
        if not previous: return None
        if previous["fingerprint"] != fingerprint:
            raise HTTPException(status_code=409, detail="Idempotency key was used for another submission.")
        return ClaimJob(**self._job(connection, previous["job_id"], tenant_id)["data"])

    def create_job(self, claim_id, filename, pdf_bytes, page_count, tenant_id="default", idempotency_key=None, enqueue=True) -> ClaimJob:
        if idempotency_key and not re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", idempotency_key):
            raise HTTPException(status_code=400, detail="Invalid idempotency key.")
        if tenant_id == DEMO_TENANT:
            raise HTTPException(status_code=403, detail="The sample workspace is read-only.")
        claim_id = clean_claim_id(claim_id)
        checksum = hashlib.sha256(pdf_bytes).hexdigest()
        fingerprint = hashlib.sha256(json.dumps([claim_id, filename, checksum]).encode()).hexdigest() if idempotency_key else None
        if idempotency_key:
            # A replay is usually found here, before its PDF is written. The check in the transaction decides.
            with self.db.engine.connect() as connection:
                replayed = self._submitted(connection, tenant_id, idempotency_key, fingerprint)
            if replayed: return replayed
        job_id = uuid.uuid4().hex
        now = utc_now()
        job = ClaimJob(job_id=job_id, tenant_id=tenant_id, claim_id=claim_id,
            filename=re.sub(r"[^A-Za-z0-9_.-]", "-", filename), status="queued", created_at=now, updated_at=now,
            page_count=page_count, file_size_bytes=len(pdf_bytes), result_url=f"/api/claims/{job_id}/result")
        key = object_key(tenant_id, job_id)
        self.documents.put(key, pdf_bytes)
        existing = None
        try:
            with self.db.transaction() as connection:
                tenant = connection.execute(select(tenants).where(tenants.c.id == tenant_id).with_for_update()).first()
                if idempotency_key: existing = self._submitted(connection, tenant_id, idempotency_key, fingerprint)
                if not existing:
                    if not tenant:
                        connection.execute(insert(tenants).values(id=tenant_id, name=tenant_id))
                    stored = self._check_run_quota(connection, tenant_id)
                    if stored+len(pdf_bytes) > settings.max_tenant_storage_bytes:
                        raise HTTPException(status_code=413, detail="Your company's document storage is full. Delete claims you no longer need.")
                    connection.execute(insert(jobs).values(id=job_id, tenant_id=tenant_id, claim_id=claim_id, status=job.status,
                        created_at=now, version=1, deleted=False, object_key=key, checksum=checksum, data=job.model_dump()))
                    if enqueue:
                        queue_job(connection, job_id, tenant_id)
                    if idempotency_key:
                        connection.execute(insert(idempotency).values(tenant_id=tenant_id, key=idempotency_key, fingerprint=fingerprint, job_id=job_id))
        except Exception:
            self.documents.delete(key)
            raise
        # Outside the transaction: the database document store opens its own.
        if existing: self.documents.delete(key)
        return existing or job

    def dispatch_outbox(self, publish, job_id=None, limit=100, claim_seconds=30):
        """Claim due rows with a short lease, publish with no transaction open, then mark each row.
        A crash after publishing republishes later; acquire() ignores jobs that are no longer queued."""
        with self.db.transaction() as connection:
            query = select(outbox).join(jobs, jobs.c.id == outbox.c.job_id).where(outbox.c.published.is_(False), outbox.c.available_at <= time.time(), jobs.c.deleted.is_(False))
            if job_id: query = query.where(outbox.c.job_id == job_id)
            rows = connection.execute(query.order_by(outbox.c.available_at).limit(limit).with_for_update(skip_locked=True, of=outbox)).mappings().all()
            if rows:
                connection.execute(update(outbox).where(outbox.c.id.in_([row["id"] for row in rows])).values(available_at=time.time()+claim_seconds))
        sent = 0
        for row in rows:
            try:
                publish(row["job_id"])
            except Exception:
                values = {"attempts": row["attempts"]+1, "available_at": time.time()+min(60, 2**min(row["attempts"], 6))}
            else:
                values = {"published": True}
                sent += 1
            with self.db.transaction() as connection:
                connection.execute(update(outbox).where(outbox.c.id == row["id"]).values(**values))
        return sent

    def get_job(self, job_id: str, tenant_id: str | None = None) -> ClaimJob:
        with self.db.engine.connect() as connection:
            return ClaimJob(**self._job(connection, job_id, tenant_id)["data"])

    def has_unfinished_jobs(self) -> bool:
        with self.db.engine.connect() as connection:
            return connection.execute(select(jobs.c.id).where(jobs.c.status.in_(("queued", "processing")), jobs.c.deleted.is_(False)).limit(1)).first() is not None

    def state_counts(self, tenant_id) -> dict[str, int]:
        with self.db.engine.connect() as connection:
            state = _STATE.label("state")
            return {row[0]: row[1] for row in connection.execute(select(state, func.count()).where(jobs.c.tenant_id == tenant_id, jobs.c.deleted.is_(False)).group_by(state))}

    def overview(self, tenant_id, timezone_name="UTC", days=14, reviewed=200) -> dict:
        """What a company's dashboard shows. Days follow the viewer's time zone."""
        try: zone = ZoneInfo(timezone_name)
        except (KeyError, ValueError, OSError): zone = timezone.utc
        today = datetime.now(zone).date()
        dates = [today-timedelta(days=offset) for offset in reversed(range(days))]
        since = datetime.combine(dates[0], datetime.min.time(), zone).astimezone(timezone.utc).isoformat()
        own = and_(jobs.c.tenant_id == tenant_id, jobs.c.deleted.is_(False))
        waiting = and_(own, _STATE == "needs_review")
        with self.db.engine.connect() as connection:
            minute = func.substr(jobs.c.created_at, 1, 16).label("minute")
            received = Counter()
            for stamp, count in connection.execute(select(minute, func.count()).where(own, jobs.c.created_at >= since).group_by(minute)):
                received[datetime.fromisoformat(stamp).replace(tzinfo=timezone.utc).astimezone(zone).date()] += count
            oldest = [ClaimJob(**row[0]) for row in connection.execute(select(jobs.c.data).where(waiting).order_by(jobs.c.created_at, jobs.c.id).limit(5))]
            recent = select(jobs.c.id).where(waiting).order_by(jobs.c.created_at.desc(), jobs.c.id).limit(reviewed).subquery()
            newer = results.alias()
            latest = select(func.max(newer.c.version)).where(newer.c.job_id == results.c.job_id).scalar_subquery()
            reasons = Counter()
            for (findings,) in connection.execute(select(results.c.data["validation_findings"]).join(recent, recent.c.id == results.c.job_id).where(results.c.version == latest)):
                reasons.update({finding["code"] for finding in findings or []})
        return {
            "received": [{"date": date.isoformat(), "claims": received[date]} for date in dates],
            "review_reasons": [{"code": code, "claims": count} for code, count in sorted(reasons.items(), key=lambda item: (-item[1], item[0]))],
            "oldest_waiting": oldest,
        }

    def list_jobs(self, limit=100, tenant_id=None, status=None, query=None, offset=0, review_required=None, states=None):
        return self.find_jobs(limit, tenant_id, status, query, offset, review_required, states)[0]

    def find_jobs(self, limit=100, tenant_id=None, status=None, query=None, offset=0, review_required=None, states=None):
        """One page of jobs, newest first, and how many match in total."""
        statement = select(jobs.c.data).where(jobs.c.deleted.is_(False))
        if tenant_id is not None: statement = statement.where(jobs.c.tenant_id == tenant_id)
        if status: statement = statement.where(jobs.c.status == status)
        if states: statement = statement.where(_STATE.in_(states))
        if review_required is not None:
            statement = statement.where(_FLAGGED if review_required else ~_FLAGGED)
        query = (query or "").replace("\x00", "").strip()[:200]
        if query:
            term = "%"+query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")+"%"
            statement = statement.where(or_(jobs.c.claim_id.ilike(term, escape="\\"), jobs.c.data["filename"].as_string().ilike(term, escape="\\")))
        with self.db.engine.connect() as connection:
            total = connection.execute(statement.with_only_columns(func.count())).scalar() or 0
            rows = connection.execute(statement.order_by(jobs.c.created_at.desc(), jobs.c.id).offset(offset).limit(limit))
            return [ClaimJob(**row[0]) for row in rows], total

    def retry_job(self, job_id, tenant_id=None):
        with self.db.transaction() as connection:
            # Tenant before job, the same lock order as create_job.
            owner = self._job(connection, job_id, tenant_id)["tenant_id"]
            connection.execute(select(tenants.c.id).where(tenants.c.id == owner).with_for_update())
            row = self._job(connection, job_id, tenant_id, lock=True)
            job = ClaimJob(**row["data"])
            if job.status not in {"failed", "partial"}:
                raise HTTPException(status_code=409, detail="Only failed or partial claims can be retried.")
            if job.retry_count >= settings.max_manual_retries:
                raise HTTPException(status_code=409, detail="This claim has been retried too many times. Upload a clearer PDF instead.")
            self._check_run_quota(connection, owner)
            if not update_job(connection, row, "queued", error=None, next_attempt_at=0, retry_count=job.retry_count+1, processing_generation=job.processing_generation+1):
                raise HTTPException(status_code=409, detail="Job changed; reload and retry.")
            queue_job(connection, job_id, job.tenant_id)
            return ClaimJob(**self._job(connection, job_id)["data"])

    def save_result(self, job_id, response):
        with self.db.transaction() as connection:
            add_result(connection, self._job(connection, job_id, lock=True), response)

    def get_result(self, job_id, tenant_id=None):
        with self.db.engine.connect() as connection:
            job = self._job(connection, job_id, tenant_id)
            row = connection.execute(select(results.c.data).where(results.c.job_id == job_id, results.c.tenant_id == job["tenant_id"]).order_by(results.c.version.desc())).first()
            if row is None: raise HTTPException(status_code=404, detail="Claim result is not ready yet.")
            return unpack_result(row[0])

    def get_review(self, job_id, tenant_id=None):
        with self.db.engine.connect() as connection:
            job = self._job(connection, job_id, tenant_id)
            row = connection.execute(select(reviews.c.data).where(reviews.c.job_id == job_id, reviews.c.tenant_id == job["tenant_id"])).first()
            latest = result_version(connection, job_id)
            if not row:
                return ClaimReview(job_id=job_id, tenant_id=job["tenant_id"], result_version=latest, updated_at=utc_now())
            review = ClaimReview(**row[0])
            if review.result_version != latest:
                return review.model_copy(update={"result_version": latest, "status": "needs_review", "corrected_data": {}, "charge_sources": None, "acknowledged_findings": [], "validation_findings": [], "notes": ""})
            return review

    def save_review(self, job_id, tenant_id, payload):
        from app.services.review import corrected_result, approval_allowed, check_charge_sources
        from app.services.document_safety import SUSPICIOUS_TEXT
        from app.services.validation import validate_claim
        with self.db.transaction() as connection:
            job = self._job(connection, job_id, tenant_id, lock=True)
            previous = connection.execute(select(reviews).where(reviews.c.job_id == job_id).with_for_update()).mappings().first()
            version = previous["version"] if previous else 0
            if payload.expected_version != version:
                raise HTTPException(status_code=409, detail="Review changed. Reload before saving your changes.")
            result = connection.execute(select(results).where(results.c.job_id == job_id).order_by(results.c.version.desc()).limit(1)).mappings().first()
            if not result or result["version"] != payload.result_version:
                raise HTTPException(status_code=409, detail="Extraction result changed or is unavailable. Reload before reviewing.")
            if previous and previous["data"].get("result_version") == result["version"]:
                old_status = previous["data"]["status"]
                if old_status in {"approved", "rejected"} and payload.status not in {old_status, "needs_review"}:
                    raise HTTPException(status_code=422, detail="Reopen a completed review before changing its decision.")
            original = ClaimResponse(**result["data"])
            corrected = corrected_result(original.extracted_data, payload.corrected_data)
            check_charge_sources(payload.charge_sources, original.extracted_data, corrected)
            # Correcting fields does not make a suspicious page trustworthy; the reviewer acknowledges it.
            findings = [*(item for item in original.validation_findings if item.code == SUSPICIOUS_TEXT), *validate_claim(corrected, original.field_evidence)]
            if payload.status == "approved": approval_allowed(findings, payload.acknowledged_findings, payload.notes)
            if payload.status == "corrected" and not payload.corrected_data:
                raise HTTPException(status_code=422, detail="Corrected status requires field corrections.")
            review = ClaimReview(job_id=job_id, tenant_id=job["tenant_id"], version=version+1, result_version=result["version"], status=payload.status, reviewer=payload.reviewer, notes=payload.notes, corrected_data=payload.corrected_data, charge_sources=payload.charge_sources, acknowledged_findings=payload.acknowledged_findings, validation_findings=findings, updated_at=utc_now())
            if previous is None:
                connection.execute(insert(reviews).values(job_id=job_id, tenant_id=job["tenant_id"], version=version+1, data=review.model_dump(mode="json")))
            else:
                changed = connection.execute(update(reviews).where(reviews.c.job_id == job_id, reviews.c.version == version).values(version=version+1, data=review.model_dump(mode="json")))
                if changed.rowcount != 1: raise HTTPException(status_code=409, detail="Review changed. Reload before saving.")
            still_open = payload.status == "needs_review"
            decision = None if still_open else payload.status
            if job["data"].get("review_required", False) != still_open or job["data"].get("review_decision") != decision:
                update_job(connection, job, review_required=still_open, review_decision=decision)
            record_audit(connection, job["tenant_id"], job_id, action="review_saved", actor=payload.reviewer, review_version=version+1, result_version=result["version"],
                         before=previous["data"] if previous else None, after=review.model_dump(mode="json"))
            return review

    def read_pdf(self, job_id, tenant_id=None):
        with self.db.engine.connect() as connection:
            row = self._job(connection, job_id, tenant_id)
        content = self.documents.get(row["object_key"])
        if hashlib.sha256(content).hexdigest() != row["checksum"]:
            raise ValueError("Document checksum verification failed.")
        return content


storage = ClaimStorage(settings.data_dir)
