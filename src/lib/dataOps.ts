import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { updateLocalWorkspace } from './localStore';
import { enqueueServerOp } from './outbox';
import type {
  AuditLog,
  BillingInvoice,
  Farmer,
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
  | 'waterActions'
  | 'photoProofs'
  | 'incidents'
  | 'notifications'
  | 'schedules'
  | 'auditLogs'
  | 'settings';

export type PatchCollectionName =
  | 'farmers'
  | 'hydroposts'
  | 'incidents'
  | 'billingInvoices'
  | 'schedules'
  | 'notifications';

export async function saveDocRecord<T extends Record<string, unknown>>(
  isLocal: boolean,
  collectionName: SaveCollectionName,
  id: string,
  payload: T
): Promise<void> {
  if (isLocal) {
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
    enqueueServerOp('save', collectionName, id, payload);
    return;
  }

  try {
    await setDoc(doc(db, collectionName, id), payload);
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
    updateLocalWorkspace((prev) => {
      if (collectionName === 'farmers') {
        return {
          ...prev,
          farmers: prev.farmers.map((f) => (f.id === id ? ({ ...f, ...patch } as Farmer) : f)),
        };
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
      if (collectionName === 'billingInvoices') {
        return {
          ...prev,
          invoices: prev.invoices.map((inv) =>
            inv.id === id ? ({ ...inv, ...patch } as BillingInvoice) : inv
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
    enqueueServerOp('patch', collectionName, id, patch);
    return;
  }

  try {
    await updateDoc(doc(db, collectionName, id), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${collectionName}/${id}`);
  }
}

export async function deleteDocRecord(
  isLocal: boolean,
  collectionName: 'farmers' | 'schedules',
  id: string
): Promise<void> {
  if (isLocal) {
    updateLocalWorkspace((prev) => {
      if (collectionName === 'farmers') {
        return { ...prev, farmers: prev.farmers.filter((f) => f.id !== id) };
      }
      return { ...prev, schedules: (prev.schedules ?? []).filter((s) => s.id !== id) };
    });
    enqueueServerOp('delete', collectionName, id);
    return;
  }

  try {
    await deleteDoc(doc(db, collectionName, id));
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
