import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { PAXTACHI_BOUNDARY_CCW, PAXTACHI_CAMERA_RESTRICTION, PAXTACHI_MASK_OUTER_CW } from '../lib/paxtachiBoundary';
import { PAXTACHI_NETWORK } from '../lib/paxtachiNetwork';
import type { LatLngPoint } from '../types';

export interface MapShape {
  id: string;
  points: LatLngPoint[];
  stroke: string;
  weight: number;
  /** An open dashed line instead of a closed area. */
  dashedLine?: boolean;
  fill?: string;
  fillOpacity?: number;
  onClick?: () => void;
}

export type CaptionSide = 'above' | 'below' | 'right' | 'left';

export const CAPTION_CLASS: Record<CaptionSide, string> = {
  above: 'bottom-full mb-1 left-1/2 -translate-x-1/2',
  below: 'top-full mt-1 left-1/2 -translate-x-1/2',
  right: 'left-full ml-1 top-1/2 -translate-y-1/2',
  left: 'right-full mr-1 top-1/2 -translate-y-1/2',
};

export interface MapLabel {
  id: string;
  at: LatLngPoint;
  lines: string[];
  color: string;
  selected?: boolean;
  /** Drawn as a round camera pin with the first line beside it. */
  camera?: boolean;
  /** Side of the pin its caption goes to, so that photos taken at one spot stay readable. */
  captionSide?: CaptionSide;
  /** Hidden below this zoom level. */
  minZoom?: number;
  onClick?: () => void;
}

export interface MapPopup {
  /** A new key opens the window again, also for the same field. */
  key: string;
  at: LatLngPoint;
  content: ReactNode;
  onClose: () => void;
}

interface LeafletMapProps {
  /** Drawn in order: later shapes lie on top. */
  shapes: MapShape[];
  labels: MapLabel[];
  gps?: { lat: number; lng: number } | null;
  /** Area to show; the view moves only when `fitKey` changes. */
  fitPoints: LatLngPoint[];
  fitKey: string;
  /** Plain satellite picture, or the scheme: the same picture in dark blue with canals and roads. */
  satellite: boolean;
  popup?: MapPopup | null;
  /** Every tap on the map while something is being marked. */
  onTap?: (at: LatLngPoint) => void;
}

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

const toLatLng = (p: LatLngPoint): [number, number] => [p.lat, p.lng];

/** Lines of the scheme, thin ones first. */
const NETWORK_STYLE = [
  { lines: PAXTACHI_NETWORK.smallRoads, color: '#5B7FA6', weight: 0.7, opacity: 0.45 },
  { lines: PAXTACHI_NETWORK.mainRoads, color: '#7F9DC2', weight: 1.4, opacity: 0.6 },
  { lines: PAXTACHI_NETWORK.smallWater, color: '#38BDF8', weight: 1.4, opacity: 0.75 },
  { lines: PAXTACHI_NETWORK.mainWater, color: '#1D8FFF', weight: 7, opacity: 0.25 },
  { lines: PAXTACHI_NETWORK.mainWater, color: '#4DB5FF', weight: 3, opacity: 0.95 },
];

function toPairs(flat: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
}

function labelElement(label: MapLabel, plain: boolean): HTMLElement {
  const box = document.createElement('div');
  if (label.camera) {
    box.className = 'absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-base shadow-lg';
    box.style.cssText = `background:${label.color};border:2px solid #fff`;
    box.textContent = '📷';
    const caption = document.createElement('div');
    caption.className = `absolute ${CAPTION_CLASS[label.captionSide ?? 'above']} px-2 py-0.5 rounded whitespace-nowrap text-[11px] font-semibold`;
    caption.style.cssText = 'color:#fff;background:rgba(2,6,23,.9)';
    caption.textContent = label.lines[0];
    box.append(caption);
    return box;
  }
  box.className = `absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-md border shadow-lg whitespace-nowrap text-[11px] leading-tight`;
  // Inline colours: the day theme recolours the usual text classes, but the map stays dark
  box.style.cssText = plain
    ? `color:#fff;background:rgba(8,24,52,.62);border-color:${label.selected ? '#fff' : label.color}`
    : `color:#fff;background:rgba(2,6,23,.88);border-color:${label.selected ? '#fff' : '#475569'}`;
  label.lines.forEach((text, idx) => {
    const line = document.createElement('div');
    line.className = idx === 0 ? 'font-bold' : '';
    if (idx === 0) line.style.borderLeft = `4px solid ${label.color}`;
    if (idx === 0) line.style.paddingLeft = '5px';
    line.textContent = text; // names are user input, never HTML
    box.append(line);
  });
  return box;
}

