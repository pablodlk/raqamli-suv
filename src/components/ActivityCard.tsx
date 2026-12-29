import { useMemo, useState } from 'react';
import { CameraOff, CheckCircle2, ChevronRight, TriangleAlert } from 'lucide-react';
import { haText } from '../lib/fieldText';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { distanceToField, formatDuration, formatM3, hasPlace, localDateIso } from '../lib/geo';
import { t, tData, type TextKey, tName } from '../lib/i18n';
import { ACTION_LOOK } from '../lib/photoPoints';
import type { ActionType, Farmer, PhotoProof, SystemSettings, WaterAction } from '../types';

interface ActivityCardProps {
  data: WorkspaceData;
  globalSearch: string;
  /** Water received by all fields since midnight. */
  todayM3: number;
  onSelect: (actionId: string) => void;
}

type Filter = 'all' | ActionType | 'check';
type Problem = { key: TextKey; n?: string };

const COLUMNS = 'lg:grid-cols-[3.5rem_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,0.9fr)_7rem_minmax(0,1fr)_1rem]';

/** Why a dispatcher should look at this action, or null when everything is in order. */
export function problemOf(
  a: WaterAction,
  farmer: Farmer | undefined,
  proof: PhotoProof | undefined,
  settings: SystemSettings
): Problem | null {
  if (a.antiFraudFlag === 'suspicious_move') return { key: 'GPS shubhali' };
  if (a.antiFraudFlag === 'low_accuracy') return { key: 'GPS aniq emas' };
  if (a.antiFraudFlag === 'out_of_range' && farmer) {
    // Measured again: the place may have been accepted as the gate since then
    const distance = distanceToField(a.lat, a.lng, farmer);
    if (distance > (settings.geofenceMaxMeters || 500)) return { key: 'Daladan {n} m uzoqda', n: formatM3(distance) };
  }
  if (a.antiFraudFlag === 'no_place' && farmer && !hasPlace(farmer)) return { key: 'Dala joyi belgilanmagan' };
  if (a.antiFraudFlag === 'time_restricted') return { key: 'Ish vaqtidan tashqari' };
  if (a.actionType === 'measure') return null;
  if (!a.hasPhoto) return { key: 'Rasmsiz' };
  return proof ? null : { key: 'Rasm hali kelmagan' };
}

