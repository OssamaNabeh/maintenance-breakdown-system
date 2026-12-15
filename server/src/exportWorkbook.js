import XLSX from 'xlsx';
import {
  ARABIC_MONTHS,
  classifyBreakdown,
  getAvailableMinutesForMonth,
  getAvailableMinutesForUpToDate,
  getCalendarDays,
  getTodayDateString,
  getUpToDateRange,
} from './rules.js';

function round1(n) {
  return n == null ? '' : Math.round(n * 10) / 10;
}
function round2(n) {
  return n == null ? '' : Math.round(n * 100) / 100;
}
function pctStr(ratio) {
  return ratio == null ? '' : `${(ratio * 100).toFixed(1)}%`;
}

function calcMetrics(items, availMin, blockTotalMinor, settings) {
  let minorDur = 0;
  let minorCnt = 0;
  let majorDur = 0;
  let majorCnt = 0;
  let prodYesDur = 0;
  let prodYesCnt = 0;
  let prodNoDur = 0;
  let prodNoCnt = 0;

  for (const r of items) {
    const dur = Number(r.duration_minutes) || 0;
    const cls = classifyBreakdown(dur, settings);
    if (cls === 'Major') {
      majorDur += dur;
      majorCnt += 1;
    } else {
      minorDur += dur;
      minorCnt += 1;
    }
    if (r.production_effect) {
      prodYesDur += dur;
      prodYesCnt += 1;
    } else {
      prodNoDur += dur;
      prodNoCnt += 1;
    }
  }

  const totalCnt = minorCnt + majorCnt;
  return {
    totalCnt,
    minorDur,
    minorCnt,
    majorDur,
    majorCnt,
    prodYesDur,
    prodYesCnt,
    prodNoDur,
    prodNoCnt,
    share: blockTotalMinor === null ? (totalCnt > 0 ? 1 : null) : blockTotalMinor > 0 ? minorDur / blockTotalMinor : null,
    mttr: minorCnt > 0 ? minorDur / minorCnt : null,
    mtbf: minorCnt > 0 ? (availMin - minorDur) / minorCnt : null,
    majorShare: totalCnt > 0 ? majorCnt / totalCnt : null,
    minorShare: totalCnt > 0 ? minorCnt / totalCnt : null,
    prodYesShare: totalCnt > 0 ? prodYesCnt / totalCnt : null,
    prodNoShare: totalCnt > 0 ? prodNoCnt / totalCnt : null,
  };
}

