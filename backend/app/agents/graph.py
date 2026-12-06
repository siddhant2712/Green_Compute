from langgraph.graph import StateGraph, END
from app.agents.state import AgentState
from app.agents.nodes import triage_node, scheduler_node


def create_graph():
    """Decision graph: triage (Gemini) -> scheduler (grid data).

    It ends with either is_paused=True (wait for a greener grid) or a chosen region. Running the
    workload itself is done by app.services.task_runner.execute_task, both straight after this graph
    and later from the background worker, so paused tasks resume without needing graph checkpoints.
    """
    workflow = StateGraph(AgentState)
    workflow.add_node("triage", triage_node)
    workflow.add_node("scheduler", scheduler_node)
    workflow.set_entry_point("triage")
    workflow.add_edge("triage", "scheduler")
    workflow.add_edge("scheduler", END)
    return workflow.compile()


app_graph = create_graph()
