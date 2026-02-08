
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { UnifiedDataPoint, GenesysCredentials, AgentPerformance, CallerData, InteractionRecord } from './types';
import { 
  GENESYS_ORG_DEFAULT, 
  GENESYS_REGION_DEFAULT, 
  MOS_THRESHOLD_DEFAULT, 
  POLLING_INTERVAL_MS,
  QUEUE_NAME_DEFAULT 
} from './constants';
import { fetchRealtimeMetrics, getQueueIdByName, fetchRecentInteractions } from './services/genesysService';
import { analyzeMOSPerformance } from './services/geminiService';
import MOSChart from './components/MOSChart';
import AgentPerformanceTable from './components/AgentPerformanceTable';
import UnifiedDashboardChart from './components/UnifiedDashboardChart';
import TopCallersChart from './components/TopCallersChart';
import AHTChart from './components/AHTChart';
import AgentsChart from './components/AgentsChart';
import PlannerTab from './components/PlannerTab';
import ReasonsBranchTab from './components/ReasonsBranchTab';
import CustomersTab from './components/CustomersTab';
import RecordingsView from './components/RecordingsView';

type TabType = 'interval' | 'daily';
type SubTabType = 'summary' | 'charts' | 'agents' | 'wrapup' | 'branches' | 'reasonsbranch' | 'topcallers' | 'customers' | 'recordings' | 'planner' | 'aiforensics';

const getRAGColor = (type: 'mos' | 'sl' | 'abandoned', value: number | null, offered?: number) => {
  if (value === null) return 'text-slate-400';
  if (type === 'mos') return value < 4.3 ? 'text-rose-600' : value < 4.7 ? 'text-amber-500' : 'text-emerald-600';
  if (type === 'sl') return value < 80 ? 'text-rose-600' : value < 90 ? 'text-amber-500' : 'text-emerald-600';
  if (type === 'abandoned') { 
    const percent = offered && offered > 0 ? (value / offered) * 100 : 0; 
    return percent > 10 ? 'text-rose-600' : percent > 5 ? 'text-amber-500' : 'text-emerald-600'; 
  }
  return 'text-slate-900';
}

const KPIBox = ({ label, value, icon, color, bg = "bg-white" }: { label: string, value: React.ReactNode, icon: string, color: string, bg?: string }) => (
  <div className={`${bg} p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col items-center text-center transition-all hover:shadow-md`}>
    <div className={`w-10 h-10 rounded-full flex items-center justify-center mb-2 bg-slate-50`}>
      <i className={`fa-solid ${icon} ${color} text-sm`}></i>
    </div>
    <p className="text-[10px] font-bold uppercase text-slate-400 mb-1 tracking-wider">{label}</p>
    <div className={`text-lg font-black tracking-tight truncate w-full ${color}`}>{value}</div>
  </div>
);

