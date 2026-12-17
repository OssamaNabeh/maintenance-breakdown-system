import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './app/AppContext';
import { SplashScreen } from './components/SplashScreen';
import { AppShell } from './layouts/AppShell';
import { LoginPage } from './pages/LoginPage';

// PERFORMANCE: every page is code-split into its own small JS file and downloaded
// only when the user opens it (instead of one huge bundle on first load).
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const AnalysisPage = lazy(() => import('./pages/AnalysisPage').then((m) => ({ default: m.AnalysisPage })));
const ComparePage = lazy(() => import('./pages/ComparePage').then((m) => ({ default: m.ComparePage })));
const BreakdownsPage = lazy(() => import('./pages/BreakdownsPage').then((m) => ({ default: m.BreakdownsPage })));
const AddBreakdownPage = lazy(() => import('./pages/AddBreakdownPage').then((m) => ({ default: m.AddBreakdownPage })));
const DuplicatesPage = lazy(() => import('./pages/DuplicatesPage').then((m) => ({ default: m.DuplicatesPage })));
const MachinesPage = lazy(() => import('./pages/MachinesPage').then((m) => ({ default: m.MachinesPage })));
const TechniciansPage = lazy(() => import('./pages/TechniciansPage').then((m) => ({ default: m.TechniciansPage })));
const DaysOffPage = lazy(() => import('./pages/DaysOffPage').then((m) => ({ default: m.DaysOffPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const ActivityPage = lazy(() => import('./pages/ActivityPage').then((m) => ({ default: m.ActivityPage })));

function PageLoader() {
  return (
    <div style={{ minHeight: '40vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
      …
    </div>
  );
}

function AppRoutes() {
  const { user, authLoading, tr } = useApp();

  if (authLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        {tr('loading')}
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <BrowserRouter>
      <AppShell>
        <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/analysis/up-to-date" element={<AnalysisPage initialMode="up-to-date" />} />
          <Route path="/analysis/monthly" element={<AnalysisPage initialMode="monthly" />} />
          <Route path="/analysis/trends" element={<AnalysisPage initialMode="trends" />} />
          <Route path="/analysis/duplicates" element={<DuplicatesPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/breakdowns" element={<BreakdownsPage />} />
          <Route path="/breakdowns/new" element={<AddBreakdownPage />} />
          <Route path="/machines" element={<MachinesPage />} />
          <Route path="/technicians" element={<TechniciansPage />} />
          <Route path="/days-off" element={<DaysOffPage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        </Suspense>
      </AppShell>
    </BrowserRouter>
  );
}

export function App() {
  return (
    <AppProvider>
      <SplashScreen />
      <AppRoutes />
    </AppProvider>
  );
}
