import time
import pytest
from sqlalchemy import select, update
from sqlalchemy.exc import OperationalError
from app.api import routes
from app.core.config import settings
from app.db.schema_v1 import outbox
from app.services import attempts as attempts_module
from app.services.attempts import AttemptService
from app.services.documents import DatabaseDocuments, DocumentMissing
from app.services.storage import ClaimStorage
from app.workers import tasks
from tests.test_tenant_access import login


@pytest.fixture
def job(client, pdf_bytes):
    login(client)
    return client.post("/api/claims", data={"claim_id": "claim"}, files={"file": ("claim.pdf", pdf_bytes)}).json()["job"]


def age_outbox(seconds):
    with routes.storage.db.transaction() as connection:
        connection.execute(update(outbox).values(available_at=time.time()-seconds))


def test_message_lost_by_the_broker_is_sent_again(job):
    service, sent = AttemptService(routes.storage), []
    service.reconcile()
    assert routes.storage.dispatch_outbox(sent.append) == 0, "a recent message is given time to arrive"
    age_outbox(settings.republish_after_seconds+1)
    service.reconcile()
    assert routes.storage.dispatch_outbox(sent.append) == 1 and sent == [job["job_id"]]
    assert service.acquire(job["job_id"]) and service.acquire(job["job_id"]) is None


def test_delivered_jobs_leave_no_outbox_rows(job):
    AttemptService(routes.storage).acquire(job["job_id"])
    with routes.storage.db.engine.connect() as connection:
        assert connection.execute(select(outbox)).first() is None


def test_heartbeat_survives_a_brief_database_error(job, monkeypatch):
    service = AttemptService(routes.storage)
    calls = []
    def heartbeat(_):
        calls.append(1)
        if len(calls) == 1: raise ConnectionError("database restarting")
        return True
    monkeypatch.setattr(service, "heartbeat", heartbeat)
    monkeypatch.setattr(attempts_module, "max", lambda *_: 0.01, raising=False)
    with service.keep_alive("fence"):
        deadline = time.monotonic()+2
        while len(calls) < 3 and time.monotonic() < deadline: time.sleep(0.01)
    assert len(calls) >= 3


@pytest.mark.parametrize("error,status", [(OperationalError("x", {}, Exception()), "queued"), (ValueError("bad"), "failed"), (DocumentMissing(), "failed")])
def test_worker_retries_only_temporary_failures(job, monkeypatch, error, status):
    monkeypatch.setattr(tasks, "storage", routes.storage)
    def fail(*_): raise error
    monkeypatch.setattr(tasks, "process_claim_pdf", fail)
    tasks.process_claim_job.run(job["job_id"])
    assert routes.storage.get_job(job["job_id"]).status == status


def test_missing_pdf_is_reported_as_gone(client, job):
    routes.storage.documents.path(next(routes.storage.documents.root.rglob("*.pdf")).relative_to(routes.storage.documents.root).as_posix()).unlink()
    assert client.get(f"/api/claims/{job['job_id']}/document").status_code == 410


def test_database_documents_roundtrip_idempotency_and_delete(tmp_path, pdf_bytes, monkeypatch):
    from app.services.lifecycle import delete_claim
    monkeypatch.setattr(settings, "document_store", "database")
    store = ClaimStorage(tmp_path)
    assert isinstance(store.documents, DatabaseDocuments)
    job = store.create_job("claim", "claim.pdf", pdf_bytes, 1, "tenant-a", "key-1")
    assert store.create_job("claim", "claim.pdf", pdf_bytes, 1, "tenant-a", "key-1").job_id == job.job_id
    assert ClaimStorage(tmp_path).read_pdf(job.job_id, "tenant-a") == pdf_bytes
    from app.db.operations import document_objects
    with store.db.engine.connect() as connection:
        assert len(connection.execute(select(document_objects.c.key)).all()) == 1, "the duplicate upload is not kept"
    delete_claim(store, job.job_id, "tenant-a", "admin")
    with store.db.engine.connect() as connection:
        assert connection.execute(select(document_objects.c.key)).first() is None
    assert store.create_job("claim", "claim.pdf", pdf_bytes, 1, "tenant-a", "key-1").job_id != job.job_id


def test_readiness_covers_database_documents(client, tmp_path, monkeypatch):
    from app.core import observability
    monkeypatch.setattr(settings, "document_store", "database")
    monkeypatch.setattr(observability, "storage", ClaimStorage(tmp_path))
    assert client.get("/health/ready").json()["checks"]["documents"] == "ok"
