from datetime import datetime
from typing import Any, Dict, Literal, Optional

from pydantic import BaseModel, Field, field_validator

MAX_PROMPT_CHARS = 4000
REGIONS = {"UK", "IN", "DE", "US"}


class TokenEstimateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=MAX_PROMPT_CHARS)


class TaskCreate(BaseModel):
    priority: Literal["urgent", "deferrable"] = "deferrable"
    payload: Dict[str, Any] = Field(default_factory=dict)

    @field_validator("payload")
    @classmethod
    def check_payload(cls, v: Dict[str, Any]) -> Dict[str, Any]:
        prompt = str(v.get("prompt") or "").strip()
        if not prompt:
            raise ValueError("payload.prompt is required")
        if len(prompt) > MAX_PROMPT_CHARS:
            raise ValueError(f"payload.prompt must be at most {MAX_PROMPT_CHARS} characters")
        region = v.get("preferred_region")
        if region is not None and region not in REGIONS:
            raise ValueError(f"payload.preferred_region must be one of {sorted(REGIONS)}")
        name = str(v.get("name") or "").strip()[:120]
        clean = {"prompt": prompt, "name": name}
        if region:
            clean["preferred_region"] = region
        return clean


class TaskResponse(BaseModel):
    request_id: str
    status: str
    priority: str
    name: str
    input_data: Optional[str] = None
    output: Optional[str] = None
    error: Optional[str] = None
    triage_reasoning: Optional[str] = None
    assigned_region: Optional[str] = None
    routing_logic: Optional[str] = None
    p30_threshold: Optional[float] = None
    baseline_intensity: Optional[float] = None
    execution_intensity: Optional[float] = None
    execution_data: Optional[str] = None
    tokens_used: Optional[int] = None
    energy_kwh: Optional[float] = None
    baseline_emissions: float = 0.0
    actual_emissions: float = 0.0
    emissions_saved: float = 0.0
    model_name: Optional[str] = None
    created_at: datetime
    completed_at: Optional[datetime] = None
    deadline: Optional[datetime] = None
    verify_url: Optional[str] = None
