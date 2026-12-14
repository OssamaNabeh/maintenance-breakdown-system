import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Power, RotateCw, X } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../app/AppContext';
import { formatNumber } from '../i18n/translations';

interface Machine {
  id: number;
  name: string;
  machine_number: string | null;
  plant_id: number | null;
  department_id: number | null;
  machine_type_id: number | null;
  plant_name: string | null;
  department_name: string | null;
  machine_type_name: string | null;
  is_active: boolean;
  breakdown_count: number;
}

interface RefItem {
  id: number;
  name: string;
}

export function MachinesPage() {
  const { lang, tr, notify } = useApp();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [plants, setPlants] = useState<RefItem[]>([]);
  const [depts, setDepts] = useState<RefItem[]>([]);
  const [types, setTypes] = useState<RefItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [plantFilter, setPlantFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('true');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Machine | null>(null);
  const [form, setForm] = useState({ name: '', machine_number: '', plant_id: '', department_id: '', machine_type_id: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ is_active: statusFilter });
      if (q.trim()) params.set('q', q.trim());
      if (plantFilter) params.set('plant_id', plantFilter);
      const res = await api.get<{ data: Machine[] }>(`/machines?${params.toString()}`);
      setMachines(res.data);
    } finally {
      setLoading(false);
    }
  }, [q, plantFilter, statusFilter]);

  useEffect(() => {
    Promise.all([
      api.get<{ data: RefItem[] }>('/plants?is_active=true'),
      api.get<{ data: RefItem[] }>('/departments?is_active=true'),
      api.get<{ data: RefItem[] }>('/machine-types?is_active=true'),
    ]).then(([p, d, t]) => {
      setPlants(p.data);
      setDepts(d.data);
      setTypes(t.data);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [load]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      machine_number: '',
      plant_id: String(plants[0]?.id || ''),
      department_id: String(depts[0]?.id || ''),
      machine_type_id: String(types[0]?.id || ''),
    });
    setDrawerOpen(true);
  };

  const openEdit = (m: Machine) => {
    setEditing(m);
    setForm({
      name: m.name,
      machine_number: m.machine_number || '',
      plant_id: m.plant_id ? String(m.plant_id) : '',
      department_id: m.department_id ? String(m.department_id) : '',
      machine_type_id: m.machine_type_id ? String(m.machine_type_id) : '',
    });
    setDrawerOpen(true);
  };

  const saveForm = async () => {
    try {
      const payload = {
        name: form.name.trim(),
        machine_number: form.machine_number.trim() || null,
        plant_id: form.plant_id ? Number(form.plant_id) : null,
        department_id: form.department_id ? Number(form.department_id) : null,
        machine_type_id: form.machine_type_id ? Number(form.machine_type_id) : null,
      };
      if (editing) {
        await api.patch(`/machines/${editing.id}`, payload);
        notify(lang === 'ar' ? 'تم تحديث بيانات المعدة.' : 'Machine updated.');
      } else {
        await api.post('/machines', payload);
        notify(lang === 'ar' ? `تمت إضافة المعدة "${payload.name}".` : `Machine "${payload.name}" added.`);
      }
      setDrawerOpen(false);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save', 'error');
    }
  };

  const toggleActive = async (m: Machine) => {
    try {
      if (m.is_active) {
        await api.post(`/machines/${m.id}/deactivate`);
        notify(lang === 'ar' ? `تم إيقاف "${m.name}". السجل محفوظ.` : `"${m.name}" deactivated. History kept.`);
      } else {
        await api.post(`/machines/${m.id}/reactivate`);
        notify(lang === 'ar' ? `تمت إعادة تفعيل "${m.name}".` : `"${m.name}" reactivated.`);
      }
      load();
    } catch {
      notify('Operation failed', 'error');
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{tr('navMachines')}</h1>
          <p className="page-subtitle num">{formatNumber(machines.length)} {tr('machine')}</p>
        </div>
        <button className="btn btn-primary" onClick={openAdd}>
          <Plus size={16} />
          <span>{lang === 'ar' ? 'إضافة معدة' : 'Add Machine'}</span>
        </button>
      </div>

      <div className="filter-bar">
        <input
          className="input"
          style={{ flex: '1 1 200px', maxWidth: 280 }}
          placeholder={tr('search')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select className="select" style={{ width: 'auto' }} value={plantFilter} onChange={(e) => setPlantFilter(e.target.value)}>
          <option value="">{tr('plant')}: {tr('all')}</option>
          {plants.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <select className="select" style={{ width: 'auto' }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="true">{tr('active')}</option>
          <option value="false">{tr('inactive')}</option>
          <option value="all">{tr('all')}</option>
        </select>
      </div>

      <div className="card">
        {loading ? (
          <div className="card-body" style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
            {tr('loading')}
          </div>
        ) : machines.length === 0 ? (
          <div className="empty-state">{tr('noData')}</div>
        ) : (
          <>
            <div className="table-wrap desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{tr('machine')}</th>
                    <th>{tr('plant')}</th>
                    <th>{tr('department')}</th>
                    <th>{tr('machineType')}</th>
                    <th className="num-col">{tr('totalBreakdowns')}</th>
                    <th>{tr('status')}</th>
                    <th>{tr('actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {machines.map((m) => (
                    <tr key={m.id}>
                      <td style={{ fontWeight: 600 }} dir="auto">
                        {m.name}
                        {m.machine_number && <span className="field-hint num" style={{ marginInlineStart: 8 }}>({m.machine_number})</span>}
                      </td>
                      <td>{m.plant_name || '–'}</td>
                      <td>{m.department_name || '–'}</td>
                      <td>{m.machine_type_name || '–'}</td>
                      <td className="num-col num">{formatNumber(m.breakdown_count)}</td>
                      <td>
                        <span className={`chip ${m.is_active ? 'chip-success' : 'chip-neutral'}`}>
                          {m.is_active ? tr('active') : tr('inactive')}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button className="icon-btn" onClick={() => openEdit(m)} title={tr('edit')}>
                            <Pencil size={15} />
                          </button>
                          <button
                            className="icon-btn"
                            style={{ color: m.is_active ? 'var(--danger-600)' : 'var(--success-600)' }}
                            onClick={() => toggleActive(m)}
                            title={m.is_active ? tr('deactivate') : tr('reactivate')}
                          >
                            {m.is_active ? <Power size={15} /> : <RotateCw size={15} />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards" style={{ padding: 12 }}>
              {machines.map((m) => (
                <div key={m.id} className="mobile-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong dir="auto">{m.name}</strong>
                    <span className={`chip ${m.is_active ? 'chip-success' : 'chip-neutral'}`}>
                      {m.is_active ? tr('active') : tr('inactive')}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {m.plant_name || '–'} · {m.machine_type_name || '–'}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="field-hint num">{m.breakdown_count} {tr('breakdownsCount')}</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => openEdit(m)}>{tr('edit')}</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => toggleActive(m)}>
                        {m.is_active ? tr('deactivate') : tr('reactivate')}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {drawerOpen && (
        <div className="drawer-overlay" onClick={() => setDrawerOpen(false)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <h2 className="card-title">
                {editing ? (lang === 'ar' ? 'تعديل معدة' : 'Edit Machine') : (lang === 'ar' ? 'إضافة معدة' : 'Add Machine')}
              </h2>
              <button className="icon-btn" onClick={() => setDrawerOpen(false)}><X size={20} /></button>
            </div>
            <div className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <label className="field-label">{lang === 'ar' ? 'اسم المعدة' : 'Machine Name'} <span className="req">*</span></label>
                <input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="field">
                <label className="field-label">{lang === 'ar' ? 'كود / رقم المعدة (اختياري)' : 'Machine Number (optional)'}</label>
                <input className="input" value={form.machine_number} onChange={(e) => setForm({ ...form, machine_number: e.target.value })} />
              </div>
              <div className="field">
                <label className="field-label">{tr('plant')} <span className="req">*</span></label>
                <select className="select" value={form.plant_id} onChange={(e) => setForm({ ...form, plant_id: e.target.value })}>
                  <option value="">—</option>
                  {plants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="field-label">{tr('department')} <span className="req">*</span></label>
                <select className="select" value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })}>
                  <option value="">—</option>
                  {depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="field-label">{tr('machineType')} <span className="req">*</span></label>
                <select className="select" value={form.machine_type_id} onChange={(e) => setForm({ ...form, machine_type_id: e.target.value })}>
                  <option value="">—</option>
                  {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
            </div>
            <div className="drawer-footer">
              <button className="btn btn-secondary" onClick={() => setDrawerOpen(false)}>{tr('cancel')}</button>
              <button className="btn btn-primary" onClick={saveForm}>{tr('save')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
