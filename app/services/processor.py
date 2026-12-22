"""Claim processing service boundary."""

from __future__ import annotations

import logging
from typing import Any

from app.services.provider_budget import budget_scope
from app.core.schemas import ClaimResponse, ClaimState

logger = logging.getLogger(__name__)


def process_claim_pdf(claim_id: str, pdf_bytes: bytes) -> ClaimResponse:
    """Run the LangGraph pipeline and return a stable API response.

    The pipeline is loaded on first use. The API and the dispatcher import this module to queue
    claims and mostly never run one; loading it would double their memory.
    """
    from langsmith import tracing_context

    from app.core.graph import claim_graph
    from app.utils.pdf_utils import get_page_count

    total_pages = get_page_count(pdf_bytes)
    initial_state = ClaimState(claim_id=claim_id, pdf_bytes=pdf_bytes, total_pages=total_pages)
    with budget_scope(pages=total_pages) as budget:
        # LangSmith tracing would send claim contents to a third party; an environment variable must not enable it.
        with tracing_context(enabled=False):
            final_state = claim_graph.invoke(initial_state)
    state_dict = _state_to_dict(final_state)

    response: ClaimResponse | None = state_dict.get("final_response")
    if response is not None:
        response.processing_summary["provider_usage"] = budget.snapshot()
        if budget.exhausted:
            response.processing_summary["quality"]["requires_review"] = True
            if response.status == "success":
                response.status = "needs_review"
        return response

    errors = state_dict.get("errors", [])
    if not errors:
        errors = ["Aggregator did not produce a response."]
    if not isinstance(errors, list):
        errors = [str(errors)]

    logger.error(
        "Aggregator response missing | keys=%s",
        sorted(state_dict.keys()),
    )
    return ClaimResponse(
        claim_id=claim_id,
        status="failed",
        errors=errors,
    )


def _state_to_dict(final_state: Any) -> dict[str, Any]:
    if isinstance(final_state, dict):
        return final_state
    try:
        return dict(final_state) if hasattr(final_state, "__iter__") else final_state.__dict__
    except Exception:
        return {}
