"""Source evidence for extracted values. A match is support, not calibrated confidence.

A value is supported when it appears on the pages its section came from, either
literally or in an equivalent printed form (2,43,200.25 for 243200.25, 03/11/2025
for 2025-11-03). Long prose that a model condensed is supported by token overlap
and never gets a character span.
"""
import re
from datetime import date

from app.core.schemas import FieldEvidence

SECTION_TYPES = {
    "identity": ("identity_document", "claim_forms", "cheque_or_bank_details"),
    "discharge_summary": ("discharge_summary", "prescription"),
    "itemized_bill": ("itemized_bill", "cash_receipt", "investigation_report"),
    "billing_documents": ("itemized_bill", "cash_receipt"),
}
# Pipeline metadata, not values read from the document.
NOT_EXTRACTED = {"extra_fields", "source_pages", "document_type"}
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
PROSE_MIN_WORDS = 8
PROSE_MIN_OVERLAP = 0.8


def leaves(value, path=""):
    if isinstance(value, dict):
        for key, item in value.items():
            if key not in NOT_EXTRACTED: yield from leaves(item, f"{path}.{key}" if path else key)
    elif isinstance(value, list):
        for index, item in enumerate(value): yield from leaves(item, f"{path}.{index}")
    else: yield path, value


def build_evidence(data, texts, document_map, methods):
    evidence = {}
    primary_pages = (data.get("itemized_bill") or {}).get("source_pages")
    for path, value in leaves(data):
        section = path.split(".")[0]
        if section == "billing_documents" and primary_pages and _owner(data, path).get("source_pages") == primary_pages:
            continue  # the primary bill is already evidenced under itemized_bill
        method = methods.get("itemized_bill" if section == "billing_documents" else section, "unknown")
        entry = FieldEvidence(field=path, normalized_value=value, method=method,
                              verification="missing_value" if value is None or value == "" else "missing_evidence")
        if value is not None and value != "":
            entry = _locate(entry, value, _search_pages(data, path, document_map), texts)
        if path.split(".")[-1] in _owner(data, path).get("extra_fields", {}).get("derived_fields", []):
            entry = entry.model_copy(update={"method": "derived", "verification": "derived", "source_page": None, "source_value": None, "supporting_text": None, "span_start": None, "span_end": None})
        evidence[path] = entry
    return evidence


def evidence_maps(evidence):
    """The two per-field summaries in processing_summary; both follow from the evidence itself."""
    return {
        "field_confidence": {path: None for path in evidence},
        "field_citations": {path: {"source_pages": [item.source_page], "source": "text_span", "supporting_text": item.supporting_text}
                            for path, item in evidence.items() if item.verification == "text_match"},
    }


def _locate(entry, value, pages, texts):
    for pattern in _patterns(value):
        for page in pages:
            text = texts.get(page, "")
            match = re.search(pattern, text, re.IGNORECASE)
            if match:
                line_start = text.rfind("\n", 0, match.start())+1
                line_end = text.find("\n", match.end())
                return entry.model_copy(update={"source_page": page+1, "source_value": match.group(), "supporting_text": text[line_start:line_end if line_end != -1 else len(text)],
                                                "span_start": match.start(), "span_end": match.end(), "verification": "text_match"})
    words = _words(value)
    if len(str(value).split()) >= PROSE_MIN_WORDS and words:
        best = max(pages, key=lambda page: len(words & _words(texts.get(page, ""))), default=None)
        if best is not None and len(words & _words(texts.get(best, "")))/len(words) >= PROSE_MIN_OVERLAP:
            return entry.model_copy(update={"source_page": best+1, "verification": "token_overlap"})
    return entry


def _patterns(value):
    """Regexes for the printed forms of a value, most literal first."""
    text = str(value).strip()
    forms = [text]
    if re.fullmatch(r"-?\d+(?:\.\d+)?", text):
        return [r"(?<![\d,])(?<!\d\.)"+re.escape(form)+r"(?!\d|[.,]\d)" for form in _money_forms(text)]
    if text == "INR":
        return [_literal("INR"), r"(?<!\w)Rs\.?(?=\s*\d)", r"₹", r"(?<!\w)rupees(?!\w)"]
    iso = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", text)
    if iso:
        day = date(*map(int, iso.groups()))
        forms += [day.strftime("%d/%m/%Y"), day.strftime("%d-%m-%Y"), f"{day.day} {MONTHS[day.month-1]} {day.year}",
                  f"{day.day:02d}-{MONTHS[day.month-1]}-{day.year}", f"{day.day} {day.strftime('%B')} {day.year}"]
    return [_literal(form) for form in forms]


def _literal(form):
    pattern = r"\s+".join(re.escape(piece) for piece in form.split())
    if re.match(r"\w", form): pattern = r"(?<!\w)"+pattern
    if re.search(r"\w$", form): pattern += r"(?!\w)"
    return pattern


def _money_forms(text):
    sign = "-" if text.startswith("-") else ""
    whole, _, cents = text.lstrip("-").partition(".")
    wholes = [whole, f"{int(whole):,}", _lakh(whole)]
    forms = [sign+w+("."+cents if cents else "") for w in dict.fromkeys(wholes)]
    if cents and set(cents) == {"0"}:
        forms += [sign+w for w in dict.fromkeys(wholes)]
    return forms


def _lakh(whole):
    if len(whole) <= 3: return whole
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while len(head) > 2:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return ",".join([head, *groups, tail]) if head else ",".join([*groups, tail])


def _words(text):
    return {word for word in re.findall(r"[a-z0-9]+", str(text).casefold()) if len(word) >= 3}


def _owner(data, path):
    """The extracted object a field belongs to: a section, or one entry of billing_documents."""
    parts = path.split(".")
    owner = data.get(parts[0], {})
    if parts[0] == "billing_documents" and len(parts) > 1 and parts[1].isdigit():
        owner = owner[int(parts[1])]
    return owner if isinstance(owner, dict) else {}


def _search_pages(data, path, document_map):
    """A billing document is matched only against its own pages; other sections against their page types."""
    own = _owner(data, path).get("source_pages")
    if own:
        return list(own)
    section = path.split(".")[0]
    return sorted({page for kind in SECTION_TYPES.get(section, ()) for page in document_map.get(kind, [])})
