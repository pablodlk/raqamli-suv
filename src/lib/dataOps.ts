import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { updateLocalWorkspace } from './localStore';
import { enqueueServerOp } from './outbox';
import { addCorrection, decideCorrection } from './corrections';
import type {
  AuditLog,
  Farmer,
  FlowCorrection,
  Hydropost,
  Incident,
  IrrigationSchedule,
  NotificationMessage,
  PhotoProof,
  SystemSettings,
  UserProfile,
  WaterAction,
} from '../types';

export type SaveCollectionName =
  | 'farmers'
  | 'hydroposts'
  | 'waterActions'
  | 'photoProofs'
  | 'incidents'
  | 'notifications'
  | 'schedules'
  | 'corrections'
  | 'auditLogs'
  | 'settings';

export type PatchCollectionName =
  | 'farmers'
  | 'hydroposts'
  | 'incidents'
  | 'schedules'
  | 'corrections'
  | 'notifications';

/**
 * Firestore keeps offline writes in its own cache, but their promises settle only once
 * the server answers. Waiting for that without internet would hang the screen.
 */
async function commit(write: Promise<void>): Promise<void> {
  if (navigator.onLine) return write;
  write.catch((err) => console.error('Firestore rejected an offline change:', err));
}

export async function saveDocRecord<T extends Record<string, unknown>>(
  isLocal: boolean,
  collectionName: SaveCollectionName,
  id: string,
  payload: T
): Promise<void> {
  if (isLocal) {
    // Stored for sending first: if that fails, the change must not look saved
    await enqueueServerOp('save', collectionName, id, payload);
    updateLocalWorkspace((prev) => {
      if (collectionName === 'settings') {
        return { ...prev, settings: payload as unknown as SystemSettings };
      }
      if (collectionName === 'farmers') {
        const nextItem = { id, ...(payload as unknown as Omit<Farmer, 'id'>) };
        const exists = prev.farmers.some((f) => f.id === id);
        return {
          ...prev,
          farmers: exists
            ? prev.farmers.map((f) => (f.id === id ? nextItem : f))
            : [...prev.farmers, nextItem],
        };
      }
      if (collectionName === 'corrections') return addCorrection(prev, { ...(payload as unknown as FlowCorrection), id });
      if (collectionName === 'hydroposts') {
        const nextItem = { id, ...(payload as unknown as Omit<Hydropost, 'id'>) };
        return { ...prev, hydroposts: [...prev.hydroposts.filter((h) => h.id !== id), nextItem] };
      }
      if (collectionName === 'waterActions') {
        return {
          ...prev,
          waterActions: [
            { id, ...(payload as unknown as Omit<WaterAction, 'id'>) },
            ...prev.waterActions.filter((x) => x.id !== id),
          ],
        };
      }
      if (collectionName === 'photoProofs') {
        return {
          ...prev,
          photoProofs: [
            { id, ...(payload as unknown as Omit<PhotoProof, 'id'>) },
            ...prev.photoProofs.filter((x) => x.id !== id),
          ],
        };
      }
      if (collectionName === 'incidents') {
        return {
          ...prev,
          incidents: [
            { id, ...(payload as unknown as Omit<Incident, 'id'>) },
            ...prev.incidents.filter((x) => x.id !== id),
          ],
        };
      }
      if (collectionName === 'notifications') {
        return {
          ...prev,
          notifications: [
            { id, ...(payload as unknown as Omit<NotificationMessage, 'id'>) },
            ...prev.notifications.filter((x) => x.id !== id),
          ],
        };
      }
      if (collectionName === 'schedules') {
        const nextItem = { id, ...(payload as unknown as Omit<IrrigationSchedule, 'id'>) };
        const cur = prev.schedules ?? [];
        const exists = cur.some((s) => s.id === id);
        return {
          ...prev,
          schedules: exists ? cur.map((s) => (s.id === id ? nextItem : s)) : [...cur, nextItem],
        };
      }
      if (collectionName === 'auditLogs') {
        const nextLog = { id, ...(payload as unknown as Omit<AuditLog, 'id'>) };
        return {
          ...prev,
          auditLogs: [nextLog, ...(prev.auditLogs ?? []).filter((l) => l.id !== id)].slice(0, 120),
        };
      }
      return prev;
    });
    return;
  }

  try {
    await commit(setDoc(doc(db, collectionName, id), payload));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${collectionName}/${id}`);
  }
}

export async function patchDocRecord(
  isLocal: boolean,
  collectionName: PatchCollectionName,
  id: string,
  patch: Record<string, unknown>
): Promise<void> {
  if (isLocal) {
    await enqueueServerOp('patch', collectionName, id, patch);
    updateLocalWorkspace((prev) => {
      if (collectionName === 'farmers') {
        return {
          ...prev,
          farmers: prev.farmers.map((f) => (f.id === id ? ({ ...f, ...patch } as Farmer) : f)),
        };
      }
      if (collectionName === 'corrections') {
        const { status, decidedBy } = patch as { status: 'approved' | 'rejected'; decidedBy: string };
        return decideCorrection(prev, id, status, decidedBy);
      }
      if (collectionName === 'hydroposts') {
        return {
          ...prev,
          hydroposts: prev.hydroposts.map((h) =>
            h.id === id ? ({ ...h, ...patch } as Hydropost) : h
          ),
        };
      }
      if (collectionName === 'incidents') {
        return {
          ...prev,
          incidents: prev.incidents.map((i) =>
            i.id === id ? ({ ...i, ...patch } as Incident) : i
          ),
        };
      }
      if (collectionName === 'schedules') {
        return {
          ...prev,
          schedules: (prev.schedules ?? []).map((s) =>
            s.id === id ? ({ ...s, ...patch } as IrrigationSchedule) : s
          ),
        };
      }
      if (collectionName === 'notifications') {
        return {
          ...prev,
          notifications: prev.notifications.map((n) =>
            n.id === id ? ({ ...n, ...patch } as NotificationMessage) : n
          ),
        };
      }
      return prev;
    });
    return;
  }

  try {
    await commit(updateDoc(doc(db, collectionName, id), patch));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${collectionName}/${id}`);
  }
}

export async function deleteDocRecord(
  isLocal: boolean,
  collectionName: 'farmers' | 'schedules' | 'hydroposts',
  id: string
): Promise<void> {
  if (isLocal) {
    await enqueueServerOp('delete', collectionName, id);
    updateLocalWorkspace((prev) => {
      if (collectionName === 'farmers') {
        return { ...prev, farmers: prev.farmers.filter((f) => f.id !== id) };
      }
      if (collectionName === 'hydroposts') {
        return { ...prev, hydroposts: prev.hydroposts.filter((h) => h.id !== id) };
      }
      return { ...prev, schedules: (prev.schedules ?? []).filter((s) => s.id !== id) };
    });
    return;
  }

  try {
    await commit(deleteDoc(doc(db, collectionName, id)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${id}`);
  }
}

export async function recordAuditLog(
  isLocal: boolean,
  profile: UserProfile | null,
  action: string,
  target: string,
  summary: string
): Promise<void> {
  if (!profile) return;
  const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const payload = {
    actorUid: profile.uid,
    actorName: profile.displayName,
    action,
    target,
    summary,
    createdAt: new Date().toISOString(),
  };
  await saveDocRecord(isLocal, 'auditLogs', id, payload);
}
