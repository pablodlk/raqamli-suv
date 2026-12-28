import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Award,
  BatteryWarning,
  KeyRound,
  MapPin,
  Plus,
  Send,
  ShieldBan,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { PAXTACHI_MASSIFS } from '../lib/crops';
import { recordAuditLog, saveDocRecord } from '../lib/dataOps';
import { formatM3, formatCurrency, formatUzTimestamp, localDateIso } from '../lib/geo';
import {
  createManagedAccount,
  deleteManagedAccount,
  fetchManagedAccounts,
  sendTelegramAlert,
  updateManagedAccount,
} from '../lib/serverSync';
import type { ManagedAccount, UserProfile, UserRole } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';

interface TabletsViewProps {
  data: WorkspaceData;
  globalSearch: string;
}

export function TabletsView({ data, globalSearch }: TabletsViewProps) {
  const { profile, isAdmin, isDispatcherOrAdmin, isLocalSession } = useAuth();
  const [filter, setFilter] = useState<'all' | 'online' | 'low'>('all');
  const [msgTarget, setMsgTarget] = useState<UserProfile | null>(null);
  const [farmersTarget, setFarmersTarget] = useState<UserProfile | null>(null);
  const [msgBody, setMsgBody] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  // Managed operator accounts (server-side scrypt auth)
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [addingAccount, setAddingAccount] = useState(false);
  const [accName, setAccName] = useState('');
  const [accLogin, setAccLogin] = useState('');
  const [accPassword, setAccPassword] = useState('');
  const [accTabletId, setAccTabletId] = useState('');
  const [accMassif, setAccMassif] = useState(PAXTACHI_MASSIFS[0]);
  const [accRole, setAccRole] = useState<UserRole>('operator');
  const [accError, setAccError] = useState<string | null>(null);
  const [accSaving, setAccSaving] = useState(false);
  const [resetTarget, setResetTarget] = useState<ManagedAccount | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const loadAccounts = useCallback(async () => {
    if (!isLocalSession || !isDispatcherOrAdmin) return;
    const rows = await fetchManagedAccounts();
    setAccounts(rows);
  }, [isLocalSession, isDispatcherOrAdmin]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const filtered = data.operators.filter((op) => {
    if (filter === 'online' && op.isOnline === false) return false;
    if (filter === 'low' && (op.batteryPercent ?? 100) > 20) return false;
    const q = globalSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      op.displayName.toLowerCase().includes(q) ||
      op.tabletId.toLowerCase().includes(q) ||
      op.assignedMassif.toLowerCase().includes(q)
    );
  });

  const avgBattery =
    data.operators.length > 0
      ? Math.round(
          data.operators.reduce((s, o) => s + (o.batteryPercent ?? 0), 0) /
            Math.max(1, data.operators.filter((o) => o.batteryPercent !== undefined).length)
        )
      : 0;

  const kpiRows = useMemo(() => {
    const month = localDateIso().slice(0, 7);
    return data.operators
      .map((op) => {
        const opFarmers = data.farmers.filter(
          (f) => f.assignedOperatorUid === op.uid || f.assignedTabletId === op.tabletId
        );
        const opActions = data.waterActions.filter(
          (a) =>
            (a.operatorUid === op.uid || a.tabletId === op.tabletId) &&
            localDateIso(new Date(a.createdAt)).startsWith(month)
        );
        const withPhoto = opActions.filter((a) => a.hasPhoto).length;
        const fraudCount = opActions.filter((a) => a.antiFraudFlag !== 'verified').length;
        const photoPct = opActions.length > 0 ? Math.round((withPhoto / opActions.length) * 100) : 0;
        const score = Math.max(
          0,
          Math.min(100, Math.round(photoPct * 0.6 + Math.min(opActions.length, 20) * 2 - fraudCount * 10))
        );
        return {
          op,
          farmersCount: opFarmers.length || op.assignedFarmersCount || 0,
          actionsCount: opActions.length,
          photoPct,
          fraudCount,
          score,
          bonus: score >= 70 ? Math.round(((data.settings.kpiBonusSum ?? 0) * score) / 100) : 0,
        };
      })
      .sort((a, b) => b.score - a.score);
  }, [data.operators, data.farmers, data.waterActions, data.settings.kpiBonusSum]);

  const sendNotification = async (
    target: UserProfile,
    kind: 'message' | 'battery_reminder',
    body: string
  ) => {
    if (!profile || !body.trim()) return;
    const id = `ntf_${Date.now()}`;
    await saveDocRecord(isLocalSession, 'notifications', id, {
      targetUid: target.uid,
      targetTabletId: target.tabletId,
      senderUid: profile.uid,
      senderName: profile.displayName,
      kind,
      body: body.trim(),
      read: false,
      createdAt: new Date().toISOString(),
    });
    if (
      kind === 'battery_reminder' &&
      data.settings.telegramEnabled &&
      data.settings.notifyLowBattery !== false
    ) {
      void sendTelegramAlert(
        `🔋 Quvvat ogohlantirishi: ${target.displayName} (#${target.tabletId})\n${body.trim()}`,
        data.settings.telegramGroupId
      );
    }
    await recordAuditLog(
      isLocalSession,
      profile,
      kind === 'battery_reminder' ? 'QUVVAT_ESLATMA' : 'XABAR',
      target.tabletId,
      `${target.displayName}: ${body.trim().slice(0, 80)}`
    );
    setNotice(`${target.displayName} (#${target.tabletId}) ga xabar yuborildi.`);
    setMsgTarget(null);
    setMsgBody('');
  };

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    setAccError(null);
    setAccSaving(true);
    try {
      const res = await createManagedAccount({
        displayName: accName.trim(),
        login: accLogin.trim(),
        password: accPassword,
        tabletId: accTabletId.trim(),
        assignedMassif: accMassif,
        role: accRole,
      });
      if (res.error) {
        setAccError(res.error);
        return;
      }
      setNotice(`Yangi xodim "${accName.trim()}" (${accLogin.trim()}) yaratildi.`);
      setAddingAccount(false);
      setAccName('');
      setAccLogin('');
      setAccPassword('');
      setAccTabletId('');
      await loadAccounts();
    } finally {
      setAccSaving(false);
    }
  };

  const toggleAccountDisabled = async (acc: ManagedAccount) => {
    const res = await updateManagedAccount(acc.id, { disabled: !acc.disabled });
    if (res.error) {
      setNotice(res.error);
      return;
    }
    setNotice(
      acc.disabled
        ? `${acc.displayName} hisobi qayta yoqildi.`
        : `${acc.displayName} hisobi vaqtincha bloklandi.`
    );
    await loadAccounts();
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget || newPassword.length < 6) return;
    const res = await updateManagedAccount(resetTarget.id, { password: newPassword });
    if (res.error) {
      setAccError(res.error);
      return;
    }
    setNotice(`${resetTarget.displayName} paroli yangilandi.`);
    setResetTarget(null);
    setNewPassword('');
    setAccError(null);
  };

  const resetDevice = async (acc: ManagedAccount) => {
    const res = await updateManagedAccount(acc.id, { resetDevice: true });
    setNotice(res.error || `${acc.displayName}: keyingi kirgan planshet hisobga bog‘lanadi.`);
    await loadAccounts();
  };

  const handleDeleteAccount = async (acc: ManagedAccount) => {
    const res = await deleteManagedAccount(acc.id);
    if (!res.ok) {
      setNotice(res.error || 'O‘chirib bo‘lmadi.');
      return;
    }
    setNotice(`${acc.displayName} hisobi o‘chirildi.`);
    await loadAccounts();
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Jami planshetlar</div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">{data.operators.length}</div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Onlayn</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1">
            {data.operators.filter((o) => o.isOnline !== false).length}
          </div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">O‘rtacha batareya</div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">{data.operators.some((o) => o.batteryPercent !== undefined) ? `${avgBattery}%` : '—'}</div>
        </div>
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Foto-isbotlar</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-sky-400 mt-1">
            {data.photoProofs.length}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {[
            { id: 'all', label: 'Barchasi' },
            { id: 'online', label: 'Onlayn' },
            { id: 'low', label: 'Batareyasi past' },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setFilter(btn.id as 'all' | 'online' | 'low')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                filter === btn.id
                  ? 'bg-sky-500 text-slate-950 border-sky-500'
                  : 'bg-[#111827] text-slate-300 border-[#1E293B]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        {isAdmin && isLocalSession && (
          <button
            type="button"
            onClick={() => {
              setAccError(null);
              setAddingAccount(true);
            }}
            className="h-9 px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Yangi xodim logini
          </button>
        )}
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-300 flex justify-between items-center">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((op) => {
          const bat = op.batteryPercent;
          const isLow = bat !== undefined && bat <= 20;
          const opFarmers = data.farmers.filter(
            (f) => f.assignedOperatorUid === op.uid || f.assignedTabletId === op.tabletId
          );
          const opAreaHa = opFarmers.reduce((sum, f) => sum + (f.areaHa || 0), 0);
          return (
            <div
              key={op.id}
              className={`bg-[#111827] border rounded-xl p-4 space-y-3 ${
                isLow ? 'border-amber-500/50' : 'border-[#1E293B]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-base font-semibold text-slate-100">{op.displayName}</div>
                  <div className="text-xs font-mono text-sky-400">#{op.tabletId}</div>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    isLow ? 'text-amber-400' : op.isOnline !== false ? 'text-emerald-400' : 'text-slate-500'
                  }`}
                >
                  {op.isOnline !== false ? 'ONLAYN' : 'OFLAYN'} · 🔋 {bat === undefined ? '—' : `${bat}%`}
                </span>
              </div>

              <div className="text-xs text-slate-400 space-y-1.5">
                <div>Hudud: <span className="text-slate-200">{op.assignedMassif}</span></div>
                <div className="flex items-center justify-between">
                  <span>
                    Fermerlar:{' '}
                    <span className="font-mono tabular-nums text-slate-100">
                      {opFarmers.length || op.assignedFarmersCount || 0} ta
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-sky-400">
                    {opAreaHa.toFixed(1)} ga
                  </span>
                </div>
                <div>
                  Oxirgi aloqa:{' '}
                  <span className="text-slate-200">
                    {op.lastSyncAt ? formatUzTimestamp(new Date(op.lastSyncAt)) : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                    {op.lastLat !== undefined && op.lastLng !== undefined ? (
                      <a
                        href={`https://www.google.com/maps?q=${op.lastLat},${op.lastLng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-400 hover:text-sky-300"
                      >
                        Xaritada ko‘rish (±{op.gpsAccuracy ?? '?'}m)
                      </a>
                    ) : (
                      'GPS yo‘q'
                    )}
                    {op.networkType ? ` · ${op.networkType}` : ''}
                  </span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {op.todayActionsCount ?? 0} amal
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setFarmersTarget(op)}
                  className="h-9 rounded-lg bg-[#0B1120] border border-[#1E293B] hover:border-sky-500/40 text-xs text-slate-200 inline-flex items-center justify-center gap-1"
                >
                  <Users className="w-3.5 h-3.5 text-sky-400" />
                  Fermerlar
                </button>
                {isDispatcherOrAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => setMsgTarget(op)}
                      className="h-9 rounded-lg bg-[#0B1120] border border-[#1E293B] hover:border-sky-500/40 text-xs text-slate-200 inline-flex items-center justify-center gap-1"
                    >
                      <Send className="w-3.5 h-3.5 text-sky-400" />
                      Xabar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void sendNotification(
                          op,
                          'battery_reminder',
                          `Iltimos, #${op.tabletId} planshetini quvvatlang${bat === undefined ? '' : ` (joriy quvvat: ${bat}%)`}.`
                        )
                      }
                      className="h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 text-xs text-amber-300 inline-flex items-center justify-center gap-1"
                    >
                      <BatteryWarning className="w-3.5 h-3.5" />
                      Quvvat
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Operator KPI Ranking Table */}
      {kpiRows.length > 0 && (
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E293B] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">Xodimlar KPI va intizom reytingi</h3>
            </div>
            <span className="text-xs text-slate-500">Joriy oy · foto-isbot va GPS tekshiruvi asosida</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-400 border-b border-[#1E293B] text-left">
                  <th className="py-2.5 px-4 font-medium">Xodim</th>
                  <th className="py-2.5 px-4 font-medium text-right">Fermerlar</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amallar</th>
                  <th className="py-2.5 px-4 font-medium text-right">Foto-isbot</th>
                  <th className="py-2.5 px-4 font-medium text-right">Ogohlantirish</th>
                  <th className="py-2.5 px-4 font-medium text-right">KPI ball</th>
                  <th className="py-2.5 px-4 font-medium text-right">Bonus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {kpiRows.map((row, idx) => (
                  <tr key={row.op.id} className="hover:bg-[#172033]/40">
                    <td className="py-3 px-4">
                      <span className="font-mono text-xs text-slate-500 mr-2">{idx + 1}.</span>
                      <span className="font-medium text-slate-100">{row.op.displayName}</span>
                      <span className="ml-2 text-xs font-mono text-slate-500">#{row.op.tabletId}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-300">
                      {row.farmersCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-200">
                      {row.actionsCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-emerald-400">
                      {row.photoPct}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                      <span className={row.fraudCount > 0 ? 'text-amber-400' : 'text-slate-500'}>
                        {row.fraudCount}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      <span
                        className={
                          row.score >= 85
                            ? 'text-emerald-400'
                            : row.score >= 65
                              ? 'text-sky-400'
                              : 'text-amber-400'
                        }
                      >
                        {row.score}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-200">
                      {row.bonus > 0 ? formatCurrency(row.bonus) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Managed Server Login Accounts */}
      {isAdmin && isLocalSession && (
        <div className="bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Xodimlar login/parol hisoblari</h3>
              <p className="text-xs text-slate-400">
                Yaratilgan har bir xodim o‘z login/paroli bilan kirib, umumiy baza orqali real vaqtda ishlaydi.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400">{accounts.length} ta hisob</span>
          </div>
          {accounts.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Qo‘shimcha xodim hisoblari hali yaratilmagan. Yuqoridagi “Yangi xodim logini” tugmasini bosing.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-400 border-b border-[#1E293B] text-left">
                    <th className="py-2.5 px-4 font-medium">Xodim</th>
                    <th className="py-2.5 px-4 font-medium">Login</th>
                    <th className="py-2.5 px-4 font-medium">Planshet / Hudud</th>
                    <th className="py-2.5 px-4 font-medium">Rol</th>
                    <th className="py-2.5 px-4 font-medium">Holat</th>
                    <th className="py-2.5 px-4 font-medium text-right">Amal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B]">
                  {accounts.map((acc) => (
                    <tr key={acc.id} className="hover:bg-[#172033]/40">
                      <td className="py-3 px-4 font-medium text-slate-100">{acc.displayName}</td>
                      <td className="py-3 px-4 font-mono text-sky-400">{acc.login}</td>
                      <td className="py-3 px-4 text-xs text-slate-300">
                        #{acc.tabletId} · {acc.assignedMassif}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-300">
                        {acc.role === 'admin' ? 'Admin' : acc.role === 'dispatcher' ? 'Dispetcher' : 'Suvchi'}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span className={acc.disabled ? 'text-rose-400' : 'text-emerald-400'}>
                          {acc.disabled ? 'Bloklangan' : 'Faol'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {acc.deviceBound && (
                            <button
                              type="button"
                              onClick={() => void resetDevice(acc)}
                              className="h-8 px-2.5 rounded-lg bg-[#0B1120] border border-[#1E293B] text-xs text-slate-200 hover:border-sky-500/40"
                            >
                              Qurilmani uzish
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(acc);
                              setNewPassword('');
                              setAccError(null);
                            }}
                            className="h-8 px-2.5 rounded-lg bg-[#0B1120] border border-[#1E293B] text-xs text-slate-200 hover:border-sky-500/40 inline-flex items-center gap-1"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                            Parol
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleAccountDisabled(acc)}
                            className="h-8 px-2.5 rounded-lg bg-[#0B1120] border border-[#1E293B] text-xs text-slate-200 hover:border-amber-500/40 inline-flex items-center gap-1"
                          >
                            {acc.disabled ? (
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <ShieldBan className="w-3.5 h-3.5 text-amber-400" />
                            )}
                            {acc.disabled ? 'Yoqish' : 'Blok'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAccount(acc)}
                            className="h-8 w-8 rounded-lg bg-[#0B1120] border border-[#1E293B] text-slate-400 hover:text-rose-400 inline-flex items-center justify-center"
                            aria-label="O‘chirish"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {farmersTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#111827] border border-[#1E293B] rounded-xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-5 py-3.5 border-b border-[#1E293B] flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-sm text-slate-100">
                  {farmersTarget.displayName} (#{farmersTarget.tabletId})
                </h3>
                <div className="text-xs text-slate-400">Biriktirilgan fermerlar va maydonlar</div>
              </div>
              <button type="button" onClick={() => setFarmersTarget(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#1E293B] px-5">
              {data.farmers
                .filter(
                  (f) =>
                    f.assignedOperatorUid === farmersTarget.uid ||
                    f.assignedTabletId === farmersTarget.tabletId
                )
                .map((f) => (
                  <div key={f.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-100 truncate">{f.name}</div>
                      <div className="text-xs text-slate-400 truncate">
                        {f.farmName} · {f.contourNumber} · {f.cropType}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0 text-xs">
                      <div className="text-sky-400 font-semibold">{f.areaHa} ga</div>
                      <div className="text-slate-500">{formatM3(f.usedM3)} m³</div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {msgTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm text-slate-100">
                {msgTarget.displayName} (#{msgTarget.tabletId})
              </h3>
              <button type="button" onClick={() => setMsgTarget(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <textarea
              rows={3}
              value={msgBody}
              onChange={(e) => setMsgBody(e.target.value)}
              placeholder="Topshiriq yoki xabar matni..."
              className="w-full p-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100 focus:outline-none focus:border-sky-500"
            />
            <button
              type="button"
              onClick={() => void sendNotification(msgTarget, 'message', msgBody)}
              className="w-full h-10 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm"
            >
              Yuborish
            </button>
          </div>
        </div>
      )}

      {addingAccount && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAccount}
            className="w-full max-w-md bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-100">Yangi xodim login/paroli</h3>
              <button type="button" onClick={() => setAddingAccount(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            {accError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {accError}
              </div>
            )}
            <input
              required
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              placeholder="F.I.Sh. (masalan: Bekzod Aliyev)"
              className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                required
                minLength={3}
                value={accLogin}
                onChange={(e) => setAccLogin(e.target.value)}
                placeholder="Login (bekzod#2)"
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
              />
              <input
                required
                minLength={6}
                type="password"
                value={accPassword}
                onChange={(e) => setAccPassword(e.target.value)}
                placeholder="Parol (kamida 6)"
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                required
                value={accTabletId}
                onChange={(e) => setAccTabletId(e.target.value)}
                placeholder="Planshet ID (Planshet-02)"
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
              />
              <select
                value={accRole}
                onChange={(e) => setAccRole(e.target.value as UserRole)}
                className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
              >
                <option value="operator">Dala xodimi (suvchi)</option>
                <option value="dispatcher">Dispetcher</option>
              </select>
            </div>
            <select
              value={accMassif}
              onChange={(e) => setAccMassif(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
            >
              {PAXTACHI_MASSIFS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={accSaving}
              className="w-full h-10 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm"
            >
              {accSaving ? 'Saqlanmoqda...' : 'Hisob yaratish'}
            </button>
          </form>
        </div>
      )}

      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-sm bg-[#111827] border border-[#1E293B] rounded-xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                Yangi parol: {resetTarget.displayName}
              </h3>
              <button type="button" onClick={() => setResetTarget(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            {accError && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {accError}
              </div>
            )}
            <input
              required
              minLength={6}
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Yangi parol (kamida 6 belgi)"
              className="w-full h-10 px-3 rounded-lg bg-[#0B1120] border border-[#1E293B] text-sm text-slate-100"
            />
            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm"
            >
              Parolni yangilash
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