/** Room a label takes on the screen, in pixels around its point; close enough to judge overlaps. */
function labelBox(label: MapLabel, x: number, y: number) {
  const w = Math.max(...label.lines.map((l) => l.length)) * 6.4 + 18;
  const h = label.lines.length * 14 + 10;
  if (!label.camera) return { x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 };
  const side = label.captionSide ?? 'above';
  const dx = side === 'right' ? w / 2 + 20 : side === 'left' ? -w / 2 - 20 : 0;
  const dy = side === 'above' ? -29 : side === 'below' ? 29 : 0;
  return { x0: x + dx - w / 2, x1: x + dx + w / 2, y0: y + dy - 11, y1: y + dy + 11 };
}

/** Stands in for a label that would cover another one; its text shows on hover and when zoomed in. */
function dotElement(label: MapLabel): HTMLElement {
  const dot = document.createElement('div');
  dot.className = 'absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full shadow-lg';
  // A white label means a field without water: a hollow dot, like its outline
  const fill = label.color === '#FFFFFF' ? 'rgba(8,24,52,.85)' : label.color;
  dot.style.cssText = `background:${fill};border:2px solid #fff`;
  dot.title = label.lines.join(' · ');
  return dot;
}

/** Satellite (Esri) or dark-blue scheme (Esri with OpenStreetMap lines) that needs no API key; used when no Google Maps key is configured. */
export function LeafletMap({ shapes, labels, gps, fitPoints, fitKey, satellite, popup, onTap }: LeafletMapProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [zoom, setZoom] = useState(11);

  useEffect(() => {
    if (!hostRef.current) return;
    const created = L.map(hostRef.current, { zoomSnap: 0.5 }).setView([40.0537, 65.6376], 11);
    created.attributionControl.setPrefix(false);
    created.on('zoomend', () => setZoom(created.getZoom()));
    const observer = new ResizeObserver(() => created.invalidateSize());
    observer.observe(hostRef.current);
    setMap(created);
    return () => {
      observer.disconnect();
      created.remove();
      setMap(null);
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const layers: L.Layer[] = [
      // Paxtachi has no imagery beyond level 17; closer views enlarge that level
      L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
        maxZoom: 19,
        maxNativeZoom: 17,
        crossOrigin: 'anonymous', // lets the service worker keep tiles for offline use
        attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics',
        className: satellite ? '' : 'map-scheme',
      }),
    ];
    if (satellite) {
      layers.push(
        L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, {
          maxZoom: 19,
          maxNativeZoom: 17,
          crossOrigin: 'anonymous',
        }),
        L.polygon(PAXTACHI_BOUNDARY_CCW.map(toLatLng), {
          color: '#0284C7',
          weight: 3,
          fill: false,
          interactive: false,
        })
      );
    } else {
      const pane = map.getPane('network') ?? map.createPane('network');
      pane.style.zIndex = '350'; // above the tiles, under the fields
      pane.style.pointerEvents = 'none';
      const renderer = L.canvas({ pane: 'network', padding: 0.3 });
      // Other districts are dimmed; the river that runs along the border is drawn over its line
      layers.push(
        L.polygon([PAXTACHI_MASK_OUTER_CW.map(toLatLng), PAXTACHI_BOUNDARY_CCW.map(toLatLng)], {
          pane: 'network',
          renderer,
          color: '#94A3B8',
          weight: 1.5,
          fillColor: '#050B1A',
          fillOpacity: 0.6,
          interactive: false,
        })
      );
      for (const s of NETWORK_STYLE) {
        layers.push(
          L.polyline(s.lines.map(toPairs), {
            pane: 'network',
            renderer,
            color: s.color,
            weight: s.weight,
            opacity: s.opacity,
            interactive: false,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          })
        );
      }
    }
    for (const layer of layers) layer.addTo(map);
    return () => {
      for (const layer of layers) layer.remove();
    };
  }, [map, satellite]);

  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    for (const s of shapes) {
      if (s.dashedLine) {
        L.polyline(s.points.map(toLatLng), {
          color: s.stroke,
          weight: s.weight,
          dashArray: '6 6',
          interactive: false,
        }).addTo(group);
        continue;
      }
      if (!satellite && s.weight >= 2) {
        // A soft glow around the field
        L.polygon(s.points.map(toLatLng), {
          color: s.stroke,
          weight: s.weight + 7,
          opacity: 0.25,
          fill: false,
          interactive: false,
        }).addTo(group);
      }
      const polygon = L.polygon(s.points.map(toLatLng), {
        color: s.stroke,
        weight: s.weight,
        fill: Boolean(s.fill),
        fillColor: s.fill,
        fillOpacity: s.fillOpacity,
        interactive: Boolean(s.onClick),
      }).addTo(group);
      if (s.onClick) polygon.on('click', s.onClick);
    }
    return () => {
      group.remove();
    };
  }, [map, satellite, shapes]);

  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    const taken: ReturnType<typeof labelBox>[] = [];
    const visible = labels.filter((l) => l.selected || zoom >= (l.minZoom ?? 0));
    for (const l of visible.sort((a, b) => Number(b.selected ?? false) - Number(a.selected ?? false))) {
      const at = map.project(toLatLng(l.at), zoom);
      const box = labelBox(l, at.x, at.y);
      const free = taken.every((o) => box.x1 < o.x0 || box.x0 > o.x1 || box.y1 < o.y0 || box.y0 > o.y1);
      // Photos of one field are placed by the caller so that all of them can be read
      const full = free || l.selected || Boolean(l.captionSide);
      if (full) taken.push(box);
      const marker = L.marker(toLatLng(l.at), {
        icon: L.divIcon({ className: '', html: full ? labelElement(l, !satellite) : dotElement(l), iconSize: [0, 0] }),
        zIndexOffset: !full ? -1000 : l.camera ? 2000 : l.selected ? 1000 : 0,
      }).addTo(group);
      if (l.onClick) marker.on('click', l.onClick);
    }
    return () => {
      group.remove();
    };
  }, [labels, map, satellite, zoom]);

  const gpsLat = gps?.lat;
  const gpsLng = gps?.lng;
  useEffect(() => {
    if (!map || gpsLat === undefined || gpsLng === undefined) return;
    const dot = L.circleMarker([gpsLat, gpsLng], {
      radius: 8,
      color: '#FFFFFF',
      weight: 3,
      fillColor: '#0EA5E9',
      fillOpacity: 1,
      interactive: false,
    }).addTo(map);
    return () => {
      dot.remove();
    };
  }, [gpsLat, gpsLng, map]);

  useEffect(() => {
    if (map && fitPoints.length > 0) {
      const area = L.latLngBounds(fitPoints.map(toLatLng));
      const r = PAXTACHI_CAMERA_RESTRICTION;
      const district = L.latLngBounds([r.south, r.west], [r.north, r.east]);
      // A photo taken outside the district must still be visible
      const inside = district.contains(area);
      map.setMaxBounds(inside ? district : L.latLngBounds([-85, -180], [85, 180]));
      map.setMinZoom(inside ? 9.5 : 2);
      map.fitBounds(area, { padding: [48, 40], animate: false });
    }
    // Refit only on request, not on every data sync
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, map]);

  const tapRef = useRef(onTap);
  tapRef.current = onTap;
  const marking = Boolean(onTap);
  useEffect(() => {
    if (!map || !marking) return;
    const tap = (e: L.LeafletMouseEvent) => tapRef.current?.({ lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) });
    map.on('click', tap);
    // Two corners marked quickly are not a request to zoom
    map.doubleClickZoom.disable();
    map.getContainer().style.cursor = 'crosshair';
    return () => {
      map.off('click', tap);
      map.doubleClickZoom.enable();
      map.getContainer().style.cursor = '';
    };
  }, [map, marking]);

  const popupRef = useRef(popup);
  popupRef.current = popup;
  const popupKey = popup?.key;
  const [popupHost, setPopupHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setPopupHost(popupKey ? document.createElement('div') : null);
  }, [popupKey]);
  // Opened only once its content is drawn, because Leaflet measures it to place it
  useEffect(() => {
    if (!map || !popupHost || !popupRef.current) return;
    const size = map.getSize();
    const opened = L.popup({
      className: 'map-popup',
      minWidth: Math.min(290, size.x - 50),
      maxWidth: Math.min(290, size.x - 50),
      maxHeight: Math.max(140, size.y - 60),
      autoPanPadding: [12, 12],
    })
      .setLatLng(toLatLng(popupRef.current.at))
      .setContent(popupHost);
    const onRemove = () => popupRef.current?.onClose();
    opened.openOn(map);
    opened.on('remove', onRemove);
    return () => {
      opened.off('remove', onRemove);
      opened.remove();
    };
  }, [map, popupHost]);

  return (
    <>
      <div ref={hostRef} className="absolute inset-0 z-0" />
      {popup && popupHost && createPortal(popup.content, popupHost)}
    </>
  );
}
