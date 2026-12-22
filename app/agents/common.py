"""Helpers shared by the extraction agents."""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from typing import Any

from app.core.schemas import AGENT_DOCUMENT_MAP, ClaimState
from app.utils.llm_client import (
    ProviderTransientError, as_untrusted, build_vision_message, call_llm_json, call_llm_json_text_only, provider_configured,
)
from app.utils.pdf_utils import render_selected_pages_to_base64

logger = logging.getLogger(__name__)

# Pages with less extractable text than this are sent to the model as images too.
TEXT_ONLY_MIN_CHARS = 80
# Upper bound on page text sent in one model call. Larger inputs are cut and the
# section is marked for review instead of silently dropping content.
MAX_CONTEXT_CHARS = 24_000


def doc_types_for(agent: str) -> set[str]:
    return {doc_type for doc_type, owner in AGENT_DOCUMENT_MAP.items() if owner == agent}


def assigned_pages(state: ClaimState, doc_types: set[str]) -> list[int]:
    doc_map = state.segregator_output.document_page_map if state.segregator_output else {}
    return sorted({page for doc_type in doc_types for page in doc_map.get(doc_type, [])})


def text_context(state: ClaimState, pages: list[int], limit: int = MAX_CONTEXT_CHARS) -> tuple[str, bool]:
    """Return the text of the pages, labelled by page, and whether it was cut. Stops at the limit:
    a long file is not joined in full only to be cut."""
    parts: list[str] = []
    room = limit
    for page in pages:
        separator = "\n\n" if parts else ""
        part = f"{separator}Page {page}:\n{(state.page_texts.get(page) or '').strip() or '(no extractable text)'}"
        if len(part) > room:
            return "".join([*parts, part[:room]]), True
        parts.append(part)
        room -= len(part)
    return "".join(parts), False


def call_model(system_prompt: str, prompt: str, state: ClaimState, pages: list[int], max_tokens: int) -> Any:
    """Call the model with text only when every page has a text layer, else with page images too."""
    if all(len((state.page_texts.get(page) or "").strip()) >= TEXT_ONLY_MIN_CHARS for page in pages):
        return call_llm_json_text_only(system_prompt, prompt, max_tokens=max_tokens)
    # Rendered for this call only: images of a long scan would otherwise stay in memory for the whole claim.
    images = render_selected_pages_to_base64(state.pdf_bytes, pages)
    return call_llm_json(system_prompt, build_vision_message(prompt, list(images.values())), max_tokens=max_tokens)


def clean_payload(payload: Any) -> dict[str, Any]:
    """Bound the free-form part of a model reply. `derived_fields` is ours: it exempts a value from
    the evidence check, so a document must not be able to set it through the model."""
    if not isinstance(payload, dict):
        raise ValueError("Model output is not a JSON object.")
    extra = payload.get("extra_fields")
    kept = {str(key)[:80]: value if value is None or isinstance(value, (int, float, bool)) else str(value)[:500]
            for key, value in (extra if isinstance(extra, dict) else {}).items() if key != "derived_fields"}
    return {**payload, "extra_fields": dict(list(kept.items())[:10])}


def model_fields(model_cls, payload: dict[str, Any]) -> dict[str, Any]:
    """Keep only keys the target schema declares; the model may add stray keys."""
    return {key: value for key, value in payload.items() if key in model_cls.model_fields}


class ExtractionAgent(ABC):
    """A graph node that reads one section of the claim from the pages assigned to it.

    The configured model reads the pages. Without one, or when its answer is unusable, text rules
    do, and the section is marked for review. A temporary provider failure is raised, so that the
    whole attempt is retried. Agents keep no state of their own: claims run in parallel.
    """

    name: str     # the graph node, and the owner in AGENT_DOCUMENT_MAP
    label: str    # used in logs and in the error shown for this section
    section: str  # key in extracted_data
    output: str   # key in ClaimState

    def __call__(self, state: ClaimState) -> dict[str, Any]:
        if state.segregator_output is None:
            return {"errors": [f"{self.label} Agent: segregator output not available"]}
        pages = self.pages(state)
        logger.info("[%s Agent] Assigned %d page(s)", self.label, len(pages))
        if not pages:
            return {self.output: None}

        errors: list[str] = []
        if provider_configured():
            reasons: list[str] = []
            try:
                return self._result(self.from_model(state, pages, reasons), "model", reasons, errors)
            except ProviderTransientError:
                raise
            except Exception:
                logger.error("[%s Agent] Model extraction failed; using text rules", self.label)
                errors.append(f"{self.label} extraction unavailable.")
        reasons = []
        data = self.from_text(state, pages, reasons)
        return self._result(data, "text", [*reasons, f"{self.section}: extracted by text rules without a model"], errors)

    def pages(self, state: ClaimState) -> list[int]:
        return assigned_pages(state, doc_types_for(self.name))

    @abstractmethod
    def from_model(self, state: ClaimState, pages: list[int], reasons: list[str]) -> Any:
        """Read the pages with the model. Append to `reasons` whatever a reviewer has to know."""

    @abstractmethod
    def from_text(self, state: ClaimState, pages: list[int], reasons: list[str]) -> Any:
        """Read the pages with text rules."""

    def outputs(self, data: Any) -> dict[str, Any]:
        """The state this agent writes."""
        return {self.output: data}

    def context(self, state: ClaimState, pages: list[int], reasons: list[str], what: str = "page") -> str:
        """Labelled page text. Text that had to be cut is a reason for review."""
        text, truncated = text_context(state, pages)
        if truncated:
            reasons.append(f"{self.section}: {what} text exceeded the model context budget")
        return text

    def ask(self, system_prompt: str, header: str, context: str, state: ClaimState, pages: list[int], max_tokens: int) -> dict[str, Any]:
        """One model call about these pages, with their text fenced as untrusted."""
        return clean_payload(call_model(system_prompt, f"{header}\n\nPage text:\n{as_untrusted(context)}", state, pages, max_tokens))

    def _result(self, data: Any, method: str, reasons: list[str], errors: list[str]) -> dict[str, Any]:
        logger.info("[%s Agent] Extraction complete | method=%s", self.label, method)
        return {**self.outputs(data), "extraction_methods": {self.section: method}, "review_reasons": reasons, "errors": errors}
