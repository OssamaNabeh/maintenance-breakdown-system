import { Router } from 'express';
import XLSX from 'xlsx';
import {
  ARABIC_MONTHS,
  classifyBreakdown,
  getAvailableMinutesForMonth,
  getAvailableMinutesForUpToDate,
  getCalendarDays,
  getSettings,
  getTodayDateString,
  getUpToDateRange,
} from '../rules.js';

const GROUP_CONFIG = {
  plant: { table: 'plants', fk: 'plant_id' },
  department: { table: 'departments', fk: 'department_id' },
  machine_type: { table: 'machine_types', fk: 'machine_type_id' },
  machine: { table: 'machines', fk: 'machine_id' },
  technician: { table: 'technicians', fk: 'technician_id' },
};

function computeBlock(db, records, availableMinutes, groupBy, settings) {
  if (groupBy === 'overall') {
    const row = computeMetrics(null, 'All utilities', records, availableMinutes, null, settings);
    return {
      rows: [row],
      totals: buildTotals(records, availableMinutes, settings),
    };
  }

  const cfg = GROUP_CONFIG[groupBy];
  if (!cfg) return { rows: [], totals: buildTotals([], availableMinutes, settings) };

  const entities = db.prepare(`SELECT id, name, is_active FROM ${cfg.table} ORDER BY id ASC`).all();
  const buckets = new Map();
  for (const e of entities) {
    buckets.set(e.id, { entity: e, items: [] });
  }
  for (const r of records) {
    const key = r[cfg.fk];
    if (!buckets.has(key)) {
      buckets.set(key, { entity: { id: key, name: `#${key}`, is_active: 0 }, items: [] });
    }
    buckets.get(key).items.push(r);
  }

  // First pass: total minor repair time across block for share calculation
  let totalMinorRepairTime = 0;
  for (const r of records) {
    if (classifyBreakdown(Number(r.duration_minutes), settings) === 'Minor') {
      totalMinorRepairTime += Number(r.duration_minutes);
    }
  }

  const rows = [];
  for (const { entity, items } of buckets.values()) {
    rows.push(
      computeMetrics(
        entity.id,
        entity.name,
        items,
        availableMinutes,
        totalMinorRepairTime,
        settings,
        Boolean(entity.is_active)
      )
    );
  }

  return {
    rows,
    totals: buildTotals(records, availableMinutes, settings),
  };
}

