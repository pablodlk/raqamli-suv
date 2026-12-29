import { useState } from 'react';
import { ArrowLeft, Check, Pause, Pencil, Play, RefreshCw, Square, Waves, WifiOff, X } from 'lucide-react';
import { haText, staffOf } from '../lib/fieldText';
import type { PendingItem } from '../hooks/usePendingItems';
import { useTabletTelemetry } from '../hooks/useTabletTelemetry';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { lossNorm, waterBalance, type PlaceBalance } from '../lib/balance';
import {
  canalLogKind,
  canalPatch,
  canalRanges,
  canalState,
  isMainCanal,
  mainState,
  needsPhoto,
  populationPart,
  shareOf,
  splitEvenly,
  type CanalState,
} from '../lib/canals';
import { patchDocRecord } from '../lib/dataOps';
import { formatLps, formatUzTimestamp } from '../lib/geo';
import type { CanalShare, Farmer, UserProfile } from '../types';
import { useAuth } from './AuthProvider';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { savePhotos } from '../lib/savePhotos';
import { LiveCamera, type LiveShot } from './LiveCamera';
import { FlowInput, parseFlow } from './FlowInput';
import { Segments } from './ui';

const LOOK: Record<CanalState, { label: TextKey; tile: string; text: string }> = {
  open: { label: 'Suv ochiq', tile: 'bg-sky-500 border-sky-200 text-slate-950', text: 'text-sky-300' },
  paused: { label: 'To‘xtatilgan', tile: 'bg-amber-400 border-amber-200 text-slate-950', text: 'text-amber-300' },
  idle: { label: 'Yopiq', tile: 'bg-canvas border-slate-600 text-slate-200', text: 'text-slate-300' },
};
const BIG = 'min-h-14 px-3 rounded-xl border-2 font-semibold text-base inline-flex items-center justify-center gap-2 disabled:opacity-40';
const PLAIN = `${BIG} bg-canvas border-slate-600 text-slate-100`;
const FIELD =
  'h-12 px-4 rounded-xl bg-canvas border-2 border-slate-700 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400';
const number = (text: string) => (text.trim() === '' ? 0 : Number(text.replace(',', '.')));
const round1 = (v: number) => Math.round(v * 10) / 10;

interface CanalChiefViewProps {
  data: WorkspaceData;
  /** Canal number, or a farmer who gets water from it. */
  search: string;
  isOnline: boolean;
  pendingItems: PendingItem[];
}

