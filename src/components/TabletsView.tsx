import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Award,
  BatteryFull,
  BatteryWarning,
  Camera,
  Dices,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  KeyRound,
  MapPin,
  Phone,
  Plus,
  Send,
  ShieldBan,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Wifi,
} from 'lucide-react';
import { farmNameOf, haText, tabletTag, worksOn } from '../lib/fieldText';
import { PAXTACHI_MASSIFS } from '../lib/crops';
import { downloadCredentials } from '../lib/credentialsFile';
import { recordAuditLog, saveDocRecord } from '../lib/dataOps';
import { formatM3, formatUzTimestamp, localDateIso } from '../lib/geo';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import {
  createManagedAccount,
  createMissingAccounts,
  deleteManagedAccount,
  fetchCredentials,
  fetchManagedAccounts,
  importRegister,
  sendTelegramAlert,
  updateManagedAccount,
} from '../lib/serverSync';
import type { ManagedAccount, UserProfile, UserRole } from '../types';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { useAuth } from './AuthProvider';
import { canalRanges } from '../lib/canals';
import { newPassword as randomPassword } from '../lib/password';
import { currentChiefs } from './CanalChiefsCard';
import {
  Avatar,
  Badge,
  BTN,
  BTN_PRIMARY,
  CARD,
  FIELD,
  Meter,
  Modal,
  Notice,
  SectionHead,
  Segments,
  StatCard,
  TH,
} from './ui';

const ROLE: Record<UserRole, TextKey> = { admin: 'Administrator', dispatcher: 'Dispetcher', operator: 'Dala xodimi' };

