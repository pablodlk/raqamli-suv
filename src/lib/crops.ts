import type { CropPlot, Farmer, LatLngPoint } from '../types';

export interface CropCategory {
  label: string;
  items: string[];
}

export const CROP_CATEGORIES: CropCategory[] = [
  {
    label: 'Texnik va donli ekinlar',
    items: [
      'Paxta',
      'G‘alla (Bug‘doy)',
      'Arpa',
      'Sholi',
      'Makkajo‘xori',
      'Jo‘xori',
      'Javdar',
      'Beda',
      'Kungaboqar',
      'Zig‘ir',
      'Tamaki',
      'Qand lavlagi',
    ],
  },
  {
    label: 'Dukkakli ekinlar',
    items: [
      'Soya',
      'Mosh',
      'Loviya',
      'No‘xat',
      'Yasmiq',
      'Yeryong‘oq',
    ],
  },
  {
    label: 'Sabzavot va poliz ekinlari',
    items: [
      'Kartoshka',
      'Piyoz',
      'Sarimsoq',
      'Pomidor',
      'Bodring',
      'Sabzi',
      'Karam',
      'Lavlagi',
      'Sholg‘om',
      'Turp',
      'Baqlajon',
      'Bulg‘or qalampiri',
      'Qalampir',
      'Qovoq',
      'Qovun',
      'Tarvuz',
      'Ko‘katlar',
    ],
  },
  {
    label: 'Bog‘dorchilik va uzumchilik',
    items: [
      'Uzum',
      'Olma',
      'Nok',
      'Behi',
      'Shaftoli',
      'O‘rik',
      'Gilos',
      'Olcha',
      'Olxo‘ri',
      'Anor',
      'Anjir',
      'Xurmo',
      'Yong‘oq',
      'Bodom',
      'Pista',
      'Limon',
      'Tut',
    ],
  },
];

export const ALL_CROPS: string[] = CROP_CATEGORIES.flatMap((c) => c.items);

export const OTHER_CROP_VALUE = '__other__';

const FALLBACK_CROP_COLORS = [
  '#10B981', // emerald
  '#F59E0B', // amber
  '#0EA5E9', // sky
  '#A855F7', // violet
  '#F43F5E', // rose
  '#06B6D4', // cyan
  '#F97316', // orange
  '#84CC16', // lime
];

export function getCropColor(cropType: string, index = 0): string {
  if (cropType === 'Ekin kiritilmagan') return '#64748B';
  const c = cropType.toLowerCase();
  if (c.includes('paxta')) return '#10B981';
  if (c.includes('g‘alla') || c.includes("g'alla") || c.includes('bug‘doy') || c.includes("bug'doy") || c.includes('arpa') || c.includes('javdar')) {
    return '#F59E0B';
  }
  if (c.includes('makka') || c.includes('jo‘xori') || c.includes("jo'xori")) return '#0EA5E9';
  if (c.includes('sholi')) return '#06B6D4';
  if (c.includes('beda') || c.includes('ko‘kat')) return '#84CC16';
  if (c.includes('uzum') || c.includes('bog‘') || c.includes('olma') || c.includes('shaftoli') || c.includes('o‘rik') || c.includes('anor') || c.includes('gilos') || c.includes('nok')) {
    return '#A855F7';
  }
  if (c.includes('pomidor') || c.includes('tarvuz') || c.includes('qalampir')) return '#F43F5E';
  if (c.includes('sabzi') || c.includes('qovun') || c.includes('qovoq') || c.includes('kartoshka') || c.includes('piyoz')) {
    return '#F97316';
  }
  if (c.includes('soya') || c.includes('mosh') || c.includes('loviya') || c.includes('no‘xat')) {
    return '#14B8A6';
  }
  let hash = index;
  for (let i = 0; i < c.length; i += 1) hash = (hash * 31 + c.charCodeAt(i)) | 0;
  return FALLBACK_CROP_COLORS[Math.abs(hash) % FALLBACK_CROP_COLORS.length];
}

export function shortCropLabel(cropType: string): string {
  const clean = cropType.trim();
  if (clean.toLowerCase().startsWith('g‘alla') || clean.toLowerCase().startsWith("g'alla")) {
    return 'G‘alla';
  }
  return clean;
}

export function normalizeFarmerPlots(farmer: Pick<Farmer, 'cropPlots' | 'cropType' | 'areaHa'>): CropPlot[] {
  const valid = (farmer.cropPlots ?? []).filter(
    (p) => p && typeof p.cropType === 'string' && p.cropType.trim().length > 0 && Number(p.areaHa) > 0
  );
  if (valid.length > 0) {
    return valid.map((p, idx) => ({
      ...p,
      areaHa: Math.round(Number(p.areaHa) * 10) / 10,
      color: p.color || getCropColor(p.cropType, idx),
    }));
  }
  return [
    {
      id: 'plot_main',
      cropType: farmer.cropType || 'Paxta',
      areaHa: Math.round((Number(farmer.areaHa) || 0) * 10) / 10,
      color: getCropColor(farmer.cropType || 'Paxta', 0),
    },
  ];
}

