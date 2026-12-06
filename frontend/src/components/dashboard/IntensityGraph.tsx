import React, { useEffect, useMemo, useState } from 'react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine, ReferenceDot } from 'recharts';
import { getForecast } from '../../api';
import type { Forecast } from '../../api';

interface Props {
  /** Measured intensity now; undefined while the selected region's status is still loading */
  current?: number;
  region?: string;
}

const REGION_TZ: Record<string, string> = {
  UK: 'Europe/London',
  IN: 'Asia/Kolkata',
  DE: 'Europe/Berlin',
  US: 'America/Los_Angeles',
};

const fmt = (iso: string, tz: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour12: false, ...opts }).format(new Date(iso));

const IntensityGraph: React.FC<Props> = ({ current, region = 'UK' }) => {
  const tz = REGION_TZ[region] ?? 'UTC';
  const [loaded, setLoaded] = useState<Forecast | null>(null);
  // Only show a forecast that belongs to the region currently selected
  const forecast = loaded?.region === region ? loaded : null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      getForecast(region)
        .then(f => { if (!cancelled) { setLoaded(f); setFailed(false); } })
        .catch(() => { if (!cancelled) setFailed(true); });
    const first = setTimeout(load, 0);
    const id = setInterval(load, 10 * 60_000);
    return () => { cancelled = true; clearTimeout(first); clearInterval(id); };
  }, [region]);

  // Regions without a published forecast send their measured past 1-2 days instead
  const isHistory = forecast?.kind === 'history';

  const data = useMemo(() => {
    if (!forecast) return [];
    return forecast.points.map((p, i) => ({
      time: p.time,
      // In a forecast the first slot is "now": show the measured value rather than the forecast
      intensity: i === 0 && forecast.kind !== 'history' && current != null ? current : Math.round(p.intensity),
    }));
  }, [forecast, current]);
  // "Now" is the first forecast slot, or the latest measurement in a history
  const nowPoint = isHistory ? data[data.length - 1] : data[0];

  const p30 = forecast?.p30_threshold ?? 0;
  const greenSlots = data.filter(d => d.intensity <= p30).length;
  const yMax = Math.ceil((Math.max(current ?? 0, ...data.map(d => d.intensity)) * 1.15) / 50) * 50 || 300;

  return (
    <div className="glass p-8 rounded-[32px] h-full flex flex-col relative overflow-hidden">
      <div className="flex justify-between items-start mb-6">
        <div>
          <h3 className="text-[10px] font-bold tracking-[0.2em] uppercase text-slate-500 mb-1">
            Grid Carbon Intensity · {isHistory ? 'Past 48h' : 'Next 48h'}
          </h3>
          <div className="flex items-center gap-2">
            <div className={`w-1.5 h-1.5 rounded-full ${forecast?.simulated ? 'bg-amber-400' : 'bg-green-500 animate-pulse'}`}></div>
            <span className={`text-[10px] font-bold uppercase tracking-widest ${forecast?.simulated ? 'text-amber-400/80' : 'text-slate-400'}`}>
              {forecast
                ? forecast.simulated ? `${region} · simulated data`
                  : isHistory ? `${region} · live, measured · no forecast published`
                  : `${region} · live forecast`
                : region}
            </span>
          </div>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">
            {isHistory && nowPoint ? `Latest · ${fmt(nowPoint.time, tz, { hour: '2-digit', minute: '2-digit' })}` : 'Now'}
          </p>
          <p className="text-sm font-bold font-mono text-white">
            {nowPoint ? Math.round(nowPoint.intensity) : current != null ? Math.round(current) : '–'} <span className="text-[9px] text-slate-500">gCO₂/kWh</span>
          </p>
        </div>
      </div>

      <div className="flex-1 min-h-[220px]">
        {failed && !forecast ? (
          <p className="text-xs text-slate-500 text-center mt-20">Forecast unavailable right now.</p>
        ) : !forecast ? (
          <div className="mx-auto mt-20 w-8 h-8 border-2 border-green-500/20 border-t-green-500 rounded-full animate-spin" />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="colorIntensity" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#22c55e" stopOpacity={0.15} />
                  <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="time"
                axisLine={false}
                tickLine={false}
                minTickGap={40}
                tickFormatter={(t: string) => fmt(t, tz, { hour: '2-digit', minute: '2-digit' })}
                tick={{ fill: '#475569', fontSize: 10, fontWeight: 600 }}
                dy={10}
              />
              <YAxis
                domain={[0, yMax]}
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#475569', fontSize: 10, fontWeight: 600 }}
              />
              <Tooltip
                contentStyle={{ background: 'rgba(15,23,42,0.95)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, fontSize: 11 }}
                labelStyle={{ color: '#94a3b8' }}
                labelFormatter={(t) => fmt(String(t), tz, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                formatter={(v) => [`${v} gCO₂/kWh`, 'Intensity']}
              />
              <ReferenceLine
                y={p30}
                stroke="#22c55e"
                strokeDasharray="5 5"
                opacity={0.6}
                label={{ value: `P30 ${Math.round(p30)}`, position: 'insideTopRight', fill: '#22c55e', fontSize: 10 }}
              />
              <Area
                type="monotone"
                dataKey="intensity"
                stroke="#22c55e"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#colorIntensity)"
                animationDuration={1200}
              />
              {nowPoint && (
                <ReferenceDot x={nowPoint.time} y={nowPoint.intensity} r={6} fill="#fff" stroke="#22c55e" strokeWidth={3} />
              )}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="mt-6 flex justify-between items-center text-[10px] font-bold text-slate-600 uppercase tracking-widest px-2">
        <span>Times in {region} local time</span>
        {forecast && (
          <span className="text-slate-400">
            {greenSlots} of {data.length} {isHistory ? 'readings' : 'slots'} below P30
          </span>
        )}
      </div>
    </div>
  );
};

export default IntensityGraph;
