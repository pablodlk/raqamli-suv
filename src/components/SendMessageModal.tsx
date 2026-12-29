import { useState, type FormEvent } from 'react';
import { Loader2, Send, X } from 'lucide-react';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { recordAuditLog, saveDocRecord } from '../lib/dataOps';
import { tabletTag } from '../lib/fieldText';
import { t, tData, tName } from '../lib/i18n';
import { sendTelegramAlert } from '../lib/serverSync';
import { useAuth } from './AuthProvider';

const ALL = 'all';
const TELEGRAM = 'telegram';

interface SendMessageModalProps {
  data: WorkspaceData;
  /** Operator uid chosen beforehand; all tablets when left out. */
  initialTarget?: string;
  onClose: () => void;
}

/** A task for one tablet or all of them, or a message to the Telegram group. */
export function SendMessageModal({ data, initialTarget = ALL, onClose }: SendMessageModalProps) {
  const { profile, isLocalSession } = useAuth();
  const [target, setTarget] = useState(initialTarget);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const operators = data.operators.filter((o) => o.role === 'operator' && o.tabletId);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!profile || !text) return;
    setSending(true);
    setResult(null);
    try {
      if (target === TELEGRAM) {
        const res = await sendTelegramAlert(`📢 ${profile.displayName}:\n${text}`, data.settings.telegramGroupId);
        setResult({ ok: res.ok, text: tData(res.message) });
        if (!res.ok) return;
      } else {
        // One record per tablet, so one operator reading it does not mark it read for the others
        const targets = operators.filter((o) => target === ALL || o.uid === target);
        if (targets.length === 0) {
          setResult({ ok: false, text: t('Planshetli xodim yo‘q.') });
          return;
        }
        const now = Date.now();
        for (const [i, op] of targets.entries()) {
          await saveDocRecord(isLocalSession, 'notifications', `ntf_${now}_${i}`, {
            targetUid: op.uid,
            targetTabletId: op.tabletId,
            senderUid: profile.uid,
            senderName: profile.displayName,
            kind: 'task',
            body: text,
            read: false,
            createdAt: new Date(now).toISOString(),
          });
        }
        setResult({
          ok: true,
          text: navigator.onLine
            ? t('Topshiriq {n} ta planshetga yuborildi.', { n: targets.length })
            : t('Internet yo‘q: topshiriq saqlandi, aloqa kelgach yuboriladi.'),
        });
      }
      setBody('');
      await recordAuditLog(isLocalSession, profile, 'XABAR', target, text.slice(0, 80));
    } catch (err) {
      setResult({ ok: false, text: tData(err instanceof Error ? err.message : 'Saqlashda xatolik') });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={t('Yangi topshiriq')}
        onSubmit={send}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-surface border border-line rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-100">{t('Yangi topshiriq')}</h3>
          <button type="button" onClick={onClose} aria-label={t('Yopish')} className="p-1 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>
        <label className="block space-y-1.5 text-xs text-slate-400">
          <span>{t('Kimga')}</span>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="w-full h-10 px-3 rounded-lg bg-canvas border border-line text-sm text-slate-100"
          >
            <option value={ALL}>{t('Barcha planshetlar ({n} ta)', { n: operators.length })}</option>
            {operators.map((o) => (
              <option key={o.uid} value={o.uid}>
                {tName(o.displayName)}{tabletTag(o.tabletId)}
              </option>
            ))}
            <option value={TELEGRAM}>{t('Telegram guruhi')}</option>
          </select>
        </label>
        <label className="block space-y-1.5 text-xs text-slate-400">
          <span>{t('Matn')}</span>
          <textarea
            required
            autoFocus
            rows={4}
            maxLength={500}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full p-3 rounded-lg bg-canvas border border-line text-sm text-slate-100"
          />
        </label>
        {result && (
          <div role="status" className={`text-sm ${result.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
            {result.text}
          </div>
        )}
        <button
          type="submit"
          disabled={sending || !body.trim()}
          className="w-full h-10 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          {t('Yuborish')}
        </button>
      </form>
    </div>
  );
}
