import { useMemo, useState } from 'react';
import { patchDocRecord, recordAuditLog } from '../lib/dataOps';
import { distanceToField, formatM3, hasPlace } from '../lib/geo';
import { t, useLang } from '../lib/i18n';
import type { Farmer, PhotoProof, SystemSettings } from '../types';
import { useAuth } from './AuthProvider';
import { FieldContourMap } from './FieldContourMap';
import { hasPosition, toPhotoPoint } from '../lib/photoPoints';

interface PhotoPlaceProps {
  proof: PhotoProof;
  farmer: Farmer | undefined;
  settings: SystemSettings;
  /** Further photos to show on the same map. */
  related?: PhotoProof[];
  isOnline?: boolean;
}

/** Shows where a photo was taken relative to the field and lets staff accept it as the gate. */
export function PhotoPlace({ proof, farmer: recorded, settings, related, isOnline }: PhotoPlaceProps) {
  const { profile, isLocalSession, isDispatcherOrAdmin } = useAuth();
  const lang = useLang();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const placed = !recorded || hasPlace(recorded);
  // Until the field has a place of its own, the map opens where the photo was taken
  const farmer = useMemo(
    () => (recorded && !placed ? { ...recorded, lat: proof.lat, lng: proof.lng } : recorded),
    [placed, proof.lat, proof.lng, recorded]
  );
  const points = useMemo(
    () => (farmer ? (related ?? [proof]).filter(hasPosition).map((p) => toPhotoPoint(p, farmer, settings)) : []),
    [farmer, proof, related, settings, lang]
  );
  if (!farmer) return null;
  const distance = distanceToField(proof.lat, proof.lng, farmer);
  const located = hasPosition(proof);
  const known = placed && located && toPhotoPoint(proof, farmer, settings).known;

  const acceptAsGate = async () => {
    setSaving(true);
    setError('');
    try {
      await patchDocRecord(isLocalSession, 'farmers', farmer.id, {
        gateLat: proof.lat,
        gateLng: proof.lng,
        ...(placed ? {} : { lat: proof.lat, lng: proof.lng }),
        updatedAt: new Date().toISOString(),
      });
      await recordAuditLog(
        isLocalSession,
        profile,
        'SUV_JOYI',
        `farmers/${farmer.id}`,
        `${farmer.name} (${farmer.contourNumber}) uchun suv ochish joyi: ${proof.lat.toFixed(5)}, ${proof.lng.toFixed(5)}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Saqlashda xatolik');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 space-y-3 border-t border-line">
      <div className={`text-sm font-semibold ${known ? 'text-emerald-400' : 'text-amber-400'}`}>
        {known
          ? t('Rasm dala yoki suv ochish joyi yonida olingan')
          : located && !placed
            ? t('Dala joyi hali belgilanmagan. Rasm olingan joy xaritada')
            : located
            ? t('Rasm boshqa joyda olingan: {n} m uzoqda', { n: formatM3(distance) })
            : t('Rasm olinganda GPS aniqlanmagan')}
      </div>
      <FieldContourMap farmer={farmer} photoPoints={points} heightClass="h-[300px]" isOnline={isOnline} compact />
      {located && !known && isDispatcherOrAdmin && (
        <button
          type="button"
          disabled={saving}
          onClick={() => void acceptAsGate()}
          className="w-full min-h-10 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm"
        >
          {saving ? t('Saqlanmoqda...') : t('Shu yer — suv ochish joyi, tasdiqlayman')}
        </button>
      )}
      {error && <div className="text-xs text-rose-400">{error}</div>}
    </div>
  );
}
