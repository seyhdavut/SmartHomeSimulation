import { LanguageCode } from '../i18n/types';
import {
  BackendConnectionState,
  BenchmarkResult,
  EnvironmentConfig,
  ExecutionTraceEntry,
  JavaPlugin,
  RenderViewMode,
  Room,
  StudioModule,
  TelemetryPoint,
  UserSession,
  VirtualDevice,
  VulkanPipelineProfile,
  VulkanRenderConfig,
  WallPortal,
} from '../types/studio';

export enum RiskLevel {
  READ_ONLY = 0,
  STANDARD_CONTROL = 1,
  CRITICAL = 2,
  PROHIBITED = 3,
}

export type PermissionTier = 'observer' | 'developer' | 'lead_engineer';

export type SchemaTypeName = 'OBJECT' | 'STRING' | 'NUMBER' | 'INTEGER' | 'BOOLEAN' | 'ARRAY';

export interface ParameterSchemaField {
  type: SchemaTypeName;
  description: string;
  enum?: string[];
  min?: number;
  max?: number;
  integer?: boolean;
  itemsType?: SchemaTypeName;
  required?: boolean;
}

export interface FunctionMetadata {
  name: string;
  title: string;
  description: string;
  riskLevel: RiskLevel;
  requiresConfirmation: boolean;
  rollbackSupported: boolean;
  requiredTier: PermissionTier;
  dependenciesDescription: string;
  expectedOutput: string;
  parameters: Record<string, ParameterSchemaField>;
}

export interface RoomContextSummary {
  id: string;
  name: string;
  currentTempC: number;
  targetTempC: number;
  co2Ppm: number;
  humidityPct: number;
  airflowAch: number;
  occupantCount: number;
}

export interface DeviceContextSummary {
  id: string;
  name: string;
  type: string;
  category: string;
  roomId: string;
  enabled: boolean;
  powerWatts: number;
  readingValue: number;
  readingUnit: string;
  faultInjected: string;
}

export interface PluginContextSummary {
  id: string;
  className: string;
  description: string;
  enabled: boolean;
  compileStatus: 'compiled' | 'dirty' | 'error';
  compileMessage: string;
  avgExecTimeUs: number;
  targetDeviceTypes: string[];
  params: Array<{
    key: string;
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    unit: string;
  }>;
}

export interface SystemContextSnapshot {
  capturedAt: string;
  stateVersion: number;
  userRole: string;
  permissionTier: PermissionTier;
  activeSection: StudioModule;
  physicsViewMode: RenderViewMode;
  simulation: {
    isRunning: boolean;
    speedMultiplier: number;
    tickCount: number;
    simTimeSec: number;
    supportedSpeeds: number[];
    speedRange: { min: number; max: number };
  };
  backend: {
    connected: boolean;
    engineVersion: string;
    vulkanDevice: string;
  };
  environment: EnvironmentConfig;
  vulkanConfig: VulkanRenderConfig;
  vulkanSummary: {
    totalFrameTimeUs: number;
    vramEstimateMb: number;
    voxelCount: number;
    commandBufferHash: string;
  };
  rooms: RoomContextSummary[];
  devices: DeviceContextSummary[];
  plugins: PluginContextSummary[];
  latestTelemetry: TelemetryPoint | null;
  recentTraces: ExecutionTraceEntry[];
  activeFaults: Array<{ deviceId: string; deviceName: string; roomId: string; fault: string }>;
  availableSections: Array<{ id: StudioModule; label: string }>;
  benchmarkScenarios: Array<{ id: string; name: string }>;
  rollbackAvailable: boolean;
}

