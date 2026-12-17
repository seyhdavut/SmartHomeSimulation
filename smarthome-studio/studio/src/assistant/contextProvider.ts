import { StudioModule } from '../types/studio';
import { SEED_BENCHMARK_SCENARIOS } from '../data/seedProject';
import {
  AuthoritativeStudioState,
  PermissionTier,
  SystemContextSnapshot,
} from './types';

export function resolvePermissionTier(role: string): PermissionTier {
  const normalized = role.trim().toLowerCase();
  if (
    normalized.includes('lead') ||
    normalized.includes('admin') ||
    normalized.includes('architect')
  ) {
    return 'lead_engineer';
  }
  if (normalized.includes('observer') || normalized.includes('viewer') || normalized.includes('guest')) {
    return 'observer';
  }
  return 'developer';
}

export function buildSystemContextSnapshot(
  state: AuthoritativeStudioState,
  stateVersion: number,
  rollbackAvailable: boolean
): SystemContextSnapshot {
  const latestTelemetry =
    state.telemetryHistory.length > 0
      ? state.telemetryHistory[state.telemetryHistory.length - 1]
      : null;

  const activeFaults = state.devices
    .filter((d) => d.faultInjected !== 'none')
    .map((d) => ({
      deviceId: d.id,
      deviceName: d.name,
      roomId: d.roomId,
      fault: d.faultInjected,
    }));

  // Deliberately exclude session.token, email, passwords, and raw plugin sourceCode
  return {
    capturedAt: new Date().toISOString(),
    stateVersion,
    userRole: state.session.role,
    permissionTier: resolvePermissionTier(state.session.role),
    activeSection: state.activeModule,
    physicsViewMode: state.physicsViewMode,
    simulation: {
      isRunning: state.isRunning,
      speedMultiplier: state.speedMultiplier,
      tickCount: state.tickCount,
      simTimeSec: state.simTimeSec,
      supportedSpeeds: [1, 5, 20],
      speedRange: { min: 1, max: 20 },
    },
    backend: {
      connected: state.connection.connected,
      engineVersion: state.connection.engineVersion,
      vulkanDevice: state.connection.vulkanDevice,
    },
    environment: { ...state.env },
    vulkanConfig: { ...state.vulkanConfig },
    vulkanSummary: {
      totalFrameTimeUs: state.vulkanProfile.totalFrameTimeUs,
      vramEstimateMb: state.vulkanProfile.vramEstimateMb,
      voxelCount: state.vulkanProfile.voxelCount,
      commandBufferHash: state.vulkanProfile.commandBufferHash,
    },
    rooms: state.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      currentTempC: r.currentTempC,
      targetTempC: r.targetTempC,
      co2Ppm: r.co2Ppm,
      humidityPct: r.humidityPct,
      airflowAch: r.airflowAch,
      occupantCount: r.occupantCount,
    })),
    devices: state.devices.map((d) => ({
      id: d.id,
      name: d.name,
      type: d.type,
      category: d.category,
      roomId: d.roomId,
      enabled: d.enabled,
      powerWatts: d.powerWatts,
      readingValue: d.readingValue,
      readingUnit: d.readingUnit,
      faultInjected: d.faultInjected,
    })),
    plugins: state.plugins.map((p) => ({
      id: p.id,
      className: p.className,
      description: p.description,
      enabled: p.enabled,
      compileStatus: p.compileStatus,
      compileMessage: p.compileMessage,
      avgExecTimeUs: p.avgExecTimeUs,
      targetDeviceTypes: [...p.targetDeviceTypes],
      params: p.params.map((param) => ({ ...param })),
    })),
    latestTelemetry,
    recentTraces: state.traces.slice(0, 12),
    activeFaults,
    availableSections: [
      { id: StudioModule.BLUEPRINT, label: 'Blueprint' },
      { id: StudioModule.DEVICES, label: 'Devices' },
      { id: StudioModule.AUTOMATION, label: 'Automation' },
      { id: StudioModule.PHYSICS, label: '3D & Physics' },
      { id: StudioModule.BENCHMARKS, label: 'Benchmarks' },
    ],
    benchmarkScenarios: SEED_BENCHMARK_SCENARIOS.map((s) => ({ id: s.id, name: s.name })),
    rollbackAvailable,
  };
}
