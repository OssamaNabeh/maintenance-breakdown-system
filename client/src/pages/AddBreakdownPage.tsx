import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Plus, Repeat, Save, X } from 'lucide-react';
import { api, RequestError } from '../api/client';
import { useApp } from '../app/AppContext';
import { formatDurationParts, normalizeArabicClient } from '../i18n/translations';

interface MachineOption {
  id: number;
  name: string;
  plant_id: number | null;
  department_id: number | null;
  machine_type_id: number | null;
  plant_name: string | null;
}

interface RefItem {
  id: number;
  name: string;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function AddBreakdownPage() {
  const { lang, tr, settings, notify } = useApp();
  const navigate = useNavigate();

  const [machines, setMachines] = useState<MachineOption[]>([]);
  const [technicians, setTechnicians] = useState<RefItem[]>([]);
  const [plants, setPlants] = useState<RefItem[]>([]);
  const [departments, setDepartments] = useState<RefItem[]>([]);
  const [types, setTypes] = useState<RefItem[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);

  // Form state
  const [machineId, setMachineId] = useState('');
  const [plantId, setPlantId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [machineTypeId, setMachineTypeId] = useState('');
  const [technicianId, setTechnicianId] = useState('');
  const [startDate, setStartDate] = useState(todayIso);
  const [startTime, setStartTime] = useState('08:00');
  const [endDate, setEndDate] = useState(todayIso);
  const [endTime, setEndTime] = useState('09:00');
  const [description, setDescription] = useState('');
  const [solution, setSolution] = useState('');
  const [productionEffect, setProductionEffect] = useState(false);
  const [productionMinutes, setProductionMinutes] = useState('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Autocomplete suggestions & lightweight duplicate check
  const [suggestions, setSuggestions] = useState<Array<{ text: string; freq: number }>>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [repeatCount, setRepeatCount] = useState(0);

  // Quick Add modals (without leaving form!)
  const [quickModal, setQuickModal] = useState<'machine' | 'technician' | null>(null);
  const [quickName, setQuickName] = useState('');
  const [quickPlant, setQuickPlant] = useState('');
  const [quickDept, setQuickDept] = useState('');
  const [quickType, setQuickType] = useState('');

  const loadRefs = async () => {
    setLoadingRefs(true);
    try {
      const [mRes, tRes, pRes, dRes, mtRes] = await Promise.all([
        api.get<{ data: MachineOption[] }>('/machines?is_active=true'),
        api.get<{ data: RefItem[] }>('/technicians?is_active=true'),
        api.get<{ data: RefItem[] }>('/plants?is_active=true'),
        api.get<{ data: RefItem[] }>('/departments?is_active=true'),
        api.get<{ data: RefItem[] }>('/machine-types?is_active=true'),
      ]);
      setMachines(mRes.data);
      setTechnicians(tRes.data);
      setPlants(pRes.data);
      setDepartments(dRes.data);
      setTypes(mtRes.data);
    } finally {
      setLoadingRefs(false);
    }
  };

  useEffect(() => {
    loadRefs();
  }, []);

  const selectedMachine = useMemo(
    () => machines.find((m) => String(m.id) === machineId) || null,
    [machines, machineId]
  );

  // Auto-fill plant / department / type when machine is selected
  const handleMachineChange = (newId: string) => {
    setMachineId(newId);
    const m = machines.find((x) => String(x.id) === newId);
    if (m) {
      if (m.plant_id) setPlantId(String(m.plant_id));
      if (m.department_id) setDepartmentId(String(m.department_id));
      if (m.machine_type_id) setMachineTypeId(String(m.machine_type_id));
    }
  };

  // ZERO-LAG instant client-side preview (duration, classification, normalized unique key)
  const preview = useMemo(() => {
    let duration: number | null = null;
    let timeInvalid = false;
    if (startDate && startTime && endDate && endTime) {
      const s = new Date(`${startDate}T${startTime}:00`);
      const e = new Date(`${endDate}T${endTime}:00`);
      if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
        const diff = Math.round((e.getTime() - s.getTime()) / 60000);
        if (diff < 0) timeInvalid = true;
        else duration = diff;
      }
    }

    let classification: 'Major' | 'Minor' | null = null;
    if (duration !== null) {
      const th = settings.classification_threshold_minutes;
      if (duration < th) classification = 'Minor';
      else if (duration > th) classification = 'Major';
      else classification = settings.classification_boundary_rule === 'major' ? 'Major' : 'Minor';
    }

    const uniqueKey =
      selectedMachine && description.trim()
        ? `${normalizeArabicClient(selectedMachine.name)} | ${normalizeArabicClient(description)}`
        : '';

    return { duration, timeInvalid, classification, uniqueKey };
  }, [startDate, startTime, endDate, endTime, selectedMachine, description, settings]);

  // Debounced lightweight duplicate check
  useEffect(() => {
    if (!machineId || !description.trim()) {
      setRepeatCount(0);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get<{ repeated_key_count: number }>(
          `/breakdowns/check-duplicate?machine_id=${machineId}&description=${encodeURIComponent(description)}`
        )
        .then((res) => setRepeatCount(res.repeated_key_count))
        .catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [machineId, description]);

  // Description autocomplete suggestions
  useEffect(() => {
    if (!machineId && !machineTypeId) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      if (machineId) params.set('machine_id', machineId);
      if (machineTypeId) params.set('machine_type_id', machineTypeId);
      if (description.trim()) params.set('q', description.trim());
      api
        .get<{ data: Array<{ text: string; freq: number }> }>(`/breakdowns/suggestions?${params.toString()}`)
        .then((res) => setSuggestions(res.data))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [machineId, machineTypeId, description]);

  const submit = async (addAnother: boolean) => {
    const nextErr: Record<string, string> = {};
    if (!machineId) nextErr.machine_id = lang === 'ar' ? 'اختر المعدة' : 'Select a machine';
    if (!plantId) nextErr.plant_id = lang === 'ar' ? 'اختر المصنع' : 'Select plant';
    if (!departmentId) nextErr.department_id = lang === 'ar' ? 'اختر القسم' : 'Select department';
    if (!machineTypeId) nextErr.machine_type_id = lang === 'ar' ? 'اختر نوع المعدة' : 'Select machine type';
    if (!technicianId) nextErr.technician_id = lang === 'ar' ? 'اختر المسئول' : 'Select technician';
    if (preview.timeInvalid || preview.duration === null) {
      nextErr.end_at = lang === 'ar' ? 'يجب أن يكون وقت النهاية بعد البداية' : 'End must be after start';
    }
    if (!description.trim()) nextErr.description = lang === 'ar' ? 'اكتب توصيف العطل' : 'Enter description';
    if (productionEffect && (productionMinutes === '' || Number(productionMinutes) < 0)) {
      nextErr.production_effect_minutes = lang === 'ar' ? 'أدخل مدة التأثير على الإنتاج' : 'Enter production effect duration';
    }

    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) return;

    setSubmitting(true);
    try {
      const res = await api.post<{ data: { id: number; repeated_key_count: number } }>('/breakdowns', {
        machine_id: Number(machineId),
        plant_id: Number(plantId),
        department_id: Number(departmentId),
        machine_type_id: Number(machineTypeId),
        technician_id: Number(technicianId),
        start_at: `${startDate}T${startTime}:00`,
        end_at: `${endDate}T${endTime}:00`,
        description,
        solution,
        production_effect: productionEffect,
        production_effect_minutes: productionEffect ? Number(productionMinutes) : 0,
      });

      const rep = res.data.repeated_key_count;
      notify(
        rep > 0
          ? lang === 'ar'
            ? `تم حفظ العطل. تم تسجيل هذا العطل ${rep + 1} مرات.`
            : `Breakdown saved. Recorded ${rep + 1} times.`
          : lang === 'ar'
            ? 'تم حفظ العطل بنجاح.'
            : 'Breakdown saved.'
      );

      if (addAnother) {
        // Keep date, plant, and technician for fast consecutive entry
        setMachineId('');
        setDescription('');
        setSolution('');
        setProductionEffect(false);
        setProductionMinutes('');
        setRepeatCount(0);
        setErrors({});
      } else {
        navigate('/breakdowns');
      }
    } catch (err) {
      if (err instanceof RequestError && err.field) {
        setErrors({ [err.field]: err.message });
      } else {
        notify(err instanceof Error ? err.message : 'Failed to save', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAdd = async () => {
    if (!quickName.trim()) return;
    try {
      if (quickModal === 'machine') {
        const res = await api.post<{ data: MachineOption }>('/machines', {
          name: quickName.trim(),
          plant_id: Number(quickPlant || plantId || plants[0]?.id),
          department_id: Number(quickDept || departmentId || departments[0]?.id),
          machine_type_id: Number(quickType || machineTypeId || types[0]?.id),
        });
        await loadRefs();
        handleMachineChange(String(res.data.id));
        notify(lang === 'ar' ? `تمت إضافة المعدة "${res.data.name}"` : `Added machine "${res.data.name}"`);
      } else if (quickModal === 'technician') {
        const res = await api.post<{ data: RefItem }>('/technicians', {
          name: quickName.trim(),
          plant_id: quickPlant ? Number(quickPlant) : null,
        });
        await loadRefs();
        setTechnicianId(String(res.data.id));
        notify(lang === 'ar' ? `تمت إضافة "${res.data.name}"` : `Added "${res.data.name}"`);
      }
      setQuickModal(null);
      setQuickName('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to add', 'error');
    }
  };

  if (loadingRefs) {
    return (
      <div className="card card-body" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>
        {tr('loading')}
      </div>
    );
  }

  const durParts = formatDurationParts(preview.duration, lang);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{tr('addBreakdown')}</h1>
          <p className="page-subtitle">
            {lang === 'ar'
              ? 'إدخال سريع مع حساب فوري للمدة والتصنيف واقتراحات للأعطال السابقة.'
              : 'Fast entry with instant duration/classification preview and fault autocomplete.'}
          </p>
        </div>
      </div>

      <div className="form-layout">
        {/* Main Form Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* 1. Machine & Location */}
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">1. {tr('machine')}</h2>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="field-label">
                    {tr('machine')} <span className="req">*</span>
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ height: 26, paddingInline: 8, fontSize: 12 }}
                    onClick={() => {
                      setQuickPlant(plantId || String(plants[0]?.id || ''));
                      setQuickDept(departmentId || String(departments[0]?.id || ''));
                      setQuickType(machineTypeId || String(types[0]?.id || ''));
                      setQuickModal('machine');
                    }}
                  >
                    <Plus size={13} /> {tr('quickAdd')}
                  </button>
                </div>
                <select
                  className={`select ${errors.machine_id ? 'error' : ''}`}
                  value={machineId}
                  onChange={(e) => handleMachineChange(e.target.value)}
                >
                  <option value="">{lang === 'ar' ? '— اختر المعدة —' : '— Select machine —'}</option>
                  {machines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.plant_name ? `(${m.plant_name})` : ''}
                    </option>
                  ))}
                </select>
                {errors.machine_id && <span className="field-error">{errors.machine_id}</span>}
              </div>

              <div className="form-grid-3">
                <div className="field">
                  <label className="field-label">
                    {tr('plant')} <span className="req">*</span>
                  </label>
                  <select
                    className={`select ${errors.plant_id ? 'error' : ''}`}
                    value={plantId}
                    onChange={(e) => setPlantId(e.target.value)}
                  >
                    <option value="">—</option>
                    {plants.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  {errors.plant_id && <span className="field-error">{errors.plant_id}</span>}
                </div>

                <div className="field">
                  <label className="field-label">
                    {tr('department')} <span className="req">*</span>
                  </label>
                  <select
                    className={`select ${errors.department_id ? 'error' : ''}`}
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                  >
                    <option value="">—</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                  {errors.department_id && <span className="field-error">{errors.department_id}</span>}
                </div>

                <div className="field">
                  <label className="field-label">
                    {tr('machineType')} <span className="req">*</span>
                  </label>
                  <select
                    className={`select ${errors.machine_type_id ? 'error' : ''}`}
                    value={machineTypeId}
                    onChange={(e) => setMachineTypeId(e.target.value)}
                  >
                    <option value="">—</option>
                    {types.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  {errors.machine_type_id && <span className="field-error">{errors.machine_type_id}</span>}
                </div>
              </div>
            </div>
          </section>

          {/* 2. Timing & Technician */}
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">2. {lang === 'ar' ? 'التوقيت والمسئول عن الحل' : 'Timing & Responsible'}</h2>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-grid-2">
                <div className="field" style={{ minWidth: 0 }}>
                  <label className="field-label">
                    {tr('from')} <span className="req">*</span>
                  </label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      type="date"
                      className="input"
                      style={{ flex: '1 1 140px', minWidth: 0 }}
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        if (!endDate || endDate < e.target.value) setEndDate(e.target.value);
                      }}
                    />
                    <input
                      type="time"
                      className="input"
                      style={{ flex: '0 1 118px', minWidth: 108 }}
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field" style={{ minWidth: 0 }}>
                  <label className="field-label">
                    {tr('to')} <span className="req">*</span>
                  </label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      type="date"
                      className={`input ${errors.end_at || preview.timeInvalid ? 'error' : ''}`}
                      style={{ flex: '1 1 140px', minWidth: 0 }}
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                    <input
                      type="time"
                      className={`input ${errors.end_at || preview.timeInvalid ? 'error' : ''}`}
                      style={{ flex: '0 1 118px', minWidth: 108 }}
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                    />
                  </div>
                  {(errors.end_at || preview.timeInvalid) && (
                    <span className="field-error">
                      {errors.end_at || (lang === 'ar' ? 'وقت النهاية قبل البداية' : 'End is before start')}
                    </span>
                  )}
                </div>
              </div>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="field-label">
                    {tr('technician')} <span className="req">*</span>
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ height: 26, paddingInline: 8, fontSize: 12 }}
                    onClick={() => {
                      setQuickPlant(plantId || '');
                      setQuickModal('technician');
                    }}
                  >
                    <Plus size={13} /> {tr('quickAdd')}
                  </button>
                </div>
                <select
                  className={`select ${errors.technician_id ? 'error' : ''}`}
                  value={technicianId}
                  onChange={(e) => setTechnicianId(e.target.value)}
                >
                  <option value="">{lang === 'ar' ? '— اختر المسئول —' : '— Select technician —'}</option>
                  {technicians.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
                {errors.technician_id && <span className="field-error">{errors.technician_id}</span>}
              </div>
            </div>
          </section>

          {/* 3. Details & Production Effect */}
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">3. {lang === 'ar' ? 'تفاصيل العطل والتأثير على الإنتاج' : 'Details & Production Effect'}</h2>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field suggestions-box">
                <label className="field-label">
                  {tr('description')} <span className="req">*</span>
                </label>
                <textarea
                  className={`textarea ${errors.description ? 'error' : ''}`}
                  value={description}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'اكتب توصيف العطل أو اختر من الأعطال السابقة للمعدة...'
                      : 'Describe the fault or pick a previous suggestion...'
                  }
                />
                {showSuggestions && suggestions.length > 0 && (
                  <div className="suggestions-list">
                    {suggestions.map((s) => (
                      <button
                        key={s.text}
                        type="button"
                        className="suggestion-item"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setDescription(s.text);
                          setShowSuggestions(false);
                        }}
                      >
                        <span dir="auto">{s.text}</span>
                        <span className="chip chip-neutral num" style={{ height: 20, fontSize: 11 }}>
                          ×{s.freq}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {errors.description && <span className="field-error">{errors.description}</span>}
              </div>

              <div className="field">
                <label className="field-label">{tr('solution')}</label>
                <textarea
                  className="textarea"
                  value={solution}
                  onChange={(e) => setSolution(e.target.value)}
                  placeholder={lang === 'ar' ? 'الحل وقطعة الغيار المستخدمة (يمكن إكماله لاحقاً)...' : 'Repair action & spare parts (optional)...'}
                />
              </div>

              <div className="form-grid-2" style={{ alignItems: 'end' }}>
                <div className="field">
                  <label className="field-label">{tr('prodEffect')}</label>
                  <div className="segmented" style={{ width: 'fit-content' }}>
                    <button
                      type="button"
                      className={!productionEffect ? 'active' : ''}
                      onClick={() => {
                        setProductionEffect(false);
                        setProductionMinutes('');
                      }}
                    >
                      {tr('no')}
                    </button>
                    <button
                      type="button"
                      className={productionEffect ? 'active' : ''}
                      onClick={() => {
                        setProductionEffect(true);
                        if (!productionMinutes && preview.duration !== null) {
                          setProductionMinutes(String(preview.duration));
                        }
                      }}
                    >
                      {tr('yes')}
                    </button>
                  </div>
                </div>

                {productionEffect && (
                  <div className="field">
                    <label className="field-label">
                      {tr('prodDuration')} <span className="req">*</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      className={`input num ${errors.production_effect_minutes ? 'error' : ''}`}
                      value={productionMinutes}
                      onChange={(e) => setProductionMinutes(e.target.value)}
                    />
                    {errors.production_effect_minutes && (
                      <span className="field-error">{errors.production_effect_minutes}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Sticky Live Summary Panel */}
        <aside className="card sticky-summary">
          <div className="card-header">
            <h2 className="card-title">{lang === 'ar' ? 'ملخص فوري' : 'Live Summary'}</h2>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-hint">{tr('duration')}</span>
              <div style={{ textAlign: 'end' }}>
                <div className="num" style={{ fontSize: 20, fontWeight: 700 }}>
                  {durParts.primary}
                </div>
                {durParts.secondary && <div className="field-hint num">{durParts.secondary}</div>}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-hint">{lang === 'ar' ? 'التصنيف' : 'Classification'}</span>
              {preview.classification ? (
                <span className={`chip ${preview.classification === 'Major' ? 'chip-major' : 'chip-minor'}`}>
                  {preview.classification}
                </span>
              ) : (
                <span>–</span>
              )}
            </div>

            {preview.uniqueKey && (
              <div className="field">
                <span className="field-hint">{tr('uniqueKey')}</span>
                <div
                  dir="auto"
                  style={{
                    fontSize: 12,
                    background: 'var(--bg-subtle)',
                    padding: '6px 10px',
                    borderRadius: 6,
                    wordBreak: 'break-word',
                  }}
                >
                  {preview.uniqueKey}
                </div>
              </div>
            )}

            {repeatCount > 0 && (
              <div className="alert-info">
                <Repeat size={16} />
                <span>
                  {lang === 'ar'
                    ? `هذا العطل تكرر ${repeatCount} مرة من قبل (يمكن الحفظ بشكل طبيعي).`
                    : `Recorded ${repeatCount} time(s) before (saving is allowed).`}
                </span>
              </div>
            )}

            {preview.timeInvalid && (
              <div className="alert-warning">
                <AlertCircle size={16} />
                <span>{lang === 'ar' ? 'تأكد أن النهاية بعد البداية.' : 'End time must be after start.'}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
              <button className="btn btn-primary" disabled={submitting} onClick={() => submit(false)}>
                <Save size={16} />
                <span>{tr('save')}</span>
              </button>
              <button className="btn btn-secondary" disabled={submitting} onClick={() => submit(true)}>
                <CheckCircle2 size={16} />
                <span>{tr('saveAndAnother')}</span>
              </button>
              <button className="btn btn-ghost" disabled={submitting} onClick={() => navigate('/breakdowns')}>
                {tr('cancel')}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Quick Add Machine / Technician Modal */}
      {quickModal && (
        <div className="overlay" onClick={() => setQuickModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="card-header">
              <h3 className="card-title">
                {quickModal === 'machine'
                  ? lang === 'ar' ? 'إضافة معدة سريعة' : 'Quick Add Machine'
                  : lang === 'ar' ? 'إضافة فني سريع' : 'Quick Add Technician'}
              </h3>
              <button className="icon-btn" onClick={() => setQuickModal(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field">
                <label className="field-label">
                  {lang === 'ar' ? 'الاسم' : 'Name'} <span className="req">*</span>
                </label>
                <input
                  className="input"
                  autoFocus
                  value={quickName}
                  onChange={(e) => setQuickName(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label">{tr('plant')}</label>
                <select className="select" value={quickPlant} onChange={(e) => setQuickPlant(e.target.value)}>
                  <option value="">—</option>
                  {plants.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              {quickModal === 'machine' && (
                <>
                  <div className="field">
                    <label className="field-label">{tr('department')}</label>
                    <select className="select" value={quickDept} onChange={(e) => setQuickDept(e.target.value)}>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label className="field-label">{tr('machineType')}</label>
                    <select className="select" value={quickType} onChange={(e) => setQuickType(e.target.value)}>
                      {types.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>
            <div className="drawer-footer">
              <button className="btn btn-secondary" onClick={() => setQuickModal(null)}>
                {tr('cancel')}
              </button>
              <button className="btn btn-primary" onClick={handleQuickAdd}>
                {tr('save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
