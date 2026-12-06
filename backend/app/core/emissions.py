"""Turns a task's real token count and real grid intensities into emissions figures.

Method (shown on every certificate):
  energy_kwh   = tokens_used / 1000 * ENERGY_WH_PER_1K_TOKENS / 1000
  baseline_g   = energy_kwh * UK grid intensity when the task was submitted ("run it now")
  actual_g     = energy_kwh * grid intensity where and when it actually ran
  saved_g      = baseline_g - actual_g   (0 for urgent tasks, negative if it ran on a dirtier grid)

Token counts come from Gemini. Grid intensities are live for the UK (forecast), Germany (estimated from the
live mix) and USA West (CAISO); India is simulated. See live_providers.py.
The energy-per-token factor is a published-order-of-magnitude estimate, configurable in settings.
"""
from dataclasses import dataclass
from app.core.config import settings


@dataclass
class EmissionsResult:
    energy_kwh: float
    baseline_g: float
    actual_g: float
    saved_g: float


def estimate_energy_kwh(tokens_used: int) -> float:
    return max(tokens_used, 0) / 1000 * settings.ENERGY_WH_PER_1K_TOKENS / 1000


def calculate(tokens_used: int, baseline_intensity: float, execution_intensity: float) -> EmissionsResult:
    energy = estimate_energy_kwh(tokens_used)
    baseline = energy * baseline_intensity
    actual = energy * execution_intensity
    return EmissionsResult(energy_kwh=energy, baseline_g=baseline, actual_g=actual, saved_g=baseline - actual)
