import { mirrorSystems } from './audioLink';

import type { EnvironmentConfig, ExecutionTraceEntry, Room, TelemetryPoint, VirtualDevice, WallPortal } from '../types/studio';
import { DefinitionSchema, type EngineFrame, type ExperimentDefinition, type Pipeline } from './experiment';

export interface Scene {
  name: string;
  seed: number;
  rooms: Room[];
  devices: VirtualDevice[];
  portals: WallPortal[];
  environment: EnvironmentConfig;
  pipeline: Pipeline;
}

export function definition(scene: Scene, profile?: ExperimentDefinition['profile']): ExperimentDefinition {
  return DefinitionSchema.parse({ ...scene, profile });
}

export function sceneFromDefinition(input: ExperimentDefinition): Scene {
  return {
    name: input.name, seed: input.seed, rooms: input.rooms, devices: input.devices, portals: input.portals,
    environment: input.environment, pipeline: input.pipeline,
  };
}

// Arayuzde gosterilen degerler icin; motorun hesaplari ve kayitli veriler degismez.
const round = (value: number, digits = 2) => Number(value.toFixed(digits));

export function applyFrame(scene: Scene, frame: EngineFrame): Scene {
  const rooms = new Map(frame.rooms.map(room => [room.id, room]));
  const devices = new Map(frame.devices.map(device => [device.id, device]));
  const fields = new Map(frame.fields.map(field => [field.roomId, field]));
  return {
    ...scene,
    rooms: scene.rooms.map(room => {
      const sample = rooms.get(room.id);
      return sample ? { ...room, currentTempC: sample.temperatureC, humidityPct: sample.humidityPct,
        co2Ppm: round(sample.co2Ppm, 0), airflowAch: sample.airflowAch, noiseDb: sample.noiseDb, field: fields.get(room.id) } : room;
    }),
    devices: mirrorSystems(scene.devices.map(device => {
      const sample = devices.get(device.id);
      const moving = device.type === 'robot_vacuum' || device.model?.kind === 'VACUUM';
      return sample ? { ...device, ...(moving ? { live: { x: sample.x, y: sample.y } } : { x: sample.x, y: sample.y }),
        activeMode: sample.mode, activeFan: sample.fan, enabled: sample.on, online: sample.online,
        powerWatts: sample.powerWatts, setpoint: sample.setpoint, measurement: sample.measurement,
        readingValue: round(sample.measurement?.value ?? 0), readingUnit: sample.measurement?.unit ?? device.readingUnit,
        audioCommand: sample.command, soundDb: sample.soundDb, rssiDbm: sample.rssiDbm } : device;
    })),
  };
}

export function telemetry(scene: Scene, frame: EngineFrame): TelemetryPoint {
  const count = Math.max(1, frame.rooms.length);
  const volumes = new Map(scene.rooms.map(room => [room.id, room.width * room.height * room.ceilingHeight]));
  return {
    tick: Math.ceil(frame.second / 5),
    simTimeSec: frame.second,
    avgIndoorTempC: frame.rooms.reduce((sum, room) => sum + room.temperatureC, 0) / count,
    targetTempC: scene.rooms.reduce((sum, room) => sum + room.targetTempC, 0) / count,
    outdoorTempC: frame.outdoorC,
    totalPowerKw: frame.totalPowerWatts / 1000,
    avgCo2Ppm: round(frame.rooms.reduce((sum, room) => sum + room.co2Ppm, 0) / count, 0),
    airflowCfm: round(frame.rooms.reduce((sum, room) => sum + room.airflowAch * (volumes.get(room.id) ?? 0) / 60 * 35.3147, 0), 1),
  };
}

export function traces(frames: EngineFrame[]): ExecutionTraceEntry[] {
  return frames.flatMap(frame => frame.events.map((event, index): ExecutionTraceEntry => ({
    id: frame.second + '-' + index,
    tick: Math.ceil(event.second / 5),
    simTimeLabel: event.second + ' s',
    pluginClass: event.category,
    roomName: '',
    action: event.message.replace(/-?\d+\.\d{3,}/g, number => String(round(Number(number)))),
    execTimeUs: 0,
    severity: event.category === 'ERROR' ? 'fault' : 'info',
  }))).reverse();
}
