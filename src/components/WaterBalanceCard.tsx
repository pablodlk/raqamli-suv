import { useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import type { WorkspaceData } from '../hooks/useWorkspaceData';
import { flowEnteredBy, lossNorm, lostLps, type BalanceState, type PlaceBalance } from '../lib/balance';
import { canalState, shareOf } from '../lib/canals';
import { ACTION_LOOK } from '../lib/photoPoints';
import { patchDocRecord, recordAuditLog } from '../lib/dataOps';
import { exportRowsXlsx } from '../lib/excelExport';
import { haText, staffOf } from '../lib/fieldText';
import { formatLps, formatUzTimestamp } from '../lib/geo';
import { t, tData, tName, type TextKey } from '../lib/i18n';
import { useAuth } from './AuthProvider';
import { CANAL_LOOK } from './CanalScheme';
import { Badge, BTN, BTN_PRIMARY, CARD, FIELD, Modal, Segments, TH, type Tone } from './ui';

export const BALANCE_LOOK: Record<BalanceState, { label: TextKey; tone: Tone }> = {
  idle: { label: 'Suv yo‘q', tone: 'slate' },
  unmeasured: { label: 'Kelgan suv o‘lchanmagan', tone: 'amber' },
  ok: { label: 'Me’yorda', tone: 'emerald' },
  missing: { label: 'Suv topilmadi', tone: 'rose' },
  waiting: { label: 'Dalada hali ochilmagan', tone: 'amber' },
  explained: { label: 'Sababi yozilgan', tone: 'amber' },
  over: { label: 'Kelganidan ko‘p yozilgan', tone: 'amber' },
};

const isShort = (b: PlaceBalance) => b.state === 'missing' || b.state === 'explained';

interface WaterBalanceCardProps {
  data: WorkspaceData;
  rows: PlaceBalance[];
  onOpen: (postId: string) => void;
}

type Filter = 'active' | 'problem' | 'all';

/** Where the water of every canal went, and how much of it nobody can account for. */
export function WaterBalanceCard({ data, rows, onOpen }: WaterBalanceCardProps) {
  const [filter, setFilter] = useState<Filter>('active');
  const active = rows.filter((r) => r.state !== 'idle' || r.post.paused);
  const problems = rows.filter((r) => ['missing', 'explained', 'over', 'unmeasured', 'waiting'].includes(r.state));
  const shown = { active, problem: problems, all: rows }[filter];
  const known = new Set(data.hydroposts.filter((h) => h.canalNo).map((h) => h.id));
  const loose = data.farmers.filter((f) => f.status === 'open' && !known.has(f.hydropostId ?? ''));

  const exportExcel = () =>
    exportRowsXlsx(
      'suv-balansi',
      'Suv balansi',
      rows.map((b) => ({
        [t('Kanal')]: tData(b.post.name),
        [t('Kanal boshlig‘i')]: tName(b.post.responsibleName ?? ''),
        [`${t('Keldi')} (${t('l/s')})`]: b.arrived,
        [`${t('Aholiga')} (${t('l/s')})`]: b.population,
        [`${t('Dalalarga')} (${t('l/s')})`]: b.fieldsLps,
        [`${t('Hali ochilmagan')} (${t('l/s')})`]: b.waiting,
        [`${t('Topilmadi')} (${t('l/s')})`]: b.arrived > 0 ? (b.missing < 0 ? b.missing : lostLps(b)) : '',
        '%': b.arrived > 0 ? b.pct : '',
        [t('Holati')]: t(BALANCE_LOOK[b.state].label),
        [t('Sabab')]: b.state === 'explained' ? (b.post.lossReason ?? '') : '',
      }))
    );

  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="p-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">{t('Kanallar bo‘yicha suv hisobi')}</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('Kanalga ochilgan suvdan aholiga va dalalarga berilgani ayriladi. Yo‘qotish me’yori: {n}% gacha', {
              n: lossNorm(data.settings),
            })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segments
            value={filter}
            onChange={setFilter}
            items={[
              { id: 'active', label: t('Ishlayotgan'), count: active.length },
              { id: 'problem', label: t('E’tibor kerak'), count: problems.length },
              { id: 'all', label: t('Hammasi'), count: rows.length },
            ]}
          />
          <button type="button" onClick={exportExcel} className={BTN}>
            <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
            Excel
          </button>
        </div>
      </div>
      {loose.length > 0 && (
        <p className="mx-4 mb-4 px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-400">
          {t('Kanalga biriktirilmagan ochiq dalalar: {n} ta, {lps} l/s. Ular balansga kirmaydi', {
            n: loose.length,
            lps: formatLps(loose.reduce((s, f) => s + (f.flowRateLps || 0), 0)),
          })}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-canvas text-xs text-slate-400">
            <tr>
              <th className={TH}>{t('Kanal')}</th>
              <th className={`${TH} text-right`}>{t('Keldi')}</th>
              <th className={`${TH} text-right`}>{t('Aholiga')}</th>
              <th className={`${TH} text-right`}>{t('Dalalarga')}</th>
              <th className={`${TH} text-right`}>{t('Hali ochilmagan')}</th>
              <th className={`${TH} text-right`}>{t('Topilmadi')}</th>
              <th className={TH}>{t('Holati')}</th>
              <th className={TH}>{t('O‘lchangan')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((b) => (
              <tr key={b.post.id} onClick={() => onOpen(b.post.id)} className="cursor-pointer hover:bg-elevated/50">
                <td className="py-3 px-4">
                  <button type="button" className="text-left font-medium text-slate-100">{tData(b.post.name)}</button>
                  <div className="text-xs text-slate-400">
                    {b.post.responsibleName ? tName(b.post.responsibleName) : t('Boshliq belgilanmagan')}
                  </div>
                </td>
                {[b.arrived, b.population, b.fieldsLps, b.waiting].map((v, i) => (
                  <td key={i} className="py-3 px-4 text-right tabular-nums whitespace-nowrap text-slate-200">
                    {v > 0 ? `${formatLps(v)} ${t('l/s')}` : '—'}
                    {i === 2 && b.fields.length > 0 && (
                      <div className="text-xs text-slate-400">{t('{n} ta dala', { n: b.fields.length })}</div>
                    )}
                  </td>
                ))}
                <td className={`py-3 px-4 text-right tabular-nums whitespace-nowrap ${isShort(b) ? 'text-rose-400' : 'text-slate-200'}`}>
                  {b.arrived > 0 ? (
                    <>
                      <strong>{formatLps(b.missing < 0 ? b.missing : lostLps(b))} {t('l/s')}</strong>
                      {lostLps(b) > 0 && <div className="text-xs">{Math.round((lostLps(b) / b.arrived) * 100)}%</div>}
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="py-3 px-4">
                  {b.state === 'idle' && b.post.paused ? (
                    <Badge tone={CANAL_LOOK.paused.tone}>{t(CANAL_LOOK.paused.label)}</Badge>
                  ) : (
                    <Badge tone={BALANCE_LOOK[b.state].tone}>{t(BALANCE_LOOK[b.state].label)}</Badge>
                  )}
                  {b.state === 'explained' && (
                    <div className="mt-1 text-xs text-slate-400 max-w-56">{tData(b.post.lossReason ?? '')}</div>
                  )}
                </td>
                <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                  {b.post.measuredAt ? (
                    <>
                      <div className="tabular-nums">{formatUzTimestamp(new Date(b.post.measuredAt))}</div>
                      <div>{tName(b.post.measuredBy ?? '')}</div>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400">{t('Bunday kanal hozir yo‘q.')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One canal, for looking only: who gets water from it, how much, and the pictures from the fields. */
export function CanalDetail({ data, balance: b, onClose }: { data: WorkspaceData; balance: PlaceBalance; onClose: () => void }) {
  const { profile, isDispatcherOrAdmin, isLocalSession } = useAuth();
  const [zoomId, setZoomId] = useState('');
  const [reason, setReason] = useState(b.state === 'explained' ? (b.post.lossReason ?? '') : '');
  const [saving, setSaving] = useState(false);

  const saveReason = async () => {
    const text = reason.trim().slice(0, 240);
    if (text.length < 3) return;
    setSaving(true);
    try {
      await patchDocRecord(isLocalSession, 'hydroposts', b.post.id, {
        lossReason: text,
        lossReasonLps: b.missing,
        lossReasonBy: profile?.displayName ?? '',
        updatedAt: new Date().toISOString(),
      });
      await recordAuditLog(isLocalSession, profile, 'SUV_YO‘QOTISH', `hydroposts/${b.post.id}`, `${b.post.name}: ${b.missing} l/s. ${text}`);
    } finally {
      setSaving(false);
    }
  };

  const { post } = b;
  const state = canalState(post);
  const parts: [TextKey, number, string][] = [
    ['Kanalga ochilgan', b.arrived, 'text-sky-400'],
    ['Aholiga', b.population, 'text-slate-50'],
    ['Dalalarda ochiq', b.fieldsLps, 'text-slate-50'],
    ...(b.waiting > 0 ? [['Hali ochilmagan', b.waiting, 'text-amber-400'] satisfies [TextKey, number, string]] : []),
    b.missing < 0
      ? ['Ortiqcha yozilgan', b.arrived > 0 ? -b.missing : 0, 'text-amber-400']
      : ['Topilmadi', lostLps(b), isShort(b) ? 'text-rose-400' : 'text-slate-50'],
  ];
  const given = new Set((post.shares ?? []).map((s) => s.farmerId));
  const onCanal = data.farmers.filter((f) => f.hydropostId === post.id);
  const farmers = onCanal
    .filter((f) => given.has(f.id) || f.status === 'open' || f.status === 'paused')
    .sort((a, c) => c.flowRateLps - a.flowRateLps);
  const ids = new Set(onCanal.map((f) => f.id));
  const photos = data.photoProofs.filter((p) => p.canalId === post.id || ids.has(p.farmerId)).sort((a, c) => c.createdAt.localeCompare(a.createdAt)).slice(0, 12);
  const zoomed = photos.find((p) => p.id === zoomId);

  return (
    <Modal
      title={tData(post.name)}
      note={`${t('Kanal boshlig‘i')}: ${post.responsibleName ? tName(post.responsibleName) : t('Belgilanmagan')}`}
      onClose={onClose}
      wide
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
        <Badge tone={CANAL_LOOK[state].tone}>{t(CANAL_LOOK[state].label)}</Badge>
        {state === 'open' && post.openedAt && <span>{t('Ochilgan')}: <span className="tabular-nums">{formatUzTimestamp(new Date(post.openedAt))}</span></span>}
        {post.measuredAt && (
          <span>
            {t('Oxirgi yozuv')}: <span className="tabular-nums">{formatUzTimestamp(new Date(post.measuredAt))}</span> · {tName(post.measuredBy ?? '')}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-2">
        {parts.map(([label, value, cls]) => (
          <div key={label} className="rounded-lg bg-canvas border border-line p-3">
            <div className="text-xs text-slate-400">{t(label)}</div>
            <div className={`text-lg font-bold tabular-nums ${cls}`}>
              {formatLps(value)} <span className="text-xs font-medium">{t('l/s')}</span>
            </div>
          </div>
        ))}
      </div>

      {b.state === 'over' && (
        <p className="text-xs text-amber-400">{t('Berilgan suv kelganidan ko‘p yozilgan. O‘lchovlardan biri noto‘g‘ri: qayta o‘lchash kerak.')}</p>
      )}
      {b.state === 'unmeasured' && (
        <p className="text-xs text-amber-400">{t('Dalada suv ochiq, lekin kanal boshlig‘i bu kanalni ochilgan deb yozmagan.')}</p>
      )}

      <div>
        <h4 className="text-xs font-semibold text-slate-200">{t('Suv olayotgan fermerlar')} ({farmers.length})</h4>
        {farmers.length === 0 ? (
          <p className="py-2 text-xs text-slate-400">{t('Bu kanaldan hozir hech bir fermerga suv berilmayapti.')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {farmers.map((f) => {
              const entered = flowEnteredBy(f.id, data.waterActions);
              const share = shareOf(post, f.id);
              return (
                <li key={f.id} className="py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-100">
                      {tName(f.name)} <span className="text-slate-400">{f.contourNumber} · {haText(f.areaHa)}</span>
                    </div>
                    <div className="text-xs text-slate-400">
                      {f.status === 'open' && entered
                        ? `${t('Dalada ochdi')}: ${tName(entered.operatorName)} · ${formatUzTimestamp(new Date(entered.createdAt))}`
                        : `${t('Xodim')}: ${staffOf(f)}`}
                    </div>
                  </div>
                  <div className="text-right text-sm tabular-nums">
                    {f.status === 'open' ? (
                      <strong className="text-sky-400">{formatLps(f.flowRateLps)} {t('l/s')}</strong>
                    ) : (
                      <span className="text-amber-400">{t(f.status === 'paused' ? 'Dalada to‘xtatilgan' : 'Dalada hali ochilmagan')}</span>
                    )}
                    {share > 0 && <div className="text-xs text-slate-400">{t('Kanaldan ajratilgan')}: {formatLps(share)} {t('l/s')}</div>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {photos.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-200">{t('Kanal va dalalardan rasmlar')}</h4>
          {zoomed && (
            <button type="button" onClick={() => setZoomId('')} className="block w-full" aria-label={t('Yopish')}>
              <img src={zoomed.dataUrl} alt="" className="w-full max-h-96 object-contain rounded-lg bg-canvas" />
            </button>
          )}
          <ul className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {photos.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setZoomId(p.id)} className="w-full text-left rounded-lg border border-line bg-canvas overflow-hidden hover:border-sky-500/60">
                  <img src={p.dataUrl} alt="" loading="lazy" className="w-full h-20 object-cover" />
                  <span className="block px-2 py-1.5 text-[11px] leading-snug text-slate-300">
                    {p.canalId ? tData(p.farmerName) : tName(p.farmerName)}
                    <span className="block text-slate-400">
                      {t(ACTION_LOOK[p.actionType].label)} · {formatUzTimestamp(new Date(p.createdAt))}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {isShort(b) && (
        <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/5 space-y-2">
          <p className="text-sm font-semibold text-rose-400">
            {t('{n} l/s suv qayerga ketgani noma’lum ({pct}%)', { n: formatLps(b.missing), pct: b.pct })}
          </p>
          <p className="text-xs text-slate-300">
            {t('Dalalardagi oqimni qayta o‘lchatib ko‘ring, keyin sababini yozing.')}
          </p>
          {isDispatcherOrAdmin && (
            <div className="flex flex-wrap gap-2">
              <input
                aria-label={t('Sabab')}
                value={reason}
                maxLength={240}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('Masalan: ariqdan sizib ketgan')}
                className={`${FIELD} flex-1 min-w-52`}
              />
              <button type="button" disabled={saving || reason.trim().length < 3} onClick={() => void saveReason()} className={BTN_PRIMARY}>
                {t('Sababni saqlash')}
              </button>
            </div>
          )}
          {b.state === 'explained' && b.post.lossReasonBy && (
            <p className="text-xs text-slate-400">{t('Yozdi')}: {tName(b.post.lossReasonBy)}</p>
          )}
        </div>
      )}

    </Modal>
  );
}
