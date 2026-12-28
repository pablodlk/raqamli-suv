import { useMemo, useState, type FormEvent } from 'react';
import { Clock, Plus, Siren, X } from 'lucide-react';
import { PAXTACHI_MASSIFS } from '../lib/crops';
import { patchDocRecord, recordAuditLog, saveDocRecord } from '../lib/dataOps';
import { formatM3, formatUzTimestamp } from '../lib/geo';
import { sendTelegramAlert } from '../lib/serverSync';
import type { Incident, IncidentStatus, IncidentTimelineEntry } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';

interface IncidentsViewProps {
  data: WorkspaceData;
}

function getTimeline(inc: Incident): IncidentTimelineEntry[] {
  if (Array.isArray(inc.timeline) && inc.timeline.length > 0) {
    return inc.timeline;
  }
  const base: IncidentTimelineEntry[] = [
    {
      at: inc.startedLabel || formatUzTimestamp(new Date(inc.createdAt)),
      label: 'Avariya qayd etildi',
      actor: inc.responsibleName,
      note: inc.reason,
    },
  ];
  if (inc.brigadeDispatched) {
    base.push({
      at: formatUzTimestamp(new Date(inc.updatedAt)),
      label: 'Navbatchi brigada yuborildi',
      actor: 'Dispetcher',
    });
  }
  if (inc.status === 'monitored') {
    base.push({
      at: formatUzTimestamp(new Date(inc.updatedAt)),
      label: 'Nazoratga olindi',
      actor: inc.responsibleName,
    });
  }
  if (inc.status === 'resolved') {
    base.push({
      at: inc.resolvedAt
        ? formatUzTimestamp(new Date(inc.resolvedAt))
        : formatUzTimestamp(new Date(inc.updatedAt)),
      label: 'Bartaraf etildi (yopildi)',
      actor: inc.responsibleName,
    });
  }
  return base;
}

