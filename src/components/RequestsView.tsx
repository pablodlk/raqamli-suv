import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { correctionDeltaM3 } from '../lib/corrections';
import { patchDocRecord } from '../lib/dataOps';
import { formatLps, formatM3, formatUzTimestamp } from '../lib/geo';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import type { FlowCorrection } from '../types';
import { useAuth } from './AuthProvider';
import { Badge, BTN, BTN_PRIMARY, CARD, SectionHead, TH, type Tone } from './ui';

const LOOK: Record<FlowCorrection['status'], { label: TextKey; tone: Tone }> = {
  pending: { label: 'Kutilmoqda', tone: 'amber' },
  applied: { label: 'Xodim o‘zi tuzatdi', tone: 'sky' },
  approved: { label: 'Tasdiqlandi', tone: 'emerald' },
  rejected: { label: 'Rad etildi', tone: 'rose' },
};

/** What was entered and what it should have been; only the parts that differ. */
function changesOf(c: FlowCorrection): { label: string; from: string; to: string }[] {
  const out = [];
  if (c.before.flowRateLps !== c.after.flowRateLps)
    out.push({ label: t('Suv oqimi'), from: `${formatLps(c.before.flowRateLps)} ${t('l/s')}`, to: `${formatLps(c.after.flowRateLps)} ${t('l/s')}` });
  if (c.before.plannedDurationDays !== c.after.plannedDurationDays)
    out.push({ label: t('Muddat'), from: t('{n} kun', { n: c.before.plannedDurationDays }), to: t('{n} kun', { n: c.after.plannedDurationDays }) });
  if (c.before.reason !== c.after.reason) out.push({ label: t('Sabab'), from: tData(c.before.reason), to: tData(c.after.reason) });
  return out;
}

function Changes({ c }: { c: FlowCorrection }) {
  return (
    <ul className="space-y-0.5">
      {changesOf(c).map((x) => (
        <li key={x.label} className="tabular-nums">
          <span className="text-slate-400">{x.label}: </span>
          <span className="line-through text-slate-400">{x.from}</span> → <strong className="text-slate-50">{x.to}</strong>
        </li>
      ))}
    </ul>
  );
}

/** Corrections waiting for the admin, those already settled, and the messages of the system. */
export function RequestsView({ data }: { data: WorkspaceData }) {
  const { isAdmin, isLocalSession, profile } = useAuth();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const sorted = [...data.corrections].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // Answers to the workers repeat the history above
  const messages = data.notifications.filter((n) => !/^ntf_(demo_)?cor_/.test(n.id));
  const pending = sorted.filter((c) => c.status === 'pending');
  const settled = sorted.filter((c) => c.status !== 'pending');

  const decide = async (c: FlowCorrection, status: 'approved' | 'rejected') => {
    setBusy(c.id);
    setError('');
    try {
      await patchDocRecord(isLocalSession, 'corrections', c.id, { status, decidedBy: profile?.displayName ?? '' });
    } catch (err) {
      setError(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-5">
      <SectionHead title={t('Bildirishnomalar')} note={t('Xodimlarning tuzatish so‘rovlari. Admin tasdiqlagandan keyin ma’lumot o‘zgaradi')} />

      <div className={`${CARD} overflow-hidden`}>
        <h3 className="p-4 text-sm font-semibold text-slate-100">{t('Tasdiq kutayotgan so‘rovlar')} ({pending.length})</h3>
        {error && <p className="px-4 pb-3 text-xs text-rose-400">{error}</p>}
        {pending.length === 0 && <p className="px-4 pb-6 text-sm text-slate-400">{t('Yangi so‘rov yo‘q.')}</p>}
        <ul className="divide-y divide-line border-t border-line">
          {pending.map((c) => {
            const delta = Math.round(correctionDeltaM3(c, data, now));
            return (
              <li key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1 basis-72 text-sm text-slate-300 space-y-1.5">
                  <div className="font-semibold text-slate-50">
                    {tName(c.farmerName)} <span className="text-slate-400">{c.contourNumber} · {tData(c.massif)}</span>
                  </div>
                  <Changes c={c} />
                  {c.note && <div>{t('Izoh')}: {tData(c.note)}</div>}
                  <div className="text-xs text-slate-400 tabular-nums">
                    {tName(c.operatorName)} · #{c.tabletId} · {formatUzTimestamp(new Date(c.createdAt))}
                  </div>
                </div>
                <div className="text-sm text-slate-300">
                  {t('Tasdiqlansa, sarf o‘zgaradi')}:{' '}
                  <strong className="tabular-nums text-sky-400">
                    ≈{delta > 0 ? '+' : ''}{formatM3(delta)} {t('m³')}
                  </strong>
                </div>
                {isAdmin ? (
                  <div className="flex gap-2">
                    <button type="button" disabled={busy === c.id} onClick={() => void decide(c, 'approved')} className={BTN_PRIMARY}>
                      <Check className="w-4 h-4" />
                      {t('Tasdiqlash')}
                    </button>
                    <button type="button" disabled={busy === c.id} onClick={() => void decide(c, 'rejected')} className={BTN}>
                      <X className="w-4 h-4 text-rose-400" />
                      {t('Rad etish')}
                    </button>
                  </div>
                ) : (
                  <Badge tone="amber">{t('Admin tasdiqlaydi')}</Badge>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <div className={`${CARD} overflow-hidden`}>
        <h3 className="p-4 text-sm font-semibold text-slate-100">{t('Tuzatishlar tarixi')} ({settled.length})</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-canvas text-xs text-slate-400">
              <tr>
                <th className={TH}>{t('Vaqti')}</th>
                <th className={TH}>{t('Fermer va hudud')}</th>
                <th className={TH}>{t('Nima o‘zgardi')}</th>
                <th className={TH}>{t('Xodim')}</th>
                <th className={TH}>{t('Holati')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-slate-300">
              {settled.slice(0, 50).map((c) => (
                <tr key={c.id}>
                  <td className="py-3 px-4 whitespace-nowrap tabular-nums">{formatUzTimestamp(new Date(c.createdAt))}</td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-100">{tName(c.farmerName)}</div>
                    <div className="text-xs text-slate-400">{c.contourNumber} · {tData(c.massif)}</div>
                  </td>
                  <td className="py-3 px-4">
                    <Changes c={c} />
                    {c.note && <div className="text-xs text-slate-400">{tData(c.note)}</div>}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">{tName(c.operatorName)}</td>
                  <td className="py-3 px-4">
                    <Badge tone={LOOK[c.status].tone}>{t(LOOK[c.status].label)}</Badge>
                    {c.decidedBy && <div className="mt-1 text-xs text-slate-400">{tName(c.decidedBy)}</div>}
                  </td>
                </tr>
              ))}
              {settled.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">{t('Hali tuzatish bo‘lmagan.')}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className={`${CARD} overflow-hidden`}>
        <h3 className="p-4 text-sm font-semibold text-slate-100">{t('Xabarlar')} ({messages.length})</h3>
        {messages.length === 0 && <p className="px-4 pb-6 text-sm text-slate-400">{t('Hozircha xabar yo‘q.')}</p>}
        <ul className="divide-y divide-line border-t border-line max-h-96 overflow-y-auto">
          {messages.map((n) => (
            <li key={n.id} className="px-4 py-3 text-sm">
              <div className="text-xs text-slate-400 tabular-nums">
                {tData(n.senderName)} → {n.targetTabletId} · {formatUzTimestamp(new Date(n.createdAt))}
              </div>
              <p className="text-slate-100 whitespace-pre-line">{n.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
