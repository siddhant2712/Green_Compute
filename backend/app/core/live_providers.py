"""Live grid data for regions outside the UK, from public feeds that need no API key.

- Germany: Energy-Charts (Fraunhofer ISE) public net generation per fuel, every 15 minutes. Energy-Charts
  publishes no carbon intensity, so it is estimated from that mix with National Grid ESO's emission factors
  (the same factors behind the UK figures, so regions compare like for like).
- USA West: California ISO "Today's Outlook", every 5 minutes. Intensity is CAISO's own reported CO2
  emissions (including imports) divided by current demand.

Neither source publishes a carbon-intensity forecast, so these regions use the measured intensity of the past
one to two days: the chart shows history and P30 is the 30th percentile of it. If a feed fails and there is no
recent data, the region falls back to its simulated model and reports itself as simulated until the feed is back.
"""
import asyncio
import csv
import io
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

import httpx
import numpy as np

from app.core.carbon_service import BaseCarbonProvider, CarbonIntensityData, SimulatedRegionalProvider

Series = List[Tuple[datetime, float]]  # (naive UTC time, gCO2/kWh)
Mix = List[Dict[str, Any]]  # [{"fuel": "wind", "perc": 41.2}, ...]

HEADERS = {"User-Agent": "Green-Compute/1.0 (carbon-aware scheduling demo)"}


def _to_naive_utc(dt: datetime) -> datetime:
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def _mix_from(totals: Dict[str, float]) -> Mix:
    """MW per fuel -> percentages, largest first, ignoring fuels at or below zero (charging, exporting)."""
    positive = {k: v for k, v in totals.items() if v > 0}
    total = sum(positive.values())
    if not total:
        return []
    return sorted(
        ({"fuel": k, "perc": round(v / total * 100, 1)} for k, v in positive.items()),
        key=lambda m: -m["perc"],
    )


class LiveRegionalProvider(BaseCarbonProvider):
    """Shared caching, history-based P30 and simulated fallback. Subclasses implement _fetch()."""

    live_source = ""
    timezone_name = "UTC"
    cache_minutes = 10
    stale_after_hours = 3  # keep serving the last good data this long if the feed fails

    def __init__(self, fallback: SimulatedRegionalProvider):
        self.fallback = fallback
        self._series: Series = []
        self._mix: Mix = []
        self._fetched_at: Optional[datetime] = None
        self._last_attempt: Optional[datetime] = None
        self._lock = asyncio.Lock()

    async def _fetch(self) -> Tuple[Series, Mix]:
        raise NotImplementedError

    def _live(self) -> bool:
        return bool(
            self._series and self._fetched_at
            and datetime.utcnow() - self._fetched_at < timedelta(hours=self.stale_after_hours)
        )

    async def _refresh(self) -> None:
        async with self._lock:
            now = datetime.utcnow()
            if self._last_attempt and now - self._last_attempt < timedelta(minutes=self.cache_minutes):
                return
            self._last_attempt = now
            try:
                series, mix = await self._fetch()
                if not series:
                    raise ValueError("feed returned no data")
                self._series, self._mix, self._fetched_at = sorted(series), mix, now
            except Exception as e:
                print(f"{self.fallback.name} live feed failed ({e}); "
                      f"{'keeping last data' if self._live() else 'using simulated model'}")

    # ----- reported to the API and the certificate -----

    @property
    def simulated(self) -> bool:
        return not self._live()

    @property
    def source(self) -> str:
        if self._live():
            return self.live_source
        return "Live feed unavailable: simulated time-of-day model, not live data"

    @property
    def forecast_kind(self) -> str:
        return "history" if self._live() else "simulated"

    # ----- BaseCarbonProvider -----

    async def get_current_intensity(self) -> float:
        await self._refresh()
        return self._series[-1][1] if self._live() else await self.fallback.get_current_intensity()

    async def get_forecast(self, hours: int = 48) -> List[CarbonIntensityData]:
        await self._refresh()
        if not self._live():
            return await self.fallback.get_forecast(hours)
        since = datetime.utcnow() - timedelta(hours=hours)
        return [CarbonIntensityData(intensity=v, timestamp=t, forecast=False) for t, v in self._series if t >= since]

    async def get_p30_threshold(self) -> float:
        await self._refresh()
        if not self._live():
            return await self.fallback.get_p30_threshold()
        return float(np.percentile([v for _, v in self._series], 30))

    async def get_generation_mix(self) -> Mix:
        await self._refresh()
        if not self._live() or not self._mix:
            raise ValueError("no live generation data")
        return self._mix


