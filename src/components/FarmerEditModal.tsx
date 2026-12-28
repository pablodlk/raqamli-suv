import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { PAXTACHI_MASSIFS, normalizeFarmerPlots } from '../lib/crops';
import { patchDocRecord, recordAuditLog } from '../lib/dataOps';
import { liveSeasonM3 } from '../lib/irrigation';
import type { Farmer } from '../types';
import { useAuth } from './AuthProvider';

/** Corrects a farmer's own details; water readings are never edited by hand. */
export function FarmerEditModal({ farmer, onClose }: { farmer: Farmer; onClose: () => void }) {
  const { profile, isLocalSession } = useAuth();
  const [form, setForm] = useState({
    name: farmer.name,
    farmName: farmer.farmName,
    contourNumber: farmer.contourNumber,
    massif: farmer.massif,
    areaHa: String(farmer.areaHa),
    seasonalLimitM3: String(farmer.seasonalLimitM3),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const massifs = [...new Set([farmer.massif, ...PAXTACHI_MASSIFS])];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const areaHa = Number(form.areaHa);
    const seasonalLimitM3 = Number(form.seasonalLimitM3);
    const contour = form.contourNumber.trim().replace(/^#/, '');
    if (!form.name.trim() || !form.farmName.trim() || !contour) {
      setError('Ism, xo‘jalik nomi va kontur raqamini kiriting.');
      return;
    }
    if (!(areaHa > 0) || !(seasonalLimitM3 > 0)) {
      setError('Maydon va limit noldan katta bo‘lishi kerak.');
      return;
    }
    const plots = normalizeFarmerPlots(farmer);
    if (plots.length > 1 && plots.reduce((s, p) => s + p.areaHa, 0) > areaHa + 0.05) {
      setError('Ekinlar maydoni yangi maydondan katta. Avval ekin taqsimotini kamaytiring.');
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
        areaHa,
        seasonalLimitM3,
        ...(plots.length === 1 ? { cropPlots: [{ ...plots[0], areaHa }] } : {}),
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
        `${form.name.trim()} (#${contour}): ${farmer.areaHa} → ${areaHa} ga, limit ${farmer.seasonalLimitM3} → ${seasonalLimitM3} m³`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Saqlashda xatolik');
      setSaving(false);
    }
  };

  const field = 'w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100 focus:outline-none focus:border-sky-500';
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
        aria-label="Fermerni tahrirlash"
        className="w-full max-w-md max-h-full overflow-y-auto bg-[#111827] border border-[#1E293B] rounded-2xl p-5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-100">Fermerni tahrirlash</h3>
          <button type="button" onClick={onClose} aria-label="Yopish" className="p-1.5 text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        {input('name', 'Fermer ismi')}
        {input('farmName', 'Xo‘jalik nomi')}
        {input('contourNumber', 'Kontur raqami')}
        <label className="block space-y-1">
          <span className="text-xs text-slate-400">Massiv</span>
          <select value={form.massif} onChange={(e) => setForm({ ...form, massif: e.target.value })} className={field}>
            {massifs.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          {input('areaHa', 'Maydon (ga)', 'number')}
          {input('seasonalLimitM3', 'Mavsumiy limit (m³)', 'number')}
        </div>
        {error && <div className="text-xs text-rose-400">{error}</div>}
        <button
          type="submit"
          disabled={saving}
          className="w-full h-11 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm"
        >
          {saving ? 'Saqlanmoqda...' : 'O‘zgarishlarni saqlash'}
        </button>
      </form>
    </div>
  );
}
