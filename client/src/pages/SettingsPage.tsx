import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Download, KeyRound, Pencil, Plus, Power, RotateCw, Save, Upload, Users, X } from 'lucide-react';
import { api, getAuthToken } from '../api/client';
import { useApp } from '../app/AppContext';
import { formatNumber } from '../i18n/translations';

interface ListRow {
  id: number;
  name: string;
  is_active: boolean;
  machine_count: number;
  breakdown_count: number;
}

interface UserRow {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'engineer';
  is_active: boolean;
  last_login_at: string | null;
  login_count: number;
}

interface ActivityRow {
  id: number;
  entity: string;
  entity_id: number | null;
  action: string;
  actor_username: string | null;
  ip_address: string | null;
  user_agent: string | null;
  changed_at: string;
}

interface DryRunResult {
  sheet: string;
  counts: {
    breakdowns: number;
    skipped_duplicates?: number;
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
  const { lang, tr, user, settings, refreshSettings, notify } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = user?.role === 'admin';
  const [tab, setTab] = useState<'rules' | 'lists' | 'import' | 'users' | 'password'>(() => {
    const qTab = searchParams.get('tab');
    if (qTab === 'users' && isAdmin) return 'users';
    if (qTab === 'import' && isAdmin) return 'import';
    if (qTab === 'lists' || qTab === 'password') return qTab;
    return 'rules';
  });

  useEffect(() => {
    const qTab = searchParams.get('tab');
    if (qTab === 'users' && isAdmin) setTab('users');
    else if (qTab === 'import' && isAdmin) setTab('import');
    else if (qTab === 'lists' || qTab === 'password' || qTab === 'rules') setTab(qTab);
  }, [searchParams, isAdmin]);

  // Rules state
  const [threshold, setThreshold] = useState(String(settings.classification_threshold_minutes));
  const [boundary, setBoundary] = useState<'minor' | 'major'>(settings.classification_boundary_rule);
  const [hours, setHours] = useState(String(settings.hours_per_day));
  const [savingRules, setSavingRules] = useState(false);

  // Reference lists state
  const [listType, setListType] = useState<'plants' | 'departments' | 'machine-types'>('plants');
  const [listRows, setListRows] = useState<ListRow[]>([]);
  const [newName, setNewName] = useState('');

  // Excel import state (Admin only)
  const [file, setFile] = useState<File | null>(null);
  const [dryRun, setDryRun] = useState<DryRunResult | null>(null);
  const [importing, setImporting] = useState(false);
  const [importStrategy, setImportStrategy] = useState<'skip_duplicates' | 'replace_all'>('skip_duplicates');
  const [importDone, setImportDone] = useState<DryRunResult['counts'] | null>(null);

  // Users management & activity state (Admin only)
  const [usersList, setUsersList] = useState<UserRow[]>([]);
  const [activityLog, setActivityLog] = useState<ActivityRow[]>([]);
  const [newUser, setNewUser] = useState({ username: '', display_name: '', password: '', role: 'engineer' as 'admin' | 'engineer' });

  // Change password state (All users)
  const [passForm, setPassForm] = useState({ current_password: '', new_password: '' });

  useEffect(() => {
    setThreshold(String(settings.classification_threshold_minutes));
    setBoundary(settings.classification_boundary_rule);
    setHours(String(settings.hours_per_day));
  }, [settings]);

  const loadList = async (type = listType) => {
    const res = await api.get<{ data: ListRow[] }>(`/${type}?is_active=all`);
    setListRows(res.data);
  };

  const loadUsers = async () => {
    if (!isAdmin) return;
    const [uRes, aRes] = await Promise.all([
      api.get<{ data: UserRow[] }>('/auth/users'),
      api.get<{ data: ActivityRow[] }>('/auth/activity'),
    ]);
    setUsersList(uRes.data);
    setActivityLog(aRes.data);
  };

  useEffect(() => {
    if (tab === 'lists') loadList(listType);
    if (tab === 'users' && isAdmin) loadUsers();
  }, [tab, listType, isAdmin]);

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
      fd.append('strategy', importStrategy);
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

  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const downloadBackupExcel = async () => {
    setDownloadingBackup(true);
    try {
      const token = getAuthToken();
      const res = await fetch('/api/admin/backup-excel', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Failed to generate backup');
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="([^"]+)"/);
      const fname = match ? match[1] : `Maintenance-Backup-${new Date().toISOString().slice(0, 10)}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(lang === 'ar' ? 'تم تحميل النسخة الاحتياطية الكاملة بنجاح!' : 'Full Backup Excel downloaded!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Backup download failed', 'error');
    } finally {
      setDownloadingBackup(false);
    }
  };

  const createUser = async () => {
    try {
      await api.post('/auth/users', newUser);
      setNewUser({ username: '', display_name: '', password: '', role: 'engineer' });
      notify(lang === 'ar' ? 'تم إنشاء الحساب بنجاح.' : 'Account created.');
      loadUsers();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create account', 'error');
    }
  };

  const [editingUser, setEditingUser] = useState<{
    id: number;
    username: string;
    display_name: string;
    role: 'admin' | 'engineer';
    password: string;
  } | null>(null);
  const [savingUser, setSavingUser] = useState(false);

  const saveEditUser = async () => {
    if (!editingUser) return;
    setSavingUser(true);
    try {
      await api.put(`/auth/users/${editingUser.id}`, {
        username: editingUser.username,
        display_name: editingUser.display_name,
        role: editingUser.role,
        ...(editingUser.password ? { password: editingUser.password } : {}),
      });
      setEditingUser(null);
      notify(lang === 'ar' ? 'تم تحديث بيانات الحساب بنجاح.' : 'Account updated successfully.');
      loadUsers();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update account', 'error');
    } finally {
      setSavingUser(false);
    }
  };

  const toggleUser = async (u: UserRow) => {
    try {
      await api.post(`/auth/users/${u.id}/toggle`);
      loadUsers();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed', 'error');
    }
  };

  const changePassword = async () => {
    try {
      await api.post('/auth/change-password', passForm);
      setPassForm({ current_password: '', new_password: '' });
      notify(lang === 'ar' ? 'تم تغيير كلمة المرور بنجاح.' : 'Password changed successfully.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to change password', 'error');
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{tr('navSettings')}</h1>
          <p className="page-subtitle">
            {isAdmin
              ? lang === 'ar'
                ? 'إدارة قواعد الحساب والقوائم المرجعية واستيراد Excel وحسابات المستخدمين.'
                : 'Manage rules, reference lists, Excel import, and user accounts.'
              : lang === 'ar'
                ? 'إدارة قواعد الحساب والقوائم المرجعية وكلمة المرور.'
                : 'Manage calculation rules, reference lists, and password.'}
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
        {isAdmin && (
          <button className={`tab-btn ${tab === 'import' ? 'active' : ''}`} onClick={() => setTab('import')}>
            {tr('settingsImport')}
          </button>
        )}
        {isAdmin && (
          <button className={`tab-btn ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
            {lang === 'ar' ? 'حسابات المستخدمين' : 'User Accounts'}
          </button>
        )}
        <button className={`tab-btn ${tab === 'password' ? 'active' : ''}`} onClick={() => setTab('password')}>
          {lang === 'ar' ? 'كلمة المرور' : 'Password'}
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

