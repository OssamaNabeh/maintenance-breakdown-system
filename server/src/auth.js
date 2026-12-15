import crypto from 'node:crypto';
import { Router } from 'express';
import { logAudit } from './db.js';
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

export function signToken(user) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      username: user.username,
      display_name: user.display_name,
      role: user.role,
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

function extractMeta(req, usernameOverride) {
  const fwd = req.headers['x-forwarded-for'];
  const ip = typeof fwd === 'string' ? fwd.split(',')[0].trim() : req.socket?.remoteAddress || null;
  const ua = String(req.headers['user-agent'] || '').slice(0, 180) || null;
  return {
    actor_username: usernameOverride || req.user?.username || null,
    ip_address: ip,
    user_agent: ua,
  };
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

      const user = await db.get('SELECT * FROM users WHERE LOWER(username) = ?', [username]);
      if (!user || !verifyPassword(password, user.password_hash)) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.');
      }
      if (!user.is_active) {
        throw new ApiError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated.');
      }

      await db.run(
        `UPDATE users SET last_login_at = CURRENT_TIMESTAMP, login_count = COALESCE(login_count, 0) + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [user.id]
      );
      await logAudit(db, 'auth', user.id, 'login', null, { username: user.username, role: user.role }, extractMeta(req, user.username));

      const token = signToken(user);
      res.json({
        token,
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

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      const user = await db.get('SELECT id, username, display_name, role, is_active FROM users WHERE id = ?', [
        req.user.id,
      ]);
      if (!user || !user.is_active) {
        throw new ApiError(401, 'UNAUTHORIZED', 'Session invalid.');
      }
      res.json({ user: { id: user.id, username: user.username, display_name: user.display_name, role: user.role } });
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
      await logAudit(db, 'user', user.id, 'change_password');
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
      ).map((u) => ({ ...u, is_active: Boolean(u.is_active), login_count: Number(u.login_count ?? 0) }));
      res.json({ data: rows });
    } catch (err) {
      next(err);
    }
  });

  router.get('/activity', requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const rows = await db.all(
        `SELECT id, entity, entity_id, action, actor_username, ip_address, user_agent, changed_at
         FROM audit_log
         ORDER BY id DESC
         LIMIT 50`
      );
      res.json({ data: rows });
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
      await logAudit(db, 'user', created.id, 'create', null, { username, role });
      res.status(201).json({ data: { ...created, is_active: Boolean(created.is_active) } });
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
      res.json({ ok: true, is_active: Boolean(nextActive) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
