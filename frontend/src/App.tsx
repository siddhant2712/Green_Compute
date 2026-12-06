import React, { useState, useEffect, useCallback } from 'react';
import { Shield, ShieldAlert, CloudRain } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import DashboardView from './components/dashboard/DashboardView';
import ComputeView from './components/tabs/ComputeView';
import ReportsView from './components/tabs/ReportsView';
import { getCarbonStatus, getStats, getTasks } from './api';
import type { CarbonStatus, Stats, TaskResponse } from './api';

const tabs = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'compute', label: 'Compute' },
  { id: 'reports', label: 'Reports' },
];

const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [carbonStatus, setCarbonStatus] = useState<CarbonStatus | null>(null);
  const [tasks, setTasks] = useState<TaskResponse[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [selectedRegion, setSelectedRegion] = useState('UK');
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

  const fetchStatus = useCallback(async (region: string) => {
    try {
      setCarbonStatus(await getCarbonStatus(region));
      setApiOnline(true);
    } catch (err) {
      console.error('Failed to fetch carbon status', err);
      setApiOnline(false);
    }
  }, []);

  const loadTasks = useCallback(async () => {
    try {
      const [list, totals] = await Promise.all([getTasks(), getStats()]);
      setTasks(list);
      setStats(totals);
    } catch (err) {
      console.error('Failed to load tasks', err);
    }
  }, []);

  // Poll faster while something is waiting on the grid, so resumed tasks show up promptly
  const waiting = tasks.some(t => t.status === 'paused' || t.status === 'running');

  useEffect(() => {
    const refresh = () => {
      fetchStatus(selectedRegion);
      loadTasks();
    };
    const first = setTimeout(refresh, 0);
    const interval = setInterval(refresh, waiting ? 15000 : 30000);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [selectedRegion, fetchStatus, loadTasks, waiting]);

  const handleTaskSubmitted = (task: TaskResponse) => {
    setTasks(prev => [task, ...prev]);
    getStats().then(setStats).catch(() => {});
  };

  const renderActiveView = () => {
    switch (activeTab) {
      case 'compute':
        return <ComputeView tasks={tasks} onTaskSubmitted={handleTaskSubmitted} />;
      case 'reports':
        return <ReportsView tasks={tasks} stats={stats} />;
      default:
        return (
          <DashboardView
            status={carbonStatus}
            tasks={tasks}
            stats={stats}
            apiOnline={apiOnline}
            selectedRegion={selectedRegion}
            onRegionChange={setSelectedRegion}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-black text-[#f5f5f7] selection:bg-green-500/30 font-sans">
      <div className="fixed top-0 left-0 w-full h-full overflow-hidden pointer-events-none -z-10 bg-black">
        <div className="absolute top-[-10%] left-[10%] w-[50%] h-[50%] bg-[#22c55e]/5 blur-[120px] rounded-full animate-glow"></div>
        <div className="absolute bottom-[-5%] right-[-5%] w-[30%] h-[30%] bg-blue-500/5 blur-[100px] rounded-full"></div>
      </div>

      <header className="fixed top-0 w-full bg-black/40 backdrop-blur-3xl border-b border-white/5 z-50 transition-all duration-500">
        <div className="max-w-[1400px] mx-auto px-4 md:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3 md:gap-12">
            <div className="flex items-center gap-2 group cursor-default">
              <div className="bg-green-500 p-1 rounded-sm">
                <CloudRain size={16} className="text-black" />
              </div>
              <h1 className="hidden sm:flex font-bold tracking-tight text-sm text-white uppercase items-center gap-1">
                <span className="text-green-500">GREEN</span>
                <span className="opacity-60">-COMPUTE</span>
              </h1>
            </div>

            <nav className="flex items-center">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2.5 md:px-5 h-16 text-[10px] md:text-[11px] font-semibold tracking-widest uppercase transition-all relative group ${activeTab === tab.id ? 'text-white' : 'text-slate-500 hover:text-slate-200'}`}
                >
                  {tab.label}
                  {activeTab === tab.id && (
                    <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-[2px] bg-green-500" />
                  )}
                  {activeTab === tab.id && <div className="absolute inset-0 bg-white/[0.03] -z-10" />}
                </button>
              ))}
            </nav>
          </div>

          <div
            className="hidden sm:flex items-center gap-3 px-4 py-1.5 rounded-full border border-white/5 bg-white/[0.02] cursor-default"
            title={apiOnline === false ? 'The backend API is not reachable' : 'Connected to the Green-Compute API'}
          >
            {apiOnline === false ? (
              <ShieldAlert size={14} className="text-red-500" />
            ) : (
              <Shield size={14} className="text-green-500" />
            )}
            <span className="text-[10px] font-bold font-mono tracking-tighter text-slate-300">
              {apiOnline === null ? 'CONNECTING' : apiOnline ? 'API ONLINE' : 'API OFFLINE'}
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-[1400px] mx-auto px-6 pt-24 pb-12">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.02 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            {renderActiveView()}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="border-t border-white/5 py-8 mt-auto">
        <div className="max-w-[1400px] mx-auto px-6 flex flex-col md:flex-row gap-3 justify-between md:items-center text-[10px] text-slate-600 font-bold uppercase tracking-[0.2em]">
          <span>© 2026 Green-Compute</span>
          <span className="normal-case tracking-normal font-medium text-slate-500">
            Grid data: UK from National Grid ESO, Germany from Energy-Charts (Fraunhofer ISE, CC BY 4.0), USA West from California ISO, all live. India: simulated.
          </span>
        </div>
      </footer>
    </div>
  );
};

export default App;
