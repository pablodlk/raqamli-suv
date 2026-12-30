/// <reference types="google.maps" />
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Layers, LocateFixed, Navigation } from 'lucide-react';
import {
  buildDefaultFieldPolygon,
  normalizeFarmerPlots,
  polygonCenter,
  shortCropLabel,
  splitPolygonByPlots,
  type SubPlotGeometry,
} from '../lib/crops';
import {
  PAXTACHI_FARMLAND_CONTOURS,
  type PaxtachiFarmlandContour,
} from '../lib/paxtachiContours';
import {
  PAXTACHI_BOUNDARY_CCW,
  PAXTACHI_BOUNDS,
  PAXTACHI_CAMERA_RESTRICTION,
  PAXTACHI_DISTRICT_CENTER,
  PAXTACHI_MASK_OUTER_CW,
  isInsidePaxtachi,
} from '../lib/paxtachiBoundary';
import { haText } from '../lib/fieldText';
import { hasPlace, haversineDistanceMeters } from '../lib/geo';
import { t, tData, useLang, tName } from '../lib/i18n';
import type { Farmer, LatLngPoint, WaterAction } from '../types';
import type { PhotoPoint } from '../lib/photoPoints';
import { FieldInfo } from './FieldInfo';
import { CAPTION_CLASS, LeafletMap, type CaptionSide, type MapLabel, type MapShape } from './LeafletMap';

const NO_PHOTOS: PhotoPoint[] = [];

/** Captions point away from each other: photos of one irrigation are often taken at the same gate. */
function captionSide(p: PhotoPoint, all: PhotoPoint[]): CaptionSide {
  const rank = [...all].sort((a, b) => b.lat - a.lat).findIndex((x) => x.id === p.id);
  if (rank === 0) return 'above';
  if (rank === all.length - 1) return 'below';
  return rank % 2 === 1 ? 'right' : 'left';
}

interface FieldContourMapProps {
  photoPoints?: PhotoPoint[];
  farmer: Farmer;
  operatorGps?: { lat: number; lng: number; accuracy?: number } | null;
  selectedPlotId?: string;
  onSelectPlot?: (plotId: string) => void;
  heightClass?: string;
  isOnline?: boolean;
  compact?: boolean;
}

const DISTRICT_CORNERS: LatLngPoint[] = [
  { lat: PAXTACHI_BOUNDS.south, lng: PAXTACHI_BOUNDS.west },
  { lat: PAXTACHI_BOUNDS.north, lng: PAXTACHI_BOUNDS.east },
];

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() ?? '';

/**
 * Masks out everything outside the exact OpenStreetMap boundary of Paxtachi tumani
 * so only Paxtachi remains visible, framed by a subtle glowing sky-blue border.
 */
function PaxtachiDistrictMask() {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  useEffect(() => {
    if (!map || !mapsLib) return;

    // Opaque cutout mask hiding neighboring districts outside Paxtachi
    const maskPoly = new mapsLib.Polygon({
      paths: [PAXTACHI_MASK_OUTER_CW, PAXTACHI_BOUNDARY_CCW],
      strokeOpacity: 0,
      fillColor: '#0B1120',
      fillOpacity: 1,
      clickable: false,
      zIndex: 15,
      map,
    });

    // Soft outer glow around Paxtachi border
    const borderGlow = new mapsLib.Polygon({
      paths: PAXTACHI_BOUNDARY_CCW,
      strokeColor: '#0EA5E9',
      strokeOpacity: 0.35,
      strokeWeight: 7,
      fillOpacity: 0,
      clickable: false,
      zIndex: 16,
      map,
    });

    // Crisp inner rim around Paxtachi border
    const borderRim = new mapsLib.Polygon({
      paths: PAXTACHI_BOUNDARY_CCW,
      strokeColor: '#38BDF8',
      strokeOpacity: 0.95,
      strokeWeight: 2,
      fillOpacity: 0,
      clickable: false,
      zIndex: 17,
      map,
    });

    return () => {
      maskPoly.setMap(null);
      borderGlow.setMap(null);
      borderRim.setMap(null);
    };
  }, [map, mapsLib]);

  return null;
}

interface ContourOverlaysProps {
  farmerKey: string;
  outerPolygon: LatLngPoint[];
  subPlots: SubPlotGeometry[];
  subPlotsKey: string;
  selectedPlotId: string;
  onSelectPlotRef: React.MutableRefObject<((plotId: string) => void) | undefined>;
  operatorLat?: number;
  operatorLng?: number;
  fitTrigger: number;
}

