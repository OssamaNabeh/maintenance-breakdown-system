import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CalendarX,
  Cog,
  Globe,
  Menu,
  Moon,
  Plus,
  Repeat,
  SlidersHorizontal,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../app/AppContext';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { lang, setLang, theme, toggleTheme, tr } = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const isAnalysisRoute = location.pathname.startsWith('/analysis') && !location.pathname.startsWith('/analysis/duplicates');

  const navItems = [
    { to: '/analysis/up-to-date', label: tr('navAnalysis'), icon: BarChart3, section: 'analysis', customActive: isAnalysisRoute },
    { to: '/analysis/duplicates', label: tr('navDuplicates'), icon: Repeat, section: 'analysis' },
    { to: '/breakdowns', label: tr('navBreakdowns'), icon: AlertTriangle, section: 'data' },
    { to: '/machines', label: tr('navMachines'), icon: Cog, section: 'data' },
    { to: '/technicians', label: tr('navTechnicians'), icon: Wrench, section: 'data' },
    { to: '/days-off', label: tr('navDaysOff'), icon: CalendarX, section: 'data' },
  ];

  const closeMobile = () => setMobileOpen(false);

  return (
    <div className="app-shell">
      <div className={`sidebar-backdrop ${mobileOpen ? 'open' : ''}`} onClick={closeMobile} />

      <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="sidebar-brand">
          <span className="sidebar-brand-dot" />
          <span className="nav-label">{tr('appName')}</span>
          {mobileOpen && (
            <button
              className="icon-btn"
              style={{ marginInlineStart: 'auto', color: '#fff' }}
              onClick={closeMobile}
              aria-label={tr('close')}
            >
              <X size={20} />
            </button>
          )}
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <div className="nav-section-label">{tr('sectionAnalysis')}</div>
          {navItems
            .filter((i) => i.section === 'analysis')
            .map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={closeMobile}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    `nav-item ${item.customActive !== undefined ? (item.customActive ? 'active' : '') : isActive ? 'active' : ''}`
                  }
                >
                  <Icon size={20} strokeWidth={1.6} />
                  <span className="nav-label">{item.label}</span>
                </NavLink>
              );
            })}

          <div className="nav-section-label">{tr('sectionData')}</div>
          {navItems
            .filter((i) => i.section === 'data')
            .map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={closeMobile}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                >
                  <Icon size={20} strokeWidth={1.6} />
                  <span className="nav-label">{item.label}</span>
                </NavLink>
              );
            })}
        </nav>

        <div className="sidebar-footer">
          <NavLink
            to="/settings"
            onClick={closeMobile}
            title={collapsed ? tr('navSettings') : undefined}
            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
          >
            <SlidersHorizontal size={20} strokeWidth={1.6} />
            <span className="nav-label">{tr('navSettings')}</span>
          </NavLink>
        </div>
      </aside>

      <div className={`main-area ${collapsed ? 'sidebar-collapsed' : ''}`}>
        <header className="topbar">
          <div className="topbar-start">
            <button
              className="icon-btn desktop-only"
              onClick={() => setCollapsed((c) => !c)}
              aria-label="Toggle sidebar"
            >
              <Menu size={20} />
            </button>
            <button
              className="icon-btn mobile-only"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={22} />
            </button>
            <span className="topbar-title">{tr('appName')}</span>
          </div>

          <div className="topbar-end">
            <button
              className="btn btn-primary btn-sm"
              style={{ height: 36 }}
              onClick={() => navigate('/breakdowns/new')}
            >
              <Plus size={16} />
              <span>{tr('addBreakdown')}</span>
            </button>

            <button
              className="icon-btn"
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              title={lang === 'ar' ? 'English' : 'العربية'}
              aria-label="Switch language"
            >
              <Globe size={18} />
            </button>

            <button
              className="icon-btn"
              onClick={toggleTheme}
              title={theme === 'light' ? 'Dark mode' : 'Light mode'}
              aria-label="Toggle theme"
            >
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
          </div>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
