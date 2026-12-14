import { createApp } from '../server/src/index.js';

let appPromise = null;

function getApp() {
  if (!appPromise) {
    appPromise = createApp(null, { serverless: true }).then((r) => r.app);
  }
  return appPromise;
}

export default async function handler(req, res) {
  try {
    const app = await getApp();
    return app(req, res);
  } catch (err) {
    console.error('[Vercel Handler Error]', err);
    res.status(500).json({
      error: {
        code: 'INIT_ERROR',
        message: err?.message || 'Server initialization failed.',
      },
    });
  }
}
