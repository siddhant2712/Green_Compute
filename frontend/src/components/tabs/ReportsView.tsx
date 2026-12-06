import React from 'react';
import { FileText, Download, ShieldCheck } from 'lucide-react';
import { motion } from 'framer-motion';
import { certificateUrl, formatCO2, parseUtc } from '../../api';
import type { Stats, TaskResponse } from '../../api';

interface Props {
  tasks: TaskResponse[];
  stats: Stats | null;
}

const ReportsView: React.FC<Props> = ({ tasks, stats }) => {
  const certified = tasks.filter(t => t.status === 'completed' && t.verify_url);

  return (
    <div className="space-y-8 max-w-6xl mx-auto px-4">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-12">
        <h2 className="text-3xl font-bold tracking-tight text-white mb-2">Sustainability Reports</h2>
        <p className="text-slate-500 font-medium">
          Every completed task gets a signed PDF certificate. Anyone can check it on the public verification page.
        </p>
      </motion.div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
        <div className="glass p-8 rounded-[32px] border-green-500/10">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-4">Total CO₂ avoided</p>
          <h3 className="text-4xl font-bold text-green-400">{stats ? formatCO2(stats.saved_g) : '—'}</h3>
          <p className="text-xs text-slate-500 mt-2">
            {stats ? `${formatCO2(stats.actual_emissions_g)} emitted vs ${formatCO2(stats.baseline_emissions_g)} if run immediately` : ''}
          </p>
        </div>
        <div className="glass p-8 rounded-[32px] border-blue-500/10">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-4">Emissions reduction</p>
          <h3 className="text-4xl font-bold text-blue-400">{stats ? stats.reduction_percent : '—'}<span className="text-lg text-slate-500">%</span></h3>
          <p className="text-xs text-slate-500 mt-2">Compared with running every task immediately on the UK grid</p>
        </div>
        <div className="glass p-8 rounded-[32px] border-purple-500/10">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-4">Signed certificates</p>
          <h3 className="text-4xl font-bold text-purple-400">{certified.length}</h3>
          <p className="text-xs text-slate-500 mt-2">
            {stats ? `${stats.total_tokens.toLocaleString()} tokens · ${(stats.total_energy_kwh * 1000).toFixed(3)} Wh estimated` : ''}
          </p>
        </div>
      </div>

      <div className="glass rounded-[32px] overflow-hidden">
        <div className="p-8 border-b border-white/5">
          <h3 className="text-sm font-bold tracking-[0.2em] uppercase text-white">Certificates</h3>
        </div>

        <div className="divide-y divide-white/5">
          {certified.length === 0 ? (
            <div className="py-20 text-center">
              <FileText size={48} className="mx-auto text-slate-800 mb-6" />
              <p className="text-slate-500 font-medium">No certificates yet. Completed tasks appear here.</p>
            </div>
          ) : (
            certified.map((task) => (
              <motion.div
                key={task.request_id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="p-6 hover:bg-white/[0.02] flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all"
              >
                <div className="flex items-center gap-6 min-w-0">
                  <div className="bg-green-500/10 p-3 rounded-2xl shrink-0">
                    <FileText size={24} className="text-green-500" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-white mb-0.5 tracking-tight truncate">{task.name}</h4>
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                      Saved {formatCO2(task.emissions_saved)} CO₂ · {task.assigned_region} ·{' '}
                      {task.completed_at ? parseUtc(task.completed_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <a
                    href={task.verify_url ?? '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 text-[10px] font-bold text-slate-400 hover:text-green-400 uppercase tracking-widest transition-colors"
                  >
                    <ShieldCheck size={14} /> Verify
                  </a>
                  <a
                    href={certificateUrl(task.request_id)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 bg-white text-black hover:bg-slate-200 text-[10px] font-bold py-2.5 px-6 rounded-full transition-all tracking-widest uppercase"
                  >
                    <Download size={14} /> PDF
                  </a>
                </div>
              </motion.div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default ReportsView;
