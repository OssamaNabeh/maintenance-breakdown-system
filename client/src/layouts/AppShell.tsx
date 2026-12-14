import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CalendarX,
  Cog,
  Globe,
  Menu,
  Moon,
  Plus,
  PlusCircle,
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

  const isAnalysisRoute =
    location.pathname.startsWith('/analysis') && !location.pathname.startsWith('/analysis/duplicates');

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
          <span className="sidebar-brand-mark">
            <Activity size={16} strokeWidth={2.2} />
          </span>
          <span className="nav-label">{tr('appName')}</span>
          {mobileOpen && (
            <button
              className="icon-btn"
              style={{ marginInlineStart: 'auto' }}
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
                  <Icon size={18} strokeWidth={1.8} />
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
                  <Icon size={18} strokeWidth={1.8} />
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
            <SlidersHorizontal size={18} strokeWidth={1.8} />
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
              <Menu size={19} />
            </button>
            <button
              className="icon-btn mobile-only"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu size={21} />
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

      {/* Native-feeling Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <div className="mobile-bottom-nav-inner">
          <NavLink to="/analysis/up-to-date" className={`mobile-nav-btn ${isAnalysisRoute ? 'active' : ''}`}>
            <BarChart3 size={20} />
            <span>{tr('navAnalysis')}</span>
          </NavLink>
          <NavLink to="/breakdowns" className={({ isActive }) => `mobile-nav-btn ${isActive ? 'active' : ''}`}>
            <AlertTriangle size={20} />
            <span>{tr('navBreakdowns')}</span>
          </NavLink>
          <NavLink to="/breakdowns/new" className={({ isActive }) => `mobile-nav-btn primary ${isActive ? 'active' : ''}`}>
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
