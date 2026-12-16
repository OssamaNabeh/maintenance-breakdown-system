import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getAuthToken, setAuthToken } from '../api/client';
import { Lang, t, TranslationKey } from '../i18n/translations';

export interface AuthUser {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'engineer';
}

export interface AppSettings {
  classification_threshold_minutes: number;
  classification_boundary_rule: 'minor' | 'major';
  hours_per_day: number;
}

export interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AppContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  tr: (key: TranslationKey) => string;
  user: AuthUser | null;
  authLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  settings: AppSettings;
  refreshSettings: () => Promise<void>;
  notify: (message: string, type?: ToastItem['type']) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('maint_lang') === 'ar' ? 'ar' : 'en'));
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('maint_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return 'light';
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [settings, setSettings] = useState<AppSettings>({
    classification_threshold_minutes: 300,
    classification_boundary_rule: 'minor',
    hours_per_day: 24,
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('maint_lang', lang);
  }, [lang]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('maint_theme', theme);
  }, [theme]);

  const refreshSettings = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const res = await api.get<{ data: AppSettings }>('/settings');
      if (res.data) setSettings(res.data);
    } catch {
      // Keep default settings if unreachable
    }
  }, []);

  useEffect(() => {
    const checkSession = async () => {
      const tok = getAuthToken();
      if (!tok) {
        setAuthLoading(false);
        return;
      }
      try {
        // PERFORMANCE: verify the session and load settings at the same time
        const [res] = await Promise.all([api.get<{ user: AuthUser; token?: string }>('/auth/me'), refreshSettings()]);
        if (res.token) localStorage.setItem('maint_token', res.token);
        setUser(res.user);
      } catch {
        setAuthToken(null);
        setUser(null);
      } finally {
        setAuthLoading(false);
      }
    };
    checkSession();

    const onExpired = () => setUser(null);
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [refreshSettings]);

  const login = useCallback(
    async (username: string, password: string) => {
      const res = await api.post<{ token: string; user: AuthUser }>('/auth/login', { username, password });
      setAuthToken(res.token);
      setUser(res.user);
      await refreshSettings();
    },
    [refreshSettings]
  );

  const logout = useCallback(() => {
    const tok = getAuthToken();
    if (tok) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}` },
        keepalive: true,
      }).catch(() => {});
    }
    setAuthToken(null);
    setUser(null);
  }, []);

  // Periodic lightweight heartbeat so admin can see live online status & accurate session duration
  useEffect(() => {
    if (!user) return;
    const ping = () => {
      const tok = getAuthToken();
      if (!tok) return;
      fetch('/api/auth/heartbeat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}` },
        keepalive: true,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.token) localStorage.setItem('maint_token', data.token);
        })
        .catch(() => {});
    };

    // Ping immediately on mount so active sessions appear Online right away
    ping();

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') ping();
    }, 30_000);

    const onVisibility = () => ping();
    window.addEventListener('pagehide', ping);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener('pagehide', ping);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user]);

  const notify = useCallback((message: string, type: ToastItem['type'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, type, message }]);
    if (type !== 'error') {
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    }
  }, []);

  const tr = useCallback((key: TranslationKey) => t(lang, key), [lang]);
  const setLang = useCallback((l: Lang) => setLangState(l), []);
  const toggleTheme = useCallback(() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light')), []);

  return (
    <AppContext.Provider
      value={{ lang, setLang, theme, toggleTheme, tr, user, authLoading, login, logout, settings, refreshSettings, notify }}
    >
      {children}
      <div className="toast-container" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast ${item.type}`} role={item.type === 'error' ? 'alert' : 'status'}>
            <span>{item.message}</span>
            <button
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== item.id))}
              aria-label="Close"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
