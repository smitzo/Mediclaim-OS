from decimal import Decimal

from app.agents import bill_agent as agent
from app.core.schemas import ClaimState, PageClassification, SegregatorOutput
from app.services.validation import validate_claim

PAGES = {
    3: {"bill_number": "SMH/IP/09817", "currency": "INR", "total_amount": 2000, "subtotal": 2000,
        "line_items": [{"description": "Room", "amount": 2000}]},  # carried forward, not the final total
    4: {"bill_number": "SMH/IP/09817", "line_items": [{"description": "Stent", "amount": "1,000.00"}],
        "subtotal": 3000, "discount": 500, "total_amount": 2500, "insurance_payment": 1500, "advance_paid": 600,
        "patient_responsibility": 400},
    5: {"bill_number": "PHARM-1", "currency": "INR", "line_items": [{"description": "Tablets", "amount": 300}], "total_amount": 300},
    7: {"bill_number": "RC-1", "total_amount": 600},
}
TYPES = {3: "itemized_bill", 4: "itemized_bill", 5: "itemized_bill", 6: "investigation_report", 7: "cash_receipt"}


def state():
    pages = [PageClassification(page_number=page, document_type=kind) for page, kind in TYPES.items()]
    doc_map = {}
    for page, kind in TYPES.items():
        doc_map.setdefault(kind, []).append(page)
    return ClaimState(claim_id="synthetic", segregator_output=SegregatorOutput(pages=pages, document_page_map=doc_map),
                      page_texts={page: "synthetic page text " * 10 for page in TYPES})


def run(monkeypatch):
    seen = []
    def fake_model(system, prompt, state_, pages, max_tokens):
        seen.extend(pages)
        return dict(PAGES[pages[0]])
    monkeypatch.setattr(agent, "provider_configured", lambda: True)
    monkeypatch.setattr(agent, "call_model", fake_model)
    return agent.bill_agent(state()), seen


def test_documents_split_by_bill_number_and_totals_come_from_the_last_page(monkeypatch):
    result, seen = run(monkeypatch)
    assert 6 not in seen, "investigation reports never produce charges"
    documents = result["billing_documents"]
    assert [(doc.document_type, doc.source_pages) for doc in documents] == [
        ("itemized_bill", [3, 4]), ("itemized_bill", [5]), ("cash_receipt", [7])]
    hospital = documents[0]
    assert hospital.total_amount == Decimal("2500.00") and len(hospital.line_items) == 2
    assert result["bill_data"] == hospital


def test_every_document_is_reconciled_and_advances_count_as_paid(monkeypatch):
    result, _ = run(monkeypatch)
    data = {"itemized_bill": result["bill_data"].model_dump(mode="json"),
            "billing_documents": [doc.model_dump(mode="json") for doc in result["billing_documents"]]}
    codes = {(finding.code, finding.fields[0].split(".")[0]) for finding in validate_claim(data)}
    assert ("payment_mismatch", "itemized_bill") not in codes
    data["billing_documents"][1]["total_amount"] = "999.00"
    mismatches = [finding.fields for finding in validate_claim(data) if finding.code == "total_mismatch"]
    assert mismatches == [["billing_documents.1.total_amount", "billing_documents.1.line_items"]]


def test_text_rules_group_pages_the_same_way_without_a_model(monkeypatch):
    monkeypatch.setattr(agent, "provider_configured", lambda: False)
    claim = state()
    claim.page_texts = {3: "Bill No: A-1\nRoom 2,000.00", 4: "Bill No: A-1\nTotal Amount INR 2,000.00",
                        5: "Bill No: P-9\nTablets 300.00", 6: "Haemoglobin 13.2", 7: "Receipt No: R-1\nAmount Paid: 600"}
    result = agent.bill_agent(claim)
    assert [doc.source_pages for doc in result["billing_documents"]] == [[3, 4], [5], [7]]
    assert result["bill_data"].total_amount == Decimal("2000.00")
    assert result["review_reasons"]
