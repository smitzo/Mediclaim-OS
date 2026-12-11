"""Identity extraction node."""

from __future__ import annotations

import logging

from app.agents.common import assigned_pages, call_model, doc_types_for, model_fields, text_context
from app.core.schemas import ClaimState, IdentityData
from app.utils.llm_client import ProviderTransientError, provider_configured
from app.utils.text_extractors import extract_identity_data_from_text

logger = logging.getLogger(__name__)

ID_AGENT_SYSTEM = """Extract identity, policy, and bank details from claim documents.

Return one JSON object with exactly these keys. Each value is a string copied as printed, or null:
patient_name, date_of_birth, gender, blood_group, address, contact_number, email,
id_number, policy_number, insurance_provider, bank_account_number, bank_name,
ifsc_routing_number, swift_code.
Also return "extra_fields": an object with at most 5 important values not covered above ({} if none).

The patient is the person who was treated, not the hospital, doctor or account holder of another person.
Copy dates exactly as printed. Do not add commentary or markdown."""

ID_DOC_TYPES = doc_types_for("id_agent")


def id_agent(state: ClaimState) -> dict:
    logger.info("[ID Agent] Stage started")
    if state.segregator_output is None:
        return {"errors": ["ID Agent: segregator output not available"]}

    pages = assigned_pages(state, ID_DOC_TYPES)
    logger.info("[ID Agent] Assigned %d page(s)", len(pages))
    if not pages:
        return {"identity_data": None}

    context, truncated = text_context(state, pages)
    reasons = ["identity: page text exceeded the model context budget"] if truncated else []
    errors: list[str] = []
    if provider_configured():
        prompt = f"Claim ID: {state.claim_id}\nPages: {pages}\n\nPage text:\n{context}"
        try:
            result = call_model(ID_AGENT_SYSTEM, prompt, state, pages, max_tokens=1024)
            identity = IdentityData(**model_fields(IdentityData, result))
            logger.info("[ID Agent] Extraction complete")
            return {"identity_data": identity, "extraction_methods": {"identity": "model"}, "review_reasons": reasons}
        except ProviderTransientError:
            raise
        except Exception:
            logger.error("[ID Agent] Model extraction failed; using text rules")
            errors.append("Identity extraction unavailable.")

    return {
        "identity_data": extract_identity_data_from_text(context),
        "extraction_methods": {"identity": "text"},
        "review_reasons": [*reasons, "identity: extracted by text rules without a model"],
        "errors": errors,
    }
