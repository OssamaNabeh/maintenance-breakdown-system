import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArchiveX, Check, Eye, Plus, Repeat, RotateCcw, Save, X } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../app/AppContext';
import { formatDurationParts, formatNumber } from '../i18n/translations';

interface BreakdownItem {
  id: number;
  machine_id: number;
  machine_name: string;
  machine_is_active: boolean;
  plant_name: string;
  department_name: string;
  machine_type_name: string;
  technician_name: string;
  technician_is_active: boolean;
  breakdown_date: string;
  start_at: string | null;
  end_at: string | null;
  duration_minutes: number;
  classification: 'Major' | 'Minor';
  description: string;
  solution: string;
  production_effect: boolean;
  production_effect_minutes: number;
  unique_key: string;
  repeat_count: number;
  status: 'active' | 'removed';
  removed_reason: string | null;
  source: string;
}

interface RefOption {
  id: number;
  name: string;
}

export function BreakdownsPage() {
  const { lang, tr, notify } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [items, setItems] = useState<BreakdownItem[]>([]);
  const [meta, setMeta] = useState({ total: 0, major_count: 0, production_count: 0, page: 1, limit: 25, total_pages: 1 });
  const [plants, setPlants] = useState<RefOption[]>([]);
  const [types, setTypes] = useState<RefOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState(searchParams.get('q') || '');
  const [from, setFrom] = useState(searchParams.get('from') || '');
  const [to, setTo] = useState(searchParams.get('to') || '');
  const [plantId, setPlantId] = useState(searchParams.get('plant_id') || '');
  const [typeId, setTypeId] = useState(searchParams.get('machine_type_id') || '');
  const [classification, setClassification] = useState(searchParams.get('classification') || '');
  const [pendingSolution, setPendingSolution] = useState(searchParams.get('pending_solution') === 'true');
  const [repeatedOnly, setRepeatedOnly] = useState(searchParams.get('repeated_only') === 'true');
  const [status, setStatus] = useState(searchParams.get('status') || 'active');
  const [page, setPage] = useState(Number(searchParams.get('page')) || 1);

  const [selected, setSelected] = useState<BreakdownItem | null>(null);
  const [editSolution, setEditSolution] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<BreakdownItem | null>(null);
  const [removeReason, setRemoveReason] = useState('');

  useEffect(() => {
    Promise.all([
      api.get<{ data: RefOption[] }>('/plants?is_active=all'),
      api.get<{ data: RefOption[] }>('/machine-types?is_active=all'),
    ]).then(([pRes, tRes]) => {
      setPlants(pRes.data);
      setTypes(tRes.data);
    }).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (plantId) params.set('plant_id', plantId);
      if (typeId) params.set('machine_type_id', typeId);
      if (classification) params.set('classification', classification);
      if (pendingSolution) params.set('pending_solution', 'true');
      if (repeatedOnly) params.set('repeated_only', 'true');
      if (status) params.set('status', status);
      const machineId = searchParams.get('machine_id');
      const techId = searchParams.get('technician_id');
      const deptId = searchParams.get('department_id');
      const prodEffect = searchParams.get('production_effect');
      if (machineId) params.set('machine_id', machineId);
      if (techId) params.set('technician_id', techId);
      if (deptId) params.set('department_id', deptId);
      if (prodEffect === 'true' || prodEffect === 'false') params.set('production_effect', prodEffect);
      params.set('page', String(page));
      params.set('limit', '25');

      const res = await api.get<{ data: BreakdownItem[]; meta: typeof meta }>(`/breakdowns?${params.toString()}`);
      setItems(res.data);
      setMeta(res.meta);
    } finally {
      setLoading(false);
    }
  }, [q, from, to, plantId, typeId, classification, pendingSolution, repeatedOnly, status, page, searchParams]);

  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [load]);

  const resetFilters = () => {
    setQ('');
    setFrom('');
    setTo('');
    setPlantId('');
    setTypeId('');
    setClassification('');
    setPendingSolution(false);
    setRepeatedOnly(false);
    setStatus('active');
    setPage(1);
    setSearchParams({});
  };

  const openDrawer = (item: BreakdownItem) => {
    setSelected(item);
    setEditSolution(item.solution || '');
  };

  const saveSolution = async () => {
    if (!selected) return;
    setSavingEdit(true);
    try {
      const res = await api.patch<{ data: BreakdownItem }>(`/breakdowns/${selected.id}`, {
        solution: editSolution,
      });
      setSelected(res.data);
      notify(lang === 'ar' ? 'تم تحديث الحل بنجاح.' : 'Solution updated.');
      load();
    } catch {
      notify(lang === 'ar' ? 'تعذر حفظ التعديل.' : 'Failed to update.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget) return;
    try {
      await api.post(`/breakdowns/${removeTarget.id}/remove`, { reason: removeReason });
      notify(lang === 'ar' ? 'تمت إزالة العطل من القائمة (محفوظ في السجل).' : 'Breakdown removed from active list.');
      setRemoveTarget(null);
      setRemoveReason('');
      setSelected(null);
      load();
    } catch {
      notify(lang === 'ar' ? 'تعذر إزالة العطل.' : 'Failed to remove breakdown.', 'error');
    }
  };

  const handleRestore = async (item: BreakdownItem) => {
    try {
      await api.post(`/breakdowns/${item.id}/restore`);
      notify(lang === 'ar' ? 'تم استرجاع العطل بنجاح.' : 'Breakdown restored.');
      setSelected(null);
      load();
    } catch {
      notify(lang === 'ar' ? 'تعذر استرجاع العطل.' : 'Failed to restore.', 'error');
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{tr('navBreakdowns')}</h1>
          <p className="page-subtitle num">
            {formatNumber(meta.total)} {tr('breakdownsCount')} · {formatNumber(meta.major_count)} Major ·{' '}
            {formatNumber(meta.production_count)} {tr('prodEffectYes')}
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => navigate('/breakdowns/new')}>
          <Plus size={16} />
          <span>{tr('addBreakdown')}</span>
        </button>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <input
          className="input"
          style={{ flex: '1 1 200px', maxWidth: 260 }}
          placeholder={tr('search')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <input
          type="date"
          className="input"
          style={{ width: 'auto' }}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            setPage(1);
          }}
          aria-label="From date"
        />
        <input
          type="date"
          className="input"
          style={{ width: 'auto' }}
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setPage(1);
          }}
          aria-label="To date"
        />
        <select
          className="select"
          style={{ width: 'auto' }}
          value={plantId}
          onChange={(e) => {
            setPlantId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{tr('plant')}: {tr('all')}</option>
          {plants.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <select
          className="select"
          style={{ width: 'auto' }}
          value={typeId}
          onChange={(e) => {
            setTypeId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{tr('machineType')}: {tr('all')}</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        <select
          className="select"
          style={{ width: 'auto' }}
          value={classification}
          onChange={(e) => {
            setClassification(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{tr('all')}</option>
          <option value="Major">Major</option>
          <option value="Minor">Minor</option>
        </select>
        <select
          className="select"
          style={{ width: 'auto' }}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="active">{tr('active')}</option>
          <option value="removed">{tr('removed')}</option>
          <option value="all">{tr('all')}</option>
        </select>

        <button
          className={`btn btn-sm ${pendingSolution ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => {
            setPendingSolution((v) => !v);
            setPage(1);
          }}
        >
          {pendingSolution && <Check size={14} />}
          <span>{tr('pendingSolution')}</span>
        </button>

        <button
          className={`btn btn-sm ${repeatedOnly ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => {
            setRepeatedOnly((v) => !v);
            setPage(1);
          }}
        >
          <Repeat size={14} />
          <span>{tr('repeatedOnly')}</span>
        </button>

        <button className="btn btn-ghost btn-sm" onClick={resetFilters}>
          {tr('reset')}
        </button>
      </div>

      {/* Table / Cards */}
      <div className="card">
        {loading ? (
          <div className="card-body" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
            {tr('loading')}
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <p style={{ margin: 0 }}>{tr('noData')}</p>
            <button className="btn btn-secondary btn-sm" onClick={resetFilters}>
              {tr('reset')}
            </button>
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{tr('date')}</th>
                    <th>{tr('machine')}</th>
                    <th>{tr('plant')}</th>
                    <th>{tr('technician')}</th>
                    <th>{tr('status')}</th>
                    <th className="num-col">{tr('duration')}</th>
                    <th>{tr('prodEffect')}</th>
                    <th>{tr('description')}</th>
                    <th>{tr('actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} className="clickable" onClick={() => openDrawer(item)}>
                      <td className="num" style={{ whiteSpace: 'nowrap' }}>{item.breakdown_date}</td>
                      <td style={{ fontWeight: 600 }}>
                        <span dir="auto">{item.machine_name}</span>
                        {!item.machine_is_active && (
                          <span className="chip chip-neutral" style={{ marginInlineStart: 6, height: 18, fontSize: 10 }}>
                            {tr('inactive')}
                          </span>
                        )}
                      </td>
                      <td>{item.plant_name}</td>
                      <td>{item.technician_name}</td>
                      <td>
                        <span className={`chip ${item.classification === 'Major' ? 'chip-major' : 'chip-minor'}`}>
                          {item.classification}
                        </span>
                      </td>
                      <td className="num-col num" title={formatDurationParts(item.duration_minutes, lang).secondary}>
                        {formatDurationParts(item.duration_minutes, lang).primary}
                      </td>
                      <td>
                        {item.production_effect ? (
                          <span className="chip chip-warning">{tr('yes')}</span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>–</span>
                        )}
                      </td>
                      <td style={{ maxWidth: 260 }}>
                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} dir="auto">
                          {item.description}
                        </div>
                        {item.repeat_count > 1 && (
                          <span className="chip chip-warning num" style={{ marginTop: 4, height: 20, fontSize: 11 }}>
                            <Repeat size={11} /> ×{item.repeat_count}
                          </span>
                        )}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button className="icon-btn" onClick={() => openDrawer(item)} aria-label="View">
                            <Eye size={16} />
                          </button>
                          {item.status === 'active' ? (
                            <button
                              className="icon-btn"
                              style={{ color: 'var(--danger-600)' }}
                              onClick={() => setRemoveTarget(item)}
                              aria-label={tr('remove')}
                            >
                              <ArchiveX size={16} />
                            </button>
                          ) : (
                            <button
                              className="icon-btn"
                              style={{ color: 'var(--success-600)' }}
                              onClick={() => handleRestore(item)}
                              aria-label={tr('restore')}
                            >
                              <RotateCcw size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="mobile-cards" style={{ padding: 12 }}>
              {items.map((item) => (
                <div key={item.id} className="mobile-card" onClick={() => openDrawer(item)}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className="num" style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.breakdown_date}</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <span className={`chip ${item.classification === 'Major' ? 'chip-major' : 'chip-minor'}`}>
                        {item.classification}
                      </span>
                      <span className="chip chip-neutral num">
                        {formatDurationParts(item.duration_minutes, lang).primary}
                      </span>
                    </div>
                  </div>
                  <strong dir="auto">{item.machine_name}</strong>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {item.plant_name} · {item.technician_name}
                  </div>
                  <div style={{ fontSize: 13 }} dir="auto">{item.description}</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {item.production_effect && <span className="chip chip-warning">{tr('prodEffectYes')}</span>}
                    {item.repeat_count > 1 && (
                      <span className="chip chip-warning num">
                        <Repeat size={11} /> ×{item.repeat_count}
                      </span>
                    )}
                    {!item.solution?.trim() && <span className="chip chip-neutral">{tr('pendingSolution')}</span>}
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination */}
            {meta.total_pages > 1 && (
              <div className="card-header" style={{ borderTop: '1px solid var(--border)', borderBottom: 'none' }}>
                <span className="field-hint num">
                  {page} / {meta.total_pages} ({formatNumber(meta.total)})
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    {lang === 'ar' ? 'السابق' : 'Prev'}
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={page >= meta.total_pages}
                    onClick={() => setPage((p) => Math.min(meta.total_pages, p + 1))}
                  >
                    {lang === 'ar' ? 'التالي' : 'Next'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Detail / Edit Solution Drawer */}
      {selected && (
        <div className="drawer-overlay" onClick={() => setSelected(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <div>
                <h2 className="card-title" dir="auto">{selected.machine_name}</h2>
                <span className="field-hint num">#{selected.id} · {selected.breakdown_date}</span>
              </div>
              <button className="icon-btn" onClick={() => setSelected(null)} aria-label={tr('close')}>
                <X size={20} />
              </button>
            </div>
            <div className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className={`chip ${selected.classification === 'Major' ? 'chip-major' : 'chip-minor'}`}>
                  {selected.classification}
                </span>
                <span className="chip chip-neutral num">
                  {formatDurationParts(selected.duration_minutes, lang).primary}
                  {formatDurationParts(selected.duration_minutes, lang).secondary
                    ? ` (${formatDurationParts(selected.duration_minutes, lang).secondary})`
                    : ''}
                </span>
                {selected.production_effect && (
                  <span className="chip chip-warning num">
                    {tr('prodEffectYes')}: {selected.production_effect_minutes} {tr('minUnit')}
                  </span>
                )}
                {selected.repeat_count > 1 && (
                  <span className="chip chip-warning num">
                    <Repeat size={12} /> ×{selected.repeat_count}
                  </span>
                )}
              </div>

              <div className="form-grid-2" style={{ fontSize: 13 }}>
                <div>
                  <div className="field-hint">{tr('plant')}</div>
                  <strong>{selected.plant_name}</strong>
                </div>
                <div>
                  <div className="field-hint">{tr('department')}</div>
                  <strong>{selected.department_name}</strong>
                </div>
                <div>
                  <div className="field-hint">{tr('machineType')}</div>
                  <strong>{selected.machine_type_name}</strong>
                </div>
                <div>
                  <div className="field-hint">{tr('technician')}</div>
                  <strong>{selected.technician_name}</strong>
                </div>
                <div>
                  <div className="field-hint">{tr('from')}</div>
                  <div className="num">{selected.start_at ? selected.start_at.replace('T', ' ').slice(0, 16) : (lang === 'ar' ? 'مستورد من Excel' : 'Imported')}</div>
                </div>
                <div>
                  <div className="field-hint">{tr('to')}</div>
                  <div className="num">{selected.end_at ? selected.end_at.replace('T', ' ').slice(0, 16) : '–'}</div>
                </div>
              </div>

              <div className="field">
                <span className="field-label">{tr('description')}</span>
                <div
                  dir="auto"
                  style={{
                    background: 'var(--bg-app)',
                    padding: 12,
                    borderRadius: 6,
                    whiteSpace: 'pre-wrap',
                    fontSize: 13,
                  }}
                >
                  {selected.description}
                </div>
              </div>

              <div className="field">
                <label className="field-label">{tr('solution')}</label>
                <textarea
                  className="textarea"
                  value={editSolution}
                  onChange={(e) => setEditSolution(e.target.value)}
                  placeholder={lang === 'ar' ? 'اكتب الحل وقطع الغيار المستخدمة...' : 'Enter solution and spare parts...'}
                />
              </div>

              <div className="field">
                <span className="field-hint">{tr('uniqueKey')}</span>
                <code style={{ fontSize: 12, background: 'var(--bg-subtle)', padding: '6px 10px', borderRadius: 6 }} dir="auto">
                  {selected.unique_key}
                </code>
              </div>
            </div>

            <div className="drawer-footer">
              {selected.status === 'active' ? (
                <button className="btn btn-danger-ghost btn-sm" style={{ marginInlineEnd: 'auto' }} onClick={() => setRemoveTarget(selected)}>
                  <ArchiveX size={15} />
                  <span>{tr('remove')}</span>
                </button>
              ) : (
                <button className="btn btn-secondary btn-sm" style={{ marginInlineEnd: 'auto' }} onClick={() => handleRestore(selected)}>
                  <RotateCcw size={15} />
                  <span>{tr('restore')}</span>
                </button>
              )}
              <button className="btn btn-secondary" onClick={() => setSelected(null)}>
                {tr('close')}
              </button>
              <button className="btn btn-primary" disabled={savingEdit} onClick={saveSolution}>
                <Save size={15} />
                <span>{tr('save')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Soft-remove Confirmation Modal */}
      {removeTarget && (
        <div className="overlay" onClick={() => setRemoveTarget(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <h3 className="card-title">{lang === 'ar' ? 'إزالة العطل من القائمة؟' : 'Remove this breakdown?'}</h3>
              <button className="icon-btn" onClick={() => setRemoveTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                {lang === 'ar'
                  ? 'سيتم استبعاد العطل من التحليلات مع الاحتفاظ به في السجل (لا يوجد حذف نهائي).'
                  : 'It will be excluded from analysis while remaining in history (no permanent deletion).'}
              </p>
              <div className="field">
                <label className="field-label">{lang === 'ar' ? 'السبب (اختياري)' : 'Reason (optional)'}</label>
                <input
                  className="input"
                  value={removeReason}
                  onChange={(e) => setRemoveReason(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: إدخال مكرر بالخطأ' : 'e.g. Entered by mistake'}
                />
              </div>
            </div>
            <div className="drawer-footer">
              <button className="btn btn-secondary" onClick={() => setRemoveTarget(null)}>
                {tr('cancel')}
              </button>
              <button className="btn btn-danger" onClick={confirmRemove}>
                {tr('remove')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
