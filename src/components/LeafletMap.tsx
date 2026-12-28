import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { PAXTACHI_BOUNDARY_CCW, PAXTACHI_CAMERA_RESTRICTION } from '../lib/paxtachiBoundary';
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

interface LeafletMapProps {
  /** Drawn in order: later shapes lie on top. */
  shapes: MapShape[];
  labels: MapLabel[];
  gps?: { lat: number; lng: number } | null;
  /** Area to show; the view moves only when `fitKey` changes. */
  fitPoints: LatLngPoint[];
  fitKey: string;
  satellite: boolean;
}

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

const toLatLng = (p: LatLngPoint): [number, number] => [p.lat, p.lng];

function labelElement(label: MapLabel): HTMLElement {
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
  box.style.cssText = `color:#fff;background:rgba(2,6,23,.88);border-color:${label.selected ? '#fff' : '#475569'}`;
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

/** Satellite (Esri) or street (OpenStreetMap) view that needs no API key; used when no Google Maps key is configured. */
export function LeafletMap({ shapes, labels, gps, fitPoints, fitKey, satellite }: LeafletMapProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [zoom, setZoom] = useState(11);

  useEffect(() => {
    if (!hostRef.current) return;
    const created = L.map(hostRef.current).setView([40.0537, 65.6376], 11);
    created.attributionControl.setPrefix(false);
    L.polygon(PAXTACHI_BOUNDARY_CCW.map(toLatLng), {
      color: '#0284C7',
      weight: 3,
      fill: false,
      interactive: false,
    }).addTo(created);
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
    const layers = satellite
      ? [
          // Paxtachi has no imagery beyond level 17; closer views enlarge that level
          L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
            maxZoom: 19,
            maxNativeZoom: 17,
            crossOrigin: 'anonymous', // lets the service worker keep tiles for offline use
            attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics',
          }),
          L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, {
            maxZoom: 19,
            maxNativeZoom: 17,
            crossOrigin: 'anonymous',
          }),
        ]
      : [
          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            crossOrigin: 'anonymous',
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          }),
        ];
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
  }, [map, shapes]);

  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    for (const l of labels) {
      if (!l.selected && zoom < (l.minZoom ?? 0)) continue;
      const marker = L.marker(toLatLng(l.at), {
        icon: L.divIcon({ className: '', html: labelElement(l), iconSize: [0, 0] }),
        zIndexOffset: l.camera ? 2000 : l.selected ? 1000 : 0,
      }).addTo(group);
      if (l.onClick) marker.on('click', l.onClick);
    }
    return () => {
      group.remove();
    };
  }, [labels, map, zoom]);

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
      map.setMinZoom(inside ? 9 : 2);
      map.fitBounds(area, { padding: [48, 40], animate: false });
    }
    // Refit only on request, not on every data sync
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, map]);

  return <div ref={hostRef} className="absolute inset-0 z-0" />;
}