/** Shown while it is typed: the administrator has to pass it on. */
function PasswordInput({ value, onChange, required = false }: { value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <span className="flex gap-2">
      <input
        required={required}
        minLength={6}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-label={t('Parol (kamida 6 belgi)')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${FIELD} font-mono min-w-0`}
      />
      <button type="button" onClick={() => onChange(randomPassword())} className={BTN} title={t('Tasodifiy parol')} aria-label={t('Tasodifiy parol')}>
        <Dices className="w-4 h-4 text-sky-400" />
      </button>
    </span>
  );
}

interface TabletsViewProps {
  data: WorkspaceData;
  globalSearch: string;
}

export function TabletsView({ data, globalSearch }: TabletsViewProps) {
  const { profile, isAdmin, isDispatcherOrAdmin, isLocalSession } = useAuth();
  const [filter, setFilter] = useState<'all' | 'online' | 'low' | 'nologin'>('all');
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
  /** Somebody of the staff list who is getting a login. */
  const [accStaff, setAccStaff] = useState<UserProfile | null>(null);
  const [accRole, setAccRole] = useState<UserRole>('operator');
  const [accError, setAccError] = useState<string | null>(null);
  const [accSaving, setAccSaving] = useState(false);
  const [resetTarget, setResetTarget] = useState<ManagedAccount | null>(null);
  const [newLogin, setNewLogin] = useState('');
  const [newPassword, setNewPassword] = useState('');
  /** The server has a disk, so logins and data outlive a restart. */
  const [permanent, setPermanent] = useState(true);

  /** Passwords by account id while they are shown; empty most of the time, as others may see the screen. */
  const [shownPasswords, setShownPasswords] = useState<Map<string, string | null> | null>(null);
  const [busy, setBusy] = useState(false);
  const registerRef = useRef<HTMLInputElement | null>(null);

  const loadAccounts = useCallback(async () => {
    if (!isLocalSession || !isDispatcherOrAdmin) return;
    try {
      const res = await fetchManagedAccounts();
      setAccounts(res.accounts);
      setPermanent(res.permanent);
    } catch (err) {
      setNotice(tData(err instanceof Error ? err.message : 'Xatolik yuz berdi.'));
    }
  }, [isLocalSession, isDispatcherOrAdmin]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const chiefs = new Map(currentChiefs(data).map((c) => [c.uid, canalRanges(c.canals.map((h) => h.canalNo!))]));
  for (const o of data.operators) if (o.uid.startsWith('kanal_boshligi_') && !chiefs.has(o.uid)) chiefs.set(o.uid, '');
  // Heads of canals come first
  const staff = data.operators
    .filter((o) => o.role === 'operator')
    .sort((a, b) => Number(chiefs.has(b.uid)) - Number(chiefs.has(a.uid)));
  const tablets = staff.filter((o) => o.tabletId);
  const noLogin = staff.filter((o) => !o.tabletId);
  // Same order as the cards above and the downloaded list
  const place = new Map(data.operators.map((o, i) => [o.uid, i]));
  const sortedAccounts = [...accounts].sort((a, b) => (place.get(a.uid) ?? 9999) - (place.get(b.uid) ?? 9999));
  const online = tablets.filter((o) => o.isOnline);
  const low = tablets.filter((o) => o.batteryPercent !== undefined && o.batteryPercent <= 20);
  const today = localDateIso();
  const todayActions = data.waterActions.filter((a) => localDateIso(new Date(a.createdAt)) === today);
  const todayPhotos = todayActions.filter((a) => a.hasPhoto).length;

  const filtered = staff.filter((op) => {
    if (filter === 'nologin' && op.tabletId) return false;
    if (filter === 'online' && !op.isOnline) return false;
    if (filter === 'low' && (op.batteryPercent ?? 100) > 20) return false;
    const q = globalSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      op.displayName.toLowerCase().includes(q) ||
      op.tabletId.toLowerCase().includes(q) ||
      (op.phone ?? '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '-') ||
      op.assignedMassif.toLowerCase().includes(q)
    );
  });

  const charges = tablets.flatMap((o) => (o.batteryPercent === undefined ? [] : [o.batteryPercent]));
  const avgBattery = charges.length > 0 ? Math.round(charges.reduce((x, y) => x + y, 0) / charges.length) : null;

  const kpiRows = useMemo(() => {
    const month = localDateIso().slice(0, 7);
    return data.operators
      .filter((op) => op.role === 'operator')
      .map((op) => {
        const opFarmers = data.farmers.filter((f) => worksOn(f, op));
        const opActions = data.waterActions.filter(
          (a) =>
            (a.operatorUid === op.uid || (!a.operatorUid && op.tabletId && a.tabletId === op.tabletId)) &&
            localDateIso(new Date(a.createdAt)).startsWith(month)
        );
        const withPhoto = opActions.filter((a) => a.hasPhoto).length;
        const fraudCount = opActions.filter((a) => a.antiFraudFlag !== 'verified' && a.antiFraudFlag !== 'no_place').length;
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
        };
      })
      // Nobody is rated before doing anything
      .filter((row) => row.actionsCount > 0)
      .sort((a, b) => b.score - a.score);
  }, [data.operators, data.farmers, data.waterActions]);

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
    setNotice(t('Xabar yuborildi: {name}', { name: `${tName(target.displayName)} (#${target.tabletId})` }));
    setMsgTarget(null);
    setMsgBody('');
  };

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
    } catch (err) {
      setNotice(tData(err instanceof Error ? err.message : 'Xatolik yuz berdi.'));
    } finally {
      setBusy(false);
    }
  };
  const saveFile = (kind: 'excel' | 'word') =>
    run(async () => {
      if (!isLocalSession) throw new Error('Login va parollarni olish uchun administrator logini bilan kiring.');
      let rows = await fetchCredentials();
      if (rows.length === 0 && (await createMissingAccounts()) > 0) {
        rows = await fetchCredentials();
        await loadAccounts();
      }
      if (rows.length === 0) throw new Error('Qo‘shimcha hisob hali yaratilmagan.');
      await downloadCredentials(kind, rows, new Set(chiefs.keys()));
    });
  const togglePasswords = () =>
    run(async () => setShownPasswords(shownPasswords ? null : new Map((await fetchCredentials()).map((c) => [c.id, c.password]))));
  const createForAll = () => {
    if (!window.confirm(t('{n} ta xodimga login va parol yaratiladi. Davom etasizmi?', { n: noLogin.length }))) return;
    void run(async () => {
      const n = await createMissingAccounts();
      await loadAccounts();
      setShownPasswords(null);
      setNotice(t('{n} ta login yaratildi. Endi ularni Excel yoki Word faylda yuklab oling.', { n }));
    });
  };

  const loadRegister = (file: File) => {
    if (!window.confirm(t('«{file}» faylidagi xodim va fermerlar qo‘shiladi, bor ma’lumotlar o‘zgarmaydi. Davom etasizmi?', { file: file.name }))) return;
    void run(async () => {
      const added = await importRegister(await file.text());
      await loadAccounts();
      setShownPasswords(null);
      setNotice(t('Qo‘shildi: {staff} ta xodim, {farmers} ta fermer, {logins} ta login. Xodimi yo‘q {assigned} ta fermer biriktirildi.', { ...added }));
    });
  };

  const openAccountForm = (member: UserProfile | null) => {
    setAccError(null);
    setAccStaff(member);
    setAccName(member?.displayName ?? '');
    setAccMassif(member?.assignedMassif || PAXTACHI_MASSIFS[0]);
    setAccRole('operator');
    setAddingAccount(true);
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
        staffUid: accStaff?.uid,
      });
      if (res.error) {
        setAccError(tData(res.error));
        return;
      }
      setNotice(t('Yangi hisob yaratildi: {name}', { name: `${tName(accName.trim())} (${accLogin.trim()})` }));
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
        ? t('Hisob qayta yoqildi: {name}', { name: tName(acc.displayName) })
        : t('Hisob vaqtincha bloklandi: {name}', { name: tName(acc.displayName) })
    );
    await loadAccounts();
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const res = await updateManagedAccount(resetTarget.id, { login: newLogin.trim(), ...(newPassword ? { password: newPassword } : {}) });
    if (res.error) {
      setAccError(tData(res.error));
      return;
    }
    if (shownPasswords && newPassword) setShownPasswords(new Map(shownPasswords).set(resetTarget.id, newPassword));
    setNotice(t('Login va parol saqlandi: {name}', { name: `${tName(resetTarget.displayName)} (${newLogin.trim()})` }));
    await loadAccounts();
    setResetTarget(null);
    setNewPassword('');
    setAccError(null);
  };

  const resetDevice = async (acc: ManagedAccount) => {
    const res = await updateManagedAccount(acc.id, { resetDevice: true });
    setNotice(res.error || t('{name}: keyingi kirgan planshet hisobga bog‘lanadi.', { name: tName(acc.displayName) }));
    await loadAccounts();
  };

  const handleDeleteAccount = async (acc: ManagedAccount) => {
    const res = await deleteManagedAccount(acc.id);
    if (!res.ok) {
      setNotice(res.error ? tData(res.error) : t('O‘chirib bo‘lmadi.'));
      return;
    }
    setNotice(t('Hisob o‘chirildi: {name}', { name: tName(acc.displayName) }));
    await loadAccounts();
  };

  const formError = accError && (
    <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-sm text-rose-400">{accError}</div>
  );

  const accountsTable = (list: ManagedAccount[]) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-slate-400 border-b border-line text-left">
            <th className={TH}>{t('Xodim')}</th>
            <th className={TH}>{t('Login')}</th>
            <th className={TH}>{t('Parol')}</th>
            <th className={TH}>{t('Planshet va hudud')}</th>
            <th className={TH}>{t('Vazifasi')}</th>
            <th className={TH}>{t('Holati')}</th>
            <th className={TH} />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {list.map((acc) => (
            <tr key={acc.id} className="hover:bg-elevated/50">
              <td className="py-3 px-4 font-medium text-slate-100">{tName(acc.displayName)}</td>
              <td className="py-3 px-4 text-sky-400">{acc.login}</td>
              <td className="py-3 px-4 tabular-nums text-slate-100">
                {shownPasswords ? (shownPasswords.get(acc.id) ?? t('yangilash kerak')) : '••••••••'}
              </td>
              <td className="py-3 px-4 text-xs text-slate-300">
                #{acc.tabletId} · {tData(acc.assignedMassif)}
              </td>
              <td className="py-3 px-4 text-xs text-slate-300">{t(ROLE[acc.role])}</td>
              <td className="py-3 px-4">
                <Badge tone={acc.disabled ? 'rose' : 'emerald'}>{acc.disabled ? t('Bloklangan') : t('Faol')}</Badge>
              </td>
              <td className="py-3 px-4 whitespace-nowrap">
                <div className="flex justify-end gap-2">
                  {acc.deviceBound && (
                    <button type="button" onClick={() => void resetDevice(acc)} className={BTN}>
                      {t('Qurilmani uzish')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setResetTarget(acc);
                      setNewLogin(acc.login);
                setNewPassword('');
                      setAccError(null);
                    }}
                    className={BTN}
                  >
                    <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                    {t('Login va parol')}
                  </button>
                  <button type="button" onClick={() => void toggleAccountDisabled(acc)} className={BTN}>
                    {acc.disabled ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <ShieldBan className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    {acc.disabled ? t('Yoqish') : t('Bloklash')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAccount(acc)}
                    className={BTN}
                    aria-label={t('O‘chirish')}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="max-w-[1840px] mx-auto space-y-5">
      <SectionHead
        title={t('Xodimlar')}
        note={t('Biriktirilgan fermerlar, planshetlar holati va kunlik ish')}
      >
        {isAdmin && (
          <>
            <span className="text-xs text-slate-400">{t('Login va parollar')}:</span>
            <button type="button" disabled={busy} onClick={() => void saveFile('excel')} className={BTN}>
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              Excel
            </button>
            <button type="button" disabled={busy} onClick={() => void saveFile('word')} className={BTN}>
              <FileText className="w-3.5 h-3.5 text-sky-400" />
              Word
            </button>
          </>
        )}
        {isAdmin && isLocalSession && (
          <>
            {noLogin.length > 0 && (
              <button type="button" disabled={busy} onClick={createForAll} className={BTN}>
                <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                {t('Hammaga login yaratish')} ({noLogin.length})
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => registerRef.current?.click()} className={BTN}>
              <Upload className="w-3.5 h-3.5 text-sky-400" />
              {t('Ro‘yxatni yuklash')}
            </button>
            <input
              ref={registerRef}
              type="file"
              accept="application/json,.json"
              aria-label={t('Ro‘yxatni yuklash')}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) loadRegister(file);
              }}
            />
            <button type="button" onClick={() => openAccountForm(null)} className={BTN_PRIMARY}>
              <Plus className="w-4 h-4" />
              {t('Yangi xodim logini')}
            </button>
          </>
        )}
      </SectionHead>

      {notice && <Notice text={notice} onClose={() => setNotice(null)} />}
      {isAdmin && !permanent && (
        <div role="alert" className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-sm text-rose-400">
          {t('Diqqat: serverga doimiy disk ulanmagan. Keyingi deployda barcha ma’lumot, login va parollar o‘chadi. Render’da /var/data diskini ulang va DATA_DIR=/var/data qiling.')}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title={t('Jami xodimlar')}
          value={String(staff.length)}
          note={t('Biriktirilgan fermerlar: {n}', { n: data.farmers.filter((f) => staff.some((o) => worksOn(f, o))).length })}
          icon={Users}
          tone="sky"
        />
        <StatCard
          title={t('Planshetlar aloqada')}
          value={`${online.length} / ${tablets.length}`}
          unit={t('onlayn')}
          note={t('Hozir aloqada bo‘lgan planshetlar')}
          icon={Wifi}
          tone="emerald"
        >
          <Meter pct={tablets.length > 0 ? (online.length / tablets.length) * 100 : 0} tone="emerald" />
        </StatCard>
        <StatCard
          title={t('O‘rtacha batareya')}
          value={avgBattery === null ? '—' : `${avgBattery}%`}
          note={
            low.length > 0
              ? t('Quvvati kam: {list}', { list: low.map((o) => `#${o.tabletId}`).join(', ') })
              : t('Quvvati kam planshet yo‘q')
          }
          icon={BatteryFull}
          tone={low.length > 0 ? 'amber' : 'emerald'}
        >
          <Meter pct={avgBattery ?? 0} tone={low.length > 0 ? 'amber' : 'emerald'} />
        </StatCard>
        <StatCard
          title={t('Bugungi foto-isbotlar')}
          value={String(todayPhotos)}
          note={t('Bugungi {n} ta amaldan', { n: todayActions.length })}
          icon={Camera}
          tone="sky"
        >
          <Meter pct={todayActions.length > 0 ? (todayPhotos / todayActions.length) * 100 : 0} tone="sky" />
        </StatCard>
      </div>

      <Segments
        value={filter}
        onChange={setFilter}
        items={[
          { id: 'all', label: t('Barchasi'), count: staff.length },
          { id: 'online', label: t('Onlayn'), count: online.length },
          { id: 'low', label: t('Batareyasi past'), count: low.length },
          { id: 'nologin', label: t('Login ochilmagan'), count: noLogin.length },
        ]}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 min-[1700px]:grid-cols-4 gap-4">
        {filtered.map((op) => {
          const bat = op.batteryPercent;
          const isLow = bat !== undefined && bat <= 20;
          const opFarmers = data.farmers.filter((f) => worksOn(f, op));
          const opAreaHa = opFarmers.reduce((sum, f) => sum + (f.areaHa || 0), 0);
          const actionsToday = todayActions.filter((a) => a.operatorUid === op.uid).length;
          return (
            <div
              key={op.id}
              className={`${CARD} p-4 space-y-3 ${isLow ? '!border-amber-500/60 bg-amber-500/5' : ''}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={op.displayName} />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-100 truncate">{tName(op.displayName)}</div>
                    {chiefs.has(op.uid) && (
                      <div className="text-xs text-sky-400">
                        {t('Kanal boshlig‘i')}{chiefs.get(op.uid) && ` · ${t('Kanallar')}: ${chiefs.get(op.uid)}`}
                      </div>
                    )}
                    {op.phone ? (
                      <a href={`tel:+998${op.phone.replace(/\D/g, '')}`} className="text-xs text-sky-400 tabular-nums inline-flex items-center gap-1 hover:underline">
                        <Phone className="w-3 h-3" />
                        {op.phone}
                      </a>
                    ) : (
                      <div className="text-xs text-slate-400">{op.tabletId ? `#${op.tabletId}` : t('Telefon kiritilmagan')}</div>
                    )}
                  </div>
                </div>
                <Badge tone={isLow ? 'amber' : op.isOnline ? 'emerald' : 'slate'}>
                  {!op.tabletId ? t('Login ochilmagan') : isLow ? t('Batareya {n}%', { n: bat }) : op.isOnline ? t('Onlayn') : t('Oflayn')}
                </Badge>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs text-slate-400">
                {op.tabletId && (
                  <div>
                    <dt>{t('Hudud')}</dt>
                    <dd className="text-sm font-medium text-slate-100">{tData(op.assignedMassif)}</dd>
                  </div>
                )}
                <div>
                  <dt>{t('Fermerlar')}</dt>
                  <dd className="text-sm font-medium tabular-nums text-slate-100">
                    {opFarmers.length}{opAreaHa > 0 && ` · ${opAreaHa.toFixed(1)} ${t('ga')}`}
                  </dd>
                </div>
                <div>
                  <dt>{t('Bugungi harakatlar')}</dt>
                  <dd className="text-sm font-medium tabular-nums text-slate-100">{actionsToday}</dd>
                </div>
                {op.tabletId && (
                  <div>
                    <dt>{t('Oxirgi aloqa')}</dt>
                    <dd className="text-sm font-medium tabular-nums text-slate-100">
                      {op.lastSyncAt ? formatUzTimestamp(new Date(op.lastSyncAt)) : '—'}
                    </dd>
                  </div>
                )}
              </dl>

              {op.tabletId && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-3 border-t border-line text-xs text-slate-300">
                <span className={`inline-flex items-center gap-1 tabular-nums ${isLow ? 'text-amber-400 font-semibold' : ''}`}>
                  {isLow ? <BatteryWarning className="w-4 h-4" /> : <BatteryFull className="w-4 h-4 text-emerald-400" />}
                  {bat === undefined ? '—' : `${bat}%`}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-sky-400" />
                  {op.lastLat !== undefined && op.lastLng !== undefined ? (
                    <a
                      href={`https://www.google.com/maps?q=${op.lastLat},${op.lastLng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sky-400 hover:underline"
                    >
                      {t('Xaritada ko‘rish')} (±{op.gpsAccuracy ?? '?'} m)
                    </a>
                  ) : (
                    t('GPS yo‘q')
                  )}
                </span>
                {op.networkType && <span>{op.networkType}</span>}
              </div>}

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setFarmersTarget(op)} className={`${BTN} flex-1`}>
                  <Users className="w-3.5 h-3.5 text-sky-400" />
                  {t('Fermerlar')}
                </button>
                {!op.tabletId && isAdmin && isLocalSession && (
                  <button type="button" onClick={() => openAccountForm(op)} className={`${BTN} flex-1`}>
                    <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                    {t('Login ochish')}
                  </button>
                )}
                {isDispatcherOrAdmin && op.tabletId && (
                  <button type="button" onClick={() => setMsgTarget(op)} className={`${BTN} flex-1`}>
                    <Send className="w-3.5 h-3.5 text-sky-400" />
                    {t('Xabar yuborish')}
                  </button>
                )}
                {isDispatcherOrAdmin && op.tabletId && (
                  <button
                    type="button"
                    title={t('Quvvatlashni eslatish')}
                    aria-label={t('Quvvatlashni eslatish')}
                    onClick={() =>
                      void sendNotification(
                        op,
                        'battery_reminder',
                        `Iltimos, #${op.tabletId} planshetini quvvatlang${bat === undefined ? '' : ` (joriy quvvat: ${bat}%)`}.`
                      )
                    }
                    className={
                      isLow
                        ? 'h-9 px-3 flex-1 rounded-lg bg-amber-500/15 border border-amber-500/50 text-amber-400 font-semibold text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap'
                        : BTN
                    }
                  >
                    <BatteryWarning className="w-3.5 h-3.5 text-amber-400" />
                    {isLow && t('Quvvatlashni eslatish')}
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className={`${CARD} col-span-full py-12 text-center text-sm text-slate-400`}>
            {t('Xodim topilmadi.')}
          </div>
        )}
      </div>

      {kpiRows.length > 0 && (
        <div className={`${CARD} overflow-hidden`}>
          <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100 inline-flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" />
              {t('Xodimlar reytingi')}
            </h3>
            <span className="text-xs text-slate-400">{t('Shu oy: amallar soni, rasm va GPS tekshiruvi bo‘yicha')}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-400 border-b border-line text-left">
                  <th className={TH}>{t('Xodim')}</th>
                  <th className={`${TH} text-right`}>{t('Fermerlar')}</th>
                  <th className={`${TH} text-right`}>{t('Amallar')}</th>
                  <th className={`${TH} text-right`}>{t('Rasm bilan')}</th>
                  <th className={`${TH} text-right`}>{t('Ogohlantirishlar')}</th>
                  <th className={`${TH} w-44`}>{t('Ball')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums">
                {kpiRows.map((row, idx) => (
                  <tr key={row.op.id} className="hover:bg-elevated/50">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-block w-6 text-xs text-slate-400">{idx + 1}</span>
                      <span className="font-medium text-slate-100">{tName(row.op.displayName)}</span>
                      <span className="ml-2 text-xs text-slate-400">#{row.op.tabletId}</span>
                    </td>
                    <td className="py-3 px-4 text-right">{row.farmersCount}</td>
                    <td className="py-3 px-4 text-right">{row.actionsCount}</td>
                    <td className="py-3 px-4 text-right">{row.actionsCount > 0 ? `${row.photoPct}%` : '—'}</td>
                    <td className={`py-3 px-4 text-right ${row.fraudCount > 0 ? 'text-amber-400 font-semibold' : ''}`}>
                      {row.fraudCount}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <Meter pct={row.score} tone={row.score >= 85 ? 'emerald' : row.score >= 65 ? 'sky' : 'amber'} />
                        </div>
                        <strong className="w-8 text-right text-slate-100">{row.score}</strong>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isAdmin && isLocalSession && accounts.some((a) => chiefs.has(a.uid)) && (
        <div className={`${CARD} overflow-hidden`}>
          <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">{t('Kanal boshliqlarining login va parollari')}</h3>
              <p className="text-xs text-slate-400">{t('Kanallarni ular o‘z planshetidan ochadi va yopadi')}</p>
            </div>
            <button type="button" disabled={busy} onClick={() => void togglePasswords()} className={BTN}>
              {shownPasswords ? <EyeOff className="w-3.5 h-3.5 text-sky-400" /> : <Eye className="w-3.5 h-3.5 text-sky-400" />}
              {shownPasswords ? t('Parollarni yashirish') : t('Parollarni ko‘rsatish')}
            </button>
          </div>
          {accountsTable(sortedAccounts.filter((a) => chiefs.has(a.uid)))}
        </div>
      )}

      {isAdmin && isLocalSession && (
        <div className={`${CARD} overflow-hidden`}>
          <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
            <div>
            <h3 className="text-sm font-semibold text-slate-100">
              {t('Xodimlarning login va parollari')} <span className="text-slate-400">({accounts.filter((a) => !chiefs.has(a.uid)).length})</span>
            </h3>
            <p className="text-xs text-slate-400">{t('Har bir xodim o‘z logini bilan kiradi')}</p>
            </div>
            {accounts.length > 0 && (
              <button type="button" disabled={busy} onClick={() => void togglePasswords()} className={BTN}>
                {shownPasswords ? <EyeOff className="w-3.5 h-3.5 text-sky-400" /> : <Eye className="w-3.5 h-3.5 text-sky-400" />}
                {shownPasswords ? t('Parollarni yashirish') : t('Parollarni ko‘rsatish')}
              </button>
            )}
          </div>
          {accounts.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">{t('Qo‘shimcha hisob hali yaratilmagan.')}</div>
          ) : (
            accountsTable(sortedAccounts.filter((a) => !chiefs.has(a.uid)))
          )}
        </div>
      )}

      {farmersTarget && (
        <Modal
          title={`${tName(farmersTarget.displayName)}${tabletTag(farmersTarget.tabletId)}`}
          note={`${t('Biriktirilgan fermerlar: {n}', { n: data.farmers.filter((f) => worksOn(f, farmersTarget)).length })}${farmersTarget.phone ? ` · ${farmersTarget.phone}` : ''}`}
          onClose={() => setFarmersTarget(null)}
        >
          <div className="divide-y divide-line">
            {data.farmers
              .filter((f) => worksOn(f, farmersTarget))
              .map((f) => (
                <div key={f.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-100 truncate">{tName(f.name)}</div>
                    <div className="text-xs text-slate-400 truncate">
                      {farmNameOf(f)}{f.contourNumber} · {tData(f.cropType)}
                      {f.secondOperatorName && ` · ${t('{name} bilan birga', { name: tName(f.assignedOperatorUid === farmersTarget.uid ? f.secondOperatorName : f.assignedOperatorName) })}`}
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0 text-xs">
                    <div className="text-slate-100 font-semibold">
                      {haText(f.areaHa)}
                    </div>
                    <div className="text-slate-400">
                      {formatM3(f.usedM3)} {t('m³')}
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </Modal>
      )}

      {msgTarget && (
        <Modal
          title={t('Xabar yuborish')}
          note={`${tName(msgTarget.displayName)} (#${msgTarget.tabletId})`}
          onClose={() => setMsgTarget(null)}
        >
          <textarea
            rows={4}
            autoFocus
            aria-label={t('Matn')}
            value={msgBody}
            onChange={(e) => setMsgBody(e.target.value)}
            className="w-full p-3 rounded-lg bg-canvas border border-line text-sm text-slate-100 focus:outline-none focus:border-sky-500"
          />
          <button
            type="button"
            disabled={!msgBody.trim()}
            onClick={() => void sendNotification(msgTarget, 'message', msgBody)}
            className={`${BTN_PRIMARY} w-full`}
          >
            <Send className="w-3.5 h-3.5" />
            {t('Yuborish')}
          </button>
        </Modal>
      )}

      {addingAccount && (
        <Modal title={t('Yangi xodim logini')} onClose={() => setAddingAccount(false)}>
          <form onSubmit={handleCreateAccount} className="space-y-3 text-xs text-slate-400">
            {formError}
            <label className="block space-y-1">
              <span>{t('Ism va familiya')}</span>
              <input required value={accName} onChange={(e) => setAccName(e.target.value)} className={FIELD} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span>{t('Login')}</span>
                <input
                  required
                  minLength={3}
                  value={accLogin}
                  onChange={(e) => setAccLogin(e.target.value)}
                  placeholder="bekzod#2"
                  className={FIELD}
                />
              </label>
              <label className="block space-y-1">
                <span>{t('Parol (kamida 6 belgi)')}</span>
                <PasswordInput required value={accPassword} onChange={setAccPassword} />
              </label>
              <label className="block space-y-1">
                <span>{t('Planshet raqami')}</span>
                <input
                  required
                  value={accTabletId}
                  onChange={(e) => setAccTabletId(e.target.value)}
                  placeholder="Planshet-02"
                  className={FIELD}
                />
              </label>
              <label className="block space-y-1">
                <span>{t('Vazifasi')}</span>
                <select value={accRole} disabled={Boolean(accStaff)} onChange={(e) => setAccRole(e.target.value as UserRole)} className={FIELD}>
                  <option value="operator">{t('Dala xodimi')}</option>
                  <option value="dispatcher">{t('Dispetcher')}</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span>{t('Hudud')}</span>
              <select value={accMassif} onChange={(e) => setAccMassif(e.target.value)} className={FIELD}>
                {[...new Set([accMassif, ...PAXTACHI_MASSIFS])].map((m) => (
                  <option key={m} value={m}>
                    {tData(m)}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={accSaving} className={`${BTN_PRIMARY} w-full`}>
              {accSaving ? t('Saqlanmoqda...') : t('Hisob yaratish')}
            </button>
          </form>
        </Modal>
      )}

      {resetTarget && (
        <Modal title={t('Login va parol')} note={tName(resetTarget.displayName)} onClose={() => setResetTarget(null)}>
          <form onSubmit={handleResetPassword} className="space-y-3">
            {formError}
            <label className="block space-y-1 text-xs text-slate-400">
              <span>{t('Login')}</span>
              <input required minLength={3} maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false} value={newLogin} onChange={(e) => setNewLogin(e.target.value)} className={FIELD} />
            </label>
            <label className="block space-y-1 text-xs text-slate-400">
              <span>{t('Yangi parol (bo‘sh qolsa, eskisi turadi)')}</span>
              <PasswordInput value={newPassword} onChange={setNewPassword} />
            </label>
            <button type="submit" className={`${BTN_PRIMARY} w-full`}>
              {t('Saqlash')}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
