"""Runs a task's AI workload and records the result. Used for new tasks that may run now and by the
background worker for paused tasks whose grid has turned green (or whose deadline has passed)."""
import json
from datetime import datetime
from sqlmodel import Session, select

from app.agents.nodes import execution_node
from app.core import emissions
from app.core.config import settings
from app.core.llm import MockLLM, get_llm
from app.core.registry import registry
from app.db.models import Task, TaskStatus
from app.db.service import DBService, engine
from app.utils.security import sign_certificate


def _model_name() -> str:
    return "mock (no API key)" if isinstance(get_llm(), MockLLM) else settings.GEMINI_MODEL


async def execute_task(session: Session, task: Task, reason: str = "") -> Task:
    db = DBService(session)
    region = task.assigned_region or "UK"
    provider = registry.providers.get(region, registry.providers["UK"])
    intensity = await provider.get_current_intensity()
    data_kind = "simulated" if provider.simulated else "live"  # read after the fetch: a live feed can fall back

    task.status = TaskStatus.RUNNING
    task.started_at = datetime.utcnow()
    session.add(task)
    session.commit()
    if reason:
        db.log_event(task.id, "RESUMED", intensity, region=region, message=reason)

    try:
        result = await execution_node({"input_data": json.loads(task.input_data)})
    except Exception as e:
        print(f"Task {task.request_id} failed: {e}")
        task.status = TaskStatus.FAILED
        task.result = json.dumps({"error": str(e)[:500]})
        session.add(task)
        session.commit()
        db.log_event(task.id, "FAILED", intensity, region=region, message=str(e)[:200])
        return task

    figures = emissions.calculate(result["tokens_used"], task.baseline_intensity or intensity, intensity)
    task.result = json.dumps({"output": result["output"]})
    task.status = TaskStatus.COMPLETED
    task.completed_at = datetime.utcnow().replace(microsecond=0)
    task.execution_region = region
    task.execution_intensity = intensity
    task.execution_data = data_kind
    task.tokens_used = result["tokens_used"]
    task.model_name = _model_name()
    task.energy_kwh = figures.energy_kwh
    task.baseline_emissions = figures.baseline_g
    task.actual_emissions = figures.actual_g
    task.carbon_saved = figures.saved_g
    task.signature = sign_certificate(task)
    session.add(task)
    session.commit()
    session.refresh(task)
    db.log_event(task.id, "COMPLETED", intensity, region=region,
                 message=f"Ran in {region} at {intensity:.0f} gCO2/kWh")
    return task


async def resume_ready_tasks() -> int:
    """Run every paused task whose region is now green or whose deadline has passed."""
    resumed = 0
    with Session(engine) as session:
        paused = session.exec(select(Task).where(Task.status == TaskStatus.PAUSED)).all()
        for task in paused:
            region = task.assigned_region or "UK"
            provider = registry.providers.get(region, registry.providers["UK"])
            current = await provider.get_current_intensity()
            p30 = await provider.get_p30_threshold()
            if current <= p30:
                reason = f"Grid turned green in {region} ({current:.0f} <= P30 {p30:.0f} gCO2/kWh)"
            elif datetime.utcnow() >= task.deadline:
                reason = f"Deadline reached; ran in {region} at {current:.0f} gCO2/kWh"
            else:
                continue
            await execute_task(session, task, reason)
            resumed += 1
    return resumed
