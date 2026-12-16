import XLSX from 'xlsx';
import { buildBarChartXml, buildComboBarLineChartXml, injectChartsIntoXlsx } from './excelCharts.js';
import {
  ARABIC_MONTHS,
  classifyBreakdown,
  createDaysOffLookup,
  getTodayDateString,
  getUpToDateRange,
} from './rules.js';

function numCell(v, z = '#,##0') {
  return { t: 'n', v: Number(v) || 0, z };
}
function strCell(v) {
  return { t: 's', v: String(v ?? '') };
}
function fNum(formula, cachedValue, z = '#,##0') {
  if (cachedValue === null || cachedValue === undefined || Number.isNaN(cachedValue)) {
    return { t: 's', f: formula, v: '' };
  }
  return { t: 'n', f: formula, v: Number(cachedValue), z };
}
function fStr(formula, cachedValue) {
  return { t: 's', f: formula, v: String(cachedValue ?? '') };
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
    share: blockTotalMinor === null ? (totalCnt > 0 ? 1 : 0) : blockTotalMinor > 0 ? minorDur / blockTotalMinor : 0,
    mttr: minorCnt > 0 ? minorDur / minorCnt : null,
    mtbf: minorCnt > 0 ? (availMin - minorDur) / minorCnt : null,
    majorShare: totalCnt > 0 ? majorCnt / totalCnt : 0,
    minorShare: totalCnt > 0 ? minorCnt / totalCnt : 0,
    prodYesShare: totalCnt > 0 ? prodYesCnt / totalCnt : 0,
    prodNoShare: totalCnt > 0 ? prodNoCnt / totalCnt : 0,
  };
}

/**
 * Builds an Analysis worksheet (UTD or Monthly) with 100% LIVE Excel formulas (SUMIFS / AVERAGEIFS / COUNTIFS / IFERROR)
 * referencing 'Breakdown Log' and 'Days Off'.
 */
