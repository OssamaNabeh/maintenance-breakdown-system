import { Router } from 'express';
import { logAudit } from '../db.js';
import {
  ApiError,
  buildUniqueKey,
  calculateDurationMinutes,
  classifyBreakdown,
  extractDateOnly,
  getSettings,
} from '../rules.js';

export function createBreakdownsRouter(db) {
  const router = Router();

  router.get('/check-duplicate', async (req, res, next) => {
    try {
      const { machine_id, machine_name, description } = req.query;
      let mName = machine_name ? String(machine_name) : '';
      if (!mName && machine_id) {
        const m = await db.get('SELECT name FROM machines WHERE id = ?', [Number(machine_id)]);
        if (m) mName = m.name;
      }
      if (!mName || !description || !String(description).trim()) {
        return res.json({ unique_key: '', repeated_key_count: 0 });
      }
      const key = buildUniqueKey(mName, String(description));
      const row = await db.get(`SELECT COUNT(*) AS cnt FROM breakdowns WHERE status = 'active' AND unique_key = ?`, [key]);
      res.json({ unique_key: key, repeated_key_count: Number(row?.cnt ?? 0) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/suggestions', async (req, res, next) => {
    try {
      const { machine_id, machine_type_id, q } = req.query;
      const params = [];
      let where = `WHERE status = 'active'`;

      if (machine_id) {
        where += ` AND machine_id = ?`;
        params.push(Number(machine_id));
      } else if (machine_type_id) {
        where += ` AND machine_type_id = ?`;
        params.push(Number(machine_type_id));
      }

      if (q && String(q).trim()) {
        where += ` AND description LIKE ?`;
        params.push(`%${String(q).trim()}%`);
      }

      let rows = (
        await db.all(
          `SELECT TRIM(description) AS text, COUNT(*) AS freq
           FROM breakdowns
           ${where}
           GROUP BY TRIM(description)
           ORDER BY freq DESC, MAX(breakdown_date) DESC
           LIMIT 12`,
          params
        )
      ).map((r) => ({ text: r.text, freq: Number(r.freq) }));

      if (rows.length < 4 && machine_id && machine_type_id) {
        const fallbackParams = [Number(machine_type_id)];
        let fbWhere = `WHERE status = 'active' AND machine_type_id = ?`;
        if (q && String(q).trim()) {
          fbWhere += ` AND description LIKE ?`;
          fallbackParams.push(`%${String(q).trim()}%`);
        }
        const fbRows = (
          await db.all(
            `SELECT TRIM(description) AS text, COUNT(*) AS freq
             FROM breakdowns
             ${fbWhere}
             GROUP BY TRIM(description)
             ORDER BY freq DESC
             LIMIT 12`,
            fallbackParams
          )
        ).map((r) => ({ text: r.text, freq: Number(r.freq) }));
        const seen = new Set(rows.map((r) => r.text));
        for (const r of fbRows) {
          if (!seen.has(r.text)) {
            rows.push(r);
            seen.add(r.text);
          }
        }
        rows = rows.slice(0, 12);
      }

      res.json({ data: rows });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      const {
        from,
        to,
        plant_id,
        department_id,
        machine_type_id,
        machine_id,
        technician_id,
        classification,
        production_effect,
        status = 'active',
        repeated_only,
        pending_solution,
        q,
        page = '1',
        limit = '25',
        sort = 'date_desc',
      } = req.query;

      const settings = await getSettings(db);
      const threshold = settings.classification_threshold_minutes;
      const majorCond =
        settings.classification_boundary_rule === 'major'
          ? `b.duration_minutes >= ${threshold}`
          : `b.duration_minutes > ${threshold}`;

      const conditions = [];
      const params = [];

      if (status && status !== 'all') {
        conditions.push('b.status = ?');
        params.push(String(status));
      }
      if (from) {
        conditions.push('b.breakdown_date >= ?');
        params.push(String(from));
      }
      if (to) {
        conditions.push('b.breakdown_date <= ?');
        params.push(String(to));
      }
      if (plant_id) {
        conditions.push('b.plant_id = ?');
        params.push(Number(plant_id));
      }
      if (department_id) {
        conditions.push('b.department_id = ?');
        params.push(Number(department_id));
      }
      if (machine_type_id) {
        conditions.push('b.machine_type_id = ?');
        params.push(Number(machine_type_id));
      }
      if (machine_id) {
        conditions.push('b.machine_id = ?');
        params.push(Number(machine_id));
      }
      if (technician_id) {
        conditions.push('b.technician_id = ?');
        params.push(Number(technician_id));
      }
      if (classification === 'Major') {
        conditions.push(`(${majorCond})`);
      } else if (classification === 'Minor') {
        conditions.push(`NOT (${majorCond})`);
      }
      if (production_effect === 'true' || production_effect === '1') {
        conditions.push('b.production_effect = 1');
      } else if (production_effect === 'false' || production_effect === '0') {
        conditions.push('b.production_effect = 0');
      }
      if (pending_solution === 'true' || pending_solution === '1') {
        conditions.push(`(b.solution IS NULL OR TRIM(b.solution) = '')`);
      }
      if (repeated_only === 'true' || repeated_only === '1') {
        conditions.push(
          `b.unique_key IN (SELECT unique_key FROM breakdowns WHERE status = 'active' GROUP BY unique_key HAVING COUNT(*) > 1)`
        );
      }
      if (q && String(q).trim()) {
        const like = `%${String(q).trim()}%`;
        conditions.push("(b.machine_name LIKE ? OR b.description LIKE ? OR COALESCE(b.solution, '') LIKE ?)");
        params.push(like, like, like);
      }

      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const sortMap = {
        date_desc: 'b.breakdown_date DESC, b.id DESC',
        date_asc: 'b.breakdown_date ASC, b.id ASC',
        duration_desc: 'b.duration_minutes DESC, b.id DESC',
        duration_asc: 'b.duration_minutes ASC, b.id ASC',
      };
      const orderBy = sortMap[sort] || sortMap.date_desc;

      const pageNum = Math.max(1, Number(page) || 1);
      const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));
      const offset = (pageNum - 1) * limitNum;

      // Summary + page rows are independent -> run them in parallel
      const [summary, rawRows] = await Promise.all([
        db.get(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN ${majorCond} THEN 1 ELSE 0 END) AS major_count,
                  SUM(CASE WHEN b.production_effect = 1 THEN 1 ELSE 0 END) AS production_count
           FROM breakdowns b
           ${where}`,
          params
        ),
        db.all(
          `SELECT b.*,
                  p.name AS plant_name,
                  d.name AS department_name,
                  mt.name AS machine_type_name,
                  m.is_active AS machine_is_active,
                  t.name AS technician_name,
                  t.is_active AS technician_is_active,
                  (SELECT COUNT(*) FROM breakdowns b2 WHERE b2.status = 'active' AND b2.unique_key = b.unique_key) AS repeat_count
           FROM breakdowns b
           JOIN plants p ON p.id = b.plant_id
           JOIN departments d ON d.id = b.department_id
           JOIN machine_types mt ON mt.id = b.machine_type_id
           JOIN machines m ON m.id = b.machine_id
           JOIN technicians t ON t.id = b.technician_id
           ${where}
           ORDER BY ${orderBy}
           LIMIT ? OFFSET ?`,
          [...params, limitNum, offset]
        ),
      ]);
      const rows = rawRows.map((r) => formatBreakdownRow(r, settings));

      res.json({
        data: rows,
        meta: {
          total: Number(summary?.total ?? 0),
          major_count: Number(summary?.major_count ?? 0),
          production_count: Number(summary?.production_count ?? 0),
          page: pageNum,
          limit: limitNum,
          total_pages: Math.max(1, Math.ceil(Number(summary?.total ?? 0) / limitNum)),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const settings = await getSettings(db);
      const row = await getBreakdownDetail(db, id);
      if (!row) throw new ApiError(404, 'NOT_FOUND', 'Breakdown not found.');

      const formatted = formatBreakdownRow(row, settings);
      const related = await db.all(
        `SELECT id, breakdown_date, duration_minutes, technician_id,
                (SELECT name FROM technicians WHERE id = breakdowns.technician_id) AS technician_name
         FROM breakdowns
         WHERE status = 'active' AND unique_key = ? AND id != ?
         ORDER BY breakdown_date DESC`,
        [row.unique_key, id]
      );

      res.json({ data: { ...formatted, related_duplicates: related } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const settings = await getSettings(db);
      const body = req.body || {};

      const machine_id = Number(body.machine_id);
      const technician_id = Number(body.technician_id);
      if (!machine_id) throw new ApiError(422, 'VALIDATION_FAILED', 'Machine is required.', 'machine_id');
      if (!technician_id) throw new ApiError(422, 'VALIDATION_FAILED', 'Technician is required.', 'technician_id');

      const machine = await db.get('SELECT * FROM machines WHERE id = ?', [machine_id]);
      if (!machine) throw new ApiError(422, 'VALIDATION_FAILED', 'Machine not found.', 'machine_id');
      if (!machine.is_active) throw new ApiError(422, 'INACTIVE_REFERENCE', 'Selected machine is deactivated.', 'machine_id');

      const tech = await db.get('SELECT * FROM technicians WHERE id = ?', [technician_id]);
      if (!tech) throw new ApiError(422, 'VALIDATION_FAILED', 'Technician not found.', 'technician_id');
      if (!tech.is_active) throw new ApiError(422, 'INACTIVE_REFERENCE', 'Selected technician is deactivated.', 'technician_id');

      const plant_id = Number(body.plant_id || machine.plant_id);
      const department_id = Number(body.department_id || machine.department_id);
      const machine_type_id = Number(body.machine_type_id || machine.machine_type_id);

      if (!plant_id) throw new ApiError(422, 'VALIDATION_FAILED', 'Plant is required.', 'plant_id');
      if (!department_id) throw new ApiError(422, 'VALIDATION_FAILED', 'Department is required.', 'department_id');
      if (!machine_type_id) throw new ApiError(422, 'VALIDATION_FAILED', 'Machine type is required.', 'machine_type_id');

      await assertActiveRef(db, 'plants', plant_id, 'plant_id');
      await assertActiveRef(db, 'departments', department_id, 'department_id');
      await assertActiveRef(db, 'machine_types', machine_type_id, 'machine_type_id');

      if (!body.start_at) throw new ApiError(422, 'VALIDATION_FAILED', 'Start date/time is required.', 'start_at');
      if (!body.end_at) throw new ApiError(422, 'VALIDATION_FAILED', 'End date/time is required.', 'end_at');

      const duration_minutes = calculateDurationMinutes(body.start_at, body.end_at);
      const breakdown_date = extractDateOnly(body.start_at);
      if (!breakdown_date) throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid start date.', 'start_at');

      const description = String(body.description ?? '');
      if (!description.trim()) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Breakdown description is required.', 'description');
      }

      const solution = body.solution != null ? String(body.solution) : '';
      const production_effect = Boolean(body.production_effect);
      let production_effect_minutes = 0;

      if (production_effect) {
        if (
          body.production_effect_minutes === null ||
          body.production_effect_minutes === undefined ||
          body.production_effect_minutes === ''
        ) {
          throw new ApiError(
            422,
            'PRODUCTION_DURATION_REQUIRED',
            'Production effect duration is required when production is affected.',
            'production_effect_minutes'
          );
        }
        const pem = Number(body.production_effect_minutes);
        if (Number.isNaN(pem) || pem < 0) {
          throw new ApiError(422, 'VALIDATION_FAILED', 'Production effect duration must be >= 0.', 'production_effect_minutes');
        }
        production_effect_minutes = Math.round(pem);
      } else if (
        body.production_effect_minutes !== null &&
        body.production_effect_minutes !== undefined &&
        body.production_effect_minutes !== '' &&
        Number(body.production_effect_minutes) !== 0
      ) {
        throw new ApiError(
          422,
          'VALIDATION_FAILED',
          'Production effect duration must be empty or 0 when production is not affected.',
          'production_effect_minutes'
        );
      }

      const unique_key = buildUniqueKey(machine.name, description);
      const priorCountRow = await db.get(
        `SELECT COUNT(*) AS cnt FROM breakdowns WHERE status = 'active' AND unique_key = ?`,
        [unique_key]
      );
      const priorCount = Number(priorCountRow?.cnt ?? 0);

      const info = await db.insert(
        `INSERT INTO breakdowns (
           machine_id, plant_id, department_id, machine_type_id,
           machine_name, machine_number, technician_id,
           breakdown_date, start_at, end_at, duration_minutes,
           description, solution, production_effect, production_effect_minutes,
           unique_key, status, source
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 'app')`,
        [
          machine.id,
          plant_id,
          department_id,
          machine_type_id,
          machine.name,
          machine.machine_number,
          tech.id,
          breakdown_date,
          String(body.start_at),
          String(body.end_at),
          duration_minutes,
          description,
          solution,
          production_effect ? 1 : 0,
          production_effect_minutes,
          unique_key,
        ]
      );

      const created = formatBreakdownRow(await getBreakdownDetail(db, info.lastInsertRowid), settings);
      await logAudit(db, 'breakdown', created.id, 'create', null, created, {
        actor_username: req.user?.username,
        ip_address: String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || null,
      });

      res.status(201).json({
        data: { ...created, repeated_key_count: priorCount },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const settings = await getSettings(db);
      const existing = await db.get('SELECT * FROM breakdowns WHERE id = ?', [id]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Breakdown not found.');

      const body = req.body || {};
      const description = body.description !== undefined ? String(body.description) : existing.description;
      if (!description.trim()) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Breakdown description is required.', 'description');
      }
      const solution = body.solution !== undefined ? String(body.solution ?? '') : existing.solution;

      const start_at = body.start_at !== undefined ? body.start_at : existing.start_at;
      const end_at = body.end_at !== undefined ? body.end_at : existing.end_at;
      let duration_minutes = existing.duration_minutes;
      let breakdown_date = existing.breakdown_date;

      if (start_at && end_at) {
        duration_minutes = calculateDurationMinutes(start_at, end_at);
        breakdown_date = extractDateOnly(start_at);
      }

      const production_effect =
        body.production_effect !== undefined ? Boolean(body.production_effect) : Boolean(existing.production_effect);
      let production_effect_minutes =
        body.production_effect_minutes !== undefined ? body.production_effect_minutes : existing.production_effect_minutes;

      if (production_effect) {
        if (production_effect_minutes === null || production_effect_minutes === undefined || production_effect_minutes === '') {
          throw new ApiError(422, 'PRODUCTION_DURATION_REQUIRED', 'Production effect duration is required.', 'production_effect_minutes');
        }
        production_effect_minutes = Math.round(Number(production_effect_minutes));
      } else {
        production_effect_minutes = 0;
      }

      const unique_key = buildUniqueKey(existing.machine_name, description);

      await db.run(
        `UPDATE breakdowns
         SET start_at = ?, end_at = ?, breakdown_date = ?, duration_minutes = ?,
             description = ?, solution = ?, production_effect = ?, production_effect_minutes = ?,
             unique_key = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          start_at,
          end_at,
          breakdown_date,
          duration_minutes,
          description,
          solution,
          production_effect ? 1 : 0,
          production_effect_minutes,
          unique_key,
          id,
        ]
      );

      const updated = formatBreakdownRow(await getBreakdownDetail(db, id), settings);
      await logAudit(db, 'breakdown', id, 'update', existing, updated, { actor_username: req.user?.username });
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/remove', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const settings = await getSettings(db);
      const existing = await db.get('SELECT * FROM breakdowns WHERE id = ?', [id]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Breakdown not found.');

      const reason = String(req.body?.reason ?? '').trim();
      await db.run(
        `UPDATE breakdowns
         SET status = 'removed', removed_at = CURRENT_TIMESTAMP, removed_reason = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [reason || null, id]
      );

      const updated = formatBreakdownRow(await getBreakdownDetail(db, id), settings);
      await logAudit(db, 'breakdown', id, 'remove', existing, updated, { actor_username: req.user?.username });
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/restore', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const settings = await getSettings(db);
      const existing = await db.get('SELECT * FROM breakdowns WHERE id = ?', [id]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Breakdown not found.');

      await db.run(
        `UPDATE breakdowns
         SET status = 'active', removed_at = NULL, removed_reason = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [id]
      );

      const updated = formatBreakdownRow(await getBreakdownDetail(db, id), settings);
      await logAudit(db, 'breakdown', id, 'restore', existing, updated);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

async function getBreakdownDetail(db, id) {
  return db.get(
    `SELECT b.*,
            p.name AS plant_name,
            d.name AS department_name,
            mt.name AS machine_type_name,
            m.is_active AS machine_is_active,
            t.name AS technician_name,
            t.is_active AS technician_is_active,
            (SELECT COUNT(*) FROM breakdowns b2 WHERE b2.status = 'active' AND b2.unique_key = b.unique_key) AS repeat_count
     FROM breakdowns b
     JOIN plants p ON p.id = b.plant_id
     JOIN departments d ON d.id = b.department_id
     JOIN machine_types mt ON mt.id = b.machine_type_id
     JOIN machines m ON m.id = b.machine_id
     JOIN technicians t ON t.id = b.technician_id
     WHERE b.id = ?`,
    [id]
  );
}

function formatBreakdownRow(r, settings) {
  return {
    id: r.id,
    legacy_serial: r.legacy_serial,
    machine_id: r.machine_id,
    machine_name: r.machine_name,
    machine_number: r.machine_number,
    machine_is_active: Boolean(r.machine_is_active),
    plant_id: r.plant_id,
    plant_name: r.plant_name,
    department_id: r.department_id,
    department_name: r.department_name,
    machine_type_id: r.machine_type_id,
    machine_type_name: r.machine_type_name,
    technician_id: r.technician_id,
    technician_name: r.technician_name,
    technician_is_active: Boolean(r.technician_is_active),
    breakdown_date: r.breakdown_date,
    start_at: r.start_at,
    end_at: r.end_at,
    duration_minutes: Number(r.duration_minutes),
    classification: classifyBreakdown(Number(r.duration_minutes), settings),
    description: r.description,
    solution: r.solution ?? '',
    production_effect: Boolean(r.production_effect),
    production_effect_minutes: r.production_effect_minutes != null ? Number(r.production_effect_minutes) : 0,
    unique_key: r.unique_key,
    repeat_count: Number(r.repeat_count ?? 1),
    status: r.status,
    removed_at: r.removed_at,
    removed_reason: r.removed_reason,
    source: r.source,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

async function assertActiveRef(db, table, id, field) {
  const row = await db.get(`SELECT id, is_active FROM ${table} WHERE id = ?`, [id]);
  if (!row) throw new ApiError(422, 'VALIDATION_FAILED', `Invalid ${field}.`, field);
  if (!row.is_active) throw new ApiError(422, 'INACTIVE_REFERENCE', `Selected ${field} is inactive.`, field);
}
