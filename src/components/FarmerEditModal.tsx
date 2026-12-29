import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { CROP_CATEGORIES, PAXTACHI_MASSIFS, normalizeFarmerPlots } from '../lib/crops';
import { patchDocRecord, recordAuditLog } from '../lib/dataOps';
import { hasPlace } from '../lib/geo';
import { PAXTACHI_FARMLAND_CONTOURS } from '../lib/paxtachiContours';
import { t, tData } from '../lib/i18n';
import { liveSeasonM3 } from '../lib/irrigation';
import type { Farmer, Hydropost } from '../types';
import { useAuth } from './AuthProvider';

/** Corrects a farmer's own details; water readings are never edited by hand. */
export function FarmerEditModal({ farmer, places, onClose }: { farmer: Farmer; places: Hydropost[]; onClose: () => void }) {
  const { profile, isLocalSession } = useAuth();
  const [form, setForm] = useState({
    name: farmer.name,
    farmName: farmer.farmName,
    contourNumber: farmer.contourNumber,
    massif: farmer.massif,
    hydropostId: farmer.hydropostId ?? '',
    areaHa: farmer.areaHa > 0 ? String(farmer.areaHa) : '',
    seasonalLimitM3: farmer.seasonalLimitM3 > 0 ? String(farmer.seasonalLimitM3) : '',
    cropType: farmer.cropType,
  });
  const plain = (code: string) => code.trim().toLowerCase().replace(/^#/, '');
  // A field without a place gets it from the contour with the number entered here
  const onMap = hasPlace(farmer) ? undefined : PAXTACHI_FARMLAND_CONTOURS.find((c) => plain(c.code) === plain(form.contourNumber));
  const oneCrop = normalizeFarmerPlots(farmer).length === 1;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const massifs = [...new Set([farmer.massif, ...PAXTACHI_MASSIFS])];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const areaHa = Number(form.areaHa);
    const seasonalLimitM3 = Number(form.seasonalLimitM3);
    const contour = form.contourNumber.trim().replace(/^#/, '');
    if (!form.name.trim() || !form.farmName.trim() || !contour) {
      setError(t('Ism, xo‘jalik nomi va kontur raqamini kiriting.'));
      return;
    }
    if (!(areaHa > 0) || !(seasonalLimitM3 > 0)) {
      setError(t('Maydon va limit noldan katta bo‘lishi kerak.'));
      return;
    }
    const plots = normalizeFarmerPlots(farmer);
    if (plots.length > 1 && plots.reduce((s, p) => s + p.areaHa, 0) > areaHa + 0.05) {
      setError(t('Ekinlar maydoni yangi maydondan katta. Avval ekin taqsimotini kamaytiring.'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      await patchDocRecord(isLocalSession, 'farmers', farmer.id, {
        name: form.name.trim(),
        farmName: form.farmName.trim(),
        contourNumber: `#${contour}`,
        massif: form.massif,
        hydropostId: form.hydropostId,
        areaHa,
        seasonalLimitM3,
        ...(plots.length === 1
          ? {
              cropType: form.cropType,
              cropPlots: [{ ...plots[0], areaHa, cropType: form.cropType, color: form.cropType === plots[0].cropType ? plots[0].color : '' }],
            }
          : {}),
        ...(onMap ? { lat: onMap.center.lat, lng: onMap.center.lng, polygonPoints: onMap.points } : {}),
        ...(farmer.status === 'over_limit' && liveSeasonM3(farmer, Date.now()) <= seasonalLimitM3
          ? { status: 'closed' }
          : {}),
        updatedAt: new Date().toISOString(),
      });
      await recordAuditLog(
        isLocalSession,
        profile,
        'FERMER_TAHRIR',
        `farmers/${farmer.id}`,
        `${form.name.trim()} (#${contour}): ${farmer.areaHa || '—'} → ${areaHa} ga, limit ${farmer.seasonalLimitM3 || '—'} → ${seasonalLimitM3} m³`
      );
      onClose();
    } catch (err) {
      setError(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
      setSaving(false);
    }
  };

  const field = 'w-full h-10 px-3 rounded-lg bg-canvas border border-line text-sm text-slate-100 focus:outline-none focus:border-sky-500';
  const input = (key: keyof typeof form, label: string, type = 'text') => (
    <label className="block space-y-1">
      <span className="text-xs text-slate-400">{label}</span>
      <input
        type={type}
        step={key === 'areaHa' ? '0.1' : undefined}
        maxLength={120}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className={field}
      />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void submit(e)}
        aria-label={t('Fermerni tahrirlash')}
        className="w-full max-w-md max-h-full overflow-y-auto bg-surface border border-line rounded-2xl p-5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-100">{t('Fermerni tahrirlash')}</h3>
          <button type="button" onClick={onClose} aria-label={t('Yopish')} className="p-1.5 text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        {input('name', t('Fermer ismi'))}
        {input('farmName', t('Xo‘jalik nomi'))}
        <div
          onBlur={() => {
            if (onMap && !form.areaHa) setForm({ ...form, areaHa: String(onMap.ha) });
          }}
        >
          {input('contourNumber', t('Kontur raqami'))}
        </div>
        {!hasPlace(farmer) && (
          <p className={`text-xs ${onMap ? 'text-emerald-400' : 'text-slate-400'}`}>
            {onMap
              ? t('Kontur topildi: {ha} ga. Dala xaritaga tushadi', { ha: onMap.ha })
              : t('Xaritadagi kontur raqamini yozsangiz, dala xaritaga o‘zi tushadi')}
          </p>
        )}
        <label className="block space-y-1">
          <span className="text-xs text-slate-400">{t('Hudud')}</span>
          <select value={form.massif} onChange={(e) => setForm({ ...form, massif: e.target.value })} className={field}>
            {massifs.map((m) => (
              <option key={m} value={m}>{tData(m)}</option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-slate-400">{t('Kanal')}</span>
          <select value={form.hydropostId} onChange={(e) => setForm({ ...form, hydropostId: e.target.value })} className={field}>
            <option value="">{t('Belgilanmagan')}</option>
            {places.filter((p) => p.canalNo).map((p) => (
              <option key={p.id} value={p.id}>{tData(p.name)}</option>
            ))}
          </select>
        </label>
        {oneCrop && (
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">{t('Ekin')}</span>
            <select value={form.cropType} onChange={(e) => setForm({ ...form, cropType: e.target.value })} className={field}>
              {!CROP_CATEGORIES.some((c) => c.items.includes(form.cropType)) && <option value={form.cropType}>{tData(form.cropType)}</option>}
              {CROP_CATEGORIES.map((cat) => (
                <optgroup key={cat.label} label={tData(cat.label)}>
                  {cat.items.map((c) => (
                    <option key={c} value={c}>{tData(c)}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          {input('areaHa', t('Maydon (ga)'), 'number')}
          {input('seasonalLimitM3', t('Mavsumiy limit (m³)'), 'number')}
        </div>
        {error && <div className="text-xs text-rose-400">{error}</div>}
        <button
          type="submit"
          disabled={saving}
          className="w-full h-11 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm"
        >
          {saving ? t('Saqlanmoqda...') : t('Saqlash')}
        </button>
      </form>
    </div>
  );
}
