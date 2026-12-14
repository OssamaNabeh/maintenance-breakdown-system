import { Router } from 'express';
import { logAudit } from '../db.js';
import { ApiError } from '../rules.js';

function createListRouter(db, tableName, machineFkColumn) {
  const router = Router();

  router.get('/', (req, res) => {
    const { is_active = 'true' } = req.query;
    let where = '';
    if (is_active === 'true') where = 'WHERE t.is_active = 1';
    else if (is_active === 'false') where = 'WHERE t.is_active = 0';

    const rows = db
      .prepare(
        `SELECT t.id, t.name, t.is_active, t.created_at, t.updated_at,
                (SELECT COUNT(*) FROM machines m WHERE m.${machineFkColumn} = t.id) AS machine_count,
                (SELECT COUNT(*) FROM breakdowns b WHERE b.${machineFkColumn} = t.id AND b.status = 'active') AS breakdown_count
         FROM ${tableName} t
         ${where}
         ORDER BY t.id ASC`
      )
      .all()
      .map((r) => ({ ...r, is_active: Boolean(r.is_active) }));

    res.json({ data: rows });
  });

  router.post('/', (req, res, next) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      if (!name) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Name is required.', 'name');
      }
      const existing = db.prepare(`SELECT id FROM ${tableName} WHERE name = ?`).get(name);
      if (existing) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'This name already exists.', 'name');
      }
      const info = db.prepare(`INSERT INTO ${tableName} (name) VALUES (?)`).run(name);
      const created = db.prepare(`SELECT * FROM ${tableName} WHERE id = ?`).get(info.lastInsertRowid);
      logAudit(db, tableName, created.id, 'create', null, created);
      res.status(201).json({ data: { ...created, is_active: Boolean(created.is_active) } });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM ${tableName} WHERE id = ?`).get(id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Item not found.');

      const name = String(req.body?.name ?? '').trim();
      if (!name) throw new ApiError(422, 'VALIDATION_FAILED', 'Name is required.', 'name');

      const dup = db.prepare(`SELECT id FROM ${tableName} WHERE name = ? AND id != ?`).get(name, id);
      if (dup) throw new ApiError(422, 'VALIDATION_FAILED', 'This name already exists.', 'name');

      db.prepare(`UPDATE ${tableName} SET name = ?, updated_at = datetime('now') WHERE id = ?`).run(name, id);
      const updated = db.prepare(`SELECT * FROM ${tableName} WHERE id = ?`).get(id);
      logAudit(db, tableName, id, 'update', existing, updated);
      res.json({ data: { ...updated, is_active: Boolean(updated.is_active) } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/deactivate', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM ${tableName} WHERE id = ?`).get(id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Item not found.');

      db.prepare(`UPDATE ${tableName} SET is_active = 0, updated_at = datetime('now') WHERE id = ?`).run(id);
      const updated = db.prepare(`SELECT * FROM ${tableName} WHERE id = ?`).get(id);
      logAudit(db, tableName, id, 'deactivate', existing, updated);
      res.json({ data: { ...updated, is_active: false } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/reactivate', (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = db.prepare(`SELECT * FROM ${tableName} WHERE id = ?`).get(id);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Item not found.');

      db.prepare(`UPDATE ${tableName} SET is_active = 1, updated_at = datetime('now') WHERE id = ?`).run(id);
      const updated = db.prepare(`SELECT * FROM ${tableName} WHERE id = ?`).get(id);
      logAudit(db, tableName, id, 'reactivate', existing, updated);
      res.json({ data: { ...updated, is_active: true } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function registerReferenceRoutes(app, db) {
  app.use('/api/plants', createListRouter(db, 'plants', 'plant_id'));
  app.use('/api/departments', createListRouter(db, 'departments', 'department_id'));
  app.use('/api/machine-types', createListRouter(db, 'machine_types', 'machine_type_id'));
}
