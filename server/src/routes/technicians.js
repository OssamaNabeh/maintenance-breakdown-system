import { Router } from 'express';
import { logAudit } from '../db.js';
import { ApiError } from '../rules.js';

export function createTechniciansRouter(db) {
  const router = Router();

  router.get('/', (req, res) => {
    const { plant_id, party_type, q, is_active = 'true' } = req.query;
    const conditions = [];
    const params = [];

    if (is_active === 'true') conditions.push('t.is_active = 1');
    else if (is_active === 'false') conditions.push('t.is_active = 0');

    if (plant_id) {
      conditions.push('t.plant_id = ?');
      params.push(Number(plant_id));
    }
    if (party_type) {
      conditions.push('t.party_type = ?');
      params.push(String(party_type));
    }
    if (q && String(q).trim()) {
      conditions.push('t.name LIKE ?');
      params.push(`%${String(q).trim()}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT t.id, t.name, t.plant_id, t.party_type, t.is_active, t.deactivated_at, t.created_at, t.updated_at,
                p.name AS plant_name,
                (SELECT COUNT(*) FROM breakdowns b WHERE b.technician_id = t.id AND b.status = 'active') AS breakdown_count
         FROM technicians t
         LEFT JOIN plants p ON p.id = t.plant_id
         ${where}
         ORDER BY t.name ASC`
      )
      .all(...params)
      .map((r) => ({ ...r, is_active: Boolean(r.is_active) }));

    res.json({ data: rows });
  });

  router.post('/', (req, res, next) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const plant_id = req.body?.plant_id ? Number(req.body.plant_id) : null;
      const party_type = req.body?.party_type || 'person';

      if (!name) throw new ApiError(422, 'VALIDATION_FAILED', 'Technician name is required.', 'name');
      if (!['person', 'department', 'external_company'].includes(party_type)) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid party type.', 'party_type');
      }

      const existing = db.prepare('SELECT id FROM technicians WHERE name = ?').get(name);
      if (existing) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'A technician with this name already exists.', 'name');
      }

      if (plant_id) {
        const plant = db.prepare('SELECT id, is_active FROM plants WHERE id = ?').get(plant_id);
        if (!plant) throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid plant.', 'plant_id');
        if (!plant.is_active) throw new ApiError(422, 'INACTIVE_REFERENCE', 'Selected plant is inactive.', 'plant_id');
      }

      const info = db
        .prepare(`INSERT INTO technicians (name, plant_id, party_type) VALUES (?, ?, ?)`)
        .run(name, plant_id, party_type);

      const created = getTechById(db, info.lastInsertRowid);
      logAudit(db, 'technician', created.id, 'create', null, created);
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = getTechById(db, id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Technician not found.');

      const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
      const plant_id = req.body?.plant_id !== undefined ? (req.body.plant_id ? Number(req.body.plant_id) : null) : existing.plant_id;
      const party_type = req.body?.party_type !== undefined ? req.body.party_type : existing.party_type;

      if (!name) throw new ApiError(422, 'VALIDATION_FAILED', 'Technician name is required.', 'name');
      if (!['person', 'department', 'external_company'].includes(party_type)) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Invalid party type.', 'party_type');
      }

      const dup = db.prepare('SELECT id FROM technicians WHERE name = ? AND id != ?').get(name, id);
      if (dup) throw new ApiError(422, 'VALIDATION_FAILED', 'A technician with this name already exists.', 'name');

      db.prepare(
        `UPDATE technicians SET name = ?, plant_id = ?, party_type = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(name, plant_id, party_type, id);

      const updated = getTechById(db, id);
      logAudit(db, 'technician', id, 'update', existing, updated);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/deactivate', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = getTechById(db, id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Technician not found.');

      db.prepare(
        `UPDATE technicians SET is_active = 0, deactivated_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`
      ).run(id);
      const updated = getTechById(db, id);
      logAudit(db, 'technician', id, 'deactivate', existing, updated);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/reactivate', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = getTechById(db, id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Technician not found.');

      db.prepare(
        `UPDATE technicians SET is_active = 1, deactivated_at = NULL, updated_at = datetime('now') WHERE id = ?`
      ).run(id);
      const updated = getTechById(db, id);
      logAudit(db, 'technician', id, 'reactivate', existing, updated);
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function getTechById(db, id) {
  const row = db
    .prepare(
      `SELECT t.id, t.name, t.plant_id, t.party_type, t.is_active, t.deactivated_at, t.created_at, t.updated_at,
              p.name AS plant_name,
              (SELECT COUNT(*) FROM breakdowns b WHERE b.technician_id = t.id AND b.status = 'active') AS breakdown_count
       FROM technicians t
       LEFT JOIN plants p ON p.id = t.plant_id
       WHERE t.id = ?`
    )
    .get(id);
  return row ? { ...row, is_active: Boolean(row.is_active) } : null;
}
