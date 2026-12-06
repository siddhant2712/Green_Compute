from pydantic import NaiveDatetime
from datetime import datetime, timedelta
from typing import Optional, List
from sqlmodel import SQLModel, Field, Relationship
from enum import Enum

# All datetimes are naive UTC (datetime.utcnow()). SQLModel 0.0.50 rejects naive values on plain
# `datetime` fields, so they are typed NaiveDatetime.


class TaskStatus(str, Enum):
    QUEUED = "queued"
    PAUSED = "paused"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


class PriorityLevel(str, Enum):
    URGENT = "urgent"
    DEFERRABLE = "deferrable"


class Task(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    request_id: str = Field(index=True, unique=True)
    status: TaskStatus = Field(default=TaskStatus.QUEUED)
    priority: PriorityLevel = Field(default=PriorityLevel.DEFERRABLE)

    # Task payload / result, stored as JSON strings
    input_data: str
    result: Optional[str] = Field(default=None)

    # AI triage
    triage_reasoning: Optional[str] = Field(default=None)

    # Multi-region optimisation
    assigned_region: Optional[str] = Field(default="UK", index=True)
    execution_region: Optional[str] = Field(default=None)  # Region where it actually ran
    routing_logic: Optional[str] = Field(default=None)     # Why this region was picked
    regional_intensities_snapshot: Optional[str] = Field(default=None)  # JSON: all regions at dispatch

    # Carbon metrics (gCO2/kWh for intensities, grams for emissions)
    p30_threshold: float = Field(default=0.0)
    baseline_intensity: Optional[float] = Field(default=None)   # UK grid at submission = "run now" baseline
    execution_intensity: Optional[float] = Field(default=None)  # Grid where/when it actually ran
    execution_data: Optional[str] = Field(default=None)  # "live" or "simulated": where execution_intensity came from
    tokens_used: Optional[int] = Field(default=None)            # Reported by Gemini
    energy_kwh: Optional[float] = Field(default=None)           # Estimated from tokens_used
    baseline_emissions: float = Field(default=0.0)
    actual_emissions: float = Field(default=0.0)
    carbon_saved: float = Field(default=0.0)
    model_name: Optional[str] = Field(default=None)

    # Timing
    created_at: NaiveDatetime = Field(default_factory=datetime.utcnow)
    started_at: Optional[NaiveDatetime] = Field(default=None)
    completed_at: Optional[NaiveDatetime] = Field(default=None)
    deadline: NaiveDatetime = Field(default_factory=lambda: datetime.utcnow() + timedelta(hours=24))

    # HMAC over the certificate fields; set when the task completes
    signature: Optional[str] = Field(default=None)

    events: List["TaskEvent"] = Relationship(back_populates="task")


class TaskEvent(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    task_id: int = Field(foreign_key="task.id")
    event_type: str  # SUBMITTED, PAUSED, RESUMED, COMPLETED, FAILED
    intensity: float  # Carbon intensity at this event
    region: str = Field(default="UK")
    timestamp: NaiveDatetime = Field(default_factory=datetime.utcnow)
    message: Optional[str] = Field(default=None)

    task: "Task" = Relationship(back_populates="events")


class CarbonHistory(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    timestamp: NaiveDatetime = Field(index=True)
    intensity: float
    region: str = Field(index=True)
