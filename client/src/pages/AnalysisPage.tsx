import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, Calendar, Download, Eye, EyeOff, Plus, Search } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, getAuthToken } from '../api/client';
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
    major_count: number;
    minor_count: number;
  }>;
}

const GROUPS = [
  { key: 'overall', labelKey: 'allUtilities' },
  { key: 'plant', labelKey: 'plant' },
  { key: 'department', labelKey: 'department' },
  { key: 'machine_type', labelKey: 'machineType' },
  { key: 'machine', labelKey: 'machine' },
  { key: 'technician', labelKey: 'technician' },
] as const;

const CAT_COLORS = ['#16A34A', '#22C55E', '#84CC16', '#FACC15', '#94A3B8', '#CBD5E1'];

export function AnalysisPage({ initialMode }: { initialMode: 'up-to-date' | 'monthly' | 'trends' }) {
  const { lang, tr, user } = useApp();
  const isAdmin = user?.role === 'admin';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [years, setYears] = useState<number[]>([new Date().getFullYear()]);
  const [year, setYear] = useState<string>(() => searchParams.get('year') || String(new Date().getFullYear()));
  const [month, setMonth] = useState<number>(() => Number(searchParams.get('month')) || new Date().getMonth() + 1);
  const [groupBy, setGroupBy] = useState<string>(() => searchParams.get('group') || 'plant');
  const [viewMode, setViewMode] = useState<'summary' | 'full'>('summary');
  const [hideEmpty, setHideEmpty] = useState<boolean>(true);
  const [searchText, setSearchText] = useState<string>('');
  type SortKey =
    | 'name'
    | 'repair'
    | 'repair_share'
    | 'mttr'
    | 'mtbf'
    | 'major_dur'
    | 'major_cnt'
    | 'major_share'
    | 'minor_dur'
    | 'minor_cnt'
    | 'minor_share'
    | 'prod_dur'
    | 'prod_cnt'
    | 'prod_share'
    | 'noeff_dur'
    | 'noeff_cnt'
    | 'noeff_share';
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const toggleSort = (key: SortKey) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir('desc');
    } else if (sortDir === 'desc') {
      setSortDir('asc');
    } else {
      setSortKey(null);
    }
  };

  const getSortValue = (row: MeasureRow, key: SortKey): string | number | null => {
    switch (key) {
      case 'name': return row.group_label;
      case 'repair': return row.repair_time.minor_only;
      case 'repair_share': return row.repair_time.share;
      case 'mttr': return row.mttr.minor_only;
      case 'mtbf': return row.mtbf.minor_only;
      case 'major_dur': return row.major.duration;
      case 'major_cnt': return row.major.count;
      case 'major_share': return row.major.share;
      case 'minor_dur': return row.minor.duration;
      case 'minor_cnt': return row.minor.count;
      case 'minor_share': return row.minor.share;
      case 'prod_dur': return row.production_effect.duration;
      case 'prod_cnt': return row.production_effect.count;
      case 'prod_share': return row.production_effect.share;
      case 'noeff_dur': return row.no_production_effect.duration;
      case 'noeff_cnt': return row.no_production_effect.count;
      case 'noeff_share': return row.no_production_effect.share;
    }
  };

  const [data, setData] = useState<AnalysisResponse | null>(null);
  const [trendData, setTrendData] = useState<TrendResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  // PERFORMANCE: when no year is in the URL we wait for /analysis/years first, so the
  // page loads ONCE with the right default year (instead of loading the current year,
  // then immediately re-loading the latest year that has data).
  const [yearsReady, setYearsReady] = useState<boolean>(() => Boolean(searchParams.get('year')));

  useEffect(() => {
    api
      .get<{ years: number[]; current_year: number; default_year?: number }>('/analysis/years')
      .then((res) => {
        if (res.years?.length) {
          setYears(res.years);
          if (!searchParams.get('year')) {
            const target = String(res.default_year || res.years[0]);
            if (target && target !== year) setYear(target);
          }
        }
      })
      .catch(() => {})
      .finally(() => setYearsReady(true));
  }, []);

  useEffect(() => {
    if (!yearsReady) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const load = async () => {
      try {
        const trendYear = year === 'all' ? years[0] || new Date().getFullYear() : year;
        const analysisPath =
          initialMode === 'monthly'
            ? `/analysis/monthly?year=${trendYear}&month=${month}&group_by=${groupBy}`
            : `/analysis/up-to-date?year=${year}&group_by=${groupBy}`;

        const [aRes, tRes] = await Promise.all([
          api.get<AnalysisResponse>(analysisPath),
          api.get<TrendResponse>(`/analysis/trend?year=${trendYear}&entity_type=overall`),
        ]);
        if (!cancelled) {
          setData(aRes);
          setTrendData(tRes);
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
  }, [initialMode, year, month, groupBy, yearsReady]);

  const switchMode = (m: 'up-to-date' | 'monthly') => {
    navigate(`/analysis/${m}?year=${year}${m === 'monthly' ? `&month=${month}` : ''}&group=${groupBy}`);
  };

  const filteredRows = useMemo(() => {
    if (!data) return [];
    let rows = [...data.rows];
    if (hideEmpty) {
      rows = rows.filter((r) => r.total_count > 0);
    }
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      rows = rows.filter((r) => r.group_label.toLowerCase().includes(q));
    }
    if (sortKey) {
      rows.sort((a, b) => {
        const va = getSortValue(a, sortKey);
        const vb = getSortValue(b, sortKey);
        const aEmpty = va === null || va === undefined || (typeof va === 'number' && Number.isNaN(va));
        const bEmpty = vb === null || vb === undefined || (typeof vb === 'number' && Number.isNaN(vb));
        if (aEmpty && bEmpty) return 0;
        if (aEmpty) return 1;
        if (bEmpty) return -1;
        let cmp = 0;
        if (typeof va === 'string' && typeof vb === 'string') {
          cmp = va.localeCompare(vb, lang === 'ar' ? 'ar' : 'en');
        } else {
          cmp = Number(va) - Number(vb);
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return rows;
  }, [data, hideEmpty, searchText, sortKey, sortDir, lang]);

  const topCategories = useMemo(() => {
    if (!data) return [];
    return [...data.rows]
      .filter((r) => r.repair_time.minor_only > 0)
      .sort((a, b) => b.repair_time.minor_only - a.repair_time.minor_only)
      .slice(0, 5);
  }, [data]);

  const handleRowClick = (row: MeasureRow) => {
    if (!data || !row.group_id) return;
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
  const tokParam = encodeURIComponent(getAuthToken() || '');
  const exportUrl =
    initialMode === 'monthly'
      ? `/api/analysis/export?mode=monthly&year=${year}&month=${month}&group_by=${groupBy}&token=${tokParam}`
      : `/api/analysis/export?mode=up-to-date&year=${year}&group_by=${groupBy}&token=${tokParam}`;

  // Availability % for equalizer bars
  const availabilityPct = useMemo(() => {
    if (!data || !data.availability.available_minutes) return 100;
    const pct =
      ((data.availability.available_minutes - data.overall.repair_time.minor_only) /
        data.availability.available_minutes) *
      100;
    return Math.max(0, Math.min(100, pct));
  }, [data]);

  const minorRatePct = useMemo(() => {
    if (!data || !data.overall.total_count) return 100;
    return (data.overall.minor.count / data.overall.total_count) * 100;
  }, [data]);

  const sparklineData = useMemo(
    () => (trendData?.months || []).filter((m) => m.total_count > 0 || m.month <= new Date().getMonth() + 1),
    [trendData]
  );

  return (
    <>
      {/* Sypher-style Compact Sub-bar */}
      <div className="subbar">
        <div className="subbar-start">
          <div className="segmented" role="tablist">
            <button className={initialMode !== 'monthly' ? 'active' : ''} onClick={() => switchMode('up-to-date')}>
              {tr('upToDate')}
            </button>
            <button className={initialMode === 'monthly' ? 'active' : ''} onClick={() => switchMode('monthly')}>
              {tr('monthly')}
            </button>
          </div>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 112, minHeight: 32, height: 32 }}
            value={year}
            aria-label={tr('year')}
            onChange={(e) => {
              const y = e.target.value;
              setYear(y);
              setSearchParams((p) => {
                p.set('year', y);
                return p;
              });
            }}
          >
            {initialMode !== 'monthly' && <option value="all">{tr('allYears')}</option>}
            {years.map((y) => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>

          {initialMode === 'monthly' && (
            <select
              className="select"
              style={{ width: 'auto', minWidth: 118, minHeight: 32, height: 32 }}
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

          {data && (
            <span className="subbar-meta num">
              <Calendar size={13} />
              {data.range.from} → {data.range.to} · {formatNumber(data.availability.working_days)} {tr('workingDays')}
            </span>
          )}
        </div>

        {isAdmin && (
          <a href={exportUrl} className="btn btn-secondary btn-sm">
            <Download size={14} />
            <span>{tr('exportExcel')}</span>
          </a>
        )}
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
        <div className="card card-body" style={{ textAlign: 'center', padding: 56, color: 'var(--text-muted)' }}>
          {tr('loading')}
        </div>
      )}

      {!loading && data && data.overall.total_count === 0 && (
        <div className="card empty-state">
          <p style={{ margin: 0, fontWeight: 600 }}>{tr('noData')}</p>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('/breakdowns/new')}>
            <Plus size={15} />
            <span>{tr('addBreakdown')}</span>
          </button>
        </div>
      )}

      {/* Sypher 2-Column Asymmetric Bento Dashboard */}
      {!loading && data && data.overall.total_count > 0 && (
        <div className="bento-2col">
          {/* COLUMN 1: Performance Strip + Monthly Line Trend + Breakdown By Category */}
          <div className="bento-stack">
            {/* 1. Performance Card (3 inline micro-visualized KPIs) */}
            <section className="card">
              <div className="card-header-borderless">
                <h2 className="card-title">{tr('allUtilities')}</h2>
                <span className="field-hint num">
                  MTTR: <strong>{formatNumber(data.overall.mttr.minor_only, 1)}</strong> · MTBF:{' '}
                  <strong>{formatNumber(data.overall.mtbf.minor_only, 0)}</strong>
                </span>
              </div>

              <div className="perf-strip">
                {/* Metric 1: Equipment Availability + Equalizer Vertical Bars */}
                <div className="perf-metric">
                  <span className="perf-label">{lang === 'ar' ? 'جاهزية التشغيل' : 'AVAILABILITY'}</span>
                  <div className="perf-val-row">
                    <span className="perf-val num">{availabilityPct.toFixed(1)}%</span>
                  </div>
                  <div className="eq-bars" aria-hidden="true">
                    {Array.from({ length: 22 }, (_, i) => {
                      const threshold = (i + 1) * (100 / 22);
                      const filled = availabilityPct >= threshold;
                      const height = 45 + ((i * 19) % 55);
                      return (
                        <span
                          key={i}
                          className={`eq-bar ${filled ? (i < 6 ? 'lime' : 'filled') : ''}`}
                          style={{ height: `${height}%` }}
                        />
                      );
                    })}
                  </div>
                </div>

                {/* Metric 2: Normal (Minor) Rate + Gradient Bar */}
                <div className="perf-metric">
                  <span className="perf-label">{lang === 'ar' ? 'نسبة الأعطال العادية' : 'NORMAL (MINOR) RATE'}</span>
                  <div className="perf-val-row">
                    <span className="perf-val num">{minorRatePct.toFixed(1)}%</span>
                  </div>
                  <div className="grad-bar-track">
                    <div className="grad-bar-fill" style={{ width: `${minorRatePct}%` }} />
                  </div>
                </div>

                {/* Metric 3: Total Breakdowns + Mini Sparkline */}
                <div className="perf-metric">
                  <span className="perf-label">{tr('totalBreakdowns')}</span>
                  <div className="perf-val-row">
                    <span className="perf-val num">{formatNumber(data.overall.total_count)}</span>
                    {data.overall.major.count > 0 && (
                      <span className="perf-delta danger num">
                        {data.overall.major.count} Major
                      </span>
                    )}
                  </div>
                  <div style={{ height: 32, width: '100%' }} dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={sparklineData}>
                        <Area
                          type="monotone"
                          dataKey="total_count"
                          stroke="var(--viz-emerald)"
                          strokeWidth={1.8}
                          fill="var(--viz-emerald)"
                          fillOpacity={0.12}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </section>

            {/* 2. Monthly Trend Multi-Line Chart (like Sypher's "Revenue and costs") */}
            {trendData && (
              <section className="card">
                <div className="card-header-borderless">
                  <h2 className="card-title">
                    {lang === 'ar' ? `اتجاه الأعطال ومتوسط الإصلاح (${year})` : `Monthly Trend & MTTR (${year})`}
                  </h2>
                  <div style={{ display: 'flex', gap: 14, fontSize: 12 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <span className="cat-dot" style={{ background: 'var(--viz-emerald)' }} />
                      {tr('minor')}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <span className="cat-dot" style={{ background: 'var(--viz-charcoal)' }} />
                      MTTR
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <span className="cat-dot" style={{ background: 'var(--viz-rose)' }} />
                      Major
                    </span>
                  </div>
                </div>
                <div className="card-body" style={{ height: 245, paddingTop: 6 }} dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trendData.months} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="month_name_ar" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          borderRadius: 10,
                          boxShadow: 'var(--shadow-2)',
                          fontSize: 12,
                        }}
                      />
                      <Line type="monotone" dataKey="mttr" name="MTTR (min)" stroke="var(--viz-charcoal)" strokeWidth={2} dot={{ r: 2.5 }} />
                      <Line type="monotone" dataKey="minor_count" name="Minor" stroke="var(--viz-emerald)" strokeWidth={2} dot={{ r: 2.5 }} />
                      <Line type="monotone" dataKey="major_count" name="Major" stroke="var(--viz-rose)" strokeWidth={1.8} dot={{ r: 2.5 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}

            {/* 3. Bottom Sub-row: Downtime by Category (Sypher "Costs by category") + Production Impact */}
            <div className="bento-sub-2col">
              <section className="card card-body">
                <h3 className="card-title" style={{ marginBottom: 12 }}>
                  {lang === 'ar' ? 'وقت الإصلاح حسب المجموعة' : 'Repair Time by Group'}
                </h3>
                <div className="seg-bar">
                  {topCategories.map((c, idx) => (
                    <span
                      key={c.group_id ?? idx}
                      style={{
                        flex: Math.max(1, c.repair_time.minor_only),
                        background: CAT_COLORS[idx % CAT_COLORS.length],
                      }}
                    />
                  ))}
                </div>
                <div className="cat-list">
                  {topCategories.map((c, idx) => (
                    <div key={c.group_id ?? idx} className="cat-row" onClick={() => handleRowClick(c)}>
                      <span className="cat-name">
                        <span className="cat-dot" style={{ background: CAT_COLORS[idx % CAT_COLORS.length] }} />
                        <span dir="auto" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.group_label}
                        </span>
                      </span>
                      <span className="cat-vals num">
                        <strong>{formatNumber(c.repair_time.minor_only)}</strong>
                        <span className="field-hint" style={{ minWidth: 38, textAlign: 'end' }}>
                          {formatPercent(c.repair_time.share)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="card card-body">
                <h3 className="card-title" style={{ marginBottom: 12 }}>
                  {lang === 'ar' ? 'تأثير الأعطال على الإنتاج' : 'Production Impact'}
                </h3>
                <div className="seg-bar">
                  <span
                    style={{
                      flex: Math.max(1, data.overall.no_production_effect.count),
                      background: 'var(--viz-emerald)',
                    }}
                  />
                  {data.overall.production_effect.count > 0 && (
                    <span
                      style={{
                        flex: data.overall.production_effect.count,
                        background: 'var(--viz-amber)',
                      }}
                    />
                  )}
                </div>
                <div className="cat-list">
                  <div className="cat-row" onClick={() => navigate(`/breakdowns?production_effect=true&from=${data.range.from}&to=${data.range.to}`)}>
                    <span className="cat-name">
                      <span className="cat-dot" style={{ background: 'var(--viz-amber)' }} />
                      <span>{tr('prodEffectYes')}</span>
                    </span>
                    <span className="cat-vals num">
                      <strong>{data.overall.production_effect.count}</strong>
                      <span className="field-hint">{formatPercent(data.overall.production_effect.share)}</span>
                    </span>
                  </div>
                  <div className="cat-row" onClick={() => navigate(`/breakdowns?production_effect=false&from=${data.range.from}&to=${data.range.to}`)}>
                    <span className="cat-name">
                      <span className="cat-dot" style={{ background: 'var(--viz-emerald)' }} />
                      <span>{tr('noProdEffect')}</span>
                    </span>
                    <span className="cat-vals num">
                      <strong>{data.overall.no_production_effect.count}</strong>
                      <span className="field-hint">{formatPercent(data.overall.no_production_effect.share)}</span>
                    </span>
                  </div>
                  <div className="cat-row" style={{ cursor: 'default', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                    <span className="field-hint">{lang === 'ar' ? 'مدة التوقف المؤثرة' : 'Affected Duration'}</span>
                    <strong className="num">
                      {formatDurationParts(data.overall.production_effect.duration, lang).primary}
                    </strong>
                  </div>
                </div>
              </section>
            </div>
          </div>

          {/* COLUMN 2: Full-Height Analytical Table Panel (like Sypher's "Invoices") */}
          <section className="card">
            <div className="card-header-borderless">
              <h2 className="card-title">{lang === 'ar' ? 'تحليل المجموعات' : 'Breakdown Analysis'}</h2>
              <div className="segmented">
                <button className={viewMode === 'summary' ? 'active' : ''} onClick={() => setViewMode('summary')}>
                  {tr('summaryView')}
                </button>
                <button className={viewMode === 'full' ? 'active' : ''} onClick={() => setViewMode('full')}>
                  16
                </button>
              </div>
            </div>

            {/* 3-Column Summary Strip + Thin Segmented Underline Bar */}
            <div className="seg-summary-3">
              <div className="seg-col">
                <span className="seg-col-label">{tr('repairTime')} (Minor)</span>
                <span className="seg-col-val num">
                  {formatNumber(data.overall.repair_time.minor_only)} <small style={{ fontSize: 12, fontWeight: 500 }}>{tr('minUnit')}</small>
                </span>
                <span className="seg-col-pct num">{formatPercent(data.overall.minor.share)}</span>
              </div>
              <div className="seg-col">
                <span className="seg-col-label">{tr('major')}</span>
                <span className="seg-col-val num">
                  {formatNumber(data.overall.major.duration)} <small style={{ fontSize: 12, fontWeight: 500 }}>{tr('minUnit')}</small>
                </span>
                <span className="seg-col-pct num">{data.overall.major.count} ({formatPercent(data.overall.major.share)})</span>
              </div>
              <div className="seg-col">
                <span className="seg-col-label">{tr('prodEffectYes')}</span>
                <span className="seg-col-val num">{formatNumber(data.overall.production_effect.count)}</span>
                <span className="seg-col-pct num">{formatPercent(data.overall.production_effect.share)}</span>
              </div>
            </div>

            <div style={{ paddingInline: 20, marginBottom: 14 }}>
              <div className="seg-bar">
                <span style={{ flex: Math.max(1, data.overall.minor.duration), background: 'var(--viz-emerald)' }} />
                {data.overall.major.duration > 0 && (
                  <span style={{ flex: data.overall.major.duration, background: 'var(--viz-lime)' }} />
                )}
                {data.overall.production_effect.duration > 0 && (
                  <span style={{ flex: data.overall.production_effect.duration, background: 'var(--viz-slate)' }} />
                )}
              </div>
            </div>

            {/* Pill Tabs + Search Row */}
            <div
              style={{
                padding: '0 20px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div className="pill-tabs" role="tablist">
                {GROUPS.map((g) => (
                  <button
                    key={g.key}
                    className={`pill-tab ${groupBy === g.key ? 'active' : ''}`}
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

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <div style={{ position: 'relative' }}>
                  <input
                    className="input"
                    style={{ minHeight: 30, height: 30, width: 140, paddingInlineStart: 28, fontSize: 12.5 }}
                    placeholder={tr('search')}
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                  />
                  <Search
                    size={13}
                    style={{
                      position: 'absolute',
                      top: '50%',
                      insetInlineStart: 9,
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                      pointerEvents: 'none',
                    }}
                  />
                </div>
                <select
                  className="select"
                  style={{ minHeight: 30, height: 30, width: 'auto', minWidth: 118, fontSize: 12, paddingBlock: 0 }}
                  value={sortKey || ''}
                  onChange={(e) => {
                    const v = e.target.value as SortKey | '';
                    if (!v) setSortKey(null);
                    else {
                      setSortKey(v);
                      setSortDir('desc');
                    }
                  }}
                  aria-label={lang === 'ar' ? 'ترتيب حسب' : 'Sort by'}
                >
                  <option value="">{lang === 'ar' ? 'ترتيب افتراضي' : 'Default order'}</option>
                  <option value="repair">{tr('repairTime')}</option>
                  <option value="mttr">MTTR</option>
                  <option value="mtbf">MTBF</option>
                  <option value="major_cnt">Major</option>
                  <option value="prod_cnt">{tr('prodEffectYes')}</option>
                  <option value="name">{lang === 'ar' ? 'الاسم' : 'Name'}</option>
                </select>
                {sortKey && (
                  <button
                    className="icon-btn"
                    style={{ width: 30, height: 30 }}
                    onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                    title={
                      sortDir === 'desc'
                        ? lang === 'ar'
                          ? 'من الأكبر للأصغر (اضغط للعكس)'
                          : 'Largest to smallest (click to flip)'
                        : lang === 'ar'
                          ? 'من الأصغر للأكبر (اضغط للعكس)'
                          : 'Smallest to largest (click to flip)'
                    }
                  >
                    {sortDir === 'desc' ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
                  </button>
                )}
                <button
                  className="icon-btn"
                  style={{ width: 30, height: 30 }}
                  onClick={() => setHideEmpty((h) => !h)}
                  title={hideEmpty ? tr('showAll') : tr('hideEmpty')}
                >
                  {hideEmpty ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
              </div>
            </div>

            {/* Desktop Clean Table */}
            <div className="table-wrap desktop-table-wrap">
              {(() => {
                const renderSortTh = (colKey: SortKey, label: string, className = 'num-col') => {
                  const active = sortKey === colKey;
                  return (
                    <th
                      className={className}
                      onClick={() => toggleSort(colKey)}
                      style={{
                        cursor: 'pointer',
                        userSelect: 'none',
                        whiteSpace: 'nowrap',
                        color: active ? 'var(--text)' : undefined,
                      }}
                      title={lang === 'ar' ? 'اضغط للترتيب تصاعدياً أو تنازلياً' : 'Click to sort ascending or descending'}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span>{label}</span>
                        {active ? (
                          sortDir === 'desc' ? (
                            <ArrowDown size={12} />
                          ) : (
                            <ArrowUp size={12} />
                          )
                        ) : (
                          <ArrowUpDown size={11} style={{ opacity: 0.4 }} />
                        )}
                      </span>
                    </th>
                  );
                };

                return viewMode === 'summary' ? (
                  <table className="data-table">
                    <thead>
                      <tr>
                        {renderSortTh('name', tr(GROUPS.find((g) => g.key === groupBy)?.labelKey || 'plant'), 'sticky-col')}
                        {renderSortTh('repair', tr('repairTime'))}
                        {renderSortTh('mttr', 'MTTR')}
                        {renderSortTh('mtbf', 'MTBF')}
                        {renderSortTh('major_cnt', 'Major')}
                        {renderSortTh('prod_cnt', tr('prodEffectYes'))}
                      </tr>
                    </thead>
                  <tbody>
                    {filteredRows.map((row) => (
                      <tr key={row.group_id ?? 'overall'} className="clickable" onClick={() => handleRowClick(row)}>
                        <td className="sticky-col">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                            <span className="row-avatar">{row.group_label.trim().charAt(0)}</span>
                            <span dir="auto" style={{ fontWeight: 600 }}>{row.group_label}</span>
                          </div>
                        </td>
                        <td className="num-col num" style={{ fontWeight: 600 }}>
                          {formatNumber(row.repair_time.minor_only)}
                        </td>
                        <td className="num-col num">{formatNumber(row.mttr.minor_only, 1)}</td>
                        <td className="num-col num">{formatNumber(row.mtbf.minor_only, 0)}</td>
                        <td className="num-col num">
                          {row.major.count > 0 ? (
                            <span style={{ color: 'var(--viz-rose)', fontWeight: 600 }}>{row.major.count}</span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>–</span>
                          )}
                        </td>
                        <td className="num-col num">
                          {row.production_effect.count > 0 ? (
                            <span>{row.production_effect.count}</span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>–</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="sticky-col">{lang === 'ar' ? 'الإجمالي' : 'Total'}</td>
                      <td className="num-col num">{formatNumber(data.totals.repair_time_minor_only)}</td>
                      <td className="num-col num">{formatNumber(data.totals.mttr_minor_only, 1)}</td>
                      <td className="num-col num">{formatNumber(data.totals.mtbf_minor_only, 0)}</td>
                      <td className="num-col num">{data.totals.major.count}</td>
                      <td className="num-col num">{data.totals.production_effect.count}</td>
                    </tr>
                  </tfoot>
                </table>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      {renderSortTh('name', tr(GROUPS.find((g) => g.key === groupBy)?.labelKey || 'plant'), 'sticky-col')}
                      {renderSortTh('repair', 'Repair')}
                      {renderSortTh('repair_share', '%')}
                      {renderSortTh('mttr', 'MTTR')}
                      {renderSortTh('mtbf', 'MTBF')}
                      {renderSortTh('major_dur', 'Maj Dur')}
                      {renderSortTh('major_cnt', 'Maj #')}
                      {renderSortTh('major_share', 'Maj %')}
                      {renderSortTh('minor_dur', 'Min Dur')}
                      {renderSortTh('minor_cnt', 'Min #')}
                      {renderSortTh('minor_share', 'Min %')}
                      {renderSortTh('prod_dur', 'Prod Dur')}
                      {renderSortTh('prod_cnt', 'Prod #')}
                      {renderSortTh('prod_share', 'Prod %')}
                      {renderSortTh('noeff_dur', 'NoEff Dur')}
                      {renderSortTh('noeff_cnt', 'NoEff #')}
                      {renderSortTh('noeff_share', 'NoEff %')}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((row) => (
                      <tr key={row.group_id ?? 'overall'} className="clickable" onClick={() => handleRowClick(row)}>
                        <td className="sticky-col" style={{ fontWeight: 600 }} dir="auto">{row.group_label}</td>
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
                );
              })()}
            </div>

            {/* Mobile Cards */}
            <div className="mobile-cards" style={{ padding: 12 }}>
              {filteredRows.map((row) => (
                <div key={row.group_id ?? 'overall'} className="mobile-card" onClick={() => handleRowClick(row)}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong dir="auto">{row.group_label}</strong>
                    <span className="field-hint num">{row.total_count} {tr('breakdownsCount')}</span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, fontSize: 12 }}>
                    <div>
                      <div className="field-hint">{tr('repairTime')}</div>
                      <strong className="num">{formatNumber(row.repair_time.minor_only)}</strong>
                    </div>
                    <div>
                      <div className="field-hint">MTTR</div>
                      <strong className="num">{formatNumber(row.mttr.minor_only, 1)}</strong>
                    </div>
                    <div>
                      <div className="field-hint">MTBF</div>
                      <strong className="num">{formatNumber(row.mtbf.minor_only, 0)}</strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
