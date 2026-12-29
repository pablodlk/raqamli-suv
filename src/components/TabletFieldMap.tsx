import { useMemo, useState } from 'react';
import { Check, LocateFixed, MapPin, PenLine, Plus, Trash2, Undo2, X } from 'lucide-react';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import {
  calculateSuggestedLimitM3,
  CROP_CATEGORIES,
  getCropColor,
  OTHER_CROP_VALUE,
  PAXTACHI_MASSIFS,
  polygonAreaHa,
  polygonCenter,
} from '../lib/crops';
import { patchDocRecord, saveDocRecord } from '../lib/dataOps';
import { worksOn } from '../lib/fieldText';
import { formatM3, hasPlace } from '../lib/geo';
import { getFreshFix, type GpsFix } from '../lib/gps';
import { t, tData, tName } from '../lib/i18n';
import { isInsidePaxtachi } from '../lib/paxtachiBoundary';
import type { CropPlot, Farmer, LatLngPoint, UserProfile } from '../types';
import { PaxtachiFieldsMap } from './FieldContourMap';

const INPUT =
  'w-full h-12 px-4 rounded-xl bg-canvas border-2 border-slate-700 text-base font-normal text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400';
const LABEL = 'block space-y-2 text-base font-bold text-white';
const BIG = 'min-h-12 px-3 rounded-xl border-2 font-semibold text-base inline-flex items-center justify-center gap-2 disabled:opacity-40';
const PLAIN = `${BIG} bg-canvas border-slate-600 text-slate-100`;

const isInside = (p: LatLngPoint, shape: LatLngPoint[]): boolean => {
  let inside = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const a = shape[i];
    const b = shape[j];
    if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
};

/** The place of a new field, chosen on the map. */
interface NewPlace {
  code: string;
  ha: number;
  points: LatLngPoint[];
  center: LatLngPoint;
}

interface TabletFieldMapProps {
  data: WorkspaceData;
  /** Fields shown on the map: the worker's own, or what the search found. */
  farmers: Farmer[];
  profile: UserProfile;
  isLocal: boolean;
  isOnline: boolean;
  gps: GpsFix | null;
  onSelectFarmer: (farmerId: string) => void;
  onDone: (message: string) => void;
}