class GermanyEnergyChartsProvider(LiveRegionalProvider):
    live_source = ("Energy-Charts / Fraunhofer ISE (live generation, CC BY 4.0); intensity estimated from the mix "
                   "with National Grid ESO emission factors")
    timezone_name = "Europe/Berlin"
    cache_minutes = 15  # data is 15-minutely and the API allows ~2 requests a minute
    URL = "https://api.energy-charts.info/v2/public_power"

    # gCO2/kWh, from National Grid ESO's carbon intensity methodology. It has no lignite factor, so lignite and
    # coal-derived gas use the coal factor, which understates lignite's emissions.
    FACTORS = {
        "fossil_brown_coal_lignite": 937, "fossil_hard_coal": 937, "fossil_coal_derived_gas": 937,
        "fossil_gas": 394, "fossil_oil": 935, "biomass": 120, "waste": 300, "others": 300,
        "nuclear": 0, "geothermal": 0, "solar": 0, "wind_onshore": 0, "wind_offshore": 0,
        "hydro_run_of_river": 0, "hydro_water_reservoir": 0, "hydro_pumped_storage": 0,
    }
    FUEL_GROUPS = {
        "fossil_brown_coal_lignite": "coal", "fossil_hard_coal": "coal", "fossil_coal_derived_gas": "coal",
        "fossil_gas": "gas", "fossil_oil": "oil", "biomass": "biomass", "waste": "other", "others": "other",
        "nuclear": "nuclear", "geothermal": "geothermal", "solar": "solar", "wind_onshore": "wind",
        "wind_offshore": "wind", "hydro_run_of_river": "hydro", "hydro_water_reservoir": "hydro",
        "hydro_pumped_storage": "hydro",
    }

    async def _fetch(self) -> Tuple[Series, Mix]:
        today = datetime.now(ZoneInfo(self.timezone_name)).date()
        params = {"country": "de", "start": (today - timedelta(days=1)).isoformat(), "end": today.isoformat()}
        async with httpx.AsyncClient(timeout=20.0, headers=HEADERS) as client:
            response = await client.get(self.URL, params=params)
            response.raise_for_status()
            rows = response.json()["data"]

        series: Series = []
        latest: Dict[str, float] = {}
        for row in rows:
            values = row["values"]
            # Skip the newest slots until the main fuels have been reported
            if any(values.get(k) is None for k in ("fossil_gas", "wind_onshore", "solar", "fossil_hard_coal")):
                continue
            gen = {k: values[k] for k in self.FACTORS if values.get(k) is not None and values[k] > 0}
            total = sum(gen.values())
            if total <= 0:
                continue
            intensity = sum(mw * self.FACTORS[k] for k, mw in gen.items()) / total
            series.append((_to_naive_utc(datetime.fromisoformat(row["timestamp"])), round(intensity, 1)))
            latest = gen

        grouped: Dict[str, float] = {}
        for k, mw in latest.items():
            grouped[self.FUEL_GROUPS[k]] = grouped.get(self.FUEL_GROUPS[k], 0) + mw
        return series, _mix_from(grouped)


class CaliforniaCaisoProvider(LiveRegionalProvider):
    live_source = "California ISO Today's Outlook (live CO2 emissions and demand)"
    timezone_name = "America/Los_Angeles"
    cache_minutes = 5
    BASE = "https://www.caiso.com/outlook"

    FUEL_GROUPS = {
        "Solar": "solar", "Wind": "wind", "Geothermal": "geothermal", "Biomass": "biomass", "Biogas": "biomass",
        "Small hydro": "hydro", "Large Hydro": "hydro", "Coal": "coal", "Nuclear": "nuclear",
        "Natural Gas": "gas", "Batteries": "batteries", "Imports": "imports", "Other": "other",
    }

    async def _csv(self, client: httpx.AsyncClient, day: date, name: str) -> List[Dict[str, str]]:
        response = await client.get(f"{self.BASE}/history/{day:%Y%m%d}/{name}.csv")
        response.raise_for_status()
        return list(csv.DictReader(io.StringIO(response.text.lstrip("﻿"))))

    async def _fetch(self) -> Tuple[Series, Mix]:
        tz = ZoneInfo(self.timezone_name)
        today = datetime.now(tz).date()
        series: Series = []
        mix: Mix = []
        async with httpx.AsyncClient(timeout=20.0, headers=HEADERS) as client:
            for day in (today - timedelta(days=1), today):
                co2_rows, demand_rows = await asyncio.gather(
                    self._csv(client, day, "co2"), self._csv(client, day, "demand"))
                demand = {r["Time"]: r.get("Current demand") for r in demand_rows}
                for r in co2_rows:
                    mw = demand.get(r["Time"])
                    tonnes = [r[k] for k in r if k != "Time" and r[k] not in (None, "")]
                    if not mw or not tonnes or float(mw) <= 0:
                        continue
                    # tonnes CO2 per hour / MW = t/MWh; x1000 = g/kWh
                    intensity = sum(float(t) for t in tonnes) / float(mw) * 1000
                    hh, mm = map(int, r["Time"].split(":"))
                    local = datetime(day.year, day.month, day.day, hh, mm, tzinfo=tz)
                    series.append((_to_naive_utc(local), round(max(intensity, 0.0), 1)))
            fuel_rows = await self._csv(client, today, "fuelsource")
        if fuel_rows:
            last = fuel_rows[-1]
            grouped: Dict[str, float] = {}
            for col, fuel in self.FUEL_GROUPS.items():
                if last.get(col) not in (None, ""):
                    grouped[fuel] = grouped.get(fuel, 0) + float(last[col])
            mix = _mix_from(grouped)
        return series, mix
