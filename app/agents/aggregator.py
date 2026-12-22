"""
Aggregator Node
===============
LangGraph node: final step in the pipeline.

Combines outputs from:
  - ID Agent        → identity_data
  - Discharge Agent → discharge_data
  - Bill Agent      → bill_data

Produces a ClaimResponse stored in the graph's final state.
"""

from __future__ import annotations
import logging
from typing import Any

from app.core.schemas import ClaimState, ClaimResponse
from app.services.evidence import build_evidence
from app.services.quality import quality_summary
from app.services.validation import validate_claim

logger = logging.getLogger(__name__)


def aggregator(state: ClaimState) -> dict[str, Any]:
    """LangGraph node: aggregate all extracted data into a final response."""
    unique_errors = _unique_errors(state.errors)
    logger.info("[Aggregator] Stage started")
    logger.info(
        "[Aggregator] Inputs | segregated=%s | identity=%s | discharge=%s | bill=%s | errors=%d",
        state.segregator_output is not None,
        state.identity_data is not None,
        state.discharge_data is not None,
        state.bill_data is not None,
        len(unique_errors),
    )

    # -----------------------------------------------------------------------
    # Page classification summary
    # -----------------------------------------------------------------------
    page_classification: list[dict[str, Any]] = []
    if state.segregator_output:
        for pc in state.segregator_output.pages:
            page_classification.append({
                "page_number": pc.page_number,
                "document_type": pc.document_type,
                "confidence": pc.confidence,
                "description": pc.description,
            })

    # -----------------------------------------------------------------------
    # Extracted data — each agent section only included if data exists
    # -----------------------------------------------------------------------
    extracted_data: dict[str, Any] = {}

    if state.identity_data:
        extracted_data["identity"] = state.identity_data.model_dump(exclude_none=False, mode="json")

    if state.discharge_data:
        extracted_data["discharge_summary"] = state.discharge_data.model_dump(exclude_none=False, mode="json")

    if state.bill_data:
        extracted_data["itemized_bill"] = state.bill_data.model_dump(exclude_none=False, mode="json")
    if state.billing_documents:
        extracted_data["billing_documents"] = [doc.model_dump(exclude_none=False, mode="json") for doc in state.billing_documents]

    # -----------------------------------------------------------------------
    # Processing summary
    # -----------------------------------------------------------------------
    doc_map = state.segregator_output.document_page_map if state.segregator_output else {}
    evidence = build_evidence(extracted_data, state.page_texts, doc_map, state.extraction_methods)
    findings = [*state.safety_findings, *validate_claim(extracted_data, evidence)]
    quality = quality_summary(extracted_data, evidence)
    quality["review_reasons"] = _unique_errors(state.review_reasons)
    quality["requires_review"] = quality["requires_review"] or bool(findings) or bool(quality["review_reasons"])
    processing_summary: dict[str, Any] = {
        "total_pages": state.total_pages,
        "document_types_found": list(doc_map.keys()),
        "pages_per_document_type": doc_map,
        "agents_ran": _agents_that_ran(state),
        "errors_count": len(unique_errors),
        "quality": quality,
        "field_confidence": {path: None for path in evidence},
        "field_citations": {path: {"source_pages": [item.source_page], "source": "text_span", "supporting_text": item.supporting_text} for path, item in evidence.items() if item.verification == "text_match"},
    }

    # -----------------------------------------------------------------------
    # Determine status
    # -----------------------------------------------------------------------
    # success: ran cleanly and nothing needs a human; needs_review: ran, but validation or quality
    # gaps remain; partial: a stage failed; failed: nothing usable.
    status = "needs_review" if quality["requires_review"] else "success"
    if unique_errors:
        status = "partial" if extracted_data else "failed"
    elif state.segregator_output and all(
        page.document_type == "other" and page.description == "Fallback classification"
        for page in state.segregator_output.pages
    ):
        # Defensive guard in case fallback pages are ever produced without an error.
        status = "failed"

    # Build the response object
    response = ClaimResponse(
        claim_id=state.claim_id,
        status=status,
        page_classification=page_classification,
        extracted_data=extracted_data,
        errors=unique_errors,
        processing_summary=processing_summary,
        field_evidence=evidence,
        validation_findings=findings,
    )

    logger.info(
        "[Aggregator] Done. Status=%s | Agents ran: %s | Errors: %d",
        status,
        processing_summary["agents_ran"],
        len(unique_errors),
    )
    
    # Persist the response on the graph state so the API can read it reliably.
    return {"final_response": response, "errors": unique_errors}


# ---------------------------------------------------------------------------
# Helper
# ---------------------------------------------------------------------------

def _agents_that_ran(state: ClaimState) -> list[str]:
    ran = []
    if state.identity_data is not None:
        ran.append("id_agent")
    if state.discharge_data is not None:
        ran.append("discharge_agent")
    if state.bill_data is not None:
        ran.append("bill_agent")
    return ran


def _unique_errors(errors: list[str]) -> list[str]:
    seen: set[str] = set()
    unique: list[str] = []
    for error in errors:
        if error not in seen:
            seen.add(error)
            unique.append(error)
    return unique
