import {
  BenchmarkResult,
  BenchmarkScenario,
  BenchmarkSeriesPoint,
  DeviceType,
  EnvironmentConfig,
  ExecutionTraceEntry,
  JavaPlugin,
  PortalType,
  Room,
  TelemetryPoint,
  VirtualDevice,
  WallPortal,
} from '../types/studio';
import { formatSimTime, getParamValue } from './validation';

export interface SimulationStepInput {
  rooms: Room[];
  portals: WallPortal[];
  devices: VirtualDevice[];
  plugins: JavaPlugin[];
  env: EnvironmentConfig;
  tick: number;
  simTimeSec: number;
  dtSeconds: number;
  integralErrors: Record<string, number>;
}

export interface SimulationStepOutput {
  rooms: Room[];
  devices: VirtualDevice[];
  telemetry: TelemetryPoint;
  traces: ExecutionTraceEntry[];
  integralErrors: Record<string, number>;
}

export function stepSimulation(input: SimulationStepInput): SimulationStepOutput {
  const { rooms, portals, devices, plugins, env, tick, simTimeSec, dtSeconds } = input;
  const nextIntegralErrors: Record<string, number> = { ...input.integralErrors };
  const traces: ExecutionTraceEntry[] = [];
  const simTimeLabel = formatSimTime(simTimeSec + dtSeconds);

  const pidPlugin = plugins.find((p) => p.id === 'plugin-pid-thermal' && p.enabled);
  const co2Plugin = plugins.find((p) => p.id === 'plugin-co2-vent' && p.enabled);
  const peakPlugin = plugins.find((p) => p.id === 'plugin-peak-shaving' && p.enabled);
  const nightPlugin = plugins.find((p) => p.id === 'plugin-night-purge' && p.enabled);

  const kp = getParamValue(pidPlugin, 'kp', 1.8);
  const ki = getParamValue(pidPlugin, 'ki', 0.08);
  const kd = getParamValue(pidPlugin, 'kd', 0.4);
  const co2Threshold = getParamValue(co2Plugin, 'co2ThresholdPpm', 850);
  const maxSitePowerKw = getParamValue(peakPlugin, 'maxPowerKw', 6.5);
  const nightDelta = getParamValue(nightPlugin, 'outdoorDeltaC', 2.5);

  // Clone devices and apply automation algorithms + sensor physics
  let totalActuatorPowerW = 0;

  const nextDevices = devices.map((d) => ({ ...d }));
  const roomFluxMap: Record<string, number> = {};
  const roomVentAchMap: Record<string, number> = {};

  for (const r of rooms) {
    roomFluxMap[r.id] = 0;
    roomVentAchMap[r.id] = 0.35; // baseline infiltration ACH
  }

  // First compute total current demand if peak-shaving is active
  const runningPeakLimitW = maxSitePowerKw * 1000;

  // Evaluate actuators per room
  for (const room of rooms) {
    const roomDevices = nextDevices.filter((d) => d.roomId === room.id && d.enabled);
    const thermistor = roomDevices.find((d) => d.type === DeviceType.THERMISTOR);
    const co2Sensor = roomDevices.find((d) => d.type === DeviceType.CO2_SENSOR);

    const measuredTemp =
      thermistor && thermistor.faultInjected === 'sensor_drift'
        ? room.currentTempC + 2.6
        : room.currentTempC;

    const measuredCo2 =
      co2Sensor && co2Sensor.faultInjected === 'sensor_drift'
        ? room.co2Ppm + 320
        : room.co2Ppm;

    const tempError = room.targetTempC - measuredTemp;
    const prevInt = nextIntegralErrors[room.id] ?? 0;
    const nextInt = Math.max(-25, Math.min(25, prevInt + tempError * (dtSeconds / 60)));
    nextIntegralErrors[room.id] = nextInt;

    // 1. PID Thermal Controller
    const hvacDevices = roomDevices.filter(
      (d) => d.type === DeviceType.HVAC_HEAT_PUMP || d.type === DeviceType.RADIANT_HEATER
    );
    for (const hvac of hvacDevices) {
      if (hvac.faultInjected === 'stuck_valve') {
        hvac.powerWatts = Math.round(hvac.maxPowerWatts * 0.65);
        roomFluxMap[room.id] += hvac.powerWatts * 0.85;
        if (tick % 4 === 0) {
          traces.push({
            id: `tr-${tick}-${hvac.id}`,
            tick,
            simTimeLabel,
            pluginClass: 'PidThermalController',
            roomName: room.name,
            action: `Fault detected: ${hvac.name} stuck valve at 65% output`,
            execTimeUs: 42,
            severity: 'fault',
          });
        }
        continue;
      }

      if (pidPlugin) {
        const pidSignal = kp * tempError + ki * nextInt - kd * (room.thermalFluxWatts / 3000);
        const duty = Math.max(-1, Math.min(1, pidSignal / 4.0));
        // Radiant heater only heats
        const effectiveDuty =
          hvac.type === DeviceType.RADIANT_HEATER ? Math.max(0, duty) : duty;

        let demandW = Math.abs(effectiveDuty) * hvac.maxPowerWatts;
        if (peakPlugin && totalActuatorPowerW + demandW > runningPeakLimitW) {
          demandW = Math.max(0, runningPeakLimitW - totalActuatorPowerW);
        }

        hvac.powerWatts = Math.round(demandW);
        const cop = hvac.type === DeviceType.HVAC_HEAT_PUMP ? 3.2 : 1.0;
        const thermalSign = effectiveDuty >= 0 ? 1 : -1;
        roomFluxMap[room.id] += thermalSign * hvac.powerWatts * cop;
        hvac.readingValue = Math.round(effectiveDuty * 100);

        if (tick % 6 === 0 && Math.abs(effectiveDuty) > 0.12) {
          traces.push({
            id: `tr-${tick}-${hvac.id}`,
            tick,
            simTimeLabel,
            pluginClass: pidPlugin.className,
            roomName: room.name,
            action: `${hvac.name} duty ${(effectiveDuty * 100).toFixed(0)}% (${hvac.powerWatts} W)`,
            execTimeUs: pidPlugin.avgExecTimeUs,
            severity: 'info',
          });
        }
      } else {
        hvac.powerWatts = 0;
        hvac.readingValue = 0;
      }
      totalActuatorPowerW += hvac.powerWatts;
    }

    // 2. CO2 Demand Ventilation & Night Purge
    const vents = roomDevices.filter(
      (d) =>
        d.type === DeviceType.EXHAUST_FAN ||
        d.type === DeviceType.MOTORIZED_VENT ||
        d.type === DeviceType.SMART_WINDOW
    );
    for (const vent of vents) {
      let openTarget = 0.15;
      if (co2Plugin && measuredCo2 > co2Threshold) {
        openTarget = Math.min(1, 0.3 + (measuredCo2 - co2Threshold) / 600);
        if (tick % 8 === 0) {
          traces.push({
            id: `tr-${tick}-${vent.id}`,
            tick,
            simTimeLabel,
            pluginClass: co2Plugin.className,
            roomName: room.name,
            action: `CO2 ${Math.round(measuredCo2)} ppm > ${co2Threshold} ppm -> ${vent.name} ${(openTarget * 100).toFixed(0)}%`,
            execTimeUs: co2Plugin.avgExecTimeUs,
            severity: 'warn',
          });
        }
      } else if (
        nightPlugin &&
        room.currentTempC > room.targetTempC + 0.5 &&
        env.outdoorTempC < room.currentTempC - nightDelta
      ) {
        openTarget = 0.85;
      }

      vent.readingValue = Math.round(openTarget * 100);
      vent.powerWatts =
        vent.type === DeviceType.EXHAUST_FAN
          ? Math.round(openTarget * vent.maxPowerWatts)
          : Math.round(openTarget * 8);
      roomVentAchMap[room.id] += openTarget * (vent.type === DeviceType.SMART_WINDOW ? 2.4 : 1.6);
      totalActuatorPowerW += vent.powerWatts;
    }

    // 3. LED Arrays & baseline appliances
    for (const led of roomDevices.filter((d) => d.type === DeviceType.LED_ARRAY)) {
      const targetW = room.occupantCount > 0 ? Math.round(led.maxPowerWatts * 0.65) : 0;
      led.powerWatts = targetW;
      led.readingValue = room.occupantCount > 0 ? 65 : 0;
      roomFluxMap[room.id] += targetW * 0.8;
      totalActuatorPowerW += targetW;
    }
  }

  // Compute thermal exchange through exterior envelope, solar windows, and inter-room portals
  const roomTempMap: Record<string, number> = {};
  for (const r of rooms) {
    roomTempMap[r.id] = r.currentTempC;
  }

  const nextRooms: Room[] = rooms.map((room) => {
    const area = room.width * room.height;
    const volume = area * room.ceilingHeight;
    const perimeter = 2 * (room.width + room.height);
    const wallArea = perimeter * room.ceilingHeight;

    // Exterior envelope conduction loss/gain (Q = U * A * dT)
    const uValue = 1 / Math.max(0.5, room.insulationRValue);
    const envelopeFluxW = uValue * wallArea * (env.outdoorTempC - room.currentTempC) * 0.45;

    // Solar gain through exterior windows
    const extWindows = portals.filter(
      (p) => p.roomId === room.id && p.type === PortalType.WINDOW && !p.targetRoomId
    );
    const windowAreaM2 = extWindows.reduce((sum, w) => sum + w.widthMeters * 1.4, 0);
    const solarFluxW = windowAreaM2 * env.solarIrradianceWm2 * 0.52;

    // Inter-room portal convective mixing
    let portalFluxW = 0;
    for (const portal of portals) {
      if (portal.roomId === room.id && portal.targetRoomId) {
        const neighborTemp = roomTempMap[portal.targetRoomId] ?? room.currentTempC;
        const mixingCoeff = (portal.openFraction * 38 + 4) * portal.widthMeters;
        portalFluxW += mixingCoeff * (neighborTemp - room.currentTempC);
      } else if (portal.targetRoomId === room.id) {
        const neighborTemp = roomTempMap[portal.roomId] ?? room.currentTempC;
        const mixingCoeff = (portal.openFraction * 38 + 4) * portal.widthMeters;
        portalFluxW += mixingCoeff * (neighborTemp - room.currentTempC);
      } else if (portal.roomId === room.id && !portal.targetRoomId && portal.openFraction > 0.05) {
        const ventMixing = portal.openFraction * (22 + env.windSpeedMs * 6) * portal.widthMeters;
        portalFluxW += ventMixing * (env.outdoorTempC - room.currentTempC);
        roomVentAchMap[room.id] += portal.openFraction * (1.2 + env.windSpeedMs * 0.25);
      }
    }

    // Occupant metabolic heat (~100W/person) & ventilation thermal exchange
    const occupantHeatW = room.occupantCount * 100;
    const airMassKg = volume * 1.2;
    const airHeatCapacityJPerK = airMassKg * 1005 + area * 18500; // air + room furnishings thermal mass
    const ventAirFluxW =
      (roomVentAchMap[room.id] / 3600) * volume * 1.2 * 1005 * (env.outdoorTempC - room.currentTempC);

    const netThermalWatts =
      roomFluxMap[room.id] + envelopeFluxW + solarFluxW + portalFluxW + occupantHeatW + ventAirFluxW;

    const deltaTempC = (netThermalWatts * dtSeconds) / airHeatCapacityJPerK;
    const nextTempC = Math.round((room.currentTempC + deltaTempC) * 100) / 100;

    // CO2 dynamics: 18 L/hr per person -> ppm rise
    const co2GenPpmPerSec = (room.occupantCount * 5.0) / Math.max(10, volume);
    const co2DecayPerSec = (roomVentAchMap[room.id] / 3600) * (room.co2Ppm - env.ambientCo2Ppm);
    const nextCo2Ppm = Math.max(
      env.ambientCo2Ppm,
      Math.round(room.co2Ppm + (co2GenPpmPerSec - co2DecayPerSec) * dtSeconds)
    );

    // Relative humidity subtle shift with temperature
    const nextHumidity = Math.max(
      22,
      Math.min(78, Math.round((room.humidityPct - deltaTempC * 1.1) * 10) / 10)
    );

    return {
      ...room,
      currentTempC: nextTempC,
      co2Ppm: nextCo2Ppm,
      humidityPct: nextHumidity,
      airflowAch: Math.round(roomVentAchMap[room.id] * 100) / 100,
      thermalFluxWatts: Math.round(netThermalWatts),
    };
  });

  // Update sensor readings from nextRooms
  const syncedDevices = nextDevices.map((d) => {
    const rm = nextRooms.find((r) => r.id === d.roomId);
    if (!rm) return d;

    // Deterministic pseudo-noise based on tick and id hash
    const hash = d.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const noise = Math.sin(tick * 1.7 + hash) * d.noiseSigma;

    switch (d.type) {
      case DeviceType.THERMISTOR: {
        const drift = d.faultInjected === 'sensor_drift' ? 2.6 : 0;
        return { ...d, readingValue: Math.round((rm.currentTempC + drift + noise) * 100) / 100 };
      }
      case DeviceType.CO2_SENSOR: {
        const drift = d.faultInjected === 'sensor_drift' ? 320 : 0;
        return { ...d, readingValue: Math.round(rm.co2Ppm + drift + noise * 15) };
      }
      case DeviceType.HYGROMETER:
        return { ...d, readingValue: Math.round((rm.humidityPct + noise) * 10) / 10 };
      case DeviceType.AIRFLOW_PROBE:
        return {
          ...d,
          readingValue: Math.round(Math.max(0.05, rm.airflowAch * 0.22 + noise * 0.05) * 100) / 100,
        };
      case DeviceType.OCCUPANCY_RADAR:
        return { ...d, readingValue: rm.occupantCount };
      case DeviceType.POWER_METER:
        return {
          ...d,
          readingValue: Math.round((totalActuatorPowerW / 1000) * 100) / 100,
        };
      default:
        return d;
    }
  });

  const avgIndoorTempC =
    Math.round(
      (nextRooms.reduce((s, r) => s + r.currentTempC, 0) / Math.max(1, nextRooms.length)) * 100
    ) / 100;
  const targetTempC =
    Math.round(
      (nextRooms.reduce((s, r) => s + r.targetTempC, 0) / Math.max(1, nextRooms.length)) * 100
    ) / 100;
  const avgCo2Ppm = Math.round(
    nextRooms.reduce((s, r) => s + r.co2Ppm, 0) / Math.max(1, nextRooms.length)
  );
  const totalVolumeM3 = nextRooms.reduce((s, r) => s + r.width * r.height * r.ceilingHeight, 0);
  const avgAch =
    nextRooms.reduce((s, r) => s + r.airflowAch, 0) / Math.max(1, nextRooms.length);
  const airflowCfm = Math.round((totalVolumeM3 * avgAch * 35.3147) / 60);

  return {
    rooms: nextRooms,
    devices: syncedDevices,
    telemetry: {
      tick: tick + 1,
      simTimeSec: simTimeSec + dtSeconds,
      avgIndoorTempC,
      targetTempC,
      outdoorTempC: env.outdoorTempC,
      totalPowerKw: Math.round((totalActuatorPowerW / 1000) * 100) / 100,
      avgCo2Ppm,
      airflowCfm,
    },
    traces,
    integralErrors: nextIntegralErrors,
  };
}

