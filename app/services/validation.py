"""Versioned review findings; successful execution never implies approval."""
import hashlib
import re
import unicodedata
from collections import Counter
from datetime import date
from decimal import Decimal
from pydantic import ValidationError
from app.core.config import settings
from app.core.money import money, TOLERANCE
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
    identity, bill, discharge = (data.get(key, {}) for key in ("identity", "itemized_bill", "discharge_summary"))
    if identity.get("patient_name") and bill.get("patient_name") and normalize(identity["patient_name"]) != normalize(bill["patient_name"]):
        add("patient_mismatch", ["identity.patient_name", "itemized_bill.patient_name"], "Patient identity differs between documents.")
    for field in ("policy_number", "patient_name"):
        values = [(section, payload.get(field)) for section, payload in data.items() if isinstance(payload, dict) and payload.get(field)]
        if len({normalize(value) for _, value in values}) > 1 and field == "policy_number":
            add("policy_mismatch", [f"{section}.{field}" for section, _ in values], "Policy identifiers differ between documents.")
    parsed = {}
    for section, fields in (("discharge_summary", ("admission_date", "discharge_date")), ("itemized_bill", ("bill_date",))):
        for field in fields:
            value = data.get(section, {}).get(field)
            if value:
                try: parsed[field] = parse_date(value)
                except ValueError: add("ambiguous_date", [f"{section}.{field}"], "Date cannot be normalized unambiguously.")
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
        add("invalid_bill_schema", [prefix], "Billing fields do not match the monetary schema.")
        return
    zero = Decimal("0")
    if model.line_items:
        total = money(sum((item.amount for item in model.line_items), zero))
        expected_subtotal = model.subtotal if model.subtotal is not None else total
        if model.subtotal is not None and abs(total-model.subtotal) > TOLERANCE:
            add("line_sum_mismatch", [f"{prefix}.line_items", f"{prefix}.subtotal"], "Line items do not reconcile with subtotal.")
        expected_total = expected_subtotal+(model.tax or zero)-(model.discount or zero)
        if model.total_amount is not None and abs(expected_total-model.total_amount) > TOLERANCE:
            add("total_mismatch", [f"{prefix}.total_amount", f"{prefix}.line_items"], "Bill total does not reconcile with charges, tax, and discount.")
        counts = Counter((normalize(item.description), item.date, item.quantity, item.unit_price, item.amount) for item in model.line_items)
        if any(count > 1 for count in counts.values()):
            add("duplicate_charge", [f"{prefix}.line_items"], "Repeated charges require review.")
    if model.total_amount is not None and model.insurance_payment is not None and model.patient_responsibility is not None:
        paid = model.insurance_payment+(model.advance_paid or zero)+model.patient_responsibility
        if abs(model.total_amount-paid) > TOLERANCE:
            fields = ["total_amount", "insurance_payment", "advance_paid", "patient_responsibility"]
            add("payment_mismatch", [f"{prefix}.{field}" for field in fields], "Insurer payment, advance and patient balance do not reconcile with the total.")
    if any(getattr(model, field) is not None and getattr(model, field) < 0 for field in ("subtotal", "tax", "discount", "total_amount", "insurance_payment", "advance_paid", "patient_responsibility")):
        add("negative_amount", [prefix], "Negative amounts require a supported adjustment profile.")
