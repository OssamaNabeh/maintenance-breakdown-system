/**
 * Neutral synthetic demo data seeder.
 * Contains ZERO real company names, plant names, machine names, or technician names.
 * Run with: npm run seed:demo --prefix server
 */
import { getDb } from './db.js';
import { buildUniqueKey } from './rules.js';

const db = getDb();

const existingCount = db.prepare('SELECT COUNT(*) AS c FROM breakdowns').get().c;
if (existingCount > 0) {
  console.log(`Database already contains ${existingCount} breakdowns. Skipping demo seed.`);
  process.exit(0);
}

db.exec('BEGIN');
try {
  const plants = ['مصنع أ (تجريبي)', 'مصنع ب (تجريبي)', 'مصنع ج (تجريبي)'];
  const departments = ['قسم التبريد والهواء', 'قسم الغلايات والمرافق'];
  const types = ['ضاغط هواء', 'شيلر', 'غلاية', 'طرمبة مياه', 'برج تبريد'];

  const insPlant = db.prepare('INSERT OR IGNORE INTO plants (name) VALUES (?)');
  plants.forEach((p) => insPlant.run(p));
  const insDept = db.prepare('INSERT OR IGNORE INTO departments (name) VALUES (?)');
  departments.forEach((d) => insDept.run(d));
  const insType = db.prepare('INSERT OR IGNORE INTO machine_types (name) VALUES (?)');
  types.forEach((t) => insType.run(t));

  const pRows = db.prepare('SELECT id, name FROM plants').all();
  const dRows = db.prepare('SELECT id, name FROM departments').all();
  const tRows = db.prepare('SELECT id, name FROM machine_types').all();

  const demoMachines = [
    { name: 'ضاغط هواء 1', p: 0, d: 0, t: 0, num: 'CMP-01' },
    { name: 'ضاغط هواء 2', p: 1, d: 0, t: 0, num: 'CMP-02' },
    { name: 'شيلر تبريد 1', p: 0, d: 0, t: 1, num: 'CHL-01' },
    { name: 'شيلر تبريد 2', p: 2, d: 0, t: 1, num: 'CHL-02' },
    { name: 'غلاية بخار 1', p: 1, d: 1, t: 2, num: 'BLR-01' },
    { name: 'طرمبة تغذية رئيسية', p: 2, d: 1, t: 3, num: 'PMP-01' },
  ];

  const insMach = db.prepare(
    'INSERT OR IGNORE INTO machines (name, machine_number, plant_id, department_id, machine_type_id) VALUES (?, ?, ?, ?, ?)'
  );
  demoMachines.forEach((m) => insMach.run(m.name, m.num, pRows[m.p].id, dRows[m.d].id, tRows[m.t].id));
  const mRows = db.prepare('SELECT * FROM machines').all();

  const demoTechs = ['فني تجريبي 1', 'فني تجريبي 2', 'فني تجريبي 3', 'فريق الكهرباء'];
  const insTech = db.prepare('INSERT OR IGNORE INTO technicians (name, plant_id, party_type) VALUES (?, ?, ?)');
  demoTechs.forEach((name, idx) =>
    insTech.run(name, pRows[idx % pRows.length].id, idx === 3 ? 'department' : 'person')
  );
  const techRows = db.prepare('SELECT * FROM technicians').all();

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

  const insBd = db.prepare(
    `INSERT INTO breakdowns (
       machine_id, plant_id, department_id, machine_type_id, machine_name, machine_number,
       technician_id, breakdown_date, start_at, end_at, duration_minutes,
       description, solution, production_effect, production_effect_minutes, unique_key, status, source
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 'app')`
  );

  for (const ev of sampleEvents) {
    const m = mRows[ev.m];
    const tech = techRows[ev.tech];
    const endDate = ev.end < ev.start ? `${ev.date.slice(0, 8)}${String(Number(ev.date.slice(8)) + 1).padStart(2, '0')}` : ev.date;
    insBd.run(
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
      buildUniqueKey(m.name, ev.desc)
    );
  }

  db.prepare(`INSERT OR IGNORE INTO days_off_monthly (plant_id, year, month, days_off) VALUES (NULL, ?, 4, 2)`).run(year);
  db.prepare(`INSERT OR IGNORE INTO days_off_monthly (plant_id, year, month, days_off) VALUES (NULL, ?, 6, 3)`).run(year);

  db.exec('COMMIT');
  console.log('Seeded neutral synthetic demo data successfully (8 breakdowns).');
} catch (err) {
  db.exec('ROLLBACK');
  console.error(err);
  process.exit(1);
}
