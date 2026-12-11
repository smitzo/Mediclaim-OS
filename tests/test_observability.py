from tests.test_tenant_access import login


def test_route_labels_and_liveness(client):
    login(client)
    client.get("/api/claims/private-identifier")
    metrics = client.get("/metrics").json()
    assert not any("private-identifier" in key for key in metrics["requests"])
    assert any("{job_id}" in key for key in metrics["requests"])
    assert client.get("/health/live").status_code == 200
    response = client.get("/health/ready")
    assert response.status_code in {200, 503}
    assert set(response.json()["checks"]) == {"database", "broker", "documents"}


def test_request_counter_increments_atomically(client):
    from concurrent.futures import ThreadPoolExecutor
    from app.core import observability
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(lambda _: observability.record_request("GET /synthetic 200", 1.0), range(40)))
    snapshot = observability.metrics_snapshot()
    assert snapshot["requests"]["GET /synthetic 200"] == 40
    assert snapshot["latency_total_ms"]["GET /synthetic 200"] == 40.0
