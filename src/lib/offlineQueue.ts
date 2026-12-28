import type { OfflinePendingAction } from '../types';

const QUEUE_KEY = 'oqava_suv_offline_queue_v1';
const SYNCED_KEY = 'oqava_suv_offline_synced_v1';

export interface SyncedQueueRecord {
  localId: string;
  farmerName: string;
  contourNumber: string;
  actionType: OfflinePendingAction['actionType'];
  reason: string;
  capturedAtLabel: string;
  syncedAt: string;
}

export function loadOfflineQueue(): OfflinePendingAction[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(items: OfflinePendingAction[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  } catch {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-5)));
    } catch {
      // Ignore if still full
    }
  }
}

export function enqueueOfflineAction(item: OfflinePendingAction): OfflinePendingAction[] {
  const current = loadOfflineQueue();
  const next = [...current, item];
  saveOfflineQueue(next);
  return next;
}

export function removeOfflineAction(localId: string): OfflinePendingAction[] {
  const next = loadOfflineQueue().filter((x) => x.localId !== localId);
  saveOfflineQueue(next);
  return next;
}

export function loadSyncedHistory(): SyncedQueueRecord[] {
  try {
    const raw = localStorage.getItem(SYNCED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordSyncedItem(item: OfflinePendingAction): SyncedQueueRecord[] {
  const next: SyncedQueueRecord[] = [
    {
      localId: item.localId,
      farmerName: item.farmerName,
      contourNumber: item.contourNumber,
      actionType: item.actionType,
      reason: item.reason,
      capturedAtLabel: item.capturedAtLabel,
      syncedAt: new Date().toISOString(),
    },
    ...loadSyncedHistory(),
  ].slice(0, 15);
  try {
    localStorage.setItem(SYNCED_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}
