import { Router } from 'express';
import multer from 'multer';
import XLSX from 'xlsx';
import { auditMeta, logAudit } from '../db.js';
import { requireAdmin } from '../auth.js';
import { ApiError, ARABIC_MONTHS, buildUniqueKey, getSettings } from '../rules.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function excelSerialToIsoDate(val) {
  if (val == null || val === '') return null;
  if (typeof val === 'number') {
    const d = XLSX.SSF.parse_date_code(val);
    if (!d) return null;
    return `${String(d.y).padStart(4, '0')}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  const s = String(val).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[0];
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return null;
}

async function wipeOperationalData(tx) {
  await tx.run('DELETE FROM breakdowns');
  await tx.run('DELETE FROM days_off_monthly');
  await tx.run('DELETE FROM duplicate_notes');
  await tx.run('DELETE FROM machines');
  await tx.run('DELETE FROM technicians');
  await tx.run('DELETE FROM machine_types');
  await tx.run('DELETE FROM departments');
  await tx.run('DELETE FROM plants');
  await tx.run(
    `INSERT INTO settings (key, value, updated_at) VALUES ('demo_seed_disabled', 'true', CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = CURRENT_TIMESTAMP`
  );
}

export function createSettingsAndImportRouter(db) {
  const router = Router();

  // Admin-only: wipe all operational data (breakdowns, machines, technicians, references, days off, duplicate notes)
  // while preserving users, sessions, audit_log, and calculation settings.
  router.post('/admin/reset-data', requireAdmin, async (req, res, next) => {
    try {
      const confirm = String(req.body?.confirm ?? '').trim().toUpperCase();
      if (confirm !== 'RESET') {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Please send confirm="RESET" to wipe operational data.', 'confirm');
      }
      await db.transaction(async (tx) => {
        await wipeOperationalData(tx);
      });
      await logAudit(db, 'system', null, 'reset_data', null, { wiped: true }, auditMeta(req));
      res.json({ ok: true, message: 'All operational data has been cleared. User accounts and settings were preserved.' });
    } catch (err) {
      next(err);
    }
  });

  router.get('/settings', async (_req, res, next) => {
    try {
      res.json({ data: await getSettings(db) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings', async (req, res, next) => {
    try {
      const current = await getSettings(db);
      const threshold =
        req.body?.classification_threshold_minutes !== undefined
          ? Number(req.body.classification_threshold_minutes)
          : current.classification_threshold_minutes;
      const boundary =
        req.body?.classification_boundary_rule !== undefined
          ? String(req.body.classification_boundary_rule).toLowerCase()
          : current.classification_boundary_rule;
      const hoursPerDay =
        req.body?.hours_per_day !== undefined ? Number(req.body.hours_per_day) : current.hours_per_day;

      if (Number.isNaN(threshold) || threshold < 1 || threshold > 100000) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Threshold must be a positive number.', 'classification_threshold_minutes');
      }
      if (!['minor', 'major'].includes(boundary)) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Boundary rule must be minor or major.', 'classification_boundary_rule');
      }
      if (Number.isNaN(hoursPerDay) || hoursPerDay <= 0 || hoursPerDay > 24) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Hours per day must be between 1 and 24.', 'hours_per_day');
      }

      const upsertSql = `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`;
      await db.run(upsertSql, ['classification_threshold_minutes', String(Math.round(threshold))]);
      await db.run(upsertSql, ['classification_boundary_rule', boundary]);
      await db.run(upsertSql, ['hours_per_day', String(hoursPerDay)]);

      const updated = await getSettings(db);
      await logAudit(db, 'settings', null, 'update', current, updated, auditMeta(req));
      res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  // Restricted strictly to Developer/Admin role
  router.post('/import/excel', requireAdmin, upload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Please upload an .xlsx file.', 'file');
      }
      const mode = String(req.body?.mode || req.query?.mode || 'dry_run');
      const strategy = String(req.body?.strategy || req.query?.strategy || 'skip_duplicates'); // 'skip_duplicates' | 'replace_all' | 'append'
      const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
      const firstSheetName = wb.SheetNames[0];
      const ws = wb.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });

      let headerIdx = -1;
      for (let i = 0; i < Math.min(rows.length, 10); i++) {
        const line = (rows[i] || []).map((c) => String(c ?? '').trim());
        if (line.some((c) => c.includes('المصنع') || c.toLowerCase() === 'plant')) {
          headerIdx = i;
          break;
        }
      }
      if (headerIdx === -1) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Could not locate breakdown header row in the first worksheet.', 'file');
      }

      const headers = rows[headerIdx].map((c) => String(c ?? '').trim());
      const findCol = (...patterns) =>
        headers.findIndex((h) => patterns.some((p) => h.toLowerCase().includes(p.toLowerCase())));

      const colSerial = findCol('م', 'serial', 'no.');
      const colPlant = findCol('المصنع', 'plant');
      const colDate = findCol('التاريخ', 'date');
      const colDept = findCol('القسم', 'department');
      const colType = findCol('نوع المعدة', 'machine type');
      const colMachine = findCol('رقم المعدة', 'machine');
      const colTech = findCol('المسئول', 'technician', 'responsible');
      const colDesc = findCol('توصيف العطل', 'description');
      const colDur = findCol('مدة العطل', 'duration');
      const colSol = findCol('الحل', 'solution');
      const colProd = findCol('هل أثر', 'production effect');
      const colProdDur = findCol('مدة التأثير', 'effect duration');

      const colDoYear = headers.findIndex((h) => h.toLowerCase() === 'year');
      const colDoMonth = headers.findIndex((h) => h.toLowerCase() === 'month');
      const colDoOff = headers.findIndex((h) => h.toLowerCase().includes('day off'));

      const parsed = [];
      const issues = [];
      const plantsSet = new Set();
      const deptsSet = new Set();
      const typesSet = new Set();
      const machinesSet = new Set();
      const techsSet = new Set();
      const daysOffRows = [];

      for (let r = headerIdx + 1; r < rows.length; r++) {
        const row = rows[r] || [];

        if (colDoYear >= 0 && colDoMonth >= 0 && colDoOff >= 0) {
          const dy = Number(row[colDoYear]);
          const dmRaw = String(row[colDoMonth] ?? '').trim();
          const dOff = row[colDoOff];
          if (dy >= 2000 && dy <= 2100 && dmRaw && dOff !== null && dOff !== '') {
            const mIdx = ARABIC_MONTHS.indexOf(dmRaw);
            const mNum = mIdx >= 0 ? mIdx + 1 : Number(dmRaw);
            if (mNum >= 1 && mNum <= 12 && Number(dOff) > 0) {
              daysOffRows.push({ year: dy, month: mNum, days_off: Number(dOff) });
            }
          }
        }

        const plant = colPlant >= 0 ? String(row[colPlant] ?? '').trim() : '';
        const machine = colMachine >= 0 ? String(row[colMachine] ?? '').trim() : '';
        const desc = colDesc >= 0 ? String(row[colDesc] ?? '') : '';
        if (!plant && !machine && !desc.trim()) continue;

        const dept = colDept >= 0 ? String(row[colDept] ?? '').trim() : '';
        const mType = colType >= 0 ? String(row[colType] ?? '').trim() : '';
        const tech = colTech >= 0 ? String(row[colTech] ?? '').trim() : '';
        const bDate = colDate >= 0 ? excelSerialToIsoDate(row[colDate]) : null;
        const rawDur = colDur >= 0 ? row[colDur] : null;
        const duration = rawDur === null || rawDur === '' ? null : Math.round(Number(rawDur));
        const solution = colSol >= 0 && row[colSol] != null ? String(row[colSol]) : '';
        const prodRaw = colProd >= 0 ? String(row[colProd] ?? '').trim() : '';
        const prodEffect = prodRaw === 'نعم' || prodRaw.toLowerCase() === 'yes' || prodRaw === 'true';
        const prodMin =
          colProdDur >= 0 && row[colProdDur] !== null && row[colProdDur] !== '' ? Math.round(Number(row[colProdDur])) : 0;
        const serial = colSerial >= 0 && row[colSerial] != null ? Number(row[colSerial]) : null;

        if (!bDate) {
          issues.push({ row: r + 1, type: 'missing_date', message: 'Missing or invalid breakdown date' });
          continue;
        }
        if (duration === null || Number.isNaN(duration)) {
          issues.push({ row: r + 1, type: 'missing_duration', message: 'Missing duration (imported as 0 min)' });
        }

        if (plant) plantsSet.add(plant);
        if (dept) deptsSet.add(dept);
        if (mType) typesSet.add(mType);
        if (machine) machinesSet.add(machine);
        if (tech) techsSet.add(tech);

        parsed.push({
          legacy_serial: Number.isNaN(serial) ? null : serial,
          plant,
          dept: dept || 'عام',
          mType: mType || 'أخرى',
          machine,
          tech: tech || 'غير محدد',
          breakdown_date: bDate,
          duration_minutes: duration === null || Number.isNaN(duration) ? 0 : Math.max(0, duration),
          description: desc || '—',
          solution,
          production_effect: prodEffect ? 1 : 0,
          production_effect_minutes: prodEffect ? Math.max(0, prodMin || 0) : 0,
        });
      }

      if (mode === 'dry_run') {
        return res.json({
          mode: 'dry_run',
          sheet: firstSheetName,
          counts: {
            breakdowns: parsed.length,
            plants: plantsSet.size,
            departments: deptsSet.size,
            machine_types: typesSet.size,
            machines: machinesSet.size,
            technicians: techsSet.size,
            days_off_entries: daysOffRows.length,
          },
          issues: issues.slice(0, 50),
          total_issues: issues.length,
        });
      }

      let inserted = 0;
      let skippedDuplicates = 0;
      await db.transaction(async (tx) => {
        if (strategy === 'replace_all') {
          await wipeOperationalData(tx);
        } else {
          await tx.run(
            `INSERT INTO settings (key, value, updated_at) VALUES ('demo_seed_disabled', 'true', CURRENT_TIMESTAMP)
             ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = CURRENT_TIMESTAMP`
          );
        }

        const ensureRef = async (table, name) => {
          await tx.insertIgnore(`INSERT INTO ${table} (name) VALUES (?)`, [name]);
          const r = await tx.get(`SELECT id FROM ${table} WHERE name = ?`, [name]);
          return r.id;
        };

        const plantIds = new Map();
        for (const p of plantsSet) plantIds.set(p, await ensureRef('plants', p));
        const deptIds = new Map();
        for (const d of deptsSet) deptIds.set(d, await ensureRef('departments', d));
        const typeIds = new Map();
        for (const t of typesSet) typeIds.set(t, await ensureRef('machine_types', t));

        const machineStats = new Map();
        for (const rec of parsed) {
          if (!rec.machine || machineStats.has(rec.machine)) continue;
          machineStats.set(rec.machine, { plant: rec.plant, dept: rec.dept, type: rec.mType });
        }

        const machineIds = new Map();
        for (const m of machinesSet) {
          const st = machineStats.get(m);
          await tx.insertIgnore(
            `INSERT INTO machines (name, plant_id, department_id, machine_type_id) VALUES (?, ?, ?, ?)`,
            [
              m,
              st?.plant ? plantIds.get(st.plant) : null,
              st?.dept ? deptIds.get(st.dept) : null,
              st?.type ? typeIds.get(st.type) : null,
            ]
          );
          const mr = await tx.get('SELECT id FROM machines WHERE name = ?', [m]);
          machineIds.set(m, mr.id);
        }

        const techIds = new Map();
        for (const t of techsSet) {
          await tx.insertIgnore(`INSERT INTO technicians (name) VALUES (?)`, [t]);
          const tr = await tx.get('SELECT id FROM technicians WHERE name = ?', [t]);
          techIds.set(t, tr.id);
        }

        const existingFingerprints = new Set();
        if (strategy === 'skip_duplicates') {
          const exRows = await tx.all(
            `SELECT machine_id, breakdown_date, duration_minutes, unique_key FROM breakdowns WHERE status = 'active'`
          );
          for (const ex of exRows) {
            existingFingerprints.add(`${ex.machine_id}|${ex.breakdown_date}|${ex.duration_minutes}|${ex.unique_key}`);
          }
        }

        for (const rec of parsed) {
          if (!rec.plant || !rec.machine) continue;
          const pId = plantIds.get(rec.plant) || (await ensureRef('plants', rec.plant));
          const dId = deptIds.get(rec.dept) || (await ensureRef('departments', rec.dept));
          const tId = typeIds.get(rec.mType) || (await ensureRef('machine_types', rec.mType));
          const mId = machineIds.get(rec.machine);
          const techId = techIds.get(rec.tech) || (await ensureRef('technicians', rec.tech));
          const uKey = buildUniqueKey(rec.machine, rec.description);

          if (strategy === 'skip_duplicates') {
            const fp = `${mId}|${rec.breakdown_date}|${rec.duration_minutes}|${uKey}`;
            if (existingFingerprints.has(fp)) {
              skippedDuplicates++;
              continue;
            }
            existingFingerprints.add(fp);
          }

          await tx.run(
            `INSERT INTO breakdowns (
               legacy_serial, machine_id, plant_id, department_id, machine_type_id,
               machine_name, technician_id, breakdown_date, duration_minutes,
               description, solution, production_effect, production_effect_minutes,
               unique_key, status, source
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 'excel_import')`,
            [
              rec.legacy_serial,
              mId,
              pId,
              dId,
              tId,
              rec.machine,
              techId,
              rec.breakdown_date,
              rec.duration_minutes,
              rec.description,
              rec.solution,
              rec.production_effect,
              rec.production_effect_minutes,
              uKey,
            ]
          );
          inserted++;
        }

        for (const d of daysOffRows) {
          const ex = await tx.get(`SELECT id FROM days_off_monthly WHERE plant_id IS NULL AND year = ? AND month = ?`, [
            d.year,
            d.month,
          ]);
          if (ex) {
            await tx.run(`UPDATE days_off_monthly SET days_off = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
              d.days_off,
              ex.id,
            ]);
          } else {
            await tx.run(`INSERT INTO days_off_monthly (plant_id, year, month, days_off) VALUES (NULL, ?, ?, ?)`, [
              d.year,
              d.month,
              d.days_off,
            ]);
          }
        }
      });

      await logAudit(
        db,
        'import',
        null,
        'excel_import',
        null,
        { inserted, skippedDuplicates, strategy, daysOffCount: daysOffRows.length },
        auditMeta(req)
      );

      res.json({
        mode: 'commit',
        strategy,
        imported: {
          breakdowns: inserted,
          skipped_duplicates: skippedDuplicates,
          plants: plantsSet.size,
          departments: deptsSet.size,
          machine_types: typesSet.size,
          machines: machinesSet.size,
          technicians: techsSet.size,
          days_off_entries: daysOffRows.length,
        },
        total_issues: issues.length,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
