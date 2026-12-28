import { useMemo, useState } from 'react';
import {
  Legend,
  Line,
  LineChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { patchDocRecord } from '../lib/dataOps';
import { formatM3 } from '../lib/geo';
import { fetchHistory } from '../lib/serverSync';
import { usePolledJson } from '../hooks/usePolledJson';
import type { Hydropost } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';

const LINE_COLORS = ['#0EA5E9', '#10B981', '#F59E0B', '#A855F7', '#EC4899', '#84CC16'];

interface HydropostsViewProps {
  data: WorkspaceData;
}

export function HydropostsView({ data }: HydropostsViewProps) {
  const { isDispatcherOrAdmin, isLocalSession } = useAuth();
  const [editing, setEditing] = useState<Hydropost | null>(null);
  const [gatePct, setGatePct] = useState(50);

  const totalFlow = data.hydroposts.reduce((s, h) => s + (h.flowRateLps || 0), 0);
  const avgPressure =
    data.hydroposts.length > 0
      ? (
          data.hydroposts.reduce((s, h) => s + (h.pressureBar || 0), 0) /
          data.hydroposts.length
        ).toFixed(1)
      : '0.0';
  const alerts = data.hydroposts.filter((h) => h.status !== 'normal').length;

  const history = usePolledJson(fetchHistory, 60_000);
  const flowChart = useMemo(() => {
    const since = Date.now() - 24 * 3_600_000;
    return (history ?? [])
      .filter((p) => p.t >= since)
      .map((p) => ({
        t: `${String(new Date(p.t).getHours()).padStart(2, '0')}:${String(new Date(p.t).getMinutes()).padStart(2, '0')}`,
        ...p.hp,
      }));
  }, [history]);

  const saveGate = async () => {
    if (!editing) return;
    const nextFlow = Math.round((editing.maxFlowRateLps * gatePct) / 100);
    const nextStatus: Hydropost['status'] =
      gatePct >= 90 ? 'critical' : gatePct >= 75 ? 'warning' : 'normal';
    await patchDocRecord(isLocalSession, 'hydroposts', editing.id, {
      gateOpenPercent: gatePct,
      flowRateLps: nextFlow,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
    setEditing(null);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Umumiy oqim</div>
          <div className="text-xl font-bold font-mono tabular-nums text-sky-400 mt-1">
            {formatM3(totalFlow)} l/sek
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Faol gidropostlar</div>
          <div className="text-xl font-bold font-mono tabular-nums mt-1">
            {data.hydroposts.length} ta
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">O‘rtacha bosim</div>
          <div className="text-xl font-bold font-mono tabular-nums mt-1">
            {avgPressure} bar
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Ogohlantirishlar</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-400 mt-1">
            {alerts} ta
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-100">Kanallar va shlyuzlar sxemasi</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {data.hydroposts.map((hp) => (
              <div
                key={hp.id}
                className={`p-3.5 rounded-xl bg-[#0B1120] border space-y-2 ${
                  hp.status === 'critical'
                    ? 'border-rose-500/50'
                    : hp.status === 'warning'
                      ? 'border-amber-500/50'
                      : 'border-[#1E293B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">{hp.name}</span>
                  <span className="text-[11px] font-mono text-sky-400">{hp.code}</span>
                </div>
                <div className="flex justify-between text-xs font-mono tabular-nums text-slate-300">
                  <span>{hp.flowRateLps} l/sek</span>
                  <span>{hp.waterLevelCm} sm</span>
                  <span>{hp.pressureBar} bar</span>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Shlyuz ochiqligi</span>
                    <span className="font-mono">{hp.gateOpenPercent}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#1E293B] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        hp.status === 'critical'
                          ? 'bg-rose-500'
                          : hp.status === 'warning'
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                      }`}
                      style={{ width: `${hp.gateOpenPercent}%` }}
                    />
                  </div>
                </div>
                {isDispatcherOrAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(hp);
                      setGatePct(hp.gateOpenPercent);
                    }}
                    className="text-xs text-sky-400 hover:text-sky-300 font-medium"
                  >
                    Shlyuzni sozlash
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-100">24 soatlik oqim (l/sek)</div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={flowChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="t" stroke="#64748B" fontSize={12} />
                <YAxis stroke="#64748B" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                {data.hydroposts.map((hp, idx) => (
                  <Line
                    key={hp.id}
                    type="monotone"
                    dataKey={hp.id}
                    name={hp.code}
                    stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                    strokeWidth={2}
                    dot={flowChart.length < 4}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-4">
            <div className="text-sm font-semibold text-slate-100">{editing.name}</div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs text-slate-300">
                <span>Shlyuz ochiqligi</span>
                <span className="font-mono text-sky-400">{gatePct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={gatePct}
                onChange={(e) => setGatePct(Number(e.target.value))}
                className="w-full accent-sky-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => void saveGate()} className="h-10 rounded-lg bg-sky-500 text-slate-950 font-semibold text-sm">
                Saqlash
              </button>
              <button type="button" onClick={() => setEditing(null)} className="h-10 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-200 text-sm">
                Bekor
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
