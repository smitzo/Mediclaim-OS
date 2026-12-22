"""Identity extraction node."""

from __future__ import annotations

from app.agents.common import ExtractionAgent, model_fields
from app.core.schemas import ClaimState, IdentityData
from app.utils.text_extractors import extract_identity_data_from_text

ID_AGENT_SYSTEM = """Extract identity, policy, and bank details from claim documents.

Return one JSON object with exactly these keys. Each value is a string copied as printed, or null:
patient_name, date_of_birth, gender, blood_group, address, contact_number, email,
id_number, policy_number, insurance_provider, bank_account_number, bank_name,
ifsc_routing_number, swift_code.
Also return "extra_fields": an object with at most 5 important values not covered above ({} if none).

The patient is the person who was treated, not the hospital, doctor or account holder of another person.
Copy dates exactly as printed. Do not add commentary or markdown."""


class IdentityAgent(ExtractionAgent):
    name, label, section, output = "id_agent", "Identity", "identity", "identity_data"

    def from_model(self, state: ClaimState, pages: list[int], reasons: list[str]) -> IdentityData:
        reply = self.ask(ID_AGENT_SYSTEM, f"Pages: {pages}", self.context(state, pages, reasons), state, pages, max_tokens=1024)
        return IdentityData(**model_fields(IdentityData, reply))

    def from_text(self, state: ClaimState, pages: list[int], reasons: list[str]) -> IdentityData:
        return extract_identity_data_from_text(self.context(state, pages, reasons))


id_agent = IdentityAgent()
