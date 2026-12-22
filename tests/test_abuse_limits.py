from sqlalchemy import select, update
from app.api import routes
from app.core.config import settings
from app.core.schemas import ClaimResponse
from app.db.schema_v1 import jobs, users
from app.services import auth
from tests.test_tenant_access import login


def submit(client, pdf_bytes, claim_id="claim"):
    return client.post("/api/claims", data={"claim_id": claim_id}, files={"file": ("claim.pdf", pdf_bytes)})


def test_deleting_a_claim_does_not_refund_the_daily_quota(client, pdf_bytes, monkeypatch):
    login(client)
    monkeypatch.setattr(settings, "max_tenant_jobs_per_day", 1)
    job = submit(client, pdf_bytes).json()["job"]
    assert client.delete(f"/api/claims/{job['job_id']}").status_code == 200
    assert submit(client, pdf_bytes).status_code == 429


def test_service_wide_daily_limit_spans_companies(client, pdf_bytes, monkeypatch):
    login(client)
    monkeypatch.setattr(settings, "max_total_jobs_per_day", 1)
    assert submit(client, pdf_bytes).status_code == 202
    login(client, "beta")
    assert submit(client, pdf_bytes).status_code == 429


def test_manual_retries_are_bounded(client, pdf_bytes, monkeypatch):
    login(client)
    monkeypatch.setattr(settings, "max_manual_retries", 2)
    job = submit(client, pdf_bytes).json()["job"]
    codes = []
    for _ in range(3):
        with routes.storage.db.transaction() as connection:
            row = connection.execute(select(jobs)).mappings().one()
            connection.execute(update(jobs).values(status="failed", data={**row["data"], "status": "failed"}))
        codes.append(client.post(f"/api/claims/{job['job_id']}/retry").status_code)
    assert codes == [202, 202, 409]


def test_forged_forwarded_addresses_still_hit_a_limit(client, monkeypatch):
    monkeypatch.setattr(settings, "auth_network_rate_limit", 3)
    codes = []
    for index in range(4):
        # A direct caller forges the first entry; the proxy appends the real address.
        client.headers["X-Forwarded-For"] = f"10.0.0.{index}, 198.51.100.7"
        monkeypatch.setattr(routes, "_client_addresses", lambda request, i=index: (f"10.0.0.{i}", request.headers["x-forwarded-for"].rsplit(",", 1)[-1].strip()))
        codes.append(client.post("/api/auth/sign-in", json={"username": f"user{index}", "password": "wrong"}).status_code)
    assert codes == [401, 401, 401, 429]


def test_successful_sign_ins_do_not_use_the_allowance(client, monkeypatch):
    login(client)
    monkeypatch.setattr(settings, "auth_rate_limit", 3)
    for _ in range(6):
        response = client.post("/api/auth/sign-in", json={"username": "alpha", "password": "test-password-123"})
        assert response.status_code == 200
        client.headers["X-CSRF-Token"] = response.json()["csrf_token"]


def test_old_password_hashes_work_and_are_upgraded(client):
    login(client)
    store = routes.auth_store
    with store.db.transaction() as connection:
        salt = connection.execute(select(users.c.salt)).scalar()
        connection.execute(update(users).values(password_hash=auth._derive("test-password-123", salt, auth.LEGACY_ITERATIONS)))
    assert store.signin("alpha", "test-password-123").username == "alpha"
    with store.db.engine.connect() as connection:
        assert connection.execute(select(users.c.password_hash)).scalar().startswith("600000$")
    assert store.signin("alpha", "test-password-123").username == "alpha"


def test_claim_ids_are_bounded_and_printable(client, pdf_bytes):
    login(client)
    assert submit(client, pdf_bytes, "x"*201).status_code == 400
    assert submit(client, pdf_bytes, "A\x00\n B\u202e1").json()["job"]["claim_id"] == "A B 1"


def test_metrics_need_the_token_whenever_one_is_set(client, monkeypatch):
    monkeypatch.setattr(settings, "metrics_token", "t"*40)
    assert client.get("/metrics").status_code == 401
    assert client.get("/metrics", headers={"Authorization": "Bearer "+"t"*40}).status_code == 200


def test_responses_are_not_cacheable(client):
    login(client)
    response = client.get("/api/claims")
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"


def test_state_filters_combine_and_report_totals(client, pdf_bytes):
    _, owner = login(client)
    from app.services.attempts import AttemptService
    service = AttemptService(routes.storage)
    for claim_id, status in (("ok", "success"), ("check", "needs_review"), ("part", "partial")):
        job = routes.storage.create_job(claim_id, "claim.pdf", pdf_bytes, 1, owner["tenant_id"])
        service.complete(service.acquire(job.job_id)["fence"], ClaimResponse(claim_id=claim_id, status=status))
    routes.storage.create_job("waiting", "claim.pdf", pdf_bytes, 1, owner["tenant_id"])
    summary = client.get("/api/claims/summary").json()
    assert summary == {"total": 4, "states": {"queued": 1, "processing": 0, "needs_review": 1, "succeeded": 1, "partial": 1, "failed": 0}}
    response = client.get("/api/claims", params={"state": ["needs_review", "queued"], "limit": 1})
    assert response.headers["x-total-count"] == "2" and [job["claim_id"] for job in response.json()] == ["waiting"]
    assert [job["claim_id"] for job in client.get("/api/claims?state=succeeded").json()] == ["ok"]
    assert client.get("/api/claims?state=bogus").status_code == 422


def test_overview_counts_only_the_callers_claims(client, pdf_bytes):
    from datetime import datetime, timedelta, timezone
    from app.core.schemas import ValidationFinding
    from app.services.attempts import AttemptService
    login(client, "beta")
    submit(client, pdf_bytes, "other-company")
    _, owner = login(client)
    service = AttemptService(routes.storage)
    finding = lambda code: ValidationFinding(id=code, code=code, severity="error", fields=["identity"], message="x")
    for claim_id, codes in (("first", ["total_mismatch", "required_field_missing"]), ("second", ["total_mismatch"])):
        job = routes.storage.create_job(claim_id, "claim.pdf", pdf_bytes, 1, owner["tenant_id"])
        service.complete(service.acquire(job.job_id)["fence"], ClaimResponse(claim_id=claim_id, status="needs_review", validation_findings=[finding(code) for code in codes]))
    late = datetime.now(timezone.utc).replace(hour=20, minute=0, second=0, microsecond=0)-timedelta(days=3)
    with routes.storage.db.engine.begin() as connection:
        connection.execute(update(jobs).where(jobs.c.claim_id == "first").values(created_at=late.isoformat()))
    body = client.get("/api/claims/overview").json()
    assert len(body["received"]) == 14 and sum(day["claims"] for day in body["received"]) == 2
    assert body["review_reasons"] == [{"code": "total_mismatch", "claims": 2}, {"code": "required_field_missing", "claims": 1}]
    assert [job["claim_id"] for job in body["oldest_waiting"]] == ["first", "second"]
    counts = lambda zone: {day["date"]: day["claims"] for day in client.get("/api/claims/overview", params={"timezone": zone}).json()["received"]}
    assert counts("UTC")[late.date().isoformat()] == 1
    # 20:00 UTC is already the next day in India.
    assert counts("Asia/Kolkata")[(late.date()+timedelta(days=1)).isoformat()] == 1
    assert sum(counts("../etc/passwd").values()) == 2
