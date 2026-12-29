import { useState } from 'react';
import { Check, PencilLine } from 'lucide-react';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { correctable, prepareCorrection } from '../lib/corrections';
import { saveDocRecord } from '../lib/dataOps';
import { formatUzTimestamp } from '../lib/geo';
import { t, tData } from '../lib/i18n';
import type { Farmer, UserProfile } from '../types';
import { FlowInput, parseFlow } from './FlowInput';

const FIELD =
  'w-full h-12 px-4 rounded-xl bg-canvas border-2 border-slate-700 text-base font-normal text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400';

interface TabletCorrectionProps {
  farmer: Farmer;
  data: WorkspaceData;
  profile: UserProfile;
  onDone: (message: string) => void;
}

/** Corrects a mistyped entry: once on the worker's own word, after that with the admin's consent. */
export function TabletCorrection({ farmer, data, profile, onDone }: TabletCorrectionProps) {
  const [open, setOpen] = useState(false);
  const [flowText, setFlowText] = useState('');
  const [days, setDays] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const found = correctable(farmer, data);
  if (!found) return null;
  const { action, entry, earlier, free } = found;
  const last = earlier[0];
  const running = farmer.status === 'open';
  const hasReason = action.actionType === 'open';
  const flow = parseFlow(flowText);
  const dayCount = Number(days);
  const changed =
    flow !== entry.flowRateLps ||
    (running && dayCount !== entry.plannedDurationDays) ||
    (hasReason && reason.trim() !== entry.reason);
  const valid =
    flow !== null &&
    changed &&
    (!running || (Number.isInteger(dayCount) && dayCount >= 1 && dayCount <= 365)) &&
    (!hasReason || reason.trim().length >= 2) &&
    (free || note.trim().length >= 3);

  if (last?.status === 'pending')
    return (
      <div className="p-4 rounded-xl border border-amber-400/60 bg-amber-500/10 text-sm text-amber-100">
        <strong className="block text-base">{t('Tuzatish so‘rovi adminga yuborilgan')}</strong>
        {last.before.flowRateLps} → {last.after.flowRateLps} {t('l/s')}. {t('Admin tasdiqlagach o‘zgaradi.')}
      </div>
    );

  const start = () => {
    setFlowText(String(entry.flowRateLps));
    setDays(String(entry.plannedDurationDays || ''));
    setReason(entry.reason);
    setNote('');
    setOpen(true);
  };

  const save = async () => {
    if (!valid || flow === null) return;
    setSaving(true);
    try {
      const record = prepareCorrection(
        data,
        {
          id: `cor_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          actionId: action.id,
          after: { flowRateLps: flow, plannedDurationDays: running ? dayCount : entry.plannedDurationDays, reason: hasReason ? reason : entry.reason },
          note,
          createdAt: new Date().toISOString(),
        },
        { uid: profile.uid, name: profile.displayName, tabletId: profile.tabletId }
      );
      if (typeof record === 'string') {
        onDone(tData(record));
        return;
      }
      const { id, ...payload } = record;
      await saveDocRecord(true, 'corrections', id, payload);
      onDone(
        record.status === 'applied'
          ? t('Tuzatildi. Shu sug‘orishda yana tuzatish kerak bo‘lsa, admin ruxsati so‘raladi.')
          : t('So‘rov adminga yuborildi. Tasdiqlangach o‘zgaradi.')
      );
      setOpen(false);
    } catch (err) {
      onDone(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
    } finally {
      setSaving(false);
    }
  };

  if (!open)
    return (
      <div className="space-y-2">
        {last?.status === 'rejected' && (
          <p className="text-sm text-rose-300">{t('Admin oxirgi tuzatish so‘rovini rad etdi, yozuv o‘zgarmadi.')}</p>
        )}
        <button
          type="button"
          onClick={start}
          className="w-full min-h-12 px-3 py-2 rounded-xl bg-canvas border-2 border-slate-600 text-slate-100 font-semibold text-base inline-flex items-center justify-center gap-2"
        >
          <PencilLine className="w-5 h-5 text-amber-300 shrink-0" />
          {free ? t('Xato kiritdim, tuzatish (1 marta)') : t('Tuzatish uchun admindan ruxsat so‘rash')}
        </button>
      </div>
    );

  return (
    <div className="p-4 rounded-xl border border-amber-400/60 bg-amber-500/5 space-y-4">
      <div className="text-sm text-slate-300">
        <strong className="block text-base text-white">{free ? t('Xatoni tuzatish') : t('Tuzatishga ruxsat so‘rash')}</strong>
        {t('Yozuv')}: {entry.flowRateLps} {t('l/s')}, {formatUzTimestamp(new Date(action.createdAt))}. {t('To‘g‘ri litr shu vaqtdan boshlab qayta hisoblanadi.')}
        {!free && ` ${t('Admin tasdiqlamaguncha hech narsa o‘zgarmaydi.')}`}
      </div>
      <FlowInput id="correct-lps" label={t('To‘g‘risi necha litr? (l/s)')} value={flowText} onChange={setFlowText} previous={null} />
      {running && (
        <label className="block space-y-2 text-base font-bold text-white">
          <span>{t('Muddat (kun)')}</span>
          <input type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} className={FIELD} />
        </label>
      )}
      {hasReason && (
        <label className="block space-y-2 text-base font-bold text-white">
          <span>{t('Sabab')}</span>
          <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} className={FIELD} />
        </label>
      )}
      <label className="block space-y-2 text-base font-bold text-white">
        <span>{t('Nima xato bo‘lgan?')}{free ? ` (${t('ixtiyoriy')})` : ''}</span>
        <input
          value={note}
          maxLength={240}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('Masalan: 38 o‘rniga 30 yozilgan')}
          className={FIELD}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={!valid || saving}
          onClick={() => void save()}
          className="min-h-12 px-2 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-40 text-slate-950 font-semibold text-base inline-flex items-center justify-center gap-2"
        >
          <Check className="w-5 h-5 shrink-0" />
          {saving ? t('Saqlanmoqda...') : free ? t('Tuzatish') : t('So‘rov yuborish')}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="h-12 rounded-xl bg-canvas border-2 border-slate-600 text-slate-100 font-semibold text-base">
          {t('Bekor qilish')}
        </button>
      </div>
    </div>
  );
}
