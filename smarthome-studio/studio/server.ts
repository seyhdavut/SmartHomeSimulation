
import express, { type ErrorRequestHandler } from 'express';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assistantRoutes } from './server/assistantRoutes';
import { openStudioDatabase } from './server/database';
import { ApiError } from './server/errors';
import { JavaEngine } from './server/javaEngine';
import { PluginRegistry } from './server/pluginRegistry';
import { studioRoutes } from './server/studioRoutes';
import { VulkanPreview } from './server/vulkanPreview';

const studio = fileURLToPath(new URL('./', import.meta.url));
const root = resolve(studio, '..');
const envFile = join(studio, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

async function main() {
  const host = process.env.STUDIO_HOST || '127.0.0.1';
  const port = Number(process.env.STUDIO_PORT || 3000);
  const data = resolve(process.env.STUDIO_DATA_DIR || join(root, 'data'));
  const motor = resolve(process.env.STUDIO_ENGINE_DIR || join(root, '..', 'smarthome-engine'));
  const artifacts = join(data, 'artifacts');
  const databasePath = join(data, 'studio.sqlite');
  mkdirSync(artifacts, { recursive: true });
  const db = openStudioDatabase(databasePath, process.env.STUDIO_LEGACY_DB || join(motor, 'smarthome.db'));
  const engine = new JavaEngine(motor, artifacts);
  const routes = studioRoutes({
    db, engine, databasePath, plugins: new PluginRegistry(join(data, 'plugins')),
    vulkanReport: join(motor, 'build', 'web', 'vulkan-report.json'),
    vulkanPreview: new VulkanPreview(motor),
    musicDirectory: resolve(process.env.STUDIO_MUSIC_DIR || join(root, 'virtual musics')),
  });

  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', express.json({ limit: '512kb' }));
  app.use('/api/assistant', assistantRoutes(routes.authorize));
  app.use('/api', routes.router);
  app.use('/api', (_req, res) => { res.status(404).json({ message: 'API endpoint was not found.' }); });

  const production = process.argv.includes('--production') || process.env.NODE_ENV === 'production';
  if (production) {
    const dist = join(studio, 'dist');
    if (!existsSync(join(dist, 'index.html'))) throw new Error('Build Studio first: npm run build');
    app.use(express.static(dist));
    app.get('*', (_req, res) => { res.sendFile(join(dist, 'index.html')); });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ root: studio, server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) { next(error); return; }
    const status = error instanceof ApiError ? error.status : Number(error.status);
    if (status >= 400 && status < 500) {
      res.status(status).json({ message: error instanceof ApiError ? error.message : 'Invalid request.' });
      return;
    }
    if (!(error instanceof ApiError)) console.error(error);
    res.status(status >= 500 && status < 600 ? status : 500).json({
      message: error instanceof ApiError ? error.message : 'Studio server error.',
    });
  };
  app.use(handleError);

  const listener = app.listen(port, host, () => {
    const url = 'http://' + (host === '0.0.0.0' ? '127.0.0.1' : host) + ':' + port;
    console.log('Smart Home Simulation Studio listening on ' + url);
    if (process.platform === 'win32' && process.argv.includes('--open') && process.env.STUDIO_NO_OPEN !== '1') {
      const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { stdio: 'ignore', windowsHide: true });
      browser.on('error', () => { console.log('Open Studio at ' + url); });
      browser.unref();
    }
  });
  function stop() {
    engine.close();
    listener.close(() => { db.close(); process.exit(0); });
    listener.closeAllConnections();
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
