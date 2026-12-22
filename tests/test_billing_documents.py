from decimal import Decimal

import pytest

from app.agents import bill_agent as agent, common
from app.core.schemas import ClaimState, PageClassification, SegregatorOutput
from app.services.evidence import build_evidence
from app.services.validation import validate_claim
from app.utils.text_extractors import read_printed_bill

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
    monkeypatch.setattr(common, "provider_configured", lambda: True)
    monkeypatch.setattr(common, "call_model", fake_model)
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
    monkeypatch.setattr(common, "provider_configured", lambda: False)
    claim = state()
    claim.page_texts = {3: "Bill No: A-1\nRoom 2,000.00", 4: "Bill No: A-1\nTotal Amount INR 2,000.00",
                        5: "Bill No: P-9\nTablets 300.00", 6: "Haemoglobin 13.2", 7: "Receipt No: R-1\nAmount Paid: 600"}
    result = agent.bill_agent(claim)
    assert [doc.source_pages for doc in result["billing_documents"]] == [[3, 4], [5], [7]]
    assert result["bill_data"].total_amount == Decimal("2000.00")
    assert result["review_reasons"]


def text_bill(monkeypatch, *pages, kinds=None):
    """Run the text rules on consecutive pages, one document type per page (itemized bills by default)."""
    monkeypatch.setattr(common, "provider_configured", lambda: False)
    types = dict(enumerate(kinds or ["itemized_bill"]*len(pages)))
    doc_map = {kind: [page for page, own in types.items() if own == kind] for kind in types.values()}
    claim = ClaimState(claim_id="synthetic", page_texts=dict(enumerate(pages)), segregator_output=SegregatorOutput(
        pages=[PageClassification(page_number=page, document_type=kind) for page, kind in types.items()], document_page_map=doc_map))
    return agent.bill_agent(claim), claim


def total_evidence(result, claim):
    data = {"itemized_bill": result["bill_data"].model_dump(mode="json")}
    evidence = build_evidence(data, claim.page_texts, claim.segregator_output.document_page_map, result["extraction_methods"])
    return evidence["itemized_bill.total_amount"], {finding.code for finding in validate_claim(data, evidence)}


def test_a_missing_total_is_derived_from_every_page_of_the_bill(monkeypatch):
    result, claim = text_bill(monkeypatch, "Bill No: A-1\nRoom charge 100.00", "Bill No: A-1\nLab charge 200.00")
    assert result["bill_data"].total_amount == Decimal("300.00")
    total, codes = total_evidence(result, claim)
    assert total.verification == "derived" and total.source_page is None
    assert "total_mismatch" not in codes


def test_a_total_printed_on_a_later_page_is_not_marked_as_derived(monkeypatch):
    result, claim = text_bill(monkeypatch, "Bill No: A-1\nRoom charge 100.00", "Bill No: A-1\nLab charge 200.00\nTotal Amount: 300.00")
    assert result["bill_data"].total_amount == Decimal("300.00")
    assert "derived_fields" not in result["bill_data"].extra_fields
    total, codes = total_evidence(result, claim)
    assert (total.verification, total.source_page, total.source_value) == ("text_match", 2, "300.00")
    assert "total_mismatch" not in codes


def test_other_documents_do_not_add_charges_to_a_bill(monkeypatch):
    result, _ = text_bill(
        monkeypatch, "Bill No: A-1\nRoom charge 100.00", "Receipt Number: R-1\nCash received 40.00", "Haemoglobin count 13.20",
        "Bill No: B-2\nTablets strip 30.00", "Bill No: C-3\nDressing kit 20.00",
        kinds=["itemized_bill", "cash_receipt", "investigation_report", "itemized_bill", "itemized_bill"])
    assert [(doc.source_pages, doc.total_amount) for doc in result["billing_documents"]] == [
        ([0], Decimal("100.00")), ([1], Decimal("40.00")), ([3], Decimal("30.00")), ([4], Decimal("20.00"))]


@pytest.mark.parametrize("printed, subtotal, total", [
    ("Subtotal: 100.00\nTax: 10.00\nTotal Amount: 110.00", "100.00", "110.00"),
    ("Subtotal 100.00\nDiscount 10.00\nTotal 90.00", "100.00", "90.00"),
    ("Sub Total 100.00\nDiscount 10.00\nGrand Total 90.00", "100.00", "90.00"),
    ("Sub-total 100.00", "100.00", None),
    ("Total 300.00\nAmount Paid 100.00", None, "300.00"),
])
def test_a_subtotal_is_never_read_as_the_total(printed, subtotal, total):
    bill = read_printed_bill("Room charge 100.00\n"+printed)
    assert (bill.subtotal, bill.total_amount) == tuple(value and Decimal(value) for value in (subtotal, total))


def test_a_printed_final_total_reconciles_and_points_to_its_own_line(monkeypatch):
    result, claim = text_bill(monkeypatch, "Bill No: A-1\nRoom charge 100.00\nSubtotal: 100.00\nTax: 10.00\nTotal Amount: 110.00")
    total, codes = total_evidence(result, claim)
    assert total.supporting_text == "Total Amount: 110.00" and not codes & {"total_mismatch", "line_sum_mismatch"}


def test_page_text_is_cut_exactly_at_the_limit():
    texts = {0: "a"*30, 1: "", 2: " b"*20}
    claim = ClaimState(claim_id="synthetic", page_texts=texts)
    full = "\n\n".join(f"Page {page}:\n{text.strip() or '(no extractable text)'}" for page, text in texts.items())
    for limit in range(1, len(full)+3):
        assert common.text_context(claim, [0, 1, 2], limit) == (full[:limit], len(full) > limit)
