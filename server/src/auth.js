import crypto from 'node:crypto';
import { Router } from 'express';
import { auditMeta, logAudit } from './db.js';
import { ApiError } from './rules.js';

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getSecret() {
  return process.env.AUTH_SECRET || process.env.DATABASE_URL || 'maint-local-dev-secret-key-change-me';
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function signToken(user, sessionId = null) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      username: user.username,
      display_name: user.display_name,
      role: user.role,
      sid: sessionId,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expected = crypto.createHmac('sha256', getSecret()).update(`${header}.${payload}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

export async function seedDefaultUsers(db) {
  const row = await db.get('SELECT COUNT(*) AS c FROM users');
  if (Number(row?.c ?? 0) > 0) return;

  const adminPass = process.env.ADMIN_PASSWORD || 'Osama@2026';
  const engPass = process.env.ENGINEER_PASSWORD || 'Eng@2026';

  await db.insertIgnore(
    `INSERT INTO users (username, display_name, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)`,
    ['osama', 'Eng.Osama Nabih', hashPassword(adminPass), 'admin']
  );
  await db.insertIgnore(
    `INSERT INTO users (username, display_name, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)`,
    ['engineer', 'مهندس الصيانة', hashPassword(engPass), 'engineer']
  );
}

export function requireAuth(req, _res, next) {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const queryToken = req.query?.token ? String(req.query.token) : null;
  const token = bearer || queryToken;

  const decoded = verifyToken(token);
  if (!decoded) {
    return next(new ApiError(401, 'UNAUTHORIZED', 'Authentication required. Please sign in.'));
  }
  req.user = {
    id: decoded.sub,
    username: decoded.username,
    display_name: decoded.display_name,
    role: decoded.role,
    session_id: decoded.sid ?? null,
  };
  next();
}

export function requireAdmin(req, _res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return next(
      new ApiError(403, 'FORBIDDEN', 'This action is restricted to the Developer/Admin account.')
    );
  }
  next();
}

function toIsoUtc(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
    return `${s.replace(' ', 'T')}Z`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    return `${s}Z`;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString();
}

function nowUtcSql() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function shiftIsoDate(ymd, deltaDays) {
  const m = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(ymd || '').trim();
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

async function touchOrEnsureSession(db, req) {
  const nowTs = nowUtcSql();
  if (req.user.session_id) {
    const res = await db.run(
      `UPDATE user_sessions
       SET last_seen_at = ?
       WHERE id = ? AND user_id = ? AND ended_at IS NULL`,
      [nowTs, req.user.session_id, req.user.id]
    );
    if (res.changes > 0) return { sessionId: req.user.session_id, refreshedToken: null };
  }

  // Fallback for tokens issued before user_sessions existed (or after a closed session):
  // reuse a recent open session (< 30 min idle) or open a new live session automatically.
  const openRecent = await db.get(
    `SELECT id, last_seen_at FROM user_sessions
     WHERE user_id = ? AND ended_at IS NULL
     ORDER BY id DESC LIMIT 1`,
    [req.user.id]
  );
  if (openRecent) {
    const lastIso = toIsoUtc(openRecent.last_seen_at);
    const ageMs = lastIso ? Date.now() - new Date(lastIso).getTime() : Infinity;
    if (ageMs < 30 * 60 * 1000) {
      await db.run(`UPDATE user_sessions SET last_seen_at = ? WHERE id = ?`, [nowTs, openRecent.id]);
      const u = await db.get('SELECT id, username, display_name, role FROM users WHERE id = ?', [req.user.id]);
      return {
        sessionId: Number(openRecent.id),
        refreshedToken: u ? signToken(u, Number(openRecent.id)) : null,
      };
    }
  }

  const u = await db.get('SELECT id, username, display_name, role, is_active FROM users WHERE id = ?', [req.user.id]);
  if (!u || !u.is_active) return { sessionId: null, refreshedToken: null };

  const meta = auditMeta(req, { actor_username: u.username });
  const inserted = await db.insert(
    `INSERT INTO user_sessions (user_id, username, display_name, role, ip_address, user_agent, started_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [u.id, u.username, u.display_name, u.role, meta.ip_address, meta.user_agent, nowTs, nowTs]
  );
  const newSid = Number(inserted.lastInsertRowid);
  return { sessionId: newSid, refreshedToken: signToken(u, newSid) };
}

function summarizeAuditValues(entity, action, newValuesStr, oldValuesStr) {
  try {
    const nv = newValuesStr ? JSON.parse(newValuesStr) : null;
    const ov = oldValuesStr ? JSON.parse(oldValuesStr) : null;
    if (entity === 'breakdown' && nv) {
      return {
        machine_name: nv.machine_name || ov?.machine_name || null,
        breakdown_date: nv.breakdown_date || ov?.breakdown_date || null,
        duration_minutes: nv.duration_minutes ?? null,
        description: nv.description ? String(nv.description).slice(0, 90) : null,
        removed_reason: nv.removed_reason || null,
      };
    }
    if ((entity === 'machine' || entity === 'technician' || entity === 'plants' || entity === 'departments' || entity === 'machine_types') && (nv || ov)) {
      return { name: nv?.name || ov?.name || null };
    }
    if (entity === 'days_off' && nv) {
      return { year: nv.year, month: nv.month, days_off: nv.days_off };
    }
    if (entity === 'import' && nv) {
      return { inserted: nv.inserted, daysOffCount: nv.daysOffCount };
    }
    if (entity === 'export' && nv) {
      return { filename: nv.filename, year: nv.year, month: nv.month };
    }
    if (entity === 'duplicate_note' && nv) {
      return { unique_key: nv.unique_key ? String(nv.unique_key).slice(0, 90) : null };
    }
    if (entity === 'user' && nv) {
      return { username: nv.username || null, role: nv.role || null };
    }
    if (entity === 'settings' && nv) {
      return {
        threshold: nv.classification_threshold_minutes,
        boundary: nv.classification_boundary_rule,
        hours_per_day: nv.hours_per_day,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function createAuthRouter(db) {
  const router = Router();

  router.post('/login', async (req, res, next) => {
    try {
      const username = String(req.body?.username ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');
      if (!username || !password) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Username and password are required.');
      }

      const meta = auditMeta(req, { actor_username: username });
      const user = await db.get('SELECT * FROM users WHERE LOWER(username) = ?', [username]);
      if (!user || !verifyPassword(password, user.password_hash)) {
        await logAudit(db, 'auth', user?.id ?? null, 'login_failed', null, { username }, meta);
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.');
      }
      if (!user.is_active) {
        throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated.');
      }

      const nowTs = nowUtcSql();
      const sessInfo = await db.insert(
        `INSERT INTO user_sessions (user_id, username, display_name, role, ip_address, user_agent, started_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [user.id, user.username, user.display_name, user.role, meta.ip_address, meta.user_agent, nowTs, nowTs]
      );
      const sessionId = sessInfo.lastInsertRowid;

      await db.run(
        `UPDATE users SET last_login_at = ?, login_count = COALESCE(login_count, 0) + 1, updated_at = ? WHERE id = ?`,
        [nowTs, nowTs, user.id]
      );
      await logAudit(
        db,
        'auth',
        user.id,
        'login',
        null,
        { username: user.username, role: user.role },
        auditMeta(req, { actor_username: user.username, session_id: sessionId })
      );

      const token = signToken(user, sessionId);
      res.json({
        token,
        session_id: sessionId,
        user: {
          id: user.id,
          username: user.username,
          display_name: user.display_name,
          role: user.role,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Lightweight session heartbeat: keeps track of how long a user stays active
  router.post('/heartbeat', requireAuth, async (req, res, next) => {
    try {
      const { sessionId, refreshedToken } = await touchOrEnsureSession(db, req);
      res.json({ ok: true, session_id: sessionId, ...(refreshedToken ? { token: refreshedToken } : {}) });
    } catch (err) {
      next(err);
    }
  });

  // Explicit logout closes the active session so exact duration is recorded
  router.post('/logout', requireAuth, async (req, res, next) => {
    try {
      if (req.user.session_id) {
        const nowTs = nowUtcSql();
        await db.run(
          `UPDATE user_sessions
           SET ended_at = ?, last_seen_at = ?
           WHERE id = ? AND user_id = ?`,
          [nowTs, nowTs, req.user.session_id, req.user.id]
        );
        await logAudit(db, 'auth', req.user.id, 'logout', null, { username: req.user.username }, auditMeta(req));
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      const user = await db.get('SELECT id, username, display_name, role, is_active FROM users WHERE id = ?', [
        req.user.id,
      ]);
      if (!user || !user.is_active) {
        throw new ApiError(401, 'UNAUTHORIZED', 'Session invalid.');
      }
      const { refreshedToken } = await touchOrEnsureSession(db, req);
      res.json({
        user: { id: user.id, username: user.username, display_name: user.display_name, role: user.role },
        ...(refreshedToken ? { token: refreshedToken } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/change-password', requireAuth, async (req, res, next) => {
    try {
      const currentPassword = String(req.body?.current_password ?? '');
      const newPassword = String(req.body?.new_password ?? '');
      if (newPassword.length < 6) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'New password must be at least 6 characters.', 'new_password');
      }

      const user = await db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
      if (!user || !verifyPassword(currentPassword, user.password_hash)) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Current password is incorrect.', 'current_password');
      }

      await db.run('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
        hashPassword(newPassword),
        user.id,
      ]);
      await logAudit(db, 'user', user.id, 'change_password', null, null, auditMeta(req));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Admin-only user management & activity log
  router.get('/users', requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const rows = (
        await db.all(
          'SELECT id, username, display_name, role, is_active, last_login_at, login_count, created_at FROM users ORDER BY id ASC'
        )
      ).map((u) => ({
        ...u,
        is_active: Boolean(u.is_active),
        login_count: Number(u.login_count ?? 0),
        last_login_at: toIsoUtc(u.last_login_at),
        created_at: toIsoUtc(u.created_at),
      }));
      res.json({ data: rows });
    } catch (err) {
      next(err);
    }
  });

  router.get('/activity', requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const rows = (
        await db.all(
          `SELECT id, entity, entity_id, action, actor_username, session_id, ip_address, user_agent, changed_at
           FROM audit_log
           ORDER BY id DESC
           LIMIT 50`
        )
      ).map((r) => ({ ...r, changed_at: toIsoUtc(r.changed_at) }));
      res.json({ data: rows });
    } catch (err) {
      next(err);
    }
  });

  // Admin-only: Login Sessions & Visit Monitor (who logged in, date/time, duration, IP, optional actions count)
  router.get('/sessions', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const { username, from, to, q, limit = '100' } = req.query;
      const limitNum = Math.min(500, Math.max(1, Number(limit) || 100));
      const conditions = [];
      const params = [];

      const fromClean = from ? String(from).trim() : '';
      const toClean = to ? String(to).trim() : '';

      if (username && String(username).trim() && username !== 'all') {
        conditions.push('LOWER(s.username) = ?');
        params.push(String(username).trim().toLowerCase());
      }
      // Broaden SQL window by ±1 day so UTC vs Africa/Cairo (+02/+03) midnight offset never drops today's logins,
      // and include active cross-midnight sessions whose last_seen_at falls within the requested Cairo date range.
      if (fromClean) {
        conditions.push('(CAST(s.started_at AS TEXT) >= ? OR CAST(s.last_seen_at AS TEXT) >= ?)');
        const sqlFrom = shiftIsoDate(fromClean, -1);
        params.push(sqlFrom, sqlFrom);
      }
      if (toClean) {
        conditions.push('CAST(s.started_at AS TEXT) <= ?');
        params.push(`${shiftIsoDate(toClean, 1)} 23:59:59`);
      }
      if (q && String(q).trim()) {
        const like = `%${String(q).trim()}%`;
        conditions.push('(s.username LIKE ? OR s.display_name LIKE ? OR COALESCE(s.ip_address, \'\') LIKE ?)');
        params.push(like, like, like);
      }

      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const [rawSessions, usersList] = await Promise.all([
        db.all(
          `SELECT s.id, s.user_id, s.username, s.display_name, s.role, s.ip_address, s.user_agent,
                  s.started_at, s.last_seen_at, s.ended_at,
                  (SELECT COUNT(*) FROM audit_log a WHERE a.session_id = s.id AND a.action NOT IN ('login', 'logout')) AS actions_count
           FROM user_sessions s
           ${where}
           ORDER BY s.id DESC
           LIMIT ?`,
          [...params, limitNum]
        ),
        db.all('SELECT username, display_name, role FROM users ORDER BY id ASC'),
      ]);

      const nowMs = Date.now();
      const cairoDate = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
      const todayCairo = cairoDate(new Date(nowMs));
      const uniqueUsers = new Set();
      const uniqueIps = new Set();
      let onlineNow = 0;
      let loginsToday = 0;

      const sessions = [];
      for (const s of rawSessions) {
        const startedIso = toIsoUtc(s.started_at);
        const lastSeenIso = toIsoUtc(s.last_seen_at) || startedIso;
        const endedIso = toIsoUtc(s.ended_at);
        const startMs = startedIso ? new Date(startedIso).getTime() : nowMs;
        const endMs = new Date(endedIso || lastSeenIso || startedIso).getTime();
        const lastMs = lastSeenIso ? new Date(lastSeenIso).getTime() : startMs;

        // Exact Egypt (Africa/Cairo) date range check!
        const startCairo = cairoDate(new Date(startMs));
        const lastCairo = cairoDate(new Date(lastMs));
        if (fromClean && startCairo < fromClean && lastCairo < fromClean) continue;
        if (toClean && startCairo > toClean) continue;

        const durationSeconds = Math.max(0, Math.round((endMs - startMs) / 1000));
        const isOnline = !endedIso && nowMs - lastMs < 3 * 60 * 1000;

        if (isOnline) onlineNow++;
        if (startedIso && startCairo === todayCairo) loginsToday++;
        if (s.username) uniqueUsers.add(s.username);
        if (s.ip_address) uniqueIps.add(s.ip_address);

        sessions.push({
          id: Number(s.id),
          user_id: Number(s.user_id),
          username: s.username,
          display_name: s.display_name,
          role: s.role,
          ip_address: s.ip_address || null,
          user_agent: s.user_agent || null,
          started_at: startedIso,
          last_seen_at: lastSeenIso,
          ended_at: endedIso,
          duration_seconds: durationSeconds,
          is_online: isOnline,
          actions_count: Number(s.actions_count ?? 0),
        });
      }

      res.json({
        summary: {
          online_now: onlineNow,
          logins_today: loginsToday,
          total_sessions: sessions.length,
          unique_users: uniqueUsers.size,
          unique_ips: uniqueIps.size,
        },
        users: usersList,
        data: sessions,
      });
    } catch (err) {
      next(err);
    }
  });

  // Admin-only: Optional on-demand drill-down of what a user did during a specific session
  router.get('/sessions/:id/actions', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const sessionId = Number(req.params.id);
      const session = await db.get('SELECT id, username, display_name, started_at, last_seen_at, ended_at FROM user_sessions WHERE id = ?', [
        sessionId,
      ]);
      if (!session) throw new ApiError(404, 'NOT_FOUND', 'Session not found.');

      const rows = await db.all(
        `SELECT id, entity, entity_id, action, actor_username, ip_address, old_values, new_values, changed_at
         FROM audit_log
         WHERE session_id = ?
         ORDER BY id ASC`,
        [sessionId]
      );

      const actions = rows.map((r) => ({
        id: Number(r.id),
        entity: r.entity,
        entity_id: r.entity_id != null ? Number(r.entity_id) : null,
        action: r.action,
        actor_username: r.actor_username,
        ip_address: r.ip_address,
        changed_at: toIsoUtc(r.changed_at),
        details: summarizeAuditValues(r.entity, r.action, r.new_values, r.old_values),
      }));

      res.json({ session_id: sessionId, data: actions });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const username = String(req.body?.username ?? '').trim().toLowerCase();
      const display_name = String(req.body?.display_name ?? '').trim();
      const password = String(req.body?.password ?? '');
      const role = req.body?.role === 'admin' ? 'admin' : 'engineer';

      if (!username || username.length < 3) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Username must be at least 3 characters.', 'username');
      }
      if (!display_name) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Display name is required.', 'display_name');
      }
      if (password.length < 6) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Password must be at least 6 characters.', 'password');
      }

      const existing = await db.get('SELECT id FROM users WHERE LOWER(username) = ?', [username]);
      if (existing) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Username already exists.', 'username');
      }

      const info = await db.insert(
        `INSERT INTO users (username, display_name, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)`,
        [username, display_name, hashPassword(password), role]
      );
      const created = await db.get('SELECT id, username, display_name, role, is_active, created_at FROM users WHERE id = ?', [
        info.lastInsertRowid,
      ]);
      await logAudit(db, 'user', created.id, 'create', null, { username, role }, auditMeta(req));
      res.status(201).json({ data: { ...created, is_active: Boolean(created.is_active) } });
    } catch (err) {
      next(err);
    }
  });

  router.put('/users/:id', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = await db.get('SELECT id, username, display_name, role, is_active FROM users WHERE id = ?', [id]);
      if (!existing) throw new ApiError(404, 'NOT_FOUND', 'User not found.');

      const username =
        req.body?.username !== undefined
          ? String(req.body.username).trim().toLowerCase()
          : existing.username;
      const display_name =
        req.body?.display_name !== undefined
          ? String(req.body.display_name).trim()
          : existing.display_name;
      const password = req.body?.password !== undefined ? String(req.body.password) : '';
      const role =
        req.body?.role !== undefined
          ? req.body.role === 'admin'
            ? 'admin'
            : 'engineer'
          : existing.role;

      if (!username || username.length < 3 || /\s/.test(username)) {
        throw new ApiError(
          422,
          'VALIDATION_FAILED',
          'Username must be at least 3 characters without spaces.',
          'username'
        );
      }
      if (!display_name) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Display name is required.', 'display_name');
      }
      if (password && password.length < 6) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Password must be at least 6 characters.', 'password');
      }
      if (id === req.user.id && role !== 'admin') {
        throw new ApiError(422, 'VALIDATION_FAILED', 'You cannot remove your own admin role.', 'role');
      }

      const conflict = await db.get('SELECT id FROM users WHERE LOWER(username) = ? AND id != ?', [username, id]);
      if (conflict) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'Username already exists.', 'username');
      }

      if (password) {
        await db.run(
          `UPDATE users SET username = ?, display_name = ?, role = ?, password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [username, display_name, role, hashPassword(password), id]
        );
      } else {
        await db.run(
          `UPDATE users SET username = ?, display_name = ?, role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [username, display_name, role, id]
        );
      }

      const updated = await db.get(
        'SELECT id, username, display_name, role, is_active, last_login_at, login_count, created_at FROM users WHERE id = ?',
        [id]
      );
      await logAudit(
        db,
        'user',
        id,
        'update',
        { username: existing.username, display_name: existing.display_name, role: existing.role },
        { username, display_name, role, password_reset: Boolean(password) },
        auditMeta(req)
      );
      res.json({ data: { ...updated, is_active: Boolean(updated.is_active) } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users/:id/toggle', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (id === req.user.id) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'You cannot deactivate your own account.');
      }
      const user = await db.get('SELECT id, is_active FROM users WHERE id = ?', [id]);
      if (!user) throw new ApiError(404, 'NOT_FOUND', 'User not found.');

      const nextActive = user.is_active ? 0 : 1;
      await db.run('UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [nextActive, id]);
      await logAudit(db, 'user', id, nextActive ? 'reactivate' : 'deactivate', null, { is_active: Boolean(nextActive) }, auditMeta(req));
      res.json({ ok: true, is_active: Boolean(nextActive) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