/** The map of the tablet, where a field that is not registered yet can be added. */
export function TabletFieldMap({ data, farmers, profile, isLocal, isOnline, gps, onSelectFarmer, onDone }: TabletFieldMapProps) {
  /** Corners of the boundary being drawn; null while nothing is drawn. */
  const [corners, setCorners] = useState<LatLngPoint[] | null>(null);
  const [place, setPlace] = useState<NewPlace | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const ha = corners ? polygonAreaHa(corners) : 0;

  const choose = (next: NewPlace) => {
    const owner = data.farmers.find((f) => hasPlace(f) && f.polygonPoints && f.polygonPoints.length >= 3 && isInside(next.center, f.polygonPoints));
    if (owner) {
      setError(t('Bu yer allaqachon kiritilgan: {name}, {contour}.', { name: tName(owner.name), contour: owner.contourNumber }));
      return;
    }
    if (!isInsidePaxtachi(next.center.lat, next.center.lng)) {
      setError(t('Dala Paxtachi tumanidan tashqarida belgilangan.'));
      return;
    }
    setError('');
    setCorners(null);
    setPlace(next);
    window.scrollTo({ top: 0 });
  };

  const addHere = async () => {
    setLocating(true);
    const fix = await getFreshFix(gps);
    setLocating(false);
    if (fix) setCorners((list) => list && [...list, { lat: fix.lat, lng: fix.lng }]);
    setError(fix ? '' : t('GPS signali topilmadi. Ochiq joyga chiqib, qayta urining.'));
  };

  if (place)
    return (
      <NewFieldForm
        data={data}
        place={place}
        profile={profile}
        isLocal={isLocal}
        isOnline={isOnline}
        onCancel={() => setPlace(null)}
        onSaved={(message) => {
          setPlace(null);
          onDone(message);
        }}
      />
    );

  return (
    <div className="bg-surface border border-line rounded-2xl p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2 text-base font-semibold text-slate-100">
          <MapPin className="w-4 h-4 text-indigo-400" />
          {t('Paxtachi tumani dalalari xaritasi')}
        </div>
        {!corners && (
          <button type="button" onClick={() => setCorners([])} className={`${BIG} bg-emerald-500 border-emerald-200 text-slate-950`}>
            <PenLine className="w-5 h-5 shrink-0" />
            {t('Yangi dala chizish')}
          </button>
        )}
      </div>
      <p className="px-1 text-sm text-slate-300">
        {corners
          ? t('Dalaning burchaklarini xaritada ketma-ket bosing yoki dala chetida yurib «Turgan joyim»ni bosing.')
          : t('Kiritilmagan dalani qo‘shish uchun bo‘sh konturni bosing. Kontur yo‘q bo‘lsa, chegarasini o‘zingiz chizing.')}
      </p>
      {corners && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button type="button" disabled={locating} onClick={() => void addHere()} className={PLAIN}>
              <LocateFixed className="w-5 h-5 text-sky-400 shrink-0" />
              {locating ? t('Aniqlanmoqda...') : t('Turgan joyim')}
            </button>
            <button type="button" disabled={corners.length === 0} onClick={() => setCorners(corners.slice(0, -1))} className={PLAIN}>
              <Undo2 className="w-5 h-5 shrink-0" />
              {t('Orqaga qaytarish')}
            </button>
            <button
              type="button"
              onClick={() => {
                setCorners(null);
                setError('');
              }}
              className={PLAIN}
            >
              <X className="w-5 h-5 shrink-0" />
              {t('Bekor qilish')}
            </button>
            <button
              type="button"
              disabled={!(ha >= 0.1)}
              onClick={() => choose({ code: '', ha, points: corners, center: polygonCenter(corners) })}
              className={`${BIG} bg-sky-400 border-sky-200 text-slate-950`}
            >
              <Check className="w-5 h-5 shrink-0" />
              {t('Davom etish')}
            </button>
          </div>
          <p role="status" className="px-1 text-sm font-semibold text-sky-300">
            {corners.length < 3
              ? t('Belgilangan burchak: {n} ta. Kamida 3 ta kerak.', { n: corners.length })
              : t('Belgilangan burchak: {n} ta. Maydon ≈ {ha} ga.', { n: corners.length, ha })}
          </p>
        </div>
      )}
      {error && <p role="alert" className="px-1 text-sm font-semibold text-rose-300">{error}</p>}
      <PaxtachiFieldsMap
        farmers={farmers}
        registered={data.farmers}
        drawing={corners ? { points: corners, onTap: (at) => setCorners([...corners, at]) } : undefined}
        onSelectFarmer={onSelectFarmer}
        onAssignContour={(c) => choose({ code: c.code, ha: c.ha, points: c.points, center: c.center })}
        assignLabel={t('Shu dalani kiritish')}
        operatorGps={gps}
        heightClass="h-[460px] sm:h-[540px]"
        isOnline={isOnline}
      />
    </div>
  );
}

interface CropRow {
  crop: string;
  other: string;
  /** Empty for the only crop: then it takes the whole field. */
  ha: string;
}

interface NewFieldFormProps {
  data: WorkspaceData;
  place: NewPlace;
  profile: UserProfile;
  isLocal: boolean;
  isOnline: boolean;
  onCancel: () => void;
  onSaved: (message: string) => void;
}

const num = (text: string) => Math.round(Number(text.replace(',', '.')) * 10) / 10;

