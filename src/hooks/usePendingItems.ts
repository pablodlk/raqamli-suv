import { useEffect, useState } from 'react';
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

const ACTION_LABEL: Record<string, string> = { open: 'OCHISH', pause: 'TO‘XTATISH', close: 'YOPISH' };

async function loadPendingItems(): Promise<PendingItem[]> {
  const ops = await listPendingOps();
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const photos = new Map<string, string>();
  for (const { collection, payload } of ops) {
    if (collection === 'photoProofs') photos.set(text(payload?.actionId), text(payload?.dataUrl));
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
        title: `${text(payload.farmerName)} (${text(payload.contourNumber)})`,
        label: `${ACTION_LABEL[text(payload.actionType)] ?? 'AMAL'}${payload.actionType === 'open' && days ? ` · ${days} kun` : ''}`,
        detail: text(payload.reason),
      });
    } else if (collection === 'incidents' && op === 'save') {
      shownActions.add(id);
      items.push({ ...base, title: text(payload.locationLabel), label: `AVARIYA ${text(payload.code)}`, detail: text(payload.reason) });
    } else if (collection === 'farmers' && op === 'patch' && payload.cropPlots && !payload.status) {
      items.push({ ...base, title: 'Ekin maydonlari', label: 'EKIN YANGILANDI', detail: text(payload.cropType) });
    } else if (collection === 'photoProofs' && !shownActions.has(text(payload.actionId))) {
      // Its action has already been delivered, the photo has not
      items.push({ ...base, title: text(payload.farmerName), label: 'FOTO-ISBOT', detail: text(payload.reason), photoDataUrl: text(payload.dataUrl) });
    }
  }
  return items;
}

export function usePendingItems(): PendingItem[] {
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
  }, []);
  return items;
}
