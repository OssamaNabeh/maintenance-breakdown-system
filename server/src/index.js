import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './db.js';
import { createAnalysisRouter } from './routes/analysis.js';
import { createBreakdownsRouter } from './routes/breakdowns.js';
import { createDaysOffRouter } from './routes/daysOff.js';
import { createMachinesRouter } from './routes/machines.js';
import { registerReferenceRoutes } from './routes/reference.js';
import { createSettingsAndImportRouter } from './routes/settings.js';
import { createTechniciansRouter } from './routes/technicians.js';
import { ApiError } from './rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp(customDbPath) {
  const db = getDb(customDbPath);
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  registerReferenceRoutes(app, db);
  app.use('/api/machines', createMachinesRouter(db));
  app.use('/api/technicians', createTechniciansRouter(db));
  app.use('/api/breakdowns', createBreakdownsRouter(db));
  app.use('/api/days-off', createDaysOffRouter(db));
  app.use('/api/analysis', createAnalysisRouter(db));
  app.use('/api', createSettingsAndImportRouter(db));

  // Serve built frontend in production
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Unified error handler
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
  const { app } = createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Maintenance API listening on http://localhost:${PORT}`);
  });
}