function buildLiveAnalysisSheet({
  isMonthly,
  isAllYears,
  selectedYear,
  selectedMonth,
  periodMeta,
  entitiesMap,
  records,
  availMin,
  settings,
  logEndRow,
  daysOffEndRow,
}) {
  const LOG = `'Breakdown Log'`;
  const DO = `'Days Off'`;
  const rS = 3;
  const rE = logEndRow;
  const hrs = settings.hours_per_day;

  const rngPlant = `${LOG}!$B$${rS}:$B$${rE}`;
  const rngYear = `${LOG}!$C$${rS}:$C$${rE}`;
  const rngMonth = `${LOG}!$D$${rS}:$D$${rE}`;
  const rngDept = `${LOG}!$G$${rS}:$G$${rE}`;
  const rngType = `${LOG}!$H$${rS}:$H$${rE}`;
  const rngMach = `${LOG}!$I$${rS}:$I$${rE}`;
  const rngTech = `${LOG}!$J$${rS}:$J$${rE}`;
  const rngCls = `${LOG}!$K$${rS}:$K$${rE}`;
  const rngDur = `${LOG}!$M$${rS}:$M$${rE}`;
  const rngProd = `${LOG}!$O$${rS}:$O$${rE}`;

  const aoa = [];
  // Row 1: Meta labels
  if (isMonthly) {
    aoa.push(['Year', 'Month', 'Working days', 'Working minutes', '', '']);
    aoa.push([
      numCell(selectedYear, '0'),
      strCell(ARABIC_MONTHS[selectedMonth - 1]),
      fNum(`SUMIFS(${DO}!$E$2:$E$${daysOffEndRow},${DO}!$A$2:$A$${daysOffEndRow},A2,${DO}!$B$2:$B$${daysOffEndRow},B2)`, periodMeta.workingDays, '#,##0'),
      fNum(`C2*${hrs}*60`, availMin, '#,##0'),
    ]);
  } else {
    aoa.push(['Year', 'Start date', 'End date', 'Working days', 'UTD Working minutes']);
    const wdFormula = isAllYears
      ? `SUM(${DO}!$E$2:$E$${daysOffEndRow})`
      : `SUMIFS(${DO}!$E$2:$E$${daysOffEndRow},${DO}!$A$2:$A$${daysOffEndRow},A2)`;
    aoa.push([
      isAllYears ? strCell('All') : numCell(selectedYear, '0'),
      strCell(periodMeta.from),
      strCell(periodMeta.to),
      fNum(wdFormula, periodMeta.workingDays, '#,##0'),
      fNum(`D2*${hrs}*60`, availMin, '#,##0'),
    ]);
  }
  aoa.push([]); // Row 3 spacer

  const availCellRef = isMonthly ? '$D$2' : '$E$2';

  const blocks = [
    { key: 'plant', label: 'Plant', fk: 'plant_id', rng: rngPlant, list: entitiesMap.plants },
    { key: 'department', label: 'Department', fk: 'department_id', rng: rngDept, list: entitiesMap.departments },
    { key: 'machine_type', label: 'Machine type', fk: 'machine_type_id', rng: rngType, list: entitiesMap.machineTypes },
    { key: 'machine', label: 'Machine No.', fk: 'machine_id', rng: rngMach, list: entitiesMap.machines },
    { key: 'technician', label: 'Responsibility', fk: 'technician_id', rng: rngTech, list: entitiesMap.technicians },
    { key: 'overall', label: 'All utilities', fk: null, rng: null, list: [{ id: null, name: 'All utilities' }] },
  ];

  let totalMinorAll = 0;
  for (const r of records) {
    if (classifyBreakdown(Number(r.duration_minutes) || 0, settings) === 'Minor') {
      totalMinorAll += Number(r.duration_minutes) || 0;
    }
  }

  const metaCoords = {};

  for (const blk of blocks) {
    // Band header
    aoa.push([
      '',
      '',
      'General', '', '', '',
      'Major breakdown', '', '',
      'Normal breakdown', '', '',
      'Breakdowns affect on production', '', '',
      'Breakdowns not affect on production', '', '',
    ]);
    // Column headers
    aoa.push([
      isMonthly ? 'Month' : 'Year',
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

    const startRow = aoa.length + 1; // 1-based Excel row
    const endRow = startRow + blk.list.length - 1;
    const totalRow = blk.fk ? endRow + 1 : endRow;
    metaCoords[blk.key] = { startRow, endRow, totalRow };

    const buildCriteria = (rowIdx, extraPairs = []) => {
      const pairs = [];
      if (!isAllYears) pairs.push(`${rngYear},$A$2`);
      if (isMonthly) pairs.push(`${rngMonth},$B$2`);
      if (blk.rng) pairs.push(`${blk.rng},B${rowIdx}`);
      for (const p of extraPairs) pairs.push(p);
      return pairs.join(',');
    };

    for (let i = 0; i < blk.list.length; i++) {
      const ent = blk.list[i];
      const r = startRow + i;
      const items = blk.fk ? records.filter((rec) => Number(rec[blk.fk]) === Number(ent.id)) : records;
      const m = calcMetrics(items, availMin, blk.fk ? totalMinorAll : null, settings);

      const critMinor = buildCriteria(r, [`${rngCls},"Minor"`]);
      const critMajor = buildCriteria(r, [`${rngCls},"Major"`]);
      const critProdYes = buildCriteria(r, [`${rngProd},"نعم"`]);
      const critProdNo = buildCriteria(r, [`${rngProd},"لا"`]);

      aoa.push([
        isMonthly ? fStr('$B$2', ARABIC_MONTHS[selectedMonth - 1]) : isAllYears ? strCell('All') : fNum('$A$2', selectedYear, '0'),
        strCell(ent.name),
        fNum(`SUMIFS(${rngDur},${critMinor})`, m.minorDur, '#,##0'),
        fNum(blk.fk ? `IFERROR(C${r}/$C$${totalRow},0)` : '1', m.share, '0.0%'),
        fNum(`IFERROR(AVERAGEIFS(${rngDur},${critMinor}),"")`, m.mttr, '0.0'),
        fNum(`IFERROR((${availCellRef}-C${r})/K${r},"")`, m.mtbf, '#,##0.0'),
        fNum(`SUMIFS(${rngDur},${critMajor})`, m.majorDur, '#,##0'),
        fNum(`COUNTIFS(${critMajor})`, m.majorCnt, '#,##0'),
        fNum(`IFERROR(H${r}/(H${r}+K${r}),0)`, m.majorShare, '0.0%'),
        fNum(`SUMIFS(${rngDur},${critMinor})`, m.minorDur, '#,##0'),
        fNum(`COUNTIFS(${critMinor})`, m.minorCnt, '#,##0'),
        fNum(`IFERROR(K${r}/(H${r}+K${r}),0)`, m.minorShare, '0.0%'),
        fNum(`SUMIFS(${rngDur},${critProdYes})`, m.prodYesDur, '#,##0'),
        fNum(`COUNTIFS(${critProdYes})`, m.prodYesCnt, '#,##0'),
        fNum(`IFERROR(N${r}/(N${r}+Q${r}),0)`, m.prodYesShare, '0.0%'),
        fNum(`SUMIFS(${rngDur},${critProdNo})`, m.prodNoDur, '#,##0'),
        fNum(`COUNTIFS(${critProdNo})`, m.prodNoCnt, '#,##0'),
        fNum(`IFERROR(Q${r}/(N${r}+Q${r}),0)`, m.prodNoShare, '0.0%'),
      ]);
    }

    if (blk.fk) {
      const tot = calcMetrics(records, availMin, null, settings);
      const t = totalRow;
      aoa.push([
        '',
        strCell('Total'),
        fNum(`SUM(C${startRow}:C${endRow})`, tot.minorDur, '#,##0'),
        fNum(`IFERROR(SUM(D${startRow}:D${endRow}),1)`, 1, '0.0%'),
        fNum(`IFERROR(C${t}/K${t},"")`, tot.mttr, '0.0'),
        fNum(`IFERROR((${availCellRef}-C${t})/K${t},"")`, tot.mtbf, '#,##0.0'),
        fNum(`SUM(G${startRow}:G${endRow})`, tot.majorDur, '#,##0'),
        fNum(`SUM(H${startRow}:H${endRow})`, tot.majorCnt, '#,##0'),
        fNum(`IFERROR(H${t}/(H${t}+K${t}),0)`, tot.majorShare, '0.0%'),
        fNum(`SUM(J${startRow}:J${endRow})`, tot.minorDur, '#,##0'),
        fNum(`SUM(K${startRow}:K${endRow})`, tot.minorCnt, '#,##0'),
        fNum(`IFERROR(K${t}/(H${t}+K${t}),0)`, tot.minorShare, '0.0%'),
        fNum(`SUM(M${startRow}:M${endRow})`, tot.prodYesDur, '#,##0'),
        fNum(`SUM(N${startRow}:N${endRow})`, tot.prodYesCnt, '#,##0'),
        fNum(`IFERROR(N${t}/(N${t}+Q${t}),0)`, tot.prodYesShare, '0.0%'),
        fNum(`SUM(P${startRow}:P${endRow})`, tot.prodNoDur, '#,##0'),
        fNum(`SUM(Q${startRow}:Q${endRow})`, tot.prodNoCnt, '#,##0'),
        fNum(`IFERROR(Q${t}/(N${t}+Q${t}),0)`, tot.prodNoShare, '0.0%'),
      ]);
    }

    aoa.push([]);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 11 }, { wch: 28 },
    { wch: 16 }, { wch: 9 }, { wch: 12 }, { wch: 13 },
    { wch: 14 }, { wch: 10 }, { wch: 9 },
    { wch: 14 }, { wch: 10 }, { wch: 9 },
    { wch: 16 }, { wch: 10 }, { wch: 9 },
    { wch: 16 }, { wch: 10 }, { wch: 9 },
  ];
  return { ws, metaCoords };
}

export async function buildFullExcelWorkbook(db, settings, { yearParam, monthParam }) {
  const today = getTodayDateString();
  const isAllYears = String(yearParam || '').toLowerCase() === 'all';
  const hrs = settings.hours_per_day;
  const threshold = settings.classification_threshold_minutes;
  const op = settings.classification_boundary_rule === 'major' ? '>=' : '>';

  const [plants, departments, machineTypes, machines, technicians, dupNotesRows, daysOffLookup] = await Promise.all([
    db.all('SELECT id, name FROM plants ORDER BY id ASC'),
    db.all('SELECT id, name FROM departments ORDER BY id ASC'),
    db.all('SELECT id, name FROM machine_types ORDER BY id ASC'),
    db.all('SELECT id, name FROM machines ORDER BY id ASC'),
    db.all('SELECT id, name FROM technicians ORDER BY id ASC'),
    db.all('SELECT unique_key, root_cause_action_plan FROM duplicate_notes'),
    createDaysOffLookup(db),
  ]);

  // PERFORMANCE: availability is answered from the preloaded days-off table (no per-month DB queries)
  const getAvailableMinutesForMonth = async (_db, y, m, h) => daysOffLookup.forMonth(y, m, h);
  const getAvailableMinutesForUpToDate = async (_db, y, from, to, h) => daysOffLookup.forUpToDate(y, from, to, h);

  const entitiesMap = { plants, departments, machineTypes, machines, technicians };
  const notesMap = Object.fromEntries(dupNotesRows.map((n) => [n.unique_key, n.root_cause_action_plan || '']));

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

  const yearsPresent = Array.from(
    new Set(allBreakdowns.map((b) => Number(String(b.breakdown_date).slice(0, 4))).filter(Boolean))
  ).sort((a, b) => a - b);

  const selectedYear = isAllYears
    ? yearsPresent[yearsPresent.length - 1] || new Date().getFullYear()
    : Number(yearParam) || yearsPresent[yearsPresent.length - 1] || new Date().getFullYear();

  const yearRecords = isAllYears
    ? allBreakdowns
    : allBreakdowns.filter((b) => String(b.breakdown_date).startsWith(`${selectedYear}-`));

  let selectedMonth = Number(monthParam);
  if (!selectedMonth || selectedMonth < 1 || selectedMonth > 12) {
    const monthsInYear = yearRecords
      .filter((b) => String(b.breakdown_date).startsWith(`${selectedYear}-`))
      .map((b) => Number(String(b.breakdown_date).slice(5, 7)))
      .filter(Boolean);
    selectedMonth = monthsInYear.length ? Math.max(...monthsInYear) : new Date().getMonth() + 1;
  }

  // Dynamic formula end row (covers all exported rows + 500 extra rows for future manual edits in Excel)
  const logEndRow = Math.max(3 + yearRecords.length + 500, 1000);
  const daysOffYears = yearsPresent.length ? yearsPresent : [selectedYear];
  const daysOffEndRow = 1 + daysOffYears.length * 12;

  // UTD availability
  let utdAvail;
  let utdRange;
  if (isAllYears && yearsPresent.length > 0) {
    let calTotal = 0;
    let offTotal = 0;
    for (const y of yearsPresent) {
      const r = getUpToDateRange(y, today);
      const a = await getAvailableMinutesForUpToDate(db, y, r.from, r.to, hrs);
      calTotal += a.calendar_days;
      offTotal += a.days_off;
    }
    const wd = Math.max(0, calTotal - offTotal);
    utdRange = { from: `${yearsPresent[0]}-01-01`, to: `${yearsPresent[yearsPresent.length - 1]}-12-31` };
    utdAvail = { working_days: wd, available_minutes: Math.round(wd * hrs * 60) };
  } else {
    utdRange = getUpToDateRange(selectedYear, today);
    utdAvail = await getAvailableMinutesForUpToDate(db, selectedYear, utdRange.from, utdRange.to, hrs);
  }

  const wb = XLSX.utils.book_new();

  // ==========================================================
  // SHEET 1: Breakdown Log (with LIVE Classification & Unique Key formulas)
  // ==========================================================
  const logAoA = [
    ['Maintenance Breakdown Log — Live Formulas Enabled (add rows below; formulas auto-extend to row ' + logEndRow + ')'],
    [
      'م', 'المصنع / المنطقة', 'السنة', 'الشهر', 'اليوم', 'التاريخ',
      'القسم', 'نوع المعدة', 'رقم المعدة', 'المسئول عن الحل', 'Breakdown type',
      'توصيف العطل', 'مدة العطل (دقائق)', 'الحل + (قطعة الغيار المستخدمة إن وُجدت)',
      'هل أثر العطل علي الانتاج؟ (نعم / لا)', 'مدة التأثير علي الانتاج', 'Unique key',
      'Start Time', 'End Time',
    ],
  ];

  yearRecords.forEach((r, idx) => {
    const excelRow = idx + 3;
    const dt = String(r.breakdown_date || '');
    const y = Number(dt.slice(0, 4)) || selectedYear;
    const mNum = Number(dt.slice(5, 7)) || 1;
    const dNum = Number(dt.slice(8, 10)) || 1;
    const dur = Number(r.duration_minutes) || 0;
    const cls = classifyBreakdown(dur, settings);

    logAoA.push([
      numCell(idx + 1, '0'),
      strCell(r.plant_name),
      numCell(y, '0'),
      strCell(ARABIC_MONTHS[mNum - 1] || ''),
      numCell(dNum, '0'),
      strCell(dt),
      strCell(r.department_name),
      strCell(r.machine_type_name),
      strCell(r.machine_name),
      strCell(r.technician_name),
      fStr(`IF(M${excelRow}${op}${threshold},"Major","Minor")`, cls),
      strCell(r.description),
      numCell(dur, '#,##0'),
      strCell(r.solution || ''),
      strCell(r.production_effect ? 'نعم' : 'لا'),
      numCell(r.production_effect ? Number(r.production_effect_minutes || 0) : 0, '#,##0'),
      fStr(`I${excelRow}&" | "&L${excelRow}`, `${r.machine_name} | ${r.description}`),
      strCell(r.start_at ? String(r.start_at).replace('T', ' ').slice(0, 16) : ''),
      strCell(r.end_at ? String(r.end_at).replace('T', ' ').slice(0, 16) : ''),
    ]);
  });

  const wsLog = XLSX.utils.aoa_to_sheet(logAoA);
  wsLog['!views'] = [{ rightToLeft: true }];
  wsLog['!cols'] = [
    { wch: 6 }, { wch: 18 }, { wch: 7 }, { wch: 10 }, { wch: 6 }, { wch: 12 },
    { wch: 24 }, { wch: 18 }, { wch: 28 }, { wch: 20 }, { wch: 13 },
    { wch: 36 }, { wch: 14 }, { wch: 36 }, { wch: 14 }, { wch: 14 },
    { wch: 34 }, { wch: 17 }, { wch: 17 },
  ];
  XLSX.utils.book_append_sheet(wb, wsLog, 'Breakdown Log');

  // ==========================================================
  // SHEET 2: UTD Breakdown Analysis (LIVE SUMIFS/AVERAGEIFS/COUNTIFS)
  // ==========================================================
  const { ws: wsUtd, metaCoords: utdCoords } = buildLiveAnalysisSheet({
    isMonthly: false,
    isAllYears,
    selectedYear,
    selectedMonth,
    periodMeta: { from: utdRange.from, to: utdRange.to, workingDays: utdAvail.working_days },
    entitiesMap,
    records: yearRecords,
    availMin: utdAvail.available_minutes,
    settings,
    logEndRow,
    daysOffEndRow,
  });
  XLSX.utils.book_append_sheet(wb, wsUtd, 'UTD Breakdown Analysis');

  // ==========================================================
  // SHEET 3: Monthly Breakdown Analysis (LIVE SUMIFS/AVERAGEIFS/COUNTIFS)
  // ==========================================================
  const mm = String(selectedMonth).padStart(2, '0');
  const monthlyAvail = await getAvailableMinutesForMonth(db, selectedYear, selectedMonth, hrs);
  const monthlyRecords = allBreakdowns.filter((b) => String(b.breakdown_date).startsWith(`${selectedYear}-${mm}`));
  const { ws: wsMonthly } = buildLiveAnalysisSheet({
    isMonthly: true,
    isAllYears: false,
    selectedYear,
    selectedMonth,
    periodMeta: { workingDays: monthlyAvail.working_days },
    entitiesMap,
    records: monthlyRecords,
    availMin: monthlyAvail.available_minutes,
    settings,
    logEndRow,
    daysOffEndRow,
  });
  XLSX.utils.book_append_sheet(wb, wsMonthly, 'Monthly Breakdown Analysis');

  // ==========================================================
  // SHEET 4: Duplicated breakdowns (with LIVE COUNTIF occurrence formula)
  // ==========================================================
  const keyCounts = new Map();
  for (const r of yearRecords) keyCounts.set(r.unique_key, (keyCounts.get(r.unique_key) || 0) + 1);
  const dupRecords = yearRecords
    .filter((r) => (keyCounts.get(r.unique_key) || 0) > 1)
    .sort(
      (a, b) =>
        String(a.machine_type_name).localeCompare(String(b.machine_type_name), 'ar') ||
        String(a.unique_key).localeCompare(String(b.unique_key), 'ar') ||
        String(a.breakdown_date).localeCompare(String(b.breakdown_date))
    );

  const dupAoA = [
    ['Duplicated breakdowns'],
    [
      'نوع المعدة', 'رقم المعدة', 'المسئول عن الحل', 'Breakdown type', 'Date',
      'توصيف العطل', 'مدة العطل (دقائق)', 'الحل + (قطعة الغيار المستخدمة إن وُجدت)',
      'Unique key', 'Occurrences', 'Root cause & action plan',
    ],
  ];
  dupRecords.forEach((r, idx) => {
    const excelRow = idx + 3;
    const rawKey = `${r.machine_name} | ${r.description}`;
    dupAoA.push([
      strCell(r.machine_type_name),
      strCell(r.machine_name),
      strCell(r.technician_name),
      strCell(classifyBreakdown(Number(r.duration_minutes) || 0, settings)),
      strCell(r.breakdown_date),
      strCell(r.description),
      numCell(Number(r.duration_minutes) || 0, '#,##0'),
      strCell(r.solution || ''),
      strCell(rawKey),
      fNum(`COUNTIF('Breakdown Log'!$Q$3:$Q$${logEndRow},I${excelRow})`, keyCounts.get(r.unique_key) || 0, '#,##0'),
      strCell(notesMap[r.unique_key] || ''),
    ]);
  });
  const wsDup = XLSX.utils.aoa_to_sheet(dupAoA);
  wsDup['!views'] = [{ rightToLeft: true }];
  wsDup['!cols'] = [
    { wch: 18 }, { wch: 26 }, { wch: 18 }, { wch: 13 }, { wch: 12 },
    { wch: 36 }, { wch: 14 }, { wch: 36 }, { wch: 30 }, { wch: 12 }, { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDup, 'Duplicated breakdowns');

  // ==========================================================
  // SHEET 5: Summary & graphs (LIVE formulas + 4 Native Excel Charts!)
  // ==========================================================
  const LOG = `'Breakdown Log'`;
  const DO = `'Days Off'`;
  const UTD = `'UTD Breakdown Analysis'`;
  const summaryYear = selectedYear;
  const summaryYearRecs = allBreakdowns.filter((b) => String(b.breakdown_date).startsWith(`${summaryYear}-`));
  const summaryUtdRange = getUpToDateRange(summaryYear, today);
  const summaryUtdAvail = await getAvailableMinutesForUpToDate(db, summaryYear, summaryUtdRange.from, summaryUtdRange.to, hrs);
  const overallUtdRow = utdCoords.overall.startRow;

  const monthAvails = [];
  for (let m = 1; m <= 12; m++) {
    monthAvails.push(await getAvailableMinutesForMonth(db, summaryYear, m, hrs));
  }

  const sumAoA = [];
  // Top-left chart source table (Rows 1..14, Columns A..E) — live formulas!
  sumAoA.push([strCell('Year'), numCell(summaryYear, '0'), strCell('All utilities Monthly Series'), '', '']);
  sumAoA.push(['Month', 'Monthly MTTR', 'UTD MTTR', 'Monthly MTBF', 'UTD MTBF']);

  const overallAllM = calcMetrics(summaryYearRecs, summaryUtdAvail.available_minutes, null, settings);
  for (let m = 1; m <= 12; m++) {
    const r = m + 2; // Excel rows 3..14
    const mName = ARABIC_MONTHS[m - 1];
    const mRecs = summaryYearRecs.filter((rec) => String(rec.breakdown_date).startsWith(`${summaryYear}-${String(m).padStart(2, '0')}`));
    const mmMet = calcMetrics(mRecs, monthAvails[m - 1].available_minutes, null, settings);

    const crit = `${LOG}!$C$3:$C$${logEndRow},$B$1,${LOG}!$D$3:$D$${logEndRow},A${r},${LOG}!$K$3:$K$${logEndRow},"Minor"`;
    const workMinF = `SUMIFS(${DO}!$F$2:$F$${daysOffEndRow},${DO}!$A$2:$A$${daysOffEndRow},$B$1,${DO}!$B$2:$B$${daysOffEndRow},A${r})`;
    sumAoA.push([
      strCell(mName),
      fNum(`IFERROR(AVERAGEIFS(${LOG}!$M$3:$M$${logEndRow},${crit}),"")`, mmMet.mttr, '0.0'),
      fNum(`${UTD}!$E$${overallUtdRow}`, overallAllM.mttr, '0.0'),
      fNum(`IFERROR((${workMinF}-SUMIFS(${LOG}!$M$3:$M$${logEndRow},${crit}))/COUNTIFS(${crit}),"")`, mmMet.mtbf, '#,##0.0'),
      fNum(`${UTD}!$F$${overallUtdRow}`, overallAllM.mtbf, '#,##0.0'),
    ]);
  }

  // Pad rows 15..35 so the 4 charts sit cleanly in G1:X33 with zero overlap over the full grid below!
  while (sumAoA.length < 35) sumAoA.push([]);

  // Row 36..end: Complete Entity x 12-Month MTTR/MTBF Grid with LIVE formulas
  const gridBand = ['No.', 'Category', 'Data', `UTD ${summaryYear}`, ''];
  const gridHdr = ['', '', '', 'MTTR "min"', 'MTBF "min"'];
  for (let m = 0; m < 12; m++) {
    gridBand.push(ARABIC_MONTHS[m], '');
    gridHdr.push('MTTR "min"', 'MTBF "min"');
  }
  sumAoA.push(gridBand); // Row 36
  sumAoA.push(gridHdr); // Row 37

  const summaryEntities = [
    { cat: 'Overall', fk: null, rngCol: null, utdBlock: 'overall', idxInBlock: 0, id: null, name: 'All utilities' },
    ...technicians.map((e, i) => ({ cat: 'Technician', fk: 'technician_id', rngCol: '$J', utdBlock: 'technician', idxInBlock: i, id: e.id, name: e.name })),
    ...plants.map((e, i) => ({ cat: 'Plant', fk: 'plant_id', rngCol: '$B', utdBlock: 'plant', idxInBlock: i, id: e.id, name: e.name })),
    ...departments.map((e, i) => ({ cat: 'Department', fk: 'department_id', rngCol: '$G', utdBlock: 'department', idxInBlock: i, id: e.id, name: e.name })),
    ...machineTypes.map((e, i) => ({ cat: 'Machine Type', fk: 'machine_type_id', rngCol: '$H', utdBlock: 'machine_type', idxInBlock: i, id: e.id, name: e.name })),
    ...machines.map((e, i) => ({ cat: 'Machine', fk: 'machine_id', rngCol: '$I', utdBlock: 'machine', idxInBlock: i, id: e.id, name: e.name })),
  ];

  let rowNo = 1;
  for (const ent of summaryEntities) {
    const excelRow = sumAoA.length + 1;
    const entRecs = ent.fk ? summaryYearRecs.filter((r) => Number(r[ent.fk]) === Number(ent.id)) : summaryYearRecs;
    const utdM = calcMetrics(entRecs, summaryUtdAvail.available_minutes, null, settings);
    const utdRefRow = utdCoords[ent.utdBlock].startRow + ent.idxInBlock;

    const line = [
      numCell(rowNo++, '0'),
      strCell(ent.cat),
      strCell(ent.name),
      fNum(`${UTD}!E${utdRefRow}`, utdM.mttr, '0.0'),
      fNum(`${UTD}!F${utdRefRow}`, utdM.mtbf, '#,##0.0'),
    ];

    for (let m = 1; m <= 12; m++) {
      const mName = ARABIC_MONTHS[m - 1];
      const mRecs = entRecs.filter((r) => String(r.breakdown_date).startsWith(`${summaryYear}-${String(m).padStart(2, '0')}`));
      const mmMet = calcMetrics(mRecs, monthAvails[m - 1].available_minutes, null, settings);

      const entCrit = ent.rngCol ? `,${LOG}!${ent.rngCol}$3:${ent.rngCol}$${logEndRow},$C${excelRow}` : '';
      const crit = `${LOG}!$C$3:$C$${logEndRow},$B$1,${LOG}!$D$3:$D$${logEndRow},"${mName}",${LOG}!$K$3:$K$${logEndRow},"Minor"${entCrit}`;
      const workMinF = `SUMIFS(${DO}!$F$2:$F$${daysOffEndRow},${DO}!$A$2:$A$${daysOffEndRow},$B$1,${DO}!$B$2:$B$${daysOffEndRow},"${mName}")`;

      line.push(
        fNum(`IFERROR(AVERAGEIFS(${LOG}!$M$3:$M$${logEndRow},${crit}),"")`, mmMet.mttr, '0.0'),
        fNum(`IFERROR((${workMinF}-SUMIFS(${LOG}!$M$3:$M$${logEndRow},${crit}))/COUNTIFS(${crit}),"")`, mmMet.mtbf, '#,##0.0')
      );
    }
    sumAoA.push(line);
  }

  const wsSum = XLSX.utils.aoa_to_sheet(sumAoA);
  wsSum['!cols'] = [{ wch: 11 }, { wch: 14 }, { wch: 26 }, { wch: 14 }, { wch: 14 }, ...Array.from({ length: 24 }, () => ({ wch: 11 }))];
  XLSX.utils.book_append_sheet(wb, wsSum, 'Summary & graphs');

  // ==========================================================
  // SHEET 6: Days Off (LIVE Working days & Working minutes formulas)
  // ==========================================================
  const doAoA = [['Year', 'Month', 'Available days', 'Month Day off', 'Working days', 'Working minutes']];
  for (const y of daysOffYears) {
    for (let m = 1; m <= 12; m++) {
      const r = doAoA.length + 1;
      const info = await getAvailableMinutesForMonth(db, y, m, hrs);
      doAoA.push([
        numCell(y, '0'),
        strCell(ARABIC_MONTHS[m - 1]),
        numCell(info.calendar_days, '0'),
        numCell(info.days_off, '0.#'),
        fNum(`C${r}-D${r}`, info.working_days, '#,##0.#'),
        fNum(`E${r}*${hrs}*60`, info.available_minutes, '#,##0'),
      ]);
    }
  }
  const wsDaysOff = XLSX.utils.aoa_to_sheet(doAoA);
  wsDaysOff['!cols'] = [{ wch: 8 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsDaysOff, 'Days Off');

  // Write base .xlsx with all live formulas
  const baseBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  // Inject 4 REAL Native Microsoft Excel Charts onto Sheet 5 ("Summary & graphs")!
  const pS = utdCoords.plant.startRow;
  const pE = utdCoords.plant.endRow;
  const SUM = `'Summary & graphs'`;

  const charts = [
    {
      // Chart 1: Monthly MTTR (bars) + UTD MTTR (dashed line)
      fromCol: 6, fromRow: 0, toCol: 14, toRow: 15,
      xml: buildComboBarLineChartXml({
        title: `All utilities — Monthly MTTR (${summaryYear})`,
        catRef: `${SUM}!$A$3:$A$14`,
        barName: 'Monthly MTTR (min)',
        barRef: `${SUM}!$B$3:$B$14`,
        barColor: '18181B',
        lineName: 'Up-to-date MTTR',
        lineRef: `${SUM}!$C$3:$C$14`,
        lineColor: 'E11D48',
      }),
    },
    {
      // Chart 2: Monthly MTBF (bars) + UTD MTBF (dashed line)
      fromCol: 15, fromRow: 0, toCol: 23, toRow: 15,
      xml: buildComboBarLineChartXml({
        title: `All utilities — Monthly MTBF (${summaryYear})`,
        catRef: `${SUM}!$A$3:$A$14`,
        barName: 'Monthly MTBF (min)',
        barRef: `${SUM}!$D$3:$D$14`,
        barColor: '16A34A',
        lineName: 'Up-to-date MTBF',
        lineRef: `${SUM}!$E$3:$E$14`,
        lineColor: '18181B',
      }),
    },
    {
      // Chart 3: Repair Time by Plant
      fromCol: 6, fromRow: 17, toCol: 14, toRow: 32,
      xml: buildBarChartXml({
        title: `Repair Time by Plant (min) — ${isAllYears ? 'All Years' : selectedYear}`,
        catRef: `${UTD}!$B$${pS}:$B$${pE}`,
        series: [{ name: 'Repair Time (min)', ref: `${UTD}!$C$${pS}:$C$${pE}`, color: '16A34A' }],
      }),
    },
    {
      // Chart 4: Major vs Minor Breakdowns by Plant (Stacked)
      fromCol: 15, fromRow: 17, toCol: 23, toRow: 32,
      xml: buildBarChartXml({
        title: `Major vs Minor by Plant — ${isAllYears ? 'All Years' : selectedYear}`,
        catRef: `${UTD}!$B$${pS}:$B$${pE}`,
        stacked: true,
        series: [
          { name: 'Minor', ref: `${UTD}!$K$${pS}:$K$${pE}`, color: '16A34A' },
          { name: 'Major', ref: `${UTD}!$H$${pS}:$H$${pE}`, color: 'E11D48' },
        ],
      }),
    },
  ];

  const finalBuf = await injectChartsIntoXlsx(baseBuf, 5, charts);
  const suffix = isAllYears ? 'all-years' : String(selectedYear);
  const filename = `Maintenance-Breakdown-Analysis-${suffix}.xlsx`;
  return { buf: finalBuf, filename };
}
