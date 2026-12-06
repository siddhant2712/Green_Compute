import axios from 'axios';

// Set VITE_API_URL at build time for deployment (e.g. https://green-compute-api.onrender.com)
export const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '');

export const api = axios.create({ baseURL: API_BASE_URL });

export const certificateUrl = (requestId: string) => `${API_BASE_URL}/certificate/${requestId}`;

/** Pull a readable message out of an axios error (FastAPI puts it in `detail`). */
export const errorMessage = (err: unknown): string => {
  if (axios.isAxiosError(err)) {
    const detail = err.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg).replace(/^Value error, /, '');
    if (!err.response) return 'Cannot reach the Green-Compute API.';
  }
  return 'Something went wrong.';
};

export interface RegionInfo {
  simulated: boolean;
  source: string;
}

export interface GlobalOptimization {
  best_region: string;
  intensities: Record<string, number>;
  scores: Record<string, number>;
  regions: Record<string, RegionInfo>;
}

export interface CarbonStatus {
  current: number;
  p30_threshold: number;
  is_green: boolean;
  forecast_summary: string;
  region: string;
  simulated: boolean;
  source: string;
  global_optimization: GlobalOptimization;
}

export interface Forecast {
  region: string;
  simulated: boolean;
  source: string;
  /** forecast: next 48 h; history: measured past 1-2 days (region publishes no forecast); simulated */
  kind: 'forecast' | 'history' | 'simulated';
  p30_threshold: number;
  points: { time: string; intensity: number }[];
}

export interface GridMix {
  region: string;
  available: boolean;
  source: string;
  mix: { fuel: string; perc: number }[];
  low_carbon_percent: number | null;
}

export interface Stats {
  completed: number;
  paused: number;
  failed: number;
  deferred_completed: number;
  total_tokens: number;
  total_energy_kwh: number;
  baseline_emissions_g: number;
  actual_emissions_g: number;
  saved_g: number;
  reduction_percent: number;
}

export interface TaskResponse {
  request_id: string;
  status: 'queued' | 'paused' | 'running' | 'completed' | 'failed';
  priority: 'urgent' | 'deferrable';
  name: string;
  input_data: string | null;
  output: string | null;
  error: string | null;
  triage_reasoning: string | null;
  assigned_region: string | null;
  routing_logic: string | null;
  p30_threshold: number | null;
  baseline_intensity: number | null;
  execution_intensity: number | null;
  execution_data: 'live' | 'simulated' | null;
  tokens_used: number | null;
  energy_kwh: number | null;
  baseline_emissions: number;
  actual_emissions: number;
  emissions_saved: number;
  model_name: string | null;
  created_at: string;
  completed_at: string | null;
  deadline: string | null;
  verify_url: string | null;
}

export const getCarbonStatus = async (region = 'UK') =>
  (await api.get<CarbonStatus>('/carbon', { params: { region } })).data;

export const getForecast = async (region = 'UK') =>
  (await api.get<Forecast>('/forecast', { params: { region } })).data;

export const getGridMix = async (region = 'UK') =>
  (await api.get<GridMix>('/grid-mix', { params: { region } })).data;

export const getStats = async () => (await api.get<Stats>('/stats')).data;

export const submitTask = async (priority: string, payload: Record<string, string>) =>
  (await api.post<TaskResponse>('/tasks', { priority, payload })).data;

export interface TokenEstimate {
  prompt_tokens: number;
  method: 'gemini' | 'approximate';
  model: string | null;
  typical_task_tokens: number | null;
  typical_task_energy_wh: number | null;
  past_tasks: number;
}

export const estimateTokens = async (prompt: string) =>
  (await api.post<TokenEstimate>('/estimate', { prompt })).data;

export const getTasks = async () => (await api.get<TaskResponse[]>('/tasks')).data;

export const verifyCertificate = async (id: string, sig: string) =>
  (await api.get(`/verify/${id}`, { params: { sig } })).data;

/** Backend timestamps are naive UTC; mark them as UTC so the browser converts to local time. */
export const parseUtc = (s: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);

/** Per-task emissions are tiny: show mg below 1 g, kg above 1000 g. */
export const formatCO2 = (grams: number): string => {
  const abs = Math.abs(grams);
  if (abs === 0) return '0 g';
  if (abs < 1) return `${(grams * 1000).toFixed(2)} mg`;
  if (abs < 1000) return `${grams.toFixed(2)} g`;
  return `${(grams / 1000).toFixed(2)} kg`;
};
