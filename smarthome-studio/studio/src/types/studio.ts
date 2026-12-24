import type { Measurement, ProductModel, RoomField, VacuumReport } from '../domain/experiment';

export enum StudioModule {
  BLUEPRINT = 'blueprint',
  DEVICES = 'devices',
  AUTOMATION = 'automation',
  PHYSICS = 'physics',
  BENCHMARKS = 'benchmarks',
}

export enum DeviceCategory {
  ACTUATOR = 'actuator',
  SENSOR = 'sensor',
}

export enum DeviceType {
  HVAC_HEAT_PUMP = 'hvac_heat_pump',
  RADIANT_HEATER = 'radiant_heater',
  MOTORIZED_VENT = 'motorized_vent',
  EXHAUST_FAN = 'exhaust_fan',
  SMART_WINDOW = 'smart_window',
  LED_ARRAY = 'led_array',
  THERMISTOR = 'thermistor',
  AIRFLOW_PROBE = 'airflow_probe',
  CO2_SENSOR = 'co2_sensor',
  HYGROMETER = 'hygrometer',
  OCCUPANCY_RADAR = 'occupancy_radar',
  POWER_METER = 'power_meter',
  LUX_SENSOR = 'lux_sensor',
  ROBOT_VACUUM = 'robot_vacuum',
  SMART_SPEAKER = 'smart_speaker',
  MUSIC_SYSTEM = 'music_system',
  WIFI_ROUTER = 'wifi_router',
  SOUND_METER = 'sound_meter',
}

export enum PortalType {
  DOOR = 'door',
  WINDOW = 'window',
  VENT = 'vent',
}

export type BlueprintTool = 'select' | 'draw-room' | 'place-door' | 'place-window' | 'place-vent' | 'place-device';

export interface Room {
  id: string;
  name: string;
  x: number; // meters from origin
  y: number; // meters from origin
  width: number; // meters
  height: number; // meters
  ceilingHeight: number; // meters
  insulationRValue: number; // m²·K/W
  /** How much the room's walls muffle sound; unset means normal. */
  soundInsulation?: 'low' | 'normal' | 'high' | 'studio';
  targetTempC: number;
  currentTempC: number;
  humidityPct: number;
  co2Ppm: number;
  airflowAch: number; // air changes per hour
  occupantCount: number;
  thermalFluxWatts: number;
  /** Per-cell temperature/humidity/lux/airflow grid computed by the Java engine; absent until the first frame arrives. */
  field?: RoomField;
  /** Latest engine sample of the sound level in the middle of the room. */
  noiseDb?: number;
}

export interface WallPortal {
  id: string;
  type: PortalType;
  roomId: string;
  targetRoomId?: string; // undefined means exterior wall
  wall: 'north' | 'south' | 'east' | 'west';
  offsetMeters: number; // along the wall
  widthMeters: number;
  openFraction: number; // 0 = closed, 1 = fully open
}

export interface VirtualDevice {
  id: string;
  name: string;
  type: DeviceType;
  category: DeviceCategory;
  roomId: string;
  x: number; // meters (world coords)
  y: number; // meters (world coords)
  enabled: boolean;
  online?: boolean;
  failed?: boolean;
  measurementDelaySec?: number;
  measurement?: Measurement;
  model?: ProductModel;
  audioCommand?: 'play' | 'pause';
  /** Requested climate mode; unset behaves as 'auto'. */
  mode?: 'auto' | 'cool' | 'heat' | 'fan';
  /** Fan speed 0..1 requested by the user. */
  fan?: number;
  /** When true the built-in controller leaves this device alone. */
  manual?: boolean;
  /** Extra rooms a robot vacuum may drive into through open doors, in cleaning order. */
  rooms?: string[];
  /** This device's own algorithm; unset follows the simulation-wide choice in the pipeline. */
  algorithm?: 'heuristic' | 'hysteresis' | 'proportional' | 'row-sweep' | 'nearest-cell';
  /** Playback volume 0–1 and chosen track for smart speakers and music systems. */
  volume?: number;
  track?: string;
  /** Music system a speaker follows; unset means the first one, 'none' means it plays on its own. */
  source?: string;
  /** Latest engine sample: own sound level and Wi-Fi strength where it stands. */
  soundDb?: number;
  rssiDbm?: number;
  /** Manual play/pause for smart speakers and music systems. */
  audio?: 'play' | 'pause';
  /** Latest engine position of a moving device (robot vacuum). x/y above stay the dock. */
  live?: { x: number; y: number };
  /** Mode and fan speed the engine is actually running. */
  activeMode?: 'cool' | 'heat' | 'fan';
  activeFan?: number;
  powerWatts: number;
  maxPowerWatts: number;
  setpoint?: number;
  readingValue: number;
  readingUnit: string;
  samplingRateHz: number;
  noiseSigma: number;
  faultInjected: 'none' | 'sensor_drift' | 'stuck_valve' | 'packet_loss';
  boundPluginId?: string;
}

