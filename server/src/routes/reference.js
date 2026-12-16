import { Router } from 'express';
import { auditMeta, logAudit } from '../db.js';
import { ApiError } from '../rules.js';

function createListRouter(db, tableName, machineFkColumn) {
  const router = Router();

  router.get('/', async (req, res, next) => {
    try {
      const { is_active = 'true' } = req.query;
      let where = '';
      if (is_active === 'true') where = 'WHERE t.is_active = 1';
      else if (is_active === 'false') where = 'WHERE t.is_active = 0';

      const rows = (
        await db.all(
          `SELECT t.id, t.name, t.is_active, t.created_at, t.updated_at,
                  (SELECT COUNT(*) FROM machines m WHERE m.${machineFkColumn} = t.id) AS machine_count,
                  (SELECT COUNT(*) FROM breakdowns b WHERE b.${machineFkColumn} = t.id AND b.status = 'active') AS breakdown_count
           FROM ${tableName} t
           ${where}
           ORDER BY t.id ASC`
        )
      ).map((r) => ({
        ...r,
        is_active: Boolean(r.is_active),
        machine_count: Number(r.machine_count ?? 0),
        breakdown_count: Number(r.breakdown_count ?? 0),
      }));

      res.json({ data: rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      if (!name) throw new ApiError(422, 'VALIDATION_FAILED', 'Name is required.', 'name');

      const existing = await db.get(`SELECT id FROM ${tableName} WHERE name = ?`, [name]);
      if (existing) throw new ApiError(422, 'VALIDATION_FAILED', 'This name already exists.', 'name');

      const info = await db.insert(`INSERT INTO ${tableName} (name) VALUES (?)`, [name]);
      const created = await db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [info.lastInsertRowid]);
      await logAudit(db, tableName, created.id, 'create', null, created, auditMeta(req));
      res.status(201).json({ data: { ...created, is_active: Boolean(created.is_active) } });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = await db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [id]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Item not found.');

      const name = String(req.body?.name ?? '').trim();
      if (!name) throw new ApiError(422, 'VALIDATION_FAILED', 'Name is required.', 'name');

      const dup = await db.get(`SELECT id FROM ${tableName} WHERE name = ? AND id != ?`, [name, id]);
      if (dup) throw new ApiError(422, 'VALIDATION_FAILED', 'This name already exists.', 'name');

      await db.run(`UPDATE ${tableName} SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [name, id]);
      const updated = await db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [id]);
      await logAudit(db, tableName, id, 'update', existing, updated, auditMeta(req));
      res.json({ data: { ...updated, is_active: Boolean(updated.is_active) } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/deactivate', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = await db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [id]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Item not found.');

      await db.run(`UPDATE ${tableName} SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
      const updated = await db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [id]);
      await logAudit(db, tableName, id, 'deactivate', existing, updated, auditMeta(req));
      res.json({ data: { ...updated, is_active: false } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/reactivate', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = await db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [id]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'Item not found.');

      await db.run(`UPDATE ${tableName} SET is_active = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
      const updated = await db.get(`SELECT * FROM ${tableName} WHERE id = ?`, [id]);
      await logAudit(db, tableName, id, 'reactivate', existing, updated, auditMeta(req));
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
