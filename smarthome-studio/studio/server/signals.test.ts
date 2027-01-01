import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { SEED_DEVICES, SEED_ENVIRONMENT, SEED_PORTALS, SEED_ROOMS } from '../src/data/seedProject';
import { mirrorSystems, patchDevices } from '../src/domain/audioLink';
import { DEFAULT_PIPELINE } from '../src/domain/experiment';
import { definition } from '../src/domain/scene';
import { DeviceCategory, DeviceType, type VirtualDevice } from '../src/types/studio';
import { JavaEngine } from './javaEngine';
// @ts-ignore: plain JavaScript build helper
import { motor } from '../../scripts/java-tools.mjs';

test('sound and Wi-Fi fade with distance and walls, and follow the source settings', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'signals-'));
  const engine = new JavaEngine(motor, dir);
  t.after(() => { engine.close(); rmSync(dir, { recursive: true, force: true }); });

  const base: VirtualDevice = { ...SEED_DEVICES[0], model: undefined, setpoint: undefined, enabled: true,
    maxPowerWatts: 12, samplingRateHz: 1, noiseSigma: 0 };
  const router = { ...base, id: 'router', type: DeviceType.WIFI_ROUTER, roomId: 'room-living', x: 2, y: 2 };
  const meter = (id: string, roomId: string, x: number, y: number) => ({ ...base, id, roomId, x, y,
    type: DeviceType.SOUND_METER, category: DeviceCategory.SENSOR });
  const speaker = { ...base, id: 'speaker', type: DeviceType.MUSIC_SYSTEM, roomId: 'room-living', x: 3, y: 2,
    audio: 'play' as const };

  const run = async (volume: number, withRouter = true) => {
    const devices = [meter('near', 'room-living', 3.5, 2), meter('far', 'room-bedroom', 3, 12),
      { ...speaker, volume }, ...(withRouter ? [router] : [])];
    const input = definition({ name: 'signals', seed: 1, rooms: SEED_ROOMS, devices, portals: SEED_PORTALS,
      environment: SEED_ENVIRONMENT, pipeline: DEFAULT_PIPELINE });
    const frame = (await engine.advance(input, 5, 5)).frames.at(-1)!;
    return { frame, of: (id: string) => frame.devices.find(device => device.id === id)! };
  };

  const loud = await run(1);
  const quiet = await run(.1);
  assert.ok(loud.of('near').measurement!.value > loud.of('far').measurement!.value + 20, 'walls and distance muffle');
  assert.ok(loud.of('near').measurement!.value > quiet.of('near').measurement!.value + 20, 'volume changes the level');
  assert.equal(loud.of('near').measurement!.unit, 'dB');
  assert.ok(loud.of('near').rssiDbm! > loud.of('far').rssiDbm! + 15, 'Wi-Fi weakens behind walls');
  assert.equal((await run(1, false)).of('near').rssiDbm, -100);
  assert.ok(loud.frame.fields.every(field => field.cells.every(cell => cell.noiseDb! >= 28 && cell.rssiDbm! >= -100)));
});

test('a speaker plays when its music system does, unless unlinked', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'speakers-'));
  const engine = new JavaEngine(motor, dir);
  t.after(() => { engine.close(); rmSync(dir, { recursive: true, force: true }); });

  const base: VirtualDevice = { ...SEED_DEVICES[0], model: undefined, setpoint: undefined, enabled: true, maxPowerWatts: 12 };
  const system = { ...base, id: 'system', type: DeviceType.MUSIC_SYSTEM, roomId: 'room-living', x: 3, y: 2 };
  const speaker = { ...base, id: 'speaker', type: DeviceType.SMART_SPEAKER, roomId: 'room-bedroom', x: 3, y: 12 };
  const speakerState = async (audio: 'play' | 'pause', source?: string) => {
    const input = definition({ name: 'speakers', seed: 1, rooms: SEED_ROOMS, devices: [{ ...system, audio }, { ...speaker, source }],
      portals: SEED_PORTALS, environment: SEED_ENVIRONMENT, pipeline: DEFAULT_PIPELINE });
    return (await engine.advance(input, 5, 5)).frames.at(-1)!.devices[1];
  };

  assert.equal((await speakerState('play')).command, 'play');
  assert.ok((await speakerState('play')).soundDb! > (await speakerState('pause')).soundDb! + 20);
  assert.notEqual((await speakerState('play', 'none')).command, 'play');
  // Without any music system there is nothing to output, whatever the speaker was told.
  const alone = definition({ name: 'alone', seed: 1, rooms: SEED_ROOMS, devices: [{ ...speaker, audio: 'play' as const }],
    portals: SEED_PORTALS, environment: SEED_ENVIRONMENT, pipeline: DEFAULT_PIPELINE });
  assert.equal((await engine.advance(alone, 1, 1)).frames.at(-1)!.devices[0].command, 'pause');
});