function ContourOverlays({
  farmerKey,
  outerPolygon,
  subPlots,
  subPlotsKey,
  selectedPlotId,
  onSelectPlotRef,
  operatorLat,
  operatorLng,
  fitTrigger,
}: ContourOverlaysProps) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const mapsLib = useMapsLibrary('maps');
  const polygonsRef = useRef<google.maps.Polygon[]>([]);
  const outerLineRef = useRef<google.maps.Polygon | null>(null);

  // Draw outer field boundary and crop sub-plot polygons imperatively
  useEffect(() => {
    if (!map || !mapsLib) return;

    // Clear previous overlays
    for (const p of polygonsRef.current) p.setMap(null);
    polygonsRef.current = [];
    if (outerLineRef.current) {
      outerLineRef.current.setMap(null);
      outerLineRef.current = null;
    }

    // Outer dashed-feel crisp contour rim
    const outerPoly = new mapsLib.Polygon({
      paths: outerPolygon,
      strokeColor: '#F8FAFC',
      strokeOpacity: 0.9,
      strokeWeight: 2,
      fillColor: '#0F172A',
      fillOpacity: 0.08,
      clickable: false,
      zIndex: 1,
      map,
    });
    outerLineRef.current = outerPoly;

    // Individual crop sub-plots
    const created: google.maps.Polygon[] = [];
    for (const sub of subPlots) {
      const isSelected = Boolean(selectedPlotId) && selectedPlotId === sub.plot.id;
      const poly = new mapsLib.Polygon({
        paths: sub.points,
        strokeColor: isSelected ? '#FFFFFF' : sub.color,
        strokeOpacity: isSelected ? 1 : 0.95,
        strokeWeight: isSelected ? 3.5 : 2,
        fillColor: sub.color,
        fillOpacity: isSelected ? 0.56 : 0.34,
        clickable: true,
        zIndex: isSelected ? 10 : 4,
        map,
      });
      poly.addListener('click', () => {
        onSelectPlotRef.current?.(sub.plot.id);
      });
      created.push(poly);
    }
    polygonsRef.current = created;

    return () => {
      for (const p of created) p.setMap(null);
      outerPoly.setMap(null);
    };
    // Depend only on primitive serialized keys
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, mapsLib, farmerKey, subPlotsKey, selectedPlotId]);

  // Fit bounds cleanly when farmer changes, container stabilizes, or user taps recenter
  useEffect(() => {
    if (!map || !coreLib || outerPolygon.length === 0) return;
    const applyFit = () => {
      const bounds = new coreLib.LatLngBounds();
      for (const pt of outerPolygon) bounds.extend(pt);
      if (
        typeof operatorLat === 'number' &&
        typeof operatorLng === 'number' &&
        Number.isFinite(operatorLat) &&
        Number.isFinite(operatorLng)
      ) {
        const dist = haversineDistanceMeters(
          operatorLat,
          operatorLng,
          outerPolygon[0].lat,
          outerPolygon[0].lng
        );
        if (dist <= 3000) {
          bounds.extend({ lat: operatorLat, lng: operatorLng });
        }
      }
      map.fitBounds(bounds, { top: 52, right: 48, bottom: 52, left: 48 });
    };
    applyFit();
    const timer = window.setTimeout(applyFit, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, coreLib, farmerKey, subPlotsKey, fitTrigger]);

  return null;
}

export function FieldContourMap(props: FieldContourMapProps) {
  useLang();
  if (hasPlace(props.farmer)) return <PlacedFieldMap {...props} />;
  return (
    <div className="p-5 rounded-xl bg-canvas border border-line text-center text-xs text-slate-400">
      {t('Dalaning xaritadagi joyi hali belgilanmagan')}
    </div>
  );
}

