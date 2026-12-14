import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultDataDir = path.resolve(__dirname, '../data');

let dbInstance = null;

export function getDb(customPath) {
  if (dbInstance && !customPath) return dbInstance;

  const dbPath = customPath || process.env.DB_PATH || path.join(defaultDataDir, 'maintenance.db');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  initSchema(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS plants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS machine_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS machines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      machine_number TEXT,
      plant_id INTEGER REFERENCES plants(id) ON DELETE RESTRICT,
      department_id INTEGER REFERENCES departments(id) ON DELETE RESTRICT,
      machine_type_id INTEGER REFERENCES machine_types(id) ON DELETE RESTRICT,
      is_active INTEGER NOT NULL DEFAULT 1,
      deactivated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_machines_active_name ON machines(is_active, name);

    CREATE TABLE IF NOT EXISTS technicians (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      plant_id INTEGER REFERENCES plants(id) ON DELETE RESTRICT,
      party_type TEXT NOT NULL DEFAULT 'person' CHECK (party_type IN ('person', 'department', 'external_company')),
      is_active INTEGER NOT NULL DEFAULT 1,
      deactivated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_technicians_active_name ON technicians(is_active, name);

    CREATE TABLE IF NOT EXISTS breakdowns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      legacy_serial INTEGER,
      machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE RESTRICT,
      plant_id INTEGER NOT NULL REFERENCES plants(id) ON DELETE RESTRICT,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
      machine_type_id INTEGER NOT NULL REFERENCES machine_types(id) ON DELETE RESTRICT,
      machine_name TEXT NOT NULL,
      machine_number TEXT,
      technician_id INTEGER NOT NULL REFERENCES technicians(id) ON DELETE RESTRICT,
      breakdown_date TEXT NOT NULL,
      start_at TEXT,
      end_at TEXT,
      duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 0),
      description TEXT NOT NULL,
      solution TEXT,
      production_effect INTEGER NOT NULL DEFAULT 0 CHECK (production_effect IN (0, 1)),
      production_effect_minutes INTEGER,
      unique_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
      removed_at TEXT,
      removed_reason TEXT,
      source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'excel_import')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_breakdowns_date ON breakdowns(breakdown_date);
    CREATE INDEX IF NOT EXISTS idx_breakdowns_unique_key ON breakdowns(unique_key);
    CREATE INDEX IF NOT EXISTS idx_breakdowns_status_date ON breakdowns(status, breakdown_date);
    CREATE INDEX IF NOT EXISTS idx_breakdowns_plant_date ON breakdowns(plant_id, breakdown_date);
    CREATE INDEX IF NOT EXISTS idx_breakdowns_type_date ON breakdowns(machine_type_id, breakdown_date);
    CREATE INDEX IF NOT EXISTS idx_breakdowns_machine_date ON breakdowns(machine_id, breakdown_date);
    CREATE INDEX IF NOT EXISTS idx_breakdowns_tech_date ON breakdowns(technician_id, breakdown_date);
    CREATE INDEX IF NOT EXISTS idx_breakdowns_dept_date ON breakdowns(department_id, breakdown_date);

    CREATE TABLE IF NOT EXISTS days_off_monthly (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_id INTEGER REFERENCES plants(id) ON DELETE RESTRICT,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      days_off REAL NOT NULL DEFAULT 0 CHECK (days_off >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_days_off_unique
      ON days_off_monthly(COALESCE(plant_id, -1), year, month);

    CREATE TABLE IF NOT EXISTS duplicate_notes (
      unique_key TEXT PRIMARY KEY,
      root_cause_action_plan TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      entity_id INTEGER,
      action TEXT NOT NULL,
      old_values TEXT,
      new_values TEXT,
      changed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const defaults = [
    ['classification_threshold_minutes', '300'],
    ['classification_boundary_rule', 'minor'],
    ['hours_per_day', '24'],
  ];

  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`
  );
  for (const [key, value] of defaults) {
    insertSetting.run(key, value);
  }
}

export function logAudit(db, entity, entityId, action, oldValues = null, newValues = null) {
  db.prepare(
    `INSERT INTO audit_log (entity, entity_id, action, old_values, new_values)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    entity,
    entityId ?? null,
    action,
    oldValues ? JSON.stringify(oldValues) : null,
    newValues ? JSON.stringify(newValues) : null
  );
}
