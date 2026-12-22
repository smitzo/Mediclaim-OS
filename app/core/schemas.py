"""
Pydantic schemas for the claim processing pipeline.
"""

from __future__ import annotations
import operator
from typing import Annotated, Any, Literal, Optional
from pydantic import BaseModel, BeforeValidator, Field
from decimal import Decimal
from app.core.money import Money, money


# ---------------------------------------------------------------------------
# Document type literals
# ---------------------------------------------------------------------------

DOCUMENT_TYPES = [
    "claim_forms",
    "cheque_or_bank_details",
    "identity_document",
    "itemized_bill",
    "discharge_summary",
    "prescription",
    "investigation_report",
    "cash_receipt",
    "other",
]

# Document types handled by extraction agents
AGENT_DOCUMENT_MAP = {
    "identity_document": "id_agent",
    "claim_forms": "id_agent",          # claim forms contain patient identity info
    "discharge_summary": "discharge_agent",
    "prescription": "discharge_agent",  # prescriptions tie to discharge summary
    "itemized_bill": "bill_agent",
    "cash_receipt": "bill_agent",       # receipts tie to billing
    "investigation_report": "bill_agent",  # lab reports often accompany billing
    "cheque_or_bank_details": "id_agent",
    "other": "id_agent",
}


# ---------------------------------------------------------------------------
# Segregator output
# ---------------------------------------------------------------------------

class PageClassification(BaseModel):
    page_number: int
    document_type: str
    confidence: str = Field(default="high", description="high | medium | low")
    description: str = ""


class SegregatorOutput(BaseModel):
    pages: list[PageClassification] = Field(default_factory=list)
    # Maps document_type → list of 0-indexed page numbers
    document_page_map: dict[str, list[int]] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Extraction agent outputs
# ---------------------------------------------------------------------------

class IdentityData(BaseModel):
    patient_name: Optional[str] = None
    date_of_birth: Optional[str] = None
    gender: Optional[str] = None
    blood_group: Optional[str] = None
    address: Optional[str] = None
    contact_number: Optional[str] = None
    email: Optional[str] = None
    id_number: Optional[str] = None
    policy_number: Optional[str] = None
    insurance_provider: Optional[str] = None
    bank_account_number: Optional[str] = None
    bank_name: Optional[str] = None
    ifsc_routing_number: Optional[str] = None
    swift_code: Optional[str] = None
    extra_fields: dict[str, Any] = Field(default_factory=dict)


class DischargeSummaryData(BaseModel):
    admission_date: Optional[str] = None
    discharge_date: Optional[str] = None
    length_of_stay: Optional[str] = None
    admission_diagnosis: Optional[str] = None
    final_diagnosis: Optional[str] = None
    attending_physician: Optional[str] = None
    hospital_name: Optional[str] = None
    mrn: Optional[str] = None
    treatment_summary: Optional[str] = None
    discharge_medications: list[str] = Field(default_factory=list)
    follow_up_instructions: Optional[str] = None
    condition_at_discharge: Optional[str] = None
    prescriptions: list[dict[str, Any]] = Field(default_factory=list)
    extra_fields: dict[str, Any] = Field(default_factory=dict)


class BillLineItem(BaseModel):
    date: Optional[str] = None
    description: str
    quantity: Optional[Decimal] = Field(default=None, allow_inf_nan=False, ge=0)
    unit_price: Optional[Money] = None
    amount: Money


CURRENCY_ALIASES = {"rs": "INR", "rs.": "INR", "₹": "INR", "rupee": "INR", "rupees": "INR", "inr": "INR"}


def normalise_currency(value: Any) -> Optional[str]:
    """Rs./₹ mean INR; other values must already be an ISO code, else the currency is unknown."""
    if value is None:
        return None
    text = str(value).strip()
    if text.casefold() in CURRENCY_ALIASES:
        return CURRENCY_ALIASES[text.casefold()]
    return text.upper() if len(text) == 3 and text.isalpha() else None


class ItemizedBillData(BaseModel):
    document_type: Optional[str] = None
    # 0-indexed, like page_classification.page_number
    source_pages: list[int] = Field(default_factory=list)
    currency: Annotated[Optional[str], BeforeValidator(normalise_currency)] = Field(default=None, pattern=r"^[A-Z]{3}$")
    bill_number: Optional[str] = None
    bill_date: Optional[str] = None
    hospital_name: Optional[str] = None
    patient_name: Optional[str] = None
    line_items: list[BillLineItem] = Field(default_factory=list)
    subtotal: Optional[Money] = None
    tax: Optional[Money] = None
    discount: Optional[Money] = None
    insurance_payment: Optional[Money] = None
    advance_paid: Optional[Money] = None
    total_amount: Optional[Money] = None
    patient_responsibility: Optional[Money] = None
    payment_method: Optional[str] = None
    extra_fields: dict[str, Any] = Field(default_factory=dict)

    @property
    def charged(self) -> Decimal:
        return money(sum(item.amount for item in self.line_items))

    @property
    def expected_total(self) -> Decimal:
        """What the subtotal (or the charges), tax and discount come to."""
        return (self.charged if self.subtotal is None else self.subtotal) + (self.tax or 0) - (self.discount or 0)

    def with_total(self) -> "ItemizedBillData":
        """This complete document with a total: the printed one, or the sum of its charges marked as derived."""
        if self.total_amount is not None or not self.line_items:
            return self
        return self.model_copy(update={"total_amount": self.charged, "extra_fields": {**self.extra_fields, "derived_fields": ["total_amount"]}})


# ---------------------------------------------------------------------------
# Pipeline graph state
# ---------------------------------------------------------------------------

