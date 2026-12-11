from app.services.validation import validate_claim


def test_conflicting_identity_dates_duplicates_and_totals():
    data = {"identity": {"patient_name": "Synthetic A", "policy_number": "P-1"}, "discharge_summary": {"admission_date": "2026-10-20", "discharge_date": "2026-10-10", "final_diagnosis": "Synthetic", "hospital_name": "Synthetic Hospital"}, "itemized_bill": {"patient_name": "Synthetic B", "bill_date": "01/02/2026", "currency": "INR", "line_items": [{"description": "Test", "amount": "0.10"}, {"description": "Test", "amount": "0.10"}], "total_amount": "0.30"}}
    codes = {item.code for item in validate_claim(data)}
    assert {"patient_mismatch", "date_order", "duplicate_charge", "total_mismatch"} <= codes
    assert "ambiguous_date" not in codes, "dd/mm/yyyy is read day-first by default"
    assert all(item.id and item.fields for item in validate_claim(data))


def test_printed_date_forms_and_strict_order(monkeypatch):
    from datetime import date
    from app.services import validation
    assert validation.parse_date("03/11/2025 22:40") == date(2025, 11, 3)
    assert validation.parse_date("12-Feb-2026") == date(2026, 2, 12)
    assert validation.parse_date("5 January 2026") == date(2026, 1, 5)
    assert validation.parse_date("13/01/2026") == date(2026, 1, 13)
    monkeypatch.setattr(validation.settings, "date_order", "STRICT")
    data = {"itemized_bill": {"bill_date": "01/02/2026", "currency": "INR"}}
    assert "ambiguous_date" in {item.code for item in validate_claim(data)}


def test_rupee_markers_mean_inr():
    from app.core.schemas import ItemizedBillData
    assert {ItemizedBillData(currency=value).currency for value in ("Rs.", "₹", "inr", "INR")} == {"INR"}
    assert ItemizedBillData(currency="dollars").currency is None


def test_normalized_identity_and_exact_money():
    data = {"identity": {"patient_name": " Synthetic Patient ", "policy_number": "P-1"}, "itemized_bill": {"patient_name": "synthetic patient", "currency": "INR", "line_items": [{"description": "a", "amount": "0.10"}, {"description": "b", "amount": "0.20"}], "total_amount": "0.30"}}
    codes = {item.code for item in validate_claim(data)}
    assert "patient_mismatch" not in codes
    assert "total_mismatch" not in codes
