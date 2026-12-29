import { distanceToField, formatM3, hasPlace } from './geo';
import { buildDefaultFieldPolygon } from './crops';
import type { Farmer, LatLngPoint } from '../types';

/** Small map stamped into the corner of a photo: the field, its gate and where the photo was taken. */
const SIZE = 176;
const PAD = 26;
const TILE = 256;
const IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';

interface TileImage {
  image: HTMLImageElement;
  x: number;
  y: number;
}

export interface PhotoMap {
  /** Draws at once; the satellite background is added when `tiles` are given. */
  draw: (ctx: CanvasRenderingContext2D, left: number, top: number, tiles?: TileImage[]) => void;
  /** Empty when offline or too slow. */
  loadTiles: () => Promise<TileImage[]>;
}

function toWorld(p: LatLngPoint, zoom: number): { x: number; y: number } {
  const scale = TILE * 2 ** zoom;
  const lat = (p.lat * Math.PI) / 180;
  return {
    x: ((p.lng + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * scale,
  };
}

export type PlacedField = Pick<Farmer, 'id' | 'lat' | 'lng' | 'areaHa' | 'polygonPoints' | 'gateLat' | 'gateLng'>;

export function createPhotoMap(farmer: PlacedField, at: LatLngPoint): PhotoMap {
  const placed = hasPlace(farmer);
  const field = !placed
    ? [at]
    : farmer.polygonPoints && farmer.polygonPoints.length >= 3
      ? farmer.polygonPoints
      : buildDefaultFieldPolygon(farmer.lat, farmer.lng, farmer.areaHa, farmer.id);
  const gate =
    farmer.gateLat !== undefined && farmer.gateLng !== undefined
      ? { lat: farmer.gateLat, lng: farmer.gateLng }
      : null;
  const shown = gate ? [...field, at, gate] : [...field, at];

  let zoom = 17;
  let box = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  for (; zoom >= 2; zoom -= 1) {
    const w = shown.map((p) => toWorld(p, zoom));
    box = {
      minX: Math.min(...w.map((p) => p.x)),
      maxX: Math.max(...w.map((p) => p.x)),
      minY: Math.min(...w.map((p) => p.y)),
      maxY: Math.max(...w.map((p) => p.y)),
    };
    if (Math.max(box.maxX - box.minX, box.maxY - box.minY) <= SIZE - 2 * PAD) break;
  }
  const originX = (box.minX + box.maxX - SIZE) / 2;
  const originY = (box.minY + box.maxY - SIZE) / 2;

  const loadTile = (x: number, y: number) =>
    new Promise<TileImage | null>((resolve) => {
      const image = new Image();
      const timer = window.setTimeout(() => resolve(null), 4000);
      image.crossOrigin = 'anonymous'; // otherwise the canvas could not be saved
      image.onload = () => {
        window.clearTimeout(timer);
        resolve({ image, x, y });
      };
      image.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      image.src = `${IMAGERY}/${zoom}/${y}/${x}`;
    });

  return {
    loadTiles: async () => {
      const jobs: Promise<TileImage | null>[] = [];
      for (let x = Math.floor(originX / TILE); x <= Math.floor((originX + SIZE) / TILE); x += 1) {
        for (let y = Math.floor(originY / TILE); y <= Math.floor((originY + SIZE) / TILE); y += 1) {
          jobs.push(loadTile(x, y));
        }
      }
      return (await Promise.all(jobs)).filter((t) => t !== null);
    },
    draw: (ctx, left, top, tiles = []) => {
      const put = (p: LatLngPoint) => {
        const w = toWorld(p, zoom);
        return [left + w.x - originX, top + w.y - originY] as const;
      };
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, SIZE, SIZE);
      ctx.clip();
      ctx.fillStyle = '#1E3A2F';
      ctx.fillRect(left, top, SIZE, SIZE);
      for (const t of tiles) ctx.drawImage(t.image, left + t.x * TILE - originX, top + t.y * TILE - originY);

      ctx.beginPath();
      field.forEach((p, i) => (i === 0 ? ctx.moveTo(...put(p)) : ctx.lineTo(...put(p))));
      ctx.closePath();
      ctx.fillStyle = 'rgba(56,189,248,.35)';
      ctx.fill();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      if (placed) ctx.moveTo(...put(at));
      if (placed) ctx.lineTo(...put({ lat: farmer.lat, lng: farmer.lng }));
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
      ctx.setLineDash([]);

      if (gate) {
        const [gx, gy] = put(gate);
        ctx.fillStyle = '#10B981';
        ctx.fillRect(gx - 5, gy - 5, 10, 10);
        ctx.strokeRect(gx - 5, gy - 5, 10, 10);
      }
      const [x, y] = put(at);
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#EF4444';
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(2,6,23,.82)';
      ctx.fillRect(left, top + SIZE - 20, SIZE, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(
        placed ? `● Rasm joyi · ${formatM3(distanceToField(at.lat, at.lng, farmer))} m` : '● Rasm joyi',
        left + 7,
        top + SIZE - 6
      );
      ctx.restore();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.strokeRect(left, top, SIZE, SIZE);
    },
  };
}
