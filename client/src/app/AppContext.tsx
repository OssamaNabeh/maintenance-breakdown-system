import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api/client';
import { Lang, t, TranslationKey } from '../i18n/translations';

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
  settings: AppSettings;
  refreshSettings: () => Promise<void>;
  notify: (message: string, type?: ToastItem['type']) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('maint_lang') === 'en' ? 'en' : 'ar'));
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('maint_theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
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
    try {
      const res = await api.get<{ data: AppSettings }>('/settings');
      if (res.data) setSettings(res.data);
    } catch {
      // Keep default settings if server is momentarily unreachable
    }
  }, []);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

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
    <AppContext.Provider value={{ lang, setLang, theme, toggleTheme, tr, settings, refreshSettings, notify }}>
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
