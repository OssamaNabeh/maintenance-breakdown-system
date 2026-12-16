import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Always parse Postgres TIMESTAMP WITHOUT TIME ZONE (OID 1114) as explicit UTC ISO strings,
// avoiding server-local timezone drift between Vercel, local machines, and Supabase.
pg.types.setTypeParser(1114, (val) => (val ? `${String(val).replace(' ', 'T')}Z` : null));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultDataDir = path.resolve(__dirname, '../data');

let singletonDb = null;

function convertPlaceholders(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

class PostgresAdapter {
  constructor(connectionString) {
    this.dialect = 'postgres';
    this.pool = new pg.Pool({
      connectionString,
      ssl: connectionString.includes('localhost') || connectionString.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: false },
      max: 5,
    });
  }

  async _query(client, sql, params = []) {
    const pgSql = convertPlaceholders(sql);
    return client.query(pgSql, params);
  }

  async all(sql, params = [], client = this.pool) {
    const res = await this._query(client, sql, params);
    return res.rows;
  }

  async get(sql, params = [], client = this.pool) {
    const res = await this._query(client, sql, params);
    return res.rows[0] ?? null;
  }

  async run(sql, params = [], client = this.pool) {
    const res = await this._query(client, sql, params);
    return { changes: res.rowCount ?? 0 };
  }

  async insert(sql, params = [], client = this.pool) {
    const clean = sql.trim().replace(/;$/, '');
    const withReturn = /RETURNING\s+/i.test(clean) ? clean : `${clean} RETURNING id`;
    const res = await this._query(client, withReturn, params);
    return { lastInsertRowid: res.rows[0]?.id ?? null };
  }

  async insertIgnore(sql, params = [], client = this.pool) {
    const clean = sql.trim().replace(/;$/, '');
    const pgSql = /ON\s+CONFLICT/i.test(clean) ? clean : `${clean} ON CONFLICT DO NOTHING`;
    const res = await this._query(client, pgSql, params);
    return { changes: res.rowCount ?? 0 };
  }

  async exec(sql, client = this.pool) {
    await client.query(sql);
  }

  async transaction(fn) {
    const client = await this.pool.connect();
    const tx = {
      dialect: 'postgres',
      all: (s, p) => this.all(s, p, client),
      get: (s, p) => this.get(s, p, client),
      run: (s, p) => this.run(s, p, client),
      insert: (s, p) => this.insert(s, p, client),
      insertIgnore: (s, p) => this.insertIgnore(s, p, client),
      exec: (s) => this.exec(s, client),
    };
    try {
      await client.query('BEGIN');
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

class SqliteAdapter {
  constructor(sqliteDb) {
    this.dialect = 'sqlite';
    this.raw = sqliteDb;
  }

  async all(sql, params = []) {
    return this.raw.prepare(sql).all(...params);
  }

  async get(sql, params = []) {
    return this.raw.prepare(sql).get(...params) ?? null;
  }

  async run(sql, params = []) {
    const info = this.raw.prepare(sql).run(...params);
    return { changes: info.changes ?? 0 };
  }

  async insert(sql, params = []) {
    const info = this.raw.prepare(sql).run(...params);
    return { lastInsertRowid: Number(info.lastInsertRowid) };
  }

  async insertIgnore(sql, params = []) {
    const s = sql.replace(/^(\s*INSERT)\s+INTO/i, '$1 OR IGNORE INTO');
    const info = this.raw.prepare(s).run(...params);
    return { changes: info.changes ?? 0 };
  }

  async exec(sql) {
    this.raw.exec(sql);
  }

  async transaction(fn) {
    this.raw.exec('BEGIN');
    try {
      const result = await fn(this);
      this.raw.exec('COMMIT');
      return result;
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    }
  }
}

export async function getDb(customPath) {
  if (singletonDb && !customPath) return singletonDb;

  let adapter;
  if (!customPath && process.env.DATABASE_URL) {
    adapter = new PostgresAdapter(process.env.DATABASE_URL);
  } else {
    const { DatabaseSync } = await import('node:sqlite');
    const dbPath = customPath || process.env.DB_PATH || path.join(defaultDataDir, 'maintenance.db');
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    const raw = new DatabaseSync(dbPath);
    raw.exec('PRAGMA journal_mode = WAL;');
    raw.exec('PRAGMA foreign_keys = ON;');
    adapter = new SqliteAdapter(raw);
  }

  await initSchema(adapter);

  if (!customPath) {
    singletonDb = adapter;
  }
  return adapter;
}

export async function initSchema(db) {
  if (db.dialect === 'postgres') {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS plants (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS departments (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS machine_types (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS machines (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        machine_number TEXT,
        plant_id INTEGER REFERENCES plants(id) ON DELETE RESTRICT,
        department_id INTEGER REFERENCES departments(id) ON DELETE RESTRICT,
        machine_type_id INTEGER REFERENCES machine_types(id) ON DELETE RESTRICT,
        is_active INTEGER NOT NULL DEFAULT 1,
        deactivated_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_machines_active_name ON machines(is_active, name);

      CREATE TABLE IF NOT EXISTS technicians (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        plant_id INTEGER REFERENCES plants(id) ON DELETE RESTRICT,
        party_type TEXT NOT NULL DEFAULT 'person' CHECK (party_type IN ('person', 'department', 'external_company')),
        is_active INTEGER NOT NULL DEFAULT 1,
        deactivated_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_technicians_active_name ON technicians(is_active, name);

      CREATE TABLE IF NOT EXISTS breakdowns (
        id SERIAL PRIMARY KEY,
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
        removed_at TIMESTAMP,
        removed_reason TEXT,
        source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'excel_import')),
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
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
        id SERIAL PRIMARY KEY,
        plant_id INTEGER REFERENCES plants(id) ON DELETE RESTRICT,
        year INTEGER NOT NULL,
        month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
        days_off DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (days_off >= 0),
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_days_off_unique
        ON days_off_monthly(COALESCE(plant_id, -1), year, month);

      CREATE TABLE IF NOT EXISTS duplicate_notes (
        unique_key TEXT PRIMARY KEY,
        root_cause_action_plan TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'engineer')),
        is_active INTEGER NOT NULL DEFAULT 1,
        last_login_at TIMESTAMP,
        login_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS user_sessions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        ip_address TEXT,
        user_agent TEXT,
        started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        ended_at TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_user_sessions_started ON user_sessions(started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS audit_log (
        id SERIAL PRIMARY KEY,
        entity TEXT NOT NULL,
        entity_id INTEGER,
        action TEXT NOT NULL,
        actor_username TEXT,
        session_id INTEGER,
        ip_address TEXT,
        user_agent TEXT,
        old_values TEXT,
        new_values TEXT,
        changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Safe idempotent column migrations + default settings, sent in ONE round-trip
    // (fewer network calls = faster cold start on Vercel)
    await db.exec(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_username TEXT;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS session_id INTEGER;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS ip_address TEXT;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS user_agent TEXT;
      CREATE INDEX IF NOT EXISTS idx_audit_log_session ON audit_log(session_id);
      ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
      INSERT INTO settings (key, value) VALUES
        ('classification_threshold_minutes', '300'),
        ('classification_boundary_rule', 'minor'),
        ('hours_per_day', '24')
      ON CONFLICT DO NOTHING;
    `);
    return;
  } else {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS plants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS departments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS machine_types (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_machines_active_name ON machines(is_active, name);

      CREATE TABLE IF NOT EXISTS technicians (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        plant_id INTEGER REFERENCES plants(id) ON DELETE RESTRICT,
        party_type TEXT NOT NULL DEFAULT 'person' CHECK (party_type IN ('person', 'department', 'external_company')),
        is_active INTEGER NOT NULL DEFAULT 1,
        deactivated_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_days_off_unique
        ON days_off_monthly(COALESCE(plant_id, -1), year, month);

      CREATE TABLE IF NOT EXISTS duplicate_notes (
        unique_key TEXT PRIMARY KEY,
        root_cause_action_plan TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'engineer')),
        is_active INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT,
        login_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS user_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        ip_address TEXT,
        user_agent TEXT,
        started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        ended_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_user_sessions_started ON user_sessions(started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity TEXT NOT NULL,
        entity_id INTEGER,
        action TEXT NOT NULL,
        actor_username TEXT,
        session_id INTEGER,
        ip_address TEXT,
        user_agent TEXT,
        old_values TEXT,
        new_values TEXT,
        changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Safe column additions for existing local SQLite files
    for (const stmt of [
      'ALTER TABLE users ADD COLUMN last_login_at TEXT',
      'ALTER TABLE users ADD COLUMN login_count INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE audit_log ADD COLUMN actor_username TEXT',
      'ALTER TABLE audit_log ADD COLUMN session_id INTEGER',
      'ALTER TABLE audit_log ADD COLUMN ip_address TEXT',
      'ALTER TABLE audit_log ADD COLUMN user_agent TEXT',
      'CREATE INDEX IF NOT EXISTS idx_audit_log_session ON audit_log(session_id)',
    ]) {
      try {
        await db.exec(stmt);
      } catch {
        // Column already exists
      }
    }
  }

  const defaults = [
    ['classification_threshold_minutes', '300'],
    ['classification_boundary_rule', 'minor'],
    ['hours_per_day', '24'],
  ];

  for (const [key, value] of defaults) {
    await db.insertIgnore(`INSERT INTO settings (key, value) VALUES (?, ?)`, [key, value]);
  }
}

export function auditMeta(req, overrides = {}) {
  const fwd = req?.headers?.['x-forwarded-for'];
  const ip = typeof fwd === 'string' ? fwd.split(',')[0].trim() : req?.socket?.remoteAddress || null;
  const ua = String(req?.headers?.['user-agent'] || '').slice(0, 200) || null;
  return {
    actor_username: overrides.actor_username ?? req?.user?.username ?? null,
    session_id: overrides.session_id ?? req?.user?.session_id ?? null,
    ip_address: overrides.ip_address ?? ip,
    user_agent: overrides.user_agent ?? ua,
  };
}

export async function logAudit(db, entity, entityId, action, oldValues = null, newValues = null, meta = {}) {
  await db.run(
    `INSERT INTO audit_log (entity, entity_id, action, actor_username, session_id, ip_address, user_agent, old_values, new_values)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entity,
      entityId ?? null,
      action,
      meta.actor_username ?? null,
      meta.session_id ?? null,
      meta.ip_address ?? null,
      meta.user_agent ?? null,
      oldValues ? JSON.stringify(oldValues) : null,
      newValues ? JSON.stringify(newValues) : null,
    ]
  );
}
