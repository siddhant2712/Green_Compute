import asyncio
import json
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlmodel import Session, func, select

from app.agents.graph import app_graph
from app.core.config import check_production_settings, settings
from app.core.llm import MockLLM, get_llm
from app.core.registry import registry
from app.db.models import PriorityLevel, Task, TaskStatus
from app.db.service import DBService, get_session, init_db, requeue_orphaned_tasks
from app.schemas.task import TaskCreate, TaskResponse, TokenEstimateRequest
from app.services.task_runner import execute_task, resume_ready_tasks
from app.utils.reporting import generate_certificate, verify_url
from app.utils.security import verify_certificate

app = FastAPI(title="Green-Compute API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


# ---------- background worker ----------

async def internal_worker_loop():
    """Every WORKER_INTERVAL_SECONDS, run paused tasks whose grid is green or whose deadline passed."""
    while True:
        try:
            resumed = await resume_ready_tasks()
            if resumed:
                print(f"Worker: ran {resumed} paused task(s)")
        except Exception as e:
            print(f"Worker error: {e}")
        await asyncio.sleep(settings.WORKER_INTERVAL_SECONDS)


@app.on_event("startup")
async def on_startup():
    check_production_settings(settings)
    init_db()
    requeue_orphaned_tasks()
    if settings.INTERNAL_WORKER:
        asyncio.create_task(internal_worker_loop())


# ---------- helpers ----------

_recent_submissions: dict[str, deque] = defaultdict(deque)
_recent_estimates: dict[str, deque] = defaultdict(deque)


def _check_window(request: Request, windows: dict[str, deque], limit: int, what: str) -> None:
    if limit <= 0:
        return
    forwarded = request.headers.get("x-forwarded-for", "")
    ip = forwarded.split(",")[0].strip() or (request.client.host if request.client else "unknown")
    now = time.time()
    window = windows[ip]
    while window and now - window[0] > 3600:
        window.popleft()
    if len(window) >= limit:
        raise HTTPException(status_code=429, detail=f"Rate limit reached: {limit} {what} per hour. Try again later.")
    window.append(now)


def rate_limit(request: Request) -> None:
    """In-memory per-IP limit on task submissions, to protect the Gemini quota on a public demo."""
    _check_window(request, _recent_submissions, settings.RATE_LIMIT_PER_HOUR, "tasks")


def estimate_rate_limit(request: Request) -> None:
    """Token estimates call Gemini's (free) token counter; cap them so the endpoint can't be abused."""
    _check_window(request, _recent_estimates, settings.RATE_LIMIT_PER_HOUR * 20, "estimates")


def task_name(task: Task) -> str:
    try:
        data = json.loads(task.input_data)
        return data.get("name") or data.get("prompt", "AI workload")[:60]
    except Exception:
        return "AI workload"


def to_response(task: Task) -> dict:
    result = json.loads(task.result) if task.result else {}
    completed = task.status == TaskStatus.COMPLETED
    return {
        "request_id": task.request_id,
        "status": task.status.value,
        "priority": task.priority.value,
        "name": task_name(task),
        "input_data": task.input_data,
        "output": result.get("output"),
        "error": result.get("error"),
        "triage_reasoning": task.triage_reasoning,
        "assigned_region": task.assigned_region,
        "routing_logic": task.routing_logic,
        "p30_threshold": task.p30_threshold,
        "baseline_intensity": task.baseline_intensity,
        "execution_intensity": task.execution_intensity,
        "execution_data": task.execution_data,
        "tokens_used": task.tokens_used,
        "energy_kwh": task.energy_kwh,
        "baseline_emissions": task.baseline_emissions,
        "actual_emissions": task.actual_emissions,
        "emissions_saved": task.carbon_saved,
        "model_name": task.model_name,
        "created_at": task.created_at,
        "completed_at": task.completed_at,
        "deadline": task.deadline,
        "verify_url": verify_url(task.request_id, task.signature) if completed and task.signature and task.tokens_used is not None else None,
    }


def check_region(region: str) -> str:
    if region not in registry.providers:
        raise HTTPException(status_code=400, detail=f"Invalid region '{region}'. Must be one of: {list(registry.providers)}")
    return region


# ---------- grid data ----------

@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/carbon")
async def get_carbon_status(region: str = Query(default="UK", description="Region code: UK | IN | DE | US")):
    check_region(region)
    optimization = await registry.get_best_region()
    current = optimization["intensities"][region]
    p30 = await registry.providers[region].get_p30_threshold()
    return {
        "current": current,
        "p30_threshold": p30,
        "is_green": current <= p30,
        "region": region,
        "simulated": registry.providers[region].simulated,
        "source": registry.providers[region].source,
        "global_optimization": optimization,
        "forecast_summary": f"Optimal Global Region: {optimization['best_region']} | Viewing: {region}",
    }


@app.get("/forecast")
async def get_forecast(region: str = Query(default="UK")):
    """Next 48 hours of carbon intensity for the region, with its P30 green threshold."""
    check_region(region)
    provider = registry.providers[region]
    forecast = await provider.get_forecast()
    return {
        "region": region,
        "simulated": provider.simulated,
        "source": provider.source,
        # "forecast": the next 48 h; "history": measured past 1-2 days (no forecast published); "simulated"
        "kind": provider.forecast_kind,
        "p30_threshold": await provider.get_p30_threshold(),
        "points": [{"time": f.timestamp.isoformat() + "Z", "intensity": f.intensity} for f in forecast],
    }


@app.get("/grid-mix")
async def get_grid_mix(region: str = Query(default="UK")):
    """Live generation mix for the region. available is false for simulated regions, which have no fuel data."""
    check_region(region)
    provider = registry.providers[region]
    await provider.get_current_intensity()  # loads a live feed first, so `simulated` reflects its current state
    if provider.simulated or not hasattr(provider, "get_generation_mix"):
        return {"region": region, "available": False, "source": provider.source, "mix": [], "low_carbon_percent": None}
    try:
        mix = await provider.get_generation_mix()
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"{region} generation data unavailable: {e}")
    low_carbon = {"wind", "solar", "hydro", "nuclear", "biomass", "geothermal"}
    return {
        "region": region,
        "available": True,
        "source": provider.source,
        "mix": mix,
        "low_carbon_percent": round(sum(m["perc"] for m in mix if m["fuel"] in low_carbon), 1),
    }


