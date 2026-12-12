
import { DefinitionSchema, type ExperimentDefinition, type Expression } from '../src/domain/experiment';
import { DeviceCategory, DeviceType } from '../src/types/studio';
import { ApiError } from './errors';

function checkDepth(raw: unknown) {
  const pending: Array<[unknown, number]> = [[raw, 0]];
  let visited = 0;
  while (pending.length) {
    const [node, depth] = pending.pop()!;
    if (depth > 26 || ++visited > 30_000) throw new ApiError(400, 'Experiment is too deeply nested or too large.');
    if (node && typeof node === 'object') {
      for (const child of Object.values(node)) pending.push([child, depth + 1]);
    }
  }
}

export function parseDefinition(raw: unknown): ExperimentDefinition {
  checkDepth(raw);
  const result = DefinitionSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(400, (issue.path.join('.') || 'experiment') + ': ' + issue.message);
  }
  const world = result.data;
  const roomById = new Map(world.rooms.map(room => [room.id, room]));
  const deviceById = new Map(world.devices.map(device => [device.id, device]));
  if (roomById.size !== world.rooms.length || deviceById.size !== world.devices.length ||
      new Set(world.portals.map(portal => portal.id)).size !== world.portals.length ||
      new Set(world.pipeline.rules.map(rule => rule.id)).size !== world.pipeline.rules.length) {
    throw new ApiError(400, 'Room, device, portal and rule IDs must be unique within their categories.');
  }

  for (const device of world.devices) {
    const room = roomById.get(device.roomId);
    if (!room || device.x < room.x || device.x > room.x + room.width ||
        device.y < room.y || device.y > room.y + room.height) {
      throw new ApiError(400, 'Device must be inside its assigned room: ' + device.id);
    }
    if (device.model && device.category !== DeviceCategory.ACTUATOR) {
      throw new ApiError(400, 'Product overrides are available for actuator devices.');
    }
  }

  for (const portal of world.portals) {
    if (!roomById.has(portal.roomId) ||
        (portal.targetRoomId && (!roomById.has(portal.targetRoomId) || portal.targetRoomId === portal.roomId))) {
      throw new ApiError(400, 'Portal references an invalid room: ' + portal.id);
    }
  }

  for (const obstacle of world.pipeline.obstacles) {
    const room = roomById.get(obstacle.roomId);
    if (!room || obstacle.x + obstacle.width > room.width || obstacle.z + obstacle.depth > room.height) {
      throw new ApiError(400, 'An obstacle must fit inside its room.');
    }
  }

  const checkExpression = (item: Expression): void => {
    if (item.op !== 'test') {
      item.items.forEach(checkExpression);
      return;
    }
    if (item.source === 'room' && !roomById.has(item.id) ||
        item.source === 'device' && !deviceById.has(item.id) ||
        item.source === 'sensor' && deviceById.get(item.id)?.category !== DeviceCategory.SENSOR) {
      throw new ApiError(400, 'Invalid condition reference: ' + item.id);
    }
  };

  for (const rule of world.pipeline.rules) {
    checkExpression(rule.when);
    for (const action of rule.actions) {
      const target = deviceById.get(action.deviceId);
      if (!target) throw new ApiError(400, 'Unknown rule target: ' + action.deviceId);
      if (action.command === 'return_to_dock' &&
          (target.model ? target.model.kind !== 'VACUUM' : target.type !== DeviceType.ROBOT_VACUUM)) {
        throw new ApiError(400, 'Return to dock requires a vacuum.');
      }
      if (action.command === 'play' || action.command === 'pause') {
        const audio = target.model ? ['SMART_SPEAKER', 'MUSIC_SYSTEM'].includes(target.model.kind)
          : target.type === DeviceType.SMART_SPEAKER || target.type === DeviceType.MUSIC_SYSTEM;
        if (!audio) throw new ApiError(400, 'Play and pause require an audio device.');
      }
    }
  }
  return world;
}