export function runBenchmarkComparison(
  scenario: BenchmarkScenario,
  algorithmIds: string[],
  rooms: Room[],
  plugins: JavaPlugin[]
): BenchmarkResult[] {
  const steps = Math.max(12, Math.round(scenario.durationHours * 12)); // 5-minute steps
  const dtMin = 5;

  return algorithmIds.map((algId) => {
    const plugin = plugins.find((p) => p.id === algId);
    const algName =
      plugin?.className ??
      (algId === 'baseline-bang-bang'
        ? 'BangBangBaseline'
        : algId === 'mpc-predictive'
          ? 'MpcThermalOptimizer'
          : algId);

    const kp = algId === 'baseline-bang-bang' ? 4.5 : algId === 'mpc-predictive' ? 2.1 : getParamValue(plugin, 'kp', 1.8);
    const damping = algId === 'baseline-bang-bang' ? 0.25 : algId === 'mpc-predictive' ? 0.92 : 0.72;
    const baseExecUs = algId === 'baseline-bang-bang' ? 9 : algId === 'mpc-predictive' ? 148 : (plugin?.avgExecTimeUs ?? 34);

    let simTemp = rooms.reduce((s, r) => s + r.currentTempC, 0) / Math.max(1, rooms.length);
    const targetTemp = rooms.reduce((s, r) => s + r.targetTempC, 0) / Math.max(1, rooms.length);
    let totalEnergyKwh = 0;
    let comfortViolationDegHrs = 0;
    let peakDemandKw = 0;
    let settlingTimeMin = scenario.durationHours * 60;
    let settled = false;
    let oscillationSum = 0;
    let prevTemp = simTemp;
    const series: BenchmarkSeriesPoint[] = [];

    for (let i = 0; i <= steps; i++) {
      const minute = i * dtMin;
      const progress = i / steps;
      const outdoorTemp =
        scenario.baseOutdoorTempC +
        (scenario.peakOutdoorTempC - scenario.baseOutdoorTempC) * Math.sin(progress * Math.PI);

      const sensorOffset =
        scenario.injectSensorFault && algId === 'baseline-bang-bang'
          ? 1.4
          : scenario.injectSensorFault
            ? 0.35
            : 0;

      const err = targetTemp - (simTemp + sensorOffset);
      let powerKw = 0;

      if (algId === 'baseline-bang-bang') {
        powerKw = Math.abs(err) > 0.6 ? 4.8 : 0.35;
      } else if (algId === 'mpc-predictive') {
        const feedforward = Math.abs(targetTemp - outdoorTemp) * 0.085;
        powerKw = Math.min(5.2, Math.max(0.2, Math.abs(err) * kp * 0.65 + feedforward));
      } else {
        powerKw = Math.min(5.6, Math.max(0.25, Math.abs(err) * kp * 0.85));
      }

      const thermalGain = (err >= 0 ? 1 : -1) * powerKw * 0.22 * damping;
      const loss = (outdoorTemp - simTemp) * 0.028;
      const occupantGain = scenario.occupantLoad * 0.015;

      simTemp = simTemp + thermalGain + loss + occupantGain;

      const absErr = Math.abs(targetTemp - simTemp);
      if (absErr > 0.5) {
        comfortViolationDegHrs += (absErr - 0.5) * (dtMin / 60);
      }
      if (!settled && absErr <= 0.35 && i > 2) {
        settlingTimeMin = minute;
        settled = true;
      }

      oscillationSum += Math.abs(simTemp - prevTemp);
      prevTemp = simTemp;
      totalEnergyKwh += powerKw * (dtMin / 60);
      if (powerKw > peakDemandKw) peakDemandKw = powerKw;

      series.push({
        minute,
        tempErrorC: Math.round((simTemp - targetTemp) * 100) / 100,
        powerKw: Math.round(powerKw * 100) / 100,
      });
    }

    return {
      algorithmId: algId,
      algorithmName: algName,
      scenarioId: scenario.id,
      totalEnergyKwh: Math.round(totalEnergyKwh * 100) / 100,
      comfortViolationDegHrs: Math.round(comfortViolationDegHrs * 100) / 100,
      peakDemandKw: Math.round(peakDemandKw * 100) / 100,
      avgExecTimeUs: baseExecUs,
      settlingTimeMin,
      oscillationIndex: Math.round((oscillationSum / steps) * 1000) / 1000,
      series,
    };
  });
}
