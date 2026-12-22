import json
from pathlib import Path
import fitz
from app.api import routes
from app.workers import tasks
from app.services.processor import process_claim_pdf
from app.utils.pdf_utils import get_page_count
from tests.test_tenant_access import login


def synthetic_pdf(case_index=0):
    case = json.loads(Path("evaluation/synthetic_claims.json").read_text())["cases"][case_index]
    with fitz.open() as pdf:
        for document in case["documents"]:
            pdf.new_page().insert_textbox(fitz.Rect(50, 50, 550, 750), document["text"], fontsize=11)
        return pdf.tobytes()


def test_real_graph_worker_api_and_review_without_external_calls(client, monkeypatch):
    login(client)
    monkeypatch.setattr(tasks, "storage", routes.storage)
    monkeypatch.setattr(tasks, "process_claim_pdf", process_claim_pdf)
    def forbidden(*args, **kwargs): raise AssertionError("Complete synthetic text should not require a provider.")
    for name in ("app.agents.common.call_llm_json", "app.agents.common.call_llm_json_text_only", "app.agents.segregator.call_llm_json"):
        monkeypatch.setattr(name, forbidden)
    response = client.post("/api/claims", data={"claim_id": "Synthetic Integration"}, files={"file": ("synthetic.pdf", synthetic_pdf())})
    assert response.status_code == 202
    job = response.json()["job"]["job_id"]
    assert tasks.process_claim_job.run(job)["status"] == "completed"
    assert tasks.process_claim_job.run(job)["status"] == "ignored"
    result = client.get(f"/api/claims/{job}/result").json()
    assert result["extracted_data"]["itemized_bill"]["total_amount"] == "0.30"
    assert len(result["extracted_data"]["itemized_bill"]["line_items"]) == 2
    assert result["processing_summary"]["provider_usage"]["calls"] == 0
    assert not result["validation_findings"], result["validation_findings"]
    assert result["status"] == "needs_review", "text-rule results are never plain success"
    assert client.get(f"/api/claims/{job}").json()["review_required"]
    assert [item["job_id"] for item in client.get("/api/claims?review_required=true").json()] == [job]
    response = client.put(f"/api/claims/{job}/review", json={"expected_version": 0, "result_version": 1, "status": "approved"})
    assert response.status_code == 200, response.text
    assert response.json()["reviewer"] == "alpha"
    assert not client.get(f"/api/claims/{job}").json()["review_required"]
    assert client.get("/api/claims?review_required=true").json() == []
    assert client.get(f"/api/claims/{job}/document").content.startswith(b"%PDF")


def test_conflicting_complete_documents_require_review():
    result = process_claim_pdf("Synthetic contradictory claim", synthetic_pdf(1))
    assert result.status == "needs_review"
    assert result.processing_summary["quality"]["requires_review"]
    assert "patient_mismatch" in {finding.code for finding in result.validation_findings}


def test_text_rules_without_a_model_always_require_review():
    result = process_claim_pdf("Synthetic text-only claim", synthetic_pdf(0))
    quality = result.processing_summary["quality"]
    assert quality["requires_review"]
    assert any("text rules" in reason for reason in quality["review_reasons"])
    assert {item.method for item in result.field_evidence.values()} <= {"text", "derived", "unknown"}


def test_configured_model_is_used_even_when_text_rules_look_complete(monkeypatch):
    calls = []
    def model(system_prompt, prompt, max_tokens=0):
        if "expert medical document analyst" in system_prompt:
            return {"pages": [{"document_type": "identity_document", "confidence": "high"}]}
        calls.append(system_prompt.split("\n", 1)[0])
        if "identity" in system_prompt:
            return {"patient_name": "Synthetic Patient", "policy_number": "TEST-001"}
        if "clinical" in system_prompt:
            return {"admission_date": "2026-10-01", "discharge_date": "2026-10-03", "final_diagnosis": "Synthetic condition",
                    "hospital_name": "Example Hospital"}
        return {"currency": "INR", "bill_number": "BILL-001", "line_items": [{"description": "Consultation", "amount": 0.30}],
                "total_amount": 0.30}
    for module in ("app.agents.common", "app.agents.segregator"):
        monkeypatch.setattr(module+".provider_configured", lambda: True)
    monkeypatch.setattr("app.agents.common.call_llm_json_text_only", model)
    monkeypatch.setattr("app.agents.segregator.call_llm_json", lambda system_prompt, messages, max_tokens=0: model(system_prompt, "", max_tokens))
    result = process_claim_pdf("Synthetic model claim", synthetic_pdf(0))
    assert len(calls) == 3
    assert result.status != "partial" and not result.errors
    assert result.extracted_data["itemized_bill"]["line_items"] == [
        {"date": None, "description": "Consultation", "quantity": None, "unit_price": None, "amount": "0.30"}]
    assert {result.field_evidence[path].method for path in ("identity.patient_name", "itemized_bill.total_amount")} == {"model"}


def test_pages_are_counted_once_per_claim(monkeypatch):
    from app.agents import segregator
    from app.utils import pdf_utils
    counted = []
    def count(content):
        counted.append(1)
        return get_page_count(content)
    for module in (pdf_utils, segregator):
        monkeypatch.setattr(module, "get_page_count", count)
    result = process_claim_pdf("Synthetic page count", synthetic_pdf(0))
    assert len(counted) == 1 and result.processing_summary["total_pages"] == len(result.page_classification) == 3
