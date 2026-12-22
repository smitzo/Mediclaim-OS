"""Shared bounded metrics; never label by identifiers, query strings or raw paths."""
import logging
import time
import uuid
from datetime import datetime
from contextvars import ContextVar
from threading import Lock
from sqlalchemy import select, insert, update, func
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
from app.db.operations import http_metrics
from app.db.schema_v1 import jobs, attempts, outbox
from app.services.storage import storage

request_id: ContextVar[str] = ContextVar("request_id", default="-")


async def request_metrics_middleware(request, call_next):
    identifier = uuid.uuid4().hex
    token = request_id.set(identifier)
    started = time.perf_counter()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        response.headers["X-Request-ID"] = identifier
        return response
    finally:
        route = request.scope.get("route")
        key = f"{request.method} {getattr(route, 'path', 'unmatched')} {status}"
        # Host health checks run constantly: recording them would keep a serverless database awake.
        if not request.url.path.startswith("/health") and _buffer.add(key, (time.perf_counter()-started)*1000):
            try:
                await run_in_threadpool(flush_metrics)
            except Exception:
                logging.getLogger(__name__).warning("Metrics persistence unavailable")
        request_id.reset(token)


class MetricsBuffer:
    """Request counts held in memory and written in one transaction every few seconds,
    so ordinary requests do not each pay for a database write."""

    def __init__(self, interval_seconds=10.0):
        self.interval, self.lock = interval_seconds, Lock()
        self.pending, self.flushed_at = {}, 0.0

    def add(self, key, elapsed_ms):
        """Count one request; True when it is time to write."""
        with self.lock:
            count, latency = self.pending.get(key, (0, 0.0))
            self.pending[key] = (count+1, latency+elapsed_ms)
            if time.monotonic()-self.flushed_at < self.interval: return False
            self.flushed_at = time.monotonic()
            return True

    def take(self):
        with self.lock:
            pending, self.pending = self.pending, {}
            return pending


_buffer = MetricsBuffer()


def flush_metrics():
    pending = _buffer.take()
    if not pending: return
    with storage.db.transaction() as connection:
        # Sorted, so two processes writing the same rows cannot deadlock.
        for key, (count, latency) in sorted(pending.items()):
            _increment(connection, key, count, latency)


def record_request(key, elapsed_ms):
    with storage.db.transaction() as connection:
        _increment(connection, key, 1, elapsed_ms)


def _increment(connection, key, count, elapsed_ms):
    """Atomic increment; the row is inserted on first use (a lost insert race retries the update)."""
    increment = update(http_metrics).where(http_metrics.c.key == key).values(count=http_metrics.c.count+count, latency_ms=http_metrics.c.latency_ms+elapsed_ms)
    if connection.execute(increment).rowcount:
        return
    try:
        with connection.begin_nested():
            connection.execute(insert(http_metrics).values(key=key, count=count, latency_ms=elapsed_ms))
    except IntegrityError:
        connection.execute(increment)


def metrics_snapshot():
    flush_metrics()
    with storage.db.engine.connect() as connection:
        records = connection.execute(select(http_metrics)).mappings().all()
        states = dict(connection.execute(select(jobs.c.status, func.count()).where(jobs.c.deleted.is_(False)).group_by(jobs.c.status)).all())
        pending = connection.execute(select(func.min(jobs.c.created_at)).where(jobs.c.status == "queued", jobs.c.deleted.is_(False))).scalar()
        expired = connection.execute(select(func.count()).select_from(attempts).where(attempts.c.status == "running", attempts.c.lease_until <= time.time())).scalar()
    return {"requests": {row["key"]: row["count"] for row in records}, "latency_total_ms": {row["key"]: row["latency_ms"] for row in records}, "jobs_by_status": states, "oldest_enqueue_age_seconds": max(0, time.time()-datetime.fromisoformat(pending).timestamp()) if pending else 0, "expired_leases": expired}


def readiness():
    from redis import Redis
    from app.core.config import settings
    checks = {}
    try: storage.db.check(); checks["database"] = "ok"
    except Exception: checks["database"] = "unavailable"
    try:
        Redis.from_url(settings.celery_broker_url, socket_connect_timeout=1, socket_timeout=1).ping()
        checks["broker"] = "ok"
    except Exception: checks["broker"] = "unavailable"
    try:
        if hasattr(storage.documents, "client"):
            storage.documents.client.head_bucket(Bucket=storage.documents.bucket)
        elif hasattr(storage.documents, "root"):
            import os
            if not os.access(storage.documents.root, os.R_OK | os.W_OK): raise OSError()
        # PDFs in the database share its check.
        checks["documents"] = "ok" if hasattr(storage.documents, "client") or hasattr(storage.documents, "root") else checks["database"]
    except Exception: checks["documents"] = "unavailable"
    return checks
