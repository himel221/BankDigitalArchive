import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, get, onAuthProblem, post, tokenStore } from '../api/client';
import type { Me, PublicConfig, Registry } from '../api/types';

const FLASH_KEY = 'archive-flash';

export function setFlash(type: 'success' | 'error' | 'warning' | 'info', message: string) {
  try {
    sessionStorage.setItem(FLASH_KEY, JSON.stringify({ type, message }));
  } catch {
    /* ignore */
  }
}

type Flash = { type: 'success' | 'error' | 'warning' | 'info'; message: string };
let lastTaken: { flash: Flash; at: number } | null = null;

/** Reads the pending message once (repeat calls within a second return it again, for React StrictMode). */
export function takeFlash(): Flash | null {
  try {
    const raw = sessionStorage.getItem(FLASH_KEY);
    sessionStorage.removeItem(FLASH_KEY);
    if (raw) {
      lastTaken = { flash: JSON.parse(raw), at: Date.now() };
      return lastTaken.flash;
    }
  } catch {
    /* ignore */
  }
  return lastTaken && Date.now() - lastTaken.at < 1000 ? lastTaken.flash : null;
}

interface AuthState {
  config: PublicConfig | null;
  me: Me | null;
  loading: boolean;
  registry: Registry | null;
  can: (code: string) => boolean;
  canAny: (...codes: string[]) => boolean;
  login: (userName: string, password: string, remember: boolean) => Promise<Me>;
  logout: (message?: string) => Promise<void>;
  refresh: () => Promise<void>;
  setUnread: (n: number) => void;
}

const AuthContext = createContext<AuthState | null>(null);

const DEFAULT_CONFIG: PublicConfig = {
  brandName: 'Bank Digital Archive',
  orgName: 'Enterprise Records Management',
  version: '6.0',
  allowRegistration: true,
  lockoutThreshold: 5,
  lockoutMinutes: 15,
  idleTimeoutMinutes: 30,
  passwordPolicy: '',
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [registry, setRegistry] = useState<Registry | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    if (!tokenStore.get()) {
      setMe(null);
      return;
    }
    try {
      const m = await get<Me>('/api/auth/me');
      setMe(m);
      if (!m.mustChangePassword) get<Registry>('/api/rbac/registry').then(setRegistry).catch(() => undefined);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        tokenStore.clear();
        setMe(null);
      } else throw e;
    }
  }, []);

  useEffect(() => {
    get<PublicConfig>('/api/auth/config')
      .then((c) => {
        setConfig(c);
        document.title = c.brandName;
      })
      .catch(() => setConfig(DEFAULT_CONFIG));
    loadMe()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [loadMe]);

  useEffect(() => {
    onAuthProblem((code, message) => {
      if (code === 'PASSWORD_CHANGE_REQUIRED') {
        setMe((m) => (m ? { ...m, mustChangePassword: true } : m));
        return;
      }
      tokenStore.clear();
      setFlash(code === 'SESSION_TIMEOUT' ? 'warning' : 'info', message);
      setMe(null);
    });
  }, []);

  const perms = useMemo(() => new Set(me?.permissions ?? []), [me]);
  const can = useCallback((code: string) => perms.has(code), [perms]);
  const canAny = useCallback((...codes: string[]) => codes.some((c) => perms.has(c)), [perms]);

  const login = useCallback(async (userName: string, password: string, remember: boolean) => {
    const res = await post<{ token: string; persistent: boolean; me: Me }>('/api/auth/login', { userName, password, remember });
    tokenStore.set(res.token, res.persistent);
    setMe(res.me);
    if (!res.me.mustChangePassword) get<Registry>('/api/rbac/registry').then(setRegistry).catch(() => undefined);
    return res.me;
  }, []);

  const logout = useCallback(async (message?: string) => {
    try {
      await post('/api/auth/logout');
    } catch {
      /* the session may already be gone */
    }
    tokenStore.clear();
    setFlash('info', message ?? 'You have been signed out securely.');
    setMe(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      config: config ?? DEFAULT_CONFIG,
      me,
      loading,
      registry,
      can,
      canAny,
      login,
      logout,
      refresh: loadMe,
      setUnread: (n: number) => setMe((m) => (m ? { ...m, unreadNotifications: n } : m)),
    }),
    [config, me, loading, registry, can, canAny, login, logout, loadMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Screens of the permission registry (route + view code), used for menus and the landing page. */
export const SCREEN_ROUTES: { key: string; route: string; view: string }[] = [
  { key: 'dashboard', route: '/dashboard', view: 'ARC.DASHBOARD.VIEW' },
  { key: 'document', route: '/documents', view: 'ARC.DOCUMENTS.VIEW' },
  { key: 'folder', route: '/folders', view: 'ARC.FOLDERS.VIEW' },
  { key: 'department', route: '/master-data/department', view: 'MDM.DEPARTMENTS.VIEW' },
  { key: 'category', route: '/master-data/category', view: 'MDM.CATEGORIES.VIEW' },
  { key: 'filetype', route: '/master-data/file_type', view: 'MDM.FILE_TYPES.VIEW' },
  { key: 'user', route: '/users', view: 'SEC.USERS.VIEW' },
  { key: 'role', route: '/roles', view: 'SEC.ROLES.VIEW' },
  { key: 'activity_log', route: '/logs/activity', view: 'AUD.ACTIVITY_LOG.VIEW' },
  { key: 'login_log', route: '/logs/login', view: 'AUD.LOGIN_LOG.VIEW' },
];

export function homeRoute(me: Me | null): string {
  if (!me) return '/login';
  const set = new Set(me.permissions);
  return SCREEN_ROUTES.find((s) => set.has(s.view))?.route ?? '/account';
}
