import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Plus, Siren, Wrench } from 'lucide-react';
import { PAXTACHI_MASSIFS } from '../lib/crops';
import { patchDocRecord, recordAuditLog, saveDocRecord } from '../lib/dataOps';
import { formatM3, formatUzTimestamp, hasPlace } from '../lib/geo';
import { t, tData, tName, useLang, type TextKey } from '../lib/i18n';
import { sendTelegramAlert } from '../lib/serverSync';
import type { Farmer, Incident, IncidentStatus, IncidentTimelineEntry } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';
import { DistrictMap } from './DistrictMap';
import type { MapLabel } from './LeafletMap';
import { Badge, BTN, BTN_PRIMARY, CARD, FIELD, Modal, Notice, SectionHead, Segments, StatCard, TH, type Tone } from './ui';

const STATUS: Record<IncidentStatus, { label: TextKey; tone: Tone; color: string }> = {
  in_progress: { label: 'Jarayonda', tone: 'rose', color: '#F43F5E' },
  monitored: { label: 'Nazoratda', tone: 'amber', color: '#F59E0B' },
  resolved: { label: 'Hal etildi', tone: 'emerald', color: '#10B981' },
};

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
  const lang = useLang();
  const [filter, setFilter] = useState<'all' | IncidentStatus>('all');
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

  const activeCount = data.incidents.filter((i) => i.status !== 'resolved').length;
  const newCount = data.incidents.filter((i) => i.status === 'in_progress').length;
  const resolvedList = data.incidents.filter((i) => i.status === 'resolved');
  const plannedCount = data.incidents.filter((i) => i.kind === 'planned').length;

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
      setNotice(t('{code} qayd etildi.', { code }));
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
        note: inc.massif,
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
      setNotice(
        res.ok ? t('Brigada chaqirildi va Telegramga yuborildi.') : `${t('Brigada chaqirildi.')} ${tData(res.message)}`
      );
    } else {
      setNotice(t('{code} uchun navbatchi brigada chaqirildi.', { code: inc.code }));
    }
  };

  const shown = data.incidents.filter((i) => filter === 'all' || i.status === filter);
  const countOf = (s: IncidentStatus) => data.incidents.filter((i) => i.status === s).length;

  // An incident names its district, not a point, so the whole district is marked
  const worst = useMemo(() => {
    const m = new Map<string, { status: IncidentStatus; count: number }>();
    for (const i of data.incidents) {
      if (i.status === 'resolved') continue;
      const known = m.get(i.massif);
      m.set(i.massif, {
        status: known?.status === 'in_progress' ? 'in_progress' : i.status,
        count: (known?.count ?? 0) + 1,
      });
    }
    return m;
  }, [data.incidents]);
  const colorOf = useCallback(
    (f: Farmer) => {
      const w = worst.get(f.massif);
      return w ? STATUS[w.status].color : null;
    },
    [worst]
  );
  const labels = useMemo<MapLabel[]>(
    () =>
      [...worst].flatMap(([name, w]) => {
        const fields = data.farmers.filter((f) => f.massif === name && hasPlace(f));
        if (fields.length === 0) return [];
        const mean = (pick: (f: Farmer) => number) => fields.reduce((s, f) => s + pick(f), 0) / fields.length;
        return [
          {
            id: name,
            at: { lat: mean((f) => f.lat), lng: mean((f) => f.lng) },
            lines: [tData(name), t('{n} ta avariya', { n: w.count })],
            color: STATUS[w.status].color,
            selected: selectedIncident?.massif === name,
          },
        ];
      }),
    [data.farmers, lang, selectedIncident?.massif, worst]
  );

  return (
    <div className="max-w-[1840px] mx-auto space-y-5">
      <SectionHead
        title={t('Avariyalar va suv to‘xtatishlar')}
        note={t('Nosozliklar, rejali to‘xtatishlar va ularni bartaraf etish')}
      >
        <button type="button" onClick={() => setAdding(true)} className={BTN_PRIMARY}>
          <Plus className="w-4 h-4" />
          {t('Yangi avariya')}
        </button>
      </SectionHead>

      {notice && <Notice text={notice} onClose={() => setNotice(null)} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title={t('Faol avariyalar')}
          value={String(activeCount)}
          note={t('Shundan {n} tasi hali nazoratga olinmagan', { n: newCount })}
          icon={AlertTriangle}
          tone={activeCount > 0 ? 'rose' : 'emerald'}
        />
        <StatCard
          title={t('O‘rtacha bartaraf vaqti')}
          value={avgResolveMin === null ? '—' : String(avgResolveMin)}
          unit={avgResolveMin === null ? '' : t('daqiqa')}
          note={t('Hal etilgan avariyalar bo‘yicha')}
          icon={Clock}
          tone="amber"
        />
        <StatCard
          title={t('Tejalgan suv hajmi')}
          value={`≈${formatM3(data.incidents.reduce((s, i) => s + (i.savedVolumeM3 || 0), 0))}`}
          unit={t('m³')}
          note={t('Hal etilgan avariyalar: {n} / {total}', { n: resolvedList.length, total: data.incidents.length })}
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          title={t('Rejali to‘xtatishlar')}
          value={String(plannedCount)}
          note={t('Ta’mir va tozalash ishlari')}
          icon={Wrench}
          tone="sky"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className={`${CARD} xl:col-span-2 p-4 min-w-0`}>
          <DistrictMap
            title={t('Avariya bo‘lgan massivlar')}
            note={t('Rang butun massivni ko‘rsatadi, avariyaning aniq nuqtasini emas')}
            farmers={data.farmers}
            colorOf={colorOf}
            waterActions={data.waterActions}
            labels={labels}
            heightClass="h-[340px]"
          />
        </div>

        <div className={`${CARD} p-4 flex flex-col gap-4`}>
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">{t('Bartaraf etish xronologiyasi')}</h3>
            {selectedIncident && (
              <Badge tone={STATUS[selectedIncident.status].tone}>{t(STATUS[selectedIncident.status].label)}</Badge>
            )}
          </div>
          {!selectedIncident ? (
            <p className="py-10 text-center text-sm text-slate-400">{t('Avariyalar yo‘q.')}</p>
          ) : (
            <>
              <div className="text-sm">
                <div className="font-semibold text-slate-100">{tData(selectedIncident.locationLabel)}</div>
                <div className="text-xs text-slate-400">
                  {selectedIncident.code} · {tData(selectedIncident.massif)}
                </div>
                {selectedIncident.savedVolumeM3 > 0 && (
                  <div className="text-xs text-slate-400">
                    {t('Tejalgan hajm')}: ≈{formatM3(selectedIncident.savedVolumeM3)} {t('m³')}
                  </div>
                )}
              </div>
              <ol className="ml-1.5 pl-4 border-l border-line space-y-4 flex-1">
                {getTimeline(selectedIncident).map((step, i, all) => (
                  <li key={`${step.at}-${i}`} className="relative">
                    <span
                      className={`w-2.5 h-2.5 rounded-full absolute -left-[21.5px] top-1.5 ${
                        i < all.length - 1
                          ? 'bg-sky-500'
                          : { rose: 'bg-rose-500', amber: 'bg-amber-500', emerald: 'bg-emerald-500', sky: '', slate: '' }[
                              STATUS[selectedIncident.status].tone
                            ]
                      }`}
                    />
                    <div className="text-sm font-medium text-slate-100">{tData(step.label)}</div>
                    {step.note && <div className="text-xs text-slate-300">{tData(step.note)}</div>}
                    <div className="text-xs tabular-nums text-slate-400">
                      {step.at} · {tName(step.actor)}
                    </div>
                  </li>
                ))}
              </ol>
              {selectedIncident.status !== 'resolved' && (
                <button
                  type="button"
                  onClick={() => void dispatchBrigade(selectedIncident)}
                  className="w-full h-10 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-400 font-semibold text-sm inline-flex items-center justify-center gap-1.5"
                >
                  <Siren className="w-4 h-4" />
                  {selectedIncident.brigadeDispatched ? t('Brigadaga qayta signal') : t('Navbatchi brigadani chaqirish')}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className={`${CARD} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">{t('Avariyalar jadvali')}</h3>
          <Segments
            value={filter}
            onChange={setFilter}
            items={[
              { id: 'all', label: t('Barchasi'), count: data.incidents.length },
              { id: 'in_progress', label: t('Jarayonda'), count: countOf('in_progress') },
              { id: 'monitored', label: t('Nazoratda'), count: countOf('monitored') },
              { id: 'resolved', label: t('Hal etildi'), count: countOf('resolved') },
            ]}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-400 border-b border-line text-left">
                <th className={TH}>{t('Kod')}</th>
                <th className={TH}>{t('Hudud yoki kanal')}</th>
                <th className={TH}>{t('Sabab')}</th>
                <th className={TH}>{t('Mas’ul')}</th>
                <th className={TH}>{t('Boshlangan')}</th>
                <th className={TH}>{t('Holati')}</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((inc) => (
                <tr
                  key={inc.id}
                  onClick={() => setSelectedId(inc.id)}
                  className={`cursor-pointer transition-colors ${
                    selectedIncident?.id === inc.id ? 'bg-sky-500/10' : 'hover:bg-elevated/50'
                  }`}
                >
                  <td className="py-3 px-4 font-medium text-sky-400 tabular-nums whitespace-nowrap">{inc.code}</td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-100">{tData(inc.locationLabel)}</div>
                    <div className="text-xs text-slate-400">{tData(inc.massif)}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-slate-200">{tData(inc.reason)}</div>
                    <div className="text-xs text-slate-400">
                      {inc.kind === 'planned' ? t('Rejali to‘xtatish') : t('Favqulodda avariya')}
                    </div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="text-slate-200">{tName(inc.responsibleName)}</div>
                    <div className="text-xs text-slate-400">#{inc.tabletId}</div>
                  </td>
                  <td className="py-3 px-4 text-xs tabular-nums text-slate-300 whitespace-nowrap">{inc.startedLabel}</td>
                  <td className="py-3 px-4">
                    <Badge tone={STATUS[inc.status].tone}>{t(STATUS[inc.status].label)}</Badge>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end gap-2">
                      {inc.status === 'in_progress' && (
                        <button type="button" onClick={() => void updateStatus(inc, 'monitored')} className={BTN}>
                          {t('Nazoratga olish')}
                        </button>
                      )}
                      {inc.status !== 'resolved' && (
                        <button type="button" onClick={() => void updateStatus(inc, 'resolved')} className={BTN}>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          {t('Hal etildi')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-400">
                    {t('Avariyalar yo‘q.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {adding && (
        <Modal title={t('Yangi avariya yoki to‘xtatish')} onClose={() => setAdding(false)}>
          <form onSubmit={handleAdd} className="space-y-3 text-xs text-slate-400">
            <label className="block space-y-1">
              <span>{t('Hudud yoki kanal')}</span>
              <input required value={locationLabel} onChange={(e) => setLocationLabel(e.target.value)} className={FIELD} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span>{t('Hudud')}</span>
                <select value={massif} onChange={(e) => setMassif(e.target.value)} className={FIELD}>
                  {PAXTACHI_MASSIFS.map((m) => (
                    <option key={m} value={m}>
                      {tData(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span>{t('Turi')}</span>
                <select value={kind} onChange={(e) => setKind(e.target.value as 'outage' | 'planned')} className={FIELD}>
                  <option value="outage">{t('Favqulodda avariya')}</option>
                  <option value="planned">{t('Rejali to‘xtatish')}</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span>{t('Sabab')}</span>
              <input required value={reason} onChange={(e) => setReason(e.target.value)} className={FIELD} />
            </label>
            <label className="block space-y-1">
              <span>{t('Tejalgan hajm')}, {t('m³')}</span>
              <input type="number" min="0" value={savedVol} onChange={(e) => setSavedVol(e.target.value)} className={FIELD} />
            </label>
            <button type="submit" disabled={saving} className={`${BTN_PRIMARY} w-full`}>
              {saving ? t('Saqlanmoqda...') : t('Saqlash')}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
