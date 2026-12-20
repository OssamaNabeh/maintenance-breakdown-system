import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Factory,
  Flame,
  Gauge,
  Printer,
  Repeat,
  Users,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/client';
import { useApp } from '../app/AppContext';
import { ARABIC_MONTHS, ENGLISH_MONTHS, formatDurationParts, formatNumber } from '../i18n/translations';

interface KpiBlock {
  availability_pct: number;
  total_count: number;
  basis_count?: number;
  total_duration: number;
  all_duration?: number;
  major_count: number;
  major_duration: number;
  minor_count: number;
  minor_duration: number;
  mttr: number | null;
  mtbf: number | null;
  mttr_minor: number | null;
  mtbf_minor: number | null;
  production_loss_count: number;
  production_loss_minutes: number;
  pending_solutions: number;
}

interface HeatmapBlock {
  max_count: number;
  max_duration: number;
  rows: Array<{
    id: number;
    name: string;
    total_count: number;
    total_duration: number;
    cells: Array<{ month: number; count: number; duration: number }>;
  }>;
}

interface DashboardResponse {
  year: number | 'all';
  prev_year: number | null;
  available_years: number[];
  overlay_years: number[];
  plants: Array<{ id: number; name: string }>;
  departments: Array<{ id: number; name: string }>;
  kpis: KpiBlock;
  prev_kpis: KpiBlock | null;
  multi_year_trend: Array<Record<string, number | string | null>>;
  pareto_machines: Array<{
    machine_id: number;
    machine_name: string;
    plant_name: string;
    machine_type_name: string;
    count: number;
    major_count: number;
    minor_count: number;
    total_duration: number;
    share_pct: number;
    cumulative_pct: number;
  }>;
  heatmap: {
    by_plant: HeatmapBlock;
    by_machine_type: HeatmapBlock;
  };
  plant_breakdown: Array<{
    id: number;
    name: string;
    total_count: number;
    total_duration: number;
    major_count: number;
    minor_count: number;
    prod_effect_count: number;
    mttr: number | null;
    mtbf: number | null;
  }>;
  top_technicians: Array<{
    id: number;
    name: string;
    total_count: number;
    major_count: number;
    minor_count: number;
    total_duration: number;
    mttr: number | null;
  }>;
  recurring_watchlist: Array<{
    unique_key: string;
    machine_name: string;
    plant_name: string;
    sample_description: string;
    occurrences: number;
    total_duration: number;
    has_plan: boolean;
    plan: string;
  }>;
}

const YEAR_COLORS = ['#94A3B8', '#3B82F6', '#16A34A', '#18181B'];

function DeltaBadge({
  curr,
  prev,
  lowerIsBetter = true,
  prevYear,
  lang,
}: {
  curr: number | null | undefined;
  prev: number | null | undefined;
  lowerIsBetter?: boolean;
  prevYear: number | null;
  lang: 'ar' | 'en';
}) {
  if (!prevYear || curr == null || prev == null || prev === 0) return null;
  const pct = ((curr - prev) / Math.abs(prev)) * 100;
  if (Math.abs(pct) < 0.05) return null;
  const isUp = pct > 0;
  const isGood = lowerIsBetter ? pct < 0 : pct > 0;
  const color = isGood ? '#16A34A' : '#E11D48';
  const bg = isGood ? 'rgba(22,163,74,0.12)' : 'rgba(225,29,72,0.12)';
  return (
    <span
      className="num"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        fontSize: 11,
        fontWeight: 600,
        color,
        background: bg,
        padding: '2px 7px',
        borderRadius: 999,
      }}
      title={lang === 'ar' ? `مقارنة بسنة ${prevYear}` : `vs ${prevYear}`}
    >
      {isUp ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
      {Math.abs(pct).toFixed(1)}% {lang === 'ar' ? `عن ${prevYear}` : `vs ${prevYear}`}
    </span>
  );
}

