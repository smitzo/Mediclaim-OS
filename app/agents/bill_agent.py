"""Itemized bill extraction node.

Each billing page is extracted on its own and pages are grouped into documents:
a page continues the previous document when it directly follows it, has the
same document type and either repeats the bill number or prints none. The
largest itemized bill is the primary bill (`itemized_bill`); every document is
listed in `billing_documents`. Investigation reports are routed here but never
produce charges.
"""

from __future__ import annotations

import logging
import re
from concurrent.futures import ThreadPoolExecutor
from contextvars import copy_context
from decimal import Decimal
from typing import Any, Callable

from app.agents.common import assigned_pages, call_model, clean_payload, doc_types_for, text_context
from app.core.config import settings
from app.core.money import money
from app.core.schemas import BillLineItem, ClaimState, ItemizedBillData
from app.utils.llm_client import ProviderTransientError, as_untrusted, provider_configured
from app.utils.text_extractors import extract_bill_data_from_text

logger = logging.getLogger(__name__)

BILL_SYSTEM = """You extract medical billing data from one page of a hospital bill, pharmacy invoice or payment receipt.

Return one JSON object with exactly these keys:
- currency: ISO code such as "INR" (Rs., Rs and the rupee sign mean INR), or null
- bill_number, bill_date, hospital_name, patient_name, payment_method: string copied as printed, or null.
  For a receipt, bill_number is the receipt number.
- line_items: list of {"date", "description", "quantity", "unit_price", "amount"}; one entry per printed
  charge row ([] if none), including the last row before a carried-forward or total line.
  Laboratory result values are not charges.
- subtotal: gross total of the charges, before discounts, or null
- discount, tax: number or null
- total_amount: the net bill after discounts; for a receipt, the amount received. A carried-forward
  figure is not a total; use null when the page prints no final total.
- insurance_payment: amount approved or paid by the insurer or TPA, or null
- advance_paid: advance or deposit already received from the patient, or null
- patient_responsibility: balance payable by the patient, or null
- extra_fields: object with at most 5 important values not covered above ({} if none)

Amounts are plain numbers without grouping separators (2,43,200.25 becomes 243200.25).
Do not add commentary or markdown."""

BILL_DOC_TYPES = doc_types_for("bill_agent")
CHARGE_DOC_TYPES = {"itemized_bill", "cash_receipt"}
HEADER_FIELDS = ("currency", "bill_number", "bill_date", "hospital_name", "patient_name", "payment_method")
# Totals are printed at the end of a document, so later pages win.
TOTAL_FIELDS = ("subtotal", "tax", "discount", "insurance_payment", "advance_paid", "total_amount", "patient_responsibility")

PageExtractor = Callable[[int], dict[str, Any]]


def bill_agent(state: ClaimState) -> dict:
    logger.info("[Bill Agent] Stage started")
    if state.segregator_output is None:
        return {"errors": ["Bill Agent: segregator output not available"]}

    pages = assigned_pages(state, BILL_DOC_TYPES)
    logger.info("[Bill Agent] Assigned %d page(s)", len(pages))
    if not pages:
        return {"bill_data": None}

    page_types = _page_types(state)
    charge_pages = [page for page in pages if page_types.get(page) in CHARGE_DOC_TYPES]
    if not charge_pages:
        logger.info("[Bill Agent] Only investigation reports assigned - no charges to extract")
        return {"bill_data": None}

    errors: list[str] = []
    if provider_configured():
        reasons: list[str] = []
        try:
            documents = _documents(charge_pages, page_types, _model_pages(state, charge_pages, reasons).__getitem__)
            return _result(documents, "model", reasons)
        except ProviderTransientError:
            raise
        except Exception:
            logger.error("[Bill Agent] Model extraction failed; using text rules")
            errors.append("Bill extraction unavailable.")

    def text_page(page: int) -> dict[str, Any]:
        return extract_bill_data_from_text(state.page_texts.get(page) or "").model_dump()

    result = _result(_documents(charge_pages, page_types, text_page), "text",
                     ["itemized_bill: extracted by text rules without a model"])
    result["errors"] = errors
    return result


def _model_page(state: ClaimState, page: int, reasons: list[str]) -> dict[str, Any]:
    context, truncated = text_context(state, [page])
    if truncated:
        reasons.append(f"itemized_bill: page {page + 1} text exceeded the model context budget")
    logger.info("[Bill Agent] Extracting page %d", page)
    return clean_payload(call_model(BILL_SYSTEM, f"Page: {page}\n\nPage text:\n{as_untrusted(context)}", state, [page], 2048))


