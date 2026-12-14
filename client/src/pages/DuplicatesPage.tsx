import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Repeat, Save } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../app/AppContext';
import { formatDurationParts, formatNumber } from '../i18n/translations';

interface DuplicateGroup {
  unique_key: string;
  occurrences: number;
  total_duration: number;
  machine_name: string;
  machine_type_name: string;
  sample_description: string;
  root_cause_action_plan: string;
  records: Array<{
    id: number;
    breakdown_date: string;
    duration_minutes: number;
    classification: string;
    description: string;
    solution: string;
    technician_name: string;
    plant_name: string;
  }>;
}

export function DuplicatesPage() {
  const { lang, tr, notify } = useApp();
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [summary, setSummary] = useState({ repeated_faults: 0, total_records: 0 });
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  const load = async (q = '') => {
    setLoading(true);
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await api.get<{ summary: { repeated_faults: number; total_records: number }; groups: DuplicateGroup[] }>(
        `/analysis/duplicates${qs}`
      );
      setSummary(res.summary);
      setGroups(res.groups);
      const nextNotes: Record<string, string> = {};
      res.groups.forEach((g) => {
        nextNotes[g.unique_key] = g.root_cause_action_plan || '';
      });
      setNotes(nextNotes);
      if (res.groups.length > 0 && res.groups.length <= 3) {
        setExpanded({ [res.groups[0].unique_key]: true });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => load(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const saveNote = async (uniqueKey: string) => {
    try {
      await api.put('/analysis/duplicates/note', {
        unique_key: uniqueKey,
        root_cause_action_plan: notes[uniqueKey] ?? '',
      });
      notify(lang === 'ar' ? 'تم حفظ السبب الجذري وخطة العمل.' : 'Root cause & action plan saved.');
    } catch {
      notify(lang === 'ar' ? 'تعذر حفظ الملاحظة.' : 'Failed to save note.', 'error');
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{tr('navDuplicates')}</h1>
          <p className="page-subtitle">
            {lang === 'ar'
              ? 'الأعطال التي تكررت على نفس المعدة بنفس الوصف (مع توحيد المسافات والكتابة العربية).'
              : 'Faults recorded more than once for the same machine and normalized description.'}
          </p>
        </div>
      </div>

      <div className="filter-bar">
        <input
          className="input"
          style={{ maxWidth: 340 }}
          placeholder={tr('search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <span className="field-hint num" style={{ marginInlineStart: 'auto' }}>
          {formatNumber(summary.repeated_faults)} {lang === 'ar' ? 'عطل متكرر' : 'repeated faults'} ·{' '}
          {formatNumber(summary.total_records)} {lang === 'ar' ? 'سجل' : 'records'}
        </span>
      </div>

      {loading ? (
        <div className="card card-body" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
          {tr('loading')}
        </div>
      ) : groups.length === 0 ? (
        <div className="card empty-state">
          <Repeat size={36} strokeWidth={1.5} />
          <p style={{ margin: 0 }}>
            {lang === 'ar' ? 'لا توجد أعطال متكررة مطابقة للبحث.' : 'No repeated breakdowns found.'}
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {groups.map((g) => {
            const isOpen = Boolean(expanded[g.unique_key]);
            return (
              <div key={g.unique_key} className="card">
                <button
                  onClick={() => setExpanded((prev) => ({ ...prev, [g.unique_key]: !prev[g.unique_key] }))}
                  style={{
                    width: '100%',
                    border: 'none',
                    background: 'transparent',
                    padding: '14px 18px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    cursor: 'pointer',
                    textAlign: 'start',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="chip chip-neutral">{g.machine_type_name}</span>
                      <strong dir="auto">{g.machine_name}</strong>
                      <span className="chip chip-warning num">
                        <Repeat size={12} /> ×{g.occurrences}
                      </span>
                      <span className="field-hint num">
                        ({formatDurationParts(g.total_duration, lang).primary})
                      </span>
                    </div>
                    <div style={{ color: 'var(--text-muted)', fontSize: 13 }} dir="auto">
                      {g.sample_description}
                    </div>
                  </div>
                  {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </button>

                {isOpen && (
                  <div style={{ borderTop: '1px solid var(--border)' }}>
                    <div className="table-wrap desktop-table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>{tr('date')}</th>
                            <th>{tr('plant')}</th>
                            <th>{tr('technician')}</th>
                            <th>{tr('status')}</th>
                            <th className="num-col">{tr('duration')}</th>
                            <th>{tr('solution')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.records.map((r) => (
                            <tr key={r.id}>
                              <td className="num">{r.breakdown_date}</td>
                              <td>{r.plant_name}</td>
                              <td>{r.technician_name}</td>
                              <td>
                                <span className={`chip ${r.classification === 'Major' ? 'chip-major' : 'chip-minor'}`}>
                                  {r.classification}
                                </span>
                              </td>
                              <td className="num-col num">{formatDurationParts(r.duration_minutes, lang).primary}</td>
                              <td dir="auto">{r.solution || '–'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="mobile-cards" style={{ padding: 12 }}>
                      {g.records.map((r) => (
                        <div key={r.id} className="mobile-card">
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span className="num" style={{ fontWeight: 600 }}>{r.breakdown_date}</span>
                            <span className={`chip ${r.classification === 'Major' ? 'chip-major' : 'chip-minor'}`}>
                              {r.classification} · {formatDurationParts(r.duration_minutes, lang).primary}
                            </span>
                          </div>
                          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                            {r.plant_name} · {r.technician_name}
                          </div>
                          {r.solution && <div style={{ fontSize: 13 }} dir="auto">{r.solution}</div>}
                        </div>
                      ))}
                    </div>

                    <div className="card-body" style={{ background: 'var(--bg-app)', borderTop: '1px solid var(--border)' }}>
                      <label className="field-label" style={{ display: 'block', marginBottom: 6 }}>
                        {tr('rootCauseLabel')}
                      </label>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                        <textarea
                          className="textarea"
                          style={{ flex: 1, minHeight: 68 }}
                          value={notes[g.unique_key] ?? ''}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [g.unique_key]: e.target.value }))}
                          placeholder={lang === 'ar' ? 'اكتب السبب الجذري والإجراء الوقائي...' : 'Write root cause and preventive action...'}
                        />
                        <button className="btn btn-primary btn-sm" onClick={() => saveNote(g.unique_key)}>
                          <Save size={15} />
                          <span>{tr('saveNote')}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