@app.get("/stats")
async def get_stats(session: Session = Depends(get_session)):
    """Totals across all completed tasks, computed from stored measurements."""
    # Tasks finished before measurements were recorded (tokens_used is NULL) carry placeholder figures
    completed = session.exec(select(Task).where(Task.status == TaskStatus.COMPLETED, Task.tokens_used.is_not(None))).all()
    counts = dict(session.exec(select(Task.status, func.count()).group_by(Task.status)).all())
    baseline = sum(t.baseline_emissions for t in completed)
    actual = sum(t.actual_emissions for t in completed)
    return {
        "completed": len(completed),
        "paused": counts.get(TaskStatus.PAUSED, 0),
        "failed": counts.get(TaskStatus.FAILED, 0),
        "deferred_completed": sum(1 for t in completed if t.priority == PriorityLevel.DEFERRABLE),
        "total_tokens": sum(t.tokens_used or 0 for t in completed),
        "total_energy_kwh": sum(t.energy_kwh or 0 for t in completed),
        "baseline_emissions_g": baseline,
        "actual_emissions_g": actual,
        "saved_g": baseline - actual,
        "reduction_percent": round((baseline - actual) / baseline * 100, 1) if baseline else 0.0,
    }


# ---------- token estimate ----------

@app.post("/estimate", dependencies=[Depends(estimate_rate_limit)])
async def estimate_tokens(request: TokenEstimateRequest, session: Session = Depends(get_session)):
    """How many tokens a prompt will use before it is submitted.

    prompt_tokens is Gemini's own count of the prompt. The reply's length can't be known in advance, so
    typical_task_tokens is the median measured total (prompt + reply) of past completed tasks.
    """
    prompt_tokens, method = None, "approximate"
    llm = get_llm()
    if not isinstance(llm, MockLLM):
        try:
            prompt_tokens = await asyncio.to_thread(llm.get_num_tokens, request.prompt)
            method = "gemini"
        except Exception as e:
            print(f"Token count failed, using approximation: {e}")
    if prompt_tokens is None:
        prompt_tokens = max(1, len(request.prompt) // 4)  # ~4 characters per token

    past = sorted(session.exec(select(Task.tokens_used).where(
        Task.status == TaskStatus.COMPLETED, Task.tokens_used.is_not(None))).all())
    typical = past[len(past) // 2] if past else None
    return {
        "prompt_tokens": prompt_tokens,
        "method": method,
        "model": settings.GEMINI_MODEL if method == "gemini" else None,
        "typical_task_tokens": typical,
        "typical_task_energy_wh": round(typical / 1000 * settings.ENERGY_WH_PER_1K_TOKENS, 4) if typical else None,
        "past_tasks": len(past),
    }


# ---------- tasks ----------

@app.post("/tasks", response_model=TaskResponse, dependencies=[Depends(rate_limit)])
async def submit_task(request: TaskCreate, session: Session = Depends(get_session)):
    db = DBService(session)
    request_id = str(uuid.uuid4())

    # Baseline = running it right now on the UK grid
    uk = registry.providers["UK"]
    baseline_intensity = await uk.get_current_intensity()

    task = Task(
        request_id=request_id,
        priority=request.priority,
        input_data=json.dumps(request.payload),
        status=TaskStatus.QUEUED,
        baseline_intensity=baseline_intensity,
    )
    db.create_task(task)
    db.log_event(task.id, "SUBMITTED", baseline_intensity, message="Task queued for triage")

    # Decide: Gemini triage, then grid-aware scheduling
    decision = await app_graph.ainvoke({
        "task_id": task.id,
        "request_id": request_id,
        "priority": request.priority,
        "input_data": request.payload,
        "is_urgent": request.priority == "urgent",
        "logs": [],
    })

    task.priority = PriorityLevel.URGENT if decision.get("is_urgent") else PriorityLevel.DEFERRABLE
    task.triage_reasoning = decision.get("decision_reasoning")
    task.assigned_region = decision.get("assigned_region", "UK")
    task.routing_logic = decision.get("routing_logic")
    task.p30_threshold = decision.get("p30_threshold") or await registry.providers[task.assigned_region].get_p30_threshold()
    task.regional_intensities_snapshot = json.dumps(await registry.get_all_intensities())
    if task.priority == PriorityLevel.DEFERRABLE:
        task.deadline = task.created_at + timedelta(hours=decision.get("max_delay_hours", 24))
    session.add(task)
    session.commit()

    if decision.get("is_paused"):
        task.status = TaskStatus.PAUSED
        session.add(task)
        session.commit()
        db.log_event(task.id, "PAUSED", decision.get("current_intensity", 0.0), region=task.assigned_region,
                     message=f"Waiting for a greener grid (deadline {task.deadline:%Y-%m-%d %H:%M} UTC)")
    else:
        await execute_task(session, task)

    session.refresh(task)
    return to_response(task)


@app.get("/tasks/{request_id}", response_model=TaskResponse)
async def get_task_status(request_id: str, session: Session = Depends(get_session)):
    task = DBService(session).get_task(request_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    return to_response(task)


@app.get("/tasks", response_model=list[TaskResponse])
async def list_tasks(session: Session = Depends(get_session)):
    """All tasks, newest first, so the frontend can restore its state on reload."""
    tasks = session.exec(select(Task).order_by(Task.created_at.desc()).limit(200)).all()
    return [to_response(t) for t in tasks]


# ---------- certificates ----------

@app.get("/verify/{request_id}")
async def verify_task(request_id: str, sig: str, session: Session = Depends(get_session)):
    task = DBService(session).get_task(request_id)
    if not task or task.status != TaskStatus.COMPLETED:
        raise HTTPException(status_code=404, detail="No completed task with this ID")
    if not verify_certificate(task, sig):
        raise HTTPException(status_code=403, detail="Invalid signature: this certificate was not issued by this server or its figures were altered")

    provider = registry.providers.get(task.execution_region or "UK")
    return {
        "status": "Verified",
        "task_id": task.request_id,
        "name": task_name(task),
        "priority": task.priority.value,
        "model": task.model_name,
        "submitted_at": task.created_at,
        "executed_at": task.completed_at,
        "execution_region": task.execution_region,
        "region_data_source": provider.source if provider else None,
        "baseline_intensity": task.baseline_intensity,
        "execution_intensity": task.execution_intensity,
        "execution_data": task.execution_data,
        "p30_threshold": task.p30_threshold,
        "tokens_used": task.tokens_used,
        "energy_kwh": task.energy_kwh,
        "baseline_emissions_g": task.baseline_emissions,
        "actual_emissions_g": task.actual_emissions,
        "carbon_saved_g": task.carbon_saved,
        "triage_reasoning": task.triage_reasoning,
        "routing_logic": task.routing_logic,
        "signature": task.signature,
    }


@app.get("/certificate/{request_id}")
async def get_pdf_certificate(request_id: str, session: Session = Depends(get_session)):
    task = DBService(session).get_task(request_id)
    if not task or task.status != TaskStatus.COMPLETED or not task.signature:
        raise HTTPException(status_code=400, detail="Certificate only available for completed tasks")
    if task.tokens_used is None or task.baseline_intensity is None:
        raise HTTPException(status_code=400, detail="This task finished before real measurements were recorded; submit it again for a certificate")
    if task.execution_data:
        data_label = f"{task.execution_data} data"
    else:  # tasks completed before execution_data was recorded
        provider = registry.providers.get(task.execution_region or "UK", registry.providers["UK"])
        data_label = "simulated data" if provider.simulated else "live data"
    pdf = generate_certificate(task, task_name(task), data_label)
    return Response(content=pdf, media_type="application/pdf", headers={
        "Content-Disposition": f'inline; filename="Green-Compute_Certificate_{request_id[:8]}.pdf"'
    })
