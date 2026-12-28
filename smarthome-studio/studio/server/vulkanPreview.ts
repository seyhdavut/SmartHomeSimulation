import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { delimiter, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { EngineFrame, ExperimentDefinition } from '../src/domain/experiment';
import type { FloorMode } from '../src/domain/space';
import { ApiError } from './errors';

/** Scene message for the Java RenderWorker (smarthome.render.HouseBuilder.Input). */
export interface RenderScene {
  key: string;
  json: string;
}

export interface FrameView {
  width: number;
  height: number;
  yaw: number;
  pitch: number;
  zoom: number;
  room?: string;
  selected?: string;
  heatmap: boolean;
  airflow: boolean;
  floor?: FloorMode;
  waves?: boolean;
}

interface Checkpoint {
  world: unknown;
  vacuums?: Record<string, { status: string }>;
  audioCommands?: Record<string, string>;
}

const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east' } as const;

/** Joins the engine checkpoint with the blueprint facts needed to draw it. */
export function renderScene(runId: string, definition: ExperimentDefinition, checkpoint: unknown,
  frame?: EngineFrame): RenderScene {
  const samples = new Map(frame?.devices.map(device => [device.id, device]));
  const { world, vacuums = {}, audioCommands = {} } = checkpoint as Checkpoint;
  const rooms = new Map(definition.rooms.map(room => [room.id, room]));
  const portals = definition.portals.flatMap(portal => {
    const room = rooms.get(portal.roomId)!;
    const other = portal.targetRoomId ? rooms.get(portal.targetRoomId) : undefined;
    if (!other) return [portal];
    // An opening between two rooms also has to be cut out of the neighbour's wall.
    const shift = portal.wall === 'north' || portal.wall === 'south' ? room.x - other.x : room.y - other.y;
    return [portal, {
      ...portal, type: portal.type === 'door' ? 'opening' : portal.type, roomId: other.id, targetRoomId: room.id, wall: OPPOSITE[portal.wall],
      offsetMeters: Math.max(0, portal.offsetMeters + shift),
    }];
  });
  const json = JSON.stringify({
    snapshot: world,
    offsets: Object.fromEntries(definition.rooms.map(room => [room.id, [room.x, room.y]])),
    devices: Object.fromEntries(definition.devices.map(device => {
      const room = rooms.get(device.roomId)!;
      return [device.id, {
        type: device.type, dockX: device.x - room.x, dockZ: device.y - room.y,
        status: vacuums[device.id]?.status ?? null, playing: audioCommands[device.id] === 'play',
        soundDb: samples.get(device.id)?.soundDb ?? 0,
      }];
    })),
    portals,
    signals: Object.fromEntries((frame?.fields ?? []).map(field => [field.roomId, {
      cols: field.cols, rows: field.rows,
      noise: field.cells.map(cell => cell.noiseDb ?? 0), rssi: field.cells.map(cell => cell.rssiDbm ?? -100),
    }])),
    obstacles: definition.pipeline.obstacles,
  });
  return { key: runId + '@' + createHash('sha1').update(json).digest('hex'), json };
}

interface Job {
  scene: RenderScene;
  request: Record<string, unknown>;
  accept: (payload: { type: number; bytes: Buffer }) => void;
  reject: (error: Error) => void;
}

const FRAME_LIMIT = 8_000_000;
const CACHED_SCENES = 6;

/** One long-lived Java renderer shared by all viewers; requests are served one at a time. */
export class VulkanPreview {
  private worker: ChildProcessWithoutNullStreams | undefined;
  private readonly queue: Job[] = [];
  private current: (Job & { timer: ReturnType<typeof setTimeout> }) | undefined;
  private sentScenes: string[] = [];
  private buffered: Buffer[] = [];
  private bufferedBytes = 0;
  private closed = false;

  constructor(private readonly motor: string) {}

  /** PNG still of one room, kept for scripts and tests. */
  async render(snapshot: unknown, room: string): Promise<Buffer> {
    const json = JSON.stringify({ snapshot });
    const scene = { key: 'still@' + createHash('sha1').update(json).digest('hex'), json };
    return this.frame(scene, {
      width: 640, height: 360, yaw: .6, pitch: .75, zoom: 1, room, heatmap: true, airflow: true,
      floor: 'temp', waves: true,
    }, 'png');
  }

  async frame(scene: RenderScene, view: FrameView, format: 'jpeg' | 'png' = 'jpeg'): Promise<Buffer> {
    const { type, bytes } = await this.send(scene, { type: 'frame', format, ...view });
    if (type === 3) throw new ApiError(502, 'Native Vulkan rendering failed. See the server log.');
    return bytes;
  }

  async pick(scene: RenderScene, view: FrameView, u: number, v: number): Promise<string | null> {
    const { bytes } = await this.send(scene, { type: 'pick', ...view, u, v });
    const answer = JSON.parse(bytes.toString('utf8')) as { deviceId?: string; error?: string };
    if (answer.error) throw new ApiError(502, 'Native Vulkan picking failed. See the server log.');
    return answer.deviceId ?? null;
  }

  close() {
    this.closed = true;
    this.fail(new ApiError(503, 'The native Vulkan renderer is shutting down.'));
    for (const job of this.queue.splice(0)) job.reject(new ApiError(503, 'The native Vulkan renderer is shutting down.'));
  }

  private send(scene: RenderScene, request: Record<string, unknown>) {
    if (this.closed) throw new ApiError(503, 'The native Vulkan renderer is shutting down.');
    if (this.queue.length >= 12) throw new ApiError(503, 'The native Vulkan renderer is busy.');
    return new Promise<{ type: number; bytes: Buffer }>((accept, reject) => {
      this.queue.push({ scene, request, accept, reject });
      this.next();
    });
  }

  private next() {
    if (this.current || !this.queue.length) return;
    const job = this.queue.shift()!;
    // A slow first frame includes JVM and Vulkan start-up.
    const timer = setTimeout(() => this.fail(new ApiError(504, 'Native Vulkan rendering timed out.')), 20_000);
    this.current = { ...job, timer };
    try {
      const worker = this.worker ?? this.start();
      const { key, json } = job.scene;
      const known = this.sentScenes.indexOf(key);
      if (known >= 0) this.sentScenes.splice(known, 1);
      else worker.stdin.write('{"type":"scene","key":' + JSON.stringify(key) + ',"scene":' + json + '}\n');
      // Mirrors the least-recently-used cache in the Java worker.
      this.sentScenes.push(key);
      if (this.sentScenes.length > CACHED_SCENES) this.sentScenes.shift();
      worker.stdin.write(JSON.stringify({ ...job.request, key, time: performance.now() / 1000 }) + '\n');
    } catch {
      this.fail(new ApiError(503, 'Native Vulkan renderer could not start.'));
    }
  }

  private start() {
    const javaHome = process.env.STUDIO_JAVA_HOME || process.env.JAVA_HOME;
    const java = javaHome ? join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
    const cp = [join(this.motor, 'build', 'web', 'classes'), join(this.motor, 'lib', '*')].join(delimiter);
    const shader = join(this.motor, 'build', 'shaders', 'house.comp.spv');
    const sdk = process.env.VULKAN_SDK;
    const validate = process.env.STUDIO_VULKAN_VALIDATION === '1';
    const worker = spawn(java, ['-Xmx384m', '--enable-native-access=ALL-UNNAMED', '-Djava.awt.headless=true',
      '-Dsmarthome.validation=' + validate, '-Dorg.lwjgl.system.stackSize=512', '-Dsmarthome.shader=' + shader,
      '-cp', cp, 'smarthome.render.RenderWorker'], {
      windowsHide: true,
      env: {
        ...process.env,
        ...(!process.env.VK_LAYER_PATH && sdk ? { VK_LAYER_PATH: join(sdk, process.platform === 'win32' ? 'Bin' : 'bin') } : {}),
      },
    });
    this.worker = worker;
    this.sentScenes = [];
    this.buffered = [];
    this.bufferedBytes = 0;
    const exited = () => {
      if (this.worker === worker) this.fail(new ApiError(502, 'Native Vulkan rendering failed. See the server log.'));
    };
    worker.on('error', exited).on('exit', exited);
    worker.stdin.on('error', exited);
    worker.stderr.on('data', (part: Buffer) => process.stderr.write(part));
    worker.stdout.on('data', (part: Buffer) => { if (this.worker === worker) this.receive(part); });
    // An idle renderer must not keep the server alive; it also exits when its stdin closes.
    worker.unref();
    for (const pipe of [worker.stdin, worker.stdout, worker.stderr]) (pipe as unknown as { unref(): void }).unref();
    return worker;
  }

  /** Frames are [u32 length][u8 type][payload]. */
  private receive(part: Buffer) {
    this.buffered.push(part);
    this.bufferedBytes += part.length;
    if (this.bufferedBytes < 5) return;
    if (this.buffered[0].length < 4) this.buffered = [Buffer.concat(this.buffered)];
    const length = this.buffered[0].readUInt32BE(0);
    if (!this.current || length < 1 || length > FRAME_LIMIT) {
      this.fail(new ApiError(502, 'Invalid response from the Vulkan renderer.'));
      return;
    }
    if (this.bufferedBytes < 4 + length) return;
    const all = Buffer.concat(this.buffered);
    const rest = all.subarray(4 + length);
    this.buffered = rest.length ? [rest] : [];
    this.bufferedBytes = rest.length;
    const job = this.current;
    this.current = undefined;
    clearTimeout(job.timer);
    job.accept({ type: all[4], bytes: all.subarray(5, 4 + length) });
    this.next();
  }

  /** Drops the worker; the next request starts a fresh one. */
  private fail(error: Error) {
    const worker = this.worker;
    this.worker = undefined;
    worker?.kill();
    const job = this.current;
    this.current = undefined;
    if (job) {
      clearTimeout(job.timer);
      job.reject(error);
    }
    if (!this.closed) setImmediate(() => this.next());
  }
}
