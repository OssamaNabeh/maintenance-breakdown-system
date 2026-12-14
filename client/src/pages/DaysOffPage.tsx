import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../app/AppContext';
import { ENGLISH_MONTHS, formatNumber } from '../i18n/translations';

interface MonthRow {
  year: number;
  month: number;
  month_name_ar: string;
  calendar_days: number;
  days_off: number;
  working_days: number;
  available_minutes: number;
}

export function DaysOffPage() {
  const { lang, tr, notify } = useApp();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [hoursPerDay, setHoursPerDay] = useState(24);
  const [months, setMonths] = useState<MonthRow[]>([]);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async (y: number) => {
    setLoading(true);
    try {
      const res = await api.get<{ hours_per_day: number; months: MonthRow[] }>(`/days-off?year=${y}`);
      setHoursPerDay(res.hours_per_day);
      setMonths(res.months);
      const map: Record<number, string> = {};
      res.months.forEach((m) => {
        map[m.month] = String(m.days_off);
      });
      setDraft(map);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(year);
  }, [year]);

  const modifiedMonths = months.filter((m) => Number(draft[m.month]) !== m.days_off);

  const saveAll = async () => {
    if (modifiedMonths.length === 0) return;
    setSaving(true);
    try {
      for (const m of modifiedMonths) {
        const val = Number(draft[m.month]);
        await api.put(`/days-off/${year}/${m.month}`, { days_off: val });
      }
      notify(lang === 'ar' ? 'تم حفظ أيام الإجازات وتحديث حسابات MTBF.' : 'Days off saved and MTBF updated.');
      await load(year);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save', 'error');
    } finally {
      setSaving(false);
    }
  };

  const totalOff = months.reduce((s, m) => s + (Number(draft[m.month]) || 0), 0);
  const totalWorkDays = months.reduce((s, m) => s + Math.max(0, m.calendar_days - (Number(draft[m.month]) || 0)), 0);
  const totalMins = Math.round(totalWorkDays * hoursPerDay * 60);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{tr('daysOffTitle')}</h1>
          <p className="page-subtitle">
            {lang === 'ar'
              ? `الوقت المتاح = (أيام الشهر − أيام الإجازة) × ${hoursPerDay} ساعة × 60 دقيقة.`
              : `Available time = (Calendar days − Days off) × ${hoursPerDay} h × 60 min.`}
          </p>
        </div>

        <button className="btn btn-primary" disabled={modifiedMonths.length === 0 || saving} onClick={saveAll}>
          <Save size={16} />
          <span>
            {tr('saveChanges')} {modifiedMonths.length > 0 ? `(${modifiedMonths.length})` : ''}
          </span>
        </button>
      </div>

      <div className="filter-bar">
        <label className="field-label">{tr('year')}:</label>
        <select className="select" style={{ width: 'auto' }} value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {Array.from({ length: 8 }, (_, i) => currentYear - 3 + i).map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>

      <div className="card">
        {loading ? (
          <div className="card-body" style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
            {tr('loading')}
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{tr('month')}</th>
                    <th className="num-col">{tr('calDays')}</th>
                    <th className="num-col">{tr('daysOffCol')}</th>
                    <th className="num-col">{tr('workingDays')}</th>
                    <th className="num-col">{tr('workingMinutes')}</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => {
                    const val = Number(draft[m.month] ?? 0);
                    const workDays = Math.max(0, m.calendar_days - val);
                    const workMins = Math.round(workDays * hoursPerDay * 60);
                    const isDirty = val !== m.days_off;
                    return (
                      <tr key={m.month}>
                        <td style={{ fontWeight: 600 }}>
                          {lang === 'ar' ? m.month_name_ar : ENGLISH_MONTHS[m.month - 1]}
                          {isDirty && (
                            <span className="chip chip-warning" style={{ marginInlineStart: 8, height: 18, fontSize: 10 }}>
                              {lang === 'ar' ? 'معدّل' : 'edited'}
                            </span>
                          )}
                        </td>
                        <td className="num-col num">{m.calendar_days}</td>
                        <td className="num-col">
                          <input
                            type="number"
                            min={0}
                            max={m.calendar_days}
                            step={1}
                            className="input num"
                            style={{ width: 90, minHeight: 34, marginInlineStart: 'auto', textAlign: 'center' }}
                            value={draft[m.month] ?? '0'}
                            onChange={(e) => setDraft((prev) => ({ ...prev, [m.month]: e.target.value }))}
                          />
                        </td>
                        <td className="num-col num">{workDays}</td>
                        <td className="num-col num">{formatNumber(workMins)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td>{lang === 'ar' ? 'الإجمالي' : 'Total'}</td>
                    <td className="num-col num">{months.reduce((s, m) => s + m.calendar_days, 0)}</td>
                    <td className="num-col num">{totalOff}</td>
                    <td className="num-col num">{totalWorkDays}</td>
                    <td className="num-col num">{formatNumber(totalMins)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="mobile-cards" style={{ padding: 12 }}>
              {months.map((m) => {
                const val = Number(draft[m.month] ?? 0);
                const workDays = Math.max(0, m.calendar_days - val);
                return (
                  <div key={m.month} className="mobile-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{lang === 'ar' ? m.month_name_ar : ENGLISH_MONTHS[m.month - 1]}</strong>
                      <span className="field-hint num">{workDays} / {m.calendar_days} {tr('workingDays')}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                      <label className="field-label">{tr('daysOffCol')}</label>
                      <input
                        type="number"
                        min={0}
                        max={m.calendar_days}
                        className="input num"
                        style={{ width: 100, textAlign: 'center' }}
                        value={draft[m.month] ?? '0'}
                        onChange={(e) => setDraft((prev) => ({ ...prev, [m.month]: e.target.value }))}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </>
  );
}