export interface AuthoritativeStudioState {
  session: UserSession;
  language?: LanguageCode;
  activeModule: StudioModule;
  physicsViewMode: RenderViewMode;
  isRunning: boolean;
  speedMultiplier: number;
  tickCount: number;
  simTimeSec: number;
  rooms: Room[];
  portals: WallPortal[];
  devices: VirtualDevice[];
  plugins: JavaPlugin[];
  env: EnvironmentConfig;
  vulkanConfig: VulkanRenderConfig;
  vulkanProfile: VulkanPipelineProfile;
  telemetryHistory: TelemetryPoint[];
  traces: ExecutionTraceEntry[];
  connection: BackendConnectionState;
}

export interface StateSnapshotForRollback {
  label: string;
  activeModule: StudioModule;
  physicsViewMode: RenderViewMode;
  isRunning: boolean;
  speedMultiplier: number;
  rooms: Room[];
  devices: VirtualDevice[];
  plugins: JavaPlugin[];
  env: EnvironmentConfig;
  vulkanConfig: VulkanRenderConfig;
}

export interface SystemControlHandlers {
  getState: () => AuthoritativeStudioState;
  getStateVersion: () => number;
  setActiveModule: (mod: StudioModule) => void;
  setPhysicsViewMode: (mode: RenderViewMode) => void;
  setIsRunning: (running: boolean) => void;
  setSpeedMultiplier: (speed: number) => void;
  stepSimulationMultiple: (steps: number) => { newTick: number; simTimeSec: number } | Promise<{ newTick: number; simTimeSec: number }>;
  resetSimulation: () => void;
  togglePluginEnabled: (pluginId: string, enabled: boolean) => void;
  updatePluginParam: (pluginId: string, paramKey: string, value: number) => void;
  compilePlugin: (pluginId: string) => Promise<{ valid: boolean; message: string }>;
  setRoomTargetTemp: (roomId: string, targetTempC: number) => void;
  updateEnvironment: (patch: Partial<EnvironmentConfig>) => void;
  toggleDeviceEnabled: (deviceId: string, enabled: boolean) => void;
  setDeviceFault: (deviceId: string, fault: VirtualDevice['faultInjected']) => void;
  updateVulkanConfig: (patch: Partial<VulkanRenderConfig>) => void;
  runBenchmark: (scenarioId: string, algorithmIds: string[]) => Promise<BenchmarkResult[]>;
  restoreSnapshot: (snapshot: StateSnapshotForRollback) => void;
}

export interface ValidationCheckResult {
  allowed: boolean;
  requiresConfirmation: boolean;
  riskLevel: RiskLevel;
  reason: string;
  sanitizedArgs: Record<string, unknown>;
  warnings: string[];
  normalizedFunctionName: string;
}

export interface PendingConfirmation {
  confirmationId: string;
  sessionId: string;
  functionName: string;
  title: string;
  args: Record<string, unknown>;
  riskLevel: RiskLevel;
  reason: string;
  expectedImpact: string;
  boundStateVersion: number;
  createdAt: string;
  expiresAt: string;
  callId?: string;
}

export interface ExecutedActionRecord {
  actionId: string;
  callId?: string;
  functionName: string;
  title: string;
  args: Record<string, unknown>;
  riskLevel: RiskLevel;
  status: 'executed' | 'blocked' | 'failed' | 'awaiting_confirmation' | 'cancelled' | 'rolled_back';
  message: string;
  output?: unknown;
  warnings?: string[];
  rollbackSupported: boolean;
  timestamp: string;
}

export interface AuditLogEntry {
  actionId: string;
  sessionId: string;
  userRole: string;
  functionName: string;
  validatedParams: Record<string, unknown>;
  timestamp: string;
  permissionResult: 'allowed' | 'confirmation_required' | 'denied';
  confirmationStatus: 'not_required' | 'pending' | 'approved' | 'rejected' | 'expired';
  executionResult: 'success' | 'blocked' | 'failed' | 'pending' | 'rolled_back';
  error?: string;
  rollbackInfo?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  actions?: ExecutedActionRecord[];
  pendingConfirmations?: PendingConfirmation[];
  error?: string;
  streaming?: boolean;
  model?: string;
}