export function IncidentsView({ data }: IncidentsViewProps) {
  const { profile, isLocalSession } = useAuth();
  const [adding, setAdding] = useState(false);
  const [selectedId, setSelectedId] = useState<string>('');
  const [locationLabel, setLocationLabel] = useState('');
  const [massif, setMassif] = useState<string>(PAXTACHI_MASSIFS[0]);
  const [kind, setKind] = useState<'outage' | 'planned'>('outage');
  const [reason, setReason] = useState('');
  const [savedVol, setSavedVol] = useState('0');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const activeCount = data.incidents.filter((i) => i.status === 'in_progress').length;
  const resolvedList = data.incidents.filter((i) => i.status === 'resolved');
  const totalSaved = data.incidents.reduce((s, i) => s + (i.savedVolumeM3 || 0), 0);

  const avgResolveMin = useMemo(() => {
    const durations: number[] = [];
    for (const i of resolvedList) {
      const start = new Date(i.createdAt).getTime();
      const end = new Date(i.resolvedAt || i.updatedAt).getTime();
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        durations.push(Math.round((end - start) / 60000));
      }
    }
    if (durations.length === 0) return null;
    return Math.round(durations.reduce((a, b) => a + b, 0) / durations.length);
  }, [resolvedList]);

  const selectedIncident =
    data.incidents.find((i) => i.id === selectedId) ?? data.incidents[0] ?? null;

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const nowLabel = formatUzTimestamp(nowDate);
    const id = `inc_${Date.now()}`;
    const code = `#AV-${String(Date.now()).slice(-4)}`;
    try {
      await saveDocRecord(isLocalSession, 'incidents', id, {
        code,
        locationLabel: locationLabel.trim(),
        massif,
        kind,
        reason: reason.trim(),
        responsibleUid: profile.uid,
        responsibleName: profile.displayName,
        tabletId: profile.tabletId,
        status: 'in_progress',
        savedVolumeM3: Math.max(0, Number(savedVol) || 0),
        startedLabel: nowLabel,
        brigadeDispatched: false,
        timeline: [
          {
            at: nowLabel,
            label: kind === 'planned' ? 'Rejali to‘xtatish ochildi' : 'Avariya qayd etildi',
            actor: profile.displayName,
            note: reason.trim(),
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      await recordAuditLog(
        isLocalSession,
        profile,
        'AVARIYA',
        code,
        `${locationLabel.trim()} (${massif}): ${reason.trim()}`
      );
      setSelectedId(id);
      setAdding(false);
      setLocationLabel('');
      setReason('');
      setSavedVol('0');
      setNotice(`${code} qayd etildi.`);
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (inc: Incident, next: IncidentStatus) => {
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const nowLabel = formatUzTimestamp(nowDate);
    const nextTimeline = [
      ...getTimeline(inc),
      {
        at: nowLabel,
        label: next === 'resolved' ? 'Bartaraf etildi (yopildi)' : 'Nazoratga olindi',
        actor: profile?.displayName ?? 'Dispetcher',
      },
    ];
    await patchDocRecord(isLocalSession, 'incidents', inc.id, {
      status: next,
      timeline: nextTimeline,
      ...(next === 'resolved' ? { resolvedAt: nowIso } : {}),
      updatedAt: nowIso,
    });
    await recordAuditLog(
      isLocalSession,
      profile,
      'AVARIYA_HOLAT',
      inc.code,
      `${inc.locationLabel} -> ${next === 'resolved' ? 'HAL ETILDI' : 'NAZORATDA'}`
    );
  };

  const dispatchBrigade = async (inc: Incident) => {
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const nowLabel = formatUzTimestamp(nowDate);
    const nextTimeline = [
      ...getTimeline(inc),
      {
        at: nowLabel,
        label: 'Navbatchi brigada chaqirildi',
        actor: profile?.displayName ?? 'Dispetcher',
        note: `${inc.massif} bo‘yicha favqulodda chiqish`,
      },
    ];
    await patchDocRecord(isLocalSession, 'incidents', inc.id, {
      brigadeDispatched: true,
      status: inc.status === 'resolved' ? 'resolved' : 'monitored',
      timeline: nextTimeline,
      updatedAt: nowIso,
    });
    const ntfId = `ntf_${Date.now()}`;
    await saveDocRecord(isLocalSession, 'notifications', ntfId, {
      targetUid: inc.responsibleUid || 'all',
      targetTabletId: inc.tabletId || 'Brigada',
      senderUid: profile?.uid || 'admin',
      senderName: profile?.displayName || 'Dispetcher',
      kind: 'alert',
      body: `Navbatchi brigada chaqirildi: ${inc.code} — ${inc.locationLabel} (${inc.reason})`,
      read: false,
      createdAt: nowIso,
    });
    await recordAuditLog(
      isLocalSession,
      profile,
      'BRIGADA',
      inc.code,
      `${inc.locationLabel} ga navbatchi brigada yuborildi`
    );
    if (data.settings.telegramEnabled && data.settings.notifyOutage !== false) {
      const res = await sendTelegramAlert(
        `🚨 Navbatchi brigada chaqirildi!\n${inc.code}: ${inc.locationLabel} (${inc.massif})\nSabab: ${inc.reason}`,
        data.settings.telegramGroupId
      );
      setNotice(res.ok ? 'Brigada chaqirildi va Telegramga yuborildi.' : `Brigada chaqirildi. ${res.message}`);
    } else {
      setNotice(`${inc.code} uchun navbatchi brigada chaqirildi.`);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-100">Avariyalar va to‘xtatishlar</h2>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          Yangi avariya
        </button>
      </div>

      {notice && (
        <div className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Faol avariya</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-rose-400 mt-1">
            {activeCount} ta
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">O‘rtacha bartaraf vaqti</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-amber-400 mt-1">
            {avgResolveMin !== null ? `${avgResolveMin} daq` : '—'}
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Hal etilganlar</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-100 mt-1">
            {resolvedList.length} / {data.incidents.length}
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Tejalgan hajm</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-400 mt-1">
            {formatM3(totalSaved)} m³
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-400 border-b border-[#1E293B] text-left">
                  <th className="py-2.5 px-4 font-medium">Kod</th>
                  <th className="py-2.5 px-4 font-medium">Hudud / Sabab</th>
                  <th className="py-2.5 px-4 font-medium">Holat</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {data.incidents.map((inc) => {
                  const isSel = selectedIncident?.id === inc.id;
                  return (
                    <tr
                      key={inc.id}
                      onClick={() => setSelectedId(inc.id)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-sky-500/10' : 'hover:bg-[#172033]/50'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs text-sky-400 whitespace-nowrap">
                        <div>{inc.code}</div>
                        <div className="text-[11px] text-slate-500">{inc.startedLabel}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-100 font-medium">{inc.locationLabel}</div>
                        <div className="text-xs text-slate-400">
                          {inc.reason} · {inc.responsibleName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            inc.status === 'in_progress'
                              ? 'text-rose-400'
                              : inc.status === 'monitored'
                                ? 'text-amber-400'
                                : 'text-emerald-400'
                          }
                        >
                          {inc.status === 'in_progress'
                            ? 'Jarayonda'
                            : inc.status === 'monitored'
                              ? 'Nazoratda'
                              : 'Hal etildi'}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-2.5">
                          {inc.status !== 'resolved' && !inc.brigadeDispatched && (
                            <button
                              type="button"
                              onClick={() => void dispatchBrigade(inc)}
                              className="text-xs text-amber-400 hover:text-amber-300 font-medium"
                            >
                              Brigada
                            </button>
                          )}
                          {inc.status === 'in_progress' && (
                            <button
                              type="button"
                              onClick={() => void updateStatus(inc, 'monitored')}
                              className="text-xs text-sky-400 hover:text-sky-300 font-medium"
                            >
                              Nazorat
                            </button>
                          )}
                          {inc.status !== 'resolved' ? (
                            <button
                              type="button"
                              onClick={() => void updateStatus(inc, 'resolved')}
                              className="text-xs text-emerald-400 hover:text-emerald-300 font-medium"
                            >
                              Yopish
                            </button>
                          ) : (
                            <span className="text-xs text-slate-600">—</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {data.incidents.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                      Avariyalar yo‘q.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Timeline & Brigade Panel */}
        <div className="lg:col-span-4 bg-[#111827] border border-[#1E293B] rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-sky-400" />
              <span className="text-sm font-semibold text-slate-100">Xronologiya</span>
            </div>
            {selectedIncident && (
              <span className="text-xs font-mono text-sky-400">{selectedIncident.code}</span>
            )}
          </div>

          {!selectedIncident ? (
            <div className="text-xs text-slate-500 py-6 text-center">
              Xronologiyani ko‘rish uchun jadvaldan avariya tanlang.
            </div>
          ) : (
            <>
              <div className="text-xs text-slate-300 space-y-0.5 pb-3 border-b border-[#1E293B]">
                <div className="font-semibold text-slate-100">{selectedIncident.locationLabel}</div>
                <div className="text-slate-400">{selectedIncident.massif}</div>
                <div className="font-mono text-emerald-400 pt-1">
                  Tejalgan hajm: {formatM3(selectedIncident.savedVolumeM3)} m³
                </div>
              </div>

              <div className="space-y-3 relative pl-4 border-l border-[#1E293B]">
                {getTimeline(selectedIncident).map((step, idx) => (
                  <div key={`${step.at}-${idx}`} className="relative space-y-0.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-400 border-2 border-[#111827] absolute -left-[21px] top-1" />
                    <div className="text-xs font-medium text-slate-100">{step.label}</div>
                    {step.note && <div className="text-xs text-slate-400">{step.note}</div>}
                    <div className="text-[11px] font-mono text-slate-500">
                      {step.at} · {step.actor}
                    </div>
                  </div>
                ))}
              </div>

              {selectedIncident.status !== 'resolved' && (
                <button
                  type="button"
                  onClick={() => void dispatchBrigade(selectedIncident)}
                  className="w-full h-9 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Siren className="w-4 h-4" />
                  {selectedIncident.brigadeDispatched
                    ? 'Brigadaga qayta signal'
                    : 'Navbatchi brigadani chaqirish'}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {adding && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleAdd}
            className="w-full max-w-md bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-100">Yangi avariya / to‘xtatish</h3>
              <button type="button" onClick={() => setAdding(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <input
              required
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder="Hudud yoki kanal (masalan: Ziyovuddin PK-42)"
              className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={massif}
                onChange={(e) => setMassif(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
              >
                {PAXTACHI_MASSIFS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'outage' | 'planned')}
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
              >
                <option value="outage">Favqulodda avariya</option>
                <option value="planned">Rejali to‘xtatish</option>
              </select>
            </div>
            <input
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Sabab (elektr o‘chdi, nasos ta’miri...)"
              className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
            />
            <input
              type="number"
              min="0"
              value={savedVol}
              onChange={(e) => setSavedVol(e.target.value)}
              placeholder="Tejalgan hajm (m³)"
              className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
            />
            <button
              type="submit"
              disabled={saving}
              className="w-full h-10 rounded-lg bg-sky-500 text-slate-950 font-semibold text-sm"
            >
              {saving ? 'Saqlanmoqda...' : 'Saqlash'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
