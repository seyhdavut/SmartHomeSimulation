
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import { openStudioDatabase } from './database';
import { JavaEngine } from './javaEngine';
import { PluginRegistry } from './pluginRegistry';
import { studioRoutes } from './studioRoutes';
import { VulkanPreview } from './vulkanPreview';
import { ApiError } from './errors';
import type { RunHistory } from '../src/domain/experiment';
import type { BenchmarkResult, UserSession } from '../src/types/studio';

const root = resolve(import.meta.dirname, '../..');
const motor = resolve(process.env.STUDIO_ENGINE_DIR || join(root, '..', 'smarthome-engine'));
const fixtures = JSON.parse(readFileSync(join(root, 'examples', 'experiment.json'), 'utf8'));

test('Java, SQLite and HTTP cover rule chaining, delayed sampling, replay, auth and restart', async t => {
  mkdirSync(join(root, '.cache'), { recursive: true });
  const dir = mkdtempSync(join(root, '.cache', 'api-test-'));
  const artifacts = join(dir, 'artifacts');
  const pluginsDirectory = join(dir, 'plugins');
  mkdirSync(artifacts);
  const musicDirectory = join(dir, 'virtual musics');
  mkdirSync(musicDirectory);
  const wave = readFileSync(join(root, 'virtual musics', 'studio-chime.wav'));
  writeFileSync(join(musicDirectory, 'sample.waw'), wave);
  writeFileSync(join(musicDirectory, 'sample.wav'), wave);
  writeFileSync(join(musicDirectory, 'notes.txt'), 'ignore');
  const file = join(dir, 'studio.sqlite');

  async function start() {
    const db = openStudioDatabase(file);
    const engine = new JavaEngine(motor, artifacts);
    const plugins = new PluginRegistry(pluginsDirectory);
    const app = express();
    app.use(express.json());
    app.use('/api', studioRoutes({ db, engine, plugins, databasePath: file,
      vulkanReport: join(motor, 'build/web/vulkan-report.json'), vulkanPreview: new VulkanPreview(motor), musicDirectory,
      renderModeFile: join(dir, 'render-mode.json'),
    }).router);
    const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
      res.status(error instanceof ApiError ? error.status : 500).json({ message: String(error.message) });
    };
    app.use(handleError);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert(address && typeof address !== 'string');
    return {
      base: 'http://127.0.0.1:' + address.port + '/api',
      async stop() {
        const closed = once(server, 'close');
        server.close();
        server.closeAllConnections();
        engine.close();
        await closed;
        db.close();
      },
    };
  }

  let server = await start();
  t.after(async () => { await server.stop(); });
  async function request<T>(route: string, status: number, body?: unknown, token?: string): Promise<T> {
    const response = await fetch(server.base + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    return data as T;
  }

  await t.test('creates the first admin only and enforces viewer privileges', async () => {
    const health = await request<{ connected: boolean; setupRequired: boolean; engineVersion: string }>('/health', 200);
    assert.equal(health.connected, true);
    assert.equal(health.setupRequired, true);
    assert.match(health.engineVersion, /SmartHomeSimulation \(Java/);
  });

  let admin = await request<UserSession>('/auth/signup', 201, {
    email: 'admin@example.test', password: 'initial-dev-admin-only', name: 'API QA',
  });
  assert.equal(admin.role, 'admin');
  const other = { email: 'other@example.test', password: 'initial-dev-admin-only', name: 'Other' };
    assert.equal((await request<UserSession>('/auth/signup', 201, other)).role, 'engineer');
    await request('/auth/signup', 409, other);
  const guest = { email: 'viewer@example.test', name: 'Read Only', role: 'viewer', password: 'initial-viewer-only' };
  await request('/users', 201, guest, admin.token);
  const viewer = await request<UserSession>('/auth/signin', 200, guest);
  await request('/runs', 401);
  await request('/users', 403, undefined, viewer.token);
  await request('/runs', 403, fixtures, viewer.token);
    // Every account keeps its own floor plan.
    assert.equal((await request<{ definition: unknown }>('/workspace', 200, undefined, admin.token)).definition, null);
    await request('/workspace', 200, fixtures, admin.token);
    const saved = await request<{ definition: { name: string } }>('/workspace', 200, undefined, admin.token);
    assert.equal(saved.definition.name, fixtures.name);
    assert.equal((await request<{ definition: unknown }>('/workspace', 200, undefined, viewer.token)).definition, null);
    await request('/workspace', 403, fixtures, viewer.token);
    await request('/workspace', 401);

  const open = await request<RunHistory>('/runs', 201, fixtures, admin.token);
  assert.equal(open.frames[0].second, 0);
  const stepped = await request<RunHistory>('/runs/' + open.run.id + '/step', 200, { fromSecond: 0 }, admin.token);
  const frame = stepped.frames[0];
  assert.equal(frame.second, 5);
  assert.equal(frame.devices.find(device => device.id === 'lamp')?.on, true);
  assert.equal(frame.devices.find(device => device.id === 'lamp')?.setpoint, 22);
  assert.equal(frame.devices.find(device => device.id === 'fan')?.powerWatts, 39);
  assert.ok(frame.events.some(event => event.message.includes('lamp on=true')));
  const measurement = frame.devices.find(device => device.id === 'probe')?.measurement;
  assert.ok(measurement?.valid);
  assert.equal(measurement.measuredAt, 2);
  assert.equal(measurement.arrivedAt, 4);
  assert.ok(frame.vacuum[0].coveragePct > 0);
  assert.ok(Math.abs(frame.totalEnergyWh - frame.devices.reduce((sum, device) => sum + device.energyWh, 0)) < 1e-12);
  await request('/runs/' + open.run.id + '/step', 409, { fromSecond: 0 }, admin.token);
  const replay = await request<RunHistory>('/runs/' + open.run.id + '/reproduce', 201, {}, admin.token);
  assert.deepEqual(replay.frames.at(-1), frame);
  assert.equal(replay.run.parentId, open.run.id);

  const offline = structuredClone(fixtures);
  offline.devices.find((device: { id: string }) => device.id === 'lamp').online = false;
  const offlineRun = await request<RunHistory>('/runs', 201, offline, admin.token);
  const offlineFrame = (await request<RunHistory>('/runs/' + offlineRun.run.id + '/step', 200, { fromSecond: 0 }, admin.token)).frames[0];
  assert.equal(offlineFrame.devices.find(device => device.id === 'lamp')?.on, false);
  assert.equal(offlineFrame.devices.find(device => device.id === 'lamp')?.online, false);
  assert.equal(offlineFrame.devices.find(device => device.id === 'lamp')?.failed, false);
  assert.equal(offlineFrame.devices.find(device => device.id === 'fan')?.on, false);

  const comparison = await request<BenchmarkResult[]>('/benchmarks/run', 200, {
    definition: { ...fixtures, profile: { seconds: 250, fromC: 25, toC: 25, occupants: 1, injectSensorFault: false } },
    kind: 'route', algorithms: ['row-sweep', 'nearest-cell'], scenarioId: 'vacuum-smoke',
  }, admin.token);
  assert.equal(comparison.length, 2);
  assert.notEqual(comparison[0].runId, comparison[1].runId);
  assert.ok(comparison.every(result => result.vacuum?.[0].coveragePct === 100 && result.vacuum[0].dockReturns >= 1));

  const installedJar = process.env.STUDIO_TEST_PLUGIN;
  if (installedJar) {
    const sha256 = createHash('sha256').update(readFileSync(installedJar)).digest('hex');
    copyFileSync(installedJar, join(artifacts, sha256 + '.jar'));
    const route = {
      id: 'column-sweep', kind: 'route', label: 'Column sweep', parameters: {},
      artifact: { sha256, provider: 'studio.example.ColumnSweep' },
    };
    writeFileSync(join(pluginsDirectory, 'column-sweep.json'), JSON.stringify(route));
    writeFileSync(join(pluginsDirectory, 'cycling.json'), JSON.stringify({
      id: 'cycling', kind: 'controller', label: 'Cycling light controller', parameters: { period: 6 },
      artifact: { sha256, provider: 'studio.example.CyclingController' },
    }));
    const uploaded = await request<BenchmarkResult[]>('/benchmarks/run', 200, {
      definition: { ...fixtures, profile: { seconds: 250, fromC: 25, toC: 25, occupants: 1, injectSensorFault: false } },
      kind: 'route', algorithms: ['column-sweep'], scenarioId: 'plugin-smoke',
    }, admin.token);
    writeFileSync(join(pluginsDirectory, 'column-sweep.json'), JSON.stringify({
      ...route, artifact: { ...route.artifact, sha256: '1'.repeat(64) },
    }));
    const old = await request<RunHistory>('/runs/' + uploaded[0].runId + '/reproduce', 201, {}, admin.token);
    assert.equal(old.definition.pipeline.route.artifact?.sha256, sha256);
    assert.equal(old.frames.at(-1)?.vacuum[0].coveragePct, uploaded[0].vacuum?.[0].coveragePct);
    const cycling = await request<RunHistory>('/runs', 201, {
      ...fixtures, pipeline: { ...fixtures.pipeline, rules: [], controller: { id: 'cycling', parameters: { period: 6 } } },
    }, admin.token);
    const base = '/runs/' + cycling.run.id + '/step';
    const first = await request<RunHistory>(base, 200, { fromSecond: 0 }, admin.token);
    const second = await request<RunHistory>(base, 200, { fromSecond: 5 }, admin.token);
    assert.equal(first.frames[0].devices.find(device => device.id === 'lamp')?.on, false);
    assert.equal(second.frames[0].devices.find(device => device.id === 'lamp')?.on, true);
  }

  const tracks = await request<Array<{ id: string; name: string }>>('/music', 200, undefined, admin.token);
  assert.deepEqual(tracks.map(track => track.name), ['sample.wav', 'sample.waw']);
  for (const track of tracks) {
    const response = await fetch(server.base + '/music/' + track.id, { headers: { Authorization: 'Bearer ' + admin.token } });
    assert.equal(response.headers.get('content-type'), 'audio/wav');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), wave);
  }
  const gpu = await request<{ errors: number } | null>('/render/vulkan/status', 200, undefined, admin.token);
  if (gpu) {
    assert.equal(gpu.errors, 0);
    const image = await fetch(server.base + '/runs/' + open.run.id + '/vulkan-preview?room=living', {
      headers: { Authorization: 'Bearer ' + admin.token },
    });
    assert.equal(image.status, 200, await image.clone().text().catch(() => ''));
    assert.equal(Buffer.from(await image.arrayBuffer()).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }

  const oldToken = admin.token;
  admin = await request<UserSession>('/auth/password', 200, { current: 'initial-dev-admin-only', password: 'changed-dev-admin-only' }, admin.token);
  await request('/auth/session', 401, undefined, oldToken);
  await request('/auth/signin', 401, { email: admin.email, password: 'initial-dev-admin-only' });

  // A new render engine is only saved; the server that is running keeps the one it started with.
  type Modes = { mode: string; selected: string };
  const recorded = await request('/render/vulkan/status', 200, undefined, admin.token);
  if (recorded) {
    assert.deepEqual(await request<Modes>('/settings/render-mode', 200, { mode: 'vulkan' }, admin.token),
      { mode: 'three_js', selected: 'vulkan' });
  }
  await server.stop();
  server = await start();
  if (recorded) {
    assert.deepEqual(await request<Modes>('/settings/render-mode', 200, undefined, admin.token),
      { mode: 'vulkan', selected: 'vulkan' });
  }
  const persisted = await request<RunHistory>('/runs/' + open.run.id, 200, undefined, admin.token);
  assert.deepEqual(persisted.frames[1], frame);
  const resumed = await request<RunHistory>('/runs/' + open.run.id + '/step', 200, { fromSecond: 5 }, admin.token);
  assert.equal(resumed.frames[0].second, 10);
  const check = openStudioDatabase(file);
  assert.equal(check.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
  assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(), []);
  check.close();
});