function heatCellStyle(val: number, max: number): React.CSSProperties {
  if (!val || max <= 0) {
    return { background: 'var(--bg-subtle)', color: 'var(--text-muted)' };
  }
  const ratio = val / max;
  if (ratio >= 0.75) return { background: 'rgba(225, 29, 72, 0.85)', color: '#FFFFFF', fontWeight: 700 };
  if (ratio >= 0.45) return { background: 'rgba(245, 158, 11, 0.65)', color: '#111318', fontWeight: 700 };
  if (ratio >= 0.2) return { background: 'rgba(22, 163, 74, 0.35)', color: 'var(--text)', fontWeight: 600 };
  return { background: 'rgba(22, 163, 74, 0.14)', color: 'var(--text)', fontWeight: 500 };
}

export function DashboardPage() {
  const { lang, tr } = useApp();
  const [year, setYear] = useState<string>('latest');
  const [basis, setBasis] = useState<'minor' | 'major' | 'all'>('minor');
  const [plantId, setPlantId] = useState<string>('');
  const [deptId, setDeptId] = useState<string>('');
  const [trendMetric, setTrendMetric] = useState<'count' | 'downtime' | 'mttr' | 'mtbf'>('count');
  const [heatMode, setHeatMode] = useState<'by_plant' | 'by_machine_type'>('by_plant');
  const [heatMetric, setHeatMetric] = useState<'count' | 'duration'>('count');
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ year, basis });
    if (plantId) params.set('plant_id', plantId);
    if (deptId) params.set('department_id', deptId);
    api
      .get<DashboardResponse>(`/analysis/dashboard?${params.toString()}`)
      .then((res) => {
        setData(res);
        if (year === 'latest' && res.year) setYear(String(res.year));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [year, basis, plantId, deptId]);

  const months = lang === 'ar' ? ARABIC_MONTHS : ENGLISH_MONTHS;

  const trendChartData = useMemo(() => {
    if (!data) return [];
    return data.multi_year_trend.map((row) => {
      const mIdx = Number(row.month) - 1;
      const out: Record<string, string | number | null> = {
        label: months[mIdx]?.slice(0, lang === 'ar' ? 8 : 3) || String(row.month),
      };
      for (const y of data.overlay_years) {
        out[String(y)] = (row[`${trendMetric}_${y}`] as number | null) ?? null;
      }
      return out;
    });
  }, [data, trendMetric, months, lang]);

  const paretoChartData = useMemo(() => {
    if (!data) return [];
    return data.pareto_machines.map((m) => ({
      name: m.machine_name.length > 20 ? `${m.machine_name.slice(0, 19)}…` : m.machine_name,
      fullName: m.machine_name,
      plant: m.plant_name,
      duration: m.total_duration,
      count: m.count,
      cumulative: m.cumulative_pct,
    }));
  }, [data]);

  const activeHeatmap = data ? data.heatmap[heatMode] : null;
  const k = data?.kpis;
  const pk = data?.prev_kpis;

  const availColor =
    !k ? '#16A34A' : k.availability_pct >= 98 ? '#16A34A' : k.availability_pct >= 95 ? '#D97706' : '#E11D48';

  return (
    <div className="dashboard-root" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Executive Header & Global Filters */}
      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Gauge size={22} />
            <h1>{lang === 'ar' ? 'لوحة القيادة التنفيذية للصيانة' : 'Executive Maintenance Dashboard'}</h1>
          </div>
          <p className="page-subtitle">
            {lang === 'ar'
              ? 'نظرة فورية شاملة على جاهزية المرافق، المعدات الأكثر توقفاً (باريتو)، التريند السنوي، والخريطة الحرارية للأعطال.'
              : 'Instant executive view of plant availability, top bad-actor machines (Pareto 80/20), multi-year trends, and breakdown heatmaps.'}
          </p>
        </div>

        <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {/* Calculation Basis Toggle: Minor (matches Analysis) / Major / All */}
          <div className="segmented" role="tablist" aria-label="Calculation basis">
            <button
              className={basis === 'minor' ? 'active' : ''}
              onClick={() => setBasis('minor')}
              title={lang === 'ar' ? 'نفس أساس صفحة التحليل والإكسل (Minor فقط)' : 'Matches Analysis & Excel (Minor only)'}
            >
              {lang === 'ar' ? 'Minor' : 'Minor'}
            </button>
            <button
              className={basis === 'major' ? 'active' : ''}
              onClick={() => setBasis('major')}
              title={lang === 'ar' ? 'الأعطال الجسيمة فقط (Major)' : 'Major breakdowns only'}
            >
              {lang === 'ar' ? 'Major' : 'Major'}
            </button>
            <button
              className={basis === 'all' ? 'active' : ''}
              onClick={() => setBasis('all')}
              title={lang === 'ar' ? 'إجمالي الكل (Major + Minor معاً)' : 'Combined All (Major + Minor)'}
            >
              {lang === 'ar' ? 'الكل' : 'All'}
            </button>
          </div>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 118 }}
            value={year}
            onChange={(e) => setYear(e.target.value)}
            aria-label={tr('year')}
          >
            <option value="all">{lang === 'ar' ? 'كل السنوات' : 'All Years'}</option>
            {(data?.available_years || [2024, 2025, 2026])
              .slice()
              .reverse()
              .map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
          </select>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 145 }}
            value={plantId}
            onChange={(e) => setPlantId(e.target.value)}
            aria-label={tr('plant')}
          >
            <option value="">{lang === 'ar' ? 'كل المصانع' : 'All Plants'}</option>
            {(data?.plants || []).map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            style={{ width: 'auto', minWidth: 175 }}
            value={deptId}
            onChange={(e) => setDeptId(e.target.value)}
            aria-label={tr('department')}
          >
            <option value="">{lang === 'ar' ? 'كل الأقسام' : 'All Departments'}</option>
            {(data?.departments || []).map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>

          <button className="btn btn-primary" onClick={() => window.print()}>
            <Printer size={15} />
            <span>{lang === 'ar' ? 'طباعة / PDF' : 'Print / PDF'}</span>
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>
          {tr('loading')}
        </div>
      ) : data && k ? (
        <>
          {/* 1. Executive Health Strip (6 KPI Cards) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
              gap: 12,
            }}
          >
            {/* Availability */}
            <div className="card" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                  {lang === 'ar' ? 'معدل جاهزية المرافق' : 'Utilities Availability'}
                </span>
                <Gauge size={16} style={{ color: availColor }} />
              </div>
              <div className="num" style={{ fontSize: 26, fontWeight: 800, color: availColor }}>
                {k.availability_pct.toFixed(2)}%
              </div>
              <div style={{ height: 6, borderRadius: 99, background: 'var(--bg-subtle)', overflow: 'hidden' }}>
                <div style={{ width: `${Math.min(100, k.availability_pct)}%`, height: '100%', background: availColor, borderRadius: 99 }} />
              </div>
              <DeltaBadge curr={k.availability_pct} prev={pk?.availability_pct} lowerIsBetter={false} prevYear={data.prev_year} lang={lang} />
            </div>

            {/* Total Breakdowns */}
            <div className="card" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                  {lang === 'ar' ? 'إجمالي الأعطال' : 'Total Breakdowns'}
                </span>
                <Wrench size={16} style={{ color: 'var(--text-muted)' }} />
              </div>
              <div className="num" style={{ fontSize: 26, fontWeight: 800 }}>
                {formatNumber(k.total_count)}
              </div>
              <div style={{ fontSize: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="chip chip-major" style={{ fontSize: 11 }}>
                  Major: {formatNumber(k.major_count)}
                </span>
                <span className="chip chip-success" style={{ fontSize: 11 }}>
                  Minor: {formatNumber(k.minor_count)}
                </span>
              </div>
              <DeltaBadge curr={k.total_count} prev={pk?.total_count} lowerIsBetter={true} prevYear={data.prev_year} lang={lang} />
            </div>

            {/* Total Downtime / Repair Time */}
            <div className="card" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                  {basis === 'minor'
                    ? lang === 'ar'
                      ? 'وقت الإصلاح (Minor)'
                      : 'Repair Time (Minor)'
                    : basis === 'major'
                      ? lang === 'ar'
                        ? 'وقت التوقف (Major)'
                        : 'Downtime (Major)'
                      : lang === 'ar'
                        ? 'إجمالي التوقف (الكل)'
                        : 'Total Downtime (All)'}
                </span>
                <Clock size={16} style={{ color: '#D97706' }} />
              </div>
              <div className="num" style={{ fontSize: 24, fontWeight: 800 }}>
                {formatDurationParts(k.total_duration, lang).primary}
              </div>
              <div className="num" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {formatNumber(k.total_duration)} {lang === 'ar' ? 'دقيقة' : 'min'}
                {basis === 'minor' && k.all_duration != null && k.all_duration > k.total_duration
                  ? ` · ${lang === 'ar' ? 'الكل' : 'All'}: ${formatNumber(k.all_duration)}`
                  : ''}
              </div>
              <DeltaBadge curr={k.total_duration} prev={pk?.total_duration} lowerIsBetter={true} prevYear={data.prev_year} lang={lang} />
            </div>

            {/* Production Loss */}
            <div className="card" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                  {lang === 'ar' ? 'تأثير فعلي على الإنتاج' : 'Production Impact'}
                </span>
                <Flame size={16} style={{ color: '#E11D48' }} />
              </div>
              <div className="num" style={{ fontSize: 24, fontWeight: 800, color: k.production_loss_count > 0 ? '#E11D48' : 'inherit' }}>
                {formatDurationParts(k.production_loss_minutes, lang).primary}
              </div>
              <div className="num" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {formatNumber(k.production_loss_count)} {lang === 'ar' ? 'عطل أثّر على الإنتاج' : 'impacting breakdowns'}
              </div>
              <DeltaBadge curr={k.production_loss_minutes} prev={pk?.production_loss_minutes} lowerIsBetter={true} prevYear={data.prev_year} lang={lang} />
            </div>

            {/* MTTR & MTBF */}
            <div className="card" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                  MTTR / MTBF ({basis === 'minor' ? 'Minor' : basis === 'major' ? 'Major' : lang === 'ar' ? 'الكل' : 'All'})
                </span>
                <Activity size={16} style={{ color: '#3B82F6' }} />
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                <span className="num" style={{ fontSize: 22, fontWeight: 800 }}>
                  {k.mttr != null ? `${k.mttr.toFixed(1)}m` : '–'}
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>/</span>
                <span className="num" style={{ fontSize: 17, fontWeight: 700, color: '#16A34A' }}>
                  {k.mtbf != null ? `${formatNumber(Math.round(k.mtbf))}m` : '–'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <DeltaBadge curr={k.mttr} prev={pk?.mttr} lowerIsBetter={true} prevYear={data.prev_year} lang={lang} />
              </div>
            </div>

            {/* Pending Solutions Alert */}
            <Link
              to="/breakdowns?pending_solution=true"
              className="card"
              style={{
                padding: '16px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                textDecoration: 'none',
                color: 'inherit',
                borderColor: k.pending_solutions > 0 ? 'rgba(217, 119, 6, 0.45)' : undefined,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>
                  {lang === 'ar' ? 'أعطال بدون حل مسجل' : 'Pending Solutions'}
                </span>
                {k.pending_solutions > 0 ? (
                  <AlertTriangle size={16} style={{ color: '#D97706' }} />
                ) : (
                  <CheckCircle2 size={16} style={{ color: '#16A34A' }} />
                )}
              </div>
              <div className="num" style={{ fontSize: 26, fontWeight: 800, color: k.pending_solutions > 0 ? '#D97706' : '#16A34A' }}>
                {formatNumber(k.pending_solutions)}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {k.pending_solutions > 0
                  ? lang === 'ar'
                    ? 'اضغط لاستعراض السجلات المفتوحة ←'
                    : 'Click to review open logs →'
                  : lang === 'ar'
                    ? 'ممتاز! كل الأعطال موثّق لها حل.'
                    : 'All breakdowns have documented solutions.'}
              </div>
            </Link>
          </div>

          {/* 2. Row: Multi-Year Trend Overlay + Top 10 Bad Actors Pareto (80/20) */}
          <div className="bento-2col">
            {/* Multi-Year Monthly Trend Overlay */}
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">
                    {lang === 'ar'
                      ? `مقارنة السنوات شهرياً (${data.overlay_years.join(' · ')})`
                      : `Multi-Year Monthly Trend (${data.overlay_years.join(' · ')})`}
                  </h2>
                  <div className="field-hint">
                    {lang === 'ar' ? 'كشف الموسمية وتحسّن الأداء عبر السنوات' : 'Track seasonality & year-over-year performance'}
                  </div>
                </div>
                <div className="no-print" style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {(
                    [
                      ['count', lang === 'ar' ? 'العدد' : 'Count'],
                      ['downtime', lang === 'ar' ? 'التوقف' : 'Downtime'],
                      ['mttr', 'MTTR'],
                      ['mtbf', 'MTBF'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      className={`btn btn-sm ${trendMetric === key ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => setTrendMetric(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="card-body" style={{ height: 300 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} width={46} />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    {data.overlay_years.map((y, idx) => (
                      <Line
                        key={y}
                        type="monotone"
                        dataKey={String(y)}
                        name={String(y)}
                        stroke={YEAR_COLORS[idx % YEAR_COLORS.length]}
                        strokeWidth={idx === data.overlay_years.length - 1 ? 3 : 2}
                        dot={{ r: idx === data.overlay_years.length - 1 ? 4 : 2.5 }}
                        connectNulls
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Top 10 Bad Actors — Pareto 80/20 */}
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">
                    {lang === 'ar' ? 'باريتو: أكثر 10 معدات إزعاجاً (80/20)' : 'Pareto 80/20: Top 10 Bad-Actor Machines'}
                  </h2>
                  <div className="field-hint">
                    {lang === 'ar'
                      ? 'أعمدة وقت التوقف (دقيقة) + الخط التراكمي (%)'
                      : 'Downtime bars (minutes) + cumulative impact curve (%)'}
                  </div>
                </div>
              </div>
              <div className="card-body" style={{ height: 300 }}>
                {paretoChartData.length === 0 ? (
                  <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
                    {lang === 'ar' ? 'لا توجد بيانات في هذه الفترة' : 'No data in this period'}
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={paretoChartData} margin={{ top: 8, right: 8, left: 0, bottom: 28 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 10, fill: 'var(--text-muted)' }}
                        interval={0}
                        angle={-22}
                        textAnchor="end"
                        height={52}
                      />
                      <YAxis yAxisId="left" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} width={46} />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        domain={[0, 100]}
                        unit="%"
                        tick={{ fontSize: 11, fill: '#E11D48' }}
                        width={42}
                      />
                      <Tooltip
                        contentStyle={{
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                        formatter={(value, name) =>
                          String(name) === 'cumulative'
                            ? [`${value}%`, lang === 'ar' ? 'النسبة التراكمية' : 'Cumulative %']
                            : [`${formatNumber(Number(value))} ${lang === 'ar' ? 'د' : 'min'}`, lang === 'ar' ? 'وقت التوقف' : 'Downtime']
                        }
                        labelFormatter={(_l, payload) => {
                          const first = payload?.[0] as { payload?: { fullName?: string } } | undefined;
                          return first?.payload?.fullName || '';
                        }}
                      />
                      <Bar
                        yAxisId="left"
                        dataKey="duration"
                        name={lang === 'ar' ? 'وقت التوقف (د)' : 'Downtime (min)'}
                        fill="#18181B"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={28}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="cumulative"
                        name="cumulative"
                        stroke="#E11D48"
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: '#E11D48' }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* 3. Breakdown Intensity Heatmap */}
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">
                  {lang === 'ar' ? 'الخريطة الحرارية للأعطال (الشهور × المواقع)' : 'Breakdown Intensity Heatmap (Months × Entities)'}
                </h2>
                <div className="field-hint">
                  {lang === 'ar'
                    ? 'الأحمر يعني ذروة الأعطال — يوضح فوراً إمتى وفين المصنع بيتضغط'
                    : 'Darker cells indicate peak load — instantly spot seasonal & location hotspots'}
                </div>
              </div>
              <div className="no-print" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  className={`btn btn-sm ${heatMode === 'by_plant' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setHeatMode('by_plant')}
                >
                  {lang === 'ar' ? 'حسب المصنع' : 'By Plant'}
                </button>
                <button
                  className={`btn btn-sm ${heatMode === 'by_machine_type' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setHeatMode('by_machine_type')}
                >
                  {lang === 'ar' ? 'حسب نوع المعدة' : 'By Machine Type'}
                </button>
                <span style={{ width: 1, background: 'var(--border)', marginInline: 2 }} />
                <button
                  className={`btn btn-sm ${heatMetric === 'count' ? 'btn-secondary' : 'btn-ghost'}`}
                  onClick={() => setHeatMetric('count')}
                >
                  {lang === 'ar' ? 'العدد' : 'Count'}
                </button>
                <button
                  className={`btn btn-sm ${heatMetric === 'duration' ? 'btn-secondary' : 'btn-ghost'}`}
                  onClick={() => setHeatMetric('duration')}
                >
                  {lang === 'ar' ? 'الدقائق' : 'Minutes'}
                </button>
              </div>
            </div>
            <div className="table-wrap" style={{ padding: '0 12px 14px' }}>
              {activeHeatmap && activeHeatmap.rows.length > 0 ? (
                <table className="data-table" style={{ fontSize: 12 }}>
                  <thead>
                    <tr>
                      <th style={{ minWidth: 135 }}>
                        {heatMode === 'by_plant' ? tr('plant') : tr('machineType')}
                      </th>
                      {months.map((m, i) => (
                        <th key={i} style={{ textAlign: 'center', padding: '8px 4px', minWidth: 46 }}>
                          {m.slice(0, lang === 'ar' ? 6 : 3)}
                        </th>
                      ))}
                      <th style={{ textAlign: 'center', minWidth: 64 }}>{lang === 'ar' ? 'الإجمالي' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeHeatmap.rows.map((row) => (
                      <tr key={row.id}>
                        <td style={{ fontWeight: 600 }}>{row.name}</td>
                        {row.cells.map((cell) => {
                          const v = heatMetric === 'count' ? cell.count : cell.duration;
                          const max = heatMetric === 'count' ? activeHeatmap.max_count : activeHeatmap.max_duration;
                          return (
                            <td key={cell.month} style={{ padding: 3, textAlign: 'center' }}>
                              <div
                                className="num"
                                style={{
                                  ...heatCellStyle(v, max),
                                  borderRadius: 6,
                                  padding: '6px 4px',
                                  fontSize: 11.5,
                                }}
                                title={`${row.name} — ${months[cell.month - 1]}: ${cell.count} (${cell.duration} min)`}
                              >
                                {v > 0 ? formatNumber(v) : '–'}
                              </div>
                            </td>
                          );
                        })}
                        <td className="num" style={{ textAlign: 'center', fontWeight: 700 }}>
                          {formatNumber(heatMetric === 'count' ? row.total_count : row.total_duration)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
                  {lang === 'ar' ? 'لا توجد بيانات كافية للخريطة الحرارية.' : 'Not enough data for heatmap.'}
                </div>
              )}
            </div>
          </div>

          {/* 4. Row: Plant Comparison + Top Technicians Leaderboard */}
          <div className="bento-2col">
            {/* Plant Breakdown */}
            <div className="card">
              <div className="card-header">
                <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Factory size={16} />
                  <span>{lang === 'ar' ? 'مقارنة أداء المصانع' : 'Plant Performance Breakdown'}</span>
                </h2>
              </div>
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ height: 210 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.plant_breakdown} margin={{ top: 6, right: 8, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'var(--text-muted)' }} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} width={40} />
                      <Tooltip
                        contentStyle={{
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="minor_count" stackId="a" name="Minor" fill="#16A34A" radius={[0, 0, 0, 0]} maxBarSize={42} />
                      <Bar dataKey="major_count" stackId="a" name="Major" fill="#E11D48" radius={[4, 4, 0, 0]} maxBarSize={42} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="table-wrap">
                  <table className="data-table" style={{ fontSize: 12.5 }}>
                    <thead>
                      <tr>
                        <th>{tr('plant')}</th>
                        <th>{lang === 'ar' ? 'الأعطال' : 'Count'}</th>
                        <th>{lang === 'ar' ? 'التوقف' : 'Downtime'}</th>
                        <th>MTTR</th>
                        <th>MTBF</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.plant_breakdown.map((p) => (
                        <tr key={p.id}>
                          <td style={{ fontWeight: 600 }}>{p.name}</td>
                          <td className="num">{formatNumber(p.total_count)}</td>
                          <td className="num">{formatDurationParts(p.total_duration, lang).primary}</td>
                          <td className="num">{p.mttr != null ? `${p.mttr.toFixed(1)}m` : '–'}</td>
                          <td className="num">{p.mtbf != null ? `${formatNumber(Math.round(p.mtbf))}m` : '–'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Top Technicians Leaderboard */}
            <div className="card">
              <div className="card-header">
                <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Users size={16} />
                  <span>{lang === 'ar' ? 'أكثر الفنيين معالجةً للأعطال' : 'Top Technicians Workload'}</span>
                </h2>
                <Link to="/compare" className="btn btn-ghost btn-sm no-print">
                  {lang === 'ar' ? 'مقارنة تفصيلية ←' : 'Full Compare →'}
                </Link>
              </div>
              <div className="table-wrap">
                <table className="data-table" style={{ fontSize: 12.5 }}>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{tr('technician')}</th>
                      <th>{lang === 'ar' ? 'الأعطال' : 'Resolved'}</th>
                      <th>Major / Minor</th>
                      <th>{lang === 'ar' ? 'إجمالي الوقت' : 'Total Time'}</th>
                      <th>MTTR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.top_technicians.map((t, idx) => (
                      <tr key={t.id}>
                        <td className="num" style={{ fontWeight: 700, color: 'var(--text-muted)' }}>
                          {idx + 1}
                        </td>
                        <td style={{ fontWeight: 600 }}>{t.name}</td>
                        <td className="num" style={{ fontWeight: 700 }}>
                          {formatNumber(t.total_count)}
                        </td>
                        <td className="num" style={{ fontSize: 11.5 }}>
                          <span style={{ color: '#E11D48', fontWeight: 600 }}>{t.major_count}</span>
                          {' / '}
                          <span style={{ color: '#16A34A', fontWeight: 600 }}>{t.minor_count}</span>
                        </td>
                        <td className="num">{formatDurationParts(t.total_duration, lang).primary}</td>
                        <td className="num">{t.mttr != null ? `${t.mttr.toFixed(1)}m` : '–'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* 5. Top Recurring Faults Watchlist */}
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Repeat size={16} />
                  <span>{lang === 'ar' ? 'رادار الأعطال المتكررة الخطرة (Watchlist)' : 'Top Recurring Faults Watchlist'}</span>
                </h2>
                <div className="field-hint">
                  {lang === 'ar'
                    ? 'مرتبة بالأولوية: الأعطال المتكررة التي لم يُكتب لها خطة حل جذري تظهر أولاً'
                    : 'Prioritized: recurring faults missing a documented Root Cause & Action Plan appear first'}
                </div>
              </div>
              <Link to="/analysis/duplicates" className="btn btn-secondary btn-sm no-print">
                {lang === 'ar' ? 'إدارة الأعطال المتكررة' : 'Manage Duplicates'}
              </Link>
            </div>
            <div className="table-wrap">
              {data.recurring_watchlist.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
                  {lang === 'ar' ? 'لا توجد أعطال متكررة في هذه الفترة.' : 'No recurring faults in this period.'}
                </div>
              ) : (
                <table className="data-table" style={{ fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th>{tr('machine')}</th>
                      <th>{tr('plant')}</th>
                      <th>{tr('description')}</th>
                      <th>{lang === 'ar' ? 'التكرار' : 'Count'}</th>
                      <th>{lang === 'ar' ? 'إجمالي التوقف' : 'Total Time'}</th>
                      <th>{lang === 'ar' ? 'حالة خطة الحل الجذري' : 'Action Plan Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recurring_watchlist.map((item) => (
                      <tr key={item.unique_key}>
                        <td style={{ fontWeight: 600 }}>{item.machine_name}</td>
                        <td>{item.plant_name}</td>
                        <td style={{ maxWidth: 320 }}>{item.sample_description}</td>
                        <td className="num" style={{ fontWeight: 700, color: '#E11D48' }}>
                          ×{item.occurrences}
                        </td>
                        <td className="num">{formatDurationParts(item.total_duration, lang).primary}</td>
                        <td>
                          {item.has_plan ? (
                            <span className="chip chip-success" title={item.plan}>
                              ✓ {lang === 'ar' ? 'موثّق لها خطة' : 'Documented'}
                            </span>
                          ) : (
                            <span className="chip chip-major">
                              {lang === 'ar' ? 'تحتاج خطة جذرية' : 'Needs Action Plan'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
