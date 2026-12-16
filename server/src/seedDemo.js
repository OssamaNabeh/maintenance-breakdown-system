/**
 * Neutral synthetic demo data seeder.
 * Contains ZERO real company names, plant names, machine names, or technician names.
 * Works with both SQLite (local) and PostgreSQL (Supabase).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './db.js';
import { buildUniqueKey } from './rules.js';

export async function seedDemoIfEmpty(db) {
  const disabled = await db.get(`SELECT value FROM settings WHERE key = 'demo_seed_disabled'`);
  if (disabled?.value === 'true') return false;

  const row = await db.get('SELECT COUNT(*) AS c FROM breakdowns');
  const existingCount = Number(row?.c ?? 0);
  if (existingCount > 0) return false;

  await db.transaction(async (tx) => {
    const plants = ['مصنع أ (تجريبي)', 'مصنع ب (تجريبي)', 'مصنع ج (تجريبي)'];
    const departments = ['قسم التبريد والهواء', 'قسم الغلايات والمرافق'];
    const types = ['ضاغط هواء', 'شيلر', 'غلاية', 'طرمبة مياه', 'برج تبريد'];

    for (const p of plants) await tx.insertIgnore('INSERT INTO plants (name) VALUES (?)', [p]);
    for (const d of departments) await tx.insertIgnore('INSERT INTO departments (name) VALUES (?)', [d]);
    for (const t of types) await tx.insertIgnore('INSERT INTO machine_types (name) VALUES (?)', [t]);

    const pRows = await tx.all('SELECT id, name FROM plants ORDER BY id ASC');
    const dRows = await tx.all('SELECT id, name FROM departments ORDER BY id ASC');
    const tRows = await tx.all('SELECT id, name FROM machine_types ORDER BY id ASC');

    const demoMachines = [
      { name: 'ضاغط هواء 1', p: 0, d: 0, t: 0, num: 'CMP-01' },
      { name: 'ضاغط هواء 2', p: 1, d: 0, t: 0, num: 'CMP-02' },
      { name: 'شيلر تبريد 1', p: 0, d: 0, t: 1, num: 'CHL-01' },
      { name: 'شيلر تبريد 2', p: 2, d: 0, t: 1, num: 'CHL-02' },
      { name: 'غلاية بخار 1', p: 1, d: 1, t: 2, num: 'BLR-01' },
      { name: 'طرمبة تغذية رئيسية', p: 2, d: 1, t: 3, num: 'PMP-01' },
    ];

    for (const m of demoMachines) {
      await tx.insertIgnore(
        'INSERT INTO machines (name, machine_number, plant_id, department_id, machine_type_id) VALUES (?, ?, ?, ?, ?)',
        [m.name, m.num, pRows[m.p].id, dRows[m.d].id, tRows[m.t].id]
      );
    }
    const mRows = await tx.all('SELECT * FROM machines ORDER BY id ASC');

    const demoTechs = ['فني تجريبي 1', 'فني تجريبي 2', 'فني تجريبي 3', 'فريق الكهرباء'];
    for (let idx = 0; idx < demoTechs.length; idx++) {
      await tx.insertIgnore('INSERT INTO technicians (name, plant_id, party_type) VALUES (?, ?, ?)', [
        demoTechs[idx],
        pRows[idx % pRows.length].id,
        idx === 3 ? 'department' : 'person',
      ]);
    }
    const techRows = await tx.all('SELECT * FROM technicians ORDER BY id ASC');

    const year = new Date().getFullYear();
    const sampleEvents = [
      { m: 0, tech: 0, date: `${year}-01-12`, start: '08:00', end: '09:15', dur: 75, desc: 'ارتفاع درجة حرارة الزيت', sol: 'تنظيف المبرد وتغيير الفلتر', prod: 0, prodMin: 0 },
      { m: 0, tech: 1, date: `${year}-02-05`, start: '10:30', end: '11:45', dur: 75, desc: 'ارتفاع درجة حرارة الزيت', sol: 'تزويد زيت وفحص الحساس', prod: 0, prodMin: 0 },
      { m: 2, tech: 0, date: `${year}-02-18`, start: '14:00', end: '20:30', dur: 390, desc: 'توقف الكباس الرئيسي بسبب تسريب فريون', sol: 'لحام التسريب وعمل فاكيوم وشحن', prod: 1, prodMin: 180 },
      { m: 4, tech: 2, date: `${year}-03-04`, start: '07:15', end: '07:45', dur: 30, desc: 'فشل إشعال بالولاعة', sol: 'تنظيف الإلكترود وضبط المسافة', prod: 1, prodMin: 30 },
      { m: 4, tech: 2, date: `${year}-03-22`, start: '16:00', end: '16:35', dur: 35, desc: 'فشل اشعال بالولاعه ', sol: 'تغيير حساس اللهب', prod: 1, prodMin: 25 },
      { m: 5, tech: 3, date: `${year}-04-10`, start: '23:15', end: '01:00', dur: 105, desc: 'فصل قاطع الموتور الرئيسي', sol: 'مراجعة الكونتاكتور وإعادة التشغيل', prod: 1, prodMin: 60 },
      { m: 1, tech: 1, date: `${year}-05-08`, start: '09:00', end: '11:00', dur: 120, desc: 'اهتزاز مرتفع في المروحة', sol: '', prod: 0, prodMin: 0 },
      { m: 3, tech: 0, date: `${year}-06-14`, start: '11:00', end: '16:00', dur: 300, desc: 'انخفاض ضغط السحب', sol: 'تغيير فلتر الخط وتجربة التشغيل', prod: 0, prodMin: 0 },
    ];

    for (const ev of sampleEvents) {
      const m = mRows[ev.m];
      const tech = techRows[ev.tech];
      const endDate =
        ev.end < ev.start
          ? `${ev.date.slice(0, 8)}${String(Number(ev.date.slice(8)) + 1).padStart(2, '0')}`
          : ev.date;
      await tx.run(
        `INSERT INTO breakdowns (
           machine_id, plant_id, department_id, machine_type_id, machine_name, machine_number,
           technician_id, breakdown_date, start_at, end_at, duration_minutes,
           description, solution, production_effect, production_effect_minutes, unique_key, status, source
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 'app')`,
        [
          m.id,
          m.plant_id,
          m.department_id,
          m.machine_type_id,
          m.name,
          m.machine_number,
          tech.id,
          ev.date,
          `${ev.date}T${ev.start}:00`,
          `${endDate}T${ev.end}:00`,
          ev.dur,
          ev.desc,
          ev.sol,
          ev.prod,
          ev.prodMin,
          buildUniqueKey(m.name, ev.desc),
        ]
      );
    }

    await tx.insertIgnore(`INSERT INTO days_off_monthly (plant_id, year, month, days_off) VALUES (NULL, ?, 4, 2)`, [year]);
    await tx.insertIgnore(`INSERT INTO days_off_monthly (plant_id, year, month, days_off) VALUES (NULL, ?, 6, 3)`, [year]);
  });

  return true;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const db = await getDb();
  const seeded = await seedDemoIfEmpty(db);
  console.log(seeded ? 'Seeded neutral synthetic demo data successfully (8 breakdowns).' : 'Database already has data; skipped.');
  process.exit(0);
}