function PlacedFieldMap({
  farmer,
  operatorGps,
  selectedPlotId = '',
  onSelectPlot,
  heightClass = 'h-[300px] sm:h-[340px]',
  isOnline = true,
  compact = false,
  photoPoints = NO_PHOTOS,
}: FieldContourMapProps) {
  const lang = useLang();
  const [mapType, setMapType] = useState<'hybrid' | 'roadmap'>('hybrid');
  const [fitTrigger, setFitTrigger] = useState(0);
  const onSelectPlotRef = useRef(onSelectPlot);
  onSelectPlotRef.current = onSelectPlot;

  const plots = useMemo(() => normalizeFarmerPlots(farmer), [farmer]);

  const outerPolygon = useMemo(() => {
    if (farmer.polygonPoints && farmer.polygonPoints.length >= 3) {
      return farmer.polygonPoints;
    }
    return buildDefaultFieldPolygon(farmer.lat, farmer.lng, farmer.areaHa, farmer.id);
  }, [farmer.areaHa, farmer.id, farmer.lat, farmer.lng, farmer.polygonPoints]);

  const subPlots = useMemo(
    () => splitPolygonByPlots(outerPolygon, plots),
    [outerPolygon, plots]
  );

  const center = useMemo(() => polygonCenter(outerPolygon), [outerPolygon]);

  const subPlotsKey = useMemo(
    () =>
      subPlots
        .map((s) => `${s.plot.id}:${s.plot.cropType}:${s.plot.areaHa}:${s.color}`)
        .join('|'),
    [subPlots]
  );

  const farmerKey = `${farmer.id}:${farmer.areaHa}:${farmer.lat}:${farmer.lng}:${outerPolygon.length}`;

  const distanceToFieldM = useMemo(() => {
    if (!operatorGps) return null;
    return haversineDistanceMeters(operatorGps.lat, operatorGps.lng, center.lat, center.lng);
  }, [center.lat, center.lng, operatorGps]);

  const activeSubPlot = useMemo(
    () => subPlots.find((s) => s.plot.id === selectedPlotId) ?? null,
    [selectedPlotId, subPlots]
  );

  // Google Maps needs internet; the Leaflet map draws the fields over cached tiles without it
  const useGoogle = Boolean(MAPS_API_KEY) && isOnline;

  const leafletShapes = useMemo<MapShape[]>(
    () => [
      { id: 'outer', points: outerPolygon, stroke: '#F8FAFC', weight: 4 },
      ...subPlots.map((sub) => ({
        id: sub.plot.id,
        points: sub.points,
        stroke: selectedPlotId === sub.plot.id ? '#FFFFFF' : sub.color,
        weight: selectedPlotId === sub.plot.id ? 4 : 2,
        fill: sub.color,
        fillOpacity: selectedPlotId === sub.plot.id ? 0.6 : 0.4,
        onClick: () => onSelectPlotRef.current?.(sub.plot.id),
      })),
      ...photoPoints.map((p) => ({ id: `line_${p.id}`, points: [p, p.field], stroke: '#FFFFFF', weight: 2, dashedLine: true })),
    ],
    [outerPolygon, photoPoints, selectedPlotId, subPlots]
  );
  const leafletLabels = useMemo<MapLabel[]>(
    () => [
      // Crop names would cover the photo places
      ...(photoPoints.length > 0 ? [] : subPlots).map((sub) => ({
        id: sub.plot.id,
        at: sub.center,
        lines: [tData(shortCropLabel(sub.plot.cropType)), `${haText(sub.plot.areaHa)}`],
        color: sub.color,
        selected: selectedPlotId === sub.plot.id,
        onClick: () => onSelectPlotRef.current?.(sub.plot.id),
      })),
      ...(farmer.gateLat !== undefined && farmer.gateLng !== undefined
        ? [
            {
              id: 'gate',
              at: { lat: farmer.gateLat, lng: farmer.gateLng },
              lines: [t('Suv ochish joyi')],
              color: '#10B981',
            },
          ]
        : []),
      ...photoPoints.map((p) => ({
        id: p.id,
        at: p,
        lines: [p.title],
        color: p.known ? '#10B981' : '#EF4444',
        camera: true,
        captionSide: captionSide(p, photoPoints),
      })),
    ],
    [farmer.gateLat, farmer.gateLng, photoPoints, selectedPlotId, subPlots, lang]
  );

  return (
    <div className="space-y-2.5">
      {/* Top control bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm sm:text-base font-bold text-slate-100 inline-flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-sky-400" />
            {t('Kontur')} {farmer.contourNumber}
          </span>
          <span className="font-mono tabular-nums text-sm sm:text-base font-bold text-sky-300">
            {haText(farmer.areaHa)}
          </span>
          {distanceToFieldM !== null && (
            <span
              className={`font-mono tabular-nums text-xs sm:text-sm font-bold inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border ${
                distanceToFieldM <= 500
                  ? 'text-emerald-200 border-emerald-400/60 bg-emerald-500/20'
                  : 'text-amber-200 border-amber-400/60 bg-amber-500/15'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              {distanceToFieldM < 1000
                ? `${distanceToFieldM} m`
                : `${(distanceToFieldM / 1000).toFixed(1)} km`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-700 bg-canvas p-1 gap-1">
            <button
              type="button"
              onClick={() => setMapType('hybrid')}
              className={`h-8 px-3 rounded-lg text-xs sm:text-sm font-bold transition-all ${
                mapType === 'hybrid'
                  ? 'bg-sky-500 text-slate-950 shadow-sm ring-1 ring-white/70'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {t('Sun’iy yo‘ldosh')}
            </button>
            <button
              type="button"
              onClick={() => setMapType('roadmap')}
              className={`h-8 px-3 rounded-lg text-xs sm:text-sm font-bold transition-all ${
                mapType === 'roadmap'
                  ? 'bg-sky-500 text-slate-950 shadow-sm ring-1 ring-white/70'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {t('Sxema')}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setFitTrigger((v) => v + 1)}
            className="h-10 w-10 rounded-xl border border-slate-600 bg-canvas hover:border-sky-400 text-sky-300 flex items-center justify-center"
            title={t('Dalani markazlashtirish')}
          >
            <LocateFixed className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Interactive map canvas (explicit height required by CF2) */}
      <div className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-line bg-canvas`}>
        {useGoogle ? (
        <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="uz" region="UZ">
          <GoogleMap
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            defaultCenter={center}
            defaultZoom={16}
            minZoom={10}
            restriction={{
              latLngBounds: PAXTACHI_CAMERA_RESTRICTION,
              strictBounds: false,
            }}
            backgroundColor="#0B1120"
            mapTypeId={mapType}
            gestureHandling="greedy"
            streetViewControl={false}
            mapTypeControl={false}
            fullscreenControl={false}
            className="w-full h-full"
          >
            <PaxtachiDistrictMask />
            <ContourOverlays
              farmerKey={farmerKey}
              outerPolygon={outerPolygon}
              subPlots={subPlots}
              subPlotsKey={subPlotsKey}
              selectedPlotId={selectedPlotId}
              onSelectPlotRef={onSelectPlotRef}
              operatorLat={operatorGps?.lat}
              operatorLng={operatorGps?.lng}
              fitTrigger={fitTrigger}
            />

            {/* Sub-plot area & crop labels */}
            {(photoPoints.length > 0 ? [] : subPlots).map((sub) => {
              const isSelected = selectedPlotId === sub.plot.id;
              return (
                <AdvancedMarker
                  key={`lbl_${farmer.id}_${sub.plot.id}`}
                  position={sub.center}
                  onClick={() => onSelectPlot?.(sub.plot.id)}
                  title={`${sub.plot.cropType} — ${sub.plot.areaHa} ga (${sub.sharePct}%)`}
                  zIndex={isSelected ? 30 : 20}
                >
                  <div
                    className={`px-3 py-1.5 rounded-xl text-center shadow-xl border-2 transition-transform cursor-pointer select-none ${
                      isSelected
                        ? 'bg-slate-950 border-white scale-105'
                        : 'bg-slate-950/90 border-slate-400/70 hover:scale-105'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: sub.color }}
                      />
                      <span className="text-xs sm:text-sm font-bold text-white leading-none">
                        {tData(shortCropLabel(sub.plot.cropType))}
                      </span>
                    </div>
                    <div className="text-xs font-mono tabular-nums font-bold text-sky-300 leading-tight mt-0.5 whitespace-nowrap">
                      {haText(sub.plot.areaHa)}
                    </div>
                  </div>
                </AdvancedMarker>
              );
            })}

            {/* Operator live GPS pin */}
            {photoPoints.map((p) => (
              <AdvancedMarker
                key={`photo_${p.id}`}
                position={p}
                title={p.title}
                zIndex={50}
              >
                <div
                  className="relative w-8 h-8 rounded-full border-2 border-white flex items-center justify-center"
                  style={{ backgroundColor: p.known ? '#10B981' : '#EF4444' }}
                >
                  📷
                  <span
                    className={`absolute ${CAPTION_CLASS[captionSide(p, photoPoints)]} px-2 py-0.5 rounded whitespace-nowrap text-[11px] font-semibold`}
                    style={{ color: '#fff', background: 'rgba(2,6,23,.9)' }}
                  >
                    {p.title}
                  </span>
                </div>
              </AdvancedMarker>
            ))}

            {operatorGps && (
              <AdvancedMarker
                position={{ lat: operatorGps.lat, lng: operatorGps.lng }}
                title={`Sizning GPS joylashuvingiz (±${operatorGps.accuracy ?? 3}m)`}
                zIndex={40}
              >
                <div className="relative flex items-center justify-center">
                  <span className="absolute w-7 h-7 rounded-full bg-sky-400/35 animate-ping" />
                  <span className="relative w-3.5 h-3.5 rounded-full bg-sky-400 border-2 border-white shadow-md" />
                </div>
              </AdvancedMarker>
            )}
          </GoogleMap>
        </APIProvider>
        ) : (
          <LeafletMap
            satellite={mapType === 'hybrid'}
            shapes={leafletShapes}
            labels={leafletLabels}
            gps={operatorGps}
            fitPoints={[...outerPolygon, ...photoPoints]}
            fitKey={`${farmerKey}:${fitTrigger}:${photoPoints.map((p) => p.id).join()}`}
          />
        )}

        <div className="pointer-events-none absolute right-3 top-3 px-3 py-1.5 rounded-xl bg-slate-950/90 border border-slate-500/80 text-sm text-slate-100 flex items-center gap-2 shadow-lg">
          <span className="font-bold text-white">{farmer.contourNumber}</span>
          <span className="font-mono tabular-nums text-sky-300 font-bold">
            {haText(farmer.areaHa)}
          </span>
        </div>

        {activeSubPlot && (
          <div className="pointer-events-none absolute left-3 bottom-3 px-3 py-1.5 rounded-xl bg-slate-950/95 border-2 border-white/80 text-sm text-slate-100 flex items-center gap-2 shadow-lg">
            <span
              className="w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: activeSubPlot.color }}
            />
            <span className="font-bold">{tData(shortCropLabel(activeSubPlot.plot.cropType))}</span>
            <span className="font-mono tabular-nums font-bold text-sky-300">
              {haText(activeSubPlot.plot.areaHa)}
            </span>
          </div>
        )}
      </div>

      {/* Split-crop interactive color legend */}
      {!compact && (
        <div className="space-y-2">
          {subPlots.length > 1 && (
            <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-canvas border border-slate-700">
              {subPlots.map((sub) => (
                <div
                  key={`bar_${sub.plot.id}`}
                  className="h-full transition-all"
                  style={{
                    width: `${sub.sharePct}%`,
                    backgroundColor: sub.color,
                  }}
                />
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {subPlots.map((sub) => {
              const isSelected = selectedPlotId === sub.plot.id;
              return (
                <button
                  key={`leg_${sub.plot.id}`}
                  type="button"
                  onClick={() => onSelectPlot?.(sub.plot.id)}
                  className={`h-10 px-3.5 rounded-xl border-2 text-sm font-bold inline-flex items-center gap-2 transition-all ${
                    isSelected
                      ? 'bg-slate-800 border-white text-white ring-2 ring-sky-400/50'
                      : 'bg-canvas border-slate-700 text-slate-200 hover:border-slate-400'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: sub.color }}
                  />
                  <span>{tData(shortCropLabel(sub.plot.cropType))}</span>
                  <span className="font-mono tabular-nums text-sky-300">
                    {haText(sub.plot.areaHa)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── District Overview Map: Samarqand viloyati, Paxtachi tumani ─────────────────── */

const STATUS_STROKE: Record<Farmer['status'], string> = {
  open: '#10B981',
  paused: '#F59E0B',
  closed: '#94A3B8',
  over_limit: '#F43F5E',
};

/** On the dark-blue scheme a field without water is only a white outline. */
const SCHEME_STROKE: Record<Farmer['status'], string> = { ...STATUS_STROKE, closed: '#FFFFFF' };

const FREE_ON_SCHEME = '#FDE68A';

interface DistrictOverlaysProps {
  farmers: Farmer[];
  farmersKey: string;
  selectedFarmerId: string;
  onSelectFarmerRef: React.MutableRefObject<((farmerId: string) => void) | undefined>;
  showAllContours: boolean;
  availableContours: PaxtachiFarmlandContour[];
  selectedBgId: string;
  onSelectBgRef: React.MutableRefObject<(contour: PaxtachiFarmlandContour) => void>;
  fitTrigger: number;
}

function DistrictOverlays({
  farmers,
  farmersKey,
  selectedFarmerId,
  onSelectFarmerRef,
  showAllContours,
  availableContours,
  selectedBgId,
  onSelectBgRef,
  fitTrigger,
}: DistrictOverlaysProps) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const mapsLib = useMapsLibrary('maps');
  const polygonsRef = useRef<google.maps.Polygon[]>([]);
  const bgPolygonsRef = useRef<google.maps.Polygon[]>([]);

  // Draw optional verified Paxtachi background farmland contours (unassigned real OSM parcels)
  useEffect(() => {
    if (!map || !mapsLib) return;
    for (const p of bgPolygonsRef.current) p.setMap(null);
    bgPolygonsRef.current = [];
    if (!showAllContours) return;

    const created: google.maps.Polygon[] = [];
    for (const c of availableContours) {
      const isSelected = selectedBgId === c.id;
      const poly = new mapsLib.Polygon({
        paths: c.points,
        strokeColor: isSelected ? '#FFFFFF' : '#38BDF8',
        strokeOpacity: isSelected ? 1 : 0.78,
        strokeWeight: isSelected ? 3 : 1.3,
        fillColor: isSelected ? '#10B981' : '#0EA5E9',
        fillOpacity: isSelected ? 0.34 : 0.1,
        clickable: true,
        zIndex: isSelected ? 8 : 1,
        map,
      });
      poly.addListener('click', () => {
        onSelectBgRef.current(c);
      });
      created.push(poly);
    }
    bgPolygonsRef.current = created;

    return () => {
      for (const p of created) p.setMap(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, mapsLib, showAllContours, selectedBgId, availableContours]);

  useEffect(() => {
    if (!map || !mapsLib) return;
    for (const p of polygonsRef.current) p.setMap(null);
    polygonsRef.current = [];

    const created: google.maps.Polygon[] = [];
    for (const f of farmers) {
      const outer =
        f.polygonPoints && f.polygonPoints.length >= 3
          ? f.polygonPoints
          : buildDefaultFieldPolygon(f.lat, f.lng, f.areaHa, f.id);
      const plots = normalizeFarmerPlots(f);
      const subs = splitPolygonByPlots(outer, plots);
      const isSelected = Boolean(selectedFarmerId) && selectedFarmerId === f.id;
      const borderCol = isSelected ? '#FFFFFF' : STATUS_STROKE[f.status];

      // Outer field contour rim colored by irrigation status
      const rim = new mapsLib.Polygon({
        paths: outer,
        strokeColor: borderCol,
        strokeOpacity: 1,
        strokeWeight: isSelected ? 3.5 : 2.5,
        fillOpacity: 0,
        clickable: true,
        zIndex: isSelected ? 14 : 5,
        map,
      });
      rim.addListener('click', () => {
        onSelectFarmerRef.current?.(f.id);
      });
      created.push(rim);

      // Proportional crop fills strictly clipped inside the contour
      for (const sub of subs) {
        const poly = new mapsLib.Polygon({
          paths: sub.points,
          strokeColor: sub.color,
          strokeOpacity: 0.85,
          strokeWeight: 1.2,
          fillColor: sub.color,
          fillOpacity: isSelected ? 0.58 : 0.4,
          clickable: true,
          zIndex: isSelected ? 12 : 4,
          map,
        });
        poly.addListener('click', () => {
          onSelectFarmerRef.current?.(f.id);
        });
        created.push(poly);
      }
    }
    polygonsRef.current = created;

    return () => {
      for (const p of created) p.setMap(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, mapsLib, farmersKey, selectedFarmerId]);

  useEffect(() => {
    if (!map || !coreLib) return;
    const applyFit = () => {
      const bounds = new coreLib.LatLngBounds(
        { lat: PAXTACHI_BOUNDS.south, lng: PAXTACHI_BOUNDS.west },
        { lat: PAXTACHI_BOUNDS.north, lng: PAXTACHI_BOUNDS.east }
      );
      map.fitBounds(bounds, { top: 20, right: 20, bottom: 20, left: 20 });
    };
    applyFit();
    const timer = window.setTimeout(applyFit, 160);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, coreLib, fitTrigger]);

  return null;
}

export interface PaxtachiFieldsMapProps {
  farmers: Farmer[];
  selectedFarmerId?: string;
  onSelectFarmer?: (farmerId: string) => void;
  /** When given, a click first shows the field's irrigation record over the map. */
  waterActions?: WaterAction[];
  onAssignContour?: (contour: PaxtachiFarmlandContour) => void;
  assignLabel?: string;
  /** Everybody's fields when `farmers` is only a part of them: their contours are not free. */
  registered?: Farmer[];
  /** A new boundary being marked corner by corner; other taps do nothing meanwhile. */
  drawing?: { points: LatLngPoint[]; onTap: (at: LatLngPoint) => void };
  operatorGps?: { lat: number; lng: number; accuracy?: number } | null;
  heightClass?: string;
  isOnline?: boolean;
  title?: string;
}

export function PaxtachiFieldsMap({
  farmers: everyone,
  selectedFarmerId = '',
  onSelectFarmer,
  waterActions,
  onAssignContour,
  assignLabel = t('Fermer biriktirish'),
  registered = everyone,
  drawing,
  operatorGps,
  heightClass = 'h-[320px] sm:h-[360px]',
  isOnline = true,
  title = t('Samarqand viloyati, Paxtachi tumani'),
}: PaxtachiFieldsMapProps) {
  const farmers = useMemo(() => everyone.filter(hasPlace), [everyone]);
  const lang = useLang();
  const [mapType, setMapType] = useState<'hybrid' | 'roadmap'>('hybrid');
  const [showAllContours, setShowAllContours] = useState(true);
  const [selectedBg, setSelectedBg] = useState<PaxtachiFarmlandContour | null>(null);
  const [zoomLevel, setZoomLevel] = useState(12);
  const [fitTrigger, setFitTrigger] = useState(0);
  const onSelectFarmerRef = useRef(onSelectFarmer);
  const [picked, setPicked] = useState<{ id: string; key: string } | null>(null);
  const pickedFarmer = farmers.find((f) => f.id === picked?.id);
  onSelectFarmerRef.current = waterActions
    ? (id) => {
        setSelectedBg(null);
        setPicked({ id, key: `${id}:${Date.now()}` });
      }
    : onSelectFarmer;
  const highlightedId = pickedFarmer?.id ?? selectedFarmerId;
  const scheme = mapType === 'roadmap';
  const statusColor = scheme ? SCHEME_STROKE : STATUS_STROKE;
  const fieldInfo = pickedFarmer && waterActions && (
    <FieldInfo
      farmer={pickedFarmer}
      waterActions={waterActions}
      onDetails={
        onSelectFarmer &&
        (() => {
          setPicked(null);
          onSelectFarmer(pickedFarmer.id);
        })
      }
    />
  );
  const onSelectBgRef = useRef((contour: PaxtachiFarmlandContour) => {
    setSelectedBg(contour);
  });
  onSelectBgRef.current = (contour: PaxtachiFarmlandContour) => {
    setSelectedBg(contour);
  };

  const farmersKey = useMemo(
    () =>
      farmers
        .map(
          (f) =>
            `${f.id}:${f.status}:${f.areaHa}:${f.lat}:${f.lng}:${(f.cropPlots ?? []).length}:${(f.polygonPoints ?? []).length}`
        )
        .join('|'),
    [farmers]
  );

  // Keep only unassigned contours strictly inside Paxtachi district boundary
  const availableContours = useMemo(() => {
    const usedCodes = new Set(
      registered.map((f) => f.contourNumber.trim().toLowerCase().replace(/^#/, ''))
    );
    return PAXTACHI_FARMLAND_CONTOURS.filter((c) => {
      if (!isInsidePaxtachi(c.center.lat, c.center.lng)) return false;
      const codeNorm = c.code.trim().toLowerCase().replace(/^#/, '');
      if (usedCodes.has(codeNorm)) return false;
      const nearFarmer = registered.some(
        (f) =>
          Math.abs(f.lat - c.center.lat) < 0.0005 &&
          Math.abs(f.lng - c.center.lng) < 0.0005
      );
      return !nearFarmer;
    });
  }, [registered]);

  const totalHa = useMemo(
    () => farmers.reduce((s, f) => s + (f.areaHa || 0), 0),
    [farmers]
  );

  const allContoursTotalHa = useMemo(
    () => availableContours.reduce((s, c) => s + c.ha, 0),
    [availableContours]
  );

  // Google Maps needs internet; the Leaflet map draws the fields over cached tiles without it
  const useGoogle = Boolean(MAPS_API_KEY) && isOnline && !drawing;

  const leafletShapes = useMemo<MapShape[]>(() => {
    const free = showAllContours ? availableContours : [];
    return [
      ...free.map((c) => ({
        id: c.id,
        points: c.points,
        stroke: selectedBg?.id === c.id ? '#059669' : scheme ? FREE_ON_SCHEME : '#0284C7',
        weight: selectedBg?.id === c.id ? 4 : 1.5,
        fill: selectedBg?.id === c.id ? '#10B981' : scheme ? FREE_ON_SCHEME : '#0EA5E9',
        // An invisible fill still takes the click
        fillOpacity: selectedBg?.id === c.id ? 0.4 : scheme ? 0 : 0.15,
        onClick: () => onSelectBgRef.current(c),
      })),
      ...farmers.flatMap((f) => {
        const outer =
          f.polygonPoints && f.polygonPoints.length >= 3
            ? f.polygonPoints
            : buildDefaultFieldPolygon(f.lat, f.lng, f.areaHa, f.id);
        const onClick = () => onSelectFarmerRef.current?.(f.id);
        return [
          ...splitPolygonByPlots(outer, normalizeFarmerPlots(f)).map((sub) => ({
            id: `${f.id}:${sub.plot.id}`,
            points: sub.points,
            stroke: !scheme ? sub.color : f.status === 'closed' ? 'transparent' : statusColor[f.status],
            weight: 1,
            fill: scheme ? statusColor[f.status] : sub.color,
            fillOpacity: scheme && f.status === 'closed' ? 0 : highlightedId === f.id ? 0.65 : 0.45,
            onClick,
          })),
          {
            id: f.id,
            points: outer,
            stroke: highlightedId === f.id ? '#FFFFFF' : statusColor[f.status],
            weight: highlightedId === f.id ? 5 : 3,
            onClick,
          },
        ];
      }),
    ];
  }, [availableContours, farmers, highlightedId, scheme, selectedBg?.id, showAllContours, statusColor]);
  const leafletLabels = useMemo<MapLabel[]>(
    () => [
      ...(showAllContours ? availableContours : []).map((c) => ({
        id: c.id,
        at: c.center,
        lines: [`${c.code} · ${c.ha} ${t('ga')}`],
        color: scheme ? FREE_ON_SCHEME : '#38BDF8',
        selected: selectedBg?.id === c.id,
        minZoom: 14,
        onClick: () => onSelectBgRef.current(c),
      })),
      ...farmers.map((f) => ({
        id: f.id,
        at: { lat: f.lat, lng: f.lng },
        lines: [`${f.contourNumber} · ${haText(f.areaHa)}`, tName(f.name)],
        color: statusColor[f.status],
        selected: highlightedId === f.id,
        onClick: () => {
          setSelectedBg(null);
          onSelectFarmerRef.current?.(f.id);
        },
      })),
    ],
    [availableContours, farmers, highlightedId, scheme, selectedBg?.id, showAllContours, statusColor, lang]
  );
  const corners = drawing?.points;
  const shapes = useMemo<MapShape[]>(
    () =>
      corners
        ? [
            ...leafletShapes.map(({ onClick: _, ...s }) => s),
            { id: 'new', points: corners, stroke: '#FACC15', weight: 4, ...(corners.length < 3 ? { dashedLine: true } : { fill: '#FACC15', fillOpacity: 0.3 }) },
          ]
        : leafletShapes,
    [corners, leafletShapes]
  );
  const labels = useMemo<MapLabel[]>(
    () => (corners ? corners.map((at, i) => ({ id: `new${i}`, at, lines: [String(i + 1)], color: '#FACC15', selected: true })) : leafletLabels),
    [corners, leafletLabels]
  );

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-100 inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            {title}
          </span>
          <span className="font-mono tabular-nums text-slate-400">
            {t('{n} ta dala ({ha} ga)', { n: farmers.length, ha: totalHa.toFixed(1) })}
            {showAllContours && availableContours.length > 0 && (
              <> · {t('{n} ta bo‘sh kontur ({ha} ga)', { n: availableContours.length, ha: allContoursTotalHa.toFixed(0) })}</>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowAllContours((v) => !v);
              setSelectedBg(null);
            }}
            className={`h-9 px-3.5 rounded-xl border-2 text-xs sm:text-sm font-bold transition-all ${
              showAllContours
                ? 'border-white bg-sky-500 text-slate-950 shadow-sm'
                : 'border-slate-700 bg-canvas text-slate-300 hover:border-slate-500'
            }`}
            title={t('Bo‘sh konturlarni ko‘rsatish yoki yashirish')}
          >
            {t('Konturlar')} ({availableContours.length})
          </button>
          <div className="inline-flex rounded-xl border border-slate-700 bg-canvas p-1 gap-1">
            <button
              type="button"
              onClick={() => setMapType('hybrid')}
              className={`h-8 px-3 rounded-lg text-xs sm:text-sm font-bold transition-all ${
                mapType === 'hybrid'
                  ? 'bg-sky-500 text-slate-950 shadow-sm ring-1 ring-white/70'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {t('Sun’iy yo‘ldosh')}
            </button>
            <button
              type="button"
              onClick={() => setMapType('roadmap')}
              className={`h-8 px-3 rounded-lg text-xs sm:text-sm font-bold transition-all ${
                mapType === 'roadmap'
                  ? 'bg-sky-500 text-slate-950 shadow-sm ring-1 ring-white/70'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {t('Sxema')}
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedBg(null);
              setFitTrigger((v) => v + 1);
            }}
            className="h-10 w-10 rounded-xl border border-slate-600 bg-canvas hover:border-sky-400 text-sky-300 flex items-center justify-center"
            title={t('Barcha dalalarni ko‘rsatish')}
          >
            <LocateFixed className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-line bg-canvas`}>
        {useGoogle ? (
        <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="uz" region="UZ">
          <GoogleMap
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            defaultCenter={PAXTACHI_DISTRICT_CENTER}
            defaultZoom={11}
            minZoom={10}
            restriction={{
              latLngBounds: PAXTACHI_CAMERA_RESTRICTION,
              strictBounds: false,
            }}
            backgroundColor="#0B1120"
            mapTypeId={mapType}
            gestureHandling="greedy"
            streetViewControl={false}
            mapTypeControl={false}
            fullscreenControl={false}
            onZoomChanged={(ev) => {
              const z = ev.map?.getZoom?.();
              if (typeof z === 'number') setZoomLevel(z);
            }}
            className="w-full h-full"
          >
            <PaxtachiDistrictMask />
            <DistrictOverlays
              farmers={farmers}
              farmersKey={farmersKey}
              selectedFarmerId={highlightedId}
              onSelectFarmerRef={onSelectFarmerRef}
              showAllContours={showAllContours}
              availableContours={availableContours}
              selectedBgId={selectedBg?.id ?? ''}
              onSelectBgRef={onSelectBgRef}
              fitTrigger={fitTrigger}
            />

            {/* Background Paxtachi contour size badges (shown when zoomed in or selected) */}
            {showAllContours &&
              availableContours.map((c) => {
                const isSel = selectedBg?.id === c.id;
                if (!isSel && zoomLevel < 14) return null;
                return (
                  <AdvancedMarker
                    key={`bg_lbl_${c.id}`}
                    position={c.center}
                    onClick={() => setSelectedBg(c)}
                    title={`${t('Bo‘sh kontur')} ${c.code} — ${c.ha} ${t('ga')}`}
                    zIndex={isSel ? 28 : 10}
                  >
                    <div
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono whitespace-nowrap border shadow cursor-pointer select-none ${
                        isSel
                          ? 'bg-emerald-950/95 border-emerald-300 text-emerald-100 font-bold'
                          : 'bg-slate-950/80 border-sky-400/50 text-sky-200 hover:bg-slate-900'
                      }`}
                    >
                      {c.code} · {c.ha} {t('ga')}
                    </div>
                  </AdvancedMarker>
                );
              })}

            {/* Active farmer fields with contour #, exact ha, crop names & farmer */}
            {farmers.map((f) => {
              const isSelected = highlightedId === f.id;
              const dotColor = STATUS_STROKE[f.status];
              const plots = normalizeFarmerPlots(f);
              const cropBadge = plots
                .map((p) => `${shortCropLabel(p.cropType)} ${p.areaHa}`)
                .join(' · ');
              return (
                <AdvancedMarker
                  key={`dist_${f.id}`}
                  position={{ lat: f.lat, lng: f.lng }}
                  onClick={() => {
                    setSelectedBg(null);
                    onSelectFarmerRef.current?.(f.id);
                  }}
                  title={`${f.name} — ${f.farmName} (${f.contourNumber}, ${f.areaHa} ga: ${cropBadge})`}
                  zIndex={isSelected ? 35 : 22}
                >
                  <div
                    className={`px-2 py-1 rounded-md text-left shadow-lg border transition-transform cursor-pointer select-none ${
                      isSelected
                        ? 'bg-slate-950 border-white scale-105'
                        : 'bg-slate-950/90 border-slate-600/80 hover:scale-105'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: dotColor }}
                      />
                      <span className="text-[11px] font-bold text-white leading-none">
                        {f.contourNumber}
                      </span>
                      <span className="text-[11px] font-mono font-semibold text-sky-300 leading-none">
                        {haText(f.areaHa)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-200 leading-tight mt-0.5 whitespace-nowrap max-w-[140px] truncate">
                      {f.name}
                    </div>
                    <div className="text-[11px] font-medium text-emerald-300/95 leading-tight whitespace-nowrap max-w-[145px] truncate">
                      {cropBadge}
                    </div>
                  </div>
                </AdvancedMarker>
              );
            })}

            {operatorGps && (
              <AdvancedMarker
                position={{ lat: operatorGps.lat, lng: operatorGps.lng }}
                title={t('Sizning joylashuvingiz')}
                zIndex={45}
              >
                <div className="relative flex items-center justify-center">
                  <span className="absolute w-7 h-7 rounded-full bg-sky-400/35 animate-ping" />
                  <span className="relative w-3.5 h-3.5 rounded-full bg-sky-400 border-2 border-white shadow-md" />
                </div>
              </AdvancedMarker>
            )}
          </GoogleMap>
        </APIProvider>
        ) : (
          <LeafletMap
            satellite={mapType === 'hybrid'}
            shapes={shapes}
            labels={labels}
            onTap={drawing?.onTap}
            popup={
              picked && pickedFarmer && fieldInfo
                ? { key: picked.key, at: pickedFarmer, content: fieldInfo, onClose: () => setPicked(null) }
                : null
            }
            gps={operatorGps}
            fitPoints={
              farmers.length > 0
                ? farmers
                : availableContours.length > 0
                  ? availableContours.map((c) => c.center)
                  : DISTRICT_CORNERS
            }
            fitKey={`${fitTrigger}:${farmers.length > 0}`}
          />
        )}

        {useGoogle && fieldInfo && (
          <div className="absolute left-3 bottom-3 w-72 p-3 rounded-xl bg-surface border border-line shadow-2xl">
            <button
              type="button"
              onClick={() => setPicked(null)}
              aria-label={t('Yopish')}
              className="absolute right-2 top-2 text-slate-400"
            >
              ✕
            </button>
            {fieldInfo}
          </div>
        )}
        {selectedBg && !drawing && (
          <div className="absolute left-3 right-3 sm:right-auto bottom-3 px-4 py-2.5 rounded-xl bg-slate-950/95 border-2 border-emerald-400/80 text-xs text-slate-100 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-sm font-bold text-white">
                {t('Kontur')} {selectedBg.code}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/50 font-mono tabular-nums font-bold text-sky-200">
                {selectedBg.ha} {t('ga')}
              </span>
              <span className="text-emerald-300 font-semibold">{t('Bo‘sh dala')}</span>
            </div>
            <div className="flex items-center gap-2">
              {onAssignContour && (
                <button
                  type="button"
                  onClick={() => {
                    const chosen = selectedBg;
                    setSelectedBg(null);
                    onAssignContour(chosen);
                  }}
                  className="h-9 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs whitespace-nowrap transition-colors"
                >
                  + {assignLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedBg(null)}
                className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white inline-flex items-center justify-center"
                aria-label={t('Yopish')}
              >
                ✕
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Status color legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          {t('Suv ochiq')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
          {t('To‘xtatilgan')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
          {t('Limitdan oshgan')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`w-2.5 h-2.5 ${scheme ? 'rounded-sm border border-slate-300' : 'rounded-full bg-slate-400'}`}
          />
          {t('Yopilgan')}
        </span>
        {scheme && !useGoogle && (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-[3px] rounded-full" style={{ backgroundColor: '#4DB5FF' }} />
              {t('Kanal va ariqlar')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 rounded-full" style={{ backgroundColor: '#7F9DC2' }} />
              {t('Yo‘llar')}
            </span>
          </>
        )}
        {showAllContours && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm border" style={{ borderColor: scheme ? FREE_ON_SCHEME : '#38BDF8' }} />
            {t('Bo‘sh kontur (yaqinlashtirsangiz o‘lchami chiqadi)')}
          </span>
        )}
        <span className="ml-auto font-mono text-slate-500">
          OSM / Paxtachi · 40.0537° N, 65.6376° E
        </span>
      </div>
    </div>
  );
}
