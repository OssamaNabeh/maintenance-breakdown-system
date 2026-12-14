import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './app/AppContext';
import { SplashScreen } from './components/SplashScreen';
import { AppShell } from './layouts/AppShell';
import { AddBreakdownPage } from './pages/AddBreakdownPage';
import { AnalysisPage } from './pages/AnalysisPage';
import { BreakdownsPage } from './pages/BreakdownsPage';
import { ComparePage } from './pages/ComparePage';
import { DaysOffPage } from './pages/DaysOffPage';
import { DuplicatesPage } from './pages/DuplicatesPage';
import { LoginPage } from './pages/LoginPage';
import { MachinesPage } from './pages/MachinesPage';
import { SettingsPage } from './pages/SettingsPage';
import { TechniciansPage } from './pages/TechniciansPage';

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
        <Routes>
          <Route path="/" element={<Navigate to="/analysis/up-to-date" replace />} />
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
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/analysis/up-to-date" replace />} />
        </Routes>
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