export interface PluginParam {
  key: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
}

export interface JavaPlugin {
  id: string;
  className: string;
  fileName: string;
  packageName: string;
  description: string;
  targetDeviceTypes: DeviceType[];
  enabled: boolean;
  sourceCode: string;
  params: PluginParam[];
  lastCompiledAt: string | null;
  compileStatus: 'compiled' | 'dirty' | 'error';
  compileMessage: string;
  avgExecTimeUs: number;
}

export interface EnvironmentConfig {
  outdoorTempC: number;
  windSpeedMs: number;
  windDirectionDeg: number;
  solarIrradianceWm2: number;
  timeOfDayHours: number; // 0 - 24
  ambientCo2Ppm: number;
  outdoorHumidityPct?: number;
}

export type RenderViewMode = 'three_3d' | 'vulkan_pipeline' | 'physics_2d';

export type ThreeCameraPreset = 'isometric' | 'top_down' | 'interior' | 'cutaway';

export interface VulkanRenderConfig {
  resolution: '1280x720' | '1920x1080' | '2560x1440';
  voxelGridResolutionCm: 10 | 25 | 50;
  thermalHeatmapPass: boolean;
  airflowVectorPass: boolean;
  co2DispersionPass: boolean;
  humidityFieldPass: boolean;
  lightFieldPass: boolean;
  wallOcclusionCulling: boolean;
  presentMode: 'FIFO' | 'MAILBOX' | 'IMMEDIATE';
  colorFormat: 'VK_FORMAT_R16G16B16A16_SFLOAT' | 'VK_FORMAT_B8G8R8A8_SRGB';
  asyncComputeQueue: boolean;
  validationLayers: boolean;
}

export interface VulkanPipelineStage {
  id: string;
  order: number;
  name: string;
  queueFamily: 'TRANSFER' | 'COMPUTE' | 'GRAPHICS';
  vulkanEntry: string;
  shaderFile: string;
  workgroupSize: string;
  execTimeUs: number;
  vramMb: number;
  enabled: boolean;
  descriptorSets: string[];
  description: string;
  glslSnippet: string;
}

export interface VulkanPipelineProfile {
  stages: VulkanPipelineStage[];
  totalFrameTimeUs: number;
  vramEstimateMb: number;
  voxelCount: number;
  swapchainExtent: { width: number; height: number };
  computeThroughputGflops: number;
  commandBufferHash: string;
}

export interface ThreeRenderStats {
  rendererBackend: string;
  isSoftwareGl: boolean;
  drawCalls: number;
  triangles: number;
  frameTimeMs: number;
  activeLights: number;
  deviceMeshCount: number;
}

export interface TelemetryPoint {
  tick: number;
  simTimeSec: number;
  avgIndoorTempC: number;
  targetTempC: number;
  outdoorTempC: number;
  totalPowerKw: number;
  avgCo2Ppm: number;
  airflowCfm: number;
}

export interface ExecutionTraceEntry {
  id: string;
  tick: number;
  simTimeLabel: string;
  pluginClass: string;
  roomName: string;
  action: string;
  execTimeUs: number;
  severity: 'info' | 'warn' | 'fault';
}

export interface BenchmarkScenario {
  id: string;
  name: string;
  description: string;
  durationHours: number;
  outdoorTempProfile: 'winter_snap' | 'summer_heatwave' | 'party_surge' | 'fault_resilience';
  baseOutdoorTempC: number;
  peakOutdoorTempC: number;
  occupantLoad: number;
  injectSensorFault: boolean;
}

export interface BenchmarkSeriesPoint {
  minute: number;
  tempErrorC: number;
  powerKw: number;
}

export interface BenchmarkResult {
  algorithmId: string;
  algorithmName: string;
  scenarioId: string;
  totalEnergyKwh: number;
  comfortViolationDegHrs: number;
  peakDemandKw: number;
  avgExecTimeUs: number;
  settlingTimeMin: number;
  oscillationIndex: number;
  series: BenchmarkSeriesPoint[];
  runId?: string;
  vacuum?: VacuumReport[];
}

export interface UserSession {
  id: string;
  name: string;
  email: string;
  role: string;
  token: string;
  mode: 'backend' | 'local';
}

export interface BackendConnectionState {
  baseUrl: string;
  connected: boolean;
  lastCheckedAt: string | null;
  engineVersion: string;
  vulkanDevice: string;
  sqliteDbPath: string;
  setupRequired?: boolean;
}
