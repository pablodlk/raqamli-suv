import { useEffect, useState } from 'react';
import { t, tData, tName, useLang, type TextKey } from '../lib/i18n';
import { listPendingOps, OUTBOX_EVENT } from '../lib/outbox';

/** One not yet delivered change, as shown to the operator. */
export interface PendingItem {
  key: string;
  title: string;
  label: string;
  detail: string;
  createdAt: string;
  photoDataUrl: string;
}

const ACTION_LABEL: Record<string, TextKey> = { open: 'OCHISH', pause: 'TO‘XTATISH', close: 'YOPISH', measure: 'QAYTA O‘LCHASH' };

async function loadPendingItems(): Promise<PendingItem[]> {
  const ops = await listPendingOps();
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const photos = new Map<string, string>();
  for (const { collection, payload } of ops) {
    if (collection === 'photoProofs' && !payload?.part) photos.set(text(payload?.actionId), text(payload?.dataUrl));
  }
  const items: PendingItem[] = [];
  const shownActions = new Set<string>();
  for (const { key, op, collection, id, payload = {} } of ops) {
    const base = { key, createdAt: text(payload.createdAt) || text(payload.updatedAt), photoDataUrl: photos.get(id) ?? '' };
    if (collection === 'waterActions') {
      shownActions.add(id);
      const days = Number(payload.plannedDurationDays) || 0;
      items.push({
        ...base,
        title: `${tName(text(payload.farmerName))} (${text(payload.contourNumber)})`,
        label: `${t(ACTION_LABEL[text(payload.actionType)] ?? 'AMAL')}${payload.actionType === 'open' && days ? ` · ${t('{n} kun', { n: days })}` : ''}`,
        detail: tData(text(payload.reason)),
      });
    } else if (collection === 'incidents' && op === 'save') {
      shownActions.add(id);
      items.push({ ...base, title: text(payload.locationLabel), label: `${t('AVARIYA')} ${text(payload.code)}`, detail: tData(text(payload.reason)) });
    } else if (collection === 'farmers' && op === 'patch' && payload.cropPlots && !payload.status && !payload.addedBy) {
      items.push({ ...base, title: t('Ekin maydonlari'), label: t('EKIN YANGILANDI'), detail: tData(text(payload.cropType)) });
    } else if (collection === 'farmers' && payload.addedBy) {
      items.push({ ...base, title: tName(text(payload.name)) || t('Yangi dala'), label: t('YANGI DALA'), detail: `${Number(payload.areaHa) || 0} ${t('ga')} · ${tData(text(payload.cropType))}` });
    } else if (collection === 'corrections') {
      const lps = (v: unknown) => Number((v as { flowRateLps?: unknown } | undefined)?.flowRateLps) || 0;
      items.push({ ...base, title: `${tName(text(payload.farmerName))} (${text(payload.contourNumber)})`, label: t('TUZATISH'), detail: `${lps(payload.before)} → ${lps(payload.after)} ${t('l/s')}` });
    } else if (collection === 'hydroposts') {
      items.push({ ...base, title: t('Kanal'), label: t('KANAL'), detail: `${Number(payload.flowRateLps) || 0} ${t('l/s')}` });
    } else if (collection === 'photoProofs' && !shownActions.has(text(payload.actionId))) {
      // Its action has already been delivered, the photo has not
      items.push({ ...base, title: tData(tName(text(payload.farmerName))), label: t('FOTO-ISBOT'), detail: tData(text(payload.reason)), photoDataUrl: text(payload.dataUrl) });
    }
  }
  return items;
}

export function usePendingItems(): PendingItem[] {
  const lang = useLang();
  const [items, setItems] = useState<PendingItem[]>([]);
  useEffect(() => {
    let latest = 0;
    const refresh = () => {
      latest += 1;
      const run = latest;
      loadPendingItems().then(
        (next) => {
          if (run === latest) setItems(next);
        },
        (err) => console.warn('Pending changes could not be read:', err)
      );
    };
    refresh();
    window.addEventListener(OUTBOX_EVENT, refresh);
    return () => {
      latest = -1;
      window.removeEventListener(OUTBOX_EVENT, refresh);
    };
  }, [lang]);
  return items;
}
