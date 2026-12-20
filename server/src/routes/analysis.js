import { Router } from 'express';
import { requireAdmin } from '../auth.js';
import { auditMeta, logAudit } from '../db.js';
import { buildFullExcelWorkbook } from '../exportWorkbook.js';
import {
  ARABIC_MONTHS,
  classifyBreakdown,
  createDaysOffLookup,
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

async function computeBlock(db, records, availableMinutes, groupBy, settings) {
  if (groupBy === 'overall') {
    const row = computeMetrics(null, 'All utilities', records, availableMinutes, null, settings);
    return { rows: [row], totals: buildTotals(records, availableMinutes, settings) };
  }

  const cfg = GROUP_CONFIG[groupBy];
  if (!cfg) return { rows: [], totals: buildTotals([], availableMinutes, settings) };

  const entities = await db.all(`SELECT id, name, is_active FROM ${cfg.table} ORDER BY id ASC`);
  const buckets = new Map();
  for (const e of entities) buckets.set(e.id, { entity: e, items: [] });
  for (const r of records) {
    const key = r[cfg.fk];
    if (!buckets.has(key)) buckets.set(key, { entity: { id: key, name: `#${key}`, is_active: 0 }, items: [] });
    buckets.get(key).items.push(r);
  }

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

  return { rows, totals: buildTotals(records, availableMinutes, settings) };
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
  const mttrMajor = majorCnt > 0 ? round2(majorDur / majorCnt) : null;
  const mtbfMinor = minorCnt > 0 ? round2((availableMinutes - minorDur) / minorCnt) : null;
  const mtbfMajor = majorCnt > 0 ? round2((availableMinutes - majorDur) / majorCnt) : null;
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
    repair_time: { minor_only: minorDur, all_breakdowns: totalDur, share: repairShare },
    mttr: { minor_only: mttrMinor, major_only: mttrMajor, all_breakdowns: totalCnt > 0 ? round2(totalDur / totalCnt) : null },
    mtbf: {
      minor_only: mtbfMinor,
      major_only: mtbfMajor,
      all_breakdowns: totalCnt > 0 ? round2((availableMinutes - totalDur) / totalCnt) : null,
    },
    major: { duration: majorDur, count: majorCnt, mttr: mttrMajor, mtbf: mtbfMajor, share: totalCnt > 0 ? round4(majorCnt / totalCnt) : null },
    minor: { duration: minorDur, count: minorCnt, mttr: mttrMinor, mtbf: mtbfMinor, share: totalCnt > 0 ? round4(minorCnt / totalCnt) : null },
    production_effect: { duration: prodYesDur, count: prodYesCnt, share: totalCnt > 0 ? round4(prodYesCnt / totalCnt) : null },
    no_production_effect: { duration: prodNoDur, count: prodNoCnt, share: totalCnt > 0 ? round4(prodNoCnt / totalCnt) : null },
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

  router.get('/years', async (_req, res, next) => {
    try {
      const rows = await db.all(
        `SELECT DISTINCT CAST(substr(breakdown_date, 1, 4) AS INTEGER) AS y
         FROM breakdowns WHERE status = 'active'
         ORDER BY y DESC`
      );
      const currentYear = new Date().getFullYear();
      const dataYears = rows.map((r) => Number(r.y)).filter(Boolean);
      const defaultYear = dataYears[0] || currentYear;
      const set = new Set(dataYears);
      set.add(currentYear);
      const years = Array.from(set).sort((a, b) => b - a);
      res.json({ years, current_year: currentYear, default_year: defaultYear });
    } catch (err) {
      next(err);
    }
  });

  router.get('/up-to-date', async (req, res, next) => {
    try {
      const yearParam = String(req.query.year || '');
      const isAllTime = yearParam.toLowerCase() === 'all';
      const groupBy = String(req.query.group_by || 'plant');
      // Run independent lookups in parallel (one network round-trip instead of two)
      const [settings, daysOff] = await Promise.all([getSettings(db), createDaysOffLookup(db)]);
      const today = req.query.as_of ? String(req.query.as_of) : getTodayDateString();

      let range;
      let avail;
      let records;
      let yearOut;

      if (isAllTime) {
        const bounds = await db.get(
          `SELECT MIN(breakdown_date) AS min_d, MAX(breakdown_date) AS max_d FROM breakdowns WHERE status = 'active'`
        );
        const minYear = bounds?.min_d ? Number(String(bounds.min_d).slice(0, 4)) : new Date().getFullYear();
        const maxYear = bounds?.max_d ? Number(String(bounds.max_d).slice(0, 4)) : new Date().getFullYear();
        const currentYear = Number(today.slice(0, 4));
        const from = `${minYear}-01-01`;
        const to = maxYear >= currentYear ? today : `${maxYear}-12-31`;
        range = { from, to, isAllTime: true };

        let totalCalDays = 0;
        let totalDaysOff = 0;
        for (let y = minYear; y <= maxYear; y++) {
          const r = getUpToDateRange(y, today);
          const a = daysOff.forUpToDate(y, r.from, r.to, settings.hours_per_day);
          totalCalDays += a.calendar_days;
          totalDaysOff += a.days_off;
        }
        const workingDays = Math.max(0, totalCalDays - totalDaysOff);
        avail = {
          calendar_days: totalCalDays,
          days_off: totalDaysOff,
          working_days: workingDays,
          available_minutes: Math.round(workingDays * settings.hours_per_day * 60),
        };
        records = await db.all(`SELECT * FROM breakdowns WHERE status = 'active'`);
        yearOut = 'all';
      } else {
        const year = Number(yearParam) || new Date().getFullYear();
        range = getUpToDateRange(year, today);
        avail = daysOff.forUpToDate(year, range.from, range.to, settings.hours_per_day);
        records = await db.all(
          `SELECT * FROM breakdowns
           WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`,
          [range.from, range.to]
        );
        yearOut = year;
      }

      const overall = (await computeBlock(db, records, avail.available_minutes, 'overall', settings)).rows[0];
      const block = await computeBlock(db, records, avail.available_minutes, groupBy, settings);

      res.json({
        mode: 'up-to-date',
        year: yearOut,
        range,
        availability: avail,
        group_by: groupBy,
        overall,
        rows: block.rows,
        totals: block.totals,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/monthly', async (req, res, next) => {
    try {
      const now = new Date();
      const year = Number(req.query.year) || now.getFullYear();
      const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
      const groupBy = String(req.query.group_by || 'plant');
      const [settings, daysOff] = await Promise.all([getSettings(db), createDaysOffLookup(db)]);

      const mm = String(month).padStart(2, '0');
      const calDays = getCalendarDays(year, month);
      const from = `${year}-${mm}-01`;
      const to = `${year}-${mm}-${String(calDays).padStart(2, '0')}`;

      const avail = daysOff.forMonth(year, month, settings.hours_per_day);
      const records = await db.all(
        `SELECT * FROM breakdowns
         WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`,
        [from, to]
      );

      const overall = (await computeBlock(db, records, avail.available_minutes, 'overall', settings)).rows[0];
      const block = await computeBlock(db, records, avail.available_minutes, groupBy, settings);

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
    } catch (err) {
      next(err);
    }
  });

  router.get('/duplicates', async (req, res, next) => {
    try {
      const { year, machine_type_id, q } = req.query;
      const settings = await getSettings(db);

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
      const dupKeys = await db.all(
        `SELECT b.unique_key, COUNT(*) AS occurrences
         FROM breakdowns b
         ${where}
         GROUP BY b.unique_key
         HAVING COUNT(*) > 1
         ORDER BY occurrences DESC`,
        params
      );

      const notesRows = await db.all(`SELECT unique_key, root_cause_action_plan FROM duplicate_notes`);
      const notesMap = Object.fromEntries(notesRows.map((n) => [n.unique_key, n.root_cause_action_plan]));

      // PERFORMANCE: fetch the history of ALL repeated keys in ONE query
      // (previously one query per repeated key = N+1 round-trips).
      const recordsByKey = new Map();
      if (dupKeys.length > 0) {
        const keyList = dupKeys.map((dk) => dk.unique_key);
        const recParams = [...keyList];
        let recWhere = `WHERE b.status = 'active' AND b.unique_key IN (${keyList.map(() => '?').join(',')})`;
        if (year) {
          recWhere += ` AND substr(b.breakdown_date, 1, 4) = ?`;
          recParams.push(String(year));
        }
        const allRecs = await db.all(
          `SELECT b.id, b.unique_key, b.breakdown_date, b.duration_minutes, b.description, b.solution,
                  b.machine_name, mt.name AS machine_type_name, t.name AS technician_name, p.name AS plant_name
           FROM breakdowns b
           JOIN machine_types mt ON mt.id = b.machine_type_id
           JOIN technicians t ON t.id = b.technician_id
           JOIN plants p ON p.id = b.plant_id
           ${recWhere}
           ORDER BY b.breakdown_date DESC, b.id DESC`,
          recParams
        );
        for (const r of allRecs) {
          const { unique_key: k, ...rest } = r;
          if (!recordsByKey.has(k)) recordsByKey.set(k, []);
          recordsByKey.get(k).push({
            ...rest,
            duration_minutes: Number(r.duration_minutes),
            classification: classifyBreakdown(Number(r.duration_minutes), settings),
          });
        }
      }

      const groups = [];
      for (const dk of dupKeys) {
        const records = recordsByKey.get(dk.unique_key) || [];

        const totalDuration = records.reduce((s, r) => s + r.duration_minutes, 0);
        groups.push({
          unique_key: dk.unique_key,
          occurrences: Number(dk.occurrences),
          total_duration: totalDuration,
          machine_name: records[0]?.machine_name ?? '',
          machine_type_name: records[0]?.machine_type_name ?? '',
          sample_description: records[0]?.description ?? '',
          root_cause_action_plan: notesMap[dk.unique_key] ?? '',
          records,
        });
      }

      groups.sort(
        (a, b) => a.machine_type_name.localeCompare(b.machine_type_name, 'ar') || b.occurrences - a.occurrences
      );

      const totalRecords = groups.reduce((s, g) => s + g.occurrences, 0);
      res.json({
        summary: { repeated_faults: groups.length, total_records: totalRecords },
        groups,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/duplicates/note', async (req, res, next) => {
    try {
      const uniqueKey = String(req.body?.unique_key ?? '').trim();
      const note = String(req.body?.root_cause_action_plan ?? '');
      if (!uniqueKey) {
        return res.status(422).json({ error: { code: 'VALIDATION_FAILED', message: 'unique_key required' } });
      }
      await db.run(
        `INSERT INTO duplicate_notes (unique_key, root_cause_action_plan, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(unique_key) DO UPDATE SET root_cause_action_plan = excluded.root_cause_action_plan, updated_at = CURRENT_TIMESTAMP`,
        [uniqueKey, note]
      );
      await logAudit(db, 'duplicate_note', null, 'update', null, { unique_key: uniqueKey }, auditMeta(req));
      res.json({ ok: true, unique_key: uniqueKey, root_cause_action_plan: note });
    } catch (err) {
      next(err);
    }
  });

  router.get('/trend', async (req, res, next) => {
    try {
      const year = Number(req.query.year) || new Date().getFullYear();
      const entityType = String(req.query.entity_type || 'overall');
      const entityId = req.query.entity_id ? Number(req.query.entity_id) : null;
      const [settings, daysOff] = await Promise.all([getSettings(db), createDaysOffLookup(db)]);

      const filterConditions = [`status = 'active'`];
      const filterParams = [];
      if (entityType !== 'overall' && entityId && GROUP_CONFIG[entityType]) {
        filterConditions.push(`${GROUP_CONFIG[entityType].fk} = ?`);
        filterParams.push(entityId);
      }

      const baseWhere = filterConditions.join(' AND ');
      const range = getUpToDateRange(year);
      const utdAvail = daysOff.forUpToDate(year, range.from, range.to, settings.hours_per_day);
      const allYearRecords = await db.all(
        `SELECT * FROM breakdowns WHERE ${baseWhere} AND breakdown_date >= ? AND breakdown_date <= ?`,
        [...filterParams, `${year}-01-01`, `${year}-12-31`]
      );
      const utdRecords = allYearRecords.filter((r) => r.breakdown_date >= range.from && r.breakdown_date <= range.to);
      const utdMetrics = computeMetrics(entityId, 'Up-to-date', utdRecords, utdAvail.available_minutes, null, settings);

      const months = [];
      for (let m = 1; m <= 12; m++) {
        const mm = String(m).padStart(2, '0');
        const prefix = `${year}-${mm}`;
        const avail = daysOff.forMonth(year, m, settings.hours_per_day);
        const recs = allYearRecords.filter((r) => String(r.breakdown_date).startsWith(prefix));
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
    } catch (err) {
      next(err);
    }
  });

  // Compare endpoint: Year vs Year, Per Technician, Per Machine (with separate Major & Minor metrics)
  router.get('/compare', async (req, res, next) => {
    try {
      const mode = String(req.query.mode || 'years'); // 'years' | 'technician' | 'machine'
      const [settings, daysOff] = await Promise.all([getSettings(db), createDaysOffLookup(db)]);
      const today = getTodayDateString();

      // Cached once per request (was re-queried for every timeline year)
      let boundsPromise = null;
      const getBounds = () => {
        if (!boundsPromise) {
          boundsPromise = db.get(
            `SELECT MIN(breakdown_date) AS min_d, MAX(breakdown_date) AS max_d FROM breakdowns WHERE status = 'active'`
          );
        }
        return boundsPromise;
      };

      async function getAvailabilityForPeriod(yearParam, monthParam) {
        if (String(yearParam).toLowerCase() === 'all') {
          const bounds = await getBounds();
          const minYear = bounds?.min_d ? Number(String(bounds.min_d).slice(0, 4)) : new Date().getFullYear();
          const maxYear = bounds?.max_d ? Number(String(bounds.max_d).slice(0, 4)) : new Date().getFullYear();
          let totalCal = 0;
          let totalOff = 0;
          for (let y = minYear; y <= maxYear; y++) {
            const r = getUpToDateRange(y, today);
            const a = daysOff.forUpToDate(y, r.from, r.to, settings.hours_per_day);
            totalCal += a.calendar_days;
            totalOff += a.days_off;
          }
          const wd = Math.max(0, totalCal - totalOff);
          return {
            from: `${minYear}-01-01`,
            to: maxYear >= Number(today.slice(0, 4)) ? today : `${maxYear}-12-31`,
            available_minutes: Math.round(wd * settings.hours_per_day * 60),
            working_days: wd,
          };
        }
        const y = Number(yearParam) || new Date().getFullYear();
        const m = monthParam ? Number(monthParam) : null;
        if (m && m >= 1 && m <= 12) {
          const mm = String(m).padStart(2, '0');
          const cal = getCalendarDays(y, m);
          const a = daysOff.forMonth(y, m, settings.hours_per_day);
          return {
            from: `${y}-${mm}-01`,
            to: `${y}-${mm}-${String(cal).padStart(2, '0')}`,
            available_minutes: a.available_minutes,
            working_days: a.working_days,
          };
        }
        const r = getUpToDateRange(y, today);
        const a = daysOff.forUpToDate(y, r.from, r.to, settings.hours_per_day);
        return { from: r.from, to: r.to, available_minutes: a.available_minutes, working_days: a.working_days };
      }

      if (mode === 'years') {
        const yearA = Number(req.query.year_a) || new Date().getFullYear() - 1;
        const yearB = Number(req.query.year_b) || new Date().getFullYear();
        const month = req.query.month ? Number(req.query.month) : null;
        const entityType = String(req.query.entity_type || 'overall');
        const entityId = req.query.entity_id ? Number(req.query.entity_id) : null;

        const extraWhere =
          entityType !== 'overall' && entityId && GROUP_CONFIG[entityType]
            ? ` AND ${GROUP_CONFIG[entityType].fk} = ?`
            : '';
        const extraParams = extraWhere ? [entityId] : [];

        const [periodA, periodB] = await Promise.all([
          getAvailabilityForPeriod(yearA, month),
          getAvailabilityForPeriod(yearB, month),
        ]);

        const [recsA, recsB] = await Promise.all([
          db.all(
            `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?${extraWhere}`,
            [periodA.from, periodA.to, ...extraParams]
          ),
          db.all(
            `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?${extraWhere}`,
            [periodB.from, periodB.to, ...extraParams]
          ),
        ]);

        const metricsA = computeMetrics(yearA, String(yearA), recsA, periodA.available_minutes, null, settings);
        const metricsB = computeMetrics(yearB, String(yearB), recsB, periodB.available_minutes, null, settings);

        // Monthly side-by-side series for the two years
        const [allRecsA, allRecsB] = await Promise.all([
          month
            ? db.all(
                `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?${extraWhere}`,
                [`${yearA}-01-01`, `${yearA}-12-31`, ...extraParams]
              )
            : recsA,
          month
            ? db.all(
                `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?${extraWhere}`,
                [`${yearB}-01-01`, `${yearB}-12-31`, ...extraParams]
              )
            : recsB,
        ]);

        const monthlySeries = [];
        for (let m = 1; m <= 12; m++) {
          const mm = String(m).padStart(2, '0');
          const avA = daysOff.forMonth(yearA, m, settings.hours_per_day);
          const avB = daysOff.forMonth(yearB, m, settings.hours_per_day);
          const mRecA = allRecsA.filter((r) => String(r.breakdown_date).startsWith(`${yearA}-${mm}`));
          const mRecB = allRecsB.filter((r) => String(r.breakdown_date).startsWith(`${yearB}-${mm}`));
          const mA = computeMetrics(m, ARABIC_MONTHS[m - 1], mRecA, avA.available_minutes, null, settings);
          const mB = computeMetrics(m, ARABIC_MONTHS[m - 1], mRecB, avB.available_minutes, null, settings);
          monthlySeries.push({
            month: m,
            month_name_ar: ARABIC_MONTHS[m - 1],
            a_count: mA.total_count,
            b_count: mB.total_count,
            a_major: mA.major.count,
            b_major: mB.major.count,
            a_minor: mA.minor.count,
            b_minor: mB.minor.count,
            a_mttr: mA.mttr.minor_only,
            b_mttr: mB.mttr.minor_only,
            a_mtbf: mA.mtbf.minor_only,
            b_mtbf: mB.mtbf.minor_only,
            a_repair: mA.repair_time.minor_only,
            b_repair: mB.repair_time.minor_only,
          });
        }

        return res.json({
          mode: 'years',
          year_a: yearA,
          year_b: yearB,
          month,
          entity_type: entityType,
          entity_id: entityId,
          period_a: periodA,
          period_b: periodB,
          metrics_a: metricsA,
          metrics_b: metricsB,
          monthly_series: monthlySeries,
        });
      }

      // Per Technician / Machine / Plant / Department / Machine Type comparison
      const cfg = GROUP_CONFIG[mode];
      if (!cfg) {
        return res.status(422).json({ error: { code: 'VALIDATION_FAILED', message: 'Invalid compare mode.' } });
      }

      const rawIds = String(req.query.ids || '')
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);

      // NEW: Year-over-Year (Year A vs Year B) side-by-side comparison for multiple entities (e.g. Technicians or Machines across 2025 vs 2026)
      if (req.query.year_a && req.query.year_b) {
        const yearA = Number(req.query.year_a);
        const yearB = Number(req.query.year_b);
        const monthParam = req.query.month ? Number(req.query.month) : null;
        const [periodA, periodB] = await Promise.all([
          getAvailabilityForPeriod(yearA, monthParam),
          getAvailabilityForPeriod(yearB, monthParam),
        ]);

        const [recsA, recsB, fullRecsA, fullRecsB] = await Promise.all([
          db.all(
            `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`,
            [periodA.from, periodA.to]
          ),
          db.all(
            `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`,
            [periodB.from, periodB.to]
          ),
          monthParam
            ? db.all(
                `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`,
                [`${yearA}-01-01`, `${yearA}-12-31`]
              )
            : Promise.resolve(null),
          monthParam
            ? db.all(
                `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`,
                [`${yearB}-01-01`, `${yearB}-12-31`]
              )
            : Promise.resolve(null),
        ]);

        const allYearA = fullRecsA || recsA;
        const allYearB = fullRecsB || recsB;

        let entities;
        if (rawIds.length > 0) {
          const placeholders = rawIds.map(() => '?').join(',');
          entities = await db.all(`SELECT id, name, is_active FROM ${cfg.table} WHERE id IN (${placeholders})`, rawIds);
        } else {
          const counts = new Map();
          for (const r of [...recsA, ...recsB]) {
            const id = Number(r[cfg.fk]);
            counts.set(id, (counts.get(id) || 0) + 1);
          }
          const topIds = Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([id]) => id);
          if (topIds.length > 0) {
            const ph = topIds.map(() => '?').join(',');
            entities = await db.all(`SELECT id, name, is_active FROM ${cfg.table} WHERE id IN (${ph})`, topIds);
            entities.sort((a, b) => (counts.get(Number(b.id)) || 0) - (counts.get(Number(a.id)) || 0));
          } else {
            entities = [];
          }
        }

        let blockMinorA = 0;
        for (const r of recsA) {
          if (classifyBreakdown(Number(r.duration_minutes), settings) === 'Minor') blockMinorA += Number(r.duration_minutes);
        }
        let blockMinorB = 0;
        for (const r of recsB) {
          if (classifyBreakdown(Number(r.duration_minutes), settings) === 'Minor') blockMinorB += Number(r.duration_minutes);
        }

        const items = entities.map((e) => {
          const eRecsA = recsA.filter((r) => Number(r[cfg.fk]) === Number(e.id));
          const eRecsB = recsB.filter((r) => Number(r[cfg.fk]) === Number(e.id));
          const eFullA = allYearA.filter((r) => Number(r[cfg.fk]) === Number(e.id));
          const eFullB = allYearB.filter((r) => Number(r[cfg.fk]) === Number(e.id));

          const metricsA = computeMetrics(e.id, e.name, eRecsA, periodA.available_minutes, blockMinorA, settings, Boolean(e.is_active));
          const metricsB = computeMetrics(e.id, e.name, eRecsB, periodB.available_minutes, blockMinorB, settings, Boolean(e.is_active));

          const monthlySeries = [];
          for (let m = 1; m <= 12; m++) {
            const mm = String(m).padStart(2, '0');
            const avA = daysOff.forMonth(yearA, m, settings.hours_per_day);
            const avB = daysOff.forMonth(yearB, m, settings.hours_per_day);
            const mA = computeMetrics(m, ARABIC_MONTHS[m - 1], eFullA.filter((r) => String(r.breakdown_date).startsWith(`${yearA}-${mm}`)), avA.available_minutes, null, settings);
            const mB = computeMetrics(m, ARABIC_MONTHS[m - 1], eFullB.filter((r) => String(r.breakdown_date).startsWith(`${yearB}-${mm}`)), avB.available_minutes, null, settings);
            monthlySeries.push({
              month: m,
              month_name_ar: ARABIC_MONTHS[m - 1],
              a_count: mA.total_count,
              b_count: mB.total_count,
              a_major: mA.major.count,
              b_major: mB.major.count,
              a_minor: mA.minor.count,
              b_minor: mB.minor.count,
              a_repair: mA.repair_time.minor_only,
              b_repair: mB.repair_time.minor_only,
              a_mttr: mA.mttr.minor_only,
              b_mttr: mB.mttr.minor_only,
              a_mtbf: mA.mtbf.minor_only,
              b_mtbf: mB.mtbf.minor_only,
            });
          }

          return {
            group_id: Number(e.id),
            group_label: e.name,
            is_active: Boolean(e.is_active),
            metrics_a: metricsA,
            metrics_b: metricsB,
            monthly_series: monthlySeries,
          };
        });

        return res.json({
          mode,
          yoy: true,
          year_a: yearA,
          year_b: yearB,
          month: monthParam,
          period_a: periodA,
          period_b: periodB,
          items,
        });
      }

      const yearParam = String(req.query.year || 'all');
      const monthParam = req.query.month ? Number(req.query.month) : null;
      const period = await getAvailabilityForPeriod(yearParam, monthParam);

      let entities;
      let allPeriodRecs;
      const periodRecsPromise = db.all(
        `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`,
        [period.from, period.to]
      );
      if (rawIds.length > 0) {
        const placeholders = rawIds.map(() => '?').join(',');
        [entities, allPeriodRecs] = await Promise.all([
          db.all(`SELECT id, name, is_active FROM ${cfg.table} WHERE id IN (${placeholders})`, rawIds),
          periodRecsPromise,
        ]);
      } else {
        // Default: top 5 entities by breakdown count in the selected period
        [entities, allPeriodRecs] = await Promise.all([
          db.all(
            `SELECT e.id, e.name, e.is_active, COUNT(b.id) AS cnt
             FROM ${cfg.table} e
             JOIN breakdowns b ON b.${cfg.fk} = e.id AND b.status = 'active'
                  AND b.breakdown_date >= ? AND b.breakdown_date <= ?
             GROUP BY e.id, e.name, e.is_active
             ORDER BY cnt DESC
             LIMIT 5`,
            [period.from, period.to]
          ),
          periodRecsPromise,
        ]);
      }

      let blockMinorTotal = 0;
      for (const r of allPeriodRecs) {
        if (classifyBreakdown(Number(r.duration_minutes), settings) === 'Minor') {
          blockMinorTotal += Number(r.duration_minutes);
        }
      }

      // Build entity metrics + breakdown timeline (by year if year=all, else by month 1..12)
      const yearsInPeriod = Array.from(
        new Set(allPeriodRecs.map((r) => Number(String(r.breakdown_date).slice(0, 4))).filter(Boolean))
      ).sort((a, b) => a - b);

      const items = [];
      for (const e of entities) {
        const eRecs = allPeriodRecs.filter((r) => Number(r[cfg.fk]) === Number(e.id));
        const metrics = computeMetrics(
          e.id,
          e.name,
          eRecs,
          period.available_minutes,
          blockMinorTotal,
          settings,
          Boolean(e.is_active)
        );

        const timeline = [];
        if (yearParam.toLowerCase() === 'all') {
          for (const y of yearsInPeriod) {
            const yrPeriod = await getAvailabilityForPeriod(y, null);
            const yRecs = eRecs.filter((r) => String(r.breakdown_date).startsWith(`${y}-`));
            const ym = computeMetrics(y, String(y), yRecs, yrPeriod.available_minutes, null, settings);
            timeline.push({
              label: String(y),
              total_count: ym.total_count,
              major_count: ym.major.count,
              minor_count: ym.minor.count,
              major_duration: ym.major.duration,
              minor_duration: ym.minor.duration,
              mttr: ym.mttr.minor_only,
              mtbf: ym.mtbf.minor_only,
            });
          }
        } else {
          const y = Number(yearParam);
          for (let m = 1; m <= 12; m++) {
            const mm = String(m).padStart(2, '0');
            const mAv = daysOff.forMonth(y, m, settings.hours_per_day);
            const mRecs = eRecs.filter((r) => String(r.breakdown_date).startsWith(`${y}-${mm}`));
            const mmMet = computeMetrics(m, ARABIC_MONTHS[m - 1], mRecs, mAv.available_minutes, null, settings);
            timeline.push({
              month: m,
              label: ARABIC_MONTHS[m - 1],
              total_count: mmMet.total_count,
              major_count: mmMet.major.count,
              minor_count: mmMet.minor.count,
              major_duration: mmMet.major.duration,
              minor_duration: mmMet.minor.duration,
              mttr: mmMet.mttr.minor_only,
              mtbf: mmMet.mtbf.minor_only,
            });
          }
        }

        items.push({
          ...metrics,
          timeline,
        });
      }

      res.json({
        mode,
        year: yearParam,
        month: monthParam,
        period,
        items,
      });
    } catch (err) {
      next(err);
    }
  });

  // Executive Maintenance Dashboard — single fast aggregated endpoint
  router.get('/dashboard', async (req, res, next) => {
    try {
      const yearParam = String(req.query.year || 'latest').trim().toLowerCase();
      const basisParam = String(req.query.basis || 'minor').trim().toLowerCase();
      const basis = ['minor', 'major', 'all'].includes(basisParam) ? basisParam : 'minor';
      const plantId = req.query.plant_id ? Number(req.query.plant_id) : null;
      const deptId = req.query.department_id ? Number(req.query.department_id) : null;

      const [settings, daysOff, plants, departments, machineTypes, technicians, dupNotesRows, allActive] = await Promise.all([
        getSettings(db),
        createDaysOffLookup(db),
        db.all('SELECT id, name, is_active FROM plants ORDER BY id'),
        db.all('SELECT id, name, is_active FROM departments ORDER BY id'),
        db.all('SELECT id, name, is_active FROM machine_types ORDER BY id'),
        db.all('SELECT id, name, is_active FROM technicians ORDER BY id'),
        db.all('SELECT unique_key, root_cause_action_plan FROM duplicate_notes'),
        db.all(
          `SELECT b.id, b.machine_id, b.machine_name, b.plant_id, b.department_id, b.machine_type_id,
                  b.technician_id, b.breakdown_date, b.duration_minutes, b.description, b.solution,
                  b.production_effect, b.production_effect_minutes, b.unique_key
           FROM breakdowns b
           WHERE b.status = 'active'`
        ),
      ]);

      const plantNameById = new Map(plants.map((p) => [Number(p.id), p.name]));
      const typeNameById = new Map(machineTypes.map((mt) => [Number(mt.id), mt.name]));
      const techNameById = new Map(technicians.map((t) => [Number(t.id), t.name]));
      const notesMap = new Map(
        dupNotesRows
          .filter((n) => n.root_cause_action_plan && String(n.root_cause_action_plan).trim())
          .map((n) => [n.unique_key, String(n.root_cause_action_plan).trim()])
      );

      // Apply optional Plant & Department scope filters
      const scopedAll = allActive.filter((r) => {
        if (plantId && Number(r.plant_id) !== plantId) return false;
        if (deptId && Number(r.department_id) !== deptId) return false;
        return true;
      });

      const yearsPresent = Array.from(
        new Set(allActive.map((r) => Number(String(r.breakdown_date).slice(0, 4))).filter(Boolean))
      ).sort((a, b) => a - b);

      const isAllYears = yearParam === 'all';
      const selectedYear = isAllYears
        ? null
        : yearParam === 'latest' || Number.isNaN(Number(yearParam))
          ? yearsPresent[yearsPresent.length - 1] || new Date().getFullYear()
          : Number(yearParam);

      const today = getTodayDateString();
      const hrs = settings.hours_per_day;

      function calcPeriodAvail(y) {
        if (y === null) {
          let cal = 0;
          let off = 0;
          const yrs = yearsPresent.length ? yearsPresent : [new Date().getFullYear()];
          for (const yr of yrs) {
            const r = getUpToDateRange(yr, today);
            const a = daysOff.forUpToDate(yr, r.from, r.to, hrs);
            cal += a.calendar_days;
            off += a.days_off;
          }
          const wd = Math.max(0, cal - off);
          return { working_days: wd, available_minutes: Math.round(wd * hrs * 60) };
        }
        const r = getUpToDateRange(y, today);
        return daysOff.forUpToDate(y, r.from, r.to, hrs);
      }

      const matchesBasis = (r) => {
        if (basis === 'all') return true;
        const cls = classifyBreakdown(Number(r.duration_minutes) || 0, settings);
        return basis === 'major' ? cls === 'Major' : cls === 'Minor';
      };

      const filterYearUtd = (list, y) => {
        if (y === null) return list;
        const r = getUpToDateRange(y, today);
        return list.filter((rec) => rec.breakdown_date >= r.from && rec.breakdown_date <= r.to);
      };

      const allPeriodRecs = filterYearUtd(scopedAll, selectedYear);
      const periodRecs = allPeriodRecs.filter(matchesBasis);
      const currAvail = calcPeriodAvail(selectedYear);

      function summarizeKpis(fullRecs, availMin) {
        const mAll = computeMetrics(null, 'overall', fullRecs, availMin, null, settings);
        const basisRecs = fullRecs.filter(matchesBasis);
        const mBasis = computeMetrics(null, 'overall', basisRecs, availMin, null, settings);

        const basisDuration =
          basis === 'minor' ? mAll.repair_time.minor_only : basis === 'major' ? mAll.major.duration : mAll.total_duration;
        const basisMttr =
          basis === 'minor' ? mAll.mttr.minor_only : basis === 'major' ? mAll.major.mttr : mAll.mttr.all_breakdowns;
        const basisMtbf =
          basis === 'minor' ? mAll.mtbf.minor_only : basis === 'major' ? mAll.major.mtbf : mAll.mtbf.all_breakdowns;

        // On 'minor' (Analysis default) & 'all', Production Impact matches AnalysisPage (all breakdowns affecting production);
        // on 'major', it isolates Major breakdowns affecting production.
        const prodSource = basis === 'major' ? mBasis.production_effect : mAll.production_effect;

        let pendingSolutions = 0;
        const pendingSource = basis === 'major' ? basisRecs : fullRecs;
        for (const r of pendingSource) {
          if (!r.solution || !String(r.solution).trim()) pendingSolutions++;
        }

        const availabilityPct =
          availMin > 0 ? Math.max(0, Math.min(100, Number((((availMin - basisDuration) / availMin) * 100).toFixed(2)))) : 100;

        return {
          availability_pct: availabilityPct,
          total_count: basis === 'major' ? mAll.major.count : mAll.total_count,
          basis_count: basisRecs.length,
          total_duration: basisDuration,
          all_duration: mAll.total_duration,
          major_count: mAll.major.count,
          major_duration: mAll.major.duration,
          minor_count: mAll.minor.count,
          minor_duration: mAll.minor.duration,
          mttr: basisMttr,
          mtbf: basisMtbf,
          mttr_minor: mAll.mttr.minor_only,
          mtbf_minor: mAll.mtbf.minor_only,
          production_loss_count: prodSource.count,
          production_loss_minutes: prodSource.duration,
          pending_solutions: pendingSolutions,
        };
      }

      const kpis = summarizeKpis(allPeriodRecs, currAvail.available_minutes);
      let prevYear = null;
      let prevKpis = null;
      if (!isAllYears && selectedYear && yearsPresent.includes(selectedYear - 1)) {
        prevYear = selectedYear - 1;
        const prevRecs = filterYearUtd(scopedAll, prevYear);
        const prevAvail = calcPeriodAvail(prevYear);
        prevKpis = summarizeKpis(prevRecs, prevAvail.available_minutes);
      }

      // 1. Multi-year monthly overlay (up to last 4 years present)
      const overlayYears = yearsPresent.slice(-4);
      const multiYearTrend = [];
      for (let m = 1; m <= 12; m++) {
        const mm = String(m).padStart(2, '0');
        const row = { month: m, month_name_ar: ARABIC_MONTHS[m - 1] };
        for (const y of overlayYears) {
          const mFullRecs = scopedAll.filter((r) => String(r.breakdown_date).startsWith(`${y}-${mm}`));
          const mAvail = daysOff.forMonth(y, m, hrs);
          const met = computeMetrics(m, ARABIC_MONTHS[m - 1], mFullRecs, mAvail.available_minutes, null, settings);
          row[`count_${y}`] = basis === 'minor' ? met.minor.count : basis === 'major' ? met.major.count : met.total_count;
          row[`downtime_${y}`] =
            basis === 'minor' ? met.repair_time.minor_only : basis === 'major' ? met.major.duration : met.total_duration;
          row[`mttr_${y}`] =
            basis === 'minor' ? met.mttr.minor_only : basis === 'major' ? met.major.mttr : met.mttr.all_breakdowns;
          row[`mtbf_${y}`] =
            basis === 'minor' ? met.mtbf.minor_only : basis === 'major' ? met.mtbf.major_only : met.mtbf.all_breakdowns;
        }
        multiYearTrend.push(row);
      }

      // 2. Top 10 Bad Actors (Pareto 80/20 by total downtime)
      const machMap = new Map();
      let grandDowntime = 0;
      for (const r of periodRecs) {
        const dur = Number(r.duration_minutes) || 0;
        grandDowntime += dur;
        const mid = Number(r.machine_id);
        let entry = machMap.get(mid);
        if (!entry) {
          entry = {
            machine_id: mid,
            machine_name: r.machine_name,
            plant_name: plantNameById.get(Number(r.plant_id)) || '',
            machine_type_name: typeNameById.get(Number(r.machine_type_id)) || '',
            count: 0,
            major_count: 0,
            minor_count: 0,
            total_duration: 0,
          };
          machMap.set(mid, entry);
        }
        entry.count++;
        entry.total_duration += dur;
        if (classifyBreakdown(dur, settings) === 'Major') entry.major_count++;
        else entry.minor_count++;
      }
      const sortedMachines = Array.from(machMap.values()).sort((a, b) => b.total_duration - a.total_duration || b.count - a.count);
      let runningDur = 0;
      const paretoMachines = sortedMachines.slice(0, 10).map((item) => {
        runningDur += item.total_duration;
        return {
          ...item,
          share_pct: grandDowntime > 0 ? Number(((item.total_duration / grandDowntime) * 100).toFixed(1)) : 0,
          cumulative_pct: grandDowntime > 0 ? Number(((runningDur / grandDowntime) * 100).toFixed(1)) : 0,
        };
      });

      // 3. Breakdown Heatmap: Months x Plants AND Months x Top 6 Machine Types
      function buildHeatmap(entitiesList, fk) {
        let maxCount = 0;
        let maxDuration = 0;
        const rowsOut = entitiesList.map((ent) => {
          const cells = [];
          let rowTotalCount = 0;
          let rowTotalDur = 0;
          for (let m = 1; m <= 12; m++) {
            const mm = String(m).padStart(2, '0');
            let c = 0;
            let d = 0;
            for (const r of periodRecs) {
              if (Number(r[fk]) === Number(ent.id) && String(r.breakdown_date).slice(5, 7) === mm) {
                c++;
                d += Number(r.duration_minutes) || 0;
              }
            }
            if (c > maxCount) maxCount = c;
            if (d > maxDuration) maxDuration = d;
            rowTotalCount += c;
            rowTotalDur += d;
            cells.push({ month: m, count: c, duration: d });
          }
          return { id: Number(ent.id), name: ent.name, total_count: rowTotalCount, total_duration: rowTotalDur, cells };
        });
        return { max_count: maxCount, max_duration: maxDuration, rows: rowsOut.filter((r) => r.total_count > 0) };
      }

      const typeCounts = new Map();
      for (const r of periodRecs) {
        const tid = Number(r.machine_type_id);
        typeCounts.set(tid, (typeCounts.get(tid) || 0) + 1);
      }
      const topTypes = machineTypes
        .filter((mt) => typeCounts.has(Number(mt.id)))
        .sort((a, b) => (typeCounts.get(Number(b.id)) || 0) - (typeCounts.get(Number(a.id)) || 0))
        .slice(0, 8);

      const heatmap = {
        by_plant: buildHeatmap(plants, 'plant_id'),
        by_machine_type: buildHeatmap(topTypes, 'machine_type_id'),
      };

      // 4. Plant Performance Breakdown
      const plantBreakdown = plants
        .map((p) => {
          const pFullRecs = allPeriodRecs.filter((r) => Number(r.plant_id) === Number(p.id));
          const pBasisRecs = pFullRecs.filter(matchesBasis);
          if (pBasisRecs.length === 0) return null;
          const m = computeMetrics(p.id, p.name, pFullRecs, currAvail.available_minutes, null, settings, Boolean(p.is_active));
          return {
            id: Number(p.id),
            name: p.name,
            total_count: basis === 'minor' ? m.minor.count : basis === 'major' ? m.major.count : m.total_count,
            total_duration:
              basis === 'minor' ? m.repair_time.minor_only : basis === 'major' ? m.major.duration : m.total_duration,
            major_count: m.major.count,
            minor_count: m.minor.count,
            prod_effect_count: m.production_effect.count,
            mttr: basis === 'minor' ? m.mttr.minor_only : basis === 'major' ? m.major.mttr : m.mttr.all_breakdowns,
            mtbf: basis === 'minor' ? m.mtbf.minor_only : basis === 'major' ? m.mtbf.major_only : m.mtbf.all_breakdowns,
          };
        })
        .filter(Boolean)
        .sort((a, b) => b.total_duration - a.total_duration);

      // 5. Top Technicians Leaderboard (top 8 by resolved breakdown count in selected basis)
      const techMap = new Map();
      for (const r of periodRecs) {
        const tid = Number(r.technician_id);
        if (!techMap.has(tid)) techMap.set(tid, []);
        techMap.get(tid).push(r);
      }
      const topTechnicians = Array.from(techMap.entries())
        .map(([tid, recs]) => {
          const m = computeMetrics(tid, techNameById.get(tid) || '—', recs, currAvail.available_minutes, null, settings);
          return {
            id: tid,
            name: techNameById.get(tid) || '—',
            total_count: m.total_count,
            major_count: m.major.count,
            minor_count: m.minor.count,
            total_duration: m.total_duration,
            mttr: basis === 'minor' ? m.mttr.minor_only : basis === 'major' ? m.major.mttr : m.mttr.all_breakdowns,
          };
        })
        .sort((a, b) => b.total_count - a.total_count || b.total_duration - a.total_duration)
        .slice(0, 8);

      // 6. Top Recurring Faults Watchlist (prioritize faults missing a Root Cause & Action Plan)
      const dupMap = new Map();
      for (const r of periodRecs) {
        let entry = dupMap.get(r.unique_key);
        if (!entry) {
          entry = {
            unique_key: r.unique_key,
            machine_name: r.machine_name,
            plant_name: plantNameById.get(Number(r.plant_id)) || '',
            sample_description: r.description,
            occurrences: 0,
            total_duration: 0,
            has_plan: notesMap.has(r.unique_key),
            plan: notesMap.get(r.unique_key) || '',
          };
          dupMap.set(r.unique_key, entry);
        }
        entry.occurrences++;
        entry.total_duration += Number(r.duration_minutes) || 0;
      }
      const recurringWatchlist = Array.from(dupMap.values())
        .filter((d) => d.occurrences > 1)
        .sort((a, b) => Number(a.has_plan) - Number(b.has_plan) || b.occurrences - a.occurrences || b.total_duration - a.total_duration)
        .slice(0, 7);

      res.json({
        year: isAllYears ? 'all' : selectedYear,
        basis,
        prev_year: prevYear,
        available_years: yearsPresent,
        overlay_years: overlayYears,
        filters: { plant_id: plantId, department_id: deptId },
        plants,
        departments,
        kpis,
        prev_kpis: prevKpis,
        multi_year_trend: multiYearTrend,
        pareto_machines: paretoMachines,
        heatmap,
        plant_breakdown: plantBreakdown,
        top_technicians: topTechnicians,
        recurring_watchlist: recurringWatchlist,
      });
    } catch (err) {
      next(err);
    }
  });

  // Full multi-sheet Excel Export (same structure as original workbook, scales to any row count) — Admin ONLY
  router.get('/export', requireAdmin, async (req, res, next) => {
    try {
      const settings = await getSettings(db);
      const { buf, filename } = await buildFullExcelWorkbook(db, settings, {
        yearParam: req.query.year,
        monthParam: req.query.month,
      });

      await logAudit(
        db,
        'export',
        null,
        'excel_export',
        null,
        { filename, year: req.query.year || 'default', month: req.query.month || null },
        auditMeta(req)
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
