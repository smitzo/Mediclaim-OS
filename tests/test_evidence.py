from app.services.evidence import build_evidence


def test_only_exact_source_spans_receive_citations():
    text = "Patient Name: Synthetic Patient\nPolicy: TEST-123"
    evidence = build_evidence({"identity": {"patient_name": "Synthetic Patient", "policy_number": "invented", "email": None}}, {0: text, 1: "invented"}, {"identity_document": [0]}, {"identity": "text"})
    match = evidence["identity.patient_name"]
    assert text[match.span_start:match.span_end] == match.source_value
    assert match.source_page == 1 and match.confidence is None
    assert evidence["identity.policy_number"].verification == "missing_evidence"
    assert evidence["identity.email"].verification == "missing_value"


def test_amounts_and_dates_match_their_printed_forms():
    text = "Net Bill Amount 2,43,200.25\nDiscount 5,000.00\nAdmission: 03/11/2025\nConsultant: Dr. A. Rao, MD (Cardiology)Ward 4"
    data = {"itemized_bill": {"total_amount": "243200.25", "discount": "5000.00", "tax": "200.25"},
            "discharge_summary": {"admission_date": "2025-11-03", "attending_physician": "Dr. A. Rao, MD (Cardiology)"}}
    evidence = build_evidence(data, {0: text}, {"itemized_bill": [0], "discharge_summary": [0]}, {})
    total = evidence["itemized_bill.total_amount"]
    assert total.verification == "text_match" and total.source_value == "2,43,200.25"
    assert evidence["itemized_bill.discount"].source_value == "5,000.00"
    assert evidence["itemized_bill.tax"].verification == "missing_evidence", "a fragment of another amount is not support"
    assert evidence["discharge_summary.admission_date"].source_value == "03/11/2025"
    assert evidence["discharge_summary.attending_physician"].verification == "text_match"


def test_condensed_prose_is_supported_by_overlap_without_a_span():
    text = "Hospital course: patient was taken up for angiography which revealed occlusion of LAD; PTCA performed, monitored in ICCU."
    summary = "Angiography revealed occlusion of LAD; PTCA performed and patient monitored in ICCU"
    evidence = build_evidence({"discharge_summary": {"treatment_summary": summary}}, {0: text}, {"discharge_summary": [0]}, {})
    item = evidence["discharge_summary.treatment_summary"]
    assert item.verification == "token_overlap" and item.span_start is None and item.source_page == 1


def test_primary_bill_is_not_evidenced_twice():
    bill = {"source_pages": [0], "total_amount": "10.00"}
    data = {"itemized_bill": bill, "billing_documents": [bill, {"source_pages": [1], "total_amount": "5.00"}]}
    evidence = build_evidence(data, {0: "Total 10.00", 1: "Paid 5.00"}, {"itemized_bill": [0, 1]}, {"itemized_bill": "model"})
    assert not any(path.startswith("billing_documents.0.") for path in evidence)
    assert evidence["billing_documents.1.total_amount"].source_page == 2
    assert evidence["billing_documents.1.total_amount"].method == "model"


def test_rupee_markers_support_inr():
    evidence = build_evidence({"itemized_bill": {"currency": "INR"}}, {0: "Net Amount Rs. 1,200.00"}, {"itemized_bill": [0]}, {})
    assert evidence["itemized_bill.currency"].source_value == "Rs."
