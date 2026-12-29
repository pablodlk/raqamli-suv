import { useMemo, useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { buildDefaultFieldPolygon } from '../lib/crops';
import { hasPlace } from '../lib/geo';
import { t } from '../lib/i18n';
import type { Farmer, LatLngPoint, WaterAction } from '../types';
import { FieldInfo } from './FieldInfo';
import { LeafletMap, type MapLabel, type MapShape } from './LeafletMap';
import { Segments } from './ui';

interface DistrictMapProps {
  title: string;
  note?: string;
  farmers: Farmer[];
  /** Colour of a field, by farmer; null when there is nothing to mark on it. */
  colorOf: (f: Farmer) => string | null;
  labels: MapLabel[];
  heightClass: string;
  /** For the window that opens on a field. */
  waterActions: WaterAction[];
}

/** Fields of the district in colours of the caller's choice, with the caller's own markers over them. */
export function DistrictMap({ title, note, farmers: everyone, colorOf, labels, heightClass, waterActions }: DistrictMapProps) {
  const farmers = useMemo(() => everyone.filter(hasPlace), [everyone]);
  const [view, setView] = useState<'sat' | 'plan'>('sat');
  const [picked, setPicked] = useState<{ id: string; key: string } | null>(null);
  const pickedFarmer = farmers.find((f) => f.id === picked?.id);
  const [refit, setRefit] = useState(0);
  const shapes = useMemo<MapShape[]>(
    () =>
      farmers.map((f) => {
        const color = colorOf(f);
        return {
          id: f.id,
          points: f.polygonPoints?.length ? f.polygonPoints : buildDefaultFieldPolygon(f.lat, f.lng, f.areaHa, f.id),
          stroke: color ?? '#FFFFFF',
          weight: 2,
          fill: color ?? '#FFFFFF',
          // An invisible fill still takes the click
          fillOpacity: color ? 0.4 : 0,
          onClick: () => setPicked({ id: f.id, key: `${f.id}:${Date.now()}` }),
        };
      }),
    [farmers, colorOf]
  );
  const fitPoints: LatLngPoint[] = farmers.length > 0 ? farmers : labels.map((l) => l.at);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          {note && <p className="text-xs text-slate-400">{note}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Segments
            value={view}
            onChange={setView}
            items={[
              { id: 'sat', label: t('Sun’iy yo‘ldosh') },
              { id: 'plan', label: t('Sxema') },
            ]}
          />
          <button
            type="button"
            onClick={() => setRefit((n) => n + 1)}
            title={t('Barcha dalalarni ko‘rsatish')}
            aria-label={t('Barcha dalalarni ko‘rsatish')}
            className="h-9 w-9 rounded-lg bg-canvas border border-line text-sky-400 inline-flex items-center justify-center"
          >
            <LocateFixed className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className={`relative w-full ${heightClass} rounded-lg overflow-hidden border border-line bg-canvas`}>
        <LeafletMap
          satellite={view === 'sat'}
          popup={
            picked && pickedFarmer
              ? {
                  key: picked.key,
                  at: pickedFarmer,
                  content: <FieldInfo farmer={pickedFarmer} waterActions={waterActions} />,
                  onClose: () => setPicked(null),
                }
              : null
          }
          shapes={shapes}
          labels={labels}
          fitPoints={fitPoints}
          fitKey={`${refit}:${farmers.map((f) => f.id).join()}`}
        />
      </div>
    </div>
  );
}
