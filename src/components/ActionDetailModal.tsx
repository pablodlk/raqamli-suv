import { useMemo, useState } from 'react';
import { CameraOff, ExternalLink, X } from 'lucide-react';
import { haText } from '../lib/fieldText';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { formatDuration, formatM3, formatUzTimestamp } from '../lib/geo';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { sameIrrigation } from '../lib/irrigation';
import { ACTION_LOOK, hasPosition } from '../lib/photoPoints';
import type { PhotoProof } from '../types';
import { FieldContourMap } from './FieldContourMap';
import { PhotoPlace } from './PhotoPlace';

interface ActionDetailModalProps {
  data: WorkspaceData;
  actionId: string;
  isOnline: boolean;
  onClose: () => void;
}

/** One opening, pause or closing with its photo, and where the photos of that irrigation were taken. */
export function ActionDetailModal({ data, actionId, isOnline, onClose }: ActionDetailModalProps) {
  const [selectedId, setSelectedId] = useState(actionId);
  const [photoId, setPhotoId] = useState('');
  const action = data.waterActions.find((a) => a.id === selectedId);
  const farmer = data.farmers.find((f) => f.id === action?.farmerId);
  const steps = useMemo(
    () => (action ? sameIrrigation(action, data.waterActions) : []),
    [action, data.waterActions]
  );
  const proofs = useMemo(() => {
    const byAction = new Map<string, PhotoProof>(data.photoProofs.filter((p) => !p.part).map((p) => [p.actionId, p]));
    return steps.flatMap((s) => byAction.get(s.id) ?? []);
  }, [data.photoProofs, steps]);
  if (!action) return null;

  const shots = data.photoProofs.filter((p) => p.actionId === action.id).sort((a, b) => (a.part ?? 1) - (b.part ?? 1));
  const proof = shots.find((p) => p.id === photoId) ?? shots[0];
  const opening = steps[0]?.actionType === 'open' ? steps[0] : null;
  const facts: [TextKey, string][] = [
    ['Vaqti', formatUzTimestamp(new Date(action.createdAt))],
    ['Mas’ul', `${action.operatorName} (#${action.tabletId})`],
    ['Hudud', tData(action.massif)],
    ['Maydon va ekin', farmer ? `${haText(farmer.areaHa)} · ${tData(farmer.cropType)}` : '—'],
    ...(action.actionType === 'open'
      ? ([['Reja', action.plannedDurationDays ? t('{n} kun', { n: action.plannedDurationDays }) : '—']] as [TextKey, string][])
      : ([
          ['Suv oqqan vaqt', action.durationSeconds > 0 ? formatDuration(action.durationSeconds) : '—'],
          ['Shu sug‘orishda berildi', opening ? `${formatM3(Math.max(0, action.volumeM3 - opening.volumeM3))} ${t('m³')}` : '—'],
        ] as [TextKey, string][])),
    ['Mavsumiy sarf', `${formatM3(action.volumeM3)} ${t('m³')}${farmer ? ` / ${formatM3(farmer.seasonalLimitM3)}` : ''}`],
  ];

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Amal tafsiloti')}
        className="max-w-4xl w-full max-h-full overflow-y-auto bg-surface border border-line rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            <span className={`px-2.5 py-1 rounded-md text-xs font-semibold shrink-0 ${ACTION_LOOK[action.actionType].cls}`}>
              {t(ACTION_LOOK[action.actionType].label)}
            </span>
            <span className="text-sm font-semibold text-slate-100 truncate">
              {tName(action.farmerName)} <span className="text-slate-400">{action.contourNumber}</span>
            </span>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Yopish')} className="p-1.5 rounded hover:bg-slate-800">
            <X className="w-4 h-4 text-slate-400" />
          </button>
        </div>

        {steps.length > 1 && (
          <div className="px-4 py-3 border-b border-line space-y-2">
            <div className="text-xs text-slate-400">{t('Shu sug‘orishdagi amallar')}</div>
            <div className="flex flex-wrap gap-2">
              {steps.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={s.id === action.id}
                  onClick={() => setSelectedId(s.id)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                    s.id === action.id
                      ? 'border-sky-400 bg-sky-500/15 text-sky-300'
                      : 'border-line bg-canvas text-slate-300 hover:border-sky-500/50'
                  }`}
                >
                  {t(ACTION_LOOK[s.actionType].label)} · {formatUzTimestamp(new Date(s.createdAt))}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2">
          <div className="md:border-r border-line">
            {proof ? (
              <img src={proof.dataUrl} alt={proof.reason} className="w-full max-h-96 object-contain bg-black" />
            ) : (
              <div className="h-44 bg-canvas flex flex-col items-center justify-center gap-2 px-4 text-center text-xs text-slate-400">
                <CameraOff className="w-5 h-5" />
                {action.hasPhoto ? t('Rasm hali planshetdan yetib kelmadi.') : t('Bu amal rasmsiz bajarilgan.')}
              </div>
            )}
            {shots.length > 1 && (
              <ul className="grid grid-cols-6 gap-1.5 p-2 bg-canvas">
                {shots.map((p, i) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      aria-pressed={p === proof}
                      aria-label={t('{n}-rasm', { n: i + 1 })}
                      onClick={() => setPhotoId(p.id)}
                      className={`block w-full rounded overflow-hidden border-2 ${p === proof ? 'border-sky-400' : 'border-transparent'}`}
                    >
                      <img src={p.dataUrl} alt="" className="w-full h-12 object-cover" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <dl className="p-4 space-y-2 text-xs">
              {facts.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt className="text-slate-400 shrink-0">{t(label)}</dt>
                  <dd className="text-slate-100 text-right tabular-nums">{value}</dd>
                </div>
              ))}
              <div className="pt-2 border-t border-line text-slate-300">{tData(action.reason)}</div>
              {action.syncedFromOffline && (
                <div className="text-sky-300">{t('Internetsiz bajarilgan, keyin yuborilgan.')}</div>
              )}
            </dl>
          </div>

          <div>
            {proof && hasPosition(proof) && (
              <div className="px-4 pt-4 text-xs text-slate-300 space-y-1">
                <div className="font-semibold text-slate-100">{t('Rasm olingan joy')}</div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono">
                    {proof.lat.toFixed(6)}, {proof.lng.toFixed(6)} (±{proof.gpsAccuracy} m)
                  </span>
                  <a
                    href={`https://www.google.com/maps?q=${proof.lat},${proof.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                  >
                    {t('Google xaritada ochish')}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            )}
            {proof ? (
              <PhotoPlace proof={proof} farmer={farmer} settings={data.settings} related={proofs} isOnline={isOnline} />
            ) : (
              farmer && (
                <div className="p-4">
                  <FieldContourMap farmer={farmer} heightClass="h-[300px]" isOnline={isOnline} compact />
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
