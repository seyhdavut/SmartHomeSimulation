import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { SEED_DEVICES, SEED_ENVIRONMENT, SEED_PORTALS, SEED_ROOMS } from '../src/data/seedProject';
import { DEFAULT_PIPELINE } from '../src/domain/experiment';
import { definition } from '../src/domain/scene';
import { DeviceType } from '../src/types/studio';
import { JavaEngine } from './javaEngine';
// @ts-ignore: plain JavaScript build helper
import { motor } from '../../scripts/java-tools.mjs';

test('the vacuum leaves its room only through an open door, and only into selected rooms', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'vacuum-'));
  const engine = new JavaEngine(motor, dir);
  t.after(() => { engine.close(); rmSync(dir, { recursive: true, force: true }); });

  const vacuum = { ...SEED_DEVICES[0], id: 'vac', name: 'Vacuum', type: DeviceType.ROBOT_VACUUM, model: undefined,
    roomId: 'room-living', x: 4, y: 4, maxPowerWatts: 18, enabled: true };
  const inRoom = (roomId: string, point: { x: number; y: number }) => {
    const room = SEED_ROOMS.find(item => item.id === roomId)!;
    return point.x > room.x && point.x < room.x + room.width && point.y > room.y && point.y < room.y + room.height;
  };
  const visit = async (rooms: string[], portals = SEED_PORTALS) => {
    const input = definition({ name: 'vacuum', seed: 1, rooms: SEED_ROOMS, devices: [{ ...vacuum, rooms }], portals,
      environment: SEED_ENVIRONMENT, pipeline: DEFAULT_PIPELINE });
    const step = await engine.advance(input, 1800, 10);
    return step.frames.map(frame => frame.devices[0]);
  };

  const home = await visit([]);
  assert.ok(home.every(point => inRoom('room-living', point)), 'stays home when no other room is selected');

  const both = await visit(['room-kitchen']);
  assert.ok(both.some(point => inRoom('room-kitchen', point)), 'reaches the kitchen through the door');
  assert.ok(both.every(point => inRoom('room-living', point) || inRoom('room-kitchen', point)));

  const shut = await visit(['room-kitchen'], SEED_PORTALS.map(portal => ({ ...portal, openFraction: 0 })));
  assert.ok(shut.every(point => inRoom('room-living', point)), 'a closed door blocks the way');
});