function NewFieldForm({ data, place, profile, isLocal, isOnline, onCancel, onSaved }: NewFieldFormProps) {
  const nearest = useMemo(() => {
    const dist = (f: Farmer) => Math.hypot(f.lat - place.center.lat, f.lng - place.center.lng);
    return data.farmers.filter(hasPlace).sort((a, b) => dist(a) - dist(b))[0]?.massif;
  }, [data.farmers, place]);
  const massifs = [...new Set([nearest, profile.assignedMassif, ...PAXTACHI_MASSIFS].filter((m): m is string => Boolean(m)))];
  const [ownerId, setOwnerId] = useState('');
  const [name, setName] = useState('');
  const [farmName, setFarmName] = useState('');
  const [code, setCode] = useState(place.code);
  const [area, setArea] = useState(String(place.ha));
  const [crops, setCrops] = useState<CropRow[]>([{ crop: '', other: '', ha: '' }]);
  const [massif, setMassif] = useState(massifs[0]);
  const [canalId, setCanalId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Listed with the worker from the register, but their field is not on the map yet
  const waiting = data.farmers.filter((f) => !hasPlace(f) && worksOn(f, profile));
  const q = name.trim().toLowerCase();
  const suggested = ownerId ? [] : waiting.filter((f) => !q || `${f.name} ${f.farmName}`.toLowerCase().includes(q)).slice(0, 6);

  const areaHa = num(area);
  const plots: CropPlot[] = crops.map((r, i) => {
    const cropType = (r.crop === OTHER_CROP_VALUE ? r.other : r.crop).trim().slice(0, 60);
    return { id: `plot_${i}`, cropType, areaHa: crops.length === 1 ? areaHa : num(r.ha), color: getCropColor(cropType || 'Paxta', i) };
  });
  const plotsHa = Math.round(plots.reduce((s, p) => s + (p.areaHa || 0), 0) * 10) / 10;
  const plain = (v: string) => v.trim().toLowerCase().replace(/^#/, '');
  const missing =
    name.trim().length < 3
      ? t('Dala egasining ismini yozing.')
      : !(areaHa >= 0.1 && areaHa <= 2000)
        ? t('Dala maydonini gektarda yozing.')
        : plots.some((p) => !p.cropType)
          ? t('Nima ekilganini tanlang.')
          : plots.some((p) => !(p.areaHa > 0))
            ? t('Har bir ekin maydonini yozing.')
            : plotsHa > areaHa + 0.05
              ? t('Ekinlar maydoni ({n} ga) dala maydonidan katta.', { n: plotsHa })
              : code.trim() && data.farmers.some((f) => f.id !== ownerId && plain(f.contourNumber) === plain(code))
                ? t('Bu kontur raqami boshqa dalada bor.')
                : '';
  const limit = missing ? 0 : calculateSuggestedLimitM3(plots);
  const setRow = (i: number, patch: Partial<CropRow>) => setCrops((list) => list.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const freeCode = () => {
    const used = new Set(data.farmers.map((f) => plain(f.contourNumber)));
    let n = 1;
    while (used.has(`y-${n}`)) n += 1;
    return `Y-${n}`;
  };

  const save = async () => {
    if (missing) return;
    setSaving(true);
    setError('');
    const now = new Date().toISOString();
    const field = {
      contourNumber: `#${(code.trim() || freeCode()).replace(/^#/, '')}`,
      massif,
      ...(canalId ? { hydropostId: canalId } : {}),
      areaHa,
      cropType: plots.reduce((a, b) => (b.areaHa > a.areaHa ? b : a)).cropType,
      cropPlots: plots,
      seasonalLimitM3: limit,
      lat: Number(place.center.lat.toFixed(6)),
      lng: Number(place.center.lng.toFixed(6)),
      polygonPoints: place.points,
      addedBy: profile.displayName,
      updatedAt: now,
    };
    try {
      if (ownerId) await patchDocRecord(isLocal, 'farmers', ownerId, field);
      else
        await saveDocRecord(isLocal, 'farmers', `farm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, {
          ...field,
          name: name.trim(),
          farmName: farmName.trim() || name.trim(),
          assignedOperatorUid: profile.uid,
          assignedOperatorName: profile.displayName,
          assignedTabletId: profile.tabletId,
          usedM3: 0,
          todayUsedM3: 0,
          flowRateLps: 0,
          status: 'closed',
          sessionStartMs: 0,
          accumulatedSeconds: 0,
          lastReason: '',
          createdAt: now,
        });
      const done = t('Dala qo‘shildi: {name}, {ha} ga.', { name: tName(name.trim()), ha: areaHa });
      onSaved(isOnline ? done : `${done} ${t('Internet yo‘q: aloqa kelgach yuboriladi.')}`);
    } catch (err) {
      setError(tData(err instanceof Error ? err.message : 'Saqlashda xatolik'));
      setSaving(false);
    }
  };

  return (
    <div className="bg-surface border border-line rounded-2xl p-5 space-y-5">
      <div>
        <h2 className="text-xl font-bold text-white">{t('Yangi dala')}</h2>
        <p className="text-sm text-slate-400">
          {place.code ? `${t('Kontur')} ${place.code} · ` : ''}
          {t('xaritada ≈ {ha} ga', { ha: place.ha })}
        </p>
      </div>

      <div className="space-y-3">
        <label className={LABEL}>
          <span>{t('Dala kimga tegishli?')}</span>
          <input
            value={name}
            maxLength={120}
            readOnly={ownerId !== ''}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('Fermerning ismi va familiyasi')}
            className={INPUT}
          />
        </label>
        {ownerId ? (
          <button type="button" onClick={() => { setOwnerId(''); setName(''); setFarmName(''); }} className={PLAIN}>
            <X className="w-5 h-5" />
            {t('Boshqa fermer')}
          </button>
        ) : (
          suggested.length > 0 && (
            <div className="space-y-2">
              <div className="text-sm text-slate-400">{t('Sizga biriktirilgan, lekin dalasi xaritada yo‘q fermerlar')}</div>
              <div className="flex flex-wrap gap-2">
                {suggested.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setOwnerId(f.id);
                      setName(f.name);
                      setFarmName(f.farmName);
                      setCanalId(f.hydropostId ?? '');
                      if (!place.code && plain(f.contourNumber)) setCode(plain(f.contourNumber).toUpperCase());
                    }}
                    className="min-h-11 px-3.5 rounded-xl bg-canvas border-2 border-slate-700 text-sm font-semibold text-slate-100"
                  >
                    {tName(f.name)}
                  </button>
                ))}
              </div>
            </div>
          )
        )}
        <label className={LABEL}>
          <span>{t('Xo‘jalik nomi')}</span>
          <input value={farmName} maxLength={160} readOnly={ownerId !== ''} onChange={(e) => setFarmName(e.target.value)} placeholder={t('Bo‘lmasa, bo‘sh qoldiring')} className={INPUT} />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className={LABEL}>
          <span>{t('Maydoni (ga)')}</span>
          <input inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} className={INPUT} />
        </label>
        <label className={LABEL}>
          <span>{t('Kontur raqami')}</span>
          <input value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} placeholder={t('Bilmasangiz, bo‘sh')} className={INPUT} />
        </label>
      </div>

      <div className="space-y-3">
        <h3 className="text-base font-bold text-white">{t('Nima ekilgan?')}</h3>
        {crops.map((row, i) => (
          <div key={i} className="space-y-2">
            <div className="flex gap-2">
              <select value={row.crop} onChange={(e) => setRow(i, { crop: e.target.value })} aria-label={t('Ekin turi')} className={`${INPUT} flex-1 min-w-0`}>
                <option value="">{t('Ekinni tanlang')}</option>
                {CROP_CATEGORIES.map((cat) => (
                  <optgroup key={cat.label} label={tData(cat.label)}>
                    {cat.items.map((crop) => (
                      <option key={crop} value={crop}>{tData(crop)}</option>
                    ))}
                  </optgroup>
                ))}
                <option value={OTHER_CROP_VALUE}>{t('Boshqa ekin (yozish)')}</option>
              </select>
              {crops.length > 1 && (
                <>
                  <input inputMode="decimal" value={row.ha} onChange={(e) => setRow(i, { ha: e.target.value })} aria-label={t('Maydoni (ga)')} placeholder={t('ga')} className={`${INPUT} !w-24 shrink-0`} />
                  <button type="button" onClick={() => setCrops(crops.filter((_, k) => k !== i))} aria-label={t('O‘chirish')} className="w-12 h-12 shrink-0 rounded-xl bg-canvas border-2 border-slate-700 text-rose-300 inline-flex items-center justify-center">
                    <Trash2 className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
            {row.crop === OTHER_CROP_VALUE && (
              <input value={row.other} maxLength={60} onChange={(e) => setRow(i, { other: e.target.value })} placeholder={t('Ekin nomini yozing...')} className={INPUT} />
            )}
          </div>
        ))}
        <button type="button" disabled={crops.length >= 10} onClick={() => setCrops([...crops, { crop: '', other: '', ha: '' }])} className={PLAIN}>
          <Plus className="w-5 h-5 text-emerald-300" />
          {t('Yana ekin qo‘shish')}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className={LABEL}>
          <span>{t('Hudud')}</span>
          <select value={massif} onChange={(e) => setMassif(e.target.value)} className={INPUT}>
            {massifs.map((m) => (
              <option key={m} value={m}>{tData(m)}</option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          <span>{t('Qaysi kanaldan suv oladi?')}</span>
          <select value={canalId} onChange={(e) => setCanalId(e.target.value)} className={INPUT}>
            <option value="">{t('Bilmayman')}</option>
            {data.hydroposts.filter((h) => h.canalNo).map((h) => (
              <option key={h.id} value={h.id}>{tData(h.name)}</option>
            ))}
          </select>
        </label>
      </div>

      <p role="status" className={`text-base font-semibold ${missing ? 'text-amber-300' : 'text-emerald-300'}`}>
        {missing || t('Tayyor. Ekin me’yori bo‘yicha mavsumiy limit ≈ {n} m³, admin o‘zgartirishi mumkin.', { n: formatM3(limit) })}
      </p>
      {error && <p role="alert" className="text-sm font-semibold text-rose-300">{error}</p>}
      <div className="grid grid-cols-2 gap-3">
        <button type="button" disabled={missing !== '' || saving} onClick={() => void save()} className={`${BIG} min-h-14 bg-sky-400 border-sky-200 text-slate-950`}>
          <Check className="w-5 h-5" />
          {saving ? t('Saqlanmoqda...') : t('Dalani saqlash')}
        </button>
        <button type="button" onClick={onCancel} className={`${PLAIN} min-h-14`}>
          {t('Bekor qilish')}
        </button>
      </div>
    </div>
  );
}
