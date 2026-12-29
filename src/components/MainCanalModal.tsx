import { useState, type FormEvent } from 'react';
import { MAX_FLOW_LPS, postStatus, type PlaceBalance } from '../lib/balance';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { patchDocRecord, recordAuditLog } from '../lib/dataOps';
import { formatLps } from '../lib/geo';
import { t, tData } from '../lib/i18n';
import { useAuth } from './AuthProvider';
import { BTN, BTN_PRIMARY, FIELD, Modal } from './ui';

/** Water arriving in the main canal: the one reading the administrator enters. */
export function MainCanalModal({ data, balance, onClose }: { data: WorkspaceData; balance: PlaceBalance; onClose: () => void }) {
  const { profile, isAdmin, isLocalSession } = useAuth();
  const { post } = balance;
  const [flow, setFlow] = useState(post.flowRateLps > 0 ? String(post.flowRateLps) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const value = flow.trim() === '' ? NaN : Number(flow.replace(',', '.'));
  const valid = value >= 0 && value <= MAX_FLOW_LPS;
  const givenOut = balance.nextLps + balance.population;
  const taking = data.hydroposts.filter((h) => h.canalNo && h.flowRateLps > 0).length;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSaving(true);
    const now = new Date().toISOString();
    try {
      await patchDocRecord(isLocalSession, 'hydroposts', post.id, {
        flowRateLps: value,
        status: postStatus(value, post.maxFlowRateLps),
        measuredAt: now,
        measuredBy: profile?.displayName ?? '',
        demo: false,
        updatedAt: now,
      });
      await recordAuditLog(isLocalSession, profile, 'BOSH_KANAL', `hydroposts/${post.id}`, `Bosh kanal: ${post.flowRateLps} → ${value} l/s`);
      onClose();
    } catch (err) {
      setError(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
      setSaving(false);
    }
  };

  return (
    <Modal title={t('Bosh kanal')} note={tData(post.name)} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <label className="block space-y-1 text-xs text-slate-400">
          <span>{t('Bosh kanalga kelayotgan suv, l/s')}</span>
          <input autoFocus inputMode="decimal" disabled={!isAdmin} value={flow} onChange={(e) => setFlow(e.target.value)} className={FIELD} />
        </label>
        <p className="text-sm text-slate-300">
          {t('{n} ta kanalga {lps} l/s berilgan', { n: taking, lps: formatLps(givenOut) })}
          {valid && (
            <>
              {' · '}
              <strong className={value < givenOut ? 'text-rose-400' : 'text-slate-50'}>
                {t('qoladi: {n} l/s', { n: formatLps(Math.round((value - givenOut) * 10) / 10) })}
              </strong>
            </>
          )}
        </p>
        {error && <p className="text-xs text-rose-400">{error}</p>}
        {isAdmin ? (
          <div className="flex gap-2">
            <button type="submit" disabled={!valid || saving} className={BTN_PRIMARY}>{saving ? t('Saqlanmoqda...') : t('Saqlash')}</button>
            <button type="button" onClick={onClose} className={BTN}>{t('Bekor qilish')}</button>
          </div>
        ) : (
          <p className="text-xs text-slate-400">{t('Bosh kanal suvini faqat administrator kiritadi.')}</p>
        )}
      </form>
    </Modal>
  );
}
