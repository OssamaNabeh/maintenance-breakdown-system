import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Power, RotateCw, X } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../app/AppContext';
import { formatNumber } from '../i18n/translations';

interface Technician {
  id: number;
  name: string;
  plant_id: number | null;
  plant_name: string | null;
  party_type: 'person' | 'department' | 'external_company';
  is_active: boolean;
  breakdown_count: number;
}

interface RefItem {
  id: number;
  name: string;
}

export function TechniciansPage() {
  const { lang, tr, notify } = useApp();
  const [items, setItems] = useState<Technician[]>([]);
  const [plants, setPlants] = useState<RefItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('true');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Technician | null>(null);
  const [form, setForm] = useState<{ name: string; plant_id: string; party_type: Technician['party_type'] }>({
    name: '',
    plant_id: '',
    party_type: 'person',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ is_active: statusFilter });
      if (q.trim()) params.set('q', q.trim());
      const res = await api.get<{ data: Technician[] }>(`/technicians?${params.toString()}`);
      setItems(res.data);
    } finally {
      setLoading(false);
    }
  }, [q, statusFilter]);

  useEffect(() => {
    api.get<{ data: RefItem[] }>('/plants?is_active=true').then((r) => setPlants(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [load]);

  const openAdd = () => {
    setEditing(null);
    setForm({ name: '', plant_id: '', party_type: 'person' });
    setDrawerOpen(true);
  };

  const openEdit = (t: Technician) => {
    setEditing(t);
    setForm({ name: t.name, plant_id: t.plant_id ? String(t.plant_id) : '', party_type: t.party_type });
    setDrawerOpen(true);
  };

  const saveForm = async () => {
    try {
      const payload = {
        name: form.name.trim(),
        plant_id: form.plant_id ? Number(form.plant_id) : null,
        party_type: form.party_type,
      };
      if (editing) {
        await api.patch(`/technicians/${editing.id}`, payload);
        notify(lang === 'ar' ? 'تم تحديث البيانات.' : 'Technician updated.');
      } else {
        await api.post('/technicians', payload);
        notify(lang === 'ar' ? `تمت إضافة "${payload.name}".` : `"${payload.name}" added.`);
      }
      setDrawerOpen(false);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save', 'error');
    }
  };

  const toggleActive = async (item: Technician) => {
    try {
      if (item.is_active) {
        await api.post(`/technicians/${item.id}/deactivate`);
        notify(lang === 'ar' ? `تم إيقاف "${item.name}". السجل محفوظ.` : `"${item.name}" deactivated.`);
      } else {
        await api.post(`/technicians/${item.id}/reactivate`);
        notify(lang === 'ar' ? `تمت إعادة تفعيل "${item.name}".` : `"${item.name}" reactivated.`);
      }
      load();
    } catch {
      notify('Operation failed', 'error');
    }
  };

  const partyLabel = (pt: Technician['party_type']) => {
    if (pt === 'department') return lang === 'ar' ? 'قسم / ورشة' : 'Department';
    if (pt === 'external_company') return lang === 'ar' ? 'جهة خارجية' : 'External';
    return lang === 'ar' ? 'فني' : 'Person';
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{tr('navTechnicians')}</h1>
          <p className="page-subtitle num">{formatNumber(items.length)}</p>
        </div>
        <button className="btn btn-primary" onClick={openAdd}>
          <Plus size={16} />
          <span>{lang === 'ar' ? 'إضافة فني' : 'Add Technician'}</span>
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
        ) : items.length === 0 ? (
          <div className="empty-state">{tr('noData')}</div>
        ) : (
          <>
            <div className="table-wrap desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{lang === 'ar' ? 'الاسم' : 'Name'}</th>
                    <th>{tr('plant')}</th>
                    <th>{lang === 'ar' ? 'النوع' : 'Type'}</th>
                    <th className="num-col">{tr('totalBreakdowns')}</th>
                    <th>{tr('status')}</th>
                    <th>{tr('actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td style={{ fontWeight: 600 }} dir="auto">{item.name}</td>
                      <td>{item.plant_name || '–'}</td>
                      <td><span className="chip chip-neutral">{partyLabel(item.party_type)}</span></td>
                      <td className="num-col num">{formatNumber(item.breakdown_count)}</td>
                      <td>
                        <span className={`chip ${item.is_active ? 'chip-success' : 'chip-neutral'}`}>
                          {item.is_active ? tr('active') : tr('inactive')}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button className="icon-btn" onClick={() => openEdit(item)} title={tr('edit')}>
                            <Pencil size={15} />
                          </button>
                          <button
                            className="icon-btn"
                            style={{ color: item.is_active ? 'var(--danger-600)' : 'var(--success-600)' }}
                            onClick={() => toggleActive(item)}
                            title={item.is_active ? tr('deactivate') : tr('reactivate')}
                          >
                            {item.is_active ? <Power size={15} /> : <RotateCw size={15} />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards" style={{ padding: 12 }}>
              {items.map((item) => (
                <div key={item.id} className="mobile-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong dir="auto">{item.name}</strong>
                    <span className={`chip ${item.is_active ? 'chip-success' : 'chip-neutral'}`}>
                      {item.is_active ? tr('active') : tr('inactive')}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {partyLabel(item.party_type)} · {item.plant_name || '–'}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="field-hint num">{item.breakdown_count} {tr('breakdownsCount')}</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => openEdit(item)}>{tr('edit')}</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => toggleActive(item)}>
                        {item.is_active ? tr('deactivate') : tr('reactivate')}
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
                {editing ? (lang === 'ar' ? 'تعديل فني' : 'Edit Technician') : (lang === 'ar' ? 'إضافة فني' : 'Add Technician')}
              </h2>
              <button className="icon-btn" onClick={() => setDrawerOpen(false)}><X size={20} /></button>
            </div>
            <div className="drawer-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <label className="field-label">{lang === 'ar' ? 'الاسم' : 'Name'} <span className="req">*</span></label>
                <input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="field">
                <label className="field-label">{tr('plant')}</label>
                <select className="select" value={form.plant_id} onChange={(e) => setForm({ ...form, plant_id: e.target.value })}>
                  <option value="">{lang === 'ar' ? '— اختياري —' : '— Optional —'}</option>
                  {plants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="field-label">{lang === 'ar' ? 'نوع الجهة' : 'Party Type'}</label>
                <select
                  className="select"
                  value={form.party_type}
                  onChange={(e) => setForm({ ...form, party_type: e.target.value as Technician['party_type'] })}
                >
                  <option value="person">{lang === 'ar' ? 'فني / شخص' : 'Person'}</option>
                  <option value="department">{lang === 'ar' ? 'قسم / ورشة' : 'Department / Workshop'}</option>
                  <option value="external_company">{lang === 'ar' ? 'جهة خارجية' : 'External Company'}</option>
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
