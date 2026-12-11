from sqlalchemy import select, update
from app.db.schema_v1 import outbox
from app.api import routes
from tests.test_tenant_access import login


def test_broker_outage_keeps_submission_and_recovers(client, pdf_bytes, monkeypatch):
    login(client)
    def offline(*_): raise ConnectionError("broker offline")
    monkeypatch.setattr(routes.process_claim_job, "delay", offline)
    response = client.post("/api/claims", data={"claim_id": "durable"}, files={"file": ("fixture.pdf", pdf_bytes)})
    assert response.status_code == 202
    job = response.json()["job"]
    assert routes.storage.get_job(job["job_id"]).status == "queued"
    with routes.storage.db.transaction() as connection:
        connection.execute(update(outbox).values(available_at=0))
    delivered = []
    assert routes.storage.dispatch_outbox(delivered.append) == 1
    assert delivered == [job["job_id"]]
    assert routes.storage.dispatch_outbox(delivered.append) == 0


def test_publishing_happens_outside_the_claiming_transaction(client, pdf_bytes, monkeypatch):
    login(client)
    monkeypatch.setattr(routes.process_claim_job, "delay", lambda *_: (_ for _ in ()).throw(ConnectionError("offline")))
    job = client.post("/api/claims", data={"claim_id": "lease"}, files={"file": ("fixture.pdf", pdf_bytes)}).json()["job"]
    with routes.storage.db.transaction() as connection:
        connection.execute(update(outbox).values(available_at=0))
    def publish(job_id):
        # Another writer can commit while a publish is in flight: no lock is held.
        with routes.storage.db.transaction() as connection:
            connection.execute(update(outbox).where(outbox.c.job_id == "unrelated").values(attempts=0))
        # A concurrent dispatcher sees nothing due: the row is leased.
        assert routes.storage.dispatch_outbox(lambda _: None) == 0
        raise ConnectionError("broker offline")
    assert routes.storage.dispatch_outbox(publish) == 0
    with routes.storage.db.engine.connect() as connection:
        row = connection.execute(select(outbox).where(outbox.c.job_id == job["job_id"])).mappings().one()
    assert not row["published"] and row["attempts"] == 2  # submission attempt + this one
