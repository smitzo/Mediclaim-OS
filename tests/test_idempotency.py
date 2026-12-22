from app.api import routes
from tests.test_tenant_access import login


def test_repeat_submission_and_conflicting_reuse(client, pdf_bytes):
    login(client)
    args = {"headers": {"Idempotency-Key": "test-key"}, "data": {"claim_id": "same"}, "files": {"file": ("claim.pdf", pdf_bytes)}}
    first = client.post("/api/claims", **args)
    second = client.post("/api/claims", **args)
    assert first.status_code == second.status_code == 202
    assert first.json()["job"]["job_id"] == second.json()["job"]["job_id"]
    args["data"] = {"claim_id": "different"}
    assert client.post("/api/claims", **args).status_code == 409
    assert len(routes.storage.list_jobs()) == 1
    login(client, "beta")
    assert client.post("/api/claims", **args).status_code == 202
    assert len(routes.storage.list_jobs()) == 2


def test_a_replay_does_not_write_its_pdf_again(client, pdf_bytes, monkeypatch):
    _, owner = login(client)
    writes = []
    put = routes.storage.documents.put
    monkeypatch.setattr(routes.storage.documents, "put", lambda key, content: (writes.append(key), put(key, content)))
    create = lambda: routes.storage.create_job("same", "claim.pdf", pdf_bytes, 1, owner["tenant_id"], "replay-key")
    assert create().job_id == create().job_id and len(writes) == 1


def test_simultaneous_submissions_with_one_key_create_one_claim(client, pdf_bytes):
    from concurrent.futures import ThreadPoolExecutor
    _, owner = login(client)
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = list(pool.map(lambda _: routes.storage.create_job("same", "claim.pdf", pdf_bytes, 1, owner["tenant_id"], "race-key"), range(4)))
    assert len({job.job_id for job in jobs}) == 1
    assert len(list(routes.storage.documents.root.rglob("*.pdf"))) == 1