const App: React.FC = () => {
  const [creds, setCreds] = useState<any | null>(null);
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const [unifiedHistory, setUnifiedHistory] = useState<UnifiedDataPoint[]>([]);
  const [agentStats, setAgentStats] = useState<AgentPerformance[]>([]);
  const [topCallers, setTopCallers] = useState<CallerData[]>([]);
  const [recordings, setRecordings] = useState<InteractionRecord[]>([]);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isConfigOpen, setIsConfigOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<TabType>('interval');
  const [activeSubTab, setActiveSubTab] = useState<SubTabType>('summary');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  
  const [formData, setFormData] = useState({
    queueName: QUEUE_NAME_DEFAULT, threshold: MOS_THRESHOLD_DEFAULT,
  });

  const [isAiAnalyzing, setIsAiAnalyzing] = useState(false);
  const [aiAnalysisResult, setAiAnalysisResult] = useState<string | null>(null);

  const handleRunAiAnalysis = async () => {
    try {
      if (!(await (window as any).aistudio.hasSelectedApiKey())) {
        await (window as any).aistudio.openSelectKey();
      }
      setIsAiAnalyzing(true);
      setAiAnalysisResult(null);
      setError(null);
      const result = await analyzeMOSPerformance(unifiedHistory.map(h => ({
        timestamp: h.timestamp,
        mos: h.mos || 0,
        conversationsCount: h.conversationsCount
      })));
      setAiAnalysisResult(result);
    } catch (err: any) {
      if (err.message === "RE-AUTH_REQUIRED" || err.message?.includes("Requested entity was not found")) {
        await (window as any).aistudio.openSelectKey();
      } else {
        setError(err.message || "Quality Forensics analysis failed.");
      }
    } finally {
      setIsAiAnalyzing(false);
    }
  };

  const fetchData = useCallback(async () => {
    if (!activeQueueId) return;
    setIsFetching(true);
    try {
      const metrics = await fetchRealtimeMetrics(null, activeQueueId, '', selectedDate);
      setUnifiedHistory(metrics.history || []);
      setAgentStats(metrics.agents || []);
      setTopCallers(metrics.topCallers || []);
      
      const recs = await fetchRecentInteractions(null, activeQueueId);
      setRecordings(recs);
    } catch (err: any) { 
      setError(err.message);
    } finally { setIsFetching(false); }
  }, [activeQueueId, selectedDate]);

  useEffect(() => {
    if (!activeQueueId) return;
    fetchData();
    const interval = setInterval(fetchData, POLLING_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [activeQueueId, fetchData]);

  const handleConnect = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    try {
      const { queueId } = await getQueueIdByName(null, formData.queueName.trim());
      setCreds({}); 
      setActiveQueueId(queueId); 
      setIsConfigOpen(false);
    } catch (err: any) { 
       setError(err.message); 
    }
  };

  const dailyAggregatedHistory = useMemo(() => {
    if (activeTab === 'interval') return unifiedHistory.map(h => ({ ...h, timestamp: h.timestamp.split(' ')[1] }));
    // Simplified daily view for the refactor
    return unifiedHistory;
  }, [unifiedHistory, activeTab]);

  const metrics = useMemo(() => {
    const totalOffered = dailyAggregatedHistory.reduce((acc, d) => acc + d.offered, 0);
    const totalAnswered = dailyAggregatedHistory.reduce((acc, d) => acc + d.answered, 0);
    const totalAbandoned = dailyAggregatedHistory.reduce((acc, d) => acc + d.abandoned, 0);
    const totalAgents = agentStats.length;
    const avgSL = totalOffered > 0 ? (dailyAggregatedHistory.reduce((acc, d) => acc + (d.slPercent || 0), 0) / dailyAggregatedHistory.length) : 0;
    const avgMOS = totalOffered > 0 ? (dailyAggregatedHistory.reduce((acc, d) => acc + (d.mos || 0), 0) / dailyAggregatedHistory.length) : 0;
    const avgAHT = totalAnswered > 0 ? (dailyAggregatedHistory.reduce((acc, d) => acc + (d.aht || 0), 0) / dailyAggregatedHistory.length) : 0;

    return { summary: { mos: avgMOS, sl: avgSL, offered: totalOffered, answered: totalAnswered, abandoned: totalAbandoned, agents: totalAgents, aht: avgAHT, avgCalls: totalAgents > 0 ? totalAnswered / totalAgents : 0 } };
  }, [dailyAggregatedHistory, agentStats]);

  const subTabLabels: Record<SubTabType, string> = { summary: 'Summary', charts: 'Charts', agents: 'Agents', wrapup: 'Call Reasons', branches: 'Branches', reasonsbranch: 'Reasons/Branch', topcallers: 'Top Callers', customers: 'Customers', recordings: 'Recordings', planner: 'Planner', aiforensics: 'AI Forensics' };

  return (
    <div className={`min-h-screen relative flex flex-col bg-slate-50 text-slate-900 font-['Inter']`}>
      {isFetching && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/80 backdrop-blur-md">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-xs font-black uppercase tracking-widest text-emerald-600">Syncing Mawsool...</p>
          </div>
        </div>
      )}

      <div className="sticky top-0 z-40 bg-white shadow-sm">
        <header className="px-6 py-4 flex items-center justify-between gap-4 border-b border-slate-100">
          <div className="flex items-center gap-4">
            <img src="/mawsool.png" alt="Mawsool" className="w-12 h-12 object-contain rounded-xl shadow-md" />
            <div>
              <h1 className="text-xl font-black tracking-tight text-slate-900 leading-none">Mawsool</h1>
              <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest mt-1">Authenticated via Secure Bridge</p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            {!isConfigOpen && (
              <div className="flex items-center gap-3">
                <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-900 outline-none" />
                <button onClick={() => setIsConfigOpen(true)} className="w-10 h-10 rounded-lg bg-white border border-slate-200 text-slate-600 flex items-center justify-center"><i className="fa-solid fa-sliders"></i></button>
              </div>
            )}
          </div>
        </header>

        {!isConfigOpen && (
          <div className="px-6 pt-4 bg-slate-100 border-b border-slate-200">
            <div className="max-w-7xl mx-auto flex flex-wrap gap-1">
              {(Object.keys(subTabLabels) as SubTabType[]).map(st => (
                <button key={st} onClick={() => setActiveSubTab(st)} className={`px-4 py-3 text-[10px] font-black tracking-wider uppercase transition-all border border-slate-300 rounded-t-xl ${activeSubTab === st ? 'bg-slate-50 border-b-transparent text-emerald-600' : 'bg-slate-200 text-slate-500 hover:bg-slate-300'}`}>
                  {subTabLabels[st]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <main className="flex-grow max-w-7xl w-full mx-auto p-4 md:p-8">
        {isConfigOpen ? (
          <div className="max-w-xl mx-auto py-12">
            <div className="bg-white p-10 rounded-[2.5rem] shadow-xl border border-slate-200 text-center">
              <img src="/mawsool.png" alt="Mawsool" className="w-20 h-20 object-contain mx-auto mb-4" />
              <h2 className="text-2xl font-black text-slate-900 tracking-tight">Mawsool Terminal</h2>
              <p className="text-xs text-slate-500 mt-2 mb-8 uppercase font-bold tracking-widest">Secure Server-Side Synchronization</p>
              
              <form onSubmit={handleConnect} className="space-y-6">
                <div className="space-y-1 text-left">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Target Queue</label>
                  <input type="text" value={formData.queueName} onChange={e => setFormData({...formData, queueName: e.target.value})} className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl outline-none" />
                </div>
                <button type="submit" className="w-full py-4 bg-emerald-500 text-white font-black rounded-xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-3">
                  <i className="fa-solid fa-shield-halved"></i> Initialize Secure Feed
                </button>
                {error && (<div className="p-4 bg-rose-50 text-rose-600 rounded-xl text-xs font-bold">{error}</div>)}
              </form>
            </div>
          </div>
        ) : (
          <div className="space-y-8 animate-in fade-in">
            {activeSubTab === 'summary' && (
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
                <KPIBox label="Avg MOS" value={metrics.summary.mos.toFixed(2)} icon="fa-microphone-lines" color={getRAGColor('mos', metrics.summary.mos)} />
                <KPIBox label="Avg SL%" value={`${metrics.summary.sl.toFixed(1)}%`} icon="fa-bolt" color={getRAGColor('sl', metrics.summary.sl)} />
                <KPIBox label="Offered" value={metrics.summary.offered} icon="fa-phone-volume" color="text-slate-900" />
                <KPIBox label="Answered" value={metrics.summary.answered} icon="fa-headset" color="text-slate-900" />
                <KPIBox label="Abandoned" value={metrics.summary.abandoned} icon="fa-phone-slash" color={getRAGColor('abandoned', metrics.summary.abandoned, metrics.summary.offered)} />
                <KPIBox label="Agents" value={metrics.summary.agents} icon="fa-users" color="text-slate-900" />
                <KPIBox label="AHT" value={`${metrics.summary.aht.toFixed(0)}s`} icon="fa-clock" color="text-slate-900" />
                <KPIBox label="Calls/Agent" value={metrics.summary.avgCalls.toFixed(1)} icon="fa-calculator" color="text-slate-900" />
              </div>
            )}
            
            {activeSubTab === 'charts' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm md:col-span-2">
                  <h4 className="text-xs font-black uppercase text-slate-900 mb-6 flex items-center gap-2"><i className="fa-solid fa-microphone-lines text-emerald-500"></i> Voice Quality (MOS)</h4>
                  <MOSChart data={dailyAggregatedHistory} threshold={formData.threshold} />
                </div>
                <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm md:col-span-2">
                  <h4 className="text-xs font-black uppercase text-slate-900 mb-6 flex items-center gap-2"><i className="fa-solid fa-phone-volume text-emerald-500"></i> Traffic & Service Levels</h4>
                  <div className="h-[400px]"><UnifiedDashboardChart data={dailyAggregatedHistory} /></div>
                </div>
              </div>
            )}

            {activeSubTab === 'aiforensics' && (
              <div className="space-y-8 py-10 flex flex-col items-center">
                 <div className="w-20 h-20 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 mb-4">
                    <i className="fa-solid fa-brain text-4xl"></i>
                 </div>
                 <h3 className="text-lg font-black uppercase text-slate-900 tracking-tight">AI Quality Forensics</h3>
                 {aiAnalysisResult ? (
                    <div className="w-full max-w-4xl bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
                       <div className="whitespace-pre-wrap text-sm text-slate-700 leading-relaxed font-sans p-4">{aiAnalysisResult}</div>
                       <button onClick={() => setAiAnalysisResult(null)} className="mt-8 px-6 py-2 bg-slate-100 text-slate-600 text-[10px] font-black uppercase rounded-xl">New Analysis</button>
                    </div>
                 ) : (
                   <button onClick={handleRunAiAnalysis} disabled={isAiAnalyzing} className="px-10 py-4 bg-emerald-500 text-white text-[10px] font-black uppercase tracking-widest rounded-2xl">
                     {isAiAnalyzing ? 'Analyzing...' : 'Execute Forensic Analysis'}
                   </button>
                 )}
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 px-8 py-4 flex items-center justify-between gap-4">
         <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Security Mode: Locked-Down Internal API Proxy</span>
         <p className="text-[10px] font-black uppercase text-slate-300">© 2025 Mawsool Labs</p>
      </footer>
    </div>
  );
};

export default App;