def merge_methods(left: dict, right: dict) -> dict:
    return {**left, **right}


class ClaimState(BaseModel):
    """Shared state passed between LangGraph nodes."""
    claim_id: str
    pdf_bytes: bytes = b""
    total_pages: int = 0

    # Segregator output
    segregator_output: Optional[SegregatorOutput] = None

    page_texts: dict[int, str] = Field(default_factory=dict)    # page_index → extracted text

    # Agent outputs
    identity_data: Optional[IdentityData] = None
    discharge_data: Optional[DischargeSummaryData] = None
    bill_data: Optional[ItemizedBillData] = None
    billing_documents: list[ItemizedBillData] = Field(default_factory=list)
    final_response: Optional["ClaimResponse"] = None
    extraction_methods: Annotated[dict[str, str], merge_methods] = Field(default_factory=dict)

    # Errors collected during processing
    errors: Annotated[list[str], operator.add] = Field(default_factory=list)
    # Pages with hidden text or text addressed to an AI; these always need a human
    safety_findings: list["ValidationFinding"] = Field(default_factory=list)
    # Why a successful run still needs a human (text-rule fallback, cut context, ...)
    review_reasons: Annotated[list[str], operator.add] = Field(default_factory=list)

    class Config:
        arbitrary_types_allowed = True


# ---------------------------------------------------------------------------
# API response
# ---------------------------------------------------------------------------

class FieldEvidence(BaseModel):
    evidence_version: str = "1.0"
    field: str
    source_page: int | None = None
    source_value: Any = None
    normalized_value: Any = None
    supporting_text: str | None = None
    span_start: int | None = None
    span_end: int | None = None
    method: Literal["text", "model", "derived", "unknown"] = "unknown"
    # token_overlap: condensed prose whose words appear on the page; it has no character span
    verification: Literal["text_match", "token_overlap", "missing_evidence", "missing_value", "derived"]
    confidence: float | None = None


class ValidationFinding(BaseModel):
    id: str
    code: str
    severity: Literal["error", "warning", "info"] = "error"
    fields: list[str]
    evidence: list[str] = Field(default_factory=list)
    message: str


class ClaimResponse(BaseModel):
    claim_id: str
    status: str
    page_classification: list[dict[str, Any]] = Field(default_factory=list)
    extracted_data: dict[str, Any] = Field(default_factory=dict)
    errors: list[str] = Field(default_factory=list)
    processing_summary: dict[str, Any] = Field(default_factory=dict)
    schema_version: str = "2.0"
    validation_version: str = "1.0"
    validation_findings: list[ValidationFinding] = Field(default_factory=list)
    field_evidence: dict[str, FieldEvidence] = Field(default_factory=dict)


JobStatus = Literal["queued", "processing", "succeeded", "partial", "failed"]


class ClaimJob(BaseModel):
    job_id: str
    tenant_id: str = "default"
    claim_id: str
    filename: str
    status: JobStatus
    created_at: str
    updated_at: str
    page_count: int = 0
    file_size_bytes: int = 0
    retry_count: int = 0
    processing_generation: int = 0
    next_attempt_at: float = 0
    error: Optional[str] = None
    # The latest result needs a human before it can be relied on (set at completion, cleared by review)
    review_required: bool = False
    # The reviewer's saved decision on the latest result
    review_decision: Optional[Literal["approved", "rejected", "corrected"]] = None
    result_url: Optional[str] = None


class ClaimJobSubmitResponse(BaseModel):
    job: ClaimJob


class ClaimBatchSubmitResponse(BaseModel):
    jobs: list[ClaimJob] = Field(default_factory=list)
    rejected: list[dict[str, str]] = Field(default_factory=list)


class AuthRegisterRequest(BaseModel):
    company_name: str = Field(max_length=300)
    username: str = Field(max_length=300)
    password: str = Field(max_length=2000)


class AuthMemberRequest(BaseModel):
    username: str = Field(max_length=300)
    password: str = Field(max_length=2000)
    role: Literal["uploader", "reviewer", "administrator"]


class AuthSigninRequest(BaseModel):
    username: str = Field(max_length=300)
    password: str = Field(max_length=2000)


class AuthSession(BaseModel):
    tenant_id: str
    company_name: str
    username: str
    token: str = Field(default="", exclude=True)
    csrf_token: str = ""
    expires_at: int = 0
    role: Literal["uploader", "reviewer", "administrator"] = "uploader"
    demo: bool = False


class ClaimReview(BaseModel):
    version: int = 0
    result_version: int = 0
    acknowledged_findings: list[str] = Field(default_factory=list)
    validation_findings: list[ValidationFinding] = Field(default_factory=list)
    job_id: str
    tenant_id: str
    status: Literal["needs_review", "approved", "rejected", "corrected"] = "needs_review"
    reviewer: Optional[str] = None
    notes: str = ""
    corrected_data: dict[str, Any] = Field(default_factory=dict)
    # For each corrected charge, the position of the extracted charge it came from; None if a person added it
    charge_sources: Optional[list[Optional[int]]] = None
    updated_at: str = ""


class ClaimReviewUpdate(BaseModel):
    expected_version: int = Field(ge=0)
    result_version: int = Field(ge=1)
    acknowledged_findings: list[str] = Field(default_factory=list, max_length=5000)
    status: Literal["needs_review", "approved", "rejected", "corrected"] = "needs_review"
    reviewer: Optional[str] = None
    notes: str = Field(default="", max_length=10_000)
    corrected_data: dict[str, Any] = Field(default_factory=dict)
    charge_sources: Optional[list[Optional[int]]] = None


ClaimState.model_rebuild()
