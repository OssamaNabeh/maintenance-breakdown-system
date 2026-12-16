import JSZip from 'jszip';
import XLSX from 'xlsx';
import { ARABIC_MONTHS, createDaysOffLookup, getSettings } from './rules.js';

function numCell(v, z = '#,##0') {
  return { t: 'n', v: Number(v) || 0, z };
}

function strCell(v) {
  return { t: 's', v: String(v ?? '') };
}

function dateSerialCell(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return strCell(isoDate || '');
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  // Excel 1900 date system serial (1900-01-01 = 1, with Lotus 1-2-3 leap-year bug offset -> 1899-12-30 = 0)
  const serial = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
  return { t: 'n', v: serial, z: 'yyyy-mm-dd' };
}

function fNum(formula, cachedValue, z = '#,##0') {
  return { t: 'n', f: formula, v: Number(cachedValue) || 0, z };
}

function fStr(formula, cachedValue) {
  return { t: 's', f: formula, v: String(cachedValue ?? '') };
}

export function getCairoTimestampParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hr = map.hour === '24' ? '00' : map.hour;
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    dateTimeStr: `${map.year}-${map.month}-${map.day} ${hr}:${map.minute}:${map.second} (Africa/Cairo)`,
  };
}

/**
 * Post-processes the generated .xlsx buffer via OpenXML (JSZip) to apply executive-grade formatting:
 * - Right-to-left sheet view + frozen header row (ySplit="1") on all sheets
 * - Corporate dark navy header fill (#0F172A) with crisp white bold typography & wrapped header labels
 * - Subtle hairline borders (#E2E8F0), alternating zebra row tint (#F8FAFC), and comfortable row heights
 * - Preserves every cell's original number/date format (yyyy-mm-dd, #,##0, 0.#)
 */
