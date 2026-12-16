import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuthRouter, requireAuth, seedDefaultUsers } from './auth.js';
import { getDb } from './db.js';
import { createAnalysisRouter } from './routes/analysis.js';
import { createBreakdownsRouter } from './routes/breakdowns.js';
import { createDaysOffRouter } from './routes/daysOff.js';
import { createMachinesRouter } from './routes/machines.js';
import { registerReferenceRoutes } from './routes/reference.js';
import { createSettingsAndImportRouter } from './routes/settings.js';
import { createTechniciansRouter } from './routes/technicians.js';
import { ApiError } from './rules.js';
import { seedDemoIfEmpty } from './seedDemo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function createApp(customDbPath, options = {}) {
  const db = await getDb(customDbPath);
  await seedDefaultUsers(db);
  if (options.autoSeedDemo || process.env.SEED_DEMO === 'true') {
    await seedDemoIfEmpty(db);
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', dialect: db.dialect, time: new Date().toISOString() });
  });

  app.use('/api/auth', createAuthRouter(db));

  // Protect all application endpoints behind authentication
  app.use('/api', requireAuth);

  registerReferenceRoutes(app, db);
  app.use('/api/machines', createMachinesRouter(db));
  app.use('/api/technicians', createTechniciansRouter(db));
  app.use('/api/breakdowns', createBreakdownsRouter(db));
  app.use('/api/days-off', createDaysOffRouter(db));
  app.use('/api/analysis', createAnalysisRouter(db));
  app.use('/api', createSettingsAndImportRouter(db));

  if (!options.serverless) {
    const clientDist = path.resolve(__dirname, '../../client/dist');
    if (fs.existsSync(clientDist)) {
      // Hashed build assets (/assets/*) never change -> cache them for 1 year.
      // index.html is NOT cached so new deployments are picked up immediately.
      app.use(
        express.static(clientDist, {
          setHeaders(res, filePath) {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        })
      );
      app.get('/{*splat}', (req, res, next) => {
        if (req.path.startsWith('/api')) return next();
        res.sendFile(path.join(clientDist, 'index.html'));
      });
    }
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.field ? { field: err.field } : {}),
        },
      });
    }
    console.error('[API Error]', err);
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
      },
    });
  });

  return { app, db };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const PORT = Number(process.env.PORT) || 3001;
  const { app, db } = await createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Maintenance API (${db.dialect}) listening on http://localhost:${PORT}`);
  });
}
