import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  Clock,
  Download,
  Eye,
  EyeOff,
  Factory,
  Info,
  Plus,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client';
import { useApp } from '../app/AppContext';
import {
  ARABIC_MONTHS,
  ENGLISH_MONTHS,
  formatDurationParts,
  formatNumber,
  formatPercent,
} from '../i18n/translations';

interface MeasureRow {
  group_id: number | null;
  group_label: string;
  is_active: boolean;
  total_count: number;
  total_duration: number;
  repair_time: { minor_only: number; share: number | null };
  mttr: { minor_only: number | null; all_breakdowns: number | null };
  mtbf: { minor_only: number | null; all_breakdowns: number | null };
  major: { duration: number; count: number; share: number | null };
  minor: { duration: number; count: number; share: number | null };
  production_effect: { duration: number; count: number; share: number | null };
  no_production_effect: { duration: number; count: number; share: number | null };
}

interface AnalysisResponse {
  mode: 'up-to-date' | 'monthly';
  year: number;
  month?: number;
  range: { from: string; to: string; isCurrentYear?: boolean };
  availability: { calendar_days: number; days_off: number; working_days: number; available_minutes: number };
  group_by: string;
  overall: MeasureRow;
  rows: MeasureRow[];
  totals: {
    total_count: number;
    total_duration: number;
    repair_time_minor_only: number;
    mttr_minor_only: number | null;
    mtbf_minor_only: number | null;
    major: { duration: number; count: number; share: number | null };
    minor: { duration: number; count: number; share: number | null };
    production_effect: { duration: number; count: number; share: number | null };
    no_production_effect: { duration: number; count: number; share: number | null };
  };
}

interface TrendResponse {
  year: number;
  up_to_date: { mttr: number | null; mtbf: number | null; total_count: number };
  months: Array<{
    month: number;
    month_name_ar: string;
    mttr: number | null;
    mtbf: number | null;
    repair_time: number;
    total_count: number;
  }>;
}

const GROUPS = [
  { key: 'plant', labelKey: 'plant' },
  { key: 'department', labelKey: 'department' },
  { key: 'machine_type', labelKey: 'machineType' },
  { key: 'machine', labelKey: 'machine' },
  { key: 'technician', labelKey: 'technician' },
  { key: 'overall', labelKey: 'overall' },
] as const;