function buildAnalysisSheetAoA(titlePeriodCols, periodMeta, entitiesMap, records, availMin, settings) {
  const aoa = [];
  // Meta header
  aoa.push(periodMeta);
  aoa.push([]);

  const blocks = [
    { label: 'Plant', fk: 'plant_id', list: entitiesMap.plants },
    { label: 'Department', fk: 'department_id', list: entitiesMap.departments },
    { label: 'Machine type', fk: 'machine_type_id', list: entitiesMap.machineTypes },
    { label: 'Machine No.', fk: 'machine_id', list: entitiesMap.machines },
    { label: 'Responsibility', fk: 'technician_id', list: entitiesMap.technicians },
    { label: 'All utilities', fk: null, list: [{ id: null, name: 'All utilities' }] },
  ];

  let totalMinorAll = 0;
  for (const r of records) {
    if (classifyBreakdown(Number(r.duration_minutes) || 0, settings) === 'Minor') {
      totalMinorAll += Number(r.duration_minutes) || 0;
    }
  }

  for (const blk of blocks) {
    // Group band row
    aoa.push([
      ...titlePeriodCols.map(() => ''),
      '',
      'General', '', '', '',
      'Major breakdown', '', '',
      'Normal breakdown', '', '',
      'Breakdowns affect on production', '', '',
      'Breakdowns not affect on production', '', '',
    ]);

    // Column header row
    aoa.push([
      ...titlePeriodCols.map((c) => c.header),
      blk.label,
      'Repair Time "min"',
      '%',
      'MTTR "min"',
      'MTBF "min"',
      'Duration of breakdown',
      'No. of breakdown',
      '%',
      'Duration of breakdown',
      'No. of breakdown',
      '%',
      'Total effect time on production',
      'No. of breakdown',
      '%',
      'Total no effect time on production',
      'No. of breakdown',
      '%',
    ]);

    for (const ent of blk.list) {
      const items = blk.fk ? records.filter((r) => Number(r[blk.fk]) === Number(ent.id)) : records;
      const m = calcMetrics(items, availMin, blk.fk ? totalMinorAll : null, settings);
      aoa.push([
        ...titlePeriodCols.map((c) => c.value),
        ent.name,
        m.minorDur,
        pctStr(m.share),
        round2(m.mttr),
        round2(m.mtbf),
        m.majorDur,
        m.majorCnt,
        pctStr(m.majorShare),
        m.minorDur,
        m.minorCnt,
        pctStr(m.minorShare),
        m.prodYesDur,
        m.prodYesCnt,
        pctStr(m.prodYesShare),
        m.prodNoDur,
        m.prodNoCnt,
        pctStr(m.prodNoShare),
      ]);
    }

    if (blk.fk) {
      const tot = calcMetrics(records, availMin, null, settings);
      aoa.push([
        ...titlePeriodCols.map(() => ''),
        'Total',
        tot.minorDur,
        '100.0%',
        round2(tot.mttr),
        round2(tot.mtbf),
        tot.majorDur,
        tot.majorCnt,
        pctStr(tot.majorShare),
        tot.minorDur,
        tot.minorCnt,
        pctStr(tot.minorShare),
        tot.prodYesDur,
        tot.prodYesCnt,
        pctStr(tot.prodYesShare),
        tot.prodNoDur,
        tot.prodNoCnt,
        pctStr(tot.prodNoShare),
      ]);
    }

    aoa.push([]);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    ...titlePeriodCols.map(() => ({ wch: 11 })),
    { wch: 28 },
    { wch: 16 }, { wch: 9 }, { wch: 12 }, { wch: 13 },
    { wch: 14 }, { wch: 10 }, { wch: 9 },
    { wch: 14 }, { wch: 10 }, { wch: 9 },
    { wch: 16 }, { wch: 10 }, { wch: 9 },
    { wch: 16 }, { wch: 10 }, { wch: 9 },
  ];
  return ws;
}

