import logging
import pytest
from app.utils.llm_client import _extract_json
from app.agents.id_agent import id_agent
from app.core.schemas import ClaimState, SegregatorOutput


def test_invalid_model_json_never_echoes_document():
    secret = "Synthetic Patient diagnosis account=123 secret-token"
    with pytest.raises(ValueError) as error: _extract_json(secret)
    assert secret not in str(error.value)


def test_request_validation_does_not_echo_credentials(client):
    secret = "synthetic-secret-password"
    response = client.post("/api/auth/sign-in", json={"username": {"password": secret}, "password": secret})
    assert response.status_code == 422 and secret not in response.text


def test_claim_identifier_absent_from_stage_logs(caplog):
    caplog.set_level(logging.INFO)
    id_agent(ClaimState(claim_id="SyntheticSensitiveClaimID", segregator_output=SegregatorOutput()))
    assert "SyntheticSensitiveClaimID" not in caplog.text


def test_claims_are_never_traced_to_a_third_party(monkeypatch):
    from types import SimpleNamespace
    from langsmith.utils import get_env_var, tracing_is_enabled
    from app.core.schemas import ClaimResponse
    from app.core import graph
    from app.services import processor
    monkeypatch.setenv("LANGSMITH_TRACING", "true")
    get_env_var.cache_clear()
    seen = []
    def invoke(_):
        seen.append(tracing_is_enabled())
        return {"final_response": ClaimResponse(claim_id="x", status="success")}
    monkeypatch.setattr(graph, "claim_graph", SimpleNamespace(invoke=invoke))
    monkeypatch.setattr("app.utils.pdf_utils.get_page_count", lambda _: 1)
    try:
        assert tracing_is_enabled(), "the environment asks for tracing"
        processor.process_claim_pdf("x", b"")
    finally:
        monkeypatch.undo()
        get_env_var.cache_clear()
    assert seen == [False]
