
import { z } from 'zod';
import { DeviceCategory, DeviceType, PortalType } from '../types/studio';

const identifier = z.string().trim().regex(/^[\w.-]{1,100}$/);
const title = z.string().trim().min(1).max(120);
const number = z.number();
const coordinate = number.min(-500).max(500);
const percentage = number.min(0).max(100);
const temperature = number.min(-60).max(65);
const setpoint = number.min(5).max(45);
const watts = number.min(0).max(30_000);

const RoomSchema = z.object({
  id: identifier, name: title, x: coordinate, y: coordinate,
  width: number.min(2).max(30), height: number.min(2).max(30), ceilingHeight: number.min(2).max(8),
  insulationRValue: number.min(.05).max(30), targetTempC: setpoint, currentTempC: temperature,
  humidityPct: percentage, co2Ppm: number.min(0).max(20_000), occupantCount: number.int().min(0).max(50),
  airflowAch: number.default(0), thermalFluxWatts: number.default(0),
  soundInsulation: z.enum(['low', 'normal', 'high', 'studio']).optional(),
});

const vacuumSchema = z.object({
  cellMeters: number.min(.30).max(2), speedMetersPerSec: number.min(.05).max(1.5),
  batteryWh: number.min(1).max(1000), returnAtPct: number.min(2).max(95),
});

export const ProductSchema = z.object({
  id: identifier, version: identifier,
  kind: z.enum(['AC', 'BULB', 'FAN', 'HEATER', 'WINDOW', 'EXHAUST', 'VACUUM', 'SMART_SPEAKER', 'MUSIC_SYSTEM', 'WIFI_ROUTER', 'SOUND_METER']),
  watts, thermalCapacityWatts: watts.default(0), vacuum: vacuumSchema.optional(),
}).refine(model => model.kind === 'VACUUM' || model.vacuum === undefined, 'Vacuum parameters require a vacuum');
export type ProductModel = z.infer<typeof ProductSchema>;

const DeviceSchema = z.object({
  id: identifier, name: title, type: z.enum(DeviceType), category: z.enum(DeviceCategory), roomId: identifier,
  x: coordinate, y: coordinate, enabled: z.boolean(), online: z.boolean().default(true), failed: z.boolean().default(false),
  maxPowerWatts: watts, powerWatts: watts.default(0), setpoint: setpoint.optional(),
  samplingRateHz: number.min(0).max(20), noiseSigma: number.min(0).max(1000),
  measurementDelaySec: number.min(0).max(60).default(0), readingValue: number.default(0), readingUnit: z.string().max(16),
  faultInjected: z.enum(['none', 'sensor_drift', 'stuck_valve', 'packet_loss']),
  boundPluginId: identifier.optional(), model: ProductSchema.optional(),
  mode: z.enum(['auto', 'cool', 'heat', 'fan']).optional(), fan: number.min(0).max(1).optional(),
  manual: z.boolean().optional(), audio: z.enum(['play', 'pause']).optional(),
  rooms: z.array(identifier).max(24).optional(),
  algorithm: z.enum(['heuristic', 'hysteresis', 'proportional', 'row-sweep', 'nearest-cell']).optional(),
  volume: number.min(0).max(1).optional(), track: z.string().max(80).optional(), source: z.string().max(80).optional(),
});
const PortalSchema = z.object({
  id: identifier, type: z.enum(PortalType), roomId: identifier, targetRoomId: identifier.optional(),
  wall: z.enum(['north', 'south', 'east', 'west']), offsetMeters: number.min(0).max(30),
  widthMeters: number.positive().max(30), openFraction: number.min(0).max(1),
});

export const EnvironmentSchema = z.object({
  outdoorTempC: temperature, outdoorHumidityPct: percentage.default(45), solarIrradianceWm2: number.min(0).max(1500),
  ambientCo2Ppm: number.min(0).max(20_000), windSpeedMs: number.min(0).max(80),
  windDirectionDeg: number.min(0).max(360), timeOfDayHours: number.min(0).max(24),
});

export const ProfileSchema = z.object({
  seconds: number.int().min(1).max(43200), fromC: temperature, toC: temperature,
  occupants: number.int().min(0).max(50), injectSensorFault: z.boolean(),
});

const compareSchema = z.enum(['gt', 'gte', 'lt', 'lte', 'eq']);
export type Expression =
  | { op: 'and' | 'or'; items: Expression[] }
  | { op: 'test'; source: 'room'; id: string; metric: 'temperature' | 'humidity' | 'co2' | 'lux' | 'energyWh' | 'noise'; compare: z.infer<typeof compareSchema>; value: number }
  | { op: 'test'; source: 'sensor'; id: string; metric: 'value'; compare: z.infer<typeof compareSchema>; value: number }
  | { op: 'test'; source: 'device'; id: string; metric: 'on' | 'online' | 'failed'; state: boolean };

