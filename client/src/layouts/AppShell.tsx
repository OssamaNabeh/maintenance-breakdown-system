import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CalendarX,
  Cog,
  Gauge,
  GitCompare,
  Globe,
  Layers,
  LogOut,
  Menu,
  Moon,
  Plus,
  PlusCircle,
  Repeat,
  SlidersHorizontal,
  Sun,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../app/AppContext';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { lang, setLang, theme, toggleTheme, tr, user, logout } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const isAnalysisRoute =
    location.pathname.startsWith('/analysis') && !location.pathname.startsWith('/analysis/duplicates');

  const navItems = [
    { to: '/dashboard', label: tr('navDashboard'), icon: Gauge },
    { to: '/analysis/up-to-date', label: tr('navAnalysis'), icon: BarChart3, customActive: isAnalysisRoute },
    { to: '/compare', label: tr('navCompare'), icon: GitCompare },
    { to: '/breakdowns', label: tr('navBreakdowns'), icon: AlertTriangle },
    { to: '/analysis/duplicates', label: tr('navDuplicates'), icon: Repeat },
    { to: '/machines', label: tr('navMachines'), icon: Cog },
    { to: '/technicians', label: tr('navTechnicians'), icon: Wrench },
    { to: '/days-off', label: tr('navDaysOff'), icon: CalendarX },
  ];

  const drawerItems = [
    ...navItems,
    ...(user?.role === 'admin'
      ? [
          { to: '/activity', label: tr('navActivity'), icon: Activity },
          { to: '/settings?tab=users', label: lang === 'ar' ? 'إدارة الحسابات' : 'User Accounts', icon: Users },
        ]
      : []),
    { to: '/settings', label: tr('navSettings'), icon: SlidersHorizontal },
  ];

  const closeMobile = () => setMobileOpen(false);

  return (
    <div className="app-shell">
      {/* Sleek Sypher-style Top Navigation Bar */}
      <header className="topnav">
        <div className="topnav-brand">
          <button
            className="icon-btn mobile-only"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <NavLink to="/dashboard" className="topnav-brand">
            <span className="brand-mark">
              <Layers size={15} strokeWidth={2.2} />
            </span>
            <span>{tr('appName')}</span>
          </NavLink>
        </div>

        <nav className="topnav-links" aria-label="Main navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `topnav-link ${item.customActive !== undefined ? (item.customActive ? 'active' : '') : isActive ? 'active' : ''}`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="topnav-actions">
          <button
            className="btn btn-primary btn-sm"
            style={{ height: 32, fontWeight: 600 }}
            onClick={() => navigate('/breakdowns/new')}
          >
            <Plus size={14} />
            <span>{tr('addBreakdown')}</span>
          </button>

          {user?.role === 'admin' && (
            <>
              <button
                className="icon-btn"
                onClick={() => navigate('/activity')}
                title={tr('activityTitle')}
                aria-label={tr('activityTitle')}
              >
                <Activity size={17} />
              </button>
              <button
                className="icon-btn"
                onClick={() => navigate('/settings?tab=users')}
                title={lang === 'ar' ? 'إدارة الحسابات' : 'User Accounts'}
                aria-label="User Accounts"
              >
                <Users size={17} />
              </button>
            </>
          )}

          <button
            className="icon-btn"
            onClick={() => navigate('/settings')}
            title={tr('navSettings')}
            aria-label={tr('navSettings')}
          >
            <SlidersHorizontal size={17} />
          </button>

          <button
            className="icon-btn"
            onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
            title={lang === 'ar' ? 'English' : 'العربية'}
            aria-label="Switch language"
          >
            <Globe size={17} />
          </button>

          <button
            className="icon-btn"
            onClick={toggleTheme}
            title={theme === 'light' ? 'Dark mode' : 'Light mode'}
            aria-label="Toggle theme"
          >
            {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
          </button>

          {user && (
            <button
              className="icon-btn"
              onClick={logout}
              title={`${user.display_name} (${user.role}) — ${lang === 'ar' ? 'تسجيل الخروج' : 'Sign out'}`}
              aria-label="Sign out"
            >
              <LogOut size={16} />
            </button>
          )}
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      <div className={`mobile-drawer-backdrop ${mobileOpen ? 'open' : ''}`} onClick={closeMobile} />
      <aside className={`mobile-drawer ${mobileOpen ? 'open' : ''}`}>
        <div className="card-header" style={{ height: 60 }}>
          <div className="topnav-brand">
            <span className="brand-mark">
              <Layers size={15} />
            </span>
            <span>{tr('appName')}</span>
          </div>
          <button className="icon-btn" onClick={closeMobile} aria-label={tr('close')}>
            <X size={20} />
          </button>
        </div>
        <nav className="mobile-drawer-nav">
          {drawerItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={closeMobile}
                className={({ isActive }) =>
                  `mobile-drawer-item ${item.customActive !== undefined ? (item.customActive ? 'active' : '') : isActive ? 'active' : ''}`
                }
              >
                <Icon size={18} strokeWidth={1.8} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </aside>

      <main className="page-content">{children}</main>

      <footer className="app-footer">
        Developed by <strong>Eng.Osama Nabih</strong>
      </footer>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <div className="mobile-bottom-nav-inner">
          <NavLink to="/dashboard" className={({ isActive }) => `mobile-nav-btn ${isActive ? 'active' : ''}`}>
            <Gauge size={20} />
            <span>{tr('navDashboard')}</span>
          </NavLink>
          <NavLink to="/analysis/up-to-date" className={`mobile-nav-btn ${isAnalysisRoute ? 'active' : ''}`}>
            <BarChart3 size={20} />
            <span>{tr('navAnalysis')}</span>
          </NavLink>
          <NavLink to="/breakdowns" className={({ isActive }) => `mobile-nav-btn ${isActive ? 'active' : ''}`}>
            <AlertTriangle size={20} />
            <span>{tr('navBreakdowns')}</span>
          </NavLink>
          <NavLink to="/breakdowns/new" className={({ isActive }) => `mobile-nav-btn ${isActive ? 'active' : ''}`}>
            <PlusCircle size={22} />
            <span>{tr('addBreakdown')}</span>
          </NavLink>
          <button className="mobile-nav-btn" onClick={() => setMobileOpen(true)}>
            <Menu size={20} />
            <span>{lang === 'ar' ? 'المزيد' : 'More'}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
