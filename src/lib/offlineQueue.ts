import type { OfflinePendingAction } from '../types';

// Older versions kept offline actions in this separate queue. New actions go straight
// to the outbox; TabletView moves whatever is still stored here over to it.
const QUEUE_KEY = 'oqava_suv_offline_queue_v1';
const SYNCED_KEY = 'oqava_suv_offline_synced_v1';

export interface SyncedQueueRecord {
  localId: string;
  farmerName: string;
  contourNumber: string;
  reason: string;
  /** Why the server refused it; absent when it was accepted. */
  rejected?: string;
}

function readList<T>(key: string): T[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function loadLegacyQueue(): OfflinePendingAction[] {
  return readList<OfflinePendingAction>(QUEUE_KEY);
}

export function removeLegacyAction(localId: string): void {
  // Always shorter than what is stored, so this cannot run out of space
  localStorage.setItem(QUEUE_KEY, JSON.stringify(loadLegacyQueue().filter((x) => x.localId !== localId)));
}

export function loadSyncedHistory(): SyncedQueueRecord[] {
  return readList<SyncedQueueRecord>(SYNCED_KEY);
}

export function recordSyncedItem(item: SyncedQueueRecord): void {
  const next = [item, ...loadSyncedHistory().filter((x) => x.localId !== item.localId)].slice(0, 15);
  try {
    localStorage.setItem(SYNCED_KEY, JSON.stringify(next));
  } catch {
    // Only a convenience list
  }
}