/** The tablet of a head of canals: only their own canals, and which farmers the water goes to. */
export function CanalChiefView({ data, search, isOnline, pendingItems }: CanalChiefViewProps) {
  const { profile, isLocalSession } = useAuth();
  useTabletTelemetry(isLocalSession, null);
  const [openId, setOpenId] = useState('');
  const [filter, setFilter] = useState<CanalState | 'all'>('all');
  const [message, setMessage] = useState('');
  if (!profile) return null;

  const rows = waterBalance(data.hydroposts, data.farmers, lossNorm(data.settings));
  const main = rows.find((r) => isMainCanal(r.post));
  const own = rows.filter((r) => r.post.canalNo && r.post.responsibleUid === profile.uid);
  const q = search.trim().toLowerCase();
  const names = new Map(data.farmers.map((f) => [f.id, `${f.name} ${f.contourNumber}`.toLowerCase()]));
  const matches = (r: PlaceBalance) =>
    !q || r.post.name === `${q}-kanal` || r.post.name.includes(q) || (r.post.shares ?? []).some((s) => names.get(s.farmerId)?.includes(q));
  const chosen = own.find((r) => r.post.id === openId);
  const count = (s: CanalState) => own.filter((r) => canalState(r.post) === s).length;
  const left = main ? mainState(main.arrived, main.missing) : 'idle';

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-sm">
        <div>
          <span className="font-semibold text-slate-100">{tName(profile.displayName)}</span>
          <span className="text-slate-400"> · {t('kanal boshlig‘i')} · {t('{n}-kanallar', { n: canalRanges(own.map((r) => r.post.canalNo!)) })}</span>
        </div>
        {main && (
          <div className="inline-flex items-center gap-2 text-slate-300">
            <Waves className="w-4 h-4 text-sky-400" />
            {t('Bosh kanal')}: {t('keldi')} <strong className="text-white">{formatLps(main.arrived)}</strong> · {t('qoldi')}{' '}
            <strong className={left === 'over' ? 'text-rose-300' : left === 'low' ? 'text-amber-300' : 'text-emerald-300'}>
              {formatLps(main.missing)} {t('l/s')}
            </strong>
          </div>
        )}
      </div>

      {!isOnline && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-300 flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          {t('Internet yo‘q. Yozuvlar planshetda saqlanadi, aloqa kelgach o‘zi yuboriladi.')}
        </div>
      )}
      {pendingItems.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-300 flex items-center gap-2">
          <RefreshCw className="w-4 h-4 shrink-0" />
          {t('Yuborilishi kutilmoqda: {n} ta yozuv', { n: pendingItems.length })}
        </div>
      )}
      {message && (
        <div role="status" className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sm text-sky-200 flex items-center justify-between gap-2">
          {message}
          <button type="button" onClick={() => setMessage('')} aria-label={t('Yopish')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {chosen ? (
        <CanalPage
          key={chosen.post.id}
          row={chosen}
          main={main}
          data={data}
          profile={profile}
          isLocal={isLocalSession}
          onBack={() => {
            setOpenId('');
            setMessage('');
          }}
          onDone={setMessage}
        />
      ) : (
        <>
          <Segments
            value={filter}
            onChange={setFilter}
            items={[
              { id: 'all', label: t('Hammasi'), count: own.length },
              { id: 'open', label: t('Suv ochiq'), count: count('open') },
              { id: 'paused', label: t('To‘xtatilgan'), count: count('paused') },
              { id: 'idle', label: t('Yopiq'), count: count('idle') },
            ]}
          />
          <ul className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
            {own
              .filter((r) => (filter === 'all' || canalState(r.post) === filter) && matches(r))
              .map((r) => {
                const state = canalState(r.post);
                const farmers = r.post.shares?.length ?? 0;
                return (
                  <li key={r.post.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setMessage('');
                        setOpenId(r.post.id);
                        window.scrollTo({ top: 0 });
                      }}
                      className={`w-full h-24 rounded-xl border-2 p-2.5 text-left flex flex-col justify-between ${LOOK[state].tile}`}
                    >
                      <span className="text-base font-bold">{tData(r.post.name)}</span>
                      <span className="text-sm leading-tight">
                        <strong className="block tabular-nums">{state === 'open' ? `${formatLps(r.post.flowRateLps)} ${t('l/s')}` : t(LOOK[state].label)}</strong>
                        {farmers > 0 && <span className="text-xs">{t('{n} ta fermer', { n: farmers })}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </>
      )}
    </div>
  );
}

interface CanalPageProps {
  row: PlaceBalance;
  main?: PlaceBalance;
  data: WorkspaceData;
  profile: UserProfile;
  isLocal: boolean;
  onBack: () => void;
  onDone: (message: string) => void;
}

function CanalPage({ row, main, data, profile, isLocal, onBack, onDone }: CanalPageProps) {
  const [mode, setMode] = useState<'view' | 'edit' | 'pause' | 'close'>('view');
  const [flowText, setFlowText] = useState('');
  /** Typed amounts; null means an equal part of what is left. */
  const [given, setGiven] = useState<Map<string, string | null>>(new Map());
  const [shots, setShots] = useState<LiveShot[]>([]);
  const [locating, setLocating] = useState(false);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const { post } = row;
  const state = canalState(post);
  const byId = new Map(data.farmers.map((f) => [f.id, f]));

  const flow = parseFlow(flowText);
  const population = populationPart(flow ?? 0);
  const forFarmers = round1((flow ?? 0) - population);
  const typed = [...given.values()].reduce<number>((s, text) => s + (text === null ? 0 : number(text) || 0), 0);
  const equal = splitEvenly(forFarmers - typed, [...given.values()].filter((text) => text === null).length);
  const shares: CanalShare[] = [...given].map(([farmerId, text]) => ({
    farmerId,
    lps: text === null ? (equal.shift() ?? 0) : round1(number(text)),
  }));
  const free = round1(forFarmers - shares.reduce((s, x) => s + (x.lps || 0), 0));
  const photoDue = flow !== null && needsPhoto(post, flow, false);
  const mainLeft = main ? round1(main.missing + post.flowRateLps) : 0;
  const noAmount = shares.find((s) => !(s.lps > 0));
  /** What still keeps the record from being saved, in words. */
  const missing =
    flow === null
      ? t('Kanalga necha litr ochilganini yozing.')
      : shares.length === 0
        ? t('Kamida bitta fermerni tanlang.')
        : free < 0
          ? t('Fermerlarga {lps} l/s ortiqcha yozilgan.', { lps: formatLps(-free) })
          : noAmount
            ? t('{name}: necha litr berilishini yozing.', { name: tName(byId.get(noAmount.farmerId)?.name ?? 'Fermer') })
            : free > 0
              ? t('Yana {lps} l/s fermerlarga taqsimlanmagan.', { lps: formatLps(free) })
              : locating
                ? t('Joylashuv aniqlanmoqda...')
                : photoDue && shots.length === 0
                  ? t('Ochilgan kanalning jonli rasmini oling.')
                  : '';

  const start = () => {
    setFlowText(String(post.flowRateLps || post.lastFlowLps || ''));
    const old = (post.shares ?? []).filter((s) => byId.has(s.farmerId));
    const last = post.flowRateLps || post.lastFlowLps || 0;
    const even = splitEvenly(last - populationPart(last), old.length);
    const wasEven = old.every((s, i) => s.lps === even[i]);
    setGiven(new Map(old.map((s) => [s.farmerId, wasEven ? null : String(s.lps)])));
    setShots([]);
    setQuery('');
    setMode('edit');
  };

  const stopping = (next: 'pause' | 'close') => {
    setShots([]);
    setMode(next);
  };

  const save = async (
    next: { flowRateLps: number; populationLps: number; paused: boolean; shares: CanalShare[] },
    done: string,
    pictures: LiveShot[]
  ) => {
    setSaving(true);
    try {
      const at = new Date().toISOString();
      let photoId = post.photoId ?? '';
      if (pictures.length > 0) {
        photoId = `canal_photo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const kind = canalLogKind(post.flowRateLps, next.flowRateLps, next.paused);
        // Sent first: the server changes the canal only when the picture is there
        await savePhotos(isLocal, photoId, pictures, {
          actionId: photoId,
          farmerId: '',
          farmerName: post.name,
          canalId: post.id,
          operatorUid: profile.uid,
          operatorName: profile.displayName,
          tabletId: profile.tabletId,
          massif: post.massif || profile.assignedMassif,
          actionType: kind === 'change' ? 'measure' : kind,
          reason: kind === 'pause' ? 'Kanal to‘xtatildi' : kind === 'close' ? 'Kanal yopildi' : `Kanalga ${formatLps(next.flowRateLps)} l/s suv ochildi`,
          createdAt: at,
        });
      }
      await patchDocRecord(isLocal, 'hydroposts', post.id, { ...canalPatch(post, next, profile.displayName, at), photoId });
      setMode('view');
      onDone(done);
    } catch (err) {
      onDone(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
    } finally {
      setSaving(false);
    }
  };

  /** Why this farmer cannot be chosen here, if so. */
  const taken = (f: Farmer): string => {
    const other = f.hydropostId && f.hydropostId !== post.id ? data.hydroposts.find((h) => h.canalNo && h.id === f.hydropostId) : undefined;
    if (!other) return '';
    if (other.responsibleUid && other.responsibleUid !== profile.uid) return t('{canal}, boshqa boshliqda', { canal: tData(other.name) });
    return f.status === 'open' ? t('{canal}: suv ochiq', { canal: tData(other.name) }) : '';
  };
  const q = query.trim().toLowerCase();
  const listed = data.farmers
    .filter((f) => !given.has(f.id) && (!q || `${f.name} ${f.farmName} ${f.contourNumber}`.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.hydropostId === post.id) - Number(a.hydropostId === post.id) || Number(taken(a) !== '') - Number(taken(b) !== '') || a.name.localeCompare(b.name))
    .slice(0, 40);
  const running = data.farmers.filter((f) => f.hydropostId === post.id && f.status === 'open');
  const receiving = data.farmers.filter((f) => shareOf(post, f.id) > 0 || running.includes(f));
  const camera = (
    <LiveCamera
      caption={post.name}
      place={{ id: post.id, lat: 0, lng: 0, areaHa: 0 }}
      profile={profile}
      requireGps={data.settings.requireGpsStamp}
      shots={shots}
      onShots={setShots}
      onBusy={setLocating}
    />
  );

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="h-11 px-4 rounded-xl bg-surface border border-line text-slate-100 font-semibold text-sm inline-flex items-center gap-2">
        <ArrowLeft className="w-4 h-4 text-sky-400" />
        {t('Kanallarim')}
      </button>

      <div className="bg-surface border border-line rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-white">{tData(post.name)}</h2>
            <p className="text-sm text-slate-400">
              {post.measuredAt ? `${t('Oxirgi yozuv')}: ${formatUzTimestamp(new Date(post.measuredAt))}` : t('Hali yozuv yo‘q')}
            </p>
          </div>
          <span className={`px-3 py-2 rounded-xl border-2 text-base font-bold ${LOOK[state].tile}`}>
            {state === 'open' ? t('{lps} l/s ochiq', { lps: formatLps(post.flowRateLps) }) : t(LOOK[state].label)}
          </span>
        </div>

        {mode === 'view' && (
          <>
            <div className={`grid gap-3 ${state === 'open' ? 'grid-cols-3' : state === 'paused' ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button type="button" onClick={start} className={`${BIG} bg-sky-400 border-sky-200 text-slate-950`}>
                {state === 'open' ? <Pencil className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                {t(state === 'open' ? 'O‘zgartirish' : state === 'paused' ? 'Davom ettirish' : 'Suv ochish')}
              </button>
              {state === 'open' && (
                <button type="button" onClick={() => stopping('pause')} className={`${BIG} bg-canvas border-amber-400 text-amber-300`}>
                  <Pause className="w-5 h-5" />
                  {t('To‘xtatish')}
                </button>
              )}
              {state !== 'idle' && (
                <button type="button" onClick={() => stopping('close')} className={`${BIG} bg-canvas border-rose-400 text-rose-300`}>
                  <Square className="w-5 h-5" />
                  {t('Yopish')}
                </button>
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-white">{t('Suv berilgan fermerlar')} ({receiving.length})</h3>
              {receiving.length === 0 ? (
                <p className="py-2 text-sm text-slate-400">{t('Bu kanaldan hali fermerga suv berilmagan.')}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {receiving.map((f) => (
                    <li key={f.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-base font-semibold text-slate-100">{tName(f.name)}</div>
                        <div className="text-sm text-slate-400">
                          {f.contourNumber} · {haText(f.areaHa)} · {t('xodim')}: {staffOf(f)}
                        </div>
                      </div>
                      <div className="text-right">
                        <strong className="text-base text-white tabular-nums">{formatLps(shareOf(post, f.id))} {t('l/s')}</strong>
                        <div className={`text-sm ${f.status === 'open' ? 'text-emerald-300' : 'text-amber-300'}`}>
                          {f.status === 'open' ? t('dalada ochiq, {lps} l/s', { lps: formatLps(f.flowRateLps) }) : t('dalada hali ochilmagan')}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {row.population > 0 && <p className="text-sm text-slate-300">{t('Aholiga')}: {formatLps(row.population)} {t('l/s')}</p>}
            </div>
          </>
        )}

        {(mode === 'pause' || mode === 'close') && (
          <div className="space-y-4">
            <p className="text-base text-slate-200">
              {t(mode === 'pause' ? '{canal}: suv vaqtincha to‘xtatilsinmi?' : '{canal}: suv yopilsinmi?', { canal: tData(post.name) })}
              {running.length > 0 &&
                ` ${t('Dalada suv hali ochiq: {names}. Ularning xodimlariga xabar boradi.', { names: running.map((f) => tName(f.name)).join(', ') })}`}
            </p>
            <h3 className="text-base font-bold text-white">{t(mode === 'pause' ? 'To‘xtatilgan kanalning jonli rasmi' : 'Yopilgan kanalning jonli rasmi')}</h3>
            {camera}
            {shots.length === 0 && <p role="status" className="text-base font-semibold text-amber-300">{t('Avval kanalning jonli rasmini oling, keyin tasdiqlang.')}</p>}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={saving || locating || shots.length === 0}
                onClick={() =>
                  void save(
                    { flowRateLps: 0, populationLps: 0, paused: mode === 'pause', shares: post.shares ?? [] },
                    t(mode === 'pause' ? '{canal} to‘xtatildi.' : '{canal} yopildi.', { canal: tData(post.name) }),
                    shots
                  )
                }
                className={`${BIG} ${mode === 'pause' ? 'bg-amber-400 border-amber-200' : 'bg-rose-400 border-rose-200'} text-slate-950`}
              >
                <Check className="w-5 h-5" />
                {t(saving ? 'Saqlanmoqda...' : mode === 'pause' ? 'Ha, to‘xtatish' : 'Ha, yopish')}
              </button>
              <button type="button" onClick={() => setMode('view')} className={PLAIN}>
                {t('Bekor qilish')}
              </button>
            </div>
          </div>
        )}

        {mode === 'edit' && (
          <div className="space-y-5">
            <div className="space-y-2">
              <FlowInput id="canal-lps" label={t('Kanalga necha litr ochildi? (l/s)')} value={flowText} onChange={setFlowText} previous={null} presets={[50, 100, 200]} />
              {main && main.arrived > 0 && (
                <p className={`text-sm ${flow !== null && flow > mainLeft ? 'text-amber-300' : 'text-slate-300'}`}>
                  {t('Bosh kanalda bor suv: {lps} l/s.', { lps: formatLps(mainLeft) })}
                  {flow !== null && flow > mainLeft && ` ${t('Kiritilgan raqam bundan ko‘p, tekshirib ko‘ring.')}`}
                </p>
              )}
            </div>

            <div className="space-y-3">
              <h3 className="text-base font-bold text-white">{t('Qaysi fermerlarga?')} ({given.size})</h3>
              {flow !== null && (
                <div className="grid grid-cols-2 gap-3 text-sm text-slate-300">
                  <div className="rounded-xl bg-canvas border border-line p-3">
                    {t('Aholiga')}, 25%
                    <strong className="block text-lg text-white tabular-nums">{formatLps(population)} {t('l/s')}</strong>
                  </div>
                  <div className="rounded-xl bg-canvas border border-line p-3">
                    {t('Fermerlarga')}, 75%
                    <strong className="block text-lg text-white tabular-nums">{formatLps(forFarmers)} {t('l/s')}</strong>
                  </div>
                </div>
              )}
              {[...given].map(([id, text], i) => {
                const f = byId.get(id);
                if (!f) return null;
                return (
                  <div key={id} className="flex items-center gap-3 rounded-xl border-2 border-sky-400/60 bg-sky-500/5 p-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-base font-semibold text-slate-100">{tName(f.name)}</div>
                      <div className="text-sm text-slate-400">{f.contourNumber} · {haText(f.areaHa)}</div>
                    </div>
                    <input
                      inputMode="decimal"
                      aria-label={`${tName(f.name)}, ${t('l/s')}`}
                      placeholder={t('l/s')}
                      value={text ?? (flow === null ? '' : String(shares[i].lps))}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setGiven(new Map(given).set(id, e.target.value))}
                      onBlur={() => {
                        if (text !== null && text.trim() === '') setGiven(new Map(given).set(id, null));
                      }}
                      className={`${FIELD} w-28`}
                    />
                    <button
                      type="button"
                      aria-label={`${tName(f.name)}: ${t('Olib tashlash')}`}
                      onClick={() => {
                        const next = new Map(given);
                        next.delete(id);
                        setGiven(next);
                      }}
                      className="w-12 h-12 rounded-xl bg-canvas border-2 border-slate-700 inline-flex items-center justify-center text-rose-300"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                );
              })}
              {[...given.values()].some((text) => text !== null) && (
                <button
                  type="button"
                  onClick={() => setGiven(new Map([...given.keys()].map((id) => [id, null])))}
                  className="min-h-11 px-4 rounded-xl bg-canvas border-2 border-slate-700 text-sm font-semibold text-sky-300"
                >
                  {t('Hammasiga teng bo‘lish')}
                </button>
              )}
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Fermer yoki kontur raqamini yozing')} aria-label={t('Fermer yoki kontur raqamini yozing')} className={`${FIELD} w-full`} />
              <ul className="max-h-72 overflow-y-auto rounded-xl border border-line divide-y divide-line">
                {listed.map((f) => {
                  const why = taken(f);
                  return (
                    <li key={f.id}>
                      <button
                        type="button"
                        disabled={why !== ''}
                        onClick={() => {
                          setGiven(new Map(given).set(f.id, null));
                          setQuery('');
                        }}
                        className="w-full min-h-12 px-4 py-2 flex items-center justify-between gap-3 text-left text-base text-slate-100 enabled:hover:bg-elevated/50 disabled:opacity-50"
                      >
                        <span>
                          {tName(f.name)} <span className="text-sm text-slate-400">{f.contourNumber}</span>
                        </span>
                        <span className="text-sm text-slate-400 text-right">{why || (f.hydropostId === post.id ? t('shu kanalda') : t('tanlash'))}</span>
                      </button>
                    </li>
                  );
                })}
                {listed.length === 0 && <li className="px-4 py-4 text-center text-sm text-slate-400">{t('Fermer topilmadi.')}</li>}
              </ul>
            </div>

            {(photoDue || shots.length > 0) && (
              <div className="space-y-2">
                <h3 className="text-base font-bold text-white">{t('Ochilgan kanalning jonli rasmi')}</h3>
                {camera}
              </div>
            )}

            <p role="status" className={`text-base font-semibold ${missing ? 'text-amber-300' : 'text-emerald-300'}`}>
              {missing || t('Tayyor: aholiga {a} l/s, {n} ta fermerga {b} l/s.', { a: formatLps(population), n: shares.length, b: formatLps(forFarmers) })}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={missing !== '' || saving}
                onClick={() =>
                  void save(
                    { flowRateLps: flow ?? 0, populationLps: population, paused: false, shares },
                    t('{canal}: {lps} l/s, {n} ta fermerga. Dala xodimlariga xabar boradi.', { canal: tData(post.name), lps: formatLps(flow ?? 0), n: shares.length }),
                    shots
                  )
                }
                className={`${BIG} bg-sky-400 border-sky-200 text-slate-950`}
              >
                <Check className="w-5 h-5" />
                {t(saving ? 'Saqlanmoqda...' : 'Saqlash')}
              </button>
              <button type="button" onClick={() => setMode('view')} className={PLAIN}>
                {t('Bekor qilish')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
