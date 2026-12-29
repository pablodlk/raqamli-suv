// A field a worker marks on the map of their tablet. Nothing the tablet says about water is taken from here.
import { isInsidePaxtachi } from '../src/lib/paxtachiBoundary.ts';

type Rec = { id: string; [key: string]: unknown };

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isPoint = (v: unknown): v is { lat: number; lng: number } => {
  const p = v as { lat?: unknown; lng?: unknown } | null;
  return Number.isFinite(p?.lat) && Number.isFinite(p?.lng);
};

/** A listed farmer whose field is not on the map yet may be given one by their worker. */
export const isNewPlace = (farmer: Rec | undefined, payload: Record<string, unknown>): boolean =>
  farmer !== undefined && !farmer.lat && !farmer.lng && Boolean(payload.lat);

/** The checked description of the field, or why it cannot be accepted. */
export function fieldFromTablet(payload: Record<string, unknown>, farmers: Rec[], canalIds: Set<string>, ownId: string): Record<string, unknown> | string {
  const { lat, lng, areaHa, seasonalLimitM3 } = payload;
  if (!isPoint({ lat, lng }) || !isInsidePaxtachi(lat as number, lng as number)) return 'Dala Paxtachi tumanidan tashqarida belgilangan.';
  if (typeof areaHa !== 'number' || !(areaHa >= 0.1 && areaHa <= 2000)) return 'Dala maydoni noto‘g‘ri kiritilgan.';
  const points = Array.isArray(payload.polygonPoints) ? payload.polygonPoints : [];
  if (points.length < 3 || points.length > 400 || !points.every(isPoint)) return 'Dala chegarasi belgilanmagan.';
  const cropPlots = (Array.isArray(payload.cropPlots) ? payload.cropPlots.slice(0, 10) : []).flatMap((raw: unknown, i) => {
    const p = raw as { cropType?: unknown; areaHa?: unknown; color?: unknown } | null;
    const cropType = text(p?.cropType, 60);
    return cropType && typeof p?.areaHa === 'number' && p.areaHa > 0
      ? [{ id: `plot_${Date.now()}_${i}`, cropType, areaHa: p.areaHa, color: /^#[0-9a-f]{6}$/i.test(String(p.color)) ? p.color : '#10B981' }]
      : [];
  });
  if (cropPlots.length === 0 || cropPlots.reduce((s, p) => s + p.areaHa, 0) > areaHa + 0.05) return 'Ekin turi yoki uning maydoni noto‘g‘ri kiritilgan.';
  const wanted = `#${text(payload.contourNumber, 20).replace(/^#/, '')}`;
  const taken = new Set(farmers.filter((f) => f.id !== ownId).map((f) => String(f.contourNumber).toLowerCase()));
  // Two tablets without internet may have chosen the same number; the field itself must not be lost
  let contourNumber = wanted;
  for (let n = 2; taken.has(contourNumber.toLowerCase()); n += 1) contourNumber = `${wanted}-${n}`;
  return {
    contourNumber,
    massif: text(payload.massif, 80),
    lat,
    lng,
    areaHa,
    polygonPoints: points.map((p) => ({ lat: p.lat, lng: p.lng })),
    cropType: cropPlots.reduce((a, b) => (b.areaHa > a.areaHa ? b : a)).cropType,
    cropPlots,
    seasonalLimitM3: typeof seasonalLimitM3 === 'number' && seasonalLimitM3 >= 0 && seasonalLimitM3 <= 50_000_000 ? Math.round(seasonalLimitM3) : 0,
    ...(typeof payload.hydropostId === 'string' && canalIds.has(payload.hydropostId) ? { hydropostId: payload.hydropostId } : {}),
  };
}

export const farmerNames = (payload: Record<string, unknown>): { name: string; farmName: string } => {
  const name = text(payload.name, 120);
  return { name, farmName: text(payload.farmName, 160) || name };
};
