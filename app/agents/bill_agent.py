"""Itemized bill extraction node."""

from __future__ import annotations

import logging
from typing import Any

from app.agents.common import assigned_pages, call_model, doc_types_for, text_context
from app.core.schemas import BillLineItem, ClaimState, ItemizedBillData
from app.utils.llm_client import ProviderTransientError, provider_configured
from app.utils.text_extractors import extract_bill_data_from_text

logger = logging.getLogger(__name__)

BILL_SYSTEM = """You extract medical billing data from itemized bills, receipts, and investigation reports.

Return one JSON object with exactly these keys:
- currency: ISO code such as "INR" (Rs., Rs and the rupee sign mean INR), or null
- bill_number, bill_date, hospital_name, patient_name, payment_method: string copied as printed, or null
- line_items: list of {"date", "description", "quantity", "unit_price", "amount"}; one entry per printed
  charge row ([] if none), including the last row before a carried-forward or total line.
  Laboratory result values are not charges. Carried-forward amounts are not totals.
- subtotal, tax, discount, insurance_payment, total_amount, patient_responsibility: number or null
- extra_fields: object with at most 5 important values not covered above ({} if none)

Amounts are plain numbers without grouping separators (2,43,200.25 becomes 243200.25).
total_amount is the net bill after discounts. Do not add commentary or markdown."""

BILL_DOC_TYPES = doc_types_for("bill_agent")


def bill_agent(state: ClaimState) -> dict:
    logger.info("[Bill Agent] Stage started")
    if state.segregator_output is None:
        return {"errors": ["Bill Agent: segregator output not available"]}

    pages = assigned_pages(state, BILL_DOC_TYPES)
    logger.info("[Bill Agent] Assigned %d page(s)", len(pages))
    if not pages:
        return {"bill_data": None}

    errors: list[str] = []
    if provider_configured():
        try:
            merged, reasons = _extract_billing_pages(state, pages)
            bill = _build_bill_data(merged)
            logger.info("[Bill Agent] Extraction complete | line_items=%d", len(bill.line_items))
            return {"bill_data": bill, "extraction_methods": {"itemized_bill": "model"}, "review_reasons": reasons}
        except ProviderTransientError:
            raise
        except Exception:
            logger.error("[Bill Agent] Model extraction failed; using text rules")
            errors.append("Bill extraction unavailable.")

    context, _ = text_context(state, pages)
    return {
        "bill_data": extract_bill_data_from_text(context),
        "extraction_methods": {"itemized_bill": "text"},
        "review_reasons": ["itemized_bill: extracted by text rules without a model"],
        "errors": errors,
    }


def _extract_billing_pages(state: ClaimState, pages: list[int]) -> tuple[dict[str, Any], list[str]]:
    merged: dict[str, Any] = {"line_items": [], "extra_fields": {}}
    reasons: list[str] = []
    for page in pages:
        context, truncated = text_context(state, [page])
        if truncated:
            reasons.append(f"itemized_bill: page {page + 1} text exceeded the model context budget")
        logger.info("[Bill Agent] Extracting page %d", page)
        prompt = f"Claim ID: {state.claim_id}\nPage: {page}\n\nPage text:\n{context}"
        merged = _merge_bill_payloads(merged, call_model(BILL_SYSTEM, prompt, state, [page], 2048))
    return merged, reasons


def _merge_bill_payloads(base: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
    scalar_fields = [
        "currency",
        "bill_number",
        "bill_date",
        "hospital_name",
        "patient_name",
        "subtotal",
        "tax",
        "discount",
        "insurance_payment",
        "total_amount",
        "patient_responsibility",
        "payment_method",
    ]
    for field in scalar_fields:
        if base.get(field) is None and incoming.get(field) is not None:
            base[field] = incoming[field]

    base["line_items"] = [*(base.get("line_items") or []), *(incoming.get("line_items") or [])]
    base["extra_fields"] = {**(base.get("extra_fields") or {}), **(incoming.get("extra_fields") or {})}

    if base.get("total_amount") is None:
        computed_total = sum(item.amount for item in _coerce_line_items(base["line_items"]))
        if computed_total:
            base["total_amount"] = computed_total
            base["extra_fields"]["derived_fields"] = ["total_amount"]

    return base


def _build_bill_data(result: dict[str, Any]) -> ItemizedBillData:
    valid_fields = ItemizedBillData.model_fields.keys()
    filtered = {k: v for k, v in result.items() if k in valid_fields or k == "extra_fields"}
    filtered["line_items"] = _coerce_line_items(result.get("line_items") or [])
    return ItemizedBillData(**filtered)


def _coerce_line_items(raw_items: list[Any]) -> list[BillLineItem]:
    line_items: list[BillLineItem] = []
    for item in raw_items:
        try:
            payload = item if isinstance(item, dict) else item.model_dump()
            line_items.append(BillLineItem(**{
                key: value for key, value in payload.items() if key in BillLineItem.model_fields
            }))
        except Exception as exc:
            if isinstance(exc, ProviderTransientError): raise
            raise ValueError("Model returned an invalid billing line item.") from None
    return line_items