test('a running speaker resumes after going offline, and so does its music system', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'offline-'));
  const engine = new JavaEngine(motor, dir);
  t.after(() => { engine.close(); rmSync(dir, { recursive: true, force: true }); });

  const base: VirtualDevice = { ...SEED_DEVICES[0], model: undefined, setpoint: undefined, enabled: true, maxPowerWatts: 12 };
  const system = { ...base, id: 'system', type: DeviceType.MUSIC_SYSTEM, roomId: 'room-living', x: 3, y: 2, audio: 'play' as const };
  const speaker = { ...base, id: 'speaker', type: DeviceType.SMART_SPEAKER, roomId: 'room-living', x: 4, y: 2 };
  const build = (off?: string) => definition({ name: 'offline', seed: 1, rooms: SEED_ROOMS,
    devices: mirrorSystems([system, speaker].map(device => ({ ...device, online: device.id !== off }))),
    portals: SEED_PORTALS, environment: SEED_ENVIRONMENT, pipeline: DEFAULT_PIPELINE });

  let current = build();
  let checkpoint = (await engine.advance(current, 3, 1)).checkpoint;
  // [changed device, online flags, speaker command] after each live edit and one more second.
  for (const [off, online, command] of [['speaker', [true, false], 'play'], [undefined, [true, true], 'play'],
    ['system', [false, true], 'pause'], [undefined, [true, true], 'play']] as const) {
    const next = build(off);
    checkpoint = (await engine.patch(current, next, checkpoint)).checkpoint;
    current = next;
    const step = await engine.advance(current, 1, 1, checkpoint);
    checkpoint = step.checkpoint;
    const devices = step.frames.at(-1)!.devices;
    assert.deepEqual(devices.map(device => device.online), online, 'online flag with ' + off + ' offline');
    assert.equal(devices[1].command, command, 'speaker command with ' + off + ' offline');
  }
});

test("a room's sound insulation muffles what comes through its walls", async t => {
  const dir = mkdtempSync(join(tmpdir(), 'insulation-'));
  const engine = new JavaEngine(motor, dir);
  t.after(() => { engine.close(); rmSync(dir, { recursive: true, force: true }); });

  const base: VirtualDevice = { ...SEED_DEVICES[0], model: undefined, setpoint: undefined, enabled: true,
    maxPowerWatts: 12, samplingRateHz: 1, noiseSigma: 0 };
  const speaker = { ...base, id: 'speaker', type: DeviceType.MUSIC_SYSTEM, roomId: 'room-living', x: 3, y: 2,
    audio: 'play' as const, volume: 1 };
  const meter = { ...base, id: 'meter', roomId: 'room-hall', x: 3, y: 7,
    type: DeviceType.SOUND_METER, category: DeviceCategory.SENSOR };
  const measure = async (soundInsulation: 'low' | 'normal' | 'studio') => {
    const rooms = SEED_ROOMS.map(room => room.id === 'room-hall' ? { ...room, soundInsulation } : room);
    const input = definition({ name: 'insulation', seed: 1, rooms, devices: [speaker, meter], portals: [],
      environment: SEED_ENVIRONMENT, pipeline: DEFAULT_PIPELINE });
    return (await engine.advance(input, 5, 5)).frames.at(-1)!.devices[1].measurement!.value;
  };

  const low = await measure('low'), normal = await measure('normal'), studio = await measure('studio');
  assert.ok(low > normal + 3 && normal > studio + 5, [low, normal, studio].join(' '));
});

test('a speaker has no controls of its own: it mirrors the music system', () => {
  const base: VirtualDevice = { ...SEED_DEVICES[0], model: undefined, enabled: true, online: true };
  const system = { ...base, id: 'system', type: DeviceType.MUSIC_SYSTEM };
  const speaker = { ...base, id: 'speaker', type: DeviceType.SMART_SPEAKER };
  const playing = (devices: VirtualDevice[]) => devices.find(device => device.id === 'speaker')!.audioCommand;

  let devices = patchDevices([system, speaker], 'speaker', { audio: 'play', audioCommand: 'play' });
  assert.equal(playing(devices), 'pause', 'the speaker cannot start the music');
  devices = patchDevices(devices, 'system', { audio: 'play', audioCommand: 'play', track: 'a.wav' });
  assert.equal(playing(devices), 'play');
  assert.equal(devices[1].track, 'a.wav');
  assert.equal(playing(patchDevices(devices, 'system', { online: false })), 'pause');
  assert.equal(playing(patchDevices(devices, 'speaker', { source: 'none' })), 'pause');
});
