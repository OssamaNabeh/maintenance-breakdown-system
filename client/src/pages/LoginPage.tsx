import React, { useState } from 'react';
import { Eye, EyeOff, Globe, Layers, Lock, LogIn } from 'lucide-react';
import { useApp } from '../app/AppContext';

export function LoginPage() {
  const { lang, setLang, tr, login } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError(lang === 'ar' ? 'أدخل اسم المستخدم وكلمة المرور.' : 'Enter username and password.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(
        lang === 'ar'
          ? 'اسم المستخدم أو كلمة المرور غير صحيحة.'
          : err instanceof Error
            ? err.message
            : 'Invalid credentials.'
      );
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'var(--bg-app)',
      }}
    >
      <div className="card" style={{ width: '100%', maxWidth: 400 }}>
        <div className="card-body" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="brand-mark" style={{ width: 34, height: 34 }}>
                <Layers size={18} strokeWidth={2.1} />
              </span>
              <div>
                <h1 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{tr('appName')}</h1>
                <div className="field-hint">
                  {lang === 'ar' ? 'تسجيل الدخول للمتابعة' : 'Sign in to continue'}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              title={lang === 'ar' ? 'English' : 'العربية'}
            >
              <Globe size={17} />
            </button>
          </div>

          {error && (
            <div className="alert-error" style={{ padding: '9px 12px' }}>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label className="field-label">{lang === 'ar' ? 'اسم المستخدم' : 'Username'}</label>
              <input
                className="input"
                autoFocus
                autoComplete="username"
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username"
              />
            </div>

            <div className="field">
              <label className="field-label">{lang === 'ar' ? 'كلمة المرور' : 'Password'}</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPass ? 'text' : 'password'}
                  className="input"
                  autoComplete="current-password"
                  dir="ltr"
                  style={{ paddingInlineEnd: 38 }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  className="icon-btn"
                  style={{ position: 'absolute', top: 1, insetInlineEnd: 2 }}
                  onClick={() => setShowPass((v) => !v)}
                  aria-label="Toggle password"
                >
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button className="btn btn-primary" style={{ width: '100%', marginTop: 4, height: 40 }} disabled={submitting}>
              <LogIn size={16} />
              <span>{submitting ? tr('loading') : lang === 'ar' ? 'دخول' : 'Sign In'}</span>
            </button>
          </form>

          <div
            style={{
              borderTop: '1px solid var(--border)',
              paddingTop: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 12,
              color: 'var(--text-muted)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Lock size={12} />
              <span>{lang === 'ar' ? 'صلاحيات حسب الحساب' : 'Role-based access'}</span>
            </span>
            <span dir="ltr">
              Developed by <strong style={{ color: 'var(--text)' }}>Eng.Osama Nabih</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
