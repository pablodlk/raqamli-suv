import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { deleteDocRecord, patchDocRecord, saveDocRecord } from '../lib/dataOps';
import { formatM3, localDateIso } from '../lib/geo';
import { PAXTACHI_MASSIFS } from '../lib/crops';
import type { IrrigationSchedule, ScheduleStatus } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';

interface ScheduleViewProps {
  data: WorkspaceData;
  globalSearch: string;
}

function toMinutes(hhmm: string): number {
  const [h, m] = (hhmm || '00:00').split(':').map((n) => Number(n) || 0);
  return h * 60 + m;
}

function schedulesOverlap(a: IrrigationSchedule, b: IrrigationSchedule): boolean {
  if (a.id === b.id) return false;
  if (a.date !== b.date) return false;
  if (a.status === 'done' || a.status === 'missed' || b.status === 'done' || b.status === 'missed') {
    return false;
  }
  const sameCanal =
    (a.hydropostId && b.hydropostId && a.hydropostId === b.hydropostId) ||
    a.hydropostName.trim().toLowerCase() === b.hydropostName.trim().toLowerCase();
  if (!sameCanal) return false;
  return toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);
}

const STATUS_META: Record<ScheduleStatus, { label: string; cls: string }> = {
  planned: {
    label: 'Rejada',
    cls: 'text-sky-300 bg-sky-500/15 border-sky-500/30',
  },
  active: {
    label: 'Jarayonda',
    cls: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30',
  },
  done: {
    label: 'Yakunlandi',
    cls: 'text-slate-300 bg-slate-700/40 border-slate-600/40',
  },
  missed: {
    label: 'O‘tkazib yuborildi',
    cls: 'text-rose-300 bg-rose-500/15 border-rose-500/30',
  },
};