function computeMetrics(groupId, groupLabel, items, availableMinutes, blockTotalMinorRepair, settings, isActive = true) {
  let minorDur = 0;
  let minorCnt = 0;
  let majorDur = 0;
  let majorCnt = 0;
  let prodYesDur = 0;
  let prodYesCnt = 0;
  let prodNoDur = 0;
  let prodNoCnt = 0;

  for (const r of items) {
    const dur = Number(r.duration_minutes);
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
  const totalDur = minorDur + majorDur;

  const mttrMinor = minorCnt > 0 ? round2(minorDur / minorCnt) : null;
  const mtbfMinor = minorCnt > 0 ? round2((availableMinutes - minorDur) / minorCnt) : null;
  const repairShare =
    blockTotalMinorRepair === null
      ? totalCnt > 0
        ? 1
        : null
      : blockTotalMinorRepair > 0
        ? round4(minorDur / blockTotalMinorRepair)
        : null;

  return {
    group_id: groupId,
    group_label: groupLabel,
    is_active: isActive,
    total_count: totalCnt,
    total_duration: totalDur,
    repair_time: {
      minor_only: minorDur,
      share: repairShare,
    },
    mttr: {
      minor_only: mttrMinor,
      all_breakdowns: totalCnt > 0 ? round2(totalDur / totalCnt) : null,
    },
    mtbf: {
      minor_only: mtbfMinor,
      all_breakdowns: totalCnt > 0 ? round2((availableMinutes - totalDur) / totalCnt) : null,
    },
    major: {
      duration: majorDur,
      count: majorCnt,
      share: totalCnt > 0 ? round4(majorCnt / totalCnt) : null,
    },
    minor: {
      duration: minorDur,
      count: minorCnt,
      share: totalCnt > 0 ? round4(minorCnt / totalCnt) : null,
    },
    production_effect: {
      duration: prodYesDur,
      count: prodYesCnt,
      share: totalCnt > 0 ? round4(prodYesCnt / totalCnt) : null,
    },
    no_production_effect: {
      duration: prodNoDur,
      count: prodNoCnt,
      share: totalCnt > 0 ? round4(prodNoCnt / totalCnt) : null,
    },
  };
}

function buildTotals(records, availableMinutes, settings) {
  const overall = computeMetrics(null, 'Total', records, availableMinutes, null, settings);
  return {
    total_count: overall.total_count,
    total_duration: overall.total_duration,
    repair_time_minor_only: overall.repair_time.minor_only,
    mttr_minor_only: overall.mttr.minor_only,
    mtbf_minor_only: overall.mtbf.minor_only,
    major: overall.major,
    minor: overall.minor,
    production_effect: overall.production_effect,
    no_production_effect: overall.no_production_effect,
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
function round4(n) {
  return Math.round(n * 10000) / 10000;
}

export function createAnalysisRouter(db) {
  const router = Router();

  // Available years (all years present in breakdowns + current year)
  router.get('/years', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT DISTINCT CAST(substr(breakdown_date, 1, 4) AS INTEGER) AS y
         FROM breakdowns WHERE status = 'active'
         ORDER BY y DESC`
      )
      .all();
    const currentYear = new Date().getFullYear();
    const set = new Set(rows.map((r) => Number(r.y)).filter(Boolean));
    set.add(currentYear);
    const years = Array.from(set).sort((a, b) => b - a);
    res.json({ years, current_year: currentYear });
  });

  // Up-to-Date Analysis
  router.get('/up-to-date', (req, res) => {
    const year = Number(req.query.year) || new Date().getFullYear();
    const groupBy = String(req.query.group_by || 'plant');
    const settings = getSettings(db);
    const today = req.query.as_of ? String(req.query.as_of) : getTodayDateString();
    const range = getUpToDateRange(year, today);

    const avail = getAvailableMinutesForUpToDate(db, year, range.from, range.to, settings.hours_per_day);
    const records = db
      .prepare(
        `SELECT * FROM breakdowns
         WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`
      )
      .all(range.from, range.to);

    const overall = computeBlock(db, records, avail.available_minutes, 'overall', settings).rows[0];
    const block = computeBlock(db, records, avail.available_minutes, groupBy, settings);

    res.json({
      mode: 'up-to-date',
      year,
      range,
      availability: avail,
      group_by: groupBy,
      overall,
      rows: block.rows,
      totals: block.totals,
    });
  });

  // Monthly Analysis (same measures as Up-to-Date, filtered to 1 month)
  router.get('/monthly', (req, res) => {
    const now = new Date();
    const year = Number(req.query.year) || now.getFullYear();
    const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
    const groupBy = String(req.query.group_by || 'plant');
    const settings = getSettings(db);

    const mm = String(month).padStart(2, '0');
    const calDays = getCalendarDays(year, month);
    const from = `${year}-${mm}-01`;
    const to = `${year}-${mm}-${String(calDays).padStart(2, '0')}`;

    const avail = getAvailableMinutesForMonth(db, year, month, settings.hours_per_day);
    const records = db
      .prepare(
        `SELECT * FROM breakdowns
         WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`
      )
      .all(from, to);

    const overall = computeBlock(db, records, avail.available_minutes, 'overall', settings).rows[0];
    const block = computeBlock(db, records, avail.available_minutes, groupBy, settings);

    res.json({
      mode: 'monthly',
      year,
      month,
      month_name_ar: ARABIC_MONTHS[month - 1],
      range: { from, to },
      availability: avail,
      group_by: groupBy,
      overall,
      rows: block.rows,
      totals: block.totals,
    });
  });

  // Duplicated Breakdowns
  router.get('/duplicates', (req, res) => {
    const { year, machine_type_id, q } = req.query;
    const settings = getSettings(db);

    const conditions = [`b.status = 'active'`];
    const params = [];
    if (year) {
      conditions.push(`substr(b.breakdown_date, 1, 4) = ?`);
      params.push(String(year));
    }
    if (machine_type_id) {
      conditions.push(`b.machine_type_id = ?`);
      params.push(Number(machine_type_id));
    }
    if (q && String(q).trim()) {
      const like = `%${String(q).trim()}%`;
      conditions.push(`(b.machine_name LIKE ? OR b.description LIKE ? OR b.unique_key LIKE ?)`);
      params.push(like, like, like);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;

    const dupKeys = db
      .prepare(
        `SELECT b.unique_key, COUNT(*) AS occurrences
         FROM breakdowns b
         ${where}
         GROUP BY b.unique_key
         HAVING COUNT(*) > 1
         ORDER BY occurrences DESC`
      )
      .all(...params);

    const notesRows = db.prepare(`SELECT unique_key, root_cause_action_plan FROM duplicate_notes`).all();
    const notesMap = Object.fromEntries(notesRows.map((n) => [n.unique_key, n.root_cause_action_plan]));

    const groups = dupKeys.map((dk) => {
      const recParams = [dk.unique_key];
      let recWhere = `WHERE b.status = 'active' AND b.unique_key = ?`;
      if (year) {
        recWhere += ` AND substr(b.breakdown_date, 1, 4) = ?`;
        recParams.push(String(year));
      }
      const records = db
        .prepare(
          `SELECT b.id, b.breakdown_date, b.duration_minutes, b.description, b.solution,
                  b.machine_name, mt.name AS machine_type_name, t.name AS technician_name, p.name AS plant_name
           FROM breakdowns b
           JOIN machine_types mt ON mt.id = b.machine_type_id
           JOIN technicians t ON t.id = b.technician_id
           JOIN plants p ON p.id = b.plant_id
           ${recWhere}
           ORDER BY b.breakdown_date DESC, b.id DESC`
        )
        .all(...recParams)
        .map((r) => ({
          ...r,
          duration_minutes: Number(r.duration_minutes),
          classification: classifyBreakdown(Number(r.duration_minutes), settings),
        }));

      const totalDuration = records.reduce((s, r) => s + r.duration_minutes, 0);
      return {
        unique_key: dk.unique_key,
        occurrences: Number(dk.occurrences),
        total_duration: totalDuration,
        machine_name: records[0]?.machine_name ?? '',
        machine_type_name: records[0]?.machine_type_name ?? '',
        sample_description: records[0]?.description ?? '',
        root_cause_action_plan: notesMap[dk.unique_key] ?? '',
        records,
      };
    });

    groups.sort(
      (a, b) => a.machine_type_name.localeCompare(b.machine_type_name, 'ar') || b.occurrences - a.occurrences
    );

    const totalRecords = groups.reduce((s, g) => s + g.occurrences, 0);
    res.json({
      summary: {
        repeated_faults: groups.length,
        total_records: totalRecords,
      },
      groups,
    });
  });

  // Save root cause & action plan note for a duplicate group
  router.put('/duplicates/note', (req, res) => {
    const uniqueKey = String(req.body?.unique_key ?? '').trim();
    const note = String(req.body?.root_cause_action_plan ?? '');
    if (!uniqueKey) {
      return res.status(422).json({ error: { code: 'VALIDATION_FAILED', message: 'unique_key required' } });
    }
    db.prepare(
      `INSERT INTO duplicate_notes (unique_key, root_cause_action_plan, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(unique_key) DO UPDATE SET root_cause_action_plan = excluded.root_cause_action_plan, updated_at = datetime('now')`
    ).run(uniqueKey, note);
    res.json({ ok: true, unique_key: uniqueKey, root_cause_action_plan: note });
  });

  // Trends (Monthly MTTR & MTBF + live Up-to-Date reference line)
  router.get('/trend', (req, res) => {
    const year = Number(req.query.year) || new Date().getFullYear();
    const entityType = String(req.query.entity_type || 'overall');
    const entityId = req.query.entity_id ? Number(req.query.entity_id) : null;
    const settings = getSettings(db);

    const filterConditions = [`status = 'active'`];
    const filterParams = [];
    if (entityType !== 'overall' && entityId && GROUP_CONFIG[entityType]) {
      filterConditions.push(`${GROUP_CONFIG[entityType].fk} = ?`);
      filterParams.push(entityId);
    }

    const baseWhere = filterConditions.join(' AND ');
    const range = getUpToDateRange(year);
    const utdAvail = getAvailableMinutesForUpToDate(db, year, range.from, range.to, settings.hours_per_day);
    const utdRecords = db
      .prepare(`SELECT * FROM breakdowns WHERE ${baseWhere} AND breakdown_date >= ? AND breakdown_date <= ?`)
      .all(...filterParams, range.from, range.to);
    const utdMetrics = computeMetrics(entityId, 'Up-to-date', utdRecords, utdAvail.available_minutes, null, settings);

    const months = [];
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0');
      const calDays = getCalendarDays(year, m);
      const from = `${year}-${mm}-01`;
      const to = `${year}-${mm}-${String(calDays).padStart(2, '0')}`;
      const avail = getAvailableMinutesForMonth(db, year, m, settings.hours_per_day);
      const recs = db
        .prepare(`SELECT * FROM breakdowns WHERE ${baseWhere} AND breakdown_date >= ? AND breakdown_date <= ?`)
        .all(...filterParams, from, to);
      const met = computeMetrics(entityId, ARABIC_MONTHS[m - 1], recs, avail.available_minutes, null, settings);
      months.push({
        month: m,
        month_name_ar: ARABIC_MONTHS[m - 1],
        mttr: met.mttr.minor_only,
        mtbf: met.mtbf.minor_only,
        repair_time: met.repair_time.minor_only,
        total_count: met.total_count,
        major_count: met.major.count,
        minor_count: met.minor.count,
      });
    }

    res.json({
      year,
      entity_type: entityType,
      entity_id: entityId,
      up_to_date: {
        mttr: utdMetrics.mttr.minor_only,
        mtbf: utdMetrics.mtbf.minor_only,
        total_count: utdMetrics.total_count,
      },
      months,
    });
  });

  // Export analysis to Excel (.xlsx)
  router.get('/export', (req, res) => {
    const mode = String(req.query.mode || 'up-to-date');
    const year = Number(req.query.year) || new Date().getFullYear();
    const month = Number(req.query.month) || new Date().getMonth() + 1;
    const groupBy = String(req.query.group_by || 'plant');
    const settings = getSettings(db);

    let from, to, avail;
    if (mode === 'monthly') {
      const mm = String(month).padStart(2, '0');
      const calDays = getCalendarDays(year, month);
      from = `${year}-${mm}-01`;
      to = `${year}-${mm}-${String(calDays).padStart(2, '0')}`;
      avail = getAvailableMinutesForMonth(db, year, month, settings.hours_per_day);
    } else {
      const range = getUpToDateRange(year);
      from = range.from;
      to = range.to;
      avail = getAvailableMinutesForUpToDate(db, year, from, to, settings.hours_per_day);
    }

    const records = db
      .prepare(`SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`)
      .all(from, to);

    const block = computeBlock(db, records, avail.available_minutes, groupBy, settings);
    const sheetRows = block.rows.map((r) => ({
      Group: r.group_label,
      'Repair Time (min)': r.repair_time.minor_only,
      'Repair Share (%)': r.repair_time.share != null ? +(r.repair_time.share * 100).toFixed(1) : '',
      'MTTR (min)': r.mttr.minor_only ?? '',
      'MTBF (min)': r.mtbf.minor_only ?? '',
      'Major Duration': r.major.duration,
      'Major Count': r.major.count,
      'Major (%)': r.major.share != null ? +(r.major.share * 100).toFixed(1) : '',
      'Minor Duration': r.minor.duration,
      'Minor Count': r.minor.count,
      'Minor (%)': r.minor.share != null ? +(r.minor.share * 100).toFixed(1) : '',
      'Prod Effect Duration': r.production_effect.duration,
      'Prod Effect Count': r.production_effect.count,
      'Prod Effect (%)': r.production_effect.share != null ? +(r.production_effect.share * 100).toFixed(1) : '',
      'No Effect Duration': r.no_production_effect.duration,
      'No Effect Count': r.no_production_effect.count,
      'No Effect (%)': r.no_production_effect.share != null ? +(r.no_production_effect.share * 100).toFixed(1) : '',
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sheetRows);
    XLSX.utils.book_append_sheet(wb, ws, 'Analysis');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    const fname =
      mode === 'monthly'
        ? `breakdown-analysis-${year}-${String(month).padStart(2, '0')}-${groupBy}.xlsx`
        : `breakdown-analysis-utd-${year}-${groupBy}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(buf);
  });

  return router;
}
