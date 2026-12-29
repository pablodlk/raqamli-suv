import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { History, Save, Search, Send } from 'lucide-react';
import { recordAuditLog, saveDocRecord } from '../lib/dataOps';
import { formatUzTimestamp } from '../lib/geo';
import { sendTelegramAlert } from '../lib/serverSync';
import type { SystemSettings } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { DEFAULT_LOSS_NORM } from '../lib/balance';
import { t, tData, tName } from '../lib/i18n';
import { useAuth } from './AuthProvider';
import { BackupPanel } from './BackupPanel';
import { BTN, BTN_PRIMARY, CARD, FIELD, Notice, SectionHead, Segments } from './ui';

interface SettingsViewProps {
  data: WorkspaceData;
}

export function SettingsView({ data }: SettingsViewProps) {
  const { profile, isAdmin, isLocalSession } = useAuth();
  const [form, setForm] = useState<SystemSettings>(data.settings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [tgStatus, setTgStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingTg, setTestingTg] = useState(false);
  const [tab, setTab] = useState<'rules' | 'backup' | 'log'>('rules');
  const [logSearch, setLogSearch] = useState('');

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return (data.auditLogs ?? []).filter((l) => {
      if (!q) return true;
      return (
        l.actorName.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.target.toLowerCase().includes(q)
      );
    });
  }, [data.auditLogs, logSearch]);

  useEffect(() => {
    setForm(data.settings);
    // Every sync creates a new settings object; reset the form only when settings really
    // changed, otherwise unsaved edits are lost whenever a tablet sends something.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.settings.updatedAt]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin) return;
    setSaving(true);
    setSaved(false);
    const payload: SystemSettings = {
      ...form,
      updatedBy: profile.displayName,
      updatedAt: new Date().toISOString(),
    };
    try {
      await saveDocRecord(isLocalSession, 'settings', 'config', payload as unknown as Record<string, unknown>);
      await recordAuditLog(
        isLocalSession,
        profile,
        'SOZLAMALAR',
        'settings/config',
        `Ish vaqti: ${payload.workHoursEnabled ? 'Ha' : 'Yo‘q'}, Telegram: ${payload.telegramEnabled ? 'Ha' : 'Yo‘q'}`
      );
      await data.reloadSettingsAndLogs();
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    setTestingTg(true);
    setTgStatus(null);
    try {
      const res = await sendTelegramAlert(
        `✅ Paxtachi Suv Ta’minoti tizimidan sinov xabari (${profile?.displayName ?? 'Admin'}).`,
        form.telegramGroupId?.trim()
      );
      setTgStatus({ ok: res.ok, text: res.message });
    } finally {
      setTestingTg(false);
    }
  };

  const Toggle = ({
    label,
    checked,
    onChange,
  }: {
    label: string;
    checked: boolean;
    onChange: (v: boolean) => void;
  }) => (
    <label className="relative flex items-center justify-between gap-3 py-2.5 text-sm text-slate-200 cursor-pointer">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        disabled={!isAdmin}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span
        aria-hidden
        className="relative w-10 h-[22px] shrink-0 rounded-full bg-slate-500 peer-checked:bg-emerald-500 peer-disabled:opacity-50 peer-focus-visible:ring-2 peer-focus-visible:ring-sky-500 transition-colors after:content-[''] after:absolute after:top-[3px] after:left-[3px] after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-[18px]"
      />
    </label>
  );

  return (
    <form onSubmit={handleSave} className="max-w-[1840px] mx-auto space-y-5">
      <SectionHead title={t('Tizim sozlamalari')} note={t('Dala nazorati, ogohlantirishlar va zaxira nusxa')}>
        {isAdmin && (
          <button type="submit" disabled={saving} className={BTN_PRIMARY}>
            <Save className="w-4 h-4" />
            {saving ? t('Saqlanmoqda...') : t('Saqlash')}
          </button>
        )}
      </SectionHead>

      {saved && <Notice text={t('Sozlamalar barcha qurilmalar uchun saqlandi.')} onClose={() => setSaved(false)} />}

      <Segments
        value={tab}
        onChange={setTab}
        items={[
          { id: 'rules', label: t('Nazorat va ogohlantirish') },
          ...(isAdmin && isLocalSession ? [{ id: 'backup' as const, label: t('Zaxira nusxa') }] : []),
          { id: 'log', label: t('O‘zgarishlar jurnali'), count: data.auditLogs?.length ?? 0 },
        ]}
      />

      {tab === 'rules' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
        <div className={`${CARD} p-5 space-y-4`}>
          <div className="text-sm font-semibold text-slate-100">{t('Dala nazorati va limitlar')}</div>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">{t('Dala yoki suv ochish joyidan ruxsat etilgan masofa (metr)')}</span>
              <input
                type="number"
                disabled={!isAdmin}
                value={form.geofenceMaxMeters}
                onChange={(e) => setForm({ ...form, geofenceMaxMeters: Number(e.target.value) || 500 })}
                className={FIELD}
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">{t('Suv balansida ruxsat etilgan farq (%)')}</span>
            <input
              type="number"
              min={1}
              max={100}
              disabled={!isAdmin}
              value={form.lossNormPercent ?? DEFAULT_LOSS_NORM}
              onChange={(e) => setForm({ ...form, lossNormPercent: Math.min(100, Math.max(0, Number(e.target.value))) || DEFAULT_LOSS_NORM })}
              className={FIELD}
            />
            <span className="block text-xs text-slate-400">{t('Farq bundan oshsa, dispetcherga ogohlantirish chiqadi')}</span>
          </label>
          <div className="divide-y divide-line border-t border-line">
          <Toggle
            label={t('Limit 90% dan oshganda ogohlantirish')}
            checked={form.notifyLimit90 !== false}
            onChange={(v) => setForm({ ...form, notifyLimit90: v })}
          />
          <Toggle
            label={t('Oflayn sinxronlash')}
            checked={form.offlineSyncEnabled}
            onChange={(v) => setForm({ ...form, offlineSyncEnabled: v })}
          />
          <Toggle
            label={t('Ish vaqti cheklovi (06:00–21:00)')}
            checked={form.workHoursEnabled}
            onChange={(v) => setForm({ ...form, workHoursEnabled: v })}
          />
          </div>
        </div>

        <div className={`${CARD} p-5 space-y-1 divide-y divide-line`}>
          <div className="pb-2 text-sm font-semibold text-slate-100">{t('Xavfsizlik va kamera')}</div>
          <Toggle
            label={t('Galereyadan rasm yuklashni bloklash')}
            checked={form.blockGallery}
            onChange={(v) => setForm({ ...form, blockGallery: v })}
          />
          <Toggle
            label={t('Majburiy GPS (joylashuvsiz amalni bloklash)')}
            checked={form.requireGpsStamp}
            onChange={(v) => setForm({ ...form, requireGpsStamp: v })}
          />
          <Toggle
            label={t('Qurilma ID bog‘lanishi')}
            checked={form.deviceBindingEnabled}
            onChange={(v) => setForm({ ...form, deviceBindingEnabled: v })}
          />
        </div>

      {/* Telegram Bot Alerts */}
      <div className={`${CARD} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-slate-100">{t('Telegram ogohlantirish boti')}</div>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('Bot tokeni xavfsizlik uchun serverda saqlanadi. Bu yerda faqat guruh ID va voqealarni belgilang.')}
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              disabled={testingTg || !form.telegramGroupId?.trim()}
              onClick={() => void handleTestTelegram()}
              className={BTN}
            >
              <Send className="w-3.5 h-3.5" />
              {testingTg ? t('Yuborilmoqda...') : t('Sinov xabari')}
            </button>
          )}
        </div>

        <label className="block space-y-1 text-sm max-w-md">
          <span className="text-xs text-slate-400">{t('Telegram guruh yoki Chat ID')}</span>
          <input
            type="text"
            disabled={!isAdmin}
            value={form.telegramGroupId ?? ''}
            onChange={(e) => setForm({ ...form, telegramGroupId: e.target.value })}
            placeholder="-1001234567890"
            className={FIELD}
          />
        </label>

        {tgStatus && (
          <div
            className={`p-3 rounded-lg border text-xs ${
              tgStatus.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
            }`}
          >
            {tData(tgStatus.text)}
          </div>
        )}

        <div className="divide-y divide-line">
          <Toggle
            label={t('Telegram xabarnomalarini yoqish')}
            checked={Boolean(form.telegramEnabled)}
            onChange={(v) => setForm({ ...form, telegramEnabled: v })}
          />
          <Toggle
            label={t('Avariya va suv to‘xtashi haqida xabar')}
            checked={form.notifyOutage !== false}
            onChange={(v) => setForm({ ...form, notifyOutage: v })}
          />
          <Toggle
            label={t('Planshet batareyasi 15% dan tushganda xabar')}
            checked={form.notifyLowBattery !== false}
            onChange={(v) => setForm({ ...form, notifyLowBattery: v })}
          />
          <Toggle
            label={t('Yangi foto-isbot / GPS chetga chiqish haqida xabar')}
            checked={Boolean(form.notifyNewPhoto)}
            onChange={(v) => setForm({ ...form, notifyNewPhoto: v })}
          />
          <Toggle
            label={t('Fermerning o‘ziga suv ochilishi/yopilishi haqida xabar')}
            checked={form.notifyFarmers !== false}
            onChange={(v) => setForm({ ...form, notifyFarmers: v })}
          />
          <Toggle
            label={t('Kunlik hisobotni guruhga yuborish')}
            checked={Boolean(form.reportDaily)}
            onChange={(v) => setForm({ ...form, reportDaily: v })}
          />
          <Toggle
            label={t('Haftalik hisobotni guruhga yuborish (yakshanba)')}
            checked={Boolean(form.reportWeekly)}
            onChange={(v) => setForm({ ...form, reportWeekly: v })}
          />
          <label className="flex items-center justify-between py-2.5 text-sm text-slate-200">
            <span>{t('Hisobot vaqti (Toshkent)')}</span>
            <input
              type="time"
              disabled={!isAdmin}
              value={form.reportTime ?? '20:00'}
              onChange={(e) => setForm({ ...form, reportTime: e.target.value || '20:00' })}
              className="h-9 px-2 rounded-lg bg-canvas border border-line text-slate-100"
            />
          </label>
        </div>
      </div>

      </div>
      )}

      {tab === 'backup' && isAdmin && isLocalSession && <BackupPanel data={data} />}

      {tab === 'log' && (
      <div className={`${CARD} overflow-hidden`}>
        <div className="px-5 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-sky-400" />
            <span className="text-sm font-semibold text-slate-100">{t('O‘zgarishlar jurnali')}</span>
            <span className="text-xs text-slate-500">{filteredLogs.length}</span>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder={t('Xodim yoki amal...')}
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-canvas border border-line text-xs text-slate-100 placeholder:text-slate-500"
            />
          </div>
        </div>
        <div className="max-h-[65vh] overflow-y-auto divide-y divide-line">
          {filteredLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {t('Hozircha yozuv yo‘q. Sozlama yoki avariya o‘zgarganda shu yerda ko‘rinadi.')}
            </div>
          ) : (
            filteredLogs.map((log) => (
              <div key={log.id} className="px-5 py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-slate-100">
                    <span className="font-semibold text-sky-300">{tName(log.actorName)}</span>
                    <span className="text-slate-500 mx-1.5">·</span>
                    <span className="text-[11px] text-slate-400">{tData(log.action.replace(/_/g, ' '))}</span>
                  </div>
                  <div className="text-slate-300">{tData(log.summary)}</div>
                </div>
                <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                  {formatUzTimestamp(new Date(log.createdAt))}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
      )}

      {data.settings.updatedBy && (
        <p className="text-xs text-slate-400">
          {t('Oxirgi marta yangilangan')}: {formatUzTimestamp(new Date(data.settings.updatedAt))} · {tName(data.settings.updatedBy)}
        </p>
      )}
    </form>
  );
}
