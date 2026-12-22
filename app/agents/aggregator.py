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

from app.agents.extraction import EXTRACTION_AGENTS
from app.core.schemas import ClaimState, ClaimResponse
from app.services.evidence import build_evidence, evidence_maps
from app.services.quality import quality_summary
from app.services.validation import validate_claim

logger = logging.getLogger(__name__)


def aggregator(state: ClaimState) -> dict[str, Any]:
    """LangGraph node: aggregate all extracted data into a final response."""
    unique_errors = _unique(state.errors)
    finished = [agent for agent in EXTRACTION_AGENTS if getattr(state, agent.output) is not None]
    extracted_data: dict[str, Any] = {agent.section: getattr(state, agent.output).model_dump(mode="json") for agent in finished}
    if state.billing_documents:
        extracted_data["billing_documents"] = [doc.model_dump(mode="json") for doc in state.billing_documents]

    # -----------------------------------------------------------------------
    # Processing summary
    # -----------------------------------------------------------------------
    doc_map = state.segregator_output.document_page_map if state.segregator_output else {}
    evidence = build_evidence(extracted_data, state.page_texts, doc_map, state.extraction_methods)
    findings = [*state.safety_findings, *validate_claim(extracted_data, evidence)]
    quality = quality_summary(extracted_data, evidence)
    quality["review_reasons"] = _unique(state.review_reasons)
    quality["requires_review"] = quality["requires_review"] or bool(findings) or bool(quality["review_reasons"])
    processing_summary: dict[str, Any] = {
        "total_pages": state.total_pages,
        "document_types_found": list(doc_map.keys()),
        "pages_per_document_type": doc_map,
        "agents_ran": [agent.name for agent in finished],
        "errors_count": len(unique_errors),
        "quality": quality,
        **evidence_maps(evidence),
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
        page_classification=[page.model_dump() for page in state.segregator_output.pages] if state.segregator_output else [],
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


def _unique(values: list[str]) -> list[str]:
    return list(dict.fromkeys(values))