export function ScheduleView({ data, globalSearch }: ScheduleViewProps) {
  const { profile, isDispatcherOrAdmin, isLocalSession } = useAuth();
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [massifFilter, setMassifFilter] = useState<string>('all');
  const [adding, setAdding] = useState(false);

  const [farmerId, setFarmerId] = useState('');
  const [date, setDate] = useState(() => localDateIso());
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('16:00');
  const [plannedM3, setPlannedM3] = useState('1500');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const conflictIds = useMemo(() => {
    const ids = new Set<string>();
    const list = data.schedules ?? [];
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        if (schedulesOverlap(list[i], list[j])) {
          ids.add(list[i].id);
          ids.add(list[j].id);
        }
      }
    }
    return ids;
  }, [data.schedules]);

  const filtered = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return [...(data.schedules ?? [])]
      .filter((s) => {
        if (selectedDate && s.date !== selectedDate) return false;
        if (massifFilter !== 'all' && s.massif !== massifFilter) return false;
        if (!q) return true;
        return (
          s.farmerName.toLowerCase().includes(q) ||
          s.farmName.toLowerCase().includes(q) ||
          s.contourNumber.toLowerCase().includes(q) ||
          s.hydropostName.toLowerCase().includes(q) ||
          s.operatorName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  }, [data.schedules, selectedDate, massifFilter, globalSearch]);

  const activeCount = (data.schedules ?? []).filter((s) => s.status === 'active').length;
  const plannedCount = (data.schedules ?? []).filter((s) => s.status === 'planned').length;
  const totalPlannedM3 = filtered.reduce((sum, s) => sum + (s.plannedM3 || 0), 0);

  const openAddModal = () => {
    const first = data.farmers[0];
    setFarmerId(first?.id ?? '');
    setDate(selectedDate || localDateIso());
    setStartTime('08:00');
    setEndTime('16:00');
    setPlannedM3(String(Math.max(500, Math.round(((first?.areaHa ?? 10) * 180) / 100) * 100)));
    setNotes('');
    setFormError(null);
    setAdding(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const farmer = data.farmers.find((f) => f.id === farmerId);
    if (!farmer) {
      setFormError('Fermer xo‘jaligini tanlang.');
      return;
    }
    if (toMinutes(endTime) <= toMinutes(startTime)) {
      setFormError('Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const hp = data.hydroposts.find((h) => h.id === farmer.hydropostId);
    const now = new Date().toISOString();
    const id = `sch_${Date.now()}`;
    try {
      await saveDocRecord(isLocalSession, 'schedules', id, {
        farmerId: farmer.id,
        farmerName: farmer.name,
        farmName: farmer.farmName,
        contourNumber: farmer.contourNumber,
        massif: farmer.massif,
        hydropostId: farmer.hydropostId ?? '',
        hydropostName: hp?.name ?? `${farmer.massif} kanali`,
        date,
        startTime,
        endTime,
        plannedM3: Math.max(100, Number(plannedM3) || 1000),
        operatorUid: farmer.assignedOperatorUid || profile?.uid || '',
        operatorName: farmer.assignedOperatorName || profile?.displayName || '—',
        status: 'planned',
        notes: notes.trim(),
        createdAt: now,
        updatedAt: now,
      });
      setAdding(false);
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (s: IrrigationSchedule, next: ScheduleStatus) => {
    await patchDocRecord(isLocalSession, 'schedules', s.id, {
      status: next,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDelete = async (id: string) => {
    await deleteDocRecord(isLocalSession, 'schedules', id);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Rejadagi navbatlar</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-sky-400 mt-1">
            {plannedCount} ta
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Hozir jarayonda</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
            {activeCount} ta
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Reja bo‘yicha hajm</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-100 mt-1">
            {formatM3(totalPlannedM3)} m³
          </div>
        </div>
        <div
          className={`bg-[#111827] border rounded-xl p-4 ${
            conflictIds.size > 0 ? 'border-amber-500/50' : 'border-[#1E293B]'
          }`}
        >
          <div className="text-xs text-slate-400">Kanal to‘qnashuvlari</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              conflictIds.size > 0 ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {conflictIds.size} ta
          </div>
        </div>
      </div>

      {conflictIds.size > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 text-sm text-amber-200 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Bir kanal/gidropostda vaqti ustma-ust tushgan navbatlar aniqlandi. Ularni sariq belgi bilan ajratib ko‘rsatdik — vaqtni tahrirlang.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="h-10 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-sm text-slate-100 focus:outline-none focus:border-sky-500"
          />
          {selectedDate && (
            <button
              type="button"
              onClick={() => setSelectedDate('')}
              className="h-10 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-xs font-medium text-slate-300 hover:text-slate-100"
            >
              Barcha sanalar
            </button>
          )}
          <select
            value={massifFilter}
            onChange={(e) => setMassifFilter(e.target.value)}
            className="h-10 px-3 rounded-lg bg-[#111827] border border-[#1E293B] text-sm text-slate-100 focus:outline-none focus:border-sky-500"
          >
            <option value="all">Barcha massivlar</option>
            {PAXTACHI_MASSIFS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        {isDispatcherOrAdmin && (
          <button
            type="button"
            onClick={openAddModal}
            className="h-10 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Navbat qo‘shish
          </button>
        )}
      </div>

      <div className="bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-400 border-b border-[#1E293B] text-left">
                <th className="py-3 px-4 font-medium">Sana / Vaqt</th>
                <th className="py-3 px-4 font-medium">Fermer / Kontur</th>
                <th className="py-3 px-4 font-medium">Gidropost / Kanal</th>
                <th className="py-3 px-4 font-medium text-right">Reja (m³)</th>
                <th className="py-3 px-4 font-medium">Mas’ul</th>
                <th className="py-3 px-4 font-medium">Holat</th>
                <th className="py-3 px-4 font-medium text-right">Amal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]">
              {filtered.map((s) => {
                const isConflict = conflictIds.has(s.id);
                const meta = STATUS_META[s.status] ?? STATUS_META.planned;
                return (
                  <tr
                    key={s.id}
                    className={isConflict ? 'bg-amber-500/5 hover:bg-amber-500/10' : 'hover:bg-[#172033]/50'}
                  >
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-mono text-sm text-slate-100 inline-flex items-center gap-1.5">
                        <CalendarDays className="w-3.5 h-3.5 text-sky-400" />
                        {s.date}
                      </div>
                      <div className="text-xs font-mono text-slate-400 inline-flex items-center gap-1 mt-0.5 ml-0.5">
                        <Clock className="w-3 h-3" />
                        {s.startTime} – {s.endTime}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-100 flex items-center gap-2">
                        <span>{s.farmerName}</span>
                        {isConflict && (
                          <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            To‘qnashuv
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {s.farmName} · <span className="font-mono text-sky-400">{s.contourNumber}</span>
                        {s.notes ? ` · ${s.notes}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-sm text-slate-200">
                      <div>{s.hydropostName}</div>
                      <div className="text-xs text-slate-500">{s.massif}</div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-sm text-slate-100">
                      {formatM3(s.plannedM3)}
                    </td>
                    <td className="py-3.5 px-4 text-sm text-slate-300 whitespace-nowrap">
                      {s.operatorName}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className={`inline-flex px-2.5 py-1 rounded-md border text-xs font-semibold ${meta.cls}`}>
                        {meta.label}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {s.status === 'planned' && (
                          <button
                            type="button"
                            onClick={() => void updateStatus(s, 'active')}
                            className="h-8 px-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Play className="w-3 h-3" />
                            Boshlash
                          </button>
                        )}
                        {s.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => void updateStatus(s, 'done')}
                            className="h-8 px-2.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-300 hover:bg-sky-500/25 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Tugadi
                          </button>
                        )}
                        {isDispatcherOrAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleDelete(s.id)}
                            className="h-8 w-8 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-400 hover:text-rose-400 hover:border-rose-500/40 inline-flex items-center justify-center"
                            aria-label="O‘chirish"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    Tanlangan sana yoki filtr bo‘yicha sug‘orish navbatlari topilmadi.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {adding && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-100">Yangi sug‘orish navbati</h3>
              <button type="button" onClick={() => setAdding(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {formError}
              </div>
            )}

            <label className="block space-y-1.5 text-xs">
              <span className="text-slate-400">Fermer xo‘jaligi</span>
              <select
                value={farmerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setFarmerId(id);
                  const f = data.farmers.find((x) => x.id === id);
                  if (f) {
                    setPlannedM3(String(Math.max(500, Math.round((f.areaHa * 180) / 100) * 100)));
                  }
                }}
                required
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
              >
                {data.farmers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} — {f.contourNumber} ({f.areaHa} ga)
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <label className="col-span-3 space-y-1.5">
                <span className="text-slate-400">Sana</span>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-slate-400">Boshlanishi</span>
                <input
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-slate-400">Tugashi</span>
                <input
                  type="time"
                  required
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
                />
              </label>
              <label className="space-y-1.5">
                <span className="text-slate-400">Hajm (m³)</span>
                <input
                  type="number"
                  min={100}
                  step={100}
                  required
                  value={plannedM3}
                  onChange={(e) => setPlannedM3(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm font-mono text-slate-100"
                />
              </label>
            </div>

            <label className="block space-y-1.5 text-xs">
              <span className="text-slate-400">Izoh (ixtiyoriy)</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Masalan: Paxta 2-sug‘orish"
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="w-full h-10 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm"
            >
              {saving ? 'Saqlanmoqda...' : 'Navbatni saqlash'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