export function AnalysisPage({ initialMode }: { initialMode: 'up-to-date' | 'monthly' | 'trends' }) {
  const { lang, tr } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [years, setYears] = useState<number[]>([new Date().getFullYear()]);
  const [year, setYear] = useState<number>(() => Number(searchParams.get('year')) || new Date().getFullYear());
  const [month, setMonth] = useState<number>(() => Number(searchParams.get('month')) || new Date().getMonth() + 1);
  const [groupBy, setGroupBy] = useState<string>(() => searchParams.get('group') || 'plant');
  const [viewMode, setViewMode] = useState<'summary' | 'full'>('summary');
  const [hideEmpty, setHideEmpty] = useState<boolean>(true);
  const [searchText, setSearchText] = useState<string>('');

  const [data, setData] = useState<AnalysisResponse | null>(null);
  const [trendData, setTrendData] = useState<TrendResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ years: number[]; current_year: number }>('/analysis/years')
      .then((res) => {
        if (res.years?.length) {
          setYears(res.years);
          if (!searchParams.get('year') && res.years.length > 0 && !res.years.includes(year)) {
            setYear(res.years[0]);
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        if (initialMode === 'trends') {
          const res = await api.get<TrendResponse>(`/analysis/trend?year=${year}&entity_type=overall`);
          if (!cancelled) setTrendData(res);
        } else if (initialMode === 'monthly') {
          const res = await api.get<AnalysisResponse>(
            `/analysis/monthly?year=${year}&month=${month}&group_by=${groupBy}`
          );
          if (!cancelled) setData(res);
        } else {
          const res = await api.get<AnalysisResponse>(`/analysis/up-to-date?year=${year}&group_by=${groupBy}`);
          if (!cancelled) setData(res);
        }
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load analysis');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [initialMode, year, month, groupBy]);

  const switchMode = (m: 'up-to-date' | 'monthly' | 'trends') => {
    navigate(`/analysis/${m}?year=${year}${m === 'monthly' ? `&month=${month}` : ''}&group=${groupBy}`);
  };

  const filteredRows = useMemo(() => {
    if (!data) return [];
    let rows = data.rows;
    if (hideEmpty && groupBy !== 'overall') {
      rows = rows.filter((r) => r.total_count > 0);
    }
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      rows = rows.filter((r) => r.group_label.toLowerCase().includes(q));
    }
    return rows;
  }, [data, hideEmpty, groupBy, searchText]);

  const maxRepairTime = useMemo(
    () => Math.max(1, ...filteredRows.map((r) => r.repair_time.minor_only)),
    [filteredRows]
  );

  const chartData = useMemo(() => {
    if (!data || groupBy === 'overall') return [];
    return [...data.rows]
      .filter((r) => r.total_count > 0)
      .sort((a, b) => b.repair_time.minor_only - a.repair_time.minor_only)
      .slice(0, 7)
      .map((r) => ({
        name: r.group_label.length > 18 ? r.group_label.slice(0, 18) + '…' : r.group_label,
        Major: r.major.count,
        Minor: r.minor.count,
        repairTime: r.repair_time.minor_only,
      }));
  }, [data, groupBy]);

  const pieData = useMemo(() => {
    if (!data) return [];
    return [
      { name: tr('minor'), value: data.overall.minor.count, color: 'var(--chart-minor)' },
      { name: tr('major'), value: data.overall.major.count, color: 'var(--chart-major)' },
    ].filter((d) => d.value > 0);
  }, [data, tr]);

  const handleRowClick = (row: MeasureRow) => {
    if (!data || !row.group_id || groupBy === 'overall') return;
    const paramMap: Record<string, string> = {
      plant: 'plant_id',
      department: 'department_id',
      machine_type: 'machine_type_id',
      machine: 'machine_id',
      technician: 'technician_id',
    };
    const key = paramMap[groupBy];
    if (!key) return;
    navigate(`/breakdowns?from=${data.range.from}&to=${data.range.to}&${key}=${row.group_id}`);
  };

  const monthNames = lang === 'ar' ? ARABIC_MONTHS : ENGLISH_MONTHS;

  const exportUrl =
    initialMode === 'monthly'
      ? `/api/analysis/export?mode=monthly&year=${year}&month=${month}&group_by=${groupBy}`
      : `/api/analysis/export?mode=up-to-date&year=${year}&group_by=${groupBy}`;

  return (
    <>
      {/* Unified Compact Header + Mode & Period Controls */}
      <div className="page-header">
        <div>
          <h1>
            {initialMode === 'up-to-date'
              ? tr('upToDate')
              : initialMode === 'monthly'
                ? tr('monthly')
                : tr('trends')}
          </h1>
          {data && initialMode !== 'trends' && (
            <p className="page-subtitle num">
              {data.range.from} → {data.range.to} · {formatNumber(data.availability.working_days)} {tr('workingDays')}
            </p>
          )}
        </div>

        <div className="header-controls">
          <div className="segmented" role="tablist">
            <button className={initialMode === 'up-to-date' ? 'active' : ''} onClick={() => switchMode('up-to-date')}>
              {tr('upToDate')}
            </button>
            <button className={initialMode === 'monthly' ? 'active' : ''} onClick={() => switchMode('monthly')}>
              {tr('monthly')}
            </button>
            <button className={initialMode === 'trends' ? 'active' : ''} onClick={() => switchMode('trends')}>
              {tr('trends')}
            </button>
          </div>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 90, minHeight: 36 }}
            value={year}
            aria-label={tr('year')}
            onChange={(e) => {
              const y = Number(e.target.value);
              setYear(y);
              setSearchParams((p) => {
                p.set('year', String(y));
                return p;
              });
            }}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          {initialMode === 'monthly' && (
            <select
              className="select"
              style={{ width: 'auto', minWidth: 120, minHeight: 36 }}
              value={month}
              aria-label={tr('month')}
              onChange={(e) => {
                const m = Number(e.target.value);
                setMonth(m);
                setSearchParams((p) => {
                  p.set('month', String(m));
                  return p;
                });
              }}
            >
              {monthNames.map((name, idx) => (
                <option key={idx + 1} value={idx + 1}>
                  {idx + 1} - {name}
                </option>
              ))}
            </select>
          )}

          {initialMode !== 'trends' && (
            <a href={exportUrl} className="btn btn-secondary btn-sm" style={{ height: 36 }}>
              <Download size={15} />
              <span>{tr('exportExcel')}</span>
            </a>
          )}
        </div>
      </div>

      {error && (
        <div className="alert-error">
          <span>{error}</span>
          <button className="btn btn-secondary btn-sm" onClick={() => setYear((y) => y)}>
            {tr('retry')}
          </button>
        </div>
      )}

      {loading && (
        <div className="card card-body" style={{ textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
          {tr('loading')}
        </div>
      )}

      {/* TRENDS MODE */}
      {!loading && initialMode === 'trends' && trendData && (
        <div className="charts-grid">
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">
                {tr('mttr')} ({tr('minUnit')}) — {year}
              </h2>
              <span className="chip chip-minor num">UTD: {formatNumber(trendData.up_to_date.mttr, 1)}</span>
            </div>
            <div className="card-body" style={{ height: 310 }} dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trendData.months}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="month_name_ar" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="mttr" name="MTTR" fill="var(--chart-mttr)" radius={[5, 5, 0, 0]} maxBarSize={36} />
                  {trendData.up_to_date.mttr !== null && (
                    <ReferenceLine
                      y={trendData.up_to_date.mttr}
                      stroke="var(--danger-600)"
                      strokeWidth={2}
                      strokeDasharray="6 4"
                      label={{ value: `UTD ${trendData.up_to_date.mttr}`, position: 'insideTopRight', fontSize: 11 }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">
                {tr('mtbf')} ({tr('minUnit')}) — {year}
              </h2>
              <span className="chip chip-neutral num">UTD: {formatNumber(trendData.up_to_date.mtbf, 0)}</span>
            </div>
            <div className="card-body" style={{ height: 310 }} dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trendData.months}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="month_name_ar" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="mtbf" name="MTBF" fill="var(--chart-mtbf)" radius={[5, 5, 0, 0]} maxBarSize={36} />
                  {trendData.up_to_date.mtbf !== null && (
                    <ReferenceLine
                      y={trendData.up_to_date.mtbf}
                      stroke="var(--primary-600)"
                      strokeWidth={2}
                      strokeDasharray="6 4"
                      label={{ value: `UTD ${formatNumber(trendData.up_to_date.mtbf, 0)}`, position: 'insideTopRight', fontSize: 11 }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* UP-TO-DATE / MONTHLY MODE */}
      {!loading && initialMode !== 'trends' && data && (
        <>
          {/* 4 Executive Hero KPI Cards */}
          <div className="kpi-grid-4">
            <div className="kpi-card">
              <div className="kpi-top">
                <span className="kpi-label">{tr('totalBreakdowns')}</span>
                <span className="kpi-icon">
                  <Activity size={16} />
                </span>
              </div>
              <div className="kpi-value num">{formatNumber(data.overall.total_count)}</div>
              <div className="kpi-sub">
                <span>
                  {tr('minor')}: <strong className="num">{formatNumber(data.overall.minor.count)}</strong>
                </span>
                <span style={{ color: data.overall.major.count > 0 ? 'var(--danger-600)' : undefined }}>
                  Major: <strong className="num">{formatNumber(data.overall.major.count)}</strong>
                </span>
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-top">
                <span className="kpi-label">{tr('repairTime')} (Minor)</span>
                <span className="kpi-icon neutral">
                  <Clock size={16} />
                </span>
              </div>
              <div className="kpi-value num">
                {formatDurationParts(data.overall.repair_time.minor_only, lang).primary}
              </div>
              <div className="kpi-sub num">
                <span>{formatDurationParts(data.overall.repair_time.minor_only, lang).secondary || '—'}</span>
                <span>
                  MTTR: <strong>{formatNumber(data.overall.mttr.minor_only, 1)}</strong>
                </span>
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-top">
                <span className="kpi-label">{tr('mtbf')}</span>
                <span className="kpi-icon">
                  <AlertOctagon size={16} />
                </span>
              </div>
              <div className="kpi-value num">
                {data.overall.mtbf.minor_only !== null
                  ? `${formatNumber(data.overall.mtbf.minor_only, 0)} ${tr('minUnit')}`
                  : '–'}
              </div>
              <div className="kpi-sub num">
                <span>{formatDurationParts(data.overall.mtbf.minor_only, lang).secondary || '—'}</span>
                <span>{lang === 'ar' ? 'متوسط بين الأعطال' : 'Mean time between'}</span>
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-top">
                <span className="kpi-label">{tr('prodEffectYes')}</span>
                <span className="kpi-icon warning">
                  <Factory size={16} />
                </span>
              </div>
              <div className="kpi-value num">{formatNumber(data.overall.production_effect.count)}</div>
              <div className="mini-bar-track">
                <div
                  className="mini-bar-fill"
                  style={{
                    width: `${Math.min(100, (data.overall.production_effect.share ?? 0) * 100)}%`,
                    background: 'var(--warning-600)',
                  }}
                />
              </div>
              <div className="kpi-sub num">
                <span>{formatPercent(data.overall.production_effect.share)}</span>
                <span>{formatDurationParts(data.overall.production_effect.duration, lang).primary}</span>
              </div>
            </div>
          </div>

          {data.overall.total_count === 0 ? (
            <div className="card empty-state">
              <p style={{ margin: 0, fontWeight: 600 }}>{tr('noData')}</p>
              <button className="btn btn-primary btn-sm" onClick={() => navigate('/breakdowns/new')}>
                <Plus size={15} />
                <span>{tr('addBreakdown')}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Grouping Selector + Insights Row */}
              <div className="group-pills" role="tablist">
                {GROUPS.map((g) => (
                  <button
                    key={g.key}
                    className={`group-pill ${groupBy === g.key ? 'active' : ''}`}
                    onClick={() => {
                      setGroupBy(g.key);
                      setSearchText('');
                      setSearchParams((p) => {
                        p.set('group', g.key);
                        return p;
                      });
                    }}
                  >
                    {tr(g.labelKey)}
                  </button>
                ))}
              </div>

              {groupBy !== 'overall' && chartData.length > 0 && (
                <div className="insights-grid">
                  {/* Left: Ranked Bar Chart */}
                  <div className="card">
                    <div className="card-header">
                      <h2 className="card-title">
                        {lang === 'ar' ? 'أعلى المجموعات في وقت الإصلاح (دقيقة)' : 'Top Groups by Repair Time (min)'}
                      </h2>
                      <span className="field-hint">
                        {lang === 'ar' ? 'أعلى 7 مجموعات' : 'Top 7'}
                      </span>
                    </div>
                    <div className="card-body" style={{ height: 265 }} dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
                          <XAxis type="number" tick={{ fontSize: 12 }} />
                          <YAxis type="category" dataKey="name" width={125} tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Bar
                            dataKey="repairTime"
                            fill="var(--chart-mttr)"
                            name={tr('repairTime')}
                            radius={[0, 6, 6, 0]}
                            barSize={18}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Right: Breakdown Composition & Impact */}
                  <div className="card">
                    <div className="card-header">
                      <h2 className="card-title">
                        {lang === 'ar' ? 'توزيع الأعطال (Major / Minor)' : 'Breakdown Split'}
                      </h2>
                    </div>
                    <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div style={{ height: 155 }} dir="ltr">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={pieData}
                              dataKey="value"
                              nameKey="name"
                              innerRadius={44}
                              outerRadius={68}
                              paddingAngle={3}
                            >
                              {pieData.map((entry) => (
                                <Cell key={entry.name} fill={entry.color} />
                              ))}
                            </Pie>
                            <Tooltip />
                            <Legend />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>{tr('major')}</span>
                          <strong className="num" style={{ color: 'var(--danger-600)' }}>
                            {data.overall.major.count} ({formatPercent(data.overall.major.share)}) ·{' '}
                            {formatDurationParts(data.overall.major.duration, lang).primary}
                          </strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-muted)' }}>{tr('minor')}</span>
                          <strong className="num">
                            {data.overall.minor.count} ({formatPercent(data.overall.minor.share)}) ·{' '}
                            {formatDurationParts(data.overall.minor.duration, lang).primary}
                          </strong>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Measures Table Card */}
              <div className="card">
                <div className="card-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div className="segmented">
                      <button className={viewMode === 'summary' ? 'active' : ''} onClick={() => setViewMode('summary')}>
                        {tr('summaryView')}
                      </button>
                      <button className={viewMode === 'full' ? 'active' : ''} onClick={() => setViewMode('full')}>
                        {tr('fullView')}
                      </button>
                    </div>

                    {groupBy !== 'overall' && (
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => setHideEmpty((h) => !h)}
                        title={hideEmpty ? tr('showAll') : tr('hideEmpty')}
                      >
                        {hideEmpty ? <Eye size={14} /> : <EyeOff size={14} />}
                        <span>{hideEmpty ? tr('showAll') : tr('hideEmpty')}</span>
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {data.rows.length > 8 && (
                      <input
                        className="input"
                        style={{ minHeight: 34, width: 200 }}
                        placeholder={tr('search')}
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                      />
                    )}
                    <span
                      className="field-hint"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      title={
                        lang === 'ar'
                          ? 'وقت الإصلاح و MTTR و MTBF محسوبة على الأعطال العادية (Minor) كما في شيت الإكسيل'
                          : 'Repair Time, MTTR & MTBF are computed on Minor breakdowns as in the workbook'
                      }
                    >
                      <Info size={14} />
                      <span>Minor basis</span>
                    </span>
                  </div>
                </div>

                {/* Desktop Table */}
                <div className="table-wrap desktop-table-wrap">
                  {viewMode === 'summary' ? (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th className="sticky-col">{tr(GROUPS.find((g) => g.key === groupBy)?.labelKey || 'plant')}</th>
                          <th className="num-col">{tr('repairTime')}</th>
                          <th className="num-col">{tr('mttr')}</th>
                          <th className="num-col">{tr('mtbf')}</th>
                          <th className="num-col">{tr('major')}</th>
                          <th className="num-col">{tr('minor')}</th>
                          <th className="num-col">{tr('prodEffectYes')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRows.map((row) => (
                          <tr
                            key={row.group_id ?? 'overall'}
                            className={groupBy !== 'overall' ? 'clickable' : ''}
                            onClick={() => handleRowClick(row)}
                          >
                            <td className="sticky-col" style={{ fontWeight: 600 }}>
                              <span dir="auto">{row.group_label}</span>
                              {!row.is_active && (
                                <span className="chip chip-neutral" style={{ marginInlineStart: 6, height: 20, fontSize: 11 }}>
                                  {tr('inactive')}
                                </span>
                              )}
                            </td>
                            <td className="num-col num" title={formatDurationParts(row.repair_time.minor_only, lang).secondary}>
                              <div className="inline-bar-wrap">
                                <span style={{ fontWeight: 600 }}>{formatNumber(row.repair_time.minor_only)}</span>
                                <div className="inline-bar">
                                  <span style={{ width: `${Math.round((row.repair_time.minor_only / maxRepairTime) * 100)}%` }} />
                                </div>
                              </div>
                            </td>
                            <td className="num-col num">{formatNumber(row.mttr.minor_only, 1)}</td>
                            <td className="num-col num">{formatNumber(row.mtbf.minor_only, 0)}</td>
                            <td className="num-col num">
                              {row.major.count > 0 ? (
                                <span style={{ fontWeight: 600, color: 'var(--danger-600)' }}>
                                  {row.major.count} ({formatNumber(row.major.duration)})
                                </span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>–</span>
                              )}
                            </td>
                            <td className="num-col num">
                              {row.minor.count > 0 ? `${row.minor.count} (${formatNumber(row.minor.duration)})` : '–'}
                            </td>
                            <td className="num-col num">
                              {row.production_effect.count > 0 ? (
                                <span>
                                  <strong>{row.production_effect.count}</strong>{' '}
                                  <span style={{ color: 'var(--text-muted)' }}>
                                    ({formatPercent(row.production_effect.share)})
                                  </span>
                                </span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>–</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {groupBy !== 'overall' && (
                        <tfoot>
                          <tr>
                            <td className="sticky-col">{lang === 'ar' ? 'الإجمالي' : 'Total'}</td>
                            <td className="num-col num">{formatNumber(data.totals.repair_time_minor_only)}</td>
                            <td className="num-col num">{formatNumber(data.totals.mttr_minor_only, 1)}</td>
                            <td className="num-col num">{formatNumber(data.totals.mtbf_minor_only, 0)}</td>
                            <td className="num-col num">
                              {data.totals.major.count} ({formatNumber(data.totals.major.duration)})
                            </td>
                            <td className="num-col num">
                              {data.totals.minor.count} ({formatNumber(data.totals.minor.duration)})
                            </td>
                            <td className="num-col num">
                              {data.totals.production_effect.count} ({formatPercent(data.totals.production_effect.share)})
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  ) : (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th rowSpan={2} className="sticky-col">
                            {tr(GROUPS.find((g) => g.key === groupBy)?.labelKey || 'plant')}
                          </th>
                          <th colSpan={4} style={{ textAlign: 'center', borderInlineStart: '1px solid var(--border)' }}>
                            General
                          </th>
                          <th colSpan={3} style={{ textAlign: 'center', borderInlineStart: '1px solid var(--border)' }}>
                            Major
                          </th>
                          <th colSpan={3} style={{ textAlign: 'center', borderInlineStart: '1px solid var(--border)' }}>
                            Normal (Minor)
                          </th>
                          <th colSpan={3} style={{ textAlign: 'center', borderInlineStart: '1px solid var(--border)' }}>
                            Affect Production
                          </th>
                          <th colSpan={3} style={{ textAlign: 'center', borderInlineStart: '1px solid var(--border)' }}>
                            No Effect
                          </th>
                        </tr>
                        <tr>
                          <th className="num-col">Repair</th>
                          <th className="num-col">%</th>
                          <th className="num-col">MTTR</th>
                          <th className="num-col">MTBF</th>
                          <th className="num-col">Dur</th>
                          <th className="num-col">No.</th>
                          <th className="num-col">%</th>
                          <th className="num-col">Dur</th>
                          <th className="num-col">No.</th>
                          <th className="num-col">%</th>
                          <th className="num-col">Dur</th>
                          <th className="num-col">No.</th>
                          <th className="num-col">%</th>
                          <th className="num-col">Dur</th>
                          <th className="num-col">No.</th>
                          <th className="num-col">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRows.map((row) => (
                          <tr
                            key={row.group_id ?? 'overall'}
                            className={groupBy !== 'overall' ? 'clickable' : ''}
                            onClick={() => handleRowClick(row)}
                          >
                            <td className="sticky-col" style={{ fontWeight: 600 }}>
                              <span dir="auto">{row.group_label}</span>
                            </td>
                            <td className="num-col num">{formatNumber(row.repair_time.minor_only)}</td>
                            <td className="num-col num">{formatPercent(row.repair_time.share)}</td>
                            <td className="num-col num">{formatNumber(row.mttr.minor_only, 1)}</td>
                            <td className="num-col num">{formatNumber(row.mtbf.minor_only, 0)}</td>
                            <td className="num-col num">{formatNumber(row.major.duration)}</td>
                            <td className="num-col num">{formatNumber(row.major.count)}</td>
                            <td className="num-col num">{formatPercent(row.major.share)}</td>
                            <td className="num-col num">{formatNumber(row.minor.duration)}</td>
                            <td className="num-col num">{formatNumber(row.minor.count)}</td>
                            <td className="num-col num">{formatPercent(row.minor.share)}</td>
                            <td className="num-col num">{formatNumber(row.production_effect.duration)}</td>
                            <td className="num-col num">{formatNumber(row.production_effect.count)}</td>
                            <td className="num-col num">{formatPercent(row.production_effect.share)}</td>
                            <td className="num-col num">{formatNumber(row.no_production_effect.duration)}</td>
                            <td className="num-col num">{formatNumber(row.no_production_effect.count)}</td>
                            <td className="num-col num">{formatPercent(row.no_production_effect.share)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {/* Mobile Cards View */}
                <div className="mobile-cards" style={{ padding: 12 }}>
                  {filteredRows.map((row) => (
                    <div key={row.group_id ?? 'overall'} className="mobile-card" onClick={() => handleRowClick(row)}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong dir="auto">{row.group_label}</strong>
                        <span className="chip chip-neutral num">
                          {row.total_count} {tr('breakdownsCount')}
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, fontSize: 12 }}>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>{tr('repairTime')}</div>
                          <div className="num" style={{ fontWeight: 700 }}>{formatNumber(row.repair_time.minor_only)}</div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>{tr('mttr')}</div>
                          <div className="num" style={{ fontWeight: 700 }}>{formatNumber(row.mttr.minor_only, 1)}</div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)' }}>{tr('mtbf')}</div>
                          <div className="num" style={{ fontWeight: 700 }}>{formatNumber(row.mtbf.minor_only, 0)}</div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {row.major.count > 0 && <span className="chip chip-major num">Major: {row.major.count}</span>}
                        {row.production_effect.count > 0 && (
                          <span className="chip chip-warning num">
                            {tr('prodEffectYes')}: {row.production_effect.count}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
