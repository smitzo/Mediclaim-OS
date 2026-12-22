"""Discharge summary extraction node."""

from __future__ import annotations

from typing import Any

from app.agents.common import ExtractionAgent, model_fields
from app.core.schemas import ClaimState, DischargeSummaryData
from app.utils.text_extractors import extract_discharge_data_from_text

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

# Each group is a separate model call; values from the discharge summary win over the prescription.
PAGE_GROUPS = (("discharge summary", "discharge_summary"), ("prescription", "prescription"))
LIST_FIELDS = ("discharge_medications", "prescriptions")
SCALAR_FIELDS = tuple(field for field in DischargeSummaryData.model_fields if field not in {*LIST_FIELDS, "extra_fields"})


class DischargeAgent(ExtractionAgent):
    name, label, section, output = "discharge_agent", "Discharge", "discharge_summary", "discharge_data"

    def from_model(self, state: ClaimState, pages: list[int], reasons: list[str]) -> DischargeSummaryData:
        merged: dict[str, Any] = {}
        for purpose, doc_type in PAGE_GROUPS:
            group = sorted(state.segregator_output.document_page_map.get(doc_type, []))
            if group:
                context = self.context(state, group, reasons, purpose)
                _merge(merged, self.ask(DISCHARGE_SYSTEM, f"Document group: {purpose}\nPages: {group}", context, state, group, max_tokens=1536))
        return DischargeSummaryData(**model_fields(DischargeSummaryData, merged))

    def from_text(self, state: ClaimState, pages: list[int], reasons: list[str]) -> DischargeSummaryData:
        return extract_discharge_data_from_text(self.context(state, pages, reasons))


def _merge(base: dict[str, Any], incoming: dict[str, Any]) -> None:
    for field in SCALAR_FIELDS:
        if not base.get(field) and incoming.get(field):
            base[field] = incoming[field]
    medicines, prescriptions = ([*(base.get(field) or []), *(incoming.get(field) or [])] for field in LIST_FIELDS)
    base["discharge_medications"] = list(dict.fromkeys(name.strip() for name in medicines if name and name.strip()))
    base["prescriptions"] = list({tuple(sorted(item.items())): item for item in prescriptions if item}.values())
    base["extra_fields"] = {**base.get("extra_fields", {}), **incoming["extra_fields"]}


discharge_agent = DischargeAgent()
