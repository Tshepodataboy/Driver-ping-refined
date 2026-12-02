import dotenv from 'dotenv';
dotenv.config({ override: true });
import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { apiRouter } from './src/server/api.js';
import { db } from './src/server/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parseCliFlag(flag: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag && args[i + 1]) {
      return args[i + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return undefined;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const isProd = process.env.NODE_ENV === 'production';
  const cliPort = Number(parseCliFlag('--port') || parseCliFlag('-p'));
  const PORT =
    Number.isFinite(cliPort) && cliPort > 0
      ? cliPort
      : isProd
        ? Number(process.env.PORT) || 3000
        : 3000;
  const HOST = parseCliFlag('--host') || '0.0.0.0';

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  // Immediate health check for Cloud Run and container orchestrator probes
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });

  // Mount API endpoints
  app.use('/api', apiRouter);

  // Payload error handling middleware
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && (err.type === 'entity.too.large' || err.status === 413 || err.name === 'PayloadTooLargeError')) {
      return res.status(413).json({
        error: 'Upload payload is too large. Please select a photo smaller than 50MB.',
      });
    }
    next(err);
  });

  // Global API Error Handler for Express: Guarantees ANY unhandled error under /api strictly outputs JSON, never HTML
  app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('❌ [API Express Error Handler]:', err?.stack || err?.message || err);
    if (!res.headersSent) {
      const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
      res.status(status).json({
        error: err?.message || 'Internal Server Error',
        status,
      });
    }
  });

  // Strict API 404 Handlers: Ensure unhandled /api and /api/* paths ALWAYS return JSON 404, never reaching Vite SPA index.html
  app.use('/api', (_req: express.Request, res: express.Response) => {
    if (!res.headersSent) {
      res.status(404).json({ error: 'API endpoint not found' });
    }
  });
  app.use('/api/*', (_req: express.Request, res: express.Response) => {
    if (!res.headersSent) {
      res.status(404).json({ error: 'API endpoint not found' });
    }
  });

  const distPath = path.resolve(__dirname, 'dist');
  const distIndex = path.resolve(distPath, 'index.html');

  if (isProd && fs.existsSync(distIndex)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res, next) => {
      if (fs.existsSync(distIndex)) {
        res.sendFile(distIndex, (err) => {
          if (err) next(err);
        });
      } else {
        next();
      }
    });
  } else {
    let viteMiddleware: express.RequestHandler | null = null;
    const viteReady = createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    }).then((vite) => {
      viteMiddleware = vite.middlewares;
      return vite;
    });

    viteReady.catch((err) => {
      console.error('❌ [Vite Middleware Init Error]:', err);
    });

    app.use(async (req, res, next) => {
      try {
        if (!viteMiddleware) {
          await viteReady;
        }
        if (viteMiddleware) {
          return viteMiddleware(req, res, next);
        }
        next();
      } catch (err) {
        next(err);
      }
    });
  }

  // Bind to port immediately so health checks and dev server probes pass without delay
  app.listen(PORT, HOST, () => {
    console.log(`Driver Ping server listening on http://${HOST}:${PORT}`);
  });

  // Non-blocking database initialization in background
  db.waitForInit().catch((err: any) => {
    console.warn('⚠️ [Driver Ping DB] Non-fatal database initialization notice:', err?.message || err);
  });
}

startServer().catch((err) => {
  console.error('❌ [Server Startup Error]:', err);
});
