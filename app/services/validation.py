"""Versioned review findings; successful execution never implies approval."""
import hashlib
import re
import unicodedata
from collections import Counter
from datetime import date
from pydantic import ValidationError
from app.core.config import settings
from app.core.money import TOLERANCE
from app.core.schemas import ItemizedBillData, ValidationFinding
from app.services.quality import REQUIRED, missing_fields


def normalize(value):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", str(value)).casefold())


MONTHS = {name: index for index, name in enumerate(("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"), 1)}


def parse_date(value):
    """Parse a printed date. Numeric day/month order follows DATE_ORDER (DMY by default; MDY; or
    STRICT, which rejects dates where both readings are valid). A trailing time is ignored."""
    if not value: return None
    value = re.sub(r"[\sT]+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?$", "", str(value).strip(), flags=re.IGNORECASE)
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value): return date.fromisoformat(value)
    named = re.fullmatch(r"(\d{1,2})[\s/-]+([A-Za-z]{3,9})\.?[\s/,-]+(\d{4})", value)
    if named and named.group(2)[:3].lower() in MONTHS:
        return date(int(named.group(3)), MONTHS[named.group(2)[:3].lower()], int(named.group(1)))
    match = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})", value)
    if match:
        first, second, year = map(int, match.groups())
        order = settings.date_order.upper()
        if first > 12 or (second <= 12 and order == "DMY"): return date(year, second, first)
        if second > 12 or (first <= 12 and order == "MDY"): return date(year, first, second)
    raise ValueError("Date is ambiguous or unsupported.")


def validate_claim(data, evidence=None):
    findings = []
    evidence = evidence or {}
    def add(code, fields, message, severity="error"):
        identifier = hashlib.sha256((code+"|"+"|".join(fields)).encode()).hexdigest()[:20]
        findings.append(ValidationFinding(id=identifier, code=code, severity=severity, fields=fields, evidence=[field for field in fields if field in evidence], message=message))
    for section in REQUIRED:
        for field in missing_fields(section, data.get(section, {})):
            add("required_field_missing", [f"{section}.{field}"], "Required field is missing.")
    for path, item in evidence.items():
        if item.verification == "missing_evidence": add("unsupported_field", [path], "This value was not found in the text of the PDF.")
    identity, bill = data.get("identity", {}), data.get("itemized_bill", {})
    if identity.get("patient_name") and bill.get("patient_name") and normalize(identity["patient_name"]) != normalize(bill["patient_name"]):
        add("patient_mismatch", ["identity.patient_name", "itemized_bill.patient_name"], "The patient name differs between documents.")
    policies = {section: payload["policy_number"] for section, payload in data.items() if isinstance(payload, dict) and payload.get("policy_number")}
    if len({normalize(value) for value in policies.values()}) > 1:
        add("policy_mismatch", [f"{section}.policy_number" for section in policies], "The policy number differs between documents.")
    parsed = {}
    for section, fields in (("discharge_summary", ("admission_date", "discharge_date")), ("itemized_bill", ("bill_date",))):
        for field in fields:
            value = data.get(section, {}).get(field)
            if value:
                try: parsed[field] = parse_date(value)
                except ValueError: add("ambiguous_date", [f"{section}.{field}"], "This date can be read in more than one way, or not at all.")
    if parsed.get("admission_date") and parsed.get("discharge_date") and parsed["admission_date"] > parsed["discharge_date"]:
        add("date_order", ["discharge_summary.admission_date", "discharge_summary.discharge_date"], "Admission is after discharge.")
    _reconcile_bill(bill, "itemized_bill", add)
    primary_pages = bill.get("source_pages")
    for index, document in enumerate(data.get("billing_documents") or []):
        if not primary_pages or document.get("source_pages") != primary_pages:
            _reconcile_bill(document, f"billing_documents.{index}", add)
    return findings


def _reconcile_bill(bill, prefix, add):
    if not bill: return
    try: model = ItemizedBillData.model_validate(bill)
    except ValidationError:
        add("invalid_bill_schema", [prefix], "Some bill amounts could not be read as numbers.")
        return
    if model.line_items:
        if model.subtotal is not None and abs(model.charged-model.subtotal) > TOLERANCE:
            add("line_sum_mismatch", [f"{prefix}.line_items", f"{prefix}.subtotal"], "The charges do not add up to the subtotal.")
        if model.total_amount is not None and abs(model.expected_total-model.total_amount) > TOLERANCE:
            add("total_mismatch", [f"{prefix}.total_amount", f"{prefix}.line_items"], "The charges, tax and discount do not add up to the bill total.")
        counts = Counter((normalize(item.description), item.date, item.quantity, item.unit_price, item.amount) for item in model.line_items)
        if any(count > 1 for count in counts.values()):
            add("duplicate_charge", [f"{prefix}.line_items"], "The same charge is listed more than once.")
    if model.total_amount is not None and model.insurance_payment is not None and model.patient_responsibility is not None:
        paid = model.insurance_payment+(model.advance_paid or 0)+model.patient_responsibility
        if abs(model.total_amount-paid) > TOLERANCE:
            fields = ["total_amount", "insurance_payment", "advance_paid", "patient_responsibility"]
            add("payment_mismatch", [f"{prefix}.{field}" for field in fields], "The insurer payment, advance and patient share do not add up to the total.")
    if any(getattr(model, field) is not None and getattr(model, field) < 0 for field in ("subtotal", "tax", "discount", "total_amount", "insurance_payment", "advance_paid", "patient_responsibility")):
        add("negative_amount", [prefix], "The bill contains a negative amount.")
