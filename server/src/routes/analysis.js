import { Router } from 'express';
import XLSX from 'xlsx';
import { requireAdmin } from '../auth.js';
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
      const settings = await getSettings(db);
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
          const a = await getAvailableMinutesForUpToDate(db, y, r.from, r.to, settings.hours_per_day);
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
        avail = await getAvailableMinutesForUpToDate(db, year, range.from, range.to, settings.hours_per_day);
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
      const settings = await getSettings(db);

      const mm = String(month).padStart(2, '0');
      const calDays = getCalendarDays(year, month);
      const from = `${year}-${mm}-01`;
      const to = `${year}-${mm}-${String(calDays).padStart(2, '0')}`;

      const avail = await getAvailableMinutesForMonth(db, year, month, settings.hours_per_day);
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

      const groups = [];
      for (const dk of dupKeys) {
        const recParams = [dk.unique_key];
        let recWhere = `WHERE b.status = 'active' AND b.unique_key = ?`;
        if (year) {
          recWhere += ` AND substr(b.breakdown_date, 1, 4) = ?`;
          recParams.push(String(year));
        }
        const records = (
          await db.all(
            `SELECT b.id, b.breakdown_date, b.duration_minutes, b.description, b.solution,
                    b.machine_name, mt.name AS machine_type_name, t.name AS technician_name, p.name AS plant_name
             FROM breakdowns b
             JOIN machine_types mt ON mt.id = b.machine_type_id
             JOIN technicians t ON t.id = b.technician_id
             JOIN plants p ON p.id = b.plant_id
             ${recWhere}
             ORDER BY b.breakdown_date DESC, b.id DESC`,
            recParams
          )
        ).map((r) => ({
          ...r,
          duration_minutes: Number(r.duration_minutes),
          classification: classifyBreakdown(Number(r.duration_minutes), settings),
        }));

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
      const settings = await getSettings(db);

      const filterConditions = [`status = 'active'`];
      const filterParams = [];
      if (entityType !== 'overall' && entityId && GROUP_CONFIG[entityType]) {
        filterConditions.push(`${GROUP_CONFIG[entityType].fk} = ?`);
        filterParams.push(entityId);
      }

      const baseWhere = filterConditions.join(' AND ');
      const range = getUpToDateRange(year);
      const utdAvail = await getAvailableMinutesForUpToDate(db, year, range.from, range.to, settings.hours_per_day);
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
        const avail = await getAvailableMinutesForMonth(db, year, m, settings.hours_per_day);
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
      const settings = await getSettings(db);
      const today = getTodayDateString();

      async function getAvailabilityForPeriod(yearParam, monthParam) {
        if (String(yearParam).toLowerCase() === 'all') {
          const bounds = await db.get(
            `SELECT MIN(breakdown_date) AS min_d, MAX(breakdown_date) AS max_d FROM breakdowns WHERE status = 'active'`
          );
          const minYear = bounds?.min_d ? Number(String(bounds.min_d).slice(0, 4)) : new Date().getFullYear();
          const maxYear = bounds?.max_d ? Number(String(bounds.max_d).slice(0, 4)) : new Date().getFullYear();
          let totalCal = 0;
          let totalOff = 0;
          for (let y = minYear; y <= maxYear; y++) {
            const r = getUpToDateRange(y, today);
            const a = await getAvailableMinutesForUpToDate(db, y, r.from, r.to, settings.hours_per_day);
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
          const a = await getAvailableMinutesForMonth(db, y, m, settings.hours_per_day);
          return {
            from: `${y}-${mm}-01`,
            to: `${y}-${mm}-${String(cal).padStart(2, '0')}`,
            available_minutes: a.available_minutes,
            working_days: a.working_days,
          };
        }
        const r = getUpToDateRange(y, today);
        const a = await getAvailableMinutesForUpToDate(db, y, r.from, r.to, settings.hours_per_day);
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

        const periodA = await getAvailabilityForPeriod(yearA, month);
        const periodB = await getAvailabilityForPeriod(yearB, month);

        const recsA = await db.all(
          `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?${extraWhere}`,
          [periodA.from, periodA.to, ...extraParams]
        );
        const recsB = await db.all(
          `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?${extraWhere}`,
          [periodB.from, periodB.to, ...extraParams]
        );

        const metricsA = computeMetrics(yearA, String(yearA), recsA, periodA.available_minutes, null, settings);
        const metricsB = computeMetrics(yearB, String(yearB), recsB, periodB.available_minutes, null, settings);

        // Monthly side-by-side series for the two years
        const allRecsA = month
          ? await db.all(
              `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?${extraWhere}`,
              [`${yearA}-01-01`, `${yearA}-12-31`, ...extraParams]
            )
          : recsA;
        const allRecsB = month
          ? await db.all(
              `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?${extraWhere}`,
              [`${yearB}-01-01`, `${yearB}-12-31`, ...extraParams]
            )
          : recsB;

        const monthlySeries = [];
        for (let m = 1; m <= 12; m++) {
          const mm = String(m).padStart(2, '0');
          const avA = await getAvailableMinutesForMonth(db, yearA, m, settings.hours_per_day);
          const avB = await getAvailableMinutesForMonth(db, yearB, m, settings.hours_per_day);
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

      // Per Technician or Per Machine comparison
      const cfg = GROUP_CONFIG[mode];
      if (!cfg) {
        return res.status(422).json({ error: { code: 'VALIDATION_FAILED', message: 'Invalid compare mode.' } });
      }

      const yearParam = String(req.query.year || 'all');
      const monthParam = req.query.month ? Number(req.query.month) : null;
      const period = await getAvailabilityForPeriod(yearParam, monthParam);

      const rawIds = String(req.query.ids || '')
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);

      let entities;
      if (rawIds.length > 0) {
        const placeholders = rawIds.map(() => '?').join(',');
        entities = await db.all(`SELECT id, name, is_active FROM ${cfg.table} WHERE id IN (${placeholders})`, rawIds);
      } else {
        // Default: top 5 entities by breakdown count in the selected period
        entities = await db.all(
          `SELECT e.id, e.name, e.is_active, COUNT(b.id) AS cnt
           FROM ${cfg.table} e
           JOIN breakdowns b ON b.${cfg.fk} = e.id AND b.status = 'active'
                AND b.breakdown_date >= ? AND b.breakdown_date <= ?
           GROUP BY e.id, e.name, e.is_active
           ORDER BY cnt DESC
           LIMIT 5`,
          [period.from, period.to]
        );
      }

      const allPeriodRecs = await db.all(
        `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`,
        [period.from, period.to]
      );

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
            const mAv = await getAvailableMinutesForMonth(db, y, m, settings.hours_per_day);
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

  // Excel Export restricted strictly to Developer/Admin so company data cannot be bulk-downloaded by others
  router.get('/export', requireAdmin, async (req, res, next) => {
    try {
      const mode = String(req.query.mode || 'up-to-date');
      const year = Number(req.query.year) || new Date().getFullYear();
      const month = Number(req.query.month) || new Date().getMonth() + 1;
      const groupBy = String(req.query.group_by || 'plant');
      const settings = await getSettings(db);

      let from, to, avail;
      if (mode === 'monthly') {
        const mm = String(month).padStart(2, '0');
        const calDays = getCalendarDays(year, month);
        from = `${year}-${mm}-01`;
        to = `${year}-${mm}-${String(calDays).padStart(2, '0')}`;
        avail = await getAvailableMinutesForMonth(db, year, month, settings.hours_per_day);
      } else {
        const range = getUpToDateRange(year);
        from = range.from;
        to = range.to;
        avail = await getAvailableMinutesForUpToDate(db, year, from, to, settings.hours_per_day);
      }

      const records = await db.all(
        `SELECT * FROM breakdowns WHERE status = 'active' AND breakdown_date >= ? AND breakdown_date <= ?`,
        [from, to]
      );

      const block = await computeBlock(db, records, avail.available_minutes, groupBy, settings);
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
    } catch (err) {
      next(err);
    }
  });

  return router;
}
