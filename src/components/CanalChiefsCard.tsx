import { useState, type FormEvent } from 'react';
import { UserCog } from 'lucide-react';
import { tabletTag } from '../lib/fieldText';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { CANAL_COUNT, canalRanges, canalState } from '../lib/canals';
import { formatLps } from '../lib/geo';
import { t, tData, tName } from '../lib/i18n';
import { assignCanals } from '../lib/serverSync';
import { useAuth } from './AuthProvider';
import { Avatar, BTN, BTN_PRIMARY, CARD, FIELD, Modal } from './ui';

const SHARES: [number, number][] = [[1, 30], [31, 60], [61, 90]];

export function currentChiefs(data: WorkspaceData) {
  const byUid = new Map<string, { uid: string; name: string; canals: WorkspaceData['hydroposts'] }>();
  for (const h of data.hydroposts) {
    if (!h.canalNo || !h.responsibleUid) continue;
    const chief = byUid.get(h.responsibleUid) ?? { uid: h.responsibleUid, name: h.responsibleName ?? '', canals: [] };
    chief.canals.push(h);
    byUid.set(h.responsibleUid, chief);
  }
  return [...byUid.values()].sort((a, b) => (a.canals[0].canalNo ?? 0) - (b.canals[0].canalNo ?? 0));
}

/** Who opens and closes which canals from their tablet. */
export function CanalChiefsCard({ data }: { data: WorkspaceData }) {
  const { isAdmin } = useAuth();
  const [editing, setEditing] = useState(false);
  const chiefs = currentChiefs(data);
  const free = data.hydroposts.filter((h) => h.canalNo && !h.responsibleUid).map((h) => h.canalNo!);
  return (
    <div className={`${CARD} p-4 space-y-3`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{t('Kanal boshliqlari')}</h3>
          <p className="text-xs text-slate-400">{t('Kanallarni ular o‘z planshetidan ochadi va yopadi')}</p>
        </div>
        {isAdmin && (
          <button type="button" onClick={() => setEditing(true)} className={BTN}>
            <UserCog className="w-3.5 h-3.5 text-sky-400" />
            {t('Kanallarni biriktirish')}
          </button>
        )}
      </div>
      {chiefs.length > 0 && (
        <ul className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {chiefs.map((c) => (
            <li key={c.uid} className="flex items-center gap-3 rounded-lg bg-canvas border border-line p-3">
              <Avatar name={c.name} />
              <div className="min-w-0 text-xs text-slate-400">
                <div className="text-sm font-semibold text-slate-100">{tName(c.name)}</div>
                <div>{t('Kanallar')}: <span className="tabular-nums text-slate-200">{canalRanges(c.canals.map((h) => h.canalNo!))}</span></div>
                <div>
                  {t('{n} tasida suv ochiq, {lps} l/s', {
                    n: c.canals.filter((h) => canalState(h) === 'open').length,
                    lps: formatLps(c.canals.reduce((s, h) => s + h.flowRateLps, 0)),
                  })}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {free.length > 0 && (
        <p className="text-xs text-amber-400">{t('Boshlig‘i yo‘q kanallar: {n}', { n: canalRanges(free) })}</p>
      )}
      {editing && <AssignModal data={data} onClose={() => setEditing(false)} />}
    </div>
  );
}

function AssignModal({ data, onClose }: { data: WorkspaceData; onClose: () => void }) {
  const operators = data.operators.filter((o) => o.role === 'operator');
  const [rows, setRows] = useState(() => {
    const chiefs = currentChiefs(data);
    return SHARES.map(([from, to], i) => {
      const c = chiefs[i];
      return c
        ? { uid: c.uid, from: String(c.canals[0].canalNo), to: String(c.canals[c.canals.length - 1].canalNo) }
        : { uid: '', from: String(from), to: String(to) };
    });
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((list) => list.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const chosen = rows.filter((r) => r.uid).map((r) => ({ uid: r.uid, from: Number(r.from), to: Number(r.to) }));
    const used = new Set<number>();
    let clash = new Set(chosen.map((r) => r.uid)).size !== chosen.length;
    for (const r of chosen) {
      if (!(Number.isInteger(r.from) && Number.isInteger(r.to) && r.from >= 1 && r.to <= CANAL_COUNT && r.from <= r.to)) {
        setError(t('Kanal raqamlari 1 dan 90 gacha bo‘lishi kerak.'));
        return;
      }
      for (let n = r.from; n <= r.to; n += 1) {
        clash ||= used.has(n);
        used.add(n);
      }
    }
    if (clash) {
      setError(t('Bitta kanal yoki bitta xodim ikki marta tanlangan.'));
      return;
    }
    setSaving(true);
    try {
      // Whoever is no longer a head gives the canals back first
      for (const c of currentChiefs(data)) if (!chosen.some((r) => r.uid === c.uid)) await assignCanals(c.uid, []);
      for (const r of chosen) await assignCanals(r.uid, Array.from({ length: r.to - r.from + 1 }, (_, k) => r.from + k));
      onClose();
    } catch (err) {
      setError(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
      setSaving(false);
    }
  };

  return (
    <Modal
      title={t('Kanallarni biriktirish')}
      note={t('Boshliq o‘z logini bilan kirganda faqat shu kanallarni ko‘radi. Login «Xodimlar» bo‘limida ochiladi')}
      onClose={onClose}
      wide
    >
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_6rem_6rem] gap-3">
            <label className="col-span-2 sm:col-span-1 block space-y-1 text-xs text-slate-400">
              <span>{t('{n}-boshliq', { n: i + 1 })}</span>
              <select value={r.uid} onChange={(e) => set(i, { uid: e.target.value })} className={FIELD}>
                <option value="">{t('Belgilanmagan')}</option>
                {operators.map((o) => (
                  <option key={o.uid} value={o.uid}>{tName(o.displayName)}{tabletTag(o.tabletId)}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs text-slate-400">
              <span>{t('Kanaldan')}</span>
              <input type="number" min={1} max={CANAL_COUNT} value={r.from} onChange={(e) => set(i, { from: e.target.value })} className={FIELD} />
            </label>
            <label className="block space-y-1 text-xs text-slate-400">
              <span>{t('Kanalgacha')}</span>
              <input type="number" min={1} max={CANAL_COUNT} value={r.to} onChange={(e) => set(i, { to: e.target.value })} className={FIELD} />
            </label>
          </div>
        ))}
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={saving} className={BTN_PRIMARY}>{saving ? t('Saqlanmoqda...') : t('Saqlash')}</button>
          <button type="button" onClick={onClose} className={BTN}>{t('Bekor qilish')}</button>
        </div>
      </form>
    </Modal>
  );
}
