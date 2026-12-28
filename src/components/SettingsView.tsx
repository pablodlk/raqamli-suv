import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, History, Save, Search, Send } from 'lucide-react';
import { recordAuditLog, saveDocRecord } from '../lib/dataOps';
import { formatUzTimestamp } from '../lib/geo';
import { sendTelegramAlert } from '../lib/serverSync';
import type { SystemSettings } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';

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
    const overTariff = Math.round(form.baseTariff * form.overLimitMultiplier);
    const payload: SystemSettings = {
      ...form,
      overLimitTariff: overTariff,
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
        `Tarif: ${payload.baseTariff}/${payload.overLimitTariff} so‘m/m³, Ish vaqti: ${payload.workHoursEnabled ? 'Ha' : 'Yo‘q'}, Telegram: ${payload.telegramEnabled ? 'Ha' : 'Yo‘q'}`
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
    <label className="flex items-center justify-between py-2.5 text-sm text-slate-200 cursor-pointer">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        disabled={!isAdmin}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 accent-sky-500"
      />
    </label>
  );

  return (
    <form onSubmit={handleSave} className="max-w-5xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-100">Tizim sozlamalari</h2>
        {isAdmin && (
          <button
            type="submit"
            disabled={saving}
            className="h-10 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-1.5"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saqlanmoqda...' : 'Saqlash'}
          </button>
        )}
      </div>

      {saved && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          Sozlamalar barcha qurilmalar uchun saqlandi.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-4">
          <div className="text-sm font-semibold text-slate-100">Tariflar va limitlar</div>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Bazaviy tarif (so‘m/m³)</span>
              <input
                type="number"
                disabled={!isAdmin}
                value={form.baseTariff}
                onChange={(e) => setForm({ ...form, baseTariff: Number(e.target.value) || 450 })}
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100 font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Limitdan oshganda koeffitsiyent</span>
              <input
                type="number"
                step="0.1"
                disabled={!isAdmin}
                value={form.overLimitMultiplier}
                onChange={(e) => setForm({ ...form, overLimitMultiplier: Number(e.target.value) || 1.5 })}
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100 font-mono"
              />
            </label>
            <div className="text-xs text-slate-400">
              Oshirilgan tarif:{' '}
              <span className="font-mono text-sky-400 font-semibold">
                {Math.round(form.baseTariff * form.overLimitMultiplier)} so‘m/m³
              </span>
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Oylik KPI bonusi, eng yuqori summa (so‘m)</span>
              <input
                type="number"
                min={0}
                disabled={!isAdmin}
                value={form.kpiBonusSum ?? 0}
                onChange={(e) => setForm({ ...form, kpiBonusSum: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100 font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Geofence radiusi (metr)</span>
              <input
                type="number"
                disabled={!isAdmin}
                value={form.geofenceMaxMeters}
                onChange={(e) => setForm({ ...form, geofenceMaxMeters: Number(e.target.value) || 500 })}
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100 font-mono"
              />
            </label>
          </div>
        </div>

        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-1 divide-y divide-[#1E293B]">
          <div className="pb-2 text-sm font-semibold text-slate-100">Xavfsizlik va kamera</div>
          <Toggle
            label="Galereyadan rasm yuklashni bloklash"
            checked={form.blockGallery}
            onChange={(v) => setForm({ ...form, blockGallery: v })}
          />
          <Toggle
            label="Majburiy GPS (daladan uzoqda amalni bloklash)"
            checked={form.requireGpsStamp}
            onChange={(v) => setForm({ ...form, requireGpsStamp: v })}
          />
          <Toggle
            label="Oflayn sinxronlash"
            checked={form.offlineSyncEnabled}
            onChange={(v) => setForm({ ...form, offlineSyncEnabled: v })}
          />
          <Toggle
            label="Ish vaqti cheklovi (06:00–21:00)"
            checked={form.workHoursEnabled}
            onChange={(v) => setForm({ ...form, workHoursEnabled: v })}
          />
          <Toggle
            label="Qurilma ID bog‘lanishi"
            checked={form.deviceBindingEnabled}
            onChange={(v) => setForm({ ...form, deviceBindingEnabled: v })}
          />
        </div>
      </div>

      {/* Telegram Bot Alerts */}
      <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-slate-100">Telegram ogohlantirish boti</div>
            <p className="text-xs text-slate-400 mt-0.5">
              Bot tokeni xavfsizlik uchun serverda (TELEGRAM_BOT_TOKEN) saqlanadi; bu yerda faqat guruh/chat ID va voqealarni belgilang.
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              disabled={testingTg || !form.telegramGroupId?.trim()}
              onClick={() => void handleTestTelegram()}
              className="h-9 px-3.5 rounded-lg bg-[#0B1120] border border-[#1E293B] hover:border-sky-500/40 disabled:opacity-50 text-xs font-medium text-sky-300 inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {testingTg ? 'Yuborilmoqda...' : 'Sinov xabari'}
            </button>
          )}
        </div>

        <label className="block space-y-1 text-sm max-w-md">
          <span className="text-xs text-slate-400">Telegram guruh yoki Chat ID</span>
          <input
            type="text"
            disabled={!isAdmin}
            value={form.telegramGroupId ?? ''}
            onChange={(e) => setForm({ ...form, telegramGroupId: e.target.value })}
            placeholder="-1001234567890"
            className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100 font-mono"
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
            {tgStatus.text}
          </div>
        )}

        <div className="divide-y divide-[#1E293B]">
          <Toggle
            label="Telegram xabarnomalarini yoqish"
            checked={Boolean(form.telegramEnabled)}
            onChange={(v) => setForm({ ...form, telegramEnabled: v })}
          />
          <Toggle
            label="Avariya va suv to‘xtashi haqida xabar"
            checked={form.notifyOutage !== false}
            onChange={(v) => setForm({ ...form, notifyOutage: v })}
          />
          <Toggle
            label="Limit 90% dan oshganda ogohlantirish"
            checked={form.notifyLimit90 !== false}
            onChange={(v) => setForm({ ...form, notifyLimit90: v })}
          />
          <Toggle
            label="Planshet batareyasi 15% dan tushganda xabar"
            checked={form.notifyLowBattery !== false}
            onChange={(v) => setForm({ ...form, notifyLowBattery: v })}
          />
          <Toggle
            label="Yangi foto-isbot / GPS chetga chiqish haqida xabar"
            checked={Boolean(form.notifyNewPhoto)}
            onChange={(v) => setForm({ ...form, notifyNewPhoto: v })}
          />
          <Toggle
            label="Fermerning o‘ziga suv ochilishi/yopilishi haqida xabar"
            checked={form.notifyFarmers !== false}
            onChange={(v) => setForm({ ...form, notifyFarmers: v })}
          />
          <Toggle
            label="Kunlik hisobotni guruhga yuborish"
            checked={Boolean(form.reportDaily)}
            onChange={(v) => setForm({ ...form, reportDaily: v })}
          />
          <Toggle
            label="Haftalik hisobotni guruhga yuborish (yakshanba)"
            checked={Boolean(form.reportWeekly)}
            onChange={(v) => setForm({ ...form, reportWeekly: v })}
          />
          <label className="flex items-center justify-between py-2.5 text-sm text-slate-200">
            <span>Hisobot vaqti (Toshkent)</span>
            <input
              type="time"
              disabled={!isAdmin}
              value={form.reportTime ?? '20:00'}
              onChange={(e) => setForm({ ...form, reportTime: e.target.value || '20:00' })}
              className="h-9 px-2 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-100 font-mono"
            />
          </label>
        </div>
      </div>

      {/* Audit Log Panel */}
      <div className="bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-sky-400" />
            <span className="text-sm font-semibold text-slate-100">O‘zgarishlar jurnali (Audit)</span>
            <span className="text-xs font-mono text-slate-500">{filteredLogs.length}</span>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Xodim yoki amal..."
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-xs text-slate-100 placeholder:text-slate-500"
            />
          </div>
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-[#1E293B]">
          {filteredLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Hali jurnal yozuvlari mavjud emas. Sozlamalar, to‘lovlar yoki avariyalar o‘zgarganda bu yerda qayd etiladi.
            </div>
          ) : (
            filteredLogs.map((log) => (
              <div key={log.id} className="px-5 py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-slate-100">
                    <span className="font-semibold text-sky-300">{log.actorName}</span>
                    <span className="text-slate-500 mx-1.5">·</span>
                    <span className="font-mono text-[11px] text-slate-400">{log.action}</span>
                  </div>
                  <div className="text-slate-300">{log.summary}</div>
                </div>
                <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                  {formatUzTimestamp(new Date(log.createdAt))}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </form>
  );
}
