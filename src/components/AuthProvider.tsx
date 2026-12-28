import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import { SESSION_EXPIRED_EVENT } from '../lib/serverSync';
import type { UserProfile, UserRole } from '../types';

const TOKEN_STORAGE_KEY = 'oqava_session_token';
const CACHED_SESSION_KEY = 'oqava_cached_session_v1';
// How long after the session itself expires a tablet without internet may keep recording work
const OFFLINE_GRACE_MS = 23 * 24 * 3600 * 1000;

interface ServerSession {
  uid: string;
  displayName: string;
  role: UserRole;
  tabletId: string;
  assignedMassif: string;
  exp: number;
}

/** Random ID of this browser, used to tie an operator account to one tablet. */
function getDeviceId(): string {
  try {
    let id = localStorage.getItem('oqava_device_id');
    if (!id) {
      id = `dev_${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
      localStorage.setItem('oqava_device_id', id);
    }
    return id;
  } catch {
    return '';
  }
}

// Remembered so a tablet reloaded without internet stays signed in. Holds no token:
// the server still checks the real session on every request.
function cacheSession(session: ServerSession | null): void {
  try {
    if (session) localStorage.setItem(CACHED_SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(CACHED_SESSION_KEY);
  } catch {
    // Ignore storage issues
  }
}

function readCachedSession(): ServerSession | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHED_SESSION_KEY) || 'null') as ServerSession | null;
    return parsed && parsed.exp + OFFLINE_GRACE_MS > Date.now() ? parsed : null;
  } catch {
    return null;
  }
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  authError: string | null;
  isAdmin: boolean;
  isDispatcherOrAdmin: boolean;
  isLocalSession: boolean;
  signInWithCredentials: (login: string, password: string) => Promise<void>;
  registerWithCredentials: (name: string, email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  updateOwnProfile: (patch: Partial<UserProfile>) => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function translateAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Login yoki parol noto‘g‘ri.';
    case 'auth/invalid-email':
      return 'Login yoki emailni to‘g‘ri kiriting.';
    case 'auth/email-already-in-use':
      return 'Bu login allaqachon ro‘yxatdan o‘tgan.';
    case 'auth/weak-password':
      return 'Parol kamida 6 ta belgidan iborat bo‘lishi kerak.';
    case 'auth/operation-not-allowed':
      return 'Firebase Console → Authentication → Sign-in method bo‘limida Email/Password ni yoqing.';
    case 'auth/too-many-requests':
      return 'Urinishlar juda ko‘p. Birozdan so‘ng qayta urinib ko‘ring.';
    case 'auth/popup-closed-by-user':
      return '';
    default:
      return err instanceof Error ? err.message : 'Kirishda xatolik yuz berdi.';
  }
}

function serverSessionToProfile(session: ServerSession): UserProfile {
  const now = new Date().toISOString();
  return {
    id: session.uid,
    uid: session.uid,
    displayName: session.displayName,
    role: session.uid === 'tablet_local_01' ? 'operator' : session.role,
    tabletId: session.tabletId,
    assignedMassif: session.assignedMassif,
    isOnline: navigator.onLine,
    networkType: navigator.onLine ? '4G LTE' : 'Oflayn',
    lastLat: 40.053658,
    lastLng: 65.637634,
    lastSyncAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLocalSession, setIsLocalSession] = useState(false);

  const isBootstrappedAdmin =
    Boolean(user?.emailVerified) && user?.email === BOOTSTRAPPED_ADMIN_EMAIL;

  const ensureUserProfile = useCallback(async (fbUser: User): Promise<UserProfile> => {
    const userRef = doc(db, 'users', fbUser.uid);
    const privateRef = doc(db, 'users', fbUser.uid, 'private', 'info');
    const now = new Date().toISOString();

    let existingSnap;
    try {
      existingSnap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
    }

    const isAdminEmail =
      Boolean(fbUser.emailVerified) && fbUser.email === BOOTSTRAPPED_ADMIN_EMAIL;

    if (existingSnap && existingSnap.exists()) {
      const data = existingSnap.data() as Omit<UserProfile, 'id'>;
      try {
        const privSnap = await getDoc(privateRef);
        if (!privSnap.exists() && fbUser.email) {
          await setDoc(privateRef, {
            uid: fbUser.uid,
            email: fbUser.email,
            updatedAt: now,
          });
        }
      } catch (err) {
        console.warn('Private info check skipped:', err);
      }
      return { id: existingSnap.id, ...data };
    }

    const assignedRole: UserRole = isAdminEmail ? 'admin' : 'operator';
    const newProfile: Omit<UserProfile, 'id'> = {
      uid: fbUser.uid,
      displayName: (fbUser.displayName || fbUser.email?.split('@')[0] || 'Foydalanuvchi').slice(
        0,
        100
      ),
      role: assignedRole,
      tabletId: isAdminEmail ? 'Markaziy-01' : `Planshet-${fbUser.uid.slice(0, 2).toUpperCase()}`,
      assignedMassif: 'Ziyovuddin massivi',
      batteryPercent: 92,
      isOnline: navigator.onLine,
      networkType: navigator.onLine ? '4G LTE' : 'Oflayn',
      lastLat: 40.053658,
      lastLng: 65.637634,
      gpsAccuracy: 2.8,
      todayActionsCount: 0,
      assignedFarmersCount: 0,
      lastSyncAt: now,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await setDoc(userRef, newProfile);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}`);
    }

    if (fbUser.email) {
      try {
        await setDoc(privateRef, {
          uid: fbUser.uid,
          email: fbUser.email,
          updatedAt: now,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}/private/info`);
      }
    }

    if (isAdminEmail) {
      try {
        await setDoc(doc(db, 'admins', fbUser.uid), {
          uid: fbUser.uid,
          grantedAt: now,
        });
      } catch {
        // Ignore if already exists
      }
    }

    return { id: fbUser.uid, ...newProfile };
  }, []);

  useEffect(() => {
    void testConnection();
    let mounted = true;

    const checkServerSession = async (): Promise<boolean> => {
      try {
        const storedToken = sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
        const res = await fetch('/api/auth/session', {
          credentials: 'include',
          headers: storedToken ? { Authorization: `Bearer ${storedToken}` } : undefined,
        });
        if (!res.ok) throw new Error(`Session check failed: ${res.status}`);
        const json = (await res.json()) as { session: ServerSession | null };
        cacheSession(json.session);
        if (json.session && mounted) {
          setIsLocalSession(true);
          setProfile(serverSessionToProfile(json.session));
          return true;
        }
      } catch {
        // Server unreachable: continue offline with the last known session
        const cached = readCachedSession();
        if (cached && mounted) {
          setIsLocalSession(true);
          setProfile(serverSessionToProfile(cached));
          return true;
        }
      }
      return false;
    };

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!mounted) return;
      if (fbUser) {
        setUser(fbUser);
        setIsLocalSession(false);
        setAuthError(null);
        try {
          const loaded = await ensureUserProfile(fbUser);
          if (mounted) setProfile(loaded);
        } catch (err) {
          if (mounted) {
            setAuthError(
              err instanceof Error ? err.message : 'Profilni yuklashda xatolik yuz berdi'
            );
          }
        } finally {
          if (mounted) setAuthReady(true);
        }
        return;
      }

      setUser(null);
      const hasServer = await checkServerSession();
      if (!hasServer && mounted) {
        setIsLocalSession(false);
        setProfile(null);
      }
      if (mounted) setAuthReady(true);
    });

    const onExpired = () => {
      cacheSession(null);
      setIsLocalSession(false);
      setProfile(null);
      setAuthError('Sessiya tugagan yoki hisob bloklangan. Qayta kiring.');
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);

    return () => {
      mounted = false;
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
      unsub();
    };
  }, [ensureUserProfile]);

  const signInWithCredentials = useCallback(async (login: string, password: string) => {
    setAuthError(null);
    const trimmed = login.trim();
    if (!trimmed.includes('@')) {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ login: trimmed, password, deviceId: getDeviceId() }),
        });
        const json = (await res.json()) as {
          session?: ServerSession;
          token?: string;
          error?: string;
        };
        if (!res.ok || !json.session) {
          const msg = json.error || 'Login yoki parol noto‘g‘ri.';
          setAuthError(msg);
          throw new Error(msg);
        }
        if (json.token) {
          try {
            sessionStorage.setItem(TOKEN_STORAGE_KEY, json.token);
          } catch {
            // Ignore storage issues
          }
        }
        cacheSession(json.session);
        setUser(null);
        setIsLocalSession(true);
        setProfile(serverSessionToProfile(json.session));
        return;
      } catch (err) {
        if (err instanceof Error && err.message) {
          setAuthError(err.message);
        } else {
          setAuthError('Kirishda xatolik yuz berdi.');
        }
        throw err;
      }
    }

    try {
      await signInWithEmailAndPassword(auth, trimmed, password);
    } catch (err) {
      const msg = translateAuthError(err);
      if (msg) setAuthError(msg);
      throw err;
    }
  }, []);

  const registerWithCredentials = useCallback(
    async (name: string, email: string, password: string) => {
      setAuthError(null);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (name.trim()) {
          await updateProfile(cred.user, { displayName: name.trim().slice(0, 100) });
        }
      } catch (err) {
        const msg = translateAuthError(err);
        if (msg) setAuthError(msg);
        throw err;
      }
    },
    []
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = translateAuthError(err);
      if (msg) setAuthError(msg);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    cacheSession(null);
    try {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // Ignore
    }
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // Ignore
    }
    if (auth.currentUser) {
      await signOut(auth);
    }
    setIsLocalSession(false);
    setProfile(null);
    setUser(null);
  }, []);

  const updateOwnProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      if (!profile) return;
      const safePatch = { ...patch, updatedAt: new Date().toISOString() };
      if (isLocalSession || !user) {
        setProfile((prev) => (prev ? { ...prev, ...safePatch } : prev));
        return;
      }
      try {
        await updateDoc(doc(db, 'users', user.uid), safePatch);
        setProfile((prev) => (prev ? { ...prev, ...safePatch } : prev));
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user, profile, isLocalSession]
  );

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    const loaded = await ensureUserProfile(user);
    setProfile(loaded);
  }, [user, ensureUserProfile]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const isAdmin = isBootstrappedAdmin || profile?.role === 'admin';
  const isDispatcherOrAdmin = isAdmin || profile?.role === 'dispatcher';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        authError,
        isAdmin,
        isDispatcherOrAdmin,
        isLocalSession,
        signInWithCredentials,
        registerWithCredentials,
        signInWithGoogle,
        signOutUser,
        updateOwnProfile,
        refreshProfile,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
