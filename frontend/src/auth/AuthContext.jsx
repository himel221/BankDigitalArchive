import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiError, get, onAuthProblem, post, tokenStore } from '../api/client';
const FLASH_KEY = 'archive-flash';
export function setFlash(type, message) {
  try {
    sessionStorage.setItem(FLASH_KEY, JSON.stringify({ type, message }));
  } catch {
    /* ignore */
  }
}
let lastTaken = null;
/** Reads the pending message once (repeat calls within a second return it again, for React StrictMode). */
export function takeFlash() {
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
const AuthContext = createContext(null);
const DEFAULT_CONFIG = {
  brandName: 'Bank Digital Archive',
  orgName: 'Enterprise Records Management',
  version: '6.0',
  allowRegistration: true,
  lockoutThreshold: 5,
  lockoutMinutes: 15,
  idleTimeoutMinutes: 30,
  passwordPolicy: '',
};
export function AuthProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [me, setMe] = useState(null);
  const [registry, setRegistry] = useState(null);
  const [loading, setLoading] = useState(true);
  const loadMe = useCallback(async () => {
    if (!tokenStore.get()) {
      setMe(null);
      return;
    }
    try {
      const m = await get('/api/auth/me');
      setMe(m);
      if (!m.mustChangePassword)
        get('/api/rbac/registry')
          .then(setRegistry)
          .catch(() => undefined);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        tokenStore.clear();
        setMe(null);
      } else throw e;
    }
  }, []);
  useEffect(() => {
    get('/api/auth/config')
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
  const can = useCallback((code) => perms.has(code), [perms]);
  const canAny = useCallback((...codes) => codes.some((c) => perms.has(c)), [perms]);
  const login = useCallback(async (userName, password, remember) => {
    const res = await post('/api/auth/login', { userName, password, remember });
    tokenStore.set(res.token, res.persistent);
    setMe(res.me);
    if (!res.me.mustChangePassword)
      get('/api/rbac/registry')
        .then(setRegistry)
        .catch(() => undefined);
    return res.me;
  }, []);
  const logout = useCallback(async (message) => {
    try {
      await post('/api/auth/logout');
    } catch {
      /* the session may already be gone */
    }
    tokenStore.clear();
    setFlash('info', message ?? 'You have been signed out securely.');
    setMe(null);
  }, []);
  const value = useMemo(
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
      setUnread: (n) => setMe((m) => (m ? { ...m, unreadNotifications: n } : m)),
    }),
    [config, me, loading, registry, can, canAny, login, logout, loadMe],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
/** Screens of the permission registry (route + view code), used for menus and the landing page. */
export const SCREEN_ROUTES = [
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
export function homeRoute(me) {
  if (!me) return '/login';
  const set = new Set(me.permissions);
  return SCREEN_ROUTES.find((s) => set.has(s.view))?.route ?? '/account';
}
