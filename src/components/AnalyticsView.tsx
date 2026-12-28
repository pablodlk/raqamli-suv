import { useMemo, useState } from 'react';
import { BellRing, Download, FileSpreadsheet, Printer, Send, X } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  getCropColor,
  normalizeFarmerPlots,
  PAXTACHI_MASSIFS,
  shortCropLabel,
} from '../lib/crops';
import { recordAuditLog } from '../lib/dataOps';
import { exportFarmersCsvUtf8, exportFullReportXlsx } from '../lib/excelExport';
import { formatM3, formatUzTimestamp } from '../lib/geo';
import { isNotIrrigated, summarizeIrrigation } from '../lib/irrigation';
import { sendTelegramAlert } from '../lib/serverSync';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';
import { ForecastPanel } from './ForecastPanel';
import { PhotosView } from './PhotosView';
import { ReportModal } from './ReportModal';

interface AnalyticsViewProps {
  data: WorkspaceData;
  globalSearch?: string;
  defaultTab?: 'analytics' | 'photos';
}

export function AnalyticsView({
  data,
  globalSearch = '',
  defaultTab = 'analytics',
}: AnalyticsViewProps) {
  const { profile, isLocalSession } = useAuth();
  const [tab, setTab] = useState<'analytics' | 'photos'>(defaultTab);
  const [massifFilter, setMassifFilter] = useState<string>('all');
  const [range, setRange] = useState<'all' | '7d' | '30d'>('all');
  const [limitNotice, setLimitNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [sendingLimit, setSendingLimit] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  const farmers = useMemo(
    () => data.farmers.filter((f) => massifFilter === 'all' || f.massif === massifFilter),
    [data.farmers, massifFilter]
  );

  const actions = useMemo(() => {
    const now = Date.now();
    const cutoff =
      range === '7d' ? now - 7 * 86400000 : range === '30d' ? now - 30 * 86400000 : 0;
    return data.waterActions.filter((a) => {
      if (massifFilter !== 'all' && a.massif !== massifFilter) return false;
      if (cutoff && a.createdAt && new Date(a.createdAt).getTime() < cutoff) return false;
      return true;
    });
  }, [data.waterActions, massifFilter, range]);

  const irrigationRows = useMemo(
    () => summarizeIrrigation(farmers, data.waterActions, range === 'all' ? 'season' : range),
    [farmers, data.waterActions, range]
  );
  const notIrrigated = irrigationRows.filter(isNotIrrigated);
  const irrigationTotal = irrigationRows.reduce((s, r) => s + r.count, 0);
  const totalUsed = irrigationRows.reduce((s, r) => s + r.seasonM3, 0);
  const totalLimit = farmers.reduce((s, f) => s + f.seasonalLimitM3, 0);
  const savedM3 = Math.max(0, totalLimit - totalUsed);
  const efficiencyPct =
    totalLimit > 0
      ? Math.min(100, Math.round((1 - Math.max(0, totalUsed - totalLimit) / totalLimit) * 1000) / 10)
      : 100;

  const massifRows = useMemo(
    () =>
      Array.from(
        farmers.reduce((acc, f) => {
          const prev = acc.get(f.massif) ?? { name: f.massif.replace(' massivi', ''), sarf: 0, limit: 0 };
          prev.sarf += Math.round(f.usedM3);
          prev.limit += Math.round(f.seasonalLimitM3);
          acc.set(f.massif, prev);
          return acc;
        }, new Map<string, { name: string; sarf: number; limit: number }>())
      ).map(([, v]) => v),
    [farmers]
  );

  const cropRows = useMemo(() => {
    const map = new Map<string, { name: string; m3: number; ha: number; color: string }>();
    for (const f of farmers) {
      const plots = normalizeFarmerPlots(f);
      const totalHa = plots.reduce((s, p) => s + p.areaHa, 0) || f.areaHa || 1;
      for (const p of plots) {
        const key = shortCropLabel(p.cropType);
        const share = p.areaHa / totalHa;
        const prev = map.get(key) ?? { name: key, m3: 0, ha: 0, color: getCropColor(p.cropType) };
        prev.m3 += Math.round(f.usedM3 * share);
        prev.ha = Math.round((prev.ha + p.areaHa) * 10) / 10;
        map.set(key, prev);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.m3 - a.m3);
  }, [farmers]);

  const longestDry = irrigationRows
    .filter((r) => r.farmer.status !== 'open')
    .sort((a, b) => (a.lastMs ?? 0) - (b.lastMs ?? 0))
    .slice(0, 6);

  // Farmers at >= 90% of seasonal limit
  const nearLimitFarmers = useMemo(
    () =>
      farmers.filter((f) => f.seasonalLimitM3 > 0 && f.usedM3 / f.seasonalLimitM3 >= 0.9),
    [farmers]
  );

  // Water balance: hydropost inflow vs active open farmers' flow
  const mainFlowLps = useMemo(() => {
    const roots = data.hydroposts.filter((h) => !h.parentPostId);
    if (roots.length > 0) return roots.reduce((s, h) => s + (h.flowRateLps || 0), 0);
    return data.hydroposts.reduce((s, h) => s + (h.flowRateLps || 0), 0);
  }, [data.hydroposts]);

  const farmersFlowLps = useMemo(
    () =>
      farmers
        .filter((f) => f.status === 'open')
        .reduce((s, f) => s + (f.flowRateLps || 0), 0),
    [farmers]
  );

  const flowGapLps = mainFlowLps > 0 ? Math.max(0, Math.round(mainFlowLps - farmersFlowLps)) : 0;
  const flowLossPct =
    mainFlowLps > 0 ? Math.round((flowGapLps / mainFlowLps) * 100) : 0;

  const reportSummary: [string, string][] = [
    ['Jami sarf', `${formatM3(totalUsed)} m³`],
    ['Mavsumiy limit', `${formatM3(totalLimit)} m³`],
    ['Samaradorlik', `${efficiencyPct}%`],
    ['Qoldiq suv', `${formatM3(savedM3)} m³`],
    ['Sug‘orildi / sug‘orilmadi', `${farmers.length - notIrrigated.length} / ${notIrrigated.length} ta fermer`],
    ['Jami sug‘orishlar', `${irrigationTotal} marta`],
    ['Qayd etilgan amallar', `${actions.length} ta`],
  ];
  const reportTitle = `Suv hisoboti — ${massifFilter === 'all' ? 'barcha massivlar' : massifFilter}`;

  const sendReport = async () => {
    setSendingLimit(true);
    try {
      const res = await sendTelegramAlert(
        `📊 ${reportTitle}\n${reportSummary.map(([k, v]) => `${k}: ${v}`).join('\n')}`,
        data.settings.telegramGroupId
      );
      setLimitNotice({ ok: res.ok, text: res.message });
    } finally {
      setSendingLimit(false);
    }
  };

  const sendLimitAlerts = async () => {
    if (nearLimitFarmers.length === 0) return;
    setSendingLimit(true);
    setLimitNotice(null);
    try {
      const lines = nearLimitFarmers.slice(0, 10).map((f) => {
        const pct = Math.round((f.usedM3 / f.seasonalLimitM3) * 100);
        return `• ${f.name} (${f.contourNumber}) — ${pct}% (${formatM3(f.usedM3)} / ${formatM3(f.seasonalLimitM3)} m³)`;
      });
      const res = await sendTelegramAlert(
        `⚠️ Limit 90%+ ogohlantirishi (${nearLimitFarmers.length} ta xo‘jalik):\n${lines.join('\n')}`,
        data.settings.telegramGroupId
      );
      setLimitNotice({ ok: res.ok, text: res.message });
      await recordAuditLog(
        isLocalSession,
        profile,
        'LIMIT_OGOHLANTIRISH',
        'farmers',
        `${nearLimitFarmers.length} ta 90%+ limitdagi fermer haqida ogohlantirish yuborildi`
      );
    } finally {
      setSendingLimit(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#111827] border border-[#1E293B]">
            <button
              type="button"
              onClick={() => setTab('analytics')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                tab === 'analytics'
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Tahlil va Excel
            </button>
            <button
              type="button"
              onClick={() => setTab('photos')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                tab === 'photos'
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Foto-isbotlar ({data.photoProofs.length})
            </button>
          </div>
          {tab === 'analytics' && (
            <>
              <select
                value={massifFilter}
                onChange={(e) => setMassifFilter(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-sm text-slate-100"
              >
                <option value="all">Barcha massivlar</option>
                {PAXTACHI_MASSIFS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <div className="flex items-center p-0.5 rounded-lg bg-[#111827] border border-[#1E293B]">
                {[
                  { id: 'all', label: 'Barchasi' },
                  { id: '7d', label: '7 kun' },
                  { id: '30d', label: '30 kun' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRange(item.id as 'all' | '7d' | '30d')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      range === item.id ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {tab === 'analytics' && (
          <div className="flex flex-wrap items-center gap-2">
            {nearLimitFarmers.length > 0 && (
              <button
                type="button"
                disabled={sendingLimit}
                onClick={() => void sendLimitAlerts()}
                className="h-9 px-3.5 rounded-lg bg-[#111827] hover:bg-[#172033] border border-amber-500/40 text-amber-300 font-medium text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <BellRing className="w-3.5 h-3.5" />
                Limit 90%+ ({nearLimitFarmers.length})
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                exportFullReportXlsx({
                  farmers,
                  waterActions: actions,
                  schedules: data.schedules ?? [],
                })
              }
              className="h-9 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => exportFarmersCsvUtf8(farmers)}
              className="h-9 px-3.5 rounded-lg bg-[#111827] hover:bg-[#172033] border border-[#1E293B] text-slate-200 font-medium text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              className="h-9 px-3.5 rounded-lg bg-[#111827] hover:bg-[#172033] border border-[#1E293B] text-slate-200 font-medium text-xs inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              PDF
            </button>
            <button
              type="button"
              disabled={sendingLimit}
              onClick={() => void sendReport()}
              className="h-9 px-3.5 rounded-lg bg-[#111827] hover:bg-[#172033] border border-[#1E293B] text-slate-200 font-medium text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              Telegram
            </button>
          </div>
        )}
      </div>

      {reportOpen && (
        <ReportModal
          title={reportTitle}
          summary={reportSummary}
          rows={irrigationRows}
          onClose={() => setReportOpen(false)}
        />
      )}

      {limitNotice && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            limitNotice.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          }`}
        >
          <span>{limitNotice.text}</span>
          <button type="button" onClick={() => setLimitNotice(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {tab === 'photos' ? (
        <PhotosView data={data} globalSearch={globalSearch} />
      ) : (
      <>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Jami sarflangan</div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">{formatM3(totalUsed)} m³</div>
          <div className="text-xs text-slate-500 mt-1">Limit: {formatM3(totalLimit)} m³</div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Samaradorlik</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">{efficiencyPct}%</div>
          <div className="text-xs text-slate-500 mt-1">{actions.length} ta qayd etilgan amal</div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Sug‘organ fermerlar</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-sky-400 mt-1">{farmers.length - notIrrigated.length} / {farmers.length}</div>
          <div className="text-xs text-slate-500 mt-1">Jami {irrigationTotal} marta sug‘orilgan</div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Sug‘ormagan fermerlar</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-400 mt-1">{notIrrigated.length} ta</div>
          <div className="text-xs text-slate-500 mt-1">{range === 'all' ? 'Mavsum boshidan' : range === '7d' ? 'Oxirgi 7 kunda' : 'Oxirgi 30 kunda'}</div>
        </div>
      </div>

      {/* Water Balance & 7-Day Forecast */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8">
          <ForecastPanel farmers={farmers} allFarmers={massifFilter === 'all'} />
        </div>

        <div className="lg:col-span-4 bg-[#111827] border border-[#1E293B] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-slate-100">Suv balansi (yo‘qotishlar)</div>
            <div className="text-xs text-slate-400">Bosh gidropost vs ochiq dalalar oqimi</div>
          </div>
          <div className="space-y-3 text-sm font-mono tabular-nums">
            <div className="flex items-center justify-between">
              <span className="font-sans text-xs text-slate-400">Bosh post kirimi</span>
              <span className="text-sky-400 font-semibold">{formatM3(mainFlowLps)} l/s</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-sans text-xs text-slate-400">Dalalar oqimi</span>
              <span className="text-emerald-400 font-semibold">{formatM3(farmersFlowLps)} l/s</span>
            </div>
            <div className="pt-2 border-t border-[#1E293B] flex items-center justify-between">
              <span className="font-sans text-xs text-slate-400">Farq / Yo‘qotish</span>
              <span className={flowLossPct > 25 ? 'text-rose-400 font-semibold' : 'text-amber-400 font-semibold'}>
                {formatM3(flowGapLps)} l/s ({flowLossPct}%)
              </span>
            </div>
          </div>
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full ${flowLossPct > 25 ? 'bg-rose-500' : 'bg-emerald-500'}`}
              style={{ width: `${Math.min(100, Math.max(0, 100 - flowLossPct))}%` }}
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-100">Massivlar bo‘yicha sarf va limit (m³)</div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={massifRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="name" stroke="#94A3B8" fontSize={12} />
                <YAxis stroke="#94A3B8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="sarf" name="Sarflangan" fill="#0EA5E9" radius={[5, 5, 0, 0]} />
                <Bar dataKey="limit" name="Limit" fill="#334155" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-100">Ekinlar kesimida suv sarfi</div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={cropRows} dataKey="m3" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={2}>
                  {cropRows.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5 max-h-24 overflow-y-auto pr-1">
            {cropRows.map((c) => (
              <div key={c.name} className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 text-slate-200">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                  {c.name} ({c.ha} ga)
                </span>
                <span className="font-mono tabular-nums text-slate-300">{formatM3(c.m3)} m³</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {longestDry.length > 0 && (
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E293B] text-sm font-semibold text-slate-100">
            Uzoq vaqtdan beri suv olmagan fermerlar
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-400 border-b border-[#1E293B] text-left">
                  <th className="py-2.5 px-4 font-medium">Fermer</th>
                  <th className="py-2.5 px-4 font-medium">Massiv</th>
                  <th className="py-2.5 px-4 font-medium text-right">Mavsumiy sarf (m³)</th>
                  <th className="py-2.5 px-4 font-medium text-right">Oxirgi sug‘orish</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {longestDry.map(({ farmer: f, seasonM3, lastMs }) => (
                  <tr key={f.id} className="hover:bg-[#172033]/40">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-100">{f.name}</div>
                      <div className="text-xs text-slate-400">{f.farmName} · {f.contourNumber}</div>
                    </td>
                    <td className="py-3 px-4 text-sm text-slate-300">{f.massif}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatM3(seasonM3)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-400">
                      {lastMs ? formatUzTimestamp(new Date(lastMs)) : 'Qayd yo‘q'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}