const expression: z.ZodType<Expression> = z.lazy(() => z.union([
  z.object({ op: z.enum(['and', 'or']), items: z.array(expression).min(1).max(12) }),
  z.object({
    op: z.literal('test'), source: z.literal('room'), id: identifier,
    metric: z.enum(['temperature', 'humidity', 'co2', 'lux', 'energyWh', 'noise']), compare: compareSchema, value: number,
  }),
  z.object({
    op: z.literal('test'), source: z.literal('sensor'), id: identifier,
    metric: z.literal('value'), compare: compareSchema, value: number,
  }),
  z.object({
    op: z.literal('test'), source: z.literal('device'), id: identifier,
    metric: z.enum(['on', 'online', 'failed']), state: z.boolean(),
  }),
]));

const artifact = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/), provider: z.string().regex(/^[\w.$]{1,160}$/) });
export const AlgorithmSchema = z.object({
  id: identifier,
  parameters: z.record(identifier, number).default({}),
  artifact: artifact.optional(),
});
export type AlgorithmSelection = z.infer<typeof AlgorithmSchema>;
export interface AlgorithmParamSchema {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}
export type AlgorithmOption = AlgorithmSelection & {
  label: string;
  kind: 'controller' | 'route';
  paramSchema?: AlgorithmParamSchema[];
};

const action = z.object({
  deviceId: identifier, power: z.boolean().optional(), setpoint: setpoint.optional(),
  fan: number.min(0).max(1).optional(), command: z.enum(['return_to_dock', 'play', 'pause']).optional(),
}).refine(value => Object.keys(value).length > 1, 'A command needs an action');

const stageOrder = ['sensor', 'algorithm', 'command', 'metrics'] as const;
export const PipelineSchema = z.object({
  version: z.literal(1),
  stages: z.array(z.enum(stageOrder)).min(1).max(4),
  controller: AlgorithmSchema,
  route: AlgorithmSchema,
  rules: z.array(z.object({
    id: identifier, priority: number.int().min(0).max(10_000), when: expression, actions: z.array(action).min(1).max(12),
  })).max(48),
  obstacles: z.array(z.object({
    roomId: identifier, x: number.min(0).max(30), z: number.min(0).max(30),
    width: number.positive().max(30), depth: number.positive().max(30),
  })).max(64),
}).refine(pipeline => pipeline.stages.at(-1) === 'metrics' &&
  pipeline.stages.every((stage, index) =>
    index === 0 || stageOrder.indexOf(stage) > stageOrder.indexOf(pipeline.stages[index - 1])),
  'Use ordered, distinct stages with metrics last');
export type Pipeline = z.infer<typeof PipelineSchema>;

export const DefinitionSchema = z.object({
  name: title, seed: number.int().min(-2147483648).max(2147483647),
  rooms: z.array(RoomSchema).min(1).max(24), devices: z.array(DeviceSchema).max(120), portals: z.array(PortalSchema).max(96),
  environment: EnvironmentSchema, pipeline: PipelineSchema, profile: ProfileSchema.optional(),
});

export type ExperimentDefinition = z.infer<typeof DefinitionSchema>;

export const DEFAULT_PIPELINE: Pipeline = {
  version: 1, stages: ['sensor', 'algorithm', 'command', 'metrics'],
  controller: { id: 'proportional', parameters: {} },
  route: { id: 'row-sweep', parameters: {} },
  rules: [], obstacles: [],
};

export interface Measurement {
  value: number;
  unit: string;
  valid: boolean;
  measuredAt: number;
  arrivedAt: number;
}

export interface RoomSample {
  id: string;
  temperatureC: number;
  humidityPct: number;
  co2Ppm: number;
  lux: number;
  airflowAch: number;
  energyWh: number;
  powerWatts: number;
  /** Sound level at the middle of the room. */
  noiseDb?: number;
}

export interface DeviceSample {
  id: string;
  on: boolean;
  online: boolean;
  failed: boolean;
  x: number;
  y: number;
  setpoint: number;
  powerWatts: number;
  energyWh: number;
  measurement?: Measurement;
  command?: 'play' | 'pause';
  mode?: 'cool' | 'heat' | 'fan';
  fan?: number;
  /** Level the device itself emits, one metre away; 0 when off. */
  soundDb?: number;
  /** Wi-Fi signal at the device; -100 without a working router. */
  rssiDbm?: number;
}

export interface VacuumReport {
  deviceId: string;
  coveragePct: number;
  areaM2: number;
  cleaningSeconds: number;
  energyWh: number;
  collisions: number;
  dockReturns: number;
  batteryPct: number;
  status: string;
}

export interface RunEvent {
  second: number;
  category: string;
  message: string;
}

export interface FieldSample {
  tempC: number;
  humidityPct: number;
  lux: number;
  vx: number;
  vz: number;
  noiseDb?: number;
  rssiDbm?: number;
}

export interface RoomField {
  roomId: string;
  cols: number;
  rows: number;
  cellMeters: number;
  cells: FieldSample[];
}

export interface EngineFrame {
  second: number;
  outdoorC: number;
  rooms: RoomSample[];
  devices: DeviceSample[];
  vacuum: VacuumReport[];
  totalEnergyWh: number;
  totalPowerWatts: number;
  events: RunEvent[];
  fields: RoomField[];
}

export interface RunSummary {
  id: string;
  name: string;
  createdAt: string;
  engineVersion: string;
  currentSecond: number;
  parentId: string | null;
}

export interface RunHistory {
  run: RunSummary;
  definition: ExperimentDefinition;
  frames: EngineFrame[];
}
