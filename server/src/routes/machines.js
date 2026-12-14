import { Router } from 'express';
import { logAudit } from '../db.js';
import { ApiError } from '../rules.js';

export function createMachinesRouter(db) {
  const router = Router();

  router.get('/', (req, res) => {
    const { plant_id, department_id, machine_type_id, q, is_active = 'true' } = req.query;
    const conditions = [];
    const params = [];

    if (is_active === 'true') conditions.push('m.is_active = 1');
    else if (is_active === 'false') conditions.push('m.is_active = 0');

    if (plant_id) {
      conditions.push('m.plant_id = ?');
      params.push(Number(plant_id));
    }
    if (department_id) {
      conditions.push('m.department_id = ?');
      params.push(Number(department_id));
    }
    if (machine_type_id) {
      conditions.push('m.machine_type_id = ?');
      params.push(Number(machine_type_id));
    }
    if (q && String(q).trim()) {
      conditions.push('(m.name LIKE ? OR COALESCE(m.machine_number, \'\') LIKE ?)');
      const like = `%${String(q).trim()}%`;
      params.push(like, like);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT m.id, m.name, m.machine_number, m.plant_id, m.department_id, m.machine_type_id,
                m.is_active, m.deactivated_at, m.created_at, m.updated_at,
                p.name AS plant_name, d.name AS department_name, mt.name AS machine_type_name,
                (SELECT COUNT(*) FROM breakdowns b WHERE b.machine_id = m.id AND b.status = 'active') AS breakdown_count
         FROM machines m
         LEFT JOIN plants p ON p.id = m.plant_id
         LEFT JOIN departments d ON d.id = m.department_id
         LEFT JOIN machine_types mt ON mt.id = m.machine_type_id
         ${where}
         ORDER BY m.name ASC`
      )
      .all(...params)
      .map((r) => ({ ...r, is_active: Boolean(r.is_active) }));

    res.json({ data: rows });
  });

  router.post('/', (req, res, next) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const machine_number = req.body?.machine_number ? String(req.body.machine_number).trim() : null;
      const plant_id = req.body?.plant_id ? Number(req.body.plant_id) : null;
      const department_id = req.body?.department_id ? Number(req.body.department_id) : null;
      const machine_type_id = req.body?.machine_type_id ? Number(req.body.machine_type_id) : null;

      if (!name) throw new ApiError(422, 'VALIDATION_FAILED', 'Machine name is required.', 'name');
      if (!plant_id) throw new ApiError(422, 'VALIDATION_FAILED', 'Plant is required.', 'plant_id');
      if (!department_id) throw new ApiError(422, 'VALIDATION_FAILED', 'Department is required.', 'department_id');
      if (!machine_type_id) throw new ApiError(422, 'VALIDATION_FAILED', 'Machine type is required.', 'machine_type_id');

      const existing = db.prepare('SELECT id FROM machines WHERE name = ?').get(name);
      if (existing) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'A machine with this name already exists.', 'name');
      }

      assertActiveRef(db, 'plants', plant_id, 'plant_id');
      assertActiveRef(db, 'departments', department_id, 'department_id');
      assertActiveRef(db, 'machine_types', machine_type_id, 'machine_type_id');

      const info = db
        .prepare(
          `INSERT INTO machines (name, machine_number, plant_id, department_id, machine_type_id)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(name, machine_number, plant_id, department_id, machine_type_id);

      const created = getMachineById(db, info.lastInsertRowid);
      logAudit(db, 'machine', created.id, 'create', null, created);
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = getMachineById(db, id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Machine not found.');

      const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
      const machine_number =
        req.body?.machine_number !== undefined
          ? req.body.machine_number
            ? String(req.body.machine_number).trim()
            : null
          : existing.machine_number;
      const plant_id = req.body?.plant_id !== undefined ? (req.body.plant_id ? Number(req.body.plant_id) : null) : existing.plant_id;
      const department_id =
        req.body?.department_id !== undefined
          ? req.body.department_id
            ? Number(req.body.department_id)
            : null
          : existing.department_id;
      const machine_type_id =
        req.body?.machine_type_id !== undefined
          ? req.body.machine_type_id
            ? Number(req.body.machine_type_id)
            : null
          : existing.machine_type_id;

      if (!name) throw new ApiError(422, 'VALIDATION_FAILED', 'Machine name is required.', 'name');

      const dup = db.prepare('SELECT id FROM machines WHERE name = ? AND id != ?').get(name, id);
      if (dup) throw new ApiError(422, 'VALIDATION_FAILED', 'A machine with this name already exists.', 'name');

      if (plant_id) assertExistsRef(db, 'plants', plant_id, 'plant_id');
      if (department_id) assertExistsRef(db, 'departments', department_id, 'department_id');
      if (machine_type_id) assertExistsRef(db, 'machine_types', machine_type_id, 'machine_type_id');

      db.prepare(
        `UPDATE machines
         SET name = ?, machine_number = ?, plant_id = ?, department_id = ?, machine_type_id = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(name, machine_number, plant_id, department_id, machine_type_id, id);

      const updated = getMachineById(db, id);
      logAudit(db, 'machine', id, 'update', existing, updated);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/deactivate', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = getMachineById(db, id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Machine not found.');

      db.prepare(
        `UPDATE machines SET is_active = 0, deactivated_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(id);
      const updated = getMachineById(db, id);
      logAudit(db, 'machine', id, 'deactivate', existing, updated);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/reactivate', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = getMachineById(db, id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Machine not found.');

      db.prepare(
        `UPDATE machines SET is_active = 1, deactivated_at = NULL, updated_at = datetime('now') WHERE id = ?`
      ).run(id);
      const updated = getMachineById(db, id);
      logAudit(db, 'machine', id, 'reactivate', existing, updated);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function getMachineById(db, id) {
  const row = db
    .prepare(
      `SELECT m.id, m.name, m.machine_number, m.plant_id, m.department_id, m.machine_type_id,
              m.is_active, m.deactivated_at, m.created_at, m.updated_at,
              p.name AS plant_name, d.name AS department_name, mt.name AS machine_type_name,
              (SELECT COUNT(*) FROM breakdowns b WHERE b.machine_id = m.id AND b.status = 'active') AS breakdown_count
       FROM machines m
       LEFT JOIN plants p ON p.id = m.plant_id
       LEFT JOIN departments d ON d.id = m.department_id
       LEFT JOIN machine_types mt ON mt.id = m.machine_type_id
       WHERE m.id = ?`
    )
    .get(id);
  return row ? { ...row, is_active: Boolean(row.is_active) } : null;
}

function assertActiveRef(db, table, id, field) {
  const row = db.prepare(`SELECT id, is_active FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw new ApiError(422, 'VALIDATION_FAILED', `Invalid ${field}.`, field);
  if (!row.is_active) throw new ApiError(422, 'INACTIVE_REFERENCE', `Selected ${field} is inactive.`, field);
}

function assertExistsRef(db, table, id, field) {
  const row = db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw new ApiError(422, 'VALIDATION_FAILED', `Invalid ${field}.`, field);
}