export function formatCropSplitSummary(farmer: Pick<Farmer, 'cropPlots' | 'cropType' | 'areaHa'>): string {
  const plots = normalizeFarmerPlots(farmer);
  if (plots.length <= 1) return plots[0]?.cropType ?? farmer.cropType;
  return plots.map((p) => `${shortCropLabel(p.cropType)} ${p.areaHa} ga`).join(' + ');
}

/** What the register says while nobody has entered the crop yet. */
export const NO_CROP = 'Ekin kiritilmagan';

export function matchExistingCrop(rawCrop?: string): { selected: string; custom: string } {
  const clean = (rawCrop ?? '').trim();
  if (!clean) return { selected: 'Paxta', custom: '' };
  // Not known: the worker has to choose it
  if (clean === NO_CROP) return { selected: '', custom: '' };
  const exact = ALL_CROPS.find((c) => c.toLowerCase() === clean.toLowerCase());
  if (exact) return { selected: exact, custom: '' };
  // Handle short names like "G‘alla" -> "G‘alla (Bug‘doy)"
  if (clean.toLowerCase() === 'g‘alla' || clean.toLowerCase() === "g'alla") {
    return { selected: 'G‘alla (Bug‘doy)', custom: '' };
  }
  const startsWith = ALL_CROPS.find((c) => c.toLowerCase().startsWith(clean.toLowerCase()));
  if (startsWith) return { selected: startsWith, custom: '' };
  return { selected: OTHER_CROP_VALUE, custom: clean };
}

function stableSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Generates a realistic agricultural contour quad centered at (lat, lng)
 * with area mathematically matched to `areaHa` (1 ha = 10,000 m²).
 */
export function buildDefaultFieldPolygon(
  lat: number,
  lng: number,
  areaHa: number,
  seedKey = ''
): LatLngPoint[] {
  const safeAreaM2 = Math.max(0.5, Number(areaHa) || 0) * 10000;
  const seed = stableSeed(seedKey || `${lat}_${lng}`);
  const aspect = 1.25 + ((seed % 45) / 100); // 1.25..1.69
  const widthM = Math.sqrt(safeAreaM2 * aspect);
  const heightM = safeAreaM2 / widthM;
  const angleRad = (((seed % 28) - 14) * Math.PI) / 180; // slight natural parcel tilt

  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * cosLat;

  const hw = widthM / 2;
  const hh = heightM / 2;
  // Slightly trapezoidal agricultural parcel corners
  const cornersLocal = [
    { x: -hw * 0.96, y: -hh },
    { x: hw, y: -hh * 0.94 },
    { x: hw * 0.95, y: hh },
    { x: -hw, y: hh * 0.95 },
  ];

  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);

  return cornersLocal.map(({ x, y }) => {
    const rx = x * cosA - y * sinA;
    const ry = x * sinA + y * cosA;
    return {
      lat: Number((lat + ry / mPerDegLat).toFixed(6)),
      lng: Number((lng + rx / mPerDegLng).toFixed(6)),
    };
  });
}

export const PAXTACHI_CENTER: LatLngPoint = { lat: 40.053658, lng: 65.637634 };

export const PAXTACHI_MASSIFS: string[] = [
  'Ziyovuddin massivi',
  'Sultonobod massivi',
  'G‘allaquduq massivi',
  'Burqut massivi',
];

interface LocalPoint {
  x: number;
  y: number;
}

function makeLocalProjection(points: LatLngPoint[]) {
  const lat0 =
    points.length > 0
      ? points.reduce((s, p) => s + p.lat, 0) / points.length
      : PAXTACHI_CENTER.lat;
  const lng0 =
    points.length > 0
      ? points.reduce((s, p) => s + p.lng, 0) / points.length
      : PAXTACHI_CENTER.lng;
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.max(0.2, Math.cos((lat0 * Math.PI) / 180));
  return {
    toLocal: (p: LatLngPoint): LocalPoint => ({
      x: (p.lng - lng0) * mPerDegLng,
      y: (p.lat - lat0) * mPerDegLat,
    }),
    toLatLng: (lp: LocalPoint): LatLngPoint => ({
      lat: Number((lat0 + lp.y / mPerDegLat).toFixed(6)),
      lng: Number((lng0 + lp.x / mPerDegLng).toFixed(6)),
    }),
  };
}

