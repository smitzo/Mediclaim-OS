"""Itemized bill extraction node.

Each billing page is extracted on its own and pages are grouped into documents:
a page continues the previous document when it directly follows it, has the
same document type and either repeats the bill number or prints none. The
largest itemized bill is the primary bill (`itemized_bill`); every document is
listed in `billing_documents`. Investigation reports are routed here but never
produce charges.

Pages carry printed values only. A missing total is calculated once, for the
whole document: a page's own sum is not the bill's total.
"""

from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from contextvars import copy_context
from decimal import Decimal
from typing import Any

from app.agents.common import ExtractionAgent
from app.core.config import settings
from app.core.schemas import BillLineItem, ClaimState, ItemizedBillData
from app.utils.text_extractors import read_printed_bill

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

CHARGE_DOC_TYPES = {"itemized_bill", "cash_receipt"}
HEADER_FIELDS = ("currency", "bill_number", "bill_date", "hospital_name", "patient_name", "payment_method")
# Totals are printed at the end of a document, so later pages win.
TOTAL_FIELDS = ("subtotal", "tax", "discount", "insurance_payment", "advance_paid", "total_amount", "patient_responsibility")


class BillDraft:
    """One billing document while its pages are being joined."""

    def __init__(self, document_type: str):
        self.document_type = document_type
        self.pages: list[int] = []
        self.values: dict[str, Any] = {"line_items": [], "extra_fields": {}}

    def continues_on(self, page: int, document_type: str, payload: dict[str, Any]) -> bool:
        if page != self.pages[-1] + 1 or document_type != self.document_type:
            return False
        number, current = _key(payload.get("bill_number")), _key(self.values.get("bill_number"))
        return not number or not current or number == current

    def add(self, page: int, payload: dict[str, Any]) -> None:
        self.pages.append(page)
        for field in HEADER_FIELDS:
            if self.values.get(field) in (None, "") and payload.get(field) not in (None, ""):
                self.values[field] = payload[field]
        for field in TOTAL_FIELDS:
            if payload.get(field) is not None:
                self.values[field] = payload[field]
        self.values["line_items"] += payload.get("line_items") or []
        self.values["extra_fields"] |= payload.get("extra_fields") or {}

    def build(self) -> ItemizedBillData:
        values = {**self.values, "line_items": [_line_item(item) for item in self.values["line_items"]]}
        return ItemizedBillData(**values, document_type=self.document_type, source_pages=self.pages).with_total()


class BillAgent(ExtractionAgent):
    name, label, section, output = "bill_agent", "Bill", "itemized_bill", "bill_data"

    def pages(self, state: ClaimState) -> list[int]:
        types = _page_types(state)
        return [page for page in super().pages(state) if types.get(page) in CHARGE_DOC_TYPES]

    def from_model(self, state: ClaimState, pages: list[int], reasons: list[str]) -> list[ItemizedBillData]:
        """Read pages side by side: each is an independent model call, and long bills have many."""
        with ThreadPoolExecutor(max_workers=max(1, settings.provider_parallel_pages)) as pool:
            # Each call runs in a copy of this context, which carries the claim's provider budget.
            calls = {page: pool.submit(copy_context().run, self._model_page, state, page, reasons) for page in pages}
            try:
                payloads = {page: call.result() for page, call in calls.items()}
            except BaseException:
                pool.shutdown(wait=False, cancel_futures=True)
                raise
        return _documents(payloads, _page_types(state))

    def _model_page(self, state: ClaimState, page: int, reasons: list[str]) -> dict[str, Any]:
        context = self.context(state, [page], reasons, f"page {page + 1}")
        return self.ask(BILL_SYSTEM, f"Page: {page}", context, state, [page], max_tokens=2048)

    def from_text(self, state: ClaimState, pages: list[int], reasons: list[str]) -> list[ItemizedBillData]:
        payloads = {page: read_printed_bill(state.page_texts.get(page) or "").model_dump() for page in pages}
        return _documents(payloads, _page_types(state))

    def outputs(self, data: list[ItemizedBillData]) -> dict[str, Any]:
        return {"bill_data": _primary(data), "billing_documents": data}


def _page_types(state: ClaimState) -> dict[int, str]:
    return {page.page_number: page.document_type for page in state.segregator_output.pages}


def _documents(payloads: dict[int, dict[str, Any]], page_types: dict[int, str]) -> list[ItemizedBillData]:
    drafts: list[BillDraft] = []
    for page, payload in payloads.items():
        if not drafts or not drafts[-1].continues_on(page, page_types[page], payload):
            drafts.append(BillDraft(page_types[page]))
        drafts[-1].add(page, payload)
    return [draft.build() for draft in drafts]


def _key(value: Any) -> str:
    return re.sub(r"[\W_]+", "", str(value or "")).casefold()


def _line_item(item: dict[str, Any]) -> BillLineItem:
    try:
        return BillLineItem(**{key: value for key, value in item.items() if key in BillLineItem.model_fields})
    except Exception:
        raise ValueError("Model returned an invalid billing line item.") from None


def _primary(documents: list[ItemizedBillData]) -> ItemizedBillData | None:
    """The hospital bill: the itemized bill with the largest total (receipts only if nothing else)."""
    bills = [doc for doc in documents if doc.document_type == "itemized_bill"] or documents
    return max(bills, key=lambda doc: doc.total_amount or Decimal("0"), default=None)


bill_agent = BillAgent()