def _model_pages(state: ClaimState, pages: list[int], reasons: list[str]) -> dict[int, dict[str, Any]]:
    """Extract pages side by side: each is an independent model call, and long bills have many."""
    with ThreadPoolExecutor(max_workers=max(1, settings.provider_parallel_pages)) as pool:
        # Each call runs in a copy of this context, which carries the claim's provider budget.
        calls = {page: pool.submit(copy_context().run, _model_page, state, page, reasons) for page in pages}
        try:
            return {page: call.result() for page, call in calls.items()}
        except BaseException:
            pool.shutdown(wait=False, cancel_futures=True)
            raise


def _result(documents: list[ItemizedBillData], method: str, reasons: list[str]) -> dict[str, Any]:
    primary = _primary(documents)
    logger.info("[Bill Agent] Extraction complete | documents=%d | primary_line_items=%d",
                len(documents), len(primary.line_items) if primary else 0)
    return {"bill_data": primary, "billing_documents": documents,
            "extraction_methods": {"itemized_bill": method}, "review_reasons": reasons}


def _page_types(state: ClaimState) -> dict[int, str]:
    return {page.page_number: page.document_type for page in state.segregator_output.pages}


def _documents(pages: list[int], page_types: dict[int, str], extract: PageExtractor) -> list[ItemizedBillData]:
    groups: list[tuple[list[int], dict[str, Any]]] = []
    for page in pages:
        payload = extract(page)
        if groups and _continues(groups[-1], page, payload, page_types):
            groups[-1][0].append(page)
            _merge(groups[-1][1], payload)
        else:
            groups.append(([page], _merge({"line_items": [], "extra_fields": {}}, payload)))
    return [_build(group_pages, payload, page_types[group_pages[0]]) for group_pages, payload in groups]


def _continues(group: tuple[list[int], dict[str, Any]], page: int, payload: dict[str, Any], page_types: dict[int, str]) -> bool:
    group_pages, merged = group
    last = group_pages[-1]
    if page != last + 1 or page_types.get(page) != page_types.get(last):
        return False
    number, current = _key(payload.get("bill_number")), _key(merged.get("bill_number"))
    return not number or not current or number == current


def _key(value: Any) -> str:
    return re.sub(r"[\W_]+", "", str(value or "")).casefold()


def _merge(base: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
    for field in HEADER_FIELDS:
        if base.get(field) in (None, "") and incoming.get(field) not in (None, ""):
            base[field] = incoming[field]
    for field in TOTAL_FIELDS:
        if incoming.get(field) is not None:
            base[field] = incoming[field]
    base["line_items"] = [*(base.get("line_items") or []), *(incoming.get("line_items") or [])]
    extra = incoming.get("extra_fields")
    base["extra_fields"] = {**base.get("extra_fields", {}), **(extra if isinstance(extra, dict) else {})}
    return base


def _build(pages: list[int], payload: dict[str, Any], document_type: str) -> ItemizedBillData:
    data = {key: value for key, value in payload.items() if key in ItemizedBillData.model_fields}
    data["line_items"] = _coerce_line_items(payload.get("line_items") or [])
    data["document_type"] = document_type
    data["source_pages"] = pages
    if data.get("total_amount") is None and data["line_items"]:
        data["total_amount"] = money(sum((item.amount for item in data["line_items"]), Decimal("0")))
        data["extra_fields"] = {**data.get("extra_fields", {}), "derived_fields": ["total_amount"]}
    return ItemizedBillData(**data)


def _coerce_line_items(raw_items: list[Any]) -> list[BillLineItem]:
    items: list[BillLineItem] = []
    for item in raw_items:
        payload = item if isinstance(item, dict) else item.model_dump()
        try:
            items.append(BillLineItem(**{key: value for key, value in payload.items() if key in BillLineItem.model_fields}))
        except Exception:
            raise ValueError("Model returned an invalid billing line item.") from None
    return items


def _primary(documents: list[ItemizedBillData]) -> ItemizedBillData | None:
    """The hospital bill: the itemized bill with the largest total (receipts only if nothing else)."""
    bills = [doc for doc in documents if doc.document_type == "itemized_bill"] or documents
    return max(bills, key=lambda doc: doc.total_amount or Decimal("0"), default=None)
