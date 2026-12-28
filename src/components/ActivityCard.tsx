import { useMemo, useState } from 'react';
import { CameraOff, ChevronRight } from 'lucide-react';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { distanceToField, formatM3, localDateIso } from '../lib/geo';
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

/** Why a dispatcher should look at this action, or null when everything is in order. */
function problemOf(
  a: WaterAction,
  farmer: Farmer | undefined,
  proof: PhotoProof | undefined,
  settings: SystemSettings
): string | null {
  if (a.antiFraudFlag === 'suspicious_move') return 'GPS shubhali';
  if (a.antiFraudFlag === 'low_accuracy') return 'GPS aniq emas';
  if (a.antiFraudFlag === 'out_of_range' && farmer) {
    // Measured again: the place may have been accepted as the gate since then
    const distance = distanceToField(a.lat, a.lng, farmer);
    if (distance > (settings.geofenceMaxMeters || 500)) return `Daladan ${formatM3(distance)} m uzoqda`;
  }
  if (a.antiFraudFlag === 'time_restricted') return 'Ish vaqtidan tashqari';
  if (!a.hasPhoto) return 'Rasmsiz';
  return proof ? null : 'Rasm hali kelmagan';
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
    const proofs = new Map(data.photoProofs.map((p) => [p.actionId, p]));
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
  const chips: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Barchasi' },
    { id: 'open', label: 'Ochildi' },
    { id: 'pause', label: 'To‘xtatildi' },
    { id: 'close', label: 'Yopildi' },
    { id: 'check', label: 'Tekshirish kerak' },
  ];
  const dayCls = (active: boolean) =>
    `h-8 px-3 rounded-lg text-xs font-medium ${active ? 'bg-sky-500 text-slate-950 font-semibold' : 'bg-[#0B1120] border border-[#1E293B] text-slate-300 hover:border-sky-500/50'}`;

  return (
    <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Dalalarda bajarilgan amallar</h2>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            {fields} ta dalada {rows.length} ta amal
            {day === today && ` · bugun ${formatM3(todayM3)} m³ suv berildi`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setPickedDay('')} className={dayCls(day === today)}>
            Bugun
          </button>
          <button type="button" onClick={() => setPickedDay(yesterday)} className={dayCls(day === yesterday)}>
            Kecha
          </button>
          <input
            type="date"
            aria-label="Boshqa kun"
            value={day}
            max={today}
            onChange={(e) => setPickedDay(e.target.value === today ? '' : e.target.value)}
            className="h-8 px-2 rounded-lg bg-[#0B1120] border border-[#1E293B] text-xs text-slate-100"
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
            {c.label}
            <span className="tabular-nums opacity-80">{rows.filter((r) => matches(r, c.id)).length}</span>
          </button>
        ))}
      </div>

      <ul className="divide-y divide-[#1E293B] border-t border-[#1E293B] max-h-[460px] overflow-y-auto">
        {shown.map(({ action: a, farmer, proof, problem }) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => onSelect(a.id)}
              className="w-full py-2.5 px-1 flex items-center gap-3 text-left hover:bg-[#172033]/50 rounded-lg"
            >
              <span className="w-11 text-sm font-semibold tabular-nums text-slate-100 shrink-0">
                {new Date(a.createdAt).toTimeString().slice(0, 5)}
              </span>
              {proof ? (
                <img
                  src={proof.dataUrl}
                  alt=""
                  loading="lazy"
                  className="w-14 h-11 rounded-md object-cover bg-black shrink-0"
                />
              ) : (
                <span className="w-14 h-11 rounded-md bg-[#0B1120] border border-[#1E293B] text-slate-500 inline-flex items-center justify-center shrink-0">
                  <CameraOff className="w-4 h-4" />
                </span>
              )}
              <span className="flex-1 min-w-0">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`px-2 py-0.5 rounded-md text-xs font-semibold ${ACTION_LOOK[a.actionType].cls}`}>
                    {ACTION_LOOK[a.actionType].label}
                  </span>
                  <span className="text-sm font-medium text-slate-100">
                    {a.farmerName} <span className="text-slate-400">{a.contourNumber}</span>
                  </span>
                  {problem && <span className="text-xs font-medium text-amber-400">{problem}</span>}
                </span>
                <span className="block mt-0.5 text-xs text-slate-400 truncate">
                  {a.massif}
                  {farmer && ` · ${farmer.areaHa} ga`} · {a.operatorName}
                  {a.syncedFromOffline && ' · oflayn bajarilgan'}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
            </button>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="py-8 text-center text-sm text-slate-400 space-y-3">
            <div>{rows.length > 0 ? 'Bu turdagi amal yo‘q.' : day === today ? 'Bugun hali amal bajarilmagan.' : 'Bu kuni amal bajarilmagan.'}</div>
            {rows.length === 0 && !globalSearch.trim() && lastDay && lastDay !== day && (
              <button
                type="button"
                onClick={() => setPickedDay(lastDay === today ? '' : lastDay)}
                className="h-8 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] hover:border-sky-500/50 text-xs text-sky-400"
              >
                Oxirgi amallar: {lastDay.split('-').reverse().join('.')}
              </button>
            )}
          </li>
        )}
      </ul>
    </div>
  );
}
