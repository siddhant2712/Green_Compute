import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { ShieldCheck, ShieldX, Globe, ArrowLeft } from 'lucide-react';
import { certificateUrl, errorMessage, formatCO2, parseUtc, verifyCertificate } from '../api';

interface Verified {
  status: string;
  task_id: string;
  name: string;
  priority: string;
  model: string | null;
  submitted_at: string;
  executed_at: string;
  execution_region: string;
  region_data_source: string | null;
  baseline_intensity: number;
  execution_intensity: number;
  p30_threshold: number;
  tokens_used: number;
  energy_kwh: number;
  baseline_emissions_g: number;
  actual_emissions_g: number;
  carbon_saved_g: number;
  triage_reasoning: string | null;
  routing_logic: string | null;
  signature: string;
}

const Row: React.FC<{ label: string; value: React.ReactNode; highlight?: boolean }> = ({ label, value, highlight }) => (
  <div className="flex flex-col sm:flex-row sm:justify-between gap-1 py-3 border-b border-white/5">
    <span className="text-slate-500 text-sm font-medium">{label}</span>
    <span className={`text-sm sm:text-right ${highlight ? 'text-green-500 font-bold' : 'text-white'}`}>{value}</span>
  </div>
);

const VerificationPage: React.FC = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const sig = searchParams.get('sig');

  const missing = !id || !sig;
  const [data, setData] = useState<Verified | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!missing);
  const error = missing ? 'This link is missing the certificate ID or signature.' : fetchError;

  useEffect(() => {
    if (!id || !sig) return;
    verifyCertificate(id, sig)
      .then(setData)
      .catch(err => setFetchError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [id, sig]);

  if (loading) return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-500"></div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 text-white p-6 md:p-12">
      <div className="max-w-2xl mx-auto">
        <header className="flex justify-between items-center mb-12">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-green-500 rounded-xl flex items-center justify-center">
              <Globe size={20} className="text-white" />
            </div>
            <h1 className="font-bold text-xl">Green-Compute</h1>
          </div>
          <Link to="/" className="text-slate-500 hover:text-white flex items-center gap-2 text-sm">
            <ArrowLeft size={16} /> Dashboard
          </Link>
        </header>

        {error || !data ? (
          <div className="glass border-red-500/30 p-10 rounded-3xl text-center">
            <div className="w-20 h-20 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-6">
              <ShieldX size={40} className="text-red-500" />
            </div>
            <h2 className="text-2xl font-bold mb-2">Not Verified</h2>
            <p className="text-slate-400">{error}</p>
          </div>
        ) : (
          <div className="glass border-green-500/30 p-6 md:p-10 rounded-3xl">
            <div className="text-center mb-10">
              <div className="w-20 h-20 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-6">
                <ShieldCheck size={40} className="text-green-500" />
              </div>
              <h2 className="text-3xl font-bold mb-2">Certificate Verified</h2>
              <p className="text-green-500/80 font-medium">
                The signature matches the figures recorded by this Green-Compute server.
              </p>
            </div>

            <Row label="Task" value={data.name} />
            <Row label="Priority" value={data.priority === 'urgent' ? 'Urgent' : 'Deferrable'} />
            <Row label="Model" value={data.model ?? '—'} />
            <Row label="Submitted" value={parseUtc(data.submitted_at).toLocaleString()} />
            <Row label="Executed" value={parseUtc(data.executed_at).toLocaleString()} />
            <Row label="Execution region" value={`${data.execution_region} · ${data.region_data_source ?? ''}`} />
            <Row label="Grid at submission (UK)" value={`${Math.round(data.baseline_intensity)} gCO₂/kWh`} />
            <Row label="Grid at execution" value={`${Math.round(data.execution_intensity)} gCO₂/kWh`} />
            <Row label="Tokens processed" value={data.tokens_used.toLocaleString()} />
            <Row label="Estimated energy" value={`${(data.energy_kwh * 1000).toFixed(4)} Wh`} />
            <Row label="Emissions (actual vs immediate)" value={`${formatCO2(data.actual_emissions_g)} vs ${formatCO2(data.baseline_emissions_g)}`} />
            <Row label="CO₂ avoided" value={formatCO2(data.carbon_saved_g)} highlight />

            {data.triage_reasoning && (
              <div className="mt-6">
                <p className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2">AI triage decision</p>
                <p className="text-sm text-slate-300 leading-relaxed">{data.triage_reasoning}</p>
              </div>
            )}

            <div className="mt-8 p-6 bg-white/5 rounded-2xl border border-white/10">
              <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-4">Cryptographic proof (HMAC-SHA256)</h4>
              <div className="font-mono text-[10px] break-all text-slate-400 bg-black/40 p-4 rounded-xl border border-white/5">
                ID: {data.task_id}
                <br />
                SIG: {data.signature}
              </div>
              <a
                href={certificateUrl(data.task_id)}
                target="_blank"
                rel="noreferrer"
                className="inline-block mt-4 text-xs font-bold text-green-400 hover:text-green-300"
              >
                Open the PDF certificate →
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VerificationPage;
