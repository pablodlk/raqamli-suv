import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { DEFAULT_SETTINGS } from '../lib/seedService';
import {
  loadLocalWorkspace,
  saveLocalWorkspace,
  subscribeLocalWorkspace,
} from '../lib/localStore';
import {
  fetchPresence,
  fetchServerWorkspace,
  seedServerWorkspace,
  subscribeServerWorkspaceStream,
} from '../lib/serverSync';
import { localDateIso } from '../lib/geo';
import { usePolledJson } from './usePolledJson';
import { flushOutbox, hasPendingOps, setOutboxOwner } from '../lib/outbox';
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
import { useAuth } from '../components/AuthProvider';

export interface WorkspaceData {
  farmers: Farmer[];
  operators: UserProfile[];
  hydroposts: Hydropost[];
  incidents: Incident[];
  waterActions: WaterAction[];
  photoProofs: PhotoProof[];
  invoices: BillingInvoice[];
  notifications: NotificationMessage[];
  auditLogs: AuditLog[];
  schedules: IrrigationSchedule[];
  settings: SystemSettings;
  loading: boolean;
  error: string | null;
  reloadSettingsAndLogs: () => Promise<void>;
}

export function useWorkspaceData(): WorkspaceData {
  const { authReady, user, profile, isAdmin, isDispatcherOrAdmin, isLocalSession } = useAuth();
  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [operators, setOperators] = useState<UserProfile[]>([]);
  const [hydroposts, setHydroposts] = useState<Hydropost[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [waterActions, setWaterActions] = useState<WaterAction[]>([]);
  const [photoProofs, setPhotoProofs] = useState<PhotoProof[]>([]);
  const [invoices, setInvoices] = useState<BillingInvoice[]>([]);
  const [notifications, setNotifications] = useState<NotificationMessage[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [schedules, setSchedules] = useState<IrrigationSchedule[]>([]);
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const uid = user?.uid ?? '';
  const massif = profile?.assignedMassif ?? '';

  const applyLocalSnapshot = useCallback(() => {
    const snap = loadLocalWorkspace();
    setFarmers(snap.farmers);
    setOperators(snap.operators);
    setHydroposts(snap.hydroposts);
    setIncidents(snap.incidents);
    setWaterActions(snap.waterActions);
    setPhotoProofs(snap.photoProofs);
    setInvoices(snap.invoices);
    setNotifications(snap.notifications);
    setAuditLogs(snap.auditLogs);
    setSchedules(snap.schedules ?? []);
    setSettings(snap.settings);
    setError(null);
    setLoading(false);
  }, []);

  const reloadSettingsAndLogs = useCallback(async () => {
    if (isLocalSession) {
      applyLocalSnapshot();
      return;
    }
    if (!authReady || !uid) return;
    try {
      const cfgSnap = await getDoc(doc(db, 'settings', 'config'));
      if (cfgSnap.exists()) {
        setSettings(cfgSnap.data() as SystemSettings);
      } else {
        setSettings(DEFAULT_SETTINGS);
      }
    } catch (err) {
      console.warn('Settings read error:', err);
    }

    if (isAdmin) {
      try {
        const snap = await getDocs(query(collection(db, 'auditLogs'), limit(50)));
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setAuditLogs(rows);
      } catch (err) {
        console.warn('Audit logs read skipped:', err);
      }
    }
  }, [authReady, uid, isAdmin, isLocalSession, applyLocalSnapshot]);

  useEffect(() => {
    if (!authReady || !profile) {
      setLoading(false);
      return;
    }

    if (isLocalSession) {
      setOutboxOwner(profile.uid);
      applyLocalSnapshot();
      const unsubLocal = subscribeLocalWorkspace(applyLocalSnapshot);
      let active = true;

      const pullFromServer = async () => {
        if (!navigator.onLine) return;
        try {
          // Send local changes first, otherwise the server copy would overwrite them
          await flushOutbox();
          let remote = await fetchServerWorkspace();
          if (!remote) {
            remote = await seedServerWorkspace(loadLocalWorkspace());
          }
          if (remote && active && !hasPendingOps()) {
            saveLocalWorkspace({ ...remote, schedules: remote.schedules ?? [] });
          }
        } catch {
          // Offline / transient network error — keep cached localStorage state
        }
      };

      void pullFromServer();
      const unsubSse = subscribeServerWorkspaceStream(() => {
        void pullFromServer();
      });

      const onOnline = () => void pullFromServer();
      window.addEventListener('online', onOnline);
      const retryTimer = window.setInterval(() => {
        if (hasPendingOps()) void pullFromServer();
      }, 15_000);

      return () => {
        active = false;
        window.clearInterval(retryTimer);
        unsubLocal();
        unsubSse();
        window.removeEventListener('online', onOnline);
      };
    }

    if (!uid) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const unsubs: (() => void)[] = [];

    const onErr = (op: OperationType, path: string) => (err: unknown) => {
      const code = (err as { code?: string } | null)?.code ?? '';
      const msg = err instanceof Error ? err.message : String(err);
      if (code === 'unavailable' || msg.includes('unavailable') || msg.includes('offline')) {
        console.warn(`Firestore transient offline on ${path}:`, msg);
        setLoading(false);
        return;
      }
      try {
        handleFirestoreError(err, op, path);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    };

    void reloadSettingsAndLogs();

    const farmersQ = isDispatcherOrAdmin
      ? query(collection(db, 'farmers'), limit(200))
      : query(collection(db, 'farmers'), where('assignedOperatorUid', '==', uid), limit(100));
    unsubs.push(
      onSnapshot(
        farmersQ,
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Farmer, 'id'>) }))
            .sort((a, b) => a.contourNumber.localeCompare(b.contourNumber));
          setFarmers(rows);
          setLoading(false);
        },
        onErr(OperationType.LIST, 'farmers')
      )
    );

    const hpQ = isDispatcherOrAdmin
      ? query(collection(db, 'hydroposts'), limit(50))
      : query(collection(db, 'hydroposts'), where('massif', '==', massif), limit(50));
    unsubs.push(
      onSnapshot(
        hpQ,
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Hydropost, 'id'>) }))
            .sort((a, b) => a.code.localeCompare(b.code));
          setHydroposts(rows);
        },
        onErr(OperationType.LIST, 'hydroposts')
      )
    );

    const incQ = isDispatcherOrAdmin
      ? query(collection(db, 'incidents'), limit(50))
      : query(collection(db, 'incidents'), where('massif', '==', massif), limit(50));
    unsubs.push(
      onSnapshot(
        incQ,
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Incident, 'id'>) }))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          setIncidents(rows);
        },
        onErr(OperationType.LIST, 'incidents')
      )
    );

    const actQ = isDispatcherOrAdmin
      ? query(collection(db, 'waterActions'), limit(60))
      : query(collection(db, 'waterActions'), where('operatorUid', '==', uid), limit(60));
    unsubs.push(
      onSnapshot(
        actQ,
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<WaterAction, 'id'>) }))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          setWaterActions(rows);
        },
        onErr(OperationType.LIST, 'waterActions')
      )
    );

    const photoQ = isDispatcherOrAdmin
      ? query(collection(db, 'photoProofs'), limit(40))
      : query(collection(db, 'photoProofs'), where('operatorUid', '==', uid), limit(30));
    unsubs.push(
      onSnapshot(
        photoQ,
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<PhotoProof, 'id'>) }))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          setPhotoProofs(rows);
        },
        onErr(OperationType.LIST, 'photoProofs')
      )
    );

    const notifQ = isDispatcherOrAdmin
      ? query(collection(db, 'notifications'), limit(50))
      : query(collection(db, 'notifications'), where('targetUid', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        notifQ,
        (snap) => {
          const rows = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationMessage, 'id'>) }))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          setNotifications(rows);
        },
        onErr(OperationType.LIST, 'notifications')
      )
    );

    if (isDispatcherOrAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(100)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) }))
              .sort((a, b) => a.tabletId.localeCompare(b.tabletId));
            setOperators(rows);
          },
          onErr(OperationType.LIST, 'users')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'billingInvoices'), limit(100)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<BillingInvoice, 'id'>) }))
              .sort((a, b) => b.debtAmount - a.debtAmount);
            setInvoices(rows);
          },
          onErr(OperationType.LIST, 'billingInvoices')
        )
      );
    } else {
      setOperators([profile]);
      setInvoices([]);
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, uid, massif, isDispatcherOrAdmin, isLocalSession, profile, applyLocalSnapshot, reloadSettingsAndLogs]);

  const presence = usePolledJson(fetchPresence, 30_000, isLocalSession && isDispatcherOrAdmin);
  const today = localDateIso();
  const liveOperators = useMemo(() => {
    if (!isLocalSession) return operators;
    const byUid = new Map((presence ?? []).map((p) => [p.uid, p]));
    return operators.map((op) => {
      const live = byUid.get(op.uid);
      return {
        ...op,
        // Only what the tablet itself reported; unknown stays unknown
        batteryPercent: live?.batteryPercent ?? undefined,
        isOnline: live?.isOnline ?? false,
        networkType: live?.networkType || undefined,
        gpsAccuracy: live?.gpsAccuracy ?? undefined,
        lastLat: live?.lat ?? undefined,
        lastLng: live?.lng ?? undefined,
        lastSyncAt: live ? new Date(live.lastSeen).toISOString() : undefined,
        todayActionsCount: waterActions.filter(
          (a) => a.operatorUid === op.uid && localDateIso(new Date(a.createdAt)) === today
        ).length,
        assignedFarmersCount: farmers.filter((f) => f.assignedOperatorUid === op.uid).length,
      };
    });
  }, [farmers, isLocalSession, operators, presence, today, waterActions]);
  const ownNotifications = useMemo(
    () =>
      isDispatcherOrAdmin
        ? notifications
        : notifications.filter((n) => n.targetUid === profile?.uid || n.targetUid === 'all'),
    [isDispatcherOrAdmin, notifications, profile?.uid]
  );

  return {
    farmers,
    operators: liveOperators,
    hydroposts,
    incidents,
    waterActions,
    photoProofs,
    invoices,
    notifications: ownNotifications,
    auditLogs,
    schedules,
    settings,
    loading,
    error,
    reloadSettingsAndLogs,
  };
}
