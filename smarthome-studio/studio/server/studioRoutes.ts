
import { Router, type Request, type RequestHandler } from 'express';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { Accounts, type Role } from './accounts';
import { ApiError } from './errors';
import type { SimulationEngine } from './javaEngine';
import { scanTracks } from './music';
import { PluginRegistry } from './pluginRegistry';
import { readRenderMode, writeRenderMode } from './renderMode';
import { RunRepository } from './runRepository';
import { RunService } from './runService';
import type { VulkanPreview } from './vulkanPreview';

export interface RoutesOptions {
  db: DatabaseSync;
  engine: SimulationEngine;
  plugins: PluginRegistry;
  databasePath: string;
  vulkanReport: string;
  vulkanPreview: VulkanPreview;
  musicDirectory: string;
  renderModeFile: string;
  restart: () => void;
}

function payload<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, result.error.issues[0].message);
  return result.data;
}

const endpoint = (handler: (...args: Parameters<RequestHandler>) => unknown): RequestHandler =>
  (req, res, next) => { void Promise.resolve().then(() => handler(req, res, next)).catch(next); };

export function studioRoutes(options: RoutesOptions) {
  const { db, engine, plugins, musicDirectory } = options;
  const accounts = new Accounts(db);
  const repository = new RunRepository(db);
  const runs = new RunService(repository, engine, plugins);
  const router = Router();

  function identity(req: Request, roles?: Role[]) {
    const actor = accounts.authenticate(req.get('Authorization'));
    if (roles && !roles.includes(actor.role)) throw new ApiError(403, 'Your role cannot perform this operation.');
    return actor;
  }

  function vulkanStatus(): { device: string; errors: number; warnings: number; engineVersion: string } | null {
    try {
      const report = JSON.parse(readFileSync(options.vulkanReport, 'utf8'));
      return report.engineVersion === engine.version ? report : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  const throttle = new Map<string, { from: number; count: number }>();
  const limitAuth: RequestHandler = (req, _res, next) => {
    const key = req.ip ?? 'local';
    const now = Date.now();
    for (const [ip, value] of throttle) if (now - value.from > 60_000) throttle.delete(ip);
    const window = throttle.get(key) ?? { from: now, count: 0 };
    window.count += 1;
    throttle.set(key, window);
    next(window.count > 18 ? new ApiError(429, 'Too many account requests. Try again in a minute.') : undefined);
  };

  router.get('/health', endpoint(async (_req, res) => {
    try {
      const engineName = await engine.health();
      const gpu = vulkanStatus();
      res.json({
        connected: true, engineVersion: engineName + ' · ' + engine.version.slice(0, 12),
        vulkanDevice: gpu?.device ?? 'Host Vulkan validation not recorded',
        sqliteDbPath: options.databasePath, setupRequired: accounts.needsSetup(),
      });
    } catch {
      res.status(503).json({
        connected: false, engineVersion: 'Java unavailable', setupRequired: accounts.needsSetup(),
      });
    }
  }));

  router.post('/auth/signup', limitAuth, endpoint(async (req, res) => { res.status(201).json(await accounts.bootstrap(req.body)); }));
  router.post('/auth/signin', limitAuth, endpoint(async (req, res) => { res.json(await accounts.login(req.body)); }));
  router.get('/auth/session', endpoint((req, res) => { res.json({ ...identity(req), mode: 'backend' }); }));
  router.post('/auth/logout', endpoint((req, res) => { accounts.logout(identity(req).token); res.sendStatus(204); }));
  router.post('/auth/password', limitAuth, endpoint(async (req, res) => {
    res.json(await accounts.changePassword(identity(req), req.body));
  }));
  router.get('/users', endpoint((req, res) => { identity(req, ['admin']); res.json(accounts.list()); }));
  router.post('/users', endpoint(async (req, res) => {
    identity(req, ['admin']);
    res.status(201).json(await accounts.add(req.body));
  }));

  router.get('/algorithms', endpoint((req, res) => { identity(req); res.json(plugins.list()); }));
  router.get('/runs', endpoint((req, res) => { identity(req); res.json(repository.list()); }));
  router.get('/runs/:id', endpoint((req, res) => {
    identity(req);
    const after = req.query.after === undefined ? undefined : payload(z.coerce.number().int().min(-1), req.query.after);
    const limit = req.query.limit === undefined ? 120 : payload(z.coerce.number().int().min(1).max(120), req.query.limit);
    res.json(repository.history(req.params.id, after, limit));
  }));
  router.post('/runs', endpoint(async (req, res) => {
    res.status(201).json(await runs.start(identity(req, ['admin', 'engineer']), req.body));
  }));
  router.post('/runs/:id/step', endpoint(async (req, res) => {
    const actor = identity(req, ['admin', 'engineer']);
    const { fromSecond, ticks } = payload(z.object({
      fromSecond: z.number().int().min(0), ticks: z.number().int().min(1).max(120).default(1),
    }), req.body);
    res.json(await runs.advance(actor, req.params.id, fromSecond, ticks));
  }));
  router.post('/runs/:id/reproduce', endpoint(async (req, res) => {
    res.status(201).json(await runs.reproduce(identity(req, ['admin', 'engineer']), req.params.id));
  }));
  router.post('/benchmarks/run', endpoint(async (req, res) => {
    const actor = identity(req, ['admin', 'engineer']);
    const { definition, scenarioId, algorithms, kind } = payload(z.object({
      definition: z.unknown(), scenarioId: z.string().max(100),
      algorithms: z.array(z.string()).min(1).max(4).refine(ids => new Set(ids).size === ids.length),
      kind: z.enum(['controller', 'route']),
    }), req.body);
    res.json(await runs.compare(actor, definition, scenarioId, algorithms, kind));
  }));

  router.get('/render/vulkan/status', endpoint((req, res) => { identity(req); res.json(vulkanStatus()); }));
  router.get('/settings/render-mode', endpoint((req, res) => {
    identity(req);
    res.json({ mode: readRenderMode(options.renderModeFile) });
  }));
  router.post('/settings/render-mode', endpoint((req, res) => {
    identity(req, ['admin', 'engineer']);
    const { mode } = payload(z.object({ mode: z.enum(['three_js', 'vulkan']) }), req.body);
    if (mode === 'vulkan' && !vulkanStatus()) {
      throw new ApiError(409, 'Run the native Vulkan smoke test on this host before switching to Vulkan.');
    }
    writeRenderMode(options.renderModeFile, mode);
    res.json({ mode });
    options.restart();
  }));
  router.get('/runs/:id/vulkan-preview', endpoint(async (req, res) => {
    identity(req);
    if (!vulkanStatus()) throw new ApiError(503, 'Run the native Vulkan smoke test on this host before rendering.');
    const run = repository.get(req.params.id);
    if (run.engineVersion !== engine.version) throw new ApiError(409, 'This run uses a different Java engine version.');
    const room = payload(z.string().max(100), req.query.room);
    if (!run.definition.rooms.some(value => value.id === room)) throw new ApiError(404, 'Room was not found.');
    const checkpoint = repository.checkpoint(run.id, run.currentSecond) as { world: unknown };
    const image = await options.vulkanPreview.render(checkpoint.world, room);
    res.type('image/png').send(image);
  }));
  router.get('/music', endpoint(async (req, res) => { identity(req); res.json(await scanTracks(musicDirectory)); }));
  router.get('/music/:id', endpoint(async (req, res, next) => {
    identity(req);
    const track = (await scanTracks(musicDirectory)).find(item => item.id === req.params.id);
    if (!track) throw new ApiError(404, 'Music track was not found.');
    res.type('audio/wav');
    res.sendFile(resolve(musicDirectory, track.name), error => { if (error) next(error); });
  }));

  return { router, authorize: (req: Request) => identity(req) };
}
