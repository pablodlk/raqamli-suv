import { useMemo, useState } from 'react';
import { patchDocRecord, recordAuditLog } from '../lib/dataOps';
import { distanceToField, formatM3 } from '../lib/geo';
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
export function PhotoPlace({ proof, farmer, settings, related, isOnline }: PhotoPlaceProps) {
  const { profile, isLocalSession, isDispatcherOrAdmin } = useAuth();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const points = useMemo(
    () => (farmer ? (related ?? [proof]).filter(hasPosition).map((p) => toPhotoPoint(p, farmer, settings)) : []),
    [farmer, proof, related, settings]
  );
  if (!farmer) return null;
  const distance = distanceToField(proof.lat, proof.lng, farmer);
  const located = hasPosition(proof);
  const known = located && toPhotoPoint(proof, farmer, settings).known;

  const acceptAsGate = async () => {
    setSaving(true);
    setError('');
    try {
      await patchDocRecord(isLocalSession, 'farmers', farmer.id, {
        gateLat: proof.lat,
        gateLng: proof.lng,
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
    <div className="p-4 space-y-3 border-t border-[#1E293B]">
      <div className={`text-sm font-semibold ${known ? 'text-emerald-400' : 'text-amber-400'}`}>
        {known
          ? 'Rasm dala yoki suv ochish joyi yonida olingan'
          : located
            ? `Rasm boshqa joyda olingan: ${formatM3(distance)} m uzoqda`
            : 'Rasm olinganda GPS aniqlanmagan'}
      </div>
      <FieldContourMap farmer={farmer} photoPoints={points} heightClass="h-[300px]" isOnline={isOnline} compact />
      {located && !known && isDispatcherOrAdmin && (
        <button
          type="button"
          disabled={saving}
          onClick={() => void acceptAsGate()}
          className="w-full min-h-10 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-sm"
        >
          {saving ? 'Saqlanmoqda...' : 'Shu yer — suv ochish joyi, tasdiqlayman'}
        </button>
      )}
      {error && <div className="text-xs text-rose-400">{error}</div>}
    </div>
  );
}
