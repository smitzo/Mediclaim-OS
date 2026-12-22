"""Discharge summary extraction node."""

from __future__ import annotations

import logging
from typing import Any

from app.agents.common import assigned_pages, call_model, clean_payload, doc_types_for, model_fields, text_context
from app.core.schemas import ClaimState, DischargeSummaryData
from app.utils.llm_client import ProviderTransientError, as_untrusted, provider_configured
from app.utils.text_extractors import extract_discharge_data_from_text

logger = logging.getLogger(__name__)

DISCHARGE_SYSTEM = """You extract clinical claim data from discharge summaries and prescriptions.

Return one JSON object with exactly these keys:
- admission_date, discharge_date, length_of_stay, admission_diagnosis, final_diagnosis,
  attending_physician, hospital_name, mrn, treatment_summary, follow_up_instructions,
  condition_at_discharge: string copied as printed, or null
- discharge_medications: list of strings, one per medicine ([] if none)
- prescriptions: list of objects with drug_name, dosage, frequency, duration, instructions
  (string or null each; [] if none)
- extra_fields: object with at most 5 important values not covered above ({} if none)

final_diagnosis is the diagnosis at discharge; a section headed just "Diagnosis" counts.
hospital_name is the hospital's name from the letterhead, not its address or registration number.
Copy dates exactly as printed. Do not add commentary or markdown."""

DISCHARGE_DOC_TYPES = doc_types_for("discharge_agent")


def discharge_agent(state: ClaimState) -> dict:
    logger.info("[Discharge Agent] Stage started")
    if state.segregator_output is None:
        return {"errors": ["Discharge Agent: segregator output not available"]}

    pages = assigned_pages(state, DISCHARGE_DOC_TYPES)
    logger.info("[Discharge Agent] Assigned %d page(s)", len(pages))
    if not pages:
        return {"discharge_data": None}

    doc_map = state.segregator_output.document_page_map
    groups = [(purpose, sorted(doc_map.get(doc_type, []))) for purpose, doc_type in
              (("discharge summary", "discharge_summary"), ("prescription", "prescription"))]
    reasons: list[str] = []
    errors: list[str] = []
    if provider_configured():
        try:
            merged: dict[str, Any] = {"extra_fields": {}, "discharge_medications": [], "prescriptions": []}
            for purpose, group_pages in groups:
                if group_pages:
                    context, truncated = text_context(state, group_pages)
                    if truncated:
                        reasons.append(f"discharge_summary: {purpose} text exceeded the model context budget")
                    logger.info("[Discharge Agent] Extracting %s from pages %s", purpose, group_pages)
                    prompt = (f"Document group: {purpose}\nPages: {group_pages}\n\n"
                              f"Page text:\n{as_untrusted(context)}")
                    merged = _merge_discharge_payloads(merged, clean_payload(call_model(DISCHARGE_SYSTEM, prompt, state, group_pages, 1536)))
            discharge = DischargeSummaryData(**model_fields(DischargeSummaryData, merged))
            logger.info("[Discharge Agent] Extraction complete | prescriptions=%d", len(discharge.prescriptions))
            return {"discharge_data": discharge, "extraction_methods": {"discharge_summary": "model"}, "review_reasons": reasons}
        except ProviderTransientError:
            raise
        except Exception:
            logger.error("[Discharge Agent] Model extraction failed; using text rules")
            errors.append("Discharge extraction unavailable.")

    context, _ = text_context(state, pages)
    return {
        "discharge_data": extract_discharge_data_from_text(context),
        "extraction_methods": {"discharge_summary": "text"},
        "review_reasons": ["discharge_summary: extracted by text rules without a model"],
        "errors": errors,
    }


def _merge_discharge_payloads(base: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
    scalar_fields = [
        "admission_date",
        "discharge_date",
        "length_of_stay",
        "admission_diagnosis",
        "final_diagnosis",
        "attending_physician",
        "hospital_name",
        "mrn",
        "treatment_summary",
        "follow_up_instructions",
        "condition_at_discharge",
    ]
    for field in scalar_fields:
        if not base.get(field) and incoming.get(field):
            base[field] = incoming[field]

    base["discharge_medications"] = _dedupe_strings(
        [*(base.get("discharge_medications") or []), *(incoming.get("discharge_medications") or [])]
    )
    base["prescriptions"] = _dedupe_dicts(
        [*(base.get("prescriptions") or []), *(incoming.get("prescriptions") or [])]
    )
    base["extra_fields"] = {**(base.get("extra_fields") or {}), **(incoming.get("extra_fields") or {})}
    return base


def _dedupe_strings(values: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for value in values:
        if not value:
            continue
        normalized = value.strip()
        if normalized and normalized not in seen:
            seen.add(normalized)
            result.append(normalized)
    return result


def _dedupe_dicts(values: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[tuple[tuple[str, Any], ...]] = set()
    result: list[dict[str, Any]] = []
    for value in values:
        if not value:
            continue
        key = tuple(sorted(value.items()))
        if key not in seen:
            seen.add(key)
            result.append(value)
    return result
