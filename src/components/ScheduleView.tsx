import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, Droplets, Play, Plus, Sprout, Trash2 } from 'lucide-react';
import { farmNameOf, haText } from '../lib/fieldText';
import { deleteDocRecord, patchDocRecord, saveDocRecord } from '../lib/dataOps';
import { formatM3, localDateIso } from '../lib/geo';
import { PAXTACHI_MASSIFS } from '../lib/crops';
import type { IrrigationSchedule, ScheduleStatus } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { useAuth } from './AuthProvider';
import { Badge, BTN, BTN_PRIMARY, CARD, FIELD, Modal, SectionHead, SELECT, StatCard, TH, type Tone } from './ui';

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

const STATUS_META: Record<ScheduleStatus, { label: TextKey; tone: Tone }> = {
  planned: { label: 'Rejada', tone: 'sky' },
  active: { label: 'Jarayonda', tone: 'emerald' },
  done: { label: 'Yakunlandi', tone: 'slate' },
  missed: { label: 'O‘tkazib yuborildi', tone: 'rose' },
};

const uzDate = (iso: string) => iso.split('-').reverse().join('.');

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
      setFormError(t('Fermer xo‘jaligini tanlang.'));
      return;
    }
    if (toMinutes(endTime) <= toMinutes(startTime)) {
      setFormError(t('Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak.'));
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
    <div className="max-w-[1840px] mx-auto space-y-5">
      <SectionHead title={t('Sug‘orish navbatlari')} note={t('Kim, qachon va qaysi kanaldan suv oladi')}>
        {isDispatcherOrAdmin && (
          <button type="button" onClick={openAddModal} className={BTN_PRIMARY}>
            <Plus className="w-4 h-4" />
            {t('Navbat qo‘shish')}
          </button>
        )}
      </SectionHead>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard title={t('Rejadagi navbatlar')} value={String(plannedCount)} note={t('Hali boshlanmagan')} icon={CalendarDays} tone="sky" />
        <StatCard title={t('Hozir jarayonda')} value={String(activeCount)} note={t('Suv berilayotgan navbatlar')} icon={Droplets} tone="emerald" />
        <StatCard title={t('Reja bo‘yicha hajm')} value={formatM3(totalPlannedM3)} unit={t('m³')} note={t('Ro‘yxatdagi {n} ta navbat', { n: filtered.length })} icon={Sprout} tone="sky" />
        <StatCard
          title={t('Vaqti to‘qnashganlar')}
          value={String(conflictIds.size)}
          note={conflictIds.size > 0 ? t('Bir kanalda bir vaqtga qo‘yilgan') : t('Hammasi me’yorda')}
          icon={AlertTriangle}
          tone={conflictIds.size > 0 ? 'amber' : 'emerald'}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input type="date" aria-label={t('Sana')} value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className={SELECT} />
        {selectedDate && (
          <button type="button" onClick={() => setSelectedDate('')} className={BTN}>
            {t('Barcha sanalar')}
          </button>
        )}
        <select aria-label={t('Hudud')} value={massifFilter} onChange={(e) => setMassifFilter(e.target.value)} className={SELECT}>
          <option value="all">{t('Barcha massivlar')}</option>
          {PAXTACHI_MASSIFS.map((m) => (
            <option key={m} value={m}>
              {tData(m)}
            </option>
          ))}
        </select>
      </div>

      <div className={`${CARD} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-400 border-b border-line text-left">
                <th className={TH}>{t('Sana va vaqt')}</th>
                <th className={TH}>{t('Fermer va xo‘jalik')}</th>
                <th className={TH}>{t('Gidropost')}</th>
                <th className={`${TH} text-right`}>
                  {t('Reja')}, {t('m³')}
                </th>
                <th className={TH}>{t('Xodim')}</th>
                <th className={TH}>{t('Holati')}</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((s) => {
                const isConflict = conflictIds.has(s.id);
                const meta = STATUS_META[s.status] ?? STATUS_META.planned;
                return (
                  <tr key={s.id} className={isConflict ? 'bg-amber-500/5 hover:bg-amber-500/10' : 'hover:bg-elevated/50'}>
                    <td className="py-3 px-4 whitespace-nowrap tabular-nums">
                      <div className="text-slate-100">{uzDate(s.date)}</div>
                      <div className="text-xs text-slate-400">
                        {s.startTime}–{s.endTime}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-100">{tName(s.farmerName)}</div>
                      <div className="text-xs text-slate-400">
                        {farmNameOf(s)}{s.contourNumber}
                        {s.notes ? ` · ${tData(s.notes)}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-200">{tData(s.hydropostName)}</div>
                      <div className="text-xs text-slate-400">{tData(s.massif)}</div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-100">{formatM3(s.plannedM3)}</td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">{tName(s.operatorName)}</td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone={meta.tone}>{t(meta.label)}</Badge>
                        {isConflict && <Badge tone="amber">{t('To‘qnashuv')}</Badge>}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex justify-end gap-2">
                        {s.status === 'planned' && (
                          <button type="button" onClick={() => void updateStatus(s, 'active')} className={BTN}>
                            <Play className="w-3.5 h-3.5 text-emerald-400" />
                            {t('Boshlash')}
                          </button>
                        )}
                        {s.status === 'active' && (
                          <button type="button" onClick={() => void updateStatus(s, 'done')} className={BTN}>
                            <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" />
                            {t('Tugatish')}
                          </button>
                        )}
                        {isDispatcherOrAdmin && (
                          <button type="button" onClick={() => void handleDelete(s.id)} className={BTN} aria-label={t('O‘chirish')}>
                            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-400">
                    {t('Bu tanlov bo‘yicha navbat topilmadi.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {adding && (
        <Modal title={t('Yangi sug‘orish navbati')} onClose={() => setAdding(false)}>
          <form onSubmit={handleSave} className="space-y-3 text-xs text-slate-400">
            {formError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-sm text-rose-400">{formError}</div>
            )}
            <label className="block space-y-1">
              <span>{t('Fermer')}</span>
              <select
                required
                value={farmerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setFarmerId(id);
                  const f = data.farmers.find((x) => x.id === id);
                  if (f) setPlannedM3(String(Math.max(500, Math.round((f.areaHa * 180) / 100) * 100)));
                }}
                className={FIELD}
              >
                {data.farmers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {tName(f.name)} — {f.contourNumber} ({haText(f.areaHa)})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span>{t('Sana')}</span>
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} />
            </label>
            <div className="grid grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span>{t('Boshlanishi')}</span>
                <input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} className={FIELD} />
              </label>
              <label className="block space-y-1">
                <span>{t('Tugashi')}</span>
                <input type="time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} className={FIELD} />
              </label>
              <label className="block space-y-1">
                <span>
                  {t('Hajm')}, {t('m³')}
                </span>
                <input type="number" min={100} step="any" required value={plannedM3} onChange={(e) => setPlannedM3(e.target.value)} className={FIELD} />
              </label>
            </div>
            <label className="block space-y-1">
              <span>{t('Izoh (ixtiyoriy)')}</span>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={FIELD} />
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
