import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Zap, Leaf } from 'lucide-react';
import { formatCO2, getGridMix } from '../../api';
import type { GridMix, Stats } from '../../api';

const LOW_CARBON = new Set(['wind', 'solar', 'hydro', 'nuclear', 'biomass', 'geothermal']);

const REGION_NAMES: Record<string, string> = {
  UK: 'UK', IN: 'India', DE: 'Germany', US: 'USA West',
};

const LIVE_LABEL: Record<string, string> = {
  UK: 'Live · National Grid ESO', DE: 'Live · Energy-Charts', US: 'Live · California ISO',
};

// Live fuel mix for the selected region; simulated regions (or a live feed that is down) have no fuel breakdown
export const EnergyMixCard: React.FC<{ region?: string; intensity?: number }> = ({ region = 'UK', intensity }) => {
  const [loaded, setLoaded] = useState<GridMix | null>(null);
  const [failedRegion, setFailedRegion] = useState<string | null>(null);
  const mix = loaded?.region === region ? loaded : null;
  const failed = failedRegion === region;
  const name = REGION_NAMES[region] ?? region;

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      getGridMix(region)
        .then(m => { if (!cancelled) { setLoaded(m); setFailedRegion(null); } })
        .catch(() => { if (!cancelled) setFailedRegion(region); });
    const first = setTimeout(load, 0);
    const id = setInterval(load, 5 * 60_000);
    return () => { cancelled = true; clearTimeout(first); clearInterval(id); };
  }, [region]);

  if (mix && !mix.available) {
    return (
      <div className="glass p-8 rounded-[32px] h-full flex flex-col relative overflow-hidden">
        <div className="mb-6">
          <h3 className="text-[10px] font-bold tracking-[0.2em] uppercase text-slate-500 mb-1">{name} Generation Mix</h3>
          <span className="text-[10px] font-bold text-amber-400/80 uppercase tracking-widest">Simulated · no live data</span>
        </div>
        <div className="m-auto text-center max-w-xs">
          <Zap className="mx-auto mb-3 text-slate-700" size={28} />
          <p className="text-sm text-slate-300 mb-2">No generation-mix data for {name}.</p>
          <p className="text-xs text-slate-500 leading-relaxed">
            {region === 'IN'
              ? 'There is no free live grid feed for India, so its'
              : "Its live feed is unavailable right now, so this region's"} carbon intensity comes from a time-of-day model
            {intensity != null && <> (currently <b className="text-slate-300">{Math.round(intensity)} g/kWh</b>, simulated)</>}
            , and there is no real fuel breakdown to show.
          </p>
        </div>
      </div>
    );
  }

  const fuels = mix ? [...mix.mix].filter(f => f.perc > 0).sort((a, b) => b.perc - a.perc).slice(0, 6) : [];

  return (
    <div className="glass p-8 rounded-[32px] h-full flex flex-col relative overflow-hidden">
      <div className="flex justify-between items-start mb-6">
        <div>
          <h3 className="text-[10px] font-bold tracking-[0.2em] uppercase text-slate-500 mb-1">{name} Generation Mix</h3>
          <span className="text-[10px] font-bold text-green-500/80 uppercase tracking-widest" title={mix?.source}>{LIVE_LABEL[region] ?? 'Live'}</span>
        </div>
        {mix?.low_carbon_percent != null && (
          <div className="text-right">
            <p className="text-2xl font-bold tracking-tighter text-white">{mix.low_carbon_percent}%</p>
            <p className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">Low-carbon</p>
          </div>
        )}
      </div>

      {failed && !mix ? (
        <p className="text-xs text-slate-500 m-auto">{name} generation data is unavailable right now.</p>
      ) : !mix ? (
        <div className="m-auto w-8 h-8 border-2 border-green-500/20 border-t-green-500 rounded-full animate-spin" />
      ) : (
        <div className="space-y-3.5 flex-1">
          {fuels.map(f => (
            <div key={f.fuel}>
              <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest mb-1.5">
                <span className={LOW_CARBON.has(f.fuel) ? 'text-white' : 'text-slate-500'}>{f.fuel}</span>
                <span className={LOW_CARBON.has(f.fuel) ? 'text-white' : 'text-slate-500'}>{f.perc.toFixed(1)}%</span>
              </div>
              <div className="w-full bg-white/5 h-1.5 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${f.perc}%` }}
                  transition={{ duration: 1.2 }}
                  className={`h-full rounded-full ${LOW_CARBON.has(f.fuel) ? 'bg-green-500' : 'bg-slate-600'}`}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none">
        <Zap size={100} />
      </div>
    </div>
  );
};

export const SavingsSummaryCard: React.FC<{ stats: Stats | null }> = ({ stats }) => {
  const pct = Math.max(0, Math.min(100, stats?.reduction_percent ?? 0));
  const circumference = 2 * Math.PI * 52;

  return (
    <div className="glass p-8 rounded-[32px] h-full flex flex-col relative overflow-hidden">
      <div className="mb-8">
        <h3 className="text-[10px] font-bold tracking-[0.2em] uppercase text-slate-500 mb-1">Savings Summary</h3>
        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Measured across all completed tasks</span>
      </div>

      {!stats || stats.completed === 0 ? (
        <div className="m-auto text-center">
          <Leaf className="mx-auto mb-3 text-slate-700" size={28} />
          <p className="text-xs text-slate-500">Run a task from the Compute tab to see real savings here.</p>
        </div>
      ) : (
        <div className="flex items-center gap-6 flex-1">
          <div className="space-y-6 flex-1">
            <div>
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">CO₂ avoided</p>
              <h4 className="text-3xl font-bold tracking-tighter text-white">{formatCO2(stats.saved_g)}</h4>
            </div>
            <div>
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Tasks completed</p>
              <h4 className="text-xl font-bold tracking-tighter text-white">
                {stats.completed} <span className="text-xs text-slate-500 font-medium">({stats.deferred_completed} carbon-aware)</span>
              </h4>
            </div>
            <div>
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Tokens processed</p>
              <h4 className="text-xl font-bold tracking-tighter text-white">{stats.total_tokens.toLocaleString()}</h4>
            </div>
          </div>

          <div className="relative w-32 h-32 shrink-0">
            <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
              <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="10" />
              <motion.circle
                cx="60" cy="60" r="52" fill="none" stroke="#22c55e" strokeWidth="10" strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset: circumference * (1 - pct / 100) }}
                transition={{ duration: 1.2 }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-tighter">Reduction</span>
              <span className="text-lg font-bold text-white">{stats.reduction_percent}%</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
