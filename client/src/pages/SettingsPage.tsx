import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus, Power, RotateCw, Save, Upload } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../app/AppContext';
import { formatNumber } from '../i18n/translations';

interface ListRow {
  id: number;
  name: string;
  is_active: boolean;
  machine_count: number;
  breakdown_count: number;
}

interface DryRunResult {
  sheet: string;
  counts: {
    breakdowns: number;
    plants: number;
    departments: number;
    machine_types: number;
    machines: number;
    technicians: number;
    days_off_entries: number;
  };
  issues: Array<{ row: number; type: string; message: string }>;
  total_issues: number;
}

export function SettingsPage() {
  const { lang, tr, settings, refreshSettings, notify } = useApp();
  const [tab, setTab] = useState<'rules' | 'lists' | 'import'>('rules');

  // Rules state
  const [threshold, setThreshold] = useState(String(settings.classification_threshold_minutes));
  const [boundary, setBoundary] = useState<'minor' | 'major'>(settings.classification_boundary_rule);
  const [hours, setHours] = useState(String(settings.hours_per_day));
  const [savingRules, setSavingRules] = useState(false);

  // Reference lists state
  const [listType, setListType] = useState<'plants' | 'departments' | 'machine-types'>('plants');
  const [listRows, setListRows] = useState<ListRow[]>([]);
  const [newName, setNewName] = useState('');

  // Excel import state
  const [file, setFile] = useState<File | null>(null);
  const [dryRun, setDryRun] = useState<DryRunResult | null>(null);
  const [importing, setImporting] = useState(false);
  const [importDone, setImportDone] = useState<DryRunResult['counts'] | null>(null);

  useEffect(() => {
    setThreshold(String(settings.classification_threshold_minutes));
    setBoundary(settings.classification_boundary_rule);
    setHours(String(settings.hours_per_day));
  }, [settings]);

  const loadList = async (type = listType) => {
    const res = await api.get<{ data: ListRow[] }>(`/${type}?is_active=all`);
    setListRows(res.data);
  };

  useEffect(() => {
    if (tab === 'lists') loadList(listType);
  }, [tab, listType]);

  const saveRules = async () => {
    setSavingRules(true);
    try {
      await api.put('/settings', {
        classification_threshold_minutes: Number(threshold),
        classification_boundary_rule: boundary,
        hours_per_day: Number(hours),
      });
      await refreshSettings();
      notify(lang === 'ar' ? 'تم حفظ الإعدادات بنجاح.' : 'Settings saved.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    } finally {
      setSavingRules(false);
    }
  };

  const addListItem = async () => {
    if (!newName.trim()) return;
    try {
      await api.post(`/${listType}`, { name: newName.trim() });
      setNewName('');
      notify(lang === 'ar' ? 'تمت الإضافة بنجاح.' : 'Added successfully.');
      loadList(listType);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to add', 'error');
    }
  };

  const toggleListItem = async (row: ListRow) => {
    await api.post(`/${listType}/${row.id}/${row.is_active ? 'deactivate' : 'reactivate'}`);
    loadList(listType);
  };

  const runDryImport = async (selectedFile: File) => {
    setFile(selectedFile);
    setImportDone(null);
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('mode', 'dry_run');
      const res = await api.post<DryRunResult>('/import/excel', fd);
      setDryRun(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to read Excel file', 'error');
      setDryRun(null);
    } finally {
      setImporting(false);
    }
  };

  const commitImport = async () => {
    if (!file) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('mode', 'commit');
      const res = await api.post<{ imported: DryRunResult['counts'] }>('/import/excel', fd);
      setImportDone(res.imported);
      setDryRun(null);
      notify(lang === 'ar' ? 'تم استيراد بيانات شيت الإكسيل بنجاح!' : 'Excel data imported successfully!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Import failed', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{tr('navSettings')}</h1>
          <p className="page-subtitle">
            {lang === 'ar'
              ? 'إدارة قواعد الحساب والقوائم المرجعية واستيراد شيت الإكسيل.'
              : 'Manage calculation rules, reference lists, and Excel import.'}
          </p>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab-btn ${tab === 'rules' ? 'active' : ''}`} onClick={() => setTab('rules')}>
          {tr('settingsRules')}
        </button>
        <button className={`tab-btn ${tab === 'lists' ? 'active' : ''}`} onClick={() => setTab('lists')}>
          {tr('settingsLists')}
        </button>
        <button className={`tab-btn ${tab === 'import' ? 'active' : ''}`} onClick={() => setTab('import')}>
          {tr('settingsImport')}
        </button>
      </div>

      {/* Tab 1: Rules */}
      {tab === 'rules' && (
        <div className="card" style={{ maxWidth: 620 }}>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="field">
              <label className="field-label">{tr('thresholdLabel')}</label>
              <input
                type="number"
                min={1}
                className="input num"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label">{tr('boundaryLabel')}</label>
              <select className="select" value={boundary} onChange={(e) => setBoundary(e.target.value as 'minor' | 'major')}>
                <option value="minor">Minor ({lang === 'ar' ? 'مطابق للإكسيل' : 'matches Excel'})</option>
                <option value="major">Major</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label">{tr('hoursPerDayLabel')}</label>
              <input
                type="number"
                min={1}
                max={24}
                className="input num"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </div>

            <div>
              <button className="btn btn-primary" disabled={savingRules} onClick={saveRules}>
                <Save size={16} />
                <span>{tr('save')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Reference Lists */}
      {tab === 'lists' && (
        <div className="card">
          <div className="card-header">
            <div className="segmented">
              <button className={listType === 'plants' ? 'active' : ''} onClick={() => setListType('plants')}>
                {tr('plant')}
              </button>
              <button className={listType === 'departments' ? 'active' : ''} onClick={() => setListType('departments')}>
                {tr('department')}
              </button>
              <button className={listType === 'machine-types' ? 'active' : ''} onClick={() => setListType('machine-types')}>
                {tr('machineType')}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                style={{ minHeight: 36, width: 220 }}
                placeholder={lang === 'ar' ? 'اسم جديد...' : 'New name...'}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addListItem()}
              />
              <button className="btn btn-primary btn-sm" style={{ height: 36 }} onClick={addListItem}>
                <Plus size={15} />
                <span>{lang === 'ar' ? 'إضافة' : 'Add'}</span>
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{lang === 'ar' ? 'الاسم' : 'Name'}</th>
                  <th className="num-col">{tr('navMachines')}</th>
                  <th className="num-col">{tr('totalBreakdowns')}</th>
                  <th>{tr('status')}</th>
                  <th>{tr('actions')}</th>
                </tr>
              </thead>
              <tbody>
                {listRows.map((row) => (
                  <tr key={row.id}>
                    <td style={{ fontWeight: 600 }} dir="auto">{row.name}</td>
                    <td className="num-col num">{formatNumber(row.machine_count)}</td>
                    <td className="num-col num">{formatNumber(row.breakdown_count)}</td>
                    <td>
                      <span className={`chip ${row.is_active ? 'chip-success' : 'chip-neutral'}`}>
                        {row.is_active ? tr('active') : tr('inactive')}
                      </span>
                    </td>
                    <td>
                      <button
                        className="icon-btn"
                        style={{ color: row.is_active ? 'var(--danger-600)' : 'var(--success-600)' }}
                        onClick={() => toggleListItem(row)}
                        title={row.is_active ? tr('deactivate') : tr('reactivate')}
                      >
                        {row.is_active ? <Power size={15} /> : <RotateCw size={15} />}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Excel Import */}
      {tab === 'import' && (
        <div className="card" style={{ maxWidth: 680 }}>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              {lang === 'ar'
                ? 'ارفع شيت الإكسيل (.xlsx) لاستيراد السجلات التاريخية والمصانع والمعدات والفنيين وأيام الإجازات تلقائياً مع فحص مسبق (Dry-run) قبل الحفظ.'
                : 'Upload your .xlsx workbook to import historical breakdowns, plants, machines, technicians, and days off with a dry-run preview first.'}
            </p>

            <label
              style={{
                border: '2px dashed var(--border-strong)',
                borderRadius: 10,
                padding: 24,
                textAlign: 'center',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Upload size={28} color="var(--primary-600)" />
              <span style={{ fontWeight: 600 }}>
                {file ? file.name : lang === 'ar' ? 'اضغط لاختيار ملف Excel (.xlsx)' : 'Click to select an Excel (.xlsx) file'}
              </span>
              <input
                type="file"
                accept=".xlsx,.xls"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) runDryImport(f);
                }}
              />
            </label>

            {dryRun && (
              <div className="card" style={{ background: 'var(--bg-app)' }}>
                <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <strong>
                    {lang === 'ar' ? `معاينة الشيت: ${dryRun.sheet}` : `Dry-run Preview: ${dryRun.sheet}`}
                  </strong>
                  <div className="form-grid-3 num" style={{ fontSize: 13 }}>
                    <div>{tr('totalBreakdowns')}: <strong>{dryRun.counts.breakdowns}</strong></div>
                    <div>{tr('plant')}: <strong>{dryRun.counts.plants}</strong></div>
                    <div>{tr('department')}: <strong>{dryRun.counts.departments}</strong></div>
                    <div>{tr('machineType')}: <strong>{dryRun.counts.machine_types}</strong></div>
                    <div>{tr('navMachines')}: <strong>{dryRun.counts.machines}</strong></div>
                    <div>{tr('navTechnicians')}: <strong>{dryRun.counts.technicians}</strong></div>
                  </div>
                  {dryRun.total_issues > 0 && (
                    <div className="alert-warning">
                      {lang === 'ar'
                        ? `تم رصد ${dryRun.total_issues} ملاحظة بسيطة في بعض الصفوف (مثل مدة فارغة سيتم استيرادها كـ 0).`
                        : `${dryRun.total_issues} minor data-quality note(s) detected (e.g. blank duration imported as 0).`}
                    </div>
                  )}
                  <div>
                    <button className="btn btn-primary" disabled={importing} onClick={commitImport}>
                      <CheckCircle2 size={16} />
                      <span>{lang === 'ar' ? 'تأكيد الاستيراد وحفظ البيانات' : 'Confirm & Import Data'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {importDone && (
              <div className="alert-info">
                <CheckCircle2 size={18} />
                <span>
                  {lang === 'ar'
                    ? `تم استيراد ${importDone.breakdowns} عطل و ${importDone.machines} معدة و ${importDone.technicians} فني بنجاح!`
                    : `Imported ${importDone.breakdowns} breakdowns, ${importDone.machines} machines, and ${importDone.technicians} technicians!`}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
