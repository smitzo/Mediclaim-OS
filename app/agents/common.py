"""Helpers shared by the extraction agents."""

from __future__ import annotations

from typing import Any

from app.core.schemas import AGENT_DOCUMENT_MAP, ClaimState
from app.utils.llm_client import build_vision_message, call_llm_json, call_llm_json_text_only
from app.utils.pdf_utils import render_selected_pages_to_base64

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
    """Return the full text of the pages, labelled by page, and whether it was cut."""
    parts = [f"Page {page}:\n{(state.page_texts.get(page) or '').strip() or '(no extractable text)'}" for page in pages]
    text = "\n\n".join(parts)
    if len(text) <= limit:
        return text, False
    return text[:limit], True


def call_model(system_prompt: str, prompt: str, state: ClaimState, pages: list[int], max_tokens: int) -> Any:
    """Call the model with text only when every page has a text layer, else with page images too."""
    if all(len((state.page_texts.get(page) or "").strip()) >= TEXT_ONLY_MIN_CHARS for page in pages):
        return call_llm_json_text_only(system_prompt, prompt, max_tokens=max_tokens)
    missing = [page for page in pages if page not in state.page_images]
    if missing:
        state.page_images.update(render_selected_pages_to_base64(state.pdf_bytes, missing, dpi=120))
    images = [state.page_images[page] for page in pages if page in state.page_images]
    return call_llm_json(system_prompt, build_vision_message(prompt, images), max_tokens=max_tokens)


def clean_payload(payload: Any) -> dict[str, Any]:
    """Bound the free-form part of a model reply. `derived_fields` is ours: it exempts a value from
    the evidence check, so a document must not be able to set it through the model."""
    if not isinstance(payload, dict):
        raise ValueError("Model output is not a JSON object.")
    extra = payload.get("extra_fields")
    kept = {str(key)[:80]: value if value is None or isinstance(value, (int, float, bool)) else str(value)[:500]
            for key, value in (extra if isinstance(extra, dict) else {}).items() if key != "derived_fields"}
    return {**payload, "extra_fields": dict(list(kept.items())[:10])}


def model_fields(model_cls, payload: Any) -> dict[str, Any]:
    """Keep only keys the target schema declares; the model may add stray keys."""
    payload = clean_payload(payload)
    return {key: value for key, value in payload.items() if key in model_cls.model_fields}
