import { Router } from 'express';
import { auditMeta, logAudit } from '../db.js';
import {
  ApiError,
  ARABIC_MONTHS,
  createDaysOffLookup,
  getAvailableMinutesForMonth,
  getCalendarDays,
  getSettings,
} from '../rules.js';

export function createDaysOffRouter(db) {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const year = Number(req.query.year) || new Date().getFullYear();
      const plantId = req.query.plant_id ? Number(req.query.plant_id) : null;
      const [settings, daysOff] = await Promise.all([getSettings(db), createDaysOffLookup(db)]);

      const months = [];
      let totalDaysOff = 0;
      let totalWorkingDays = 0;
      let totalAvailableMinutes = 0;

      for (let m = 1; m <= 12; m++) {
        const info = daysOff.forMonth(year, m, settings.hours_per_day, plantId);
        totalDaysOff += info.days_off;
        totalWorkingDays += info.working_days;
        totalAvailableMinutes += info.available_minutes;
        months.push({
          year,
          month: m,
          month_name_ar: ARABIC_MONTHS[m - 1],
          ...info,
        });
      }

      res.json({
        year,
        plant_id: plantId,
        hours_per_day: settings.hours_per_day,
        months,
        totals: {
          days_off: totalDaysOff,
          working_days: totalWorkingDays,
          available_minutes: totalAvailableMinutes,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:year/:month', async (req, res, next) => {
    try {
      const year = Number(req.params.year);
      const month = Number(req.params.month);
      const plantId = req.body?.plant_id ? Number(req.body.plant_id) : null;
      const daysOff = Number(req.body?.days_off);

      if (!year || year < 2000 || year > 2100) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid year.', 'year');
      }
      if (!month || month < 1 || month > 12) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Month must be 1..12.', 'month');
      }
      const calDays = getCalendarDays(year, month);
      if (Number.isNaN(daysOff) || daysOff < 0 || daysOff > calDays) {
        throw new ApiError(422, 'VALIDATION_FAILED', `Days off must be between 0 and ${calDays}.`, 'days_off');
      }

      const existing = await db.get(
        `SELECT * FROM days_off_monthly WHERE COALESCE(plant_id, -1) = COALESCE(?, -1) AND year = ? AND month = ?`,
        [plantId, year, month]
      );

      if (existing) {
        await db.run(`UPDATE days_off_monthly SET days_off = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
          daysOff,
          existing.id,
        ]);
      } else {
        await db.run(`INSERT INTO days_off_monthly (plant_id, year, month, days_off) VALUES (?, ?, ?, ?)`, [
          plantId,
          year,
          month,
          daysOff,
        ]);
      }

      const settings = await getSettings(db);
      const info = await getAvailableMinutesForMonth(db, year, month, settings.hours_per_day, plantId);
      await logAudit(db, 'days_off', null, 'update', existing, { year, month, plantId, days_off: daysOff }, auditMeta(req));

      res.json({
        data: {
          year,
          month,
          month_name_ar: ARABIC_MONTHS[month - 1],
          ...info,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
