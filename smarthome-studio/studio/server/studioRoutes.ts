
import { Router, type Request, type RequestHandler } from 'express';
import { readFileSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { Accounts, type Role } from './accounts';
import { ApiError } from './errors';
import type { SimulationEngine } from './javaEngine';
import { AUDIO_TYPES, scanTracks } from './music';
import { parseDefinition } from './validateExperiment';
import { PluginRegistry } from './pluginRegistry';
import { readRenderMode, writeRenderMode } from './renderMode';
import { RunRepository } from './runRepository';
import { RunService } from './runService';
import { renderScene, type RenderScene, type VulkanPreview } from './vulkanPreview';

export interface RoutesOptions {
  db: DatabaseSync;
  engine: SimulationEngine;
  plugins: PluginRegistry;
  databasePath: string;
  vulkanReport: string;
  vulkanPreview: VulkanPreview;
  musicDirectory: string;
  renderModeFile: string;
}

function payload<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, result.error.issues[0].message);
  return result.data;
}

const number = (min: number, max: number, fallback: number) => z.coerce.number().min(min).max(max).default(fallback);
const flag = z.enum(['0', '1']).default('1');
const ViewSchema = z.object({
  width: z.coerce.number().int().min(320).max(1920).default(960),
  yaw: number(-1000, 1000, .6), pitch: number(.1, 1.5, .75), zoom: number(.4, 4, 1),
  u: number(0, 1, .5), v: number(0, 1, .5), heatmap: flag, airflow: flag,
  floor: z.enum(['temp', 'sound', 'wifi']).default('temp'), waves: flag,
  room: z.string().max(100).optional(), selected: z.string().max(100).optional(),
});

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

  router.post('/auth/signup', limitAuth, endpoint(async (req, res) => { res.status(201).json(await accounts.register(req.body)); }));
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

  router.get('/workspace', endpoint((req, res) => {
    const row = db.prepare('SELECT data FROM workspaces WHERE account_id=?').get(identity(req).id);
    res.json({ definition: row ? JSON.parse(String(row.data)) : null });
  }));
  router.post('/workspace', endpoint((req, res) => {
    const actor = identity(req, ['admin', 'engineer']);
    db.prepare('INSERT INTO workspaces (account_id,data,updated_at) VALUES (?,?,?) ' +
      'ON CONFLICT(account_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at')
      .run(actor.id, JSON.stringify(parseDefinition(req.body)), new Date().toISOString());
    res.json({ saved: true });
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
    const { fromSecond, ticks, seconds } = payload(z.object({
      fromSecond: z.number().int().min(0), ticks: z.number().int().min(1).max(120).default(1),
      // Finer than one tick, for watching the simulation in real time.
      seconds: z.number().int().min(1).max(5).optional(),
    }), req.body);
    res.json(await runs.advance(actor, req.params.id, fromSecond, ticks, seconds));
  }));
  router.post('/runs/:id/patch', endpoint(async (req, res) => {
    const actor = identity(req, ['admin', 'engineer']);
    const { fromSecond, definition } = payload(z.object({
      fromSecond: z.number().int().min(0), definition: z.unknown(),
    }), req.body);
    res.json(await runs.patch(actor, req.params.id, fromSecond, definition));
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
  // The engine is fixed while the server runs: a new choice is saved now and used from the next start.
  const startedWith = readRenderMode(options.renderModeFile);
  const renderModes = () => ({
    mode: startedWith === 'vulkan' && vulkanStatus() ? 'vulkan' as const : 'three_js' as const,
    selected: readRenderMode(options.renderModeFile),
  });
  router.get('/settings/render-mode', endpoint((req, res) => {
    identity(req);
    res.json(renderModes());
  }));
  router.post('/settings/render-mode', endpoint((req, res) => {
    identity(req, ['admin', 'engineer']);
    const { mode } = payload(z.object({ mode: z.enum(['three_js', 'vulkan']) }), req.body);
    if (mode === 'vulkan' && !vulkanStatus()) {
      throw new ApiError(409, 'Run the native Vulkan smoke test on this host before switching to Vulkan.');
    }
    writeRenderMode(options.renderModeFile, mode);
    res.json(renderModes());
  }));
  // Viewers poll for frames, so the run and its checkpoint are read at most five times a second.
  const scenes = new Map<string, { at: number; rooms: string[]; scene: RenderScene }>();
  function liveScene(id: string) {
    const cached = scenes.get(id);
    if (cached && Date.now() - cached.at < 200) return cached;
    if (!vulkanStatus()) throw new ApiError(503, 'Run the native Vulkan smoke test on this host before rendering.');
    const run = repository.get(id);
    if (run.engineVersion !== engine.version) throw new ApiError(409, 'This run uses a different Java engine version.');
    const [frame] = repository.history(run.id, run.currentSecond - 1, 1).frames;
    const scene = renderScene(run.id, run.definition, repository.checkpoint(run.id, run.currentSecond), frame);
    const entry = { at: Date.now(), rooms: run.definition.rooms.map(room => room.id), scene };
    scenes.delete(id);
    scenes.set(id, entry);
    if (scenes.size > 4) scenes.delete(scenes.keys().next().value!);
    return entry;
  }
  function liveView(req: Request) {
    const view = payload(ViewSchema, req.query);
    const { rooms, scene } = liveScene(req.params.id as string);
    if (view.room && !rooms.includes(view.room)) throw new ApiError(404, 'Room was not found.');
    const { width, heatmap, airflow, waves, u, v, ...rest } = view;
    return {
      scene, u, v,
      view: {
        ...rest, width, height: Math.round(width * 9 / 16),
        heatmap: heatmap === '1', airflow: airflow === '1', waves: waves === '1',
      },
    };
  }

  router.get('/runs/:id/vulkan-frame', endpoint(async (req, res) => {
    identity(req);
    const { scene, view } = liveView(req);
    const image = await options.vulkanPreview.frame(scene, view);
    res.type('image/jpeg').send(image);
  }));
  router.get('/runs/:id/vulkan-pick', endpoint(async (req, res) => {
    identity(req);
    const { scene, view, u, v } = liveView(req);
    res.json({ deviceId: await options.vulkanPreview.pick(scene, view, u, v) });
  }));
  router.get('/runs/:id/vulkan-preview', endpoint(async (req, res) => {
    identity(req);
    const room = payload(z.string().max(100), req.query.room);
    const { rooms, scene } = liveScene(req.params.id);
    if (!rooms.includes(room)) throw new ApiError(404, 'Room was not found.');
    const image = await options.vulkanPreview.frame(scene, {
      width: 640, height: 360, yaw: .6, pitch: .75, zoom: 1, room, heatmap: true, airflow: true,
      floor: 'temp', waves: true,
    }, 'png');
    res.type('image/png').send(image);
  }));
  router.get('/music', endpoint(async (req, res) => { identity(req); res.json(await scanTracks(musicDirectory)); }));
  router.get('/music/:id', endpoint(async (req, res, next) => {
    identity(req);
    const track = (await scanTracks(musicDirectory)).find(item => item.id === req.params.id);
    if (!track) throw new ApiError(404, 'Music track was not found.');
    res.type(AUDIO_TYPES[extname(track.name).toLowerCase()]);
    res.sendFile(resolve(musicDirectory, track.name), error => { if (error) next(error); });
  }));

  return { router, authorize: (req: Request) => identity(req) };
}
