"""
LangGraph Workflow
==================
Wires all nodes into the claim processing pipeline:

START
  └─► segregator_agent
        ├─► id_agent       ──┐
        ├─► discharge_agent──┤
        └─► bill_agent     ──┘
                              └─► aggregator ──► END

The three extraction agents run in parallel (fan-out → fan-in).
"""

from __future__ import annotations
import logging
import time
from app.services.provider_budget import record_stage

from langgraph.graph import StateGraph, END

from app.core.schemas import ClaimState
from app.agents.segregator import segregator_agent
from app.agents.extraction import EXTRACTION_AGENTS
from app.agents.aggregator import aggregator

logger = logging.getLogger(__name__)

def timed_node(name, node):
    def timed(state):
        started = time.perf_counter()
        try: return node(state)
        finally: record_stage(name, (time.perf_counter()-started)*1000)
    return timed


def build_graph() -> StateGraph:
    """Build and compile the LangGraph claim processing workflow."""
    logger.info("Building LangGraph claim processing workflow")
    graph = StateGraph(ClaimState)
    graph.add_node("segregator", timed_node("segregator_agent", segregator_agent))
    graph.add_node("aggregator", timed_node("aggregator", aggregator))
    graph.set_entry_point("segregator")
    for agent in EXTRACTION_AGENTS:
        graph.add_node(agent.name, timed_node(agent.name, agent))
        graph.add_edge("segregator", agent.name)
        graph.add_edge(agent.name, "aggregator")
    graph.add_edge("aggregator", END)
    return graph.compile()


# Module-level singleton — compiled once, reused across requests
claim_graph = build_graph()
