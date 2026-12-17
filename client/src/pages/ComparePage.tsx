import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, GitCompare, Plus, X } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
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

interface MetricBlock {
  group_id: number | null;
  group_label: string;
  total_count: number;
  total_duration: number;
  repair_time: { minor_only: number; all_breakdowns?: number; share: number | null };
  mttr: { minor_only: number | null; major_only?: number | null; all_breakdowns: number | null };
  mtbf: { minor_only: number | null; major_only?: number | null; all_breakdowns: number | null };
  major: { duration: number; count: number; mttr?: number | null; mtbf?: number | null; share: number | null };
  minor: { duration: number; count: number; mttr?: number | null; mtbf?: number | null; share: number | null };
  production_effect: { duration: number; count: number; share: number | null };
  no_production_effect: { duration: number; count: number; share: number | null };
}

interface YearsCompareResponse {
  mode: 'years';
  year_a: number;
  year_b: number;
  month: number | null;
  period_a: { from: string; to: string; working_days: number; available_minutes: number };
  period_b: { from: string; to: string; working_days: number; available_minutes: number };
  metrics_a: MetricBlock;
  metrics_b: MetricBlock;
  monthly_series: Array<{
    month: number;
    month_name_ar: string;
    a_count: number;
    b_count: number;
    a_major: number;
    b_major: number;
    a_minor: number;
    b_minor: number;
    a_mttr: number | null;
    b_mttr: number | null;
    a_mtbf: number | null;
    b_mtbf: number | null;
    a_repair: number;
    b_repair: number;
  }>;
}

interface EntityCompareItem extends MetricBlock {
  timeline: Array<{
    month?: number;
    label: string;
    total_count: number;
    major_count: number;
    minor_count: number;
    major_duration: number;
    minor_duration: number;
    mttr: number | null;
    mtbf: number | null;
  }>;
}

interface EntityCompareResponse {
  mode: 'technician' | 'machine';
  year: string;
  month: number | null;
  period: { from: string; to: string; working_days: number; available_minutes: number };
  items: EntityCompareItem[];
}

interface EntityYoyItem {
  group_id: number;
  group_label: string;
  is_active: boolean;
  metrics_a: MetricBlock;
  metrics_b: MetricBlock;
  monthly_series: YearsCompareResponse['monthly_series'];
}

interface EntityYoyResponse {
  mode: 'technician' | 'machine';
  yoy: true;
  year_a: number;
  year_b: number;
  month: number | null;
  period_a: { from: string; to: string; working_days: number; available_minutes: number };
  period_b: { from: string; to: string; working_days: number; available_minutes: number };
  items: EntityYoyItem[];
}

interface RefOption {
  id: number;
  name: string;
}

function formatDelta(a: number | null | undefined, b: number | null | undefined, lowerIsBetter = true) {
  if (a === null || a === undefined || b === null || b === undefined) return { text: '–', tone: 'neutral' };
  const diff = b - a;
  if (diff === 0) return { text: '0', tone: 'neutral' };
  const pct = a !== 0 ? ` (${diff > 0 ? '+' : ''}${((diff / a) * 100).toFixed(1)}%)` : '';
  const sign = diff > 0 ? '+' : '';
  const isGood = lowerIsBetter ? diff < 0 : diff > 0;
  return {
    text: `${sign}${Math.abs(diff) >= 100 ? formatNumber(Math.round(diff)) : diff.toFixed(1).replace(/\.0$/, '')}${pct}`,
    tone: isGood ? 'good' : 'bad',
  };
}

