"""The specialists that run side by side after classification. A new one only has to be added here."""

from app.agents.bill_agent import bill_agent
from app.agents.common import ExtractionAgent
from app.agents.discharge_agent import discharge_agent
from app.agents.id_agent import id_agent

EXTRACTION_AGENTS: tuple[ExtractionAgent, ...] = (id_agent, discharge_agent, bill_agent)