      {/* Tab 3: Excel Import & Backup (Admin/Developer ONLY) */}
      {tab === 'import' && isAdmin && (
        <div className="card" style={{ maxWidth: 680 }}>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                padding: '12px 14px',
                borderRadius: 10,
                background: 'var(--bg-app)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ fontSize: 13 }}>
                <strong>{lang === 'ar' ? 'نسخة احتياطية فورية (Excel Backup)' : 'Instant Full Backup (Excel)'}</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: 2 }}>
                  {lang === 'ar'
                    ? 'شاملة سجل الأعطال + أيام الإجازات + خطط الأعطال المتكررة + القوائم المرجعية.'
                    : 'Includes Breakdown Log + Days Off + Duplicate Notes + Master Lists.'}
                </div>
              </div>
              <button className="btn btn-primary" disabled={downloadingBackup} onClick={downloadBackupExcel}>
                <Download size={16} />
                <span>
                  {downloadingBackup
                    ? lang === 'ar'
                      ? 'جاري التجهيز...'
                      : 'Preparing...'
                    : lang === 'ar'
                      ? 'تحميل نسخة احتياطية (.xlsx)'
                      : 'Download Backup (.xlsx)'}
                </span>
              </button>
            </div>

            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              {lang === 'ar'
                ? 'صلاحية المطور فقط: ارفع شيت الإكسيل (.xlsx) لاستيراد السجلات التاريخية والمصانع والمعدات والفنيين وأيام الإجازات تلقائياً مع فحص مسبق (Dry-run) قبل الحفظ.'
                : 'Developer/Admin only: upload your .xlsx workbook to import historical data with a dry-run preview.'}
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
              <Upload size={28} />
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
                    <div>{tr('navDaysOff')}: <strong>{dryRun.counts.days_off_entries}</strong></div>
                  </div>
                  {dryRun.total_issues > 0 && (
                    <div className="alert-warning">
                      {lang === 'ar'
                        ? `تم رصد ${dryRun.total_issues} ملاحظة بسيطة في بعض الصفوف (مثل مدة فارغة سيتم استيرادها كـ 0).`
                        : `${dryRun.total_issues} minor data-quality note(s) detected.`}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="importStrategy"
                        checked={importStrategy === 'skip_duplicates'}
                        onChange={() => setImportStrategy('skip_duplicates')}
                      />
                      <span>
                        {lang === 'ar'
                          ? 'إضافة على الموجود مع تخطي الأعطال المرفوعة سابقاً (آمن — بدون تكرار)'
                          : 'Append to existing data & skip exact duplicates (Safe)'}
                      </span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', color: '#E11D48' }}>
                      <input
                        type="radio"
                        name="importStrategy"
                        checked={importStrategy === 'replace_all'}
                        onChange={() => setImportStrategy('replace_all')}
                      />
                      <span>
                        {lang === 'ar'
                          ? 'مسح كل البيانات القديمة واستبدالها بهذا الملف بالكامل (Replace All)'
                          : 'Wipe all existing data and replace with this file (Replace All)'}
                      </span>
                    </label>
                  </div>

                  <div>
                    <button className="btn btn-primary" disabled={importing} onClick={commitImport}>
                      <CheckCircle2 size={16} />
                      <span>
                        {importStrategy === 'replace_all'
                          ? lang === 'ar'
                            ? 'مسح القديم واستيراد الملف'
                            : 'Wipe & Import File'
                          : lang === 'ar'
                            ? 'تأكيد الاستيراد وحفظ البيانات'
                            : 'Confirm & Import Data'}
                      </span>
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
                    ? `تم استيراد ${importDone.breakdowns} عطل${importDone.skipped_duplicates ? ` (تم تخطي ${importDone.skipped_duplicates} مكرر)` : ''} و ${importDone.machines} معدة و ${importDone.technicians} فني بنجاح!`
                    : `Imported ${importDone.breakdowns} breakdowns${importDone.skipped_duplicates ? ` (${importDone.skipped_duplicates} duplicates skipped)` : ''}, ${importDone.machines} machines, and ${importDone.technicians} technicians!`}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: User Accounts (Admin/Developer ONLY) */}
      {tab === 'users' && isAdmin && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-header">
              <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Users size={16} />
                <span>{lang === 'ar' ? 'إضافة حساب جديد' : 'Create User Account'}</span>
              </h2>
            </div>
            <div className="card-body">
              <div className="form-grid-3" style={{ alignItems: 'end' }}>
                <div className="field">
                  <label className="field-label">{lang === 'ar' ? 'اسم المستخدم' : 'Username'}</label>
                  <input
                    className="input"
                    dir="ltr"
                    value={newUser.username}
                    onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                    placeholder="eng2"
                  />
                </div>
                <div className="field">
                  <label className="field-label">{lang === 'ar' ? 'الاسم المعروض' : 'Display Name'}</label>
                  <input
                    className="input"
                    value={newUser.display_name}
                    onChange={(e) => setNewUser({ ...newUser, display_name: e.target.value })}
                    placeholder="م. خالد"
                  />
                </div>
                <div className="field">
                  <label className="field-label">{lang === 'ar' ? 'كلمة المرور' : 'Password'}</label>
                  <input
                    type="password"
                    className="input"
                    dir="ltr"
                    value={newUser.password}
                    onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                    placeholder="••••••"
                  />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 12, alignItems: 'center' }}>
                <select
                  className="select"
                  style={{ width: 'auto' }}
                  value={newUser.role}
                  onChange={(e) => setNewUser({ ...newUser, role: e.target.value as 'admin' | 'engineer' })}
                >
                  <option value="engineer">{lang === 'ar' ? 'مهندس (كل الصلاحيات عدا رفع Excel)' : 'Engineer (all except Excel import)'}</option>
                  <option value="admin">{lang === 'ar' ? 'مطور / مدير (كل الصلاحيات + رفع Excel)' : 'Admin / Developer (full access)'}</option>
                </select>
                <button className="btn btn-primary btn-sm" onClick={createUser}>
                  <Plus size={15} />
                  <span>{lang === 'ar' ? 'إنشاء الحساب' : 'Create'}</span>
                </button>
              </div>
            </div>
          </div>

          {editingUser && (
            <div className="card" style={{ borderColor: 'var(--primary)' }}>
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Pencil size={15} />
                  <span>
                    {lang === 'ar'
                      ? `تعديل الحساب: ${editingUser.username}`
                      : `Edit Account: ${editingUser.username}`}
                  </span>
                </h2>
                <button className="icon-btn" onClick={() => setEditingUser(null)} title={tr('cancel')}>
                  <X size={16} />
                </button>
              </div>
              <div className="card-body">
                <div className="form-grid-3" style={{ alignItems: 'end' }}>
                  <div className="field">
                    <label className="field-label">{lang === 'ar' ? 'اسم المستخدم' : 'Username'}</label>
                    <input
                      className="input"
                      dir="ltr"
                      value={editingUser.username}
                      onChange={(e) => setEditingUser({ ...editingUser, username: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{lang === 'ar' ? 'الاسم المعروض' : 'Display Name'}</label>
                    <input
                      className="input"
                      value={editingUser.display_name}
                      onChange={(e) => setEditingUser({ ...editingUser, display_name: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">
                      {lang === 'ar' ? 'كلمة مرور جديدة (اختياري)' : 'New Password (optional)'}
                    </label>
                    <input
                      type="password"
                      className="input"
                      dir="ltr"
                      value={editingUser.password}
                      onChange={(e) => setEditingUser({ ...editingUser, password: e.target.value })}
                      placeholder={lang === 'ar' ? 'اتركه فارغاً للإبقاء على الحالية' : 'Leave blank to keep current'}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    className="select"
                    style={{ width: 'auto' }}
                    value={editingUser.role}
                    disabled={editingUser.id === user?.id}
                    onChange={(e) =>
                      setEditingUser({ ...editingUser, role: e.target.value as 'admin' | 'engineer' })
                    }
                  >
                    <option value="engineer">
                      {lang === 'ar' ? 'مهندس (كل الصلاحيات عدا رفع Excel)' : 'Engineer (all except Excel import)'}
                    </option>
                    <option value="admin">
                      {lang === 'ar' ? 'مطور / مدير (كل الصلاحيات + رفع Excel)' : 'Admin / Developer (full access)'}
                    </option>
                  </select>
                  <button className="btn btn-primary btn-sm" disabled={savingUser} onClick={saveEditUser}>
                    <Save size={15} />
                    <span>{lang === 'ar' ? 'حفظ التعديل' : 'Save Changes'}</span>
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={() => setEditingUser(null)}>
                    <span>{tr('cancel')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{lang === 'ar' ? 'اسم المستخدم' : 'Username'}</th>
                    <th>{lang === 'ar' ? 'الاسم' : 'Display Name'}</th>
                    <th>{lang === 'ar' ? 'الصلاحية' : 'Role'}</th>
                    <th className="num-col">{lang === 'ar' ? 'مرات الدخول' : 'Logins'}</th>
                    <th>{lang === 'ar' ? 'آخر دخول' : 'Last Login'}</th>
                    <th>{tr('status')}</th>
                    <th>{tr('actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {usersList.map((u) => (
                    <tr key={u.id}>
                      <td className="num" style={{ fontWeight: 600 }}>{u.username}</td>
                      <td>{u.display_name}</td>
                      <td>
                        <span className={`chip ${u.role === 'admin' ? 'chip-warning' : 'chip-neutral'}`}>
                          {u.role === 'admin'
                            ? lang === 'ar' ? 'مطور (كامل + Excel)' : 'Admin (Full + Excel)'
                            : lang === 'ar' ? 'مهندس (بدون رفع/تحميل Excel)' : 'Engineer (No Excel I/O)'}
                        </span>
                      </td>
                      <td className="num-col num">{formatNumber(u.login_count)}</td>
                      <td className="num field-hint">
                        {u.last_login_at
                          ? new Date(u.last_login_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
                              timeZone: 'Africa/Cairo',
                              year: 'numeric',
                              month: 'short',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                              hour12: true,
                            })
                          : '–'}
                      </td>
                      <td>
                        <span className={`chip ${u.is_active ? 'chip-success' : 'chip-neutral'}`}>
                          {u.is_active ? tr('active') : tr('inactive')}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'inline-flex', gap: 4 }}>
                          <button
                            className="icon-btn"
                            onClick={() =>
                              setEditingUser({
                                id: u.id,
                                username: u.username,
                                display_name: u.display_name,
                                role: u.role,
                                password: '',
                              })
                            }
                            title={lang === 'ar' ? 'تعديل الحساب' : 'Edit account'}
                          >
                            <Pencil size={15} />
                          </button>
                          {u.id !== user?.id && (
                            <button
                              className="icon-btn"
                              onClick={() => toggleUser(u)}
                              title={u.is_active ? tr('deactivate') : tr('reactivate')}
                            >
                              {u.is_active ? <Power size={15} /> : <RotateCw size={15} />}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">{lang === 'ar' ? 'سجل الدخول والنشاط الأخير (آخر 50 حركة)' : 'Recent Logins & Activity (Last 50)'}</h2>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{lang === 'ar' ? 'الوقت' : 'Time'}</th>
                    <th>{lang === 'ar' ? 'المستخدم' : 'User'}</th>
                    <th>{lang === 'ar' ? 'الإجراء' : 'Action'}</th>
                    <th>{lang === 'ar' ? 'القسم' : 'Entity'}</th>
                    <th>IP</th>
                  </tr>
                </thead>
                <tbody>
                  {activityLog.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 20 }}>
                        {tr('noData')}
                      </td>
                    </tr>
                  ) : (
                    activityLog.map((a) => (
                      <tr key={a.id}>
                        <td className="num field-hint">
                          {a.changed_at
                            ? new Date(a.changed_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
                                timeZone: 'Africa/Cairo',
                                year: 'numeric',
                                month: 'short',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                                hour12: true,
                              })
                            : '–'}
                        </td>
                        <td className="num" style={{ fontWeight: 600 }}>{a.actor_username || '–'}</td>
                        <td>
                          <span className={`chip ${a.action === 'login' ? 'chip-success' : 'chip-neutral'}`}>
                            {a.action}
                          </span>
                        </td>
                        <td className="num">{a.entity}{a.entity_id ? ` #${a.entity_id}` : ''}</td>
                        <td className="num field-hint">{a.ip_address || '–'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Change Password */}
      {tab === 'password' && (
        <div className="card" style={{ maxWidth: 480 }}>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label className="field-label">{lang === 'ar' ? 'كلمة المرور الحالية' : 'Current Password'}</label>
              <input
                type="password"
                className="input"
                dir="ltr"
                value={passForm.current_password}
                onChange={(e) => setPassForm({ ...passForm, current_password: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label">{lang === 'ar' ? 'كلمة المرور الجديدة (6 أحرف على الأقل)' : 'New Password (min 6 chars)'}</label>
              <input
                type="password"
                className="input"
                dir="ltr"
                value={passForm.new_password}
                onChange={(e) => setPassForm({ ...passForm, new_password: e.target.value })}
              />
            </div>
            <div>
              <button className="btn btn-primary" onClick={changePassword}>
                <KeyRound size={15} />
                <span>{lang === 'ar' ? 'تحديث كلمة المرور' : 'Update Password'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