async function polishWorkbookXml(xlsxBuffer, sheetConfigs) {
  const zip = await JSZip.loadAsync(xlsxBuffer);

  // 1. Extend xl/styles.xml with executive fonts, fills, borders, and mapped cellXfs
  const stylesFile = zip.file('xl/styles.xml');
  let headerXfByBase = new Map();
  let evenRowXfByBase = new Map();
  let oddRowXfByBase = new Map();

  if (stylesFile) {
    let stylesXml = await stylesFile.async('string');

    // Parse existing cellXfs so we preserve numFmtId on every cell
    const cellXfsMatch = stylesXml.match(/<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/);
    if (cellXfsMatch) {
      const existingXfsXml = cellXfsMatch[2];
      const xfTags = existingXfsXml.match(/<xf\b[^>]*(?:\/>|>[\s\S]*?<\/xf>)/g) || [];
      const baseNumFmts = xfTags.map((tag) => {
        const m = tag.match(/numFmtId="(\d+)"/);
        return m ? Number(m[1]) : 0;
      });

      // Inject 2 custom fonts: [baseCount] = White Bold Header (11pt), [baseCount+1] = Dark Body (10.5pt)
      const fontsMatch = stylesXml.match(/<fonts count="(\d+)"([^>]*)>([\s\S]*?)<\/fonts>/);
      const baseFontCount = fontsMatch ? Number(fontsMatch[1]) : 1;
      const headerFontId = baseFontCount;
      const bodyFontId = baseFontCount + 1;
      if (fontsMatch) {
        const newFonts =
          `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Segoe UI"/><family val="2"/></font>` +
          `<font><sz val="10.5"/><color rgb="FF0F172A"/><name val="Segoe UI"/><family val="2"/></font>`;
        stylesXml = stylesXml.replace(
          fontsMatch[0],
          `<fonts count="${baseFontCount + 2}"${fontsMatch[2]}>${fontsMatch[3]}${newFonts}</fonts>`
        );
      }

      // Inject 2 custom fills: [baseFillCount] = Navy Header (#0F172A), [baseFillCount+1] = Soft Zebra (#F8FAFC)
      const fillsMatch = stylesXml.match(/<fills count="(\d+)">([\s\S]*?)<\/fills>/);
      const baseFillCount = fillsMatch ? Number(fillsMatch[1]) : 2;
      const headerFillId = baseFillCount;
      const zebraFillId = baseFillCount + 1;
      if (fillsMatch) {
        const newFills =
          `<fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/><bgColor indexed="64"/></patternFill></fill>` +
          `<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>`;
        stylesXml = stylesXml.replace(
          fillsMatch[0],
          `<fills count="${baseFillCount + 2}">${fillsMatch[2]}${newFills}</fills>`
        );
      }

      // Inject 2 custom borders: [baseBorderCount] = Header border, [baseBorderCount+1] = Thin slate cell border
      const bordersMatch = stylesXml.match(/<borders count="(\d+)">([\s\S]*?)<\/borders>/);
      const baseBorderCount = bordersMatch ? Number(bordersMatch[1]) : 1;
      const headerBorderId = baseBorderCount;
      const bodyBorderId = baseBorderCount + 1;
      if (bordersMatch) {
        const newBorders =
          `<border><left style="thin"><color rgb="FF334155"/></left><right style="thin"><color rgb="FF334155"/></right><top style="thin"><color rgb="FF0F172A"/></top><bottom style="medium"><color rgb="FF10B981"/></bottom><diagonal/></border>` +
          `<border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border>`;
        stylesXml = stylesXml.replace(
          bordersMatch[0],
          `<borders count="${baseBorderCount + 2}">${bordersMatch[2]}${newBorders}</borders>`
        );
      }

      // Build derived XFs for each base XF so number/date formatting is 100% preserved
      const extraXfs = [];
      let nextXfIdx = xfTags.length;

      baseNumFmts.forEach((numFmtId, baseIdx) => {
        const applyNum = numFmtId > 0 ? ' applyNumberFormat="1"' : '';
        const isNumericOrDate = numFmtId > 0;
        const bodyHAlign = isNumericOrDate ? 'center' : 'right';

        // Header XF
        headerXfByBase.set(baseIdx, nextXfIdx++);
        extraXfs.push(
          `<xf numFmtId="${numFmtId}" fontId="${headerFontId}" fillId="${headerFillId}" borderId="${headerBorderId}" xfId="0"${applyNum} applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">` +
            `<alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/>` +
          `</xf>`
        );

        // Odd data row XF (white fill)
        oddRowXfByBase.set(baseIdx, nextXfIdx++);
        extraXfs.push(
          `<xf numFmtId="${numFmtId}" fontId="${bodyFontId}" fillId="0" borderId="${bodyBorderId}" xfId="0"${applyNum} applyFont="1" applyBorder="1" applyAlignment="1">` +
            `<alignment horizontal="${bodyHAlign}" vertical="center" wrapText="1" readingOrder="2"/>` +
          `</xf>`
        );

        // Even data row XF (soft zebra tint)
        evenRowXfByBase.set(baseIdx, nextXfIdx++);
        extraXfs.push(
          `<xf numFmtId="${numFmtId}" fontId="${bodyFontId}" fillId="${zebraFillId}" borderId="${bodyBorderId}" xfId="0"${applyNum} applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">` +
            `<alignment horizontal="${bodyHAlign}" vertical="center" wrapText="1" readingOrder="2"/>` +
          `</xf>`
        );
      });

      stylesXml = stylesXml.replace(
        cellXfsMatch[0],
        `<cellXfs count="${nextXfIdx}">${existingXfsXml}${extraXfs.join('')}</cellXfs>`
      );
      zip.file('xl/styles.xml', stylesXml);
    }
  }

  // 2. Apply frozen header pane, RTL view, row heights, and cell style indices to each worksheet
  for (let i = 0; i < sheetConfigs.length; i++) {
    const cfg = sheetConfigs[i];
    const sheetPath = `xl/worksheets/sheet${i + 1}.xml`;
    const f = zip.file(sheetPath);
    if (!f) continue;

    let xml = await f.async('string');

    // Replace or inject <sheetViews> with RTL + Frozen Row 1
    const viewXml = cfg.freezeHeader
      ? `<sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>`
      : `<sheetViews><sheetView workbookViewId="0" rightToLeft="1"/></sheetViews>`;

    if (/<sheetViews>[\s\S]*?<\/sheetViews>/.test(xml)) {
      xml = xml.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, viewXml);
    } else {
      xml = xml.replace(/<sheetData/, `${viewXml}<sheetData`);
    }

    // Style rows & cells if styles map was built
    if (headerXfByBase.size > 0) {
      xml = xml.replace(/<row\b([^>]*)>([\s\S]*?)<\/row>/g, (_full, rowAttrs, cellsXml) => {
        const rMatch = rowAttrs.match(/\br="(\d+)"/);
        const rowNum = rMatch ? Number(rMatch[1]) : 0;
        const isHeader = rowNum === 1;
        const height = isHeader ? 32 : 22;

        let cleanRowAttrs = rowAttrs
          .replace(/\s+ht="[^"]*"/g, '')
          .replace(/\s+customHeight="[^"]*"/g, '');
        cleanRowAttrs += ` ht="${height}" customHeight="1"`;

        const mapToUse = isHeader ? headerXfByBase : rowNum % 2 === 0 ? oddRowXfByBase : evenRowXfByBase;

        const styledCells = cellsXml.replace(/<c\b([^>]*?)(\/>|>[\s\S]*?<\/c>)/g, (_cFull, cAttrs, cTail) => {
          const sMatch = cAttrs.match(/\bs="(\d+)"/);
          const baseS = sMatch ? Number(sMatch[1]) : 0;
          const targetS = mapToUse.get(baseS) ?? baseS;
          const updatedAttrs = sMatch
            ? cAttrs.replace(/\bs="\d+"/, `s="${targetS}"`)
            : `${cAttrs} s="${targetS}"`;
          return `<c${updatedAttrs}${cTail}`;
        });

        return `<row${cleanRowAttrs}>${styledCells}</row>`;
      });
    }

    zip.file(sheetPath, xml);
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/**
 * Generates the luxury multi-sheet Backup Excel Workbook (.xlsx):
 * - Sheet 1 ("سجل الأعطال"): Exact 16-column structure starting cleanly at A1 with live Unique key formula
 * - Sheet 2 ("Days Off"): All years' monthly days off with live Working days & Working minutes formulas
 * - Sheet 3 ("Duplicate Notes"): Root cause & action plans for repeated breakdowns
 * - Sheet 4 ("Master Lists"): Complete Plants, Departments, Machine Types, Machines, and Technicians directory
 * - Sheet 5 ("ملخص النسخة"): Backup timestamp (Africa/Cairo), record counts, and system settings
 */
export async function generateBackupWorkbook(db, { now = new Date() } = {}) {
  const { dateStr, dateTimeStr } = getCairoTimestampParts(now);

  const [
    settings,
    plants,
    departments,
    machineTypes,
    machines,
    technicians,
    dupNotesRows,
    daysOffRawRows,
    daysOffLookup,
    activeBreakdowns,
    removedCountRow,
  ] = await Promise.all([
    getSettings(db),
    db.all('SELECT * FROM plants ORDER BY id'),
    db.all('SELECT * FROM departments ORDER BY id'),
    db.all('SELECT * FROM machine_types ORDER BY id'),
    db.all(
      `SELECT m.*, p.name AS plant_name, d.name AS department_name, mt.name AS machine_type_name
       FROM machines m
       LEFT JOIN plants p ON p.id = m.plant_id
       LEFT JOIN departments d ON d.id = m.department_id
       LEFT JOIN machine_types mt ON mt.id = m.machine_type_id
       ORDER BY m.id`
    ),
    db.all('SELECT * FROM technicians ORDER BY id'),
    db.all('SELECT * FROM duplicate_notes ORDER BY unique_key'),
    db.all('SELECT DISTINCT year FROM days_off_monthly ORDER BY year'),
    createDaysOffLookup(db),
    db.all(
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
    ),
    db.get(`SELECT COUNT(*) AS c FROM breakdowns WHERE status = 'removed'`),
  ]);

  const wb = XLSX.utils.book_new();
  const hrs = settings.hours_per_day;

  // =========================================================================
  // SHEET 1: سجل الأعطال (Exact 16 columns requested, starting cleanly at A1)
  // =========================================================================
  const logHeaders = [
    'م',
    'المصنع / المنطقة',
    'السنة',
    'الشهر',
    'اليوم',
    'التاريخ',
    'القسم',
    'نوع المعدة',
    'رقم المعدة',
    'المسئول عن الحل',
    'توصيف العطل',
    'مدة العطل\n(دقائق)',
    'الحل + (قطعة الغيار المستخدمة إن وُجدت)',
    'هل أثر العطل علي الانتاج؟\n(نعم / لا)',
    'مدة التأثير\nعلي الانتاج',
    'Unique key',
  ];

  const logAoA = [logHeaders];
  activeBreakdowns.forEach((r, idx) => {
    const excelRow = idx + 2;
    const dt = String(r.breakdown_date || '');
    const y = Number(dt.slice(0, 4)) || Number(dateStr.slice(0, 4));
    const mNum = Number(dt.slice(5, 7)) || 1;
    const dNum = Number(dt.slice(8, 10)) || 1;
    const dur = Number(r.duration_minutes) || 0;
    const prodYes = Boolean(r.production_effect);
    const prodMin = prodYes ? Number(r.production_effect_minutes || 0) : 0;

    logAoA.push([
      numCell(idx + 1, '0'),
      strCell(r.plant_name),
      numCell(y, '0'),
      strCell(ARABIC_MONTHS[mNum - 1] || ''),
      numCell(dNum, '0'),
      dateSerialCell(dt),
      strCell(r.department_name),
      strCell(r.machine_type_name),
      strCell(r.machine_name),
      strCell(r.technician_name),
      strCell(r.description),
      numCell(dur, '#,##0'),
      strCell(r.solution || ''),
      strCell(prodYes ? 'نعم' : 'لا'),
      numCell(prodMin, '#,##0'),
      // Uses I{row}&K{row} — identical output to CONCAT(I,K) and works across all Excel versions & Google Sheets without _xlfn
      fStr(`I${excelRow}&K${excelRow}`, `${r.machine_name}${r.description}`),
    ]);
  });

  const wsLog = XLSX.utils.aoa_to_sheet(logAoA);
  wsLog['!cols'] = [
    { wch: 7 },  // A: م
    { wch: 19 }, // B: المصنع / المنطقة
    { wch: 8 },  // C: السنة
    { wch: 11 }, // D: الشهر
    { wch: 7 },  // E: اليوم
    { wch: 13 }, // F: التاريخ
    { wch: 25 }, // G: القسم
    { wch: 18 }, // H: نوع المعدة
    { wch: 30 }, // I: رقم المعدة
    { wch: 20 }, // J: المسئول عن الحل
    { wch: 38 }, // K: توصيف العطل
    { wch: 14 }, // L: مدة العطل (دقائق)
    { wch: 42 }, // M: الحل + قطعة الغيار
    { wch: 16 }, // N: هل أثر العطل علي الانتاج؟
    { wch: 15 }, // O: مدة التأثير علي الانتاج
    { wch: 44 }, // P: Unique key
  ];
  wsLog['!autofilter'] = { ref: `A1:P${Math.max(1, logAoA.length)}` };
  XLSX.utils.book_append_sheet(wb, wsLog, 'سجل الأعطال');

  // =========================================================================
  // SHEET 2: Days Off (أيام الإجازات الشهرية مع معادلات أيام ودقائق العمل الحية)
  // =========================================================================
  const yearsSet = new Set([
    ...activeBreakdowns.map((b) => Number(String(b.breakdown_date).slice(0, 4))).filter(Boolean),
    ...daysOffRawRows.map((r) => Number(r.year)).filter(Boolean),
  ]);
  if (yearsSet.size === 0) yearsSet.add(Number(dateStr.slice(0, 4)));
  const yearsList = Array.from(yearsSet).sort((a, b) => a - b);

  const doAoA = [['Year', 'Month', 'Available days', 'Month Day off', 'Working days', 'Working minutes']];
  let nonZeroDaysOffCount = 0;
  for (const y of yearsList) {
    for (let m = 1; m <= 12; m++) {
      const r = doAoA.length + 1;
      const info = daysOffLookup.forMonth(y, m, hrs);
      if (info.days_off > 0) nonZeroDaysOffCount++;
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
  wsDaysOff['!cols'] = [{ wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 18 }];
  wsDaysOff['!autofilter'] = { ref: `A1:F${Math.max(1, doAoA.length)}` };
  XLSX.utils.book_append_sheet(wb, wsDaysOff, 'Days Off');

  // =========================================================================
  // SHEET 3: Duplicate Notes (تحليل الجذور وخطط العمل للأعطال المتكررة)
  // =========================================================================
  const notesAoA = [['Unique key', 'Root cause & action plan', 'Updated at']];
  for (const n of dupNotesRows) {
    if (!n.root_cause_action_plan || !String(n.root_cause_action_plan).trim()) continue;
    notesAoA.push([
      strCell(n.unique_key),
      strCell(n.root_cause_action_plan),
      strCell(n.updated_at || ''),
    ]);
  }
  const wsNotes = XLSX.utils.aoa_to_sheet(notesAoA);
  wsNotes['!cols'] = [{ wch: 42 }, { wch: 56 }, { wch: 24 }];
  wsNotes['!autofilter'] = { ref: `A1:C${Math.max(1, notesAoA.length)}` };
  XLSX.utils.book_append_sheet(wb, wsNotes, 'Duplicate Notes');

  // =========================================================================
  // SHEET 4: Master Lists (القوائم المرجعية والمعدات والفنيين بالكامل)
  // =========================================================================
  const masterAoA = [['Entity', 'Name', 'Plant', 'Department / Category', 'Machine Type', 'Active']];
  for (const p of plants) {
    masterAoA.push([strCell('Plant'), strCell(p.name), strCell(''), strCell(''), strCell(''), strCell(p.is_active ? 'نعم' : 'لا')]);
  }
  for (const d of departments) {
    masterAoA.push([strCell('Department'), strCell(d.name), strCell(''), strCell(''), strCell(''), strCell(d.is_active ? 'نعم' : 'لا')]);
  }
  for (const mt of machineTypes) {
    masterAoA.push([strCell('Machine Type'), strCell(mt.name), strCell(''), strCell(''), strCell(''), strCell(mt.is_active ? 'نعم' : 'لا')]);
  }
  for (const m of machines) {
    masterAoA.push([
      strCell('Machine'),
      strCell(m.name),
      strCell(m.plant_name || ''),
      strCell(m.department_name || ''),
      strCell(m.machine_type_name || ''),
      strCell(m.is_active ? 'نعم' : 'لا'),
    ]);
  }
  for (const t of technicians) {
    masterAoA.push([
      strCell('Technician'),
      strCell(t.name),
      strCell(''),
      strCell(t.party_type || 'person'),
      strCell(''),
      strCell(t.is_active ? 'نعم' : 'لا'),
    ]);
  }
  const wsMaster = XLSX.utils.aoa_to_sheet(masterAoA);
  wsMaster['!cols'] = [{ wch: 16 }, { wch: 32 }, { wch: 20 }, { wch: 26 }, { wch: 20 }, { wch: 10 }];
  wsMaster['!autofilter'] = { ref: `A1:F${Math.max(1, masterAoA.length)}` };
  XLSX.utils.book_append_sheet(wb, wsMaster, 'Master Lists');

  // =========================================================================
  // SHEET 5: ملخص النسخة الاحتياطية (Backup Metadata)
  // =========================================================================
  const removedBreakdowns = Number(removedCountRow?.c || 0);
  const infoAoA = [
    ['البند', 'القيمة'],
    [strCell('تاريخ ووقت النسخة الاحتياطية (توقيت مصر)'), strCell(dateTimeStr)],
    [strCell('إجمالي الأعطال النشطة'), numCell(activeBreakdowns.length, '#,##0')],
    [strCell('الأعطال المستبعدة (Soft Removed)'), numCell(removedBreakdowns, '#,##0')],
    [strCell('عدد المصانع / المناطق'), numCell(plants.length, '#,##0')],
    [strCell('عدد الأقسام'), numCell(departments.length, '#,##0')],
    [strCell('عدد أنواع المعدات'), numCell(machineTypes.length, '#,##0')],
    [strCell('عدد المعدات'), numCell(machines.length, '#,##0')],
    [strCell('عدد الفنيين وجهات الصيانة'), numCell(technicians.length, '#,##0')],
    [strCell('شهور الإجازات المسجلة (> 0 يوم)'), numCell(nonZeroDaysOffCount, '#,##0')],
    [strCell('خطط جذور الأعطال المتكررة'), numCell(notesAoA.length - 1, '#,##0')],
    [strCell('حد التصنيف (Minor / Major) بالدقائق'), numCell(settings.classification_threshold_minutes, '#,##0')],
    [strCell('قاعدة الحد الفاصل (= الحد)'), strCell(settings.classification_boundary_rule)],
    [strCell('ساعات العمل اليومية'), numCell(settings.hours_per_day, '0.#')],
    [strCell('قابلية الاسترجاع المباشر'), strCell('متوافق 100% مع استيراد الإكسل في الموقع (Settings -> Excel Import)')],
  ];
  const wsInfo = XLSX.utils.aoa_to_sheet(infoAoA);
  wsInfo['!cols'] = [{ wch: 40 }, { wch: 54 }];
  XLSX.utils.book_append_sheet(wb, wsInfo, 'ملخص النسخة');

  const rawBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const polishedBuf = await polishWorkbookXml(rawBuf, [
    { freezeHeader: true },
    { freezeHeader: true },
    { freezeHeader: true },
    { freezeHeader: true },
    { freezeHeader: true },
  ]);

  const summary = {
    date: dateStr,
    timestamp: dateTimeStr,
    breakdowns: activeBreakdowns.length,
    removed_breakdowns: removedBreakdowns,
    plants: plants.length,
    departments: departments.length,
    machine_types: machineTypes.length,
    machines: machines.length,
    technicians: technicians.length,
    days_off_months: nonZeroDaysOffCount,
    duplicate_notes: notesAoA.length - 1,
  };

  return {
    buf: polishedBuf,
    filename: `Maintenance-Backup-${dateStr}.xlsx`,
    summary,
  };
}
