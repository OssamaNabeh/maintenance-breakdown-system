import React, { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  Activity,
  Clock,
  Eye,
  Globe,
  Monitor,
  RefreshCw,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { api, clearApiCache } from '../api/client';
import { useApp } from '../app/AppContext';
import { ARABIC_MONTHS, ENGLISH_MONTHS } from '../i18n/translations';

interface SessionRow {
  id: number;
  user_id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'engineer';
  ip_address: string | null;
  user_agent: string | null;
  started_at: string | null;
  last_seen_at: string | null;
  ended_at: string | null;
  duration_seconds: number;
  is_online: boolean;
  actions_count: number;
}

interface SessionsSummary {
  online_now: number;
  logins_today: number;
  total_sessions: number;
  unique_users: number;
  unique_ips: number;
}

interface UserOption {
  username: string;
  display_name: string;
  role: string;
}

interface SessionAction {
  id: number;
  entity: string;
  entity_id: number | null;
  action: string;
  actor_username: string | null;
  ip_address: string | null;
  changed_at: string | null;
  details: Record<string, unknown> | null;
}

function formatDuration(sec: number, lang: 'ar' | 'en'): string {
  if (!sec || sec < 5) return lang === 'ar' ? 'أقل من دقيقة' : '< 1 min';
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (lang === 'ar') {
    if (hrs > 0) return `${hrs} س ${mins} د`;
    if (mins > 0) return remSec > 0 ? `${mins} د ${remSec} ث` : `${mins} د`;
    return `${remSec} ث`;
  }
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  return `${remSec}s`;
}

function formatDatePart(iso: string | null, lang: 'ar' | 'en'): string {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

function formatTimePart(iso: string | null, lang: 'ar' | 'en'): string {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return d.toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-US', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function parseDevice(ua: string | null): string {
  if (!ua) return '—';
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = '';
  if (/iPhone|iPad/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return os ? `${browser} · ${os}` : browser;
}

function describeAction(a: SessionAction, lang: 'ar' | 'en'): { title: string; sub?: string } {
  const det = a.details || {};
  const idTag = a.entity_id ? ` #${a.entity_id}` : '';
  const months = lang === 'ar' ? ARABIC_MONTHS : ENGLISH_MONTHS;

  if (a.entity === 'auth' && a.action === 'login') {
    return { title: lang === 'ar' ? 'تسجيل دخول' : 'Signed in' };
  }
  if (a.entity === 'auth' && a.action === 'logout') {
    return { title: lang === 'ar' ? 'تسجيل خروج' : 'Signed out' };
  }
  if (a.entity === 'breakdown') {
    const verbAr: Record<string, string> = {
      create: 'تسجيل عطل جديد',
      update: 'تعديل عطل',
      remove: 'إزالة عطل',
      restore: 'استرجاع عطل',
    };
    const verbEn: Record<string, string> = {
      create: 'Added breakdown',
      update: 'Updated breakdown',
      remove: 'Removed breakdown',
      restore: 'Restored breakdown',
    };
    const parts: string[] = [];
    if (det.machine_name) parts.push(String(det.machine_name));
    if (det.breakdown_date) parts.push(String(det.breakdown_date));
    if (det.duration_minutes != null) parts.push(`${det.duration_minutes} ${lang === 'ar' ? 'د' : 'min'}`);
    if (det.description) parts.push(String(det.description));
    return {
      title: `${(lang === 'ar' ? verbAr[a.action] : verbEn[a.action]) || a.action}${idTag}`,
      sub: parts.join(' · ') || undefined,
    };
  }
  if (a.entity === 'days_off') {
    const mIdx = Number(det.month) - 1;
    const mName = months[mIdx] || String(det.month ?? '');
    return {
      title: lang === 'ar' ? 'تعديل أيام الإجازة' : 'Updated days off',
      sub: det.year ? `${mName} ${det.year} → ${det.days_off} ${lang === 'ar' ? 'يوم' : 'days'}` : undefined,
    };
  }
  if (a.entity === 'import') {
    return {
      title: lang === 'ar' ? 'استيراد ملف Excel' : 'Imported Excel workbook',
      sub: det.inserted != null ? `${det.inserted} ${lang === 'ar' ? 'عطل' : 'breakdowns'}` : undefined,
    };
  }
  if (a.entity === 'export') {
    return {
      title: lang === 'ar' ? 'تصدير تقرير Excel' : 'Exported Excel report',
      sub: det.filename ? String(det.filename) : undefined,
    };
  }
  if (a.entity === 'duplicate_note') {
    return {
      title: lang === 'ar' ? 'تحديث ملاحظة عطل متكرر' : 'Updated duplicate root-cause note',
      sub: det.unique_key ? String(det.unique_key) : undefined,
    };
  }
  if (a.entity === 'settings') {
    return {
      title: lang === 'ar' ? 'تعديل إعدادات وقواعد الحساب' : 'Updated calculation settings',
      sub: det.threshold ? `${lang === 'ar' ? 'الحد' : 'Threshold'}: ${det.threshold}m · ${det.hours_per_day}h/d` : undefined,
    };
  }
  if (a.entity === 'user') {
    if (a.action === 'change_password') {
      return { title: lang === 'ar' ? 'تغيير كلمة المرور' : 'Changed password' };
    }
    return {
      title:
        lang === 'ar'
          ? `${a.action === 'create' ? 'إنشاء حساب' : a.action === 'deactivate' ? 'إيقاف حساب' : 'تفعيل حساب'}${idTag}`
          : `${a.action} user${idTag}`,
      sub: det.username ? `@${det.username}` : undefined,
    };
  }

  const entityAr: Record<string, string> = {
    machine: 'معدة',
    technician: 'فني',
    plants: 'مصنع',
    departments: 'قسم',
    machine_types: 'نوع معدة',
  };
  const actAr: Record<string, string> = {
    create: 'إضافة',
    update: 'تعديل',
    deactivate: 'إيقاف',
    reactivate: 'تفعيل',
  };
  return {
    title:
      lang === 'ar'
        ? `${actAr[a.action] || a.action} ${entityAr[a.entity] || a.entity}${idTag}`
        : `${a.action} ${a.entity}${idTag}`,
    sub: det.name ? String(det.name) : undefined,
  };
}

export function ActivityPage() {
  const { lang, tr, user, notify } = useApp();

  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [summary, setSummary] = useState<SessionsSummary>({
    online_now: 0,
    logins_today: 0,
    total_sessions: 0,
    unique_users: 0,
    unique_ips: 0,
  });
  const [usersList, setUsersList] = useState<UserOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [usernameFilter, setUsernameFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchText, setSearchText] = useState('');

  const [selectedSession, setSelectedSession] = useState<SessionRow | null>(null);
  const [sessionActions, setSessionActions] = useState<SessionAction[]>([]);
  const [actionsLoading, setActionsLoading] = useState(false);

  const load = useCallback(
    async (bustCache = false, silent = false) => {
      if (bustCache) clearApiCache();
      if (!silent) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (usernameFilter && usernameFilter !== 'all') params.set('username', usernameFilter);
        if (fromDate) params.set('from', fromDate);
        if (toDate) params.set('to', toDate);
        if (searchText.trim()) params.set('q', searchText.trim());
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await api.get<{ summary: SessionsSummary; users: UserOption[]; data: SessionRow[] }>(
          `/auth/sessions${qs}`
        );
        setSessions(res.data || []);
        if (res.summary) setSummary(res.summary);
        if (res.users) setUsersList(res.users);
      } catch (err) {
        if (!silent) notify(err instanceof Error ? err.message : 'Failed to load sessions', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [usernameFilter, fromDate, toDate, searchText, notify]
  );

  useEffect(() => {
    if (user?.role !== 'admin') return;
    const timer = setTimeout(() => load(true, false), 150);
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') load(true, true);
    }, 15_000);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, [load, user?.role]);

  const openActionsDrawer = async (s: SessionRow) => {
    setSelectedSession(s);
    setSessionActions([]);
    setActionsLoading(true);
    try {
      const res = await api.get<{ data: SessionAction[] }>(`/auth/sessions/${s.id}/actions`);
      setSessionActions(res.data || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load session actions', 'error');
    } finally {
      setActionsLoading(false);
    }
  };

  if (user?.role !== 'admin') {
    return <Navigate to="/analysis/up-to-date" replace />;
  }

  return (
    <>
      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={20} />
            <h1 className="page-title">{tr('activityTitle')}</h1>
          </div>
          <p className="page-subtitle">
            {lang === 'ar'
              ? 'مراقبة دخول المستخدمين، وقت البقاء، عنوان الـ IP، مع إمكانية عرض ما قام به المستخدم داخل الجلسة (للمدير فقط).'
              : 'Track who signed in, login date/time, session duration, IP address, and optional on-demand action logs (Admin only).'}
          </p>
        </div>
        <button className="btn btn-secondary" onClick={() => load(true)} disabled={loading}>
          <RefreshCw size={15} />
          <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 12,
          marginBottom: 16,
        }}
      >
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: summary.online_now > 0 ? '#16A34A' : 'var(--text-muted)',
                display: 'inline-block',
              }}
            />
            {lang === 'ar' ? 'متصل الآن' : 'Online Now'}
          </div>
          <div className="num" style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{summary.online_now}</div>
        </div>
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            <Clock size={13} style={{ verticalAlign: -2, marginInlineEnd: 4 }} />
            {lang === 'ar' ? 'دخول اليوم' : 'Logins Today'}
          </div>
          <div className="num" style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{summary.logins_today}</div>
        </div>
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            <Activity size={13} style={{ verticalAlign: -2, marginInlineEnd: 4 }} />
            {lang === 'ar' ? 'إجمالي الجلسات' : 'Total Sessions'}
          </div>
          <div className="num" style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{summary.total_sessions}</div>
        </div>
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            <Users size={13} style={{ verticalAlign: -2, marginInlineEnd: 4 }} />
            {lang === 'ar' ? 'مستخدمون / IPs' : 'Users / Unique IPs'}
          </div>
          <div className="num" style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>
            {summary.unique_users} <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 500 }}>/ {summary.unique_ips} IP</span>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="filter-bar">
          <select
            className="select"
            style={{ width: 'auto', minWidth: 170 }}
            value={usernameFilter}
            onChange={(e) => setUsernameFilter(e.target.value)}
          >
            <option value="all">{lang === 'ar' ? 'كل المستخدمين' : 'All Users'}</option>
            {usersList.map((u) => (
              <option key={u.username} value={u.username}>
                {u.display_name} (@{u.username})
              </option>
            ))}
          </select>

          <input
            type="date"
            className="input"
            style={{ width: 'auto' }}
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
          />
          <input
            type="date"
            className="input"
            style={{ width: 'auto' }}
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
          />

          <input
            className="input"
            style={{ minWidth: 180, flex: 1 }}
            placeholder={lang === 'ar' ? 'بحث بالاسم أو الـ IP...' : 'Search username or IP...'}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />

          {(usernameFilter !== 'all' || fromDate || toDate || searchText) && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setUsernameFilter('all');
                setFromDate('');
                setToDate('');
                setSearchText('');
              }}
            >
              {tr('reset')}
            </button>
          )}
        </div>
      </div>

      {/* Sessions Table & Mobile Cards */}
      <div className="card">
        {loading ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>{tr('loading')}</div>
        ) : sessions.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>
            {lang === 'ar' ? 'لا توجد جلسات دخول مسجلة في هذه الفترة.' : 'No login sessions recorded for this period.'}
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{lang === 'ar' ? 'المستخدم' : 'User'}</th>
                    <th>{tr('date')}</th>
                    <th>{lang === 'ar' ? 'وقت الدخول' : 'Login Time'}</th>
                    <th>{lang === 'ar' ? 'مدة البقاء' : 'Time Spent'}</th>
                    <th>{lang === 'ar' ? 'عنوان IP والجهاز' : 'IP & Device'}</th>
                    <th>{lang === 'ar' ? 'ما قام به (اختياري)' : 'Actions (Optional)'}</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <strong dir="auto">{s.display_name}</strong>
                            <span className={`chip ${s.role === 'admin' ? 'chip-success' : 'chip-neutral'}`} style={{ fontSize: 11 }}>
                              {s.role}
                            </span>
                          </div>
                          <span className="field-hint" dir="ltr" style={{ fontFamily: 'monospace' }}>
                            @{s.username}
                          </span>
                        </div>
                      </td>
                      <td className="num">{formatDatePart(s.started_at, lang)}</td>
                      <td className="num" dir="ltr">
                        {formatTimePart(s.started_at, lang)}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {s.is_online && (
                            <span className="chip chip-success" style={{ fontSize: 11 }}>
                              ● {lang === 'ar' ? 'متصل الآن' : 'Online'}
                            </span>
                          )}
                          <span className="num" style={{ fontWeight: 600 }}>
                            {formatDuration(s.duration_seconds, lang)}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span className="num" dir="ltr" style={{ fontFamily: 'monospace', fontSize: 13 }}>
                            <Globe size={12} style={{ verticalAlign: -1, marginInlineEnd: 4, opacity: 0.65 }} />
                            {s.ip_address || '–'}
                          </span>
                          <span className="field-hint" style={{ fontSize: 11 }}>
                            <Monitor size={11} style={{ verticalAlign: -1, marginInlineEnd: 4 }} />
                            {parseDevice(s.user_agent)}
                          </span>
                        </div>
                      </td>
                      <td>
                        <button className="btn btn-secondary btn-sm" onClick={() => openActionsDrawer(s)}>
                          <Eye size={14} />
                          <span>
                            {lang === 'ar'
                              ? s.actions_count > 0
                                ? `عرض النشاط (${s.actions_count})`
                                : 'عرض التفاصيل'
                              : s.actions_count > 0
                                ? `View Actions (${s.actions_count})`
                                : 'View Details'}
                          </span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="mobile-cards" style={{ padding: 12 }}>
              {sessions.map((s) => (
                <div key={s.id} className="mobile-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <strong dir="auto">{s.display_name}</strong>{' '}
                      <span className="field-hint" dir="ltr">
                        @{s.username}
                      </span>
                    </div>
                    {s.is_online ? (
                      <span className="chip chip-success">● {lang === 'ar' ? 'متصل' : 'Online'}</span>
                    ) : (
                      <span className="chip chip-neutral">{s.role}</span>
                    )}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    <span className="num">{formatDatePart(s.started_at, lang)}</span>
                    <span className="num" dir="ltr">{formatTimePart(s.started_at, lang)}</span>
                    <span>· {formatDuration(s.duration_seconds, lang)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className="field-hint" dir="ltr" style={{ fontFamily: 'monospace' }}>
                      {s.ip_address || '–'} · {parseDevice(s.user_agent)}
                    </span>
                    <button className="btn btn-secondary btn-sm" onClick={() => openActionsDrawer(s)}>
                      <Eye size={14} />
                      <span>
                        {lang === 'ar'
                          ? s.actions_count > 0
                            ? `النشاط (${s.actions_count})`
                            : 'تفاصيل'
                          : s.actions_count > 0
                            ? `Actions (${s.actions_count})`
                            : 'Details'}
                      </span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Optional On-Demand Session Actions Drawer */}
      {selectedSession && (
        <div className="drawer-overlay" onClick={() => setSelectedSession(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <div>
                <h2 className="card-title">{lang === 'ar' ? 'تفاصيل الجلسة والنشاط' : 'Session Details & Actions'}</h2>
                <div className="field-hint" dir="auto">
                  {selectedSession.display_name} (@{selectedSession.username})
                </div>
              </div>
              <button className="icon-btn" onClick={() => setSelectedSession(null)} aria-label={tr('close')}>
                <X size={20} />
              </button>
            </div>

            <div className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Session Metadata Summary */}
              <div
                style={{
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 10,
                  padding: 12,
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 10,
                  fontSize: 13,
                }}
              >
                <div>
                  <div className="field-hint">{lang === 'ar' ? 'وقت الدخول' : 'Login Time'}</div>
                  <strong className="num">
                    {formatDatePart(selectedSession.started_at, lang)} · {formatTimePart(selectedSession.started_at, lang)}
                  </strong>
                </div>
                <div>
                  <div className="field-hint">{lang === 'ar' ? 'مدة البقاء' : 'Duration'}</div>
                  <strong className="num">
                    {selectedSession.is_online && (lang === 'ar' ? 'متصل الآن · ' : 'Online · ')}
                    {formatDuration(selectedSession.duration_seconds, lang)}
                  </strong>
                </div>
                <div>
                  <div className="field-hint">{lang === 'ar' ? 'آخر نشاط / خروج' : 'Last Seen / Logout'}</div>
                  <strong className="num">
                    {formatTimePart(selectedSession.ended_at || selectedSession.last_seen_at, lang)}
                  </strong>
                </div>
                <div>
                  <div className="field-hint">IP / {lang === 'ar' ? 'الجهاز' : 'Device'}</div>
                  <strong dir="ltr" style={{ fontFamily: 'monospace', fontSize: 12 }}>
                    {selectedSession.ip_address || '–'}
                  </strong>
                  <div className="field-hint" style={{ fontSize: 11 }}>
                    {parseDevice(selectedSession.user_agent)}
                  </div>
                </div>
              </div>

              {/* Action Timeline */}
              <div>
                <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>
                  {lang === 'ar' ? 'العمليات التي تمت في هذه الجلسة' : 'Actions Performed in This Session'}
                </h3>

                {actionsLoading ? (
                  <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>{tr('loading')}</div>
                ) : sessionActions.length === 0 ? (
                  <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                    {lang === 'ar'
                      ? 'تصفح فقط — لم يقم بتعديلات أو إضافات في هذه الجلسة.'
                      : 'Browse only — no changes were made during this session.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {sessionActions.map((act) => {
                      const info = describeAction(act, lang);
                      return (
                        <div
                          key={act.id}
                          style={{
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 8,
                            padding: '10px 12px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: 10,
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{info.title}</div>
                            {info.sub && (
                              <div className="field-hint" dir="auto" style={{ marginTop: 2, wordBreak: 'break-word' }}>
                                {info.sub}
                              </div>
                            )}
                          </div>
                          <span className="field-hint num" dir="ltr" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                            {formatTimePart(act.changed_at, lang)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="drawer-footer">
              <button className="btn btn-secondary" onClick={() => setSelectedSession(null)}>
                {tr('close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
