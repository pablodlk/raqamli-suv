import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Trash2 } from 'lucide-react';
import { formatUzTimestamp } from '../lib/geo';
import { getFreshFix, type GpsFix } from '../lib/gps';
import { t, type TextKey } from '../lib/i18n';
import { createPhotoMap, type PlacedField } from '../lib/photoMap';
import type { UserProfile } from '../types';

export interface LiveShot {
  dataUrl: string;
  fix: GpsFix | null;
  /** When the picture was taken, as written on it. */
  label: string;
}

export const MAX_SHOTS = 6;
const W = 640;
const H = 420;
const BUTTON = 'min-h-14 px-3 rounded-xl border-2 font-semibold text-base inline-flex items-center justify-center gap-2 disabled:opacity-40';

interface LiveCameraProps {
  /** Written on the picture: the field or the canal. */
  caption: string;
  /** For the small map on the picture; without a known place it shows only where the picture was taken. */
  place: PlacedField;
  profile: UserProfile;
  gps?: GpsFix | null;
  requireGps: boolean;
  emergency?: boolean;
  shots: LiveShot[];
  onShots: (update: (shots: LiveShot[]) => LiveShot[]) => void;
  /** A picture has been taken and its position is still being looked for. */
  onBusy?: (busy: boolean) => void;
}

/** One or several pictures straight from the camera: there is no way to choose a file. */
export function LiveCamera({ caption, place, profile, gps = null, requireGps, emergency = false, shots, onShots, onBusy }: LiveCameraProps) {
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const alive = useRef(true);
  const [live, setLive] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<TextKey | ''>('');
  const full = shots.length >= MAX_SHOTS;

  const stop = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (alive.current) setLive(false);
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop();
      onBusy?.(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    setError('');
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (!alive.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      setLive(true);
    } catch {
      setError('Kameraga ruxsat berilmadi yoki kamera topilmadi.');
    }
  };

  const take = async () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx || !video.current?.videoWidth) return;
    ctx.drawImage(video.current, 0, 0, W, H);
    // The picture is taken now; the position must belong to this same moment
    const label = formatUzTimestamp(new Date());
    setError('');
    setLocating(true);
    onBusy?.(true);
    try {
      const fix = await getFreshFix(gps ?? shots.at(-1)?.fix ?? null);
      if (!alive.current) return;
      if (!fix && requireGps) {
        setError('GPS signali topilmadi. Joylashuvga ruxsat bering, ochiq joyga chiqing va rasmni qayta oling.');
        return;
      }
      const shade = ctx.createLinearGradient(0, H - 96, 0, H);
      shade.addColorStop(0, 'rgba(0,0,0,0)');
      shade.addColorStop(1, 'rgba(2,6,23,0.92)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, H - 96, W, 96);
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(14, 14, 128, 24);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(emergency ? 'AVARIYA FOTO' : 'JONLI KAMERA', 24, 30);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = 'bold 15px monospace';
      ctx.fillText(caption, 14, H - 46);
      ctx.fillStyle = '#BAE6FD';
      ctx.font = '12px monospace';
      ctx.fillText(fix ? `GPS: ${fix.lat.toFixed(6)} N, ${fix.lng.toFixed(6)} E (±${fix.accuracy}m)` : 'GPS ANIQLANMADI', 14, H - 26);
      ctx.fillStyle = '#E2E8F0';
      ctx.fillText(`${label} · ${profile.displayName}${profile.tabletId ? ` (#${profile.tabletId})` : ''}`, 14, H - 10);

      const map = fix ? createPhotoMap(place, fix) : null;
      const tiles = navigator.onLine ? ((await map?.loadTiles()) ?? []) : [];
      if (!alive.current) return;
      map?.draw(ctx, W - 190, 14, tiles);
      const shot = { dataUrl: canvas.toDataURL('image/jpeg', 0.7), fix, label };
      onShots((list) => [...list, shot].slice(0, MAX_SHOTS));
      if (shots.length + 1 >= MAX_SHOTS) stop();
    } finally {
      if (alive.current) {
        setLocating(false);
        onBusy?.(false);
      }
    }
  };

  return (
    <div className="space-y-3">
      {shots.length > 0 && (
        <ul className={`grid gap-2 ${shots.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {shots.map((shot, i) => (
            <li key={shot.dataUrl.slice(-40) + i} className="relative rounded-xl overflow-hidden border border-line bg-black">
              <img src={shot.dataUrl} alt={t('{n}-rasm', { n: i + 1 })} className="w-full block" />
              <button
                type="button"
                aria-label={t('{n}-rasmni o‘chirish', { n: i + 1 })}
                onClick={() => onShots((list) => list.filter((s) => s !== shot))}
                className="absolute right-2 bottom-2 w-11 h-11 rounded-xl bg-slate-950/85 border border-slate-500 text-white inline-flex items-center justify-center"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {live && (
        <video
          ref={(el) => {
            video.current = el;
            if (el && el.srcObject !== stream.current) {
              el.srcObject = stream.current;
              void el.play();
            }
          }}
          playsInline
          muted
          className="w-full aspect-[640/420] object-cover rounded-xl bg-black"
        />
      )}
      {live ? (
        <div className={`grid gap-3 ${shots.length > 0 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <button type="button" disabled={locating || full} onClick={() => void take()} className={`${BUTTON} bg-rose-400 border-rose-200 text-slate-950`}>
            <Camera className="w-5 h-5 shrink-0" />
            {locating ? t('Joylashuv aniqlanmoqda...') : shots.length > 0 ? t('Yana rasmga olish') : t('Rasmga olish')}
          </button>
          {shots.length > 0 && (
            <button type="button" disabled={locating} onClick={stop} className={`${BUTTON} bg-canvas border-slate-600 text-slate-100`}>
              <Check className="w-5 h-5 shrink-0" />
              {t('Rasmlar yetarli')}
            </button>
          )}
        </div>
      ) : (
        !full && (
          <button type="button" onClick={() => void start()} className={`${BUTTON} w-full bg-canvas border-sky-400 text-sky-300`}>
            <Camera className="w-5 h-5 shrink-0" />
            {shots.length > 0 ? t('Yana rasm olish') : t('Jonli kamerani ochish')}
          </button>
        )
      )}
      <p className="text-sm text-slate-400">{t('Olingan rasm: {n} ta. {max} tagacha olish mumkin.', { n: shots.length, max: MAX_SHOTS })}</p>
      {error && <p role="alert" className="text-sm font-semibold text-rose-300">{t(error)}</p>}
    </div>
  );
}
