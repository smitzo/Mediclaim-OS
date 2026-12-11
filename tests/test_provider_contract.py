import base64
from types import SimpleNamespace
import httpx
import pytest
from app.utils import llm_client
from app.services.provider_budget import budget_scope
from app.agents.segregator import _normalize_chunk_result


def test_openai_object_contract_and_usage(monkeypatch):
    monkeypatch.setattr(llm_client, "openai_api_key", "synthetic-test-key")
    def post(url, **kwargs):
        assert kwargs["json"]["response_format"] == {"type": "json_object"}
        return httpx.Response(200, request=httpx.Request("POST", url), json={"choices": [{"finish_reason": "stop", "message": {"content": '{"pages":[{"document_type":"identity_document"}]}'}}], "usage": {"prompt_tokens": 20, "completion_tokens": 10}})
    monkeypatch.setattr(llm_client.httpx, "post", post)
    with budget_scope() as budget:
        parsed = llm_client._call_openai_json("Return JSON", ["synthetic"], "gpt-4o-mini", 100)
        assert budget.snapshot()["input_tokens"] == 20
    assert _normalize_chunk_result([0], parsed)[0]["document_type"] == "identity_document"


def test_transient_provider_failures_are_classified(monkeypatch):
    monkeypatch.setattr(llm_client, "openai_api_key", "synthetic-test-key")
    monkeypatch.setattr(llm_client.httpx, "post", lambda url, **kwargs: httpx.Response(429, request=httpx.Request("POST", url)))
    with pytest.raises(llm_client.ProviderTransientError): llm_client._call_openai_json("JSON", ["synthetic"], "gpt-4o-mini", 100)


def test_gemini_supported_client_parts_and_usage(monkeypatch):
    monkeypatch.setattr(llm_client, "google_api_key", "synthetic-test-key")
    class Client:
        def __init__(self, **kwargs): self.models = self
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def generate_content(self, **kwargs):
            assert kwargs["config"].system_instruction == "Return JSON"
            assert kwargs["contents"][0].parts[0].inline_data.data == b"synthetic-image"
            return SimpleNamespace(text='{"patient_name":"Synthetic"}', usage_metadata=SimpleNamespace(prompt_token_count=5, candidates_token_count=7))
    monkeypatch.setattr(llm_client.genai, "Client", Client)
    with budget_scope() as budget:
        result = llm_client._call_gemini_json("Return JSON", [{"inline_data": {"data": base64.b64encode(b"synthetic-image").decode(), "mime_type": "image/png"}}, "text"], "configured-model", 100)
        assert result["patient_name"] == "Synthetic"
        assert budget.snapshot()["output_tokens"] == 7


def test_missing_credentials_fail_fast_without_spending_budget(monkeypatch):
    monkeypatch.setattr(llm_client, "openai_api_key", "")
    monkeypatch.setattr(llm_client, "provider", "openai")
    with budget_scope() as budget:
        with pytest.raises(llm_client.ProviderNotConfigured):
            llm_client.call_llm_json_text_only("JSON", "synthetic")
        assert budget.snapshot()["calls"] == 0


def test_single_keyword_page_is_left_for_the_model():
    from app.agents.segregator import _heuristic_classify_page
    text = "Patient visited the clinic and received an invoice for services rendered on the stated date."
    assert _heuristic_classify_page(0, text, min_score=2) is None
    assert _heuristic_classify_page(0, text)["confidence"] == "low"


def test_rate_limits_are_retried_with_retry_after(monkeypatch):
    monkeypatch.setattr(llm_client, "openai_api_key", "synthetic-test-key")
    monkeypatch.setattr(llm_client, "provider", "openai")
    sleeps, replies = [], [
        httpx.Response(429, headers={"retry-after": "3"}, request=httpx.Request("POST", "https://x")),
        httpx.Response(200, request=httpx.Request("POST", "https://x"), json={"choices": [{"finish_reason": "stop", "message": {"content": '{"ok": true}'}}], "usage": {}}),
    ]
    monkeypatch.setattr(llm_client.httpx, "post", lambda url, **kwargs: replies.pop(0))
    monkeypatch.setattr(llm_client.time, "sleep", sleeps.append)
    with budget_scope() as budget:
        assert llm_client.call_llm_json_text_only("JSON", "synthetic") == {"ok": True}
        assert budget.snapshot()["calls"] == 1, "a retry is the same logical call"
    assert len(sleeps) == 1 and 2.4 <= sleeps[0] <= 3.6


def test_persistent_rate_limits_still_fail_the_attempt(monkeypatch):
    monkeypatch.setattr(llm_client, "openai_api_key", "synthetic-test-key")
    monkeypatch.setattr(llm_client, "provider", "openai")
    monkeypatch.setattr(llm_client.httpx, "post", lambda url, **kwargs: httpx.Response(503, request=httpx.Request("POST", url)))
    monkeypatch.setattr(llm_client.time, "sleep", lambda _: None)
    with pytest.raises(llm_client.ProviderTransientError):
        llm_client.call_llm_json_text_only("JSON", "synthetic")


def test_budget_grows_with_page_count():
    with budget_scope(pages=10) as budget:
        snapshot = budget.max_calls, budget.max_output_tokens
    with budget_scope() as base:
        assert snapshot == (base.max_calls+10, base.max_output_tokens+20480)