export function ComparePage() {
  const { lang, tr } = useApp();
  const [mode, setMode] = useState<'years' | 'technician' | 'machine'>('years');

  // Reference options
  const [availableYears, setAvailableYears] = useState<number[]>([2026, 2025, 2024]);
  const [plants, setPlants] = useState<RefOption[]>([]);
  const [departments, setDepartments] = useState<RefOption[]>([]);
  const [machineTypes, setMachineTypes] = useState<RefOption[]>([]);
  const [machines, setMachines] = useState<RefOption[]>([]);
  const [technicians, setTechnicians] = useState<RefOption[]>([]);

  // Mode 1: Year vs Year state (supports ALL 6 scopes!)
  const [yearA, setYearA] = useState<number>(2025);
  const [yearB, setYearB] = useState<number>(2026);
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [scopeType, setScopeType] = useState<'overall' | 'plant' | 'department' | 'machine_type' | 'machine' | 'technician'>('overall');
  const [scopeId, setScopeId] = useState<string>('');
  const [chartMetric, setChartMetric] = useState<'mttr' | 'mtbf' | 'count' | 'major' | 'minor' | 'repair'>('mttr');

  // Mode 2 & 3: Per Technician / Per Machine state (supports BOTH Year A vs Year B AND Single Period!)
  const [entitySubMode, setEntitySubMode] = useState<'yoy' | 'single'>('yoy');
  const [entityYear, setEntityYear] = useState<string>('all');
  const [entityMonth, setEntityMonth] = useState<string>('');
  const [selectedTechIds, setSelectedTechIds] = useState<number[]>([]);
  const [selectedMachineIds, setSelectedMachineIds] = useState<number[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [yearsData, setYearsData] = useState<YearsCompareResponse | null>(null);
  const [entityData, setEntityData] = useState<EntityCompareResponse | null>(null);
  const [entityYoyData, setEntityYoyData] = useState<EntityYoyResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    Promise.all([
      api.get<{ years: number[]; current_year: number }>('/analysis/years'),
      api.get<{ data: RefOption[] }>('/plants?is_active=all'),
      api.get<{ data: RefOption[] }>('/departments?is_active=all'),
      api.get<{ data: RefOption[] }>('/machine-types?is_active=all'),
      api.get<{ data: RefOption[] }>('/machines?is_active=all'),
      api.get<{ data: RefOption[] }>('/technicians?is_active=all'),
    ])
      .then(([yRes, pRes, dRes, mtRes, mRes, tRes]) => {
        const cur = new Date().getFullYear();
        const yearSet = new Set([...(yRes.years || []), 2024, cur - 1, cur]);
        const sorted = Array.from(yearSet).sort((a, b) => b - a);
        setAvailableYears(sorted);
        if (sorted.length >= 2) {
          setYearA(sorted[1]);
          setYearB(sorted[0]);
        }
        setPlants(pRes.data);
        setDepartments(dRes.data);
        setMachineTypes(mtRes.data);
        setMachines(mRes.data);
        setTechnicians(tRes.data);
      })
      .catch(() => {});
  }, []);

  // Load comparison data whenever filters change
  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const load = async () => {
      try {
        if (mode === 'years') {
          const qs = new URLSearchParams({
            mode: 'years',
            year_a: String(yearA),
            year_b: String(yearB),
            entity_type: scopeType,
          });
          if (monthFilter) qs.set('month', monthFilter);
          if (scopeType !== 'overall' && scopeId) qs.set('entity_id', scopeId);
          const res = await api.get<YearsCompareResponse>(`/analysis/compare?${qs.toString()}`);
          if (!cancelled) setYearsData(res);
        } else if (entitySubMode === 'yoy') {
          const ids = mode === 'technician' ? selectedTechIds : selectedMachineIds;
          const qs = new URLSearchParams({
            mode,
            year_a: String(yearA),
            year_b: String(yearB),
          });
          if (entityMonth) qs.set('month', entityMonth);
          if (ids.length > 0) qs.set('ids', ids.join(','));
          const res = await api.get<EntityYoyResponse>(`/analysis/compare?${qs.toString()}`);
          if (!cancelled) setEntityYoyData(res);
        } else {
          const ids = mode === 'technician' ? selectedTechIds : selectedMachineIds;
          const qs = new URLSearchParams({
            mode,
            year: entityYear,
          });
          if (entityYear !== 'all' && entityMonth) qs.set('month', entityMonth);
          if (ids.length > 0) qs.set('ids', ids.join(','));
          const res = await api.get<EntityCompareResponse>(`/analysis/compare?${qs.toString()}`);
          if (!cancelled) setEntityData(res);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [mode, entitySubMode, yearA, yearB, monthFilter, scopeType, scopeId, entityYear, entityMonth, selectedTechIds, selectedMachineIds]);

  const monthNames = lang === 'ar' ? ARABIC_MONTHS : ENGLISH_MONTHS;

  const yearsChartRows = useMemo(() => {
    if (!yearsData) return [];
    return yearsData.monthly_series.map((row) => ({
      name: lang === 'ar' ? row.month_name_ar : ENGLISH_MONTHS[row.month - 1],
      A:
        chartMetric === 'mttr'
          ? row.a_mttr ?? 0
          : chartMetric === 'mtbf'
            ? row.a_mtbf ?? 0
            : chartMetric === 'count'
              ? row.a_count
              : chartMetric === 'major'
                ? row.a_major
                : chartMetric === 'minor'
                  ? row.a_minor
                  : row.a_repair,
      B:
        chartMetric === 'mttr'
          ? row.b_mttr ?? 0
          : chartMetric === 'mtbf'
            ? row.b_mtbf ?? 0
            : chartMetric === 'count'
              ? row.b_count
              : chartMetric === 'major'
                ? row.b_major
                : chartMetric === 'minor'
                  ? row.b_minor
                  : row.b_repair,
    }));
  }, [yearsData, chartMetric, lang]);

  const scopeOptions =
    scopeType === 'plant'
      ? plants
      : scopeType === 'department'
        ? departments
        : scopeType === 'machine_type'
          ? machineTypes
          : scopeType === 'machine'
            ? machines
            : scopeType === 'technician'
              ? technicians
              : [];

  const activeEntityOptions = mode === 'technician' ? technicians : machines;
  const activeSelectedIds = mode === 'technician' ? selectedTechIds : selectedMachineIds;
  const setActiveSelectedIds = mode === 'technician' ? setSelectedTechIds : setSelectedMachineIds;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <GitCompare size={20} />
            <span>{tr('navCompare')}</span>
          </h1>
          <p className="page-subtitle">
            {lang === 'ar'
              ? 'مقارنة سنة بسنة، أو أداء الفنيين والمعدات — مع حساب Major و Minor و MTTR و MTBF بشكل منفصل لكل اختيار.'
              : 'Compare Year vs Year, Per Technician, or Per Machine — with Major, Minor, MTTR, and MTBF computed separately.'}
          </p>
        </div>

        <div className="segmented" role="tablist">
          <button className={mode === 'years' ? 'active' : ''} onClick={() => setMode('years')}>
            {tr('yearVsYear')}
          </button>
          <button
            className={mode === 'technician' ? 'active' : ''}
            onClick={() => {
              setMode('technician');
              setExpandedId(null);
            }}
          >
            {tr('perTechnician')}
          </button>
          <button
            className={mode === 'machine' ? 'active' : ''}
            onClick={() => {
              setMode('machine');
              setExpandedId(null);
            }}
          >
            {tr('perMachine')}
          </button>
        </div>
      </div>

      {/* MODE 1: YEAR VS YEAR */}
      {mode === 'years' && (
        <>
          <div className="filter-bar">
            <label className="field-label">{lang === 'ar' ? 'السنة الأولى:' : 'Year A:'}</label>
            <select
              className="select"
              style={{ width: 'auto', minWidth: 92 }}
              value={yearA}
              onChange={(e) => setYearA(Number(e.target.value))}
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>

            <span className="field-hint" style={{ fontWeight: 700 }}>VS</span>

            <label className="field-label">{lang === 'ar' ? 'السنة الثانية:' : 'Year B:'}</label>
            <select
              className="select"
              style={{ width: 'auto', minWidth: 92 }}
              value={yearB}
              onChange={(e) => setYearB(Number(e.target.value))}
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>

            <select
              className="select"
              style={{ width: 'auto', minWidth: 125 }}
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
            >
              <option value="">{lang === 'ar' ? 'كل الشهور (سنة كاملة)' : 'All Months (Full Year)'}</option>
              {monthNames.map((n, idx) => (
                <option key={idx + 1} value={String(idx + 1)}>
                  {idx + 1} - {n}
                </option>
              ))}
            </select>

            <select
              className="select"
              style={{ width: 'auto', minWidth: 145 }}
              value={scopeType}
              onChange={(e) => {
                setScopeType(e.target.value as typeof scopeType);
                setScopeId('');
              }}
            >
              <option value="overall">{tr('allUtilities')}</option>
              <option value="plant">{tr('plant')}</option>
              <option value="department">{tr('department')}</option>
              <option value="machine_type">{tr('machineType')}</option>
              <option value="machine">{tr('machine')}</option>
              <option value="technician">{tr('technician')}</option>
            </select>

            {scopeType !== 'overall' && (
              <select
                className="select"
                style={{ width: 'auto', minWidth: 190 }}
                value={scopeId}
                onChange={(e) => setScopeId(e.target.value)}
              >
                <option value="">{lang === 'ar' ? '— اختر —' : '— Select —'}</option>
                {scopeOptions.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            )}
          </div>

          {loading || !yearsData ? (
            <div className="card card-body" style={{ textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
              {tr('loading')}
            </div>
          ) : (
            <div className="bento-2col">
              {/* Left: Side-by-Side Detailed Comparison Table (Major & Minor Separate!) */}
              <section className="card">
                <div className="card-header">
                  <h2 className="card-title">
                    {yearA} vs {yearB} {monthFilter ? `(${monthNames[Number(monthFilter) - 1]})` : ''}
                  </h2>
                  <span className="field-hint">
                    {lang === 'ar' ? 'Major و Minor محسوبين كل واحد لوحده' : 'Separate Major & Minor Breakdown'}
                  </span>
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{lang === 'ar' ? 'المؤشر' : 'Metric'}</th>
                        <th className="num-col">{yearA}</th>
                        <th className="num-col">{yearB}</th>
                        <th className="num-col">{lang === 'ar' ? 'الفرق (Δ)' : 'Change (Δ)'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        {
                          label: tr('totalBreakdowns'),
                          a: yearsData.metrics_a.total_count,
                          b: yearsData.metrics_b.total_count,
                          fmt: (v: number | null | undefined) => formatNumber(v),
                          lowerBetter: true,
                        },
                        {
                          label: `${tr('mttr')} (Minor · min)`,
                          a: yearsData.metrics_a.mttr.minor_only,
                          b: yearsData.metrics_b.mttr.minor_only,
                          fmt: (v: number | null | undefined) => formatNumber(v, 1),
                          lowerBetter: true,
                        },
                        {
                          label: `${tr('mtbf')} (Minor · min)`,
                          a: yearsData.metrics_a.mtbf.minor_only,
                          b: yearsData.metrics_b.mtbf.minor_only,
                          fmt: (v: number | null | undefined) => formatNumber(v, 0),
                          lowerBetter: false,
                        },
                        {
                          label: `${tr('repairTime')} (Minor · min)`,
                          a: yearsData.metrics_a.repair_time.minor_only,
                          b: yearsData.metrics_b.repair_time.minor_only,
                          fmt: (v: number | null | undefined) => formatNumber(v),
                          lowerBetter: true,
                        },
                        {
                          label: `Major — ${lang === 'ar' ? 'العدد' : 'Count'}`,
                          a: yearsData.metrics_a.major.count,
                          b: yearsData.metrics_b.major.count,
                          fmt: (v: number | null | undefined) => formatNumber(v),
                          lowerBetter: true,
                          highlight: 'major',
                        },
                        {
                          label: `Major — ${lang === 'ar' ? 'المدة (دقيقة)' : 'Duration (min)'}`,
                          a: yearsData.metrics_a.major.duration,
                          b: yearsData.metrics_b.major.duration,
                          fmt: (v: number | null | undefined) => formatNumber(v),
                          lowerBetter: true,
                          highlight: 'major',
                        },
                        {
                          label: `Major — MTTR (min)`,
                          a: yearsData.metrics_a.major.mttr,
                          b: yearsData.metrics_b.major.mttr,
                          fmt: (v: number | null | undefined) => formatNumber(v, 1),
                          lowerBetter: true,
                          highlight: 'major',
                        },
                        {
                          label: `Minor — ${lang === 'ar' ? 'العدد' : 'Count'}`,
                          a: yearsData.metrics_a.minor.count,
                          b: yearsData.metrics_b.minor.count,
                          fmt: (v: number | null | undefined) => formatNumber(v),
                          lowerBetter: true,
                          highlight: 'minor',
                        },
                        {
                          label: `Minor — ${lang === 'ar' ? 'المدة (دقيقة)' : 'Duration (min)'}`,
                          a: yearsData.metrics_a.minor.duration,
                          b: yearsData.metrics_b.minor.duration,
                          fmt: (v: number | null | undefined) => formatNumber(v),
                          lowerBetter: true,
                          highlight: 'minor',
                        },
                        {
                          label: `${tr('prodEffectYes')} — ${lang === 'ar' ? 'العدد' : 'Count'}`,
                          a: yearsData.metrics_a.production_effect.count,
                          b: yearsData.metrics_b.production_effect.count,
                          fmt: (v: number | null | undefined) => formatNumber(v),
                          lowerBetter: true,
                        },
                        {
                          label: `${tr('prodEffectYes')} — ${lang === 'ar' ? 'المدة (دقيقة)' : 'Duration (min)'}`,
                          a: yearsData.metrics_a.production_effect.duration,
                          b: yearsData.metrics_b.production_effect.duration,
                          fmt: (v: number | null | undefined) => formatNumber(v),
                          lowerBetter: true,
                        },
                      ].map((row) => {
                        const delta = formatDelta(row.a, row.b, row.lowerBetter);
                        return (
                          <tr key={row.label}>
                            <td style={{ fontWeight: 600 }}>
                              {row.highlight === 'major' && (
                                <span className="cat-dot" style={{ display: 'inline-block', background: 'var(--viz-rose)', marginInlineEnd: 7 }} />
                              )}
                              {row.highlight === 'minor' && (
                                <span className="cat-dot" style={{ display: 'inline-block', background: 'var(--viz-emerald)', marginInlineEnd: 7 }} />
                              )}
                              {row.label}
                            </td>
                            <td className="num-col num">{row.fmt(row.a)}</td>
                            <td className="num-col num" style={{ fontWeight: 700 }}>{row.fmt(row.b)}</td>
                            <td className="num-col num">
                              <span
                                style={{
                                  fontWeight: 600,
                                  color:
                                    delta.tone === 'good'
                                      ? 'var(--viz-emerald)'
                                      : delta.tone === 'bad'
                                        ? 'var(--viz-rose)'
                                        : 'var(--text-muted)',
                                }}
                              >
                                {delta.text}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Right: Monthly Side-by-Side Comparison Chart */}
              <section className="card">
                <div className="card-header">
                  <h2 className="card-title">
                    {lang === 'ar' ? 'المقارنة الشهرية' : 'Monthly Comparison'} ({yearA} vs {yearB})
                  </h2>
                  <div className="pill-tabs">
                    {(
                      [
                        ['mttr', 'MTTR'],
                        ['mtbf', 'MTBF'],
                        ['count', lang === 'ar' ? 'العدد' : 'Total'],
                        ['major', 'Major'],
                        ['minor', 'Minor'],
                        ['repair', lang === 'ar' ? 'الإصلاح' : 'Repair'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button key={k} className={`pill-tab ${chartMetric === k ? 'active' : ''}`} onClick={() => setChartMetric(k)}>
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="card-body" style={{ height: 370 }} dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={yearsChartRows} margin={{ top: 10, right: 12, left: -10, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="A" name={String(yearA)} fill="var(--viz-charcoal)" radius={[4, 4, 0, 0]} maxBarSize={22} />
                      <Bar dataKey="B" name={String(yearB)} fill="var(--viz-emerald)" radius={[4, 4, 0, 0]} maxBarSize={22} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </div>
          )}
        </>
      )}

      {/* MODE 2 & 3: PER TECHNICIAN / PER MACHINE */}
      {(mode === 'technician' || mode === 'machine') && (
        <>
          <div className="filter-bar">
            <div className="segmented" role="tablist">
              <button
                className={entitySubMode === 'yoy' ? 'active' : ''}
                onClick={() => {
                  setEntitySubMode('yoy');
                  setExpandedId(null);
                }}
              >
                {lang === 'ar' ? 'سنة بسنة (YoY)' : 'Year vs Year'}
              </button>
              <button
                className={entitySubMode === 'single' ? 'active' : ''}
                onClick={() => {
                  setEntitySubMode('single');
                  setExpandedId(null);
                }}
              >
                {lang === 'ar' ? 'فترة واحدة' : 'Single Period'}
              </button>
            </div>

            {entitySubMode === 'yoy' ? (
              <>
                <select
                  className="select"
                  style={{ width: 'auto', minWidth: 88 }}
                  value={yearA}
                  onChange={(e) => setYearA(Number(e.target.value))}
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <span className="field-hint" style={{ fontWeight: 700 }}>VS</span>
                <select
                  className="select"
                  style={{ width: 'auto', minWidth: 88 }}
                  value={yearB}
                  onChange={(e) => setYearB(Number(e.target.value))}
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <select
                  className="select"
                  style={{ width: 'auto', minWidth: 125 }}
                  value={entityMonth}
                  onChange={(e) => setEntityMonth(e.target.value)}
                >
                  <option value="">{lang === 'ar' ? 'كل الشهور' : 'All Months'}</option>
                  {monthNames.map((n, idx) => (
                    <option key={idx + 1} value={String(idx + 1)}>
                      {idx + 1} - {n}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <select
                  className="select"
                  style={{ width: 'auto', minWidth: 120 }}
                  value={entityYear}
                  onChange={(e) => {
                    setEntityYear(e.target.value);
                    if (e.target.value === 'all') setEntityMonth('');
                  }}
                >
                  <option value="all">{tr('allYears')}</option>
                  {availableYears.map((y) => (
                    <option key={y} value={String(y)}>{y}</option>
                  ))}
                </select>

                {entityYear !== 'all' && (
                  <select
                    className="select"
                    style={{ width: 'auto', minWidth: 125 }}
                    value={entityMonth}
                    onChange={(e) => setEntityMonth(e.target.value)}
                  >
                    <option value="">{lang === 'ar' ? 'كل الشهور' : 'All Months'}</option>
                    {monthNames.map((n, idx) => (
                      <option key={idx + 1} value={String(idx + 1)}>
                        {idx + 1} - {n}
                      </option>
                    ))}
                  </select>
                )}
              </>
            )}

            {/* Add specific technician / machine to compare */}
            <select
              className="select"
              style={{ width: 'auto', minWidth: 220 }}
              value=""
              onChange={(e) => {
                const id = Number(e.target.value);
                if (id && !activeSelectedIds.includes(id)) {
                  setActiveSelectedIds([...activeSelectedIds, id]);
                }
              }}
            >
              <option value="">
                + {mode === 'technician' ? (lang === 'ar' ? 'اختر فني للمقارنة...' : 'Add technician to compare...') : (lang === 'ar' ? 'اختر معدة للمقارنة...' : 'Add machine to compare...')}
              </option>
              {activeEntityOptions
                .filter((o) => !activeSelectedIds.includes(o.id))
                .map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
            </select>

            {activeSelectedIds.length > 0 && (
              <button className="btn btn-ghost btn-sm" onClick={() => setActiveSelectedIds([])}>
                {lang === 'ar' ? 'عرض أعلى 5 تلقائياً' : 'Reset to Top 5'}
              </button>
            )}
          </div>

          {activeSelectedIds.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {activeSelectedIds.map((id) => {
                const item = activeEntityOptions.find((x) => x.id === id);
                return (
                  <span key={id} className="chip chip-neutral" style={{ gap: 6 }}>
                    <span dir="auto">{item?.name || `#${id}`}</span>
                    <button
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                      onClick={() => setActiveSelectedIds(activeSelectedIds.filter((x) => x !== id))}
                    >
                      <X size={12} />
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          {entitySubMode === 'yoy' ? (
            loading || !entityYoyData ? (
              <div className="card card-body" style={{ textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
                {tr('loading')}
              </div>
            ) : entityYoyData.items.length === 0 ? (
              <div className="card empty-state">
                <p style={{ margin: 0 }}>{tr('noData')}</p>
              </div>
            ) : (
              <>
                {/* YoY Entity Charts: Breakdowns & Downtime (Year A vs Year B) */}
                <div className="charts-grid">
                  <section className="card">
                    <div className="card-header">
                      <h2 className="card-title">
                        {lang === 'ar'
                          ? `عدد الأعطال: ${entityYoyData.year_a} مقابل ${entityYoyData.year_b}`
                          : `Breakdowns: ${entityYoyData.year_a} vs ${entityYoyData.year_b}`}
                      </h2>
                    </div>
                    <div className="card-body" style={{ height: 260 }} dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={entityYoyData.items.map((it) => ({
                            name: it.group_label.length > 16 ? it.group_label.slice(0, 16) + '…' : it.group_label,
                            [String(entityYoyData.year_a)]: it.metrics_a.total_count,
                            [String(entityYoyData.year_b)]: it.metrics_b.total_count,
                          }))}
                          margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                          <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                          <Tooltip />
                          <Legend />
                          <Bar dataKey={String(entityYoyData.year_a)} fill="#94A3B8" radius={[4, 4, 0, 0]} maxBarSize={28} />
                          <Bar dataKey={String(entityYoyData.year_b)} fill="var(--viz-emerald)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  <section className="card">
                    <div className="card-header">
                      <h2 className="card-title">
                        {lang === 'ar'
                          ? `مقارنة وقت التوقف (دقيقة): ${entityYoyData.year_a} مقابل ${entityYoyData.year_b}`
                          : `Total Downtime (min): ${entityYoyData.year_a} vs ${entityYoyData.year_b}`}
                      </h2>
                    </div>
                    <div className="card-body" style={{ height: 260 }} dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={entityYoyData.items.map((it) => ({
                            name: it.group_label.length > 16 ? it.group_label.slice(0, 16) + '…' : it.group_label,
                            [String(entityYoyData.year_a)]: it.metrics_a.total_duration,
                            [String(entityYoyData.year_b)]: it.metrics_b.total_duration,
                          }))}
                          margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                          <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Legend />
                          <Bar dataKey={String(entityYoyData.year_a)} fill="#94A3B8" radius={[4, 4, 0, 0]} maxBarSize={28} />
                          <Bar dataKey={String(entityYoyData.year_b)} fill="var(--viz-charcoal)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </section>
                </div>

                {/* YoY Side-by-Side Entity Table + Expandable 12-Month YoY Comparison */}
                <section className="card">
                  <div className="card-header">
                    <h2 className="card-title">
                      {mode === 'technician' ? tr('perTechnician') : tr('perMachine')} — {entityYoyData.year_a} vs {entityYoyData.year_b}
                      {entityMonth ? ` (${monthNames[Number(entityMonth) - 1]})` : ''}
                    </h2>
                    <span className="field-hint">
                      {lang === 'ar' ? 'اضغط على أي صف لعرض مقارنة الـ 12 شهراً بين السنتين' : 'Click any row for 12-month Year A vs Year B breakdown'}
                    </span>
                  </div>

                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th className="sticky-col">{mode === 'technician' ? tr('technician') : tr('machine')}</th>
                          <th className="num-col">{lang === 'ar' ? 'الأعطال' : 'Count'} ({entityYoyData.year_a} → {entityYoyData.year_b})</th>
                          <th className="num-col">Δ {lang === 'ar' ? 'العدد' : 'Count'}</th>
                          <th className="num-col">{lang === 'ar' ? 'التوقف (د)' : 'Downtime'} ({entityYoyData.year_a} → {entityYoyData.year_b})</th>
                          <th className="num-col">Δ {lang === 'ar' ? 'التوقف' : 'Time'}</th>
                          <th className="num-col">MTTR ({entityYoyData.year_a} → {entityYoyData.year_b})</th>
                          <th className="num-col">Major ({entityYoyData.year_a} / {entityYoyData.year_b})</th>
                          <th className="num-col"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {entityYoyData.items.map((item) => {
                          const isOpen = expandedId === item.group_id;
                          const dCnt = formatDelta(item.metrics_a.total_count, item.metrics_b.total_count, true);
                          const dDur = formatDelta(item.metrics_a.total_duration, item.metrics_b.total_duration, true);
                          return (
                            <React.Fragment key={item.group_id}>
                              <tr
                                className="clickable"
                                onClick={() => setExpandedId(isOpen ? null : item.group_id)}
                              >
                                <td className="sticky-col" style={{ fontWeight: 700 }} dir="auto">
                                  {item.group_label}
                                </td>
                                <td className="num-col num">
                                  {formatNumber(item.metrics_a.total_count)} → <strong>{formatNumber(item.metrics_b.total_count)}</strong>
                                </td>
                                <td className="num-col num">
                                  <span style={{ fontWeight: 600, color: dCnt.tone === 'good' ? '#16A34A' : dCnt.tone === 'bad' ? '#E11D48' : 'var(--text-muted)' }}>
                                    {dCnt.text}
                                  </span>
                                </td>
                                <td className="num-col num">
                                  {formatNumber(item.metrics_a.total_duration)} → <strong>{formatNumber(item.metrics_b.total_duration)}</strong>
                                </td>
                                <td className="num-col num">
                                  <span style={{ fontWeight: 600, color: dDur.tone === 'good' ? '#16A34A' : dDur.tone === 'bad' ? '#E11D48' : 'var(--text-muted)' }}>
                                    {dDur.text}
                                  </span>
                                </td>
                                <td className="num-col num">
                                  {item.metrics_a.mttr.minor_only != null ? `${item.metrics_a.mttr.minor_only.toFixed(1)}` : '–'} →{' '}
                                  <strong>{item.metrics_b.mttr.minor_only != null ? `${item.metrics_b.mttr.minor_only.toFixed(1)}` : '–'}</strong>
                                </td>
                                <td className="num-col num">
                                  <span style={{ color: '#E11D48', fontWeight: 600 }}>{item.metrics_a.major.count}</span>
                                  {' / '}
                                  <span style={{ color: '#E11D48', fontWeight: 700 }}>{item.metrics_b.major.count}</span>
                                </td>
                                <td className="num-col">
                                  {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                                </td>
                              </tr>
                              {isOpen && (
                                <tr>
                                  <td colSpan={8} style={{ background: 'var(--bg-subtle)', padding: 14 }}>
                                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
                                      {item.group_label} — {lang === 'ar' ? `التوزيع الشهري (${entityYoyData.year_a} مقابل ${entityYoyData.year_b})` : `Monthly Comparison (${entityYoyData.year_a} vs ${entityYoyData.year_b})`}
                                    </div>
                                    <div className="table-wrap">
                                      <table className="data-table" style={{ fontSize: 12 }}>
                                        <thead>
                                          <tr>
                                            <th>{lang === 'ar' ? 'الشهر' : 'Month'}</th>
                                            <th className="num-col">{entityYoyData.year_a} (#)</th>
                                            <th className="num-col">{entityYoyData.year_b} (#)</th>
                                            <th className="num-col">{entityYoyData.year_a} (min)</th>
                                            <th className="num-col">{entityYoyData.year_b} (min)</th>
                                            <th className="num-col">MTTR {entityYoyData.year_a}</th>
                                            <th className="num-col">MTTR {entityYoyData.year_b}</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {item.monthly_series.map((ms) => (
                                            <tr key={ms.month}>
                                              <td>{lang === 'ar' ? ms.month_name_ar : ENGLISH_MONTHS[ms.month - 1]}</td>
                                              <td className="num-col num">{ms.a_count}</td>
                                              <td className="num-col num" style={{ fontWeight: 700 }}>{ms.b_count}</td>
                                              <td className="num-col num">{formatNumber(ms.a_repair)}</td>
                                              <td className="num-col num" style={{ fontWeight: 700 }}>{formatNumber(ms.b_repair)}</td>
                                              <td className="num-col num">{ms.a_mttr != null ? ms.a_mttr.toFixed(1) : '–'}</td>
                                              <td className="num-col num">{ms.b_mttr != null ? ms.b_mttr.toFixed(1) : '–'}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )
          ) : loading || !entityData ? (
            <div className="card card-body" style={{ textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
              {tr('loading')}
            </div>
          ) : entityData.items.length === 0 ? (
            <div className="card empty-state">
              <p style={{ margin: 0 }}>{tr('noData')}</p>
            </div>
          ) : (
            <>
              {/* Visual Charts: Major vs Minor Count + MTTR */}
              <div className="charts-grid">
                <section className="card">
                  <div className="card-header">
                    <h2 className="card-title">
                      {lang === 'ar' ? 'عدد الأعطال (Major مقابل Minor)' : 'Major vs Minor Breakdowns'}
                    </h2>
                  </div>
                  <div className="card-body" style={{ height: 260 }} dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={entityData.items.map((it) => ({
                          name: it.group_label.length > 16 ? it.group_label.slice(0, 16) + '…' : it.group_label,
                          Minor: it.minor.count,
                          Major: it.major.count,
                        }))}
                        margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="Minor" fill="var(--viz-emerald)" radius={[4, 4, 0, 0]} maxBarSize={32} />
                        <Bar dataKey="Major" fill="var(--viz-rose)" radius={[4, 4, 0, 0]} maxBarSize={32} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="card">
                  <div className="card-header">
                    <h2 className="card-title">
                      {lang === 'ar' ? 'مقارنة MTTR (دقيقة)' : 'MTTR Comparison (min)'}
                    </h2>
                  </div>
                  <div className="card-body" style={{ height: 260 }} dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={entityData.items.map((it) => ({
                          name: it.group_label.length > 16 ? it.group_label.slice(0, 16) + '…' : it.group_label,
                          'Minor MTTR': it.mttr.minor_only ?? 0,
                          'Major MTTR': it.major.mttr ?? 0,
                        }))}
                        margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="Minor MTTR" fill="var(--viz-charcoal)" radius={[4, 4, 0, 0]} maxBarSize={30} />
                        <Bar dataKey="Major MTTR" fill="var(--viz-rose)" radius={[4, 4, 0, 0]} maxBarSize={30} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              </div>

              {/* Detailed Table with Separate Major & Minor + Expandable Per-Month / Per-Year History */}
              <section className="card">
                <div className="card-header">
                  <h2 className="card-title">
                    {mode === 'technician' ? tr('perTechnician') : tr('perMachine')} ({entityData.period.from} → {entityData.period.to})
                  </h2>
                  <span className="field-hint">
                    {lang === 'ar' ? 'اضغط على أي صف لعرض التوزيع الشهري/السنوي' : 'Click any row to view monthly/yearly timeline'}
                  </span>
                </div>

                <div className="table-wrap desktop-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th className="sticky-col">{mode === 'technician' ? tr('technician') : tr('machine')}</th>
                        <th className="num-col">{lang === 'ar' ? 'إجمالي' : 'Total'}</th>
                        <th className="num-col">MTTR</th>
                        <th className="num-col">MTBF</th>
                        <th className="num-col">Major (# / min / %)</th>
                        <th className="num-col">Minor (# / min / %)</th>
                        <th className="num-col">{tr('prodEffectYes')}</th>
                        <th className="num-col"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {entityData.items.map((item) => {
                        const isOpen = expandedId === item.group_id;
                        return (
                          <React.Fragment key={item.group_id ?? item.group_label}>
                            <tr
                              className="clickable"
                              onClick={() => setExpandedId(isOpen ? null : item.group_id)}
                            >
                              <td className="sticky-col" style={{ fontWeight: 700 }} dir="auto">
                                {item.group_label}
                              </td>
                              <td className="num-col num" style={{ fontWeight: 700 }}>
                                {formatNumber(item.total_count)}
                              </td>
                              <td className="num-col num">{formatNumber(item.mttr.minor_only, 1)}</td>
                              <td className="num-col num">{formatNumber(item.mtbf.minor_only, 0)}</td>
                              <td className="num-col num">
                                {item.major.count > 0 ? (
                                  <span style={{ color: 'var(--viz-rose)', fontWeight: 600 }}>
                                    {item.major.count} / {formatNumber(item.major.duration)} / {formatPercent(item.major.share)}
                                  </span>
                                ) : (
                                  <span className="field-hint">0</span>
                                )}
                              </td>
                              <td className="num-col num">
                                <span style={{ color: 'var(--viz-emerald)', fontWeight: 600 }}>
                                  {item.minor.count} / {formatNumber(item.minor.duration)} / {formatPercent(item.minor.share)}
                                </span>
                              </td>
                              <td className="num-col num">
                                {item.production_effect.count > 0
                                  ? `${item.production_effect.count} (${formatPercent(item.production_effect.share)})`
                                  : '–'}
                              </td>
                              <td className="num-col">
                                {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                              </td>
                            </tr>

                            {isOpen && (
                              <tr>
                                <td colSpan={8} style={{ background: 'var(--bg-app)', padding: 16 }}>
                                  <div style={{ fontWeight: 600, marginBottom: 10, fontSize: 13 }}>
                                    {lang === 'ar'
                                      ? `سجل الأعطال التفصيلي لـ "${item.group_label}" (${entityYear === 'all' ? 'سنوياً' : `شهور ${entityYear}`})`
                                      : `Timeline for "${item.group_label}" (${entityYear === 'all' ? 'By Year' : `Months of ${entityYear}`})`}
                                  </div>
                                  <div className="table-wrap">
                                    <table className="data-table" style={{ background: 'var(--bg-surface)', borderRadius: 8 }}>
                                      <thead>
                                        <tr>
                                          <th>{entityYear === 'all' ? tr('year') : tr('month')}</th>
                                          <th className="num-col">{lang === 'ar' ? 'الإجمالي' : 'Total'}</th>
                                          <th className="num-col">Major (# / min)</th>
                                          <th className="num-col">Minor (# / min)</th>
                                          <th className="num-col">MTTR</th>
                                          <th className="num-col">MTBF</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {item.timeline.filter((t) => t.total_count > 0 || entityYear === 'all').map((t) => (
                                          <tr key={t.label}>
                                            <td style={{ fontWeight: 600 }}>
                                              {t.month ? (lang === 'ar' ? t.label : ENGLISH_MONTHS[t.month - 1]) : t.label}
                                            </td>
                                            <td className="num-col num">{t.total_count}</td>
                                            <td className="num-col num" style={{ color: t.major_count > 0 ? 'var(--viz-rose)' : 'var(--text-muted)' }}>
                                              {t.major_count} ({formatNumber(t.major_duration)})
                                            </td>
                                            <td className="num-col num">
                                              {t.minor_count} ({formatNumber(t.minor_duration)})
                                            </td>
                                            <td className="num-col num">{formatNumber(t.mttr, 1)}</td>
                                            <td className="num-col num">{formatNumber(t.mtbf, 0)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="mobile-cards" style={{ padding: 12 }}>
                  {entityData.items.map((item) => (
                    <div key={item.group_id ?? item.group_label} className="mobile-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong dir="auto">{item.group_label}</strong>
                        <span className="chip chip-neutral num">
                          {item.total_count} {tr('breakdownsCount')}
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, fontSize: 12 }}>
                        <div>
                          <div className="field-hint">MTTR</div>
                          <strong className="num">{formatNumber(item.mttr.minor_only, 1)}</strong>
                        </div>
                        <div>
                          <div className="field-hint">MTBF</div>
                          <strong className="num">{formatNumber(item.mtbf.minor_only, 0)}</strong>
                        </div>
                        <div>
                          <div className="field-hint">Major</div>
                          <strong className="num" style={{ color: 'var(--viz-rose)' }}>
                            {item.major.count} ({formatDurationParts(item.major.duration, lang).primary})
                          </strong>
                        </div>
                        <div>
                          <div className="field-hint">Minor</div>
                          <strong className="num" style={{ color: 'var(--viz-emerald)' }}>
                            {item.minor.count} ({formatDurationParts(item.minor.duration, lang).primary})
                          </strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </>
      )}
    </>
  );
}