function signedAreaLocal(pts: LocalPoint[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/**
 * Exact geometric area of a polygon in hectares (1 ha = 10,000 m²)
 * using local tangent-plane shoelace formula.
 */
export function polygonAreaHa(points: LatLngPoint[]): number {
  if (points.length < 3) return 0;
  const proj = makeLocalProjection(points);
  const localPts = points.map(proj.toLocal);
  return Math.round((Math.abs(signedAreaLocal(localPts)) / 10000) * 10) / 10;
}

function localPolygonCentroid(pts: LocalPoint[]): LocalPoint {
  if (pts.length === 0) return { x: 0, y: 0 };
  const area = signedAreaLocal(pts);
  if (Math.abs(area) < 1e-6) {
    return {
      x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
      y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
    };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const cross = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

export function polygonCenter(points: LatLngPoint[]): LatLngPoint {
  if (points.length === 0) return PAXTACHI_CENTER;
  const proj = makeLocalProjection(points);
  return proj.toLatLng(localPolygonCentroid(points.map(proj.toLocal)));
}

/**
 * Sutherland-Hodgman clip against half-plane: dot(p, normal) <= threshold
 * (or >= threshold when keepAbove = true).
 */
function clipPolygonHalfPlane(
  poly: LocalPoint[],
  nx: number,
  ny: number,
  threshold: number,
  keepAbove: boolean
): LocalPoint[] {
  if (poly.length < 3) return [];
  const val = (p: LocalPoint) => {
    const d = p.x * nx + p.y * ny - threshold;
    return keepAbove ? -d : d;
  };
  const out: LocalPoint[] = [];
  for (let i = 0; i < poly.length; i += 1) {
    const cur = poly[i];
    const nxt = poly[(i + 1) % poly.length];
    const vc = val(cur);
    const vn = val(nxt);
    const curIn = vc <= 0;
    const nxtIn = vn <= 0;
    if (curIn && nxtIn) {
      out.push(nxt);
    } else if (curIn && !nxtIn) {
      const denom = vc - vn;
      const t = Math.abs(denom) < 1e-9 ? 0 : vc / denom;
      out.push({ x: cur.x + (nxt.x - cur.x) * t, y: cur.y + (nxt.y - cur.y) * t });
    } else if (!curIn && nxtIn) {
      const denom = vc - vn;
      const t = Math.abs(denom) < 1e-9 ? 0 : vc / denom;
      out.push({ x: cur.x + (nxt.x - cur.x) * t, y: cur.y + (nxt.y - cur.y) * t });
      out.push(nxt);
    }
  }
  return out;
}

/**
 * Picks a clean split normal along the polygon's major axis so sub-plots
 * divide the field into readable agricultural strips.
 */
function findMajorAxisNormal(localPts: LocalPoint[]): { nx: number; ny: number } {
  let maxDistSq = 0;
  let bestDx = 1;
  let bestDy = 0;
  for (let i = 0; i < localPts.length; i += 1) {
    for (let j = i + 1; j < localPts.length; j += 1) {
      const dx = localPts[j].x - localPts[i].x;
      const dy = localPts[j].y - localPts[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 > maxDistSq) {
        maxDistSq = d2;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }
  const len = Math.hypot(bestDx, bestDy) || 1;
  return { nx: bestDx / len, ny: bestDy / len };
}

export interface SubPlotGeometry {
  plot: CropPlot;
  points: LatLngPoint[];
  center: LatLngPoint;
  sharePct: number;
  color: string;
}

/**
 * Splits ANY field contour polygon (quad or irregular 6/7/9+ vertex OSM contour)
 * into area-proportional sub-polygons strictly clipped inside the outer boundary
 * using Sutherland-Hodgman half-plane clipping + binary search.
 */
export function splitPolygonByPlots(
  outerPolygon: LatLngPoint[],
  plots: CropPlot[]
): SubPlotGeometry[] {
  const safePlots =
    plots.length > 0
      ? plots
      : [{ id: 'plot_main', cropType: 'Paxta', areaHa: 1, color: '#10B981' }];
  const totalPlotHa = safePlots.reduce((s, p) => s + Math.max(0.01, Number(p.areaHa) || 0.01), 0);

  if (safePlots.length === 1 || outerPolygon.length < 3) {
    return safePlots.map((plot, idx) => ({
      plot,
      points: outerPolygon,
      center: polygonCenter(outerPolygon),
      sharePct: 100,
      color: plot.color || getCropColor(plot.cropType, idx),
    }));
  }

  const proj = makeLocalProjection(outerPolygon);
  const localOuter = outerPolygon.map(proj.toLocal);
  const totalArea = Math.abs(signedAreaLocal(localOuter));

  if (totalArea < 1) {
    return safePlots.map((plot, idx) => ({
      plot,
      points: outerPolygon,
      center: polygonCenter(outerPolygon),
      sharePct: Math.round((Math.max(0.01, Number(plot.areaHa) || 0.01) / totalPlotHa) * 100),
      color: plot.color || getCropColor(plot.cropType, idx),
    }));
  }

  const { nx, ny } = findMajorAxisNormal(localOuter);
  let minProj = Infinity;
  let maxProj = -Infinity;
  for (const p of localOuter) {
    const d = p.x * nx + p.y * ny;
    if (d < minProj) minProj = d;
    if (d > maxProj) maxProj = d;
  }

  // Binary search exact cut thresholds for each cumulative share
  const cuts: number[] = [minProj];
  let cumulativeRatio = 0;
  for (let idx = 0; idx < safePlots.length - 1; idx += 1) {
    const ratio = Math.max(0.01, Number(safePlots[idx].areaHa) || 0.01) / totalPlotHa;
    cumulativeRatio += ratio;
    const targetArea = totalArea * cumulativeRatio;
    let lo = cuts[cuts.length - 1];
    let hi = maxProj;
    for (let iter = 0; iter < 24; iter += 1) {
      const mid = (lo + hi) / 2;
      const clipped = clipPolygonHalfPlane(localOuter, nx, ny, mid, false);
      const area = Math.abs(signedAreaLocal(clipped));
      if (area < targetArea) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    cuts.push((lo + hi) / 2);
  }
  cuts.push(maxProj);

  return safePlots.map((plot, idx) => {
    const ratio = Math.max(0.01, Number(plot.areaHa) || 0.01) / totalPlotHa;
    let piece = localOuter;
    if (idx > 0) {
      piece = clipPolygonHalfPlane(piece, nx, ny, cuts[idx], true);
    }
    if (idx < safePlots.length - 1) {
      piece = clipPolygonHalfPlane(piece, nx, ny, cuts[idx + 1], false);
    }
    const finalLocal = piece.length >= 3 ? piece : localOuter;
    return {
      plot,
      points: finalLocal.map(proj.toLatLng),
      center: proj.toLatLng(localPolygonCentroid(finalLocal)),
      sharePct: Math.round(ratio * 100),
      color: plot.color || getCropColor(plot.cropType, idx),
    };
  });
}

/**
 * Seasonal irrigation norm (m³ per hectare) tailored to Samarqand / Paxtachi
 * irrigated agriculture. Used for automatic farmer limit suggestions.
 */
export function getCropWaterNormM3PerHa(cropType: string): number {
  const c = cropType.toLowerCase();
  if (c.includes('sholi')) return 11500;
  if (c.includes('beda')) return 6800;
  if (c.includes('pomidor') || c.includes('karam') || c.includes('bodring') || c.includes('baqlajon')) return 5600;
  if (c.includes('makka') || c.includes('jo‘xori') || c.includes("jo'xori") || c.includes('qand')) return 5200;
  if (c.includes('paxta')) return 4800;
  if (c.includes('piyoz') || c.includes('sabzi') || c.includes('qalampir') || c.includes('ko‘kat')) return 4800;
  if (c.includes('qovun') || c.includes('tarvuz') || c.includes('qovoq')) return 4400;
  if (c.includes('kartoshka') || c.includes('lavlagi') || c.includes('sarimsoq')) return 4200;
  if (c.includes('uzum') || c.includes('olma') || c.includes('nok') || c.includes('behi') || c.includes('shaftoli') || c.includes('o‘rik') || c.includes('anor') || c.includes('gilos') || c.includes('olcha') || c.includes('olxo‘ri') || c.includes('yong‘oq') || c.includes('bodom') || c.includes('limon') || c.includes('anjir') || c.includes('xurmo') || c.includes('pista') || c.includes('tut')) {
    return 3800;
  }
  if (c.includes('g‘alla') || c.includes("g'alla") || c.includes('bug‘doy') || c.includes("bug'doy") || c.includes('arpa') || c.includes('javdar')) {
    return 3200;
  }
  if (c.includes('soya') || c.includes('mosh') || c.includes('loviya') || c.includes('no‘xat') || c.includes('yasmiq') || c.includes('yeryong‘oq')) {
    return 2800;
  }
  return 4000;
}

export function calculateSuggestedLimitM3(
  farmerOrPlots: Pick<Farmer, 'cropPlots' | 'cropType' | 'areaHa'> | CropPlot[],
  fallbackAreaHa?: number
): number {
  const plots = Array.isArray(farmerOrPlots)
    ? farmerOrPlots
    : normalizeFarmerPlots(farmerOrPlots);
  const total = plots.reduce(
    (sum, p) => sum + Math.max(0.1, Number(p.areaHa) || 0) * getCropWaterNormM3PerHa(p.cropType),
    0
  );
  if (total > 0) return Math.max(1000, Math.round(total / 100) * 100);
  const area = Math.max(0.1, fallbackAreaHa ?? 1);
  return Math.max(1000, Math.round((area * 4000) / 100) * 100);
}

