import React from 'react';
import { formatCO2, parseUtc } from '../../api';
import type { TaskResponse } from '../../api';

interface Props {
  tasks: TaskResponse[];
}

const STATUS_STYLE: Record<string, string> = {
  running: 'bg-green-500/10 text-green-500 border-green-500/20',
  paused: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
  completed: 'bg-blue-500/10 text-blue-500 border-blue-500/20',
  failed: 'bg-red-500/10 text-red-400 border-red-500/20',
};

const detail = (task: TaskResponse): string => {
  switch (task.status) {
    case 'paused':
      return task.deadline
        ? `Waiting for a greener grid in ${task.assigned_region} · runs by ${parseUtc(task.deadline).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
        : `Waiting for a greener grid in ${task.assigned_region}`;
    case 'running':
      return `Running in ${task.assigned_region}`;
    case 'completed':
      return task.tokens_used == null
        ? `Ran in ${task.assigned_region}`
        : `Ran in ${task.assigned_region} · saved ${formatCO2(task.emissions_saved)}`;
    case 'failed':
      return task.error ?? 'Failed';
    default:
      return 'Queued';
  }
};

const ActiveTasksCard: React.FC<Props> = ({ tasks }) => {
  const recent = tasks.slice(0, 6);

  return (
    <div className="glass p-8 rounded-[32px] h-full flex flex-col">
      <div className="mb-8">
        <h3 className="text-[10px] font-bold tracking-[0.2em] uppercase text-slate-500 mb-1">Recent AI Tasks</h3>
      </div>

      <div className="space-y-5 flex-1 overflow-y-auto pr-2 custom-scrollbar">
        {recent.map((task, idx) => (
          <div key={task.request_id} className="group cursor-default">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-3 w-full overflow-hidden">
                <span className="text-[10px] font-bold text-slate-600 font-mono flex-shrink-0">{String(idx + 1).padStart(2, '0')}</span>
                <h4 className="text-sm font-bold text-white group-hover:text-green-400 transition-colors duration-300 truncate pr-4">
                  {task.name}
                </h4>
              </div>
              <div className={`px-2.5 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-widest border ${STATUS_STYLE[task.status] ?? 'bg-white/5 text-slate-500 border-white/10'}`}>
                {task.status}
              </div>
            </div>
            <p className="ml-6 text-[10px] font-medium text-slate-500 truncate">{detail(task)}</p>
          </div>
        ))}

        {tasks.length === 0 && (
          <div className="py-12 text-center border border-dashed border-white/5 rounded-3xl">
            <p className="text-[10px] font-bold text-slate-600 uppercase tracking-widest leading-loose">
              No tasks yet<br />Submit one from the Compute tab
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default ActiveTasksCard;