export function ActivityCard({ data, globalSearch, todayM3, onSelect }: ActivityCardProps) {
  const today = localDateIso();
  // Empty means today, so a dashboard left open overnight moves on by itself
  const [pickedDay, setPickedDay] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const day = pickedDay || today;
  const yesterday = localDateIso(new Date(Date.now() - 86_400_000));

  const { rows, lastDay } = useMemo(() => {
    const farmers = new Map(data.farmers.map((f) => [f.id, f]));
    const proofs = new Map(data.photoProofs.filter((p) => !p.part).map((p) => [p.actionId, p]));
    const q = globalSearch.trim().toLowerCase();
    let last = '';
    const found = [];
    for (const action of data.waterActions) {
      const actionDay = localDateIso(new Date(action.createdAt));
      if (actionDay > last) last = actionDay;
      if (actionDay !== day) continue;
      const text = `${action.farmerName} ${action.farmName} ${action.contourNumber} ${action.operatorName} ${action.massif} ${action.reason}`;
      if (q && !text.toLowerCase().includes(q)) continue;
      const farmer = farmers.get(action.farmerId);
      const proof = proofs.get(action.id);
      found.push({ action, farmer, proof, problem: problemOf(action, farmer, proof, data.settings) });
    }
    // Actions done without internet arrive late; show them at the time they were done
    found.sort((a, b) => b.action.createdAt.localeCompare(a.action.createdAt));
    return { rows: found, lastDay: last };
  }, [data.farmers, data.photoProofs, data.settings, data.waterActions, day, globalSearch]);

  const matches = (r: (typeof rows)[number], f: Filter) =>
    f === 'all' || (f === 'check' ? r.problem !== null : r.action.actionType === f);
  const shown = rows.filter((r) => matches(r, filter));
  const fields = new Set(rows.map((r) => r.action.farmerId)).size;
  const chips: { id: Filter; label: TextKey }[] = [
    { id: 'all', label: 'Barchasi' },
    { id: 'open', label: 'Ochildi' },
    { id: 'pause', label: 'To‘xtatildi' },
    { id: 'close', label: 'Yopildi' },
    { id: 'measure', label: 'Qayta o‘lchandi' },
    { id: 'check', label: 'Tekshirish kerak' },
  ];
  const dayCls = (active: boolean) =>
    `h-8 px-3 rounded-lg text-xs font-medium ${active ? 'bg-sky-500 text-slate-950 font-semibold' : 'bg-canvas border border-line text-slate-300 hover:border-sky-500/50'}`;

  return (
    <div className="bg-surface border border-line rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">{t('Dalalardan jonli harakatlar va foto-isbotlar')}</h2>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            {t('{f} ta dalada {n} ta amal', { f: fields, n: rows.length })}
            {day === today && ` · ${t('bugun ≈{n} m³ suv berildi', { n: formatM3(todayM3) })}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setPickedDay('')} className={dayCls(day === today)}>
            {t('Bugun')}
          </button>
          <button type="button" onClick={() => setPickedDay(yesterday)} className={dayCls(day === yesterday)}>
            {t('Kecha')}
          </button>
          <input
            type="date"
            aria-label={t('Boshqa kun')}
            value={day}
            max={today}
            onChange={(e) => setPickedDay(e.target.value === today ? '' : e.target.value)}
            className="h-8 px-2 rounded-lg bg-canvas border border-line text-xs text-slate-100"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {chips.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={filter === c.id}
            onClick={() => setFilter(c.id)}
            className={`h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 ${
              filter === c.id ? 'bg-sky-500/15 text-sky-300' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t(c.label)}
            <span className="tabular-nums opacity-80">{rows.filter((r) => matches(r, c.id)).length}</span>
          </button>
        ))}
      </div>

      <div
        className={`hidden lg:grid ${COLUMNS} gap-3 px-2 py-2 rounded-lg bg-canvas text-xs font-medium text-slate-400`}
      >
        <span>{t('Vaqti')}</span>
        <span>{t('Xodim va planshet')}</span>
        <span>{t('Fermer va hudud')}</span>
        <span>{t('Harakat va sabab')}</span>
        <span>{t('Mavsumiy sarf')}</span>
        <span>{t('Foto-isbot')}</span>
        <span>{t('Holati')}</span>
      </div>

      <ul className="divide-y divide-line border-t border-line lg:border-t-0 max-h-[520px] overflow-y-auto">
        {shown.map(({ action: a, farmer, proof, problem }) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => onSelect(a.id)}
              className={`w-full py-3 px-2 flex lg:grid ${COLUMNS} items-center gap-3 text-left hover:bg-elevated/50 rounded-lg`}
            >
              <span className="w-11 lg:w-auto text-sm font-semibold tabular-nums text-slate-100 shrink-0">
                {new Date(a.createdAt).toTimeString().slice(0, 5)}
              </span>
              <span className="hidden lg:block min-w-0">
                <span className="block text-sm font-medium text-slate-100 truncate">{tName(a.operatorName)}</span>
                <span className="block text-xs text-slate-400 truncate">#{a.tabletId}</span>
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium text-slate-100 truncate">
                  {tName(a.farmerName)} <span className="text-slate-400">{a.contourNumber}</span>
                </span>
                <span className="block text-xs text-slate-400 truncate">
                  {tData(a.massif)}
                  {farmer && ` · ${haText(farmer.areaHa)}`}
                </span>
                <span className="lg:hidden mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <span className={`px-2 py-0.5 rounded-md font-semibold ${ACTION_LOOK[a.actionType].cls}`}>
                    {t(ACTION_LOOK[a.actionType].label)}
                  </span>
                  {problem && <span className="font-medium text-amber-400">{t(problem.key, { n: problem.n ?? '' })}</span>}
                </span>
              </span>
              <span className="hidden lg:block min-w-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-semibold ${ACTION_LOOK[a.actionType].cls}`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-current" />
                  {t(ACTION_LOOK[a.actionType].label)}
                </span>
                <span className="block mt-1 text-xs text-slate-400 truncate" title={tData(a.reason)}>
                  {tData(a.reason)}
                </span>
              </span>
              <span className="hidden lg:block min-w-0 tabular-nums">
                <span className="block text-sm font-semibold text-slate-100">
                  {formatM3(a.volumeM3)} {t('m³')}
                </span>
                {a.durationSeconds > 0 && (
                  <span className="block text-xs text-slate-400">{formatDuration(a.durationSeconds)}</span>
                )}
              </span>
              {proof ? (
                <img
                  src={proof.dataUrl}
                  alt=""
                  loading="lazy"
                  className="w-16 h-12 lg:w-28 lg:h-[4.5rem] rounded-lg object-cover bg-black shrink-0"
                />
              ) : (
                <span className="w-16 h-12 lg:w-28 lg:h-[4.5rem] rounded-lg bg-canvas border border-line text-slate-500 inline-flex items-center justify-center shrink-0">
                  <CameraOff className="w-4 h-4" />
                </span>
              )}
              <span className="hidden lg:block min-w-0 text-xs">
                <span
                  className={`flex items-center gap-1.5 font-medium ${problem ? 'text-amber-400' : 'text-emerald-400'}`}
                >
                  {problem ? (
                    <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  {problem ? t(problem.key, { n: problem.n ?? '' }) : t('Tasdiqlangan')}
                </span>
                {a.syncedFromOffline && (
                  <span className="block mt-1 text-slate-400">{t('oflayn bajarilgan')}</span>
                )}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
            </button>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="py-8 text-center text-sm text-slate-400 space-y-3">
            <div>{rows.length > 0 ? t('Bu turdagi amal yo‘q.') : day === today ? t('Bugun hali amal bajarilmagan.') : t('Bu kuni amal bajarilmagan.')}</div>
            {rows.length === 0 && !globalSearch.trim() && lastDay && lastDay !== day && (
              <button
                type="button"
                onClick={() => setPickedDay(lastDay === today ? '' : lastDay)}
                className="h-8 px-3 rounded-lg bg-canvas border border-line hover:border-sky-500/50 text-xs text-sky-400"
              >
                {t('Oxirgi amallar')}: {lastDay.split('-').reverse().join('.')}
              </button>
            )}
          </li>
        )}
      </ul>
    </div>
  );
}