export async function buildFullExcelWorkbook(db, settings, { yearParam, monthParam }) {
  const today = getTodayDateString();
  const isAllYears = String(yearParam || '').toLowerCase() === 'all';

  // Fetch all reference tables once
  const [plants, departments, machineTypes, machines, technicians, dupNotesRows] = await Promise.all([
    db.all('SELECT id, name FROM plants ORDER BY id ASC'),
    db.all('SELECT id, name FROM departments ORDER BY id ASC'),
    db.all('SELECT id, name FROM machine_types ORDER BY id ASC'),
    db.all('SELECT id, name FROM machines ORDER BY id ASC'),
    db.all('SELECT id, name FROM technicians ORDER BY id ASC'),
    db.all('SELECT unique_key, root_cause_action_plan FROM duplicate_notes'),
  ]);

  const entitiesMap = { plants, departments, machineTypes, machines, technicians };
  const notesMap = Object.fromEntries(dupNotesRows.map((n) => [n.unique_key, n.root_cause_action_plan || '']));

  // Fetch full joined active breakdowns (any size!)
  const allBreakdowns = await db.all(
    `SELECT b.*,
            p.name AS plant_name,
            d.name AS department_name,
            mt.name AS machine_type_name,
            t.name AS technician_name
     FROM breakdowns b
     JOIN plants p ON p.id = b.plant_id
     JOIN departments d ON d.id = b.department_id
     JOIN machine_types mt ON mt.id = b.machine_type_id
     JOIN technicians t ON t.id = b.technician_id
     WHERE b.status = 'active'
     ORDER BY b.breakdown_date ASC, b.id ASC`
  );

  // Determine target year for UTD/Monthly/Summary sheets
  const yearsPresent = Array.from(
    new Set(allBreakdowns.map((b) => Number(String(b.breakdown_date).slice(0, 4))).filter(Boolean))
  ).sort((a, b) => a - b);

  const selectedYear = isAllYears
    ? yearsPresent[yearsPresent.length - 1] || new Date().getFullYear()
    : Number(yearParam) || yearsPresent[yearsPresent.length - 1] || new Date().getFullYear();

  const yearRecords = isAllYears
    ? allBreakdowns
    : allBreakdowns.filter((b) => String(b.breakdown_date).startsWith(`${selectedYear}-`));

  // Determine target month for Monthly sheet (selected month or latest month with data in selectedYear)
  let selectedMonth = Number(monthParam);
  if (!selectedMonth || selectedMonth < 1 || selectedMonth > 12) {
    const monthsInYear = yearRecords
      .filter((b) => String(b.breakdown_date).startsWith(`${selectedYear}-`))
      .map((b) => Number(String(b.breakdown_date).slice(5, 7)))
      .filter(Boolean);
    selectedMonth = monthsInYear.length ? Math.max(...monthsInYear) : new Date().getMonth() + 1;
  }

  // Compute UTD availability
  let utdAvail;
  let utdRange;
  if (isAllYears && yearsPresent.length > 0) {
    let calTotal = 0;
    let offTotal = 0;
    for (const y of yearsPresent) {
      const r = getUpToDateRange(y, today);
      const a = await getAvailableMinutesForUpToDate(db, y, r.from, r.to, settings.hours_per_day);
      calTotal += a.calendar_days;
      offTotal += a.days_off;
    }
    const wd = Math.max(0, calTotal - offTotal);
    utdRange = { from: `${yearsPresent[0]}-01-01`, to: `${yearsPresent[yearsPresent.length - 1]}-12-31` };
    utdAvail = { working_days: wd, available_minutes: Math.round(wd * settings.hours_per_day * 60) };
  } else {
    utdRange = getUpToDateRange(selectedYear, today);
    utdAvail = await getAvailableMinutesForUpToDate(db, selectedYear, utdRange.from, utdRange.to, settings.hours_per_day);
  }

  const wb = XLSX.utils.book_new();

  // ==========================================================
  // SHEET 1: Breakdown Log (exact original columns — handles any row count!)
  // ==========================================================
  const logRows = yearRecords.map((r, idx) => {
    const dt = String(r.breakdown_date || '');
    const y = Number(dt.slice(0, 4)) || '';
    const mNum = Number(dt.slice(5, 7)) || 0;
    const dNum = Number(dt.slice(8, 10)) || '';
    const dur = Number(r.duration_minutes) || 0;
    return {
      'م': idx + 1,
      'المصنع / المنطقة': r.plant_name,
      'السنة': y,
      'الشهر': mNum >= 1 && mNum <= 12 ? ARABIC_MONTHS[mNum - 1] : '',
      'اليوم': dNum,
      'التاريخ': dt,
      'القسم': r.department_name,
      'نوع المعدة': r.machine_type_name,
      'رقم المعدة': r.machine_name,
      'المسئول عن الحل': r.technician_name,
      'Breakdown type': classifyBreakdown(dur, settings),
      'توصيف العطل': r.description,
      'مدة العطل (دقائق)': dur,
      'الحل + (قطعة الغيار المستخدمة إن وُجدت)': r.solution || '',
      'هل أثر العطل علي الانتاج؟ (نعم / لا)': r.production_effect ? 'نعم' : 'لا',
      'مدة التأثير علي الانتاج': r.production_effect ? Number(r.production_effect_minutes || 0) : 0,
      'Unique key': r.unique_key,
      'Start Time': r.start_at ? String(r.start_at).replace('T', ' ').slice(0, 16) : '',
      'End Time': r.end_at ? String(r.end_at).replace('T', ' ').slice(0, 16) : '',
    };
  });

  const wsLog = XLSX.utils.json_to_sheet(logRows);
  wsLog['!views'] = [{ rightToLeft: true }];
  wsLog['!cols'] = [
    { wch: 6 }, { wch: 18 }, { wch: 7 }, { wch: 10 }, { wch: 6 }, { wch: 12 },
    { wch: 24 }, { wch: 18 }, { wch: 28 }, { wch: 20 }, { wch: 13 },
    { wch: 36 }, { wch: 14 }, { wch: 36 }, { wch: 14 }, { wch: 14 },
    { wch: 34 }, { wch: 17 }, { wch: 17 },
  ];
  XLSX.utils.book_append_sheet(wb, wsLog, 'Breakdown Log');

  // ==========================================================
  // SHEET 2: UTD Breakdown Analysis (all 6 blocks x 16 columns)
  // ==========================================================
  const wsUtd = buildAnalysisSheetAoA(
    [{ header: 'Year', value: isAllYears ? 'All Years' : selectedYear }],
    ['Start date', utdRange.from, 'End date', utdRange.to, 'Working days', utdAvail.working_days, 'UTD Working minutes', utdAvail.available_minutes],
    entitiesMap,
    yearRecords,
    utdAvail.available_minutes,
    settings
  );
  XLSX.utils.book_append_sheet(wb, wsUtd, 'UTD Breakdown Analysis');

  // ==========================================================
  // SHEET 3: Monthly Breakdown Analysis (all 6 blocks x 16 columns)
  // ==========================================================
  const mm = String(selectedMonth).padStart(2, '0');
  const monthlyAvail = await getAvailableMinutesForMonth(db, selectedYear, selectedMonth, settings.hours_per_day);
  const monthlyRecords = allBreakdowns.filter((b) => String(b.breakdown_date).startsWith(`${selectedYear}-${mm}`));
  const wsMonthly = buildAnalysisSheetAoA(
    [
      { header: 'Year', value: selectedYear },
      { header: 'Month', value: ARABIC_MONTHS[selectedMonth - 1] },
    ],
    ['Year', selectedYear, 'Month', ARABIC_MONTHS[selectedMonth - 1], 'Working days', monthlyAvail.working_days, 'Working minutes', monthlyAvail.available_minutes],
    entitiesMap,
    monthlyRecords,
    monthlyAvail.available_minutes,
    settings
  );
  XLSX.utils.book_append_sheet(wb, wsMonthly, 'Monthly Breakdown Analysis');

  // ==========================================================
  // SHEET 4: Duplicated breakdowns (exact original columns)
  // ==========================================================
  const keyCounts = new Map();
  for (const r of yearRecords) {
    keyCounts.set(r.unique_key, (keyCounts.get(r.unique_key) || 0) + 1);
  }
  const dupRecords = yearRecords
    .filter((r) => (keyCounts.get(r.unique_key) || 0) > 1)
    .sort((a, b) =>
      String(a.machine_type_name).localeCompare(String(b.machine_type_name), 'ar') ||
      String(a.unique_key).localeCompare(String(b.unique_key), 'ar') ||
      String(a.breakdown_date).localeCompare(String(b.breakdown_date))
    );

  const dupRows = dupRecords.map((r) => ({
    'نوع المعدة': r.machine_type_name,
    'رقم المعدة': r.machine_name,
    'المسئول عن الحل': r.technician_name,
    'Breakdown type': classifyBreakdown(Number(r.duration_minutes) || 0, settings),
    'Date': r.breakdown_date,
    'توصيف العطل': r.description,
    'مدة العطل (دقائق)': Number(r.duration_minutes) || 0,
    'الحل + (قطعة الغيار المستخدمة إن وُجدت)': r.solution || '',
    'Occurrences': keyCounts.get(r.unique_key) || 0,
    'Root cause & action plan': notesMap[r.unique_key] || '',
  }));

  const wsDup = XLSX.utils.json_to_sheet(
    dupRows.length
      ? dupRows
      : [{ 'ملاحظة': 'لا توجد أعطال متكررة في الفترة المحددة' }]
  );
  wsDup['!views'] = [{ rightToLeft: true }];
  wsDup['!cols'] = [
    { wch: 18 }, { wch: 26 }, { wch: 18 }, { wch: 13 }, { wch: 12 },
    { wch: 36 }, { wch: 14 }, { wch: 36 }, { wch: 12 }, { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDup, 'Duplicated breakdowns');

  // ==========================================================
  // SHEET 5: Summary & graphs (MTTR / MTBF grid across UTD + 12 months)
  // ==========================================================
  const summaryYear = selectedYear;
  const summaryYearRecs = allBreakdowns.filter((b) => String(b.breakdown_date).startsWith(`${summaryYear}-`));
  const summaryUtdRange = getUpToDateRange(summaryYear, today);
  const summaryUtdAvail = await getAvailableMinutesForUpToDate(db, summaryYear, summaryUtdRange.from, summaryUtdRange.to, settings.hours_per_day);
  const monthAvails = [];
  for (let m = 1; m <= 12; m++) {
    monthAvails.push(await getAvailableMinutesForMonth(db, summaryYear, m, settings.hours_per_day));
  }

  const sumAoA = [];
  const topRow = ['No.', 'Category', 'Data', `UTD ${summaryYear}`, ''];
  const subRow = ['', '', '', 'MTTR "min"', 'MTBF "min"'];
  for (let m = 0; m < 12; m++) {
    topRow.push(ARABIC_MONTHS[m], '');
    subRow.push('MTTR "min"', 'MTBF "min"');
  }
  sumAoA.push(topRow);
  sumAoA.push(subRow);

  const summaryEntities = [
    { cat: 'Overall', fk: null, id: null, name: 'All utilities' },
    ...technicians.map((e) => ({ cat: 'Technician', fk: 'technician_id', id: e.id, name: e.name })),
    ...plants.map((e) => ({ cat: 'Plant', fk: 'plant_id', id: e.id, name: e.name })),
    ...departments.map((e) => ({ cat: 'Department', fk: 'department_id', id: e.id, name: e.name })),
    ...machineTypes.map((e) => ({ cat: 'Machine Type', fk: 'machine_type_id', id: e.id, name: e.name })),
    ...machines.map((e) => ({ cat: 'Machine', fk: 'machine_id', id: e.id, name: e.name })),
  ];

  let rowNo = 1;
  for (const ent of summaryEntities) {
    const entRecs = ent.fk ? summaryYearRecs.filter((r) => Number(r[ent.fk]) === Number(ent.id)) : summaryYearRecs;
    const utdM = calcMetrics(entRecs, summaryUtdAvail.available_minutes, null, settings);
    const line = [rowNo++, ent.cat, ent.name, round1(utdM.mttr), round1(utdM.mtbf)];
    for (let m = 1; m <= 12; m++) {
      const mPrefix = `${summaryYear}-${String(m).padStart(2, '0')}`;
      const mRecs = entRecs.filter((r) => String(r.breakdown_date).startsWith(mPrefix));
      const mmMet = calcMetrics(mRecs, monthAvails[m - 1].available_minutes, null, settings);
      line.push(round1(mmMet.mttr), round1(mmMet.mtbf));
    }
    sumAoA.push(line);
  }

  const wsSum = XLSX.utils.aoa_to_sheet(sumAoA);
  wsSum['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 28 }, ...Array.from({ length: 26 }, () => ({ wch: 11 }))];
  XLSX.utils.book_append_sheet(wb, wsSum, 'Summary & graphs');

  // ==========================================================
  // SHEET 6: Days Off (Availability table)
  // ==========================================================
  const daysOffYears = yearsPresent.length ? yearsPresent : [selectedYear];
  const doRows = [];
  for (const y of daysOffYears) {
    for (let m = 1; m <= 12; m++) {
      const info = await getAvailableMinutesForMonth(db, y, m, settings.hours_per_day);
      doRows.push({
        Year: y,
        Month: ARABIC_MONTHS[m - 1],
        'Available days': info.calendar_days,
        'Month Day off': info.days_off,
        'Working days': info.working_days,
        'Working minutes': info.available_minutes,
      });
    }
  }
  const wsDaysOff = XLSX.utils.json_to_sheet(doRows);
  wsDaysOff['!cols'] = [{ wch: 8 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsDaysOff, 'Days Off');

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const suffix = isAllYears ? 'all-years' : String(selectedYear);
  const filename = `Maintenance-Breakdown-Analysis-${suffix}.xlsx`;
  return { buf, filename };
}
