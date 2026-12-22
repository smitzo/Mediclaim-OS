import pytest
from sqlalchemy import select
from app.api import routes
from app.core.config import settings
from app.core.schemas import ClaimResponse
from app.db.schema_v1 import jobs, memberships
from tests.test_tenant_access import login


def demo_login(client):
    client.cookies.clear()
    client.headers["X-CSRF-Token"] = client.get("/api/auth/csrf").json()["csrf_token"]
    response = client.post("/api/auth/sign-in", json={"username": "demo", "password": "demo"})
    if response.status_code == 200:
        client.headers["X-CSRF-Token"] = response.json()["csrf_token"]
    return response


@pytest.fixture
def demo(client, monkeypatch):
    monkeypatch.setattr(settings, "auth_demo_enabled", True)
    return client


def test_demo_cannot_write_anything(demo, pdf_bytes):
    assert demo_login(demo).json()["demo"] is True
    pdf = {"file": ("claim.pdf", pdf_bytes)}
    attempts = [
        demo.post("/api/claims", data={"claim_id": "x"}, files=pdf),
        demo.post("/api/claims/batch", files=[("files", ("claim.pdf", pdf_bytes))]),
        demo.post("/api/process", data={"claim_id": "x"}, files=pdf),
        demo.post("/api/auth/users", json={"username": "backdoor", "password": "password-123", "role": "administrator"}),
        demo.delete("/api/claims/unknown"),
        demo.post("/api/claims/unknown/retry"),
        demo.put("/api/claims/unknown/review", json={"expected_version": 0, "result_version": 1}),
    ]
    assert [response.status_code for response in attempts] == [403]*7
    with routes.storage.db.engine.connect() as connection:
        assert connection.execute(select(jobs)).first() is None
        assert connection.execute(select(memberships)).first() is None


def test_demo_cannot_see_company_claims(demo, pdf_bytes):
    _, owner = login(demo)
    job = routes.storage.create_job("private", "claim.pdf", pdf_bytes, 1, owner["tenant_id"])
    routes.storage.save_result(job.job_id, ClaimResponse(claim_id="private", status="success"))
    demo_login(demo)
    assert demo.get("/api/claims").json() == []
    assert demo.get("/api/claims/summary").json()["total"] == 0
    for suffix in ("", "/result", "/review", "/document"):
        assert demo.get(f"/api/claims/{job.job_id}{suffix}").status_code == 404


def test_storage_itself_refuses_the_demo_workspace(demo, pdf_bytes):
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as refused:
        routes.storage.create_job("x", "claim.pdf", pdf_bytes, 1, "tenant-demo")
    assert refused.value.status_code == 403


def test_visitors_do_not_lock_each_other_out_of_the_demo(demo):
    for visitor in range(25):
        demo.headers["X-Forwarded-For"] = f"203.0.113.{visitor}"
        routes.auth_store.limit_auth(f"203.0.113.{visitor}", "demo", "proxy")
    assert demo_login(demo).status_code == 200


def test_demo_is_the_only_builtin_login(demo):
    for username, password in (("admin", "admin"), ("demo", "Demo"), ("demo", ""), ("root", "demo"), ("administrator", "password")):
        assert demo.post("/api/auth/sign-in", json={"username": username, "password": password}).status_code == 401
    assert demo.post("/api/auth/register-company", json={"company_name": "x", "username": " DEMO ", "password": "password-123"}).status_code == 400
