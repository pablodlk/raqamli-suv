import { useState } from 'react';
import { Check, Ruler } from 'lucide-react';
import { shareOf } from '../lib/canals';
import { getFreshFix, type GpsFix } from '../lib/gps';
import type { PlaceBalance } from '../lib/balance';
import { t, tData } from '../lib/i18n';
import { remeasureFlow } from '../lib/remeasure';
import type { Farmer, UserProfile } from '../types';
import { FlowInput, parseFlow } from './FlowInput';

const SAVE =
  'h-12 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-40 text-slate-950 font-semibold text-base inline-flex items-center justify-center gap-2';
const CANCEL = 'h-12 rounded-xl bg-canvas border-2 border-slate-600 text-slate-100 font-semibold text-base';

/** What is left at the control place of a field, so that a mistyped flow is noticed at once. */
export function PlaceHint({ balance, farmerId, own = 0, entered }: { balance?: PlaceBalance; farmerId: string; own?: number; entered: number | null }) {
  if (!balance) return null;
  const left = Math.round((balance.missing + own) * 10) / 10;
  const excess = balance.arrived > 0 && entered !== null ? Math.round((entered - left) * 10) / 10 : 0;
  const share = shareOf(balance.post, farmerId);
  return (
    <p className="text-sm text-slate-300">
      {share > 0 && (
        <span className="block mb-1 text-base text-sky-200">
          {t('Kanal boshlig‘i bu dalaga ajratgan suv')}: <strong className="text-white">{share} {t('l/s')}</strong>
        </span>
      )}
      {tData(balance.post.name)}:{' '}
      {balance.arrived > 0 ? (
        <>
          {t('keldi')} <strong className="text-white">{balance.arrived} {t('l/s')}</strong>, {t('bo‘sh')}{' '}
          <strong className={left < 0 ? 'text-rose-300' : 'text-emerald-300'}>{left} {t('l/s')}</strong>
        </>
      ) : (
        t('kanal boshlig‘i hali suv ochmagan')
      )}
      {excess > 0 && (
        <span className="block mt-1 text-amber-300">
          {t('Kanalda bor suvdan {n} l/s ko‘p. Raqamni tekshiring.', { n: excess })}
        </span>
      )}
    </p>
  );
}

interface RemeasureProps {
  farmer: Farmer;
  profile: UserProfile;
  isLocal: boolean;
  gps: GpsFix | null;
  balance?: PlaceBalance;
  onDone: (message: string) => void;
}

/** Corrects the flow of a field whose water is already open. */
export function RemeasurePanel({ farmer, profile, isLocal, gps, balance, onDone }: RemeasureProps) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const flow = parseFlow(value);

  const save = async () => {
    if (flow === null) return;
    setSaving(true);
    try {
      // Only a note of where it was measured, so a position from a minute ago will do
      const place = gps && Date.now() - gps.at < 60_000 ? gps : await getFreshFix(gps);
      await remeasureFlow({ isLocal, profile, farmer, flowLps: flow, place });
      onDone(t('Qayta o‘lchandi: {a} → {b} l/s. Hisob yangi oqim bo‘yicha davom etadi.', { a: farmer.flowRateLps, b: flow }));
      setOpen(false);
      setValue('');
    } catch (err) {
      onDone(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
    } finally {
      setSaving(false);
    }
  };

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full h-12 rounded-xl bg-canvas border-2 border-sky-400/60 text-sky-200 font-semibold text-base inline-flex items-center justify-center gap-2"
      >
        <Ruler className="w-5 h-5" />
        {t('Qayta o‘lchash (hozir {n} l/s)', { n: farmer.flowRateLps })}
      </button>
    );
  return (
    <div className="p-4 rounded-xl border border-sky-400/60 bg-sky-500/5 space-y-3">
      <p className="text-sm text-slate-300">
        {t('Shu paytgacha berilgan suv eski oqim ({n} l/s) bo‘yicha qoladi, bundan keyingisi yangi oqim bo‘yicha hisoblanadi.', { n: farmer.flowRateLps })}
      </p>
      <FlowInput value={value} onChange={setValue} previous={null} />
      <PlaceHint balance={balance} farmerId={farmer.id} own={farmer.flowRateLps} entered={flow} />
      <div className="grid grid-cols-2 gap-3">
        <button type="button" disabled={flow === null || saving} onClick={() => void save()} className={SAVE}>
          <Check className="w-5 h-5" />
          {saving ? t('Saqlanmoqda...') : t('Saqlash')}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={CANCEL}>
          {t('Bekor qilish')}
        </button>
      </div>
    </div>
  );
}
