import React, { useEffect, useState } from 'react';
import {
  Send, Clock, CheckCircle2, PauseCircle, AlertCircle, FileText, Activity, ShieldCheck, ChevronDown, XCircle,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { certificateUrl, errorMessage, estimateTokens, formatCO2, parseUtc, submitTask } from '../api';
import type { TaskResponse, TokenEstimate } from '../api';

interface Props {
  tasks: TaskResponse[];
  onTaskSubmitted: (task: TaskResponse) => void;
  mode?: 'submission' | 'queue';
}

const REGIONS = [
  { value: 'auto', label: '🌐 Auto (lowest carbon)', flag: '🌐' },
  { value: 'UK', label: '🇬🇧 United Kingdom (live)', flag: '🇬🇧' },
  { value: 'IN', label: '🇮🇳 India (simulated)', flag: '🇮🇳' },
  { value: 'DE', label: '🇩🇪 Germany (live)', flag: '🇩🇪' },
  { value: 'US', label: '🇺🇸 USA West · California (live)', flag: '🇺🇸' },
];

const MAX_PROMPT = 4000;

const STATUS_STYLE: Record<string, string> = {
  completed: 'text-green-400 bg-green-500/10 border-green-500/20',
  paused: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
  running: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
  failed: 'text-red-400 bg-red-500/10 border-red-500/20',
};

const StatusIcon: React.FC<{ status: string }> = ({ status }) => {
  switch (status) {
    case 'completed': return <CheckCircle2 size={16} />;
    case 'paused': return <PauseCircle size={16} />;
    case 'running': return <Clock size={16} className="animate-spin" />;
    case 'failed': return <XCircle size={16} />;
    default: return <AlertCircle size={16} />;
  }
};

const TaskBoard: React.FC<Props> = ({ tasks, onTaskSubmitted, mode = 'submission' }) => {
  const [prompt, setPrompt] = useState('');
  const [taskName, setTaskName] = useState('');
  const [priority, setPriority] = useState('deferrable');
  const [targetRegion, setTargetRegion] = useState('auto');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<{ prompt: string; result: TokenEstimate | null } | null>(null);

  // Ask the backend how many tokens the prompt uses, once typing pauses
  useEffect(() => {
    const text = prompt.trim();
    if (mode !== 'submission' || !text) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      estimateTokens(text)
        .then((result) => { if (!cancelled) setEstimate({ prompt: text, result }); })
        .catch(() => { if (!cancelled) setEstimate({ prompt: text, result: null }); });
    }, 600);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [prompt, mode]);

  const currentEstimate = prompt.trim() && estimate?.prompt === prompt.trim() ? estimate : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const payload: Record<string, string> = { prompt, name: taskName };
      if (targetRegion !== 'auto') payload.preferred_region = targetRegion;
      const task = await submitTask(priority, payload);
      onTaskSubmitted(task);
      setPrompt('');
      setTaskName('');
      setTargetRegion('auto');
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (mode === 'submission') {
    return (
      <div className="glass p-6 md:p-10 rounded-3xl">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-[10px] font-bold tracking-[0.2em] text-slate-500 uppercase mb-8 text-center">
            New Workload
          </h2>
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="flex flex-col gap-4">
              <input
                type="text"
                value={taskName}
                maxLength={120}
                onChange={(e) => setTaskName(e.target.value)}
                placeholder="Task name (e.g. Weekly newsletter draft)"
                className="w-full bg-white/5 border border-white/10 rounded-full py-4 px-8 text-white placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-white/20 backdrop-blur-md transition-all font-semibold"
              />
              <div className="relative">
                <textarea
                  value={prompt}
                  maxLength={MAX_PROMPT}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="The prompt Gemini will run, e.g. Summarise the benefits of carbon-aware computing in three bullet points."
                  className="w-full bg-white/5 border border-white/10 rounded-[32px] p-8 text-white placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-white/20 min-h-[160px] resize-none backdrop-blur-md transition-all text-lg leading-relaxed"
                />
                <span className="absolute bottom-4 right-8 text-[10px] text-slate-600 font-mono">{prompt.length}/{MAX_PROMPT}</span>
              </div>
              {prompt.trim() && (
                <div className="flex flex-col md:flex-row md:items-center md:justify-center gap-1 md:gap-3 px-4 text-[11px] text-slate-400 text-center">
                  {!currentEstimate ? (
                    <span className="text-slate-600">Counting tokens...</span>
                  ) : !currentEstimate.result ? (
                    <span className="text-slate-600">Token estimate unavailable</span>
                  ) : (
                    <>
                      <span>
                        Prompt: <b className="text-white font-mono">{currentEstimate.result.prompt_tokens.toLocaleString()}</b> tokens
                        <span className="text-slate-600"> ({currentEstimate.result.method === 'gemini' ? 'counted by Gemini' : 'approx. 4 characters per token'})</span>
                      </span>
                      {currentEstimate.result.typical_task_tokens != null && (
                        <span>
                          <span className="hidden md:inline text-slate-700 mr-3">·</span>
                          Whole task incl. reply: typically ~<b className="text-white font-mono">{currentEstimate.result.typical_task_tokens.toLocaleString()}</b> tokens
                          {currentEstimate.result.typical_task_energy_wh != null && <> ≈ {currentEstimate.result.typical_task_energy_wh} Wh</>}
                          <span className="text-slate-600"> (median of {currentEstimate.result.past_tasks} past task{currentEstimate.result.past_tasks === 1 ? '' : 's'})</span>
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
            <div className="flex flex-col md:flex-row items-center justify-center gap-4">
              <div className="relative w-full md:w-auto">
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="w-full md:w-auto bg-white/10 border border-white/10 rounded-full px-8 py-4 text-sm font-semibold focus:outline-none text-slate-200 backdrop-blur-md appearance-none cursor-pointer pr-12"
                >
                  <option value="deferrable" className="bg-black">🌱 Deferrable (AI decides)</option>
                  <option value="urgent" className="bg-black">⚡ Urgent (run now)</option>
                </select>
                <div className="absolute right-6 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500">
                  <Clock size={14} />
                </div>
              </div>

              <div className="relative w-full md:w-auto">
                <select
                  value={targetRegion}
                  onChange={(e) => setTargetRegion(e.target.value)}
                  className="w-full md:w-auto bg-white/10 border border-white/10 rounded-full px-8 py-4 text-sm font-semibold focus:outline-none text-slate-200 backdrop-blur-md appearance-none cursor-pointer pr-12"
                >
                  {REGIONS.map(r => (
                    <option key={r.value} value={r.value} className="bg-black">{r.label}</option>
                  ))}
                </select>
                <div className="absolute right-6 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500">
                  <span className="text-xs font-bold">{REGIONS.find(r => r.value === targetRegion)?.flag}</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || !prompt.trim()}
                className="w-full md:w-auto bg-white text-black hover:bg-slate-200 disabled:bg-white/10 disabled:text-white/20 font-bold py-4 px-12 rounded-full transition-all flex items-center justify-center gap-3 transform active:scale-[0.98] shadow-lg shadow-white/5"
              >
                <Send size={18} />
                <span>{isSubmitting ? 'Gemini is working...' : 'Dispatch Job'}</span>
              </button>
            </div>
            {submitError && (
              <p className="text-center text-sm text-red-400 bg-red-500/5 border border-red-500/10 rounded-2xl py-3 px-6">
                {submitError}
              </p>
            )}
            <p className="text-center text-[11px] text-slate-600">
              Gemini triages the task, then it runs now if the grid is below its green threshold, or waits (up to its
              deadline) until it is.
            </p>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="glass p-4 md:p-10 rounded-3xl overflow-hidden">
      <h2 className="text-[10px] font-bold tracking-[0.2em] text-slate-500 uppercase mb-10 text-center">
        Live Orchestration Queue
      </h2>
      <div className="space-y-3">
        <div className="hidden md:grid grid-cols-12 gap-4 px-8 py-4 border-b border-white/5 text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-6">
          <div className="col-span-5">Task</div>
          <div className="col-span-3 text-center">Status</div>
          <div className="col-span-4 text-right">Result</div>
        </div>

        <AnimatePresence initial={false}>
          {tasks.length === 0 ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="text-center py-20 bg-white/[0.01] rounded-3xl border border-dashed border-white/10"
            >
              <Activity className="mx-auto mb-4 text-slate-700 animate-pulse" size={32} />
              <p className="text-slate-500 text-sm font-medium tracking-tight">
                Submit a task above to see it triaged, scheduled and run.
              </p>
            </motion.div>
          ) : (
            tasks.map((task) => {
              const isOpen = expanded === task.request_id;
              const measured = task.tokens_used != null;
              return (
                <motion.div
                  key={task.request_id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-white/[0.02] hover:bg-white/[0.04] rounded-3xl border border-white/5 transition-all duration-500 group"
                >
                  <div className="p-6 flex flex-col md:grid md:grid-cols-12 gap-6 md:gap-4 items-center">
                    <button
                      type="button"
                      onClick={() => setExpanded(isOpen ? null : task.request_id)}
                      className="col-span-5 flex items-center justify-start w-full gap-5 text-left"
                    >
                      <div className={`p-3 rounded-2xl border flex-shrink-0 ${STATUS_STYLE[task.status] ?? 'text-slate-500 bg-white/5 border-white/10'}`}>
                        <StatusIcon status={task.status} />
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono text-[9px] text-slate-500 mb-0.5 tracking-widest uppercase opacity-60">ID: {task.request_id.slice(0, 8)}</p>
                        <p className="text-sm font-bold text-white mb-1 line-clamp-1">{task.name}</p>
                        <p className="text-[10px] font-medium text-slate-500 flex items-center gap-2 flex-wrap">
                          {task.priority === 'urgent' ? '⚡ Urgent' : '🌱 Carbon-aware'}
                          <span className="w-1 h-1 rounded-full bg-slate-700"></span>
                          {task.assigned_region && <span className="text-blue-400/80 font-bold uppercase tracking-tighter">Node: {task.assigned_region}</span>}
                          <span className="w-1 h-1 rounded-full bg-slate-700"></span>
                          {parseUtc(task.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          <ChevronDown size={12} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                        </p>
                      </div>
                    </button>

                    <div className="col-span-3 flex flex-col items-center justify-center w-full md:w-auto md:px-6 md:border-x border-white/5">
                      <div className={`px-5 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-[0.2em] w-full text-center ${STATUS_STYLE[task.status] ?? 'text-slate-500 bg-white/5'}`}>
                        {task.status}
                      </div>
                      {task.status === 'paused' && task.deadline && (
                        <p className="text-[10px] text-amber-500/80 mt-2 text-center font-bold tracking-tight">
                          Waiting for green grid · by {parseUtc(task.deadline).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                        </p>
                      )}
                      {task.status === 'running' && (
                        <p className="text-[10px] text-blue-400 mt-2 text-center font-bold tracking-tight animate-pulse">Running on Gemini...</p>
                      )}
                    </div>

                    <div className="col-span-4 flex items-center md:justify-end justify-center w-full md:w-auto gap-3 flex-wrap">
                      {task.status === 'completed' && measured ? (
                        <>
                          <div className="text-right">
                            <p className="text-[10px] uppercase text-slate-500 font-bold tracking-widest mb-1">Saved</p>
                            <p className="text-green-400 font-bold text-sm tracking-tighter">{formatCO2(task.emissions_saved)} <span className="text-[10px] font-normal">CO₂</span></p>
                            <p className="text-[10px] text-slate-500 font-mono mt-0.5">{task.tokens_used?.toLocaleString()} tokens</p>
                          </div>
                          <a
                            href={certificateUrl(task.request_id)}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center gap-2 bg-white/5 hover:bg-white text-white hover:text-black text-xs font-bold py-3 px-5 rounded-full border border-white/10 transition-all duration-500"
                            title="Open the signed PDF certificate"
                          >
                            <FileText size={16} />
                            <span>Certificate</span>
                          </a>
                          {task.verify_url && (
                            <a
                              href={task.verify_url}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-green-400 transition-colors"
                              title="Open the public verification page"
                            >
                              <ShieldCheck size={14} /> Verify
                            </a>
                          )}
                        </>
                      ) : task.status === 'completed' ? (
                        <span className="text-[10px] text-slate-600 font-bold uppercase tracking-widest">Legacy task · no measurements</span>
                      ) : task.status === 'failed' ? (
                        <span className="text-[10px] text-red-400 font-bold">{task.error?.slice(0, 80) ?? 'Failed'}</span>
                      ) : (
                        <span className="text-[10px] text-slate-600 font-bold uppercase tracking-widest">Pending</span>
                      )}
                    </div>
                  </div>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="px-6 pb-6 grid md:grid-cols-2 gap-4 text-xs">
                          <div className="space-y-3">
                            {task.triage_reasoning && (
                              <div>
                                <p className="text-[10px] uppercase text-slate-500 font-bold tracking-widest mb-1">AI triage</p>
                                <p className="text-slate-300 leading-relaxed">{task.triage_reasoning}</p>
                              </div>
                            )}
                            {task.routing_logic && (
                              <div>
                                <p className="text-[10px] uppercase text-slate-500 font-bold tracking-widest mb-1">Routing</p>
                                <p className="text-slate-300">{task.routing_logic}</p>
                              </div>
                            )}
                            {measured && task.status === 'completed' && (
                              <div className="grid grid-cols-2 gap-2 text-slate-400">
                                <span>Baseline grid</span><span className="text-white">{Math.round(task.baseline_intensity ?? 0)} g/kWh (UK)</span>
                                <span>Execution grid</span><span className="text-white">{Math.round(task.execution_intensity ?? 0)} g/kWh ({task.assigned_region})</span>
                                <span>Tokens</span><span className="text-white">{task.tokens_used?.toLocaleString()}</span>
                                <span>Emissions</span><span className="text-white">{formatCO2(task.actual_emissions)} vs {formatCO2(task.baseline_emissions)}</span>
                                <span>Model</span><span className="text-white">{task.model_name}</span>
                              </div>
                            )}
                          </div>
                          <div>
                            <p className="text-[10px] uppercase text-slate-500 font-bold tracking-widest mb-1">Model output</p>
                            <div className="bg-black/40 border border-white/5 rounded-2xl p-4 text-slate-300 whitespace-pre-wrap max-h-64 overflow-y-auto leading-relaxed">
                              {task.output ?? (task.status === 'paused' ? 'Not run yet: waiting for a greener grid.' : task.error ?? '—')}
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

export default TaskBoard;
