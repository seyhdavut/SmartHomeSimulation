import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { SEED_DEVICES, SEED_ENVIRONMENT, SEED_PORTALS, SEED_ROOMS } from '../src/data/seedProject';
import { DEFAULT_PIPELINE } from '../src/domain/experiment';
import { definition } from '../src/domain/scene';
import { DeviceType, type VirtualDevice } from '../src/types/studio';
import { JavaEngine } from './javaEngine';
// @ts-ignore: plain JavaScript build helper
import { motor } from '../../scripts/java-tools.mjs';

test('a device that picks its own algorithm behaves differently from the general setting', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'algorithms-'));
  const engine = new JavaEngine(motor, dir);
  t.after(() => { engine.close(); rmSync(dir, { recursive: true, force: true }); });

  const run = async (device: VirtualDevice) => {
    const input = definition({ name: 'algorithms', seed: 1, rooms: SEED_ROOMS, devices: [device],
      portals: SEED_PORTALS, environment: SEED_ENVIRONMENT, pipeline: DEFAULT_PIPELINE });
    return (await engine.advance(input, 900, 30)).frames.map(frame => frame.devices[0]);
  };
  const base = { ...SEED_DEVICES[0], model: undefined, roomId: 'room-living', x: 4, y: 4, enabled: true, manual: false };
  const heater = { ...base, type: DeviceType.RADIANT_HEATER, setpoint: 26 };
  // Close to the target the methods pick different fan levels; far from it they all run flat out.
  const near = { ...heater, setpoint: 21.5 };
  assert.notDeepEqual(await run({ ...near, algorithm: 'heuristic' }), await run(near), 'heater follows the heuristic');
  assert.ok((await run({ ...heater, algorithm: 'heuristic' })).some(sample => sample.fan === 1), 'full power when far away');

  const vacuum = { ...base, type: DeviceType.ROBOT_VACUUM, maxPowerWatts: 18 };
  const path = async (algorithm?: VirtualDevice['algorithm']) =>
    (await run({ ...vacuum, algorithm })).map(sample => [sample.x, sample.y]);
  assert.notDeepEqual(await path('heuristic'), await path(), 'vacuum follows the heuristic');
  assert.notDeepEqual(await path('nearest-cell'), await path('row-sweep'));
});
