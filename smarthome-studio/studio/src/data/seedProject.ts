import {
  BenchmarkScenario,
  DeviceCategory,
  DeviceType,
  EnvironmentConfig,
  JavaPlugin,
  PortalType,
  Room,
  VirtualDevice,
  VulkanRenderConfig,
  WallPortal,
} from '../types/studio';

export const SEED_PROJECT_NAME = 'Nordic Thermal Testbed — 151.5 m²';

export const SEED_ROOMS: Room[] = [
  {
    id: 'room-living',
    name: 'Living Lab',
    x: 1,
    y: 1,
    width: 7,
    height: 5.5,
    ceilingHeight: 2.9,
    insulationRValue: 4.2,
    targetTempC: 21.5,
    currentTempC: 20.6,
    humidityPct: 44.5,
    co2Ppm: 580,
    airflowAch: 0.65,
    occupantCount: 2,
    thermalFluxWatts: 120,
  },
  {
    id: 'room-kitchen',
    name: 'Kitchen & Utility',
    x: 8,
    y: 1,
    width: 5,
    height: 4,
    ceilingHeight: 2.9,
    insulationRValue: 3.8,
    targetTempC: 20.5,
    currentTempC: 21.2,
    humidityPct: 48.0,
    co2Ppm: 690,
    airflowAch: 0.85,
    occupantCount: 1,
    thermalFluxWatts: 210,
  },
  {
    id: 'room-server',
    name: 'Compute Closet',
    x: 8,
    y: 5,
    width: 5,
    height: 2.5,
    ceilingHeight: 2.9,
    insulationRValue: 3.2,
    targetTempC: 19.0,
    currentTempC: 24.4,
    humidityPct: 38.2,
    co2Ppm: 460,
    airflowAch: 1.4,
    occupantCount: 0,
    thermalFluxWatts: 640,
  },
  {
    id: 'room-hall',
    name: 'Central Corridor',
    x: 1,
    y: 6.5,
    width: 7,
    height: 2.5,
    ceilingHeight: 2.7,
    insulationRValue: 4.0,
    targetTempC: 20.5,
    currentTempC: 20.1,
    humidityPct: 43.0,
    co2Ppm: 520,
    airflowAch: 0.72,
    occupantCount: 0,
    thermalFluxWatts: 45,
  },
  {
    id: 'room-bedroom',
    name: 'Primary Suite',
    x: 1,
    y: 9,
    width: 6,
    height: 4.5,
    ceilingHeight: 2.8,
    insulationRValue: 4.8,
    targetTempC: 19.5,
    currentTempC: 19.8,
    humidityPct: 46.2,
    co2Ppm: 640,
    airflowAch: 0.55,
    occupantCount: 1,
    thermalFluxWatts: 85,
  },
  {
    id: 'room-garage',
    name: 'Thermal Buffer Garage',
    x: 7,
    y: 7.5,
    width: 6,
    height: 6,
    ceilingHeight: 3.1,
    insulationRValue: 2.1,
    targetTempC: 15.0,
    currentTempC: 14.3,
    humidityPct: 52.0,
    co2Ppm: 440,
    airflowAch: 0.95,
    occupantCount: 0,
    thermalFluxWatts: -180,
  },
];

export const SEED_PORTALS: WallPortal[] = [
  {
    id: 'portal-1',
    type: PortalType.DOOR,
    roomId: 'room-living',
    targetRoomId: 'room-kitchen',
    wall: 'east',
    offsetMeters: 1.5,
    widthMeters: 1.2,
    openFraction: 1.0,
  },
  {
    id: 'portal-2',
    type: PortalType.DOOR,
    roomId: 'room-living',
    targetRoomId: 'room-hall',
    wall: 'south',
    offsetMeters: 2.4,
    widthMeters: 1.1,
    openFraction: 0.8,
  },
  {
    id: 'portal-3',
    type: PortalType.VENT,
    roomId: 'room-server',
    targetRoomId: 'room-hall',
    wall: 'west',
    offsetMeters: 0.8,
    widthMeters: 0.6,
    openFraction: 0.9,
  },
  {
    id: 'portal-4',
    type: PortalType.DOOR,
    roomId: 'room-hall',
    targetRoomId: 'room-bedroom',
    wall: 'south',
    offsetMeters: 1.8,
    widthMeters: 0.95,
    openFraction: 0.4,
  },
  {
    id: 'portal-5',
    type: PortalType.DOOR,
    roomId: 'room-hall',
    targetRoomId: 'room-garage',
    wall: 'east',
    offsetMeters: 1.2,
    widthMeters: 0.9,
    openFraction: 0.05,
  },
  {
    id: 'portal-6',
    type: PortalType.WINDOW,
    roomId: 'room-living',
    wall: 'north',
    offsetMeters: 1.4,
    widthMeters: 2.8,
    openFraction: 0.0,
  },
  {
    id: 'portal-7',
    type: PortalType.WINDOW,
    roomId: 'room-kitchen',
    wall: 'north',
    offsetMeters: 1.2,
    widthMeters: 1.8,
    openFraction: 0.15,
  },
  {
    id: 'portal-8',
    type: PortalType.WINDOW,
    roomId: 'room-bedroom',
    wall: 'west',
    offsetMeters: 1.1,
    widthMeters: 2.0,
    openFraction: 0.1,
  },
];

export const SEED_DEVICES: VirtualDevice[] = [
  {
    id: 'dev-hp-living',
    name: 'Living Heat Pump A1',
    type: DeviceType.HVAC_HEAT_PUMP,
    category: DeviceCategory.ACTUATOR,
    roomId: 'room-living',
    x: 2.2,
    y: 3.1,
    enabled: true,
    powerWatts: 740,
    maxPowerWatts: 2400,
    setpoint: 21.5,
    readingValue: 31,
    readingUnit: '%',
    samplingRateHz: 2,
    noiseSigma: 0.02,
    faultInjected: 'none',
    boundPluginId: 'plugin-pid-thermal',
  },
  {
    id: 'dev-th-living',
    name: 'Living Thermistor T1',
    type: DeviceType.THERMISTOR,
    category: DeviceCategory.SENSOR,
    roomId: 'room-living',
    x: 4.5,
    y: 3.6,
    enabled: true,
    powerWatts: 1,
    maxPowerWatts: 2,
    readingValue: 20.6,
    readingUnit: '°C',
    samplingRateHz: 10,
    noiseSigma: 0.04,
    faultInjected: 'none',
  },
  {
    id: 'dev-co2-living',
    name: 'Living NDIR CO2 Probe',
    type: DeviceType.CO2_SENSOR,
    category: DeviceCategory.SENSOR,
    roomId: 'room-living',
    x: 5.8,
    y: 4.8,
    enabled: true,
    powerWatts: 2,
    maxPowerWatts: 3,
    readingValue: 580,
    readingUnit: 'ppm',
    samplingRateHz: 1,
    noiseSigma: 0.5,
    faultInjected: 'none',
  },
  {
    id: 'dev-fan-kitchen',
    name: 'Kitchen Exhaust Hood',
    type: DeviceType.EXHAUST_FAN,
    category: DeviceCategory.ACTUATOR,
    roomId: 'room-kitchen',
    x: 11.4,
    y: 3.2,
    enabled: true,
    powerWatts: 65,
    maxPowerWatts: 280,
    readingValue: 23,
    readingUnit: '%',
    samplingRateHz: 2,
    noiseSigma: 0.05,
    faultInjected: 'none',
    boundPluginId: 'plugin-co2-vent',
  },
  {
    id: 'dev-th-kitchen',
    name: 'Kitchen Thermistor T2',
    type: DeviceType.THERMISTOR,
    category: DeviceCategory.SENSOR,
    roomId: 'room-kitchen',
    x: 9.8,
    y: 3.1,
    enabled: true,
    powerWatts: 1,
    maxPowerWatts: 2,
    readingValue: 21.2,
    readingUnit: '°C',
    samplingRateHz: 10,
    noiseSigma: 0.05,
    faultInjected: 'none',
  },
  {
    id: 'dev-vent-server',
    name: 'Rack Damper Vent V1',
    type: DeviceType.MOTORIZED_VENT,
    category: DeviceCategory.ACTUATOR,
    roomId: 'room-server',
    x: 9.0,
    y: 6.4,
    enabled: true,
    powerWatts: 8,
    maxPowerWatts: 24,
    readingValue: 82,
    readingUnit: '%',
    samplingRateHz: 5,
    noiseSigma: 0.01,
    faultInjected: 'none',
    boundPluginId: 'plugin-co2-vent',
  },
  {
    id: 'dev-air-server',
    name: 'Rack Airflow Probe F1',
    type: DeviceType.AIRFLOW_PROBE,
    category: DeviceCategory.SENSOR,
    roomId: 'room-server',
    x: 10.5,
    y: 6.2,
    enabled: true,
    powerWatts: 2,
    maxPowerWatts: 3,
    readingValue: 0.31,
    readingUnit: 'm/s',
    samplingRateHz: 20,
    noiseSigma: 0.02,
    faultInjected: 'none',
  },
  {
    id: 'dev-rad-bedroom',
    name: 'Suite Radiant Floor R1',
    type: DeviceType.RADIANT_HEATER,
    category: DeviceCategory.ACTUATOR,
    roomId: 'room-bedroom',
    x: 3.8,
    y: 11.2,
    enabled: true,
    powerWatts: 420,
    maxPowerWatts: 1500,
    setpoint: 19.5,
    readingValue: 28,
    readingUnit: '%',
    samplingRateHz: 1,
    noiseSigma: 0.03,
    faultInjected: 'none',
    boundPluginId: 'plugin-pid-thermal',
  },
  {
    id: 'dev-th-bedroom',
    name: 'Suite Thermistor T3',
    type: DeviceType.THERMISTOR,
    category: DeviceCategory.SENSOR,
    roomId: 'room-bedroom',
    x: 2.4,
    y: 10.1,
    enabled: true,
    powerWatts: 1,
    maxPowerWatts: 2,
    readingValue: 19.8,
    readingUnit: '°C',
    samplingRateHz: 10,
    noiseSigma: 0.04,
    faultInjected: 'none',
  },
  {
    id: 'dev-occ-hall',
    name: 'Corridor mmWave Radar',
    type: DeviceType.OCCUPANCY_RADAR,
    category: DeviceCategory.SENSOR,
    roomId: 'room-hall',
    x: 4.5,
    y: 7.7,
    enabled: true,
    powerWatts: 3,
    maxPowerWatts: 4,
    readingValue: 0,
    readingUnit: 'ppl',
    samplingRateHz: 15,
    noiseSigma: 0,
    faultInjected: 'none',
  },
  {
    id: 'dev-pwr-garage',
    name: 'Main Panel Power Meter',
    type: DeviceType.POWER_METER,
    category: DeviceCategory.SENSOR,
    roomId: 'room-garage',
    x: 9.6,
    y: 10.2,
    enabled: true,
    powerWatts: 2,
    maxPowerWatts: 2,
    readingValue: 1.24,
    readingUnit: 'kW',
    samplingRateHz: 10,
    noiseSigma: 0.01,
    faultInjected: 'none',
  },
];

export const SEED_PLUGINS: JavaPlugin[] = [
  {
    id: 'plugin-pid-thermal',
    className: 'PidThermalController',
    fileName: 'PidThermalController.java',
    packageName: 'io.simstudio.plugins.thermal',
    description: 'Anti-windup PID thermal loop modulating HVAC heat pumps and radiant hydronic zones.',
    targetDeviceTypes: [DeviceType.HVAC_HEAT_PUMP, DeviceType.RADIANT_HEATER],
    enabled: true,
    lastCompiledAt: '2026-12-01T09:15:00Z',
    compileStatus: 'compiled',
    compileMessage: 'Java 21 bytecode verified for PidThermalController.class',
    avgExecTimeUs: 28,
    params: [
      { key: 'kp', label: 'Proportional Gain (Kp)', value: 1.8, min: 0.2, max: 5.0, step: 0.1, unit: '' },
      { key: 'ki', label: 'Integral Gain (Ki)', value: 0.08, min: 0.0, max: 0.5, step: 0.01, unit: '' },
      { key: 'kd', label: 'Derivative Gain (Kd)', value: 0.4, min: 0.0, max: 2.0, step: 0.05, unit: '' },
    ],
    sourceCode: `package io.simstudio.plugins.thermal;

import io.simstudio.sdk.PluginMetadata;
import io.simstudio.sdk.SimulationContext;
import io.simstudio.sdk.SmartHomeAlgorithm;
import io.simstudio.sdk.devices.HvacActuator;
import io.simstudio.sdk.model.RoomThermalState;

@PluginMetadata(id = "pid-thermal-v2", priority = 10)
public class PidThermalController extends SmartHomeAlgorithm {

    private final double kp = 1.80;
    private final double ki = 0.08;
    private final double kd = 0.40;

    @Override
    public void onTick(SimulationContext ctx) {
        for (RoomThermalState room : ctx.getRooms()) {
            double measured = ctx.readSensorFiltered(room.id(), "THERMISTOR");
            double error = room.targetTempC() - measured;
            double integral = ctx.clampIntegral(room.id(), error, -25.0, 25.0);
            double derivative = -room.thermalFluxWatts() / 3000.0;

            double duty = Math.clamp((kp * error + ki * integral + kd * derivative) / 4.0, -1.0, 1.0);
            for (HvacActuator unit : ctx.getActuators(room.id(), HvacActuator.class)) {
                unit.setModulationDuty(duty);
            }
        }
    }
}`,
  },
  {
    id: 'plugin-co2-vent',
    className: 'Co2DemandVentilation',
    fileName: 'Co2DemandVentilation.java',
    packageName: 'io.simstudio.plugins.airflow',
    description: 'Demand-controlled ventilation scaling exhaust fans and motorized dampers via NDIR CO2 telemetry.',
    targetDeviceTypes: [DeviceType.EXHAUST_FAN, DeviceType.MOTORIZED_VENT],
    enabled: true,
    lastCompiledAt: '2026-12-01T09:15:00Z',
    compileStatus: 'compiled',
    compileMessage: 'Java 21 bytecode verified for Co2DemandVentilation.class',
    avgExecTimeUs: 19,
    params: [
      { key: 'co2ThresholdPpm', label: 'CO2 Trigger Threshold', value: 850, min: 500, max: 1400, step: 25, unit: 'ppm' },
      { key: 'minDamperPct', label: 'Baseline Damper Open', value: 15, min: 0, max: 50, step: 5, unit: '%' },
    ],
    sourceCode: `package io.simstudio.plugins.airflow;

import io.simstudio.sdk.PluginMetadata;
import io.simstudio.sdk.SimulationContext;
import io.simstudio.sdk.SmartHomeAlgorithm;
import io.simstudio.sdk.devices.VentActuator;

@PluginMetadata(id = "co2-dcv", priority = 20)
public class Co2DemandVentilation extends SmartHomeAlgorithm {

    private final double co2ThresholdPpm = 850.0;

    @Override
    public void onTick(SimulationContext ctx) {
        ctx.getRooms().forEach(room -> {
            double co2 = ctx.readSensor(room.id(), "CO2_SENSOR");
            double openRatio = co2 > co2ThresholdPpm
                ? Math.min(1.0, 0.30 + (co2 - co2ThresholdPpm) / 600.0)
                : 0.15;

            ctx.getActuators(room.id(), VentActuator.class)
               .forEach(vent -> vent.setOpeningFraction(openRatio));
        });
    }
}`,
  },
  {
    id: 'plugin-peak-shaving',
    className: 'PeakShavingLoadBalancer',
    fileName: 'PeakShavingLoadBalancer.java',
    packageName: 'io.simstudio.plugins.energy',
    description: 'Site-level power envelope arbiter capping aggregate HVAC & resistive loads below utility peak tariff.',
    targetDeviceTypes: [DeviceType.HVAC_HEAT_PUMP, DeviceType.RADIANT_HEATER, DeviceType.POWER_METER],
    enabled: true,
    lastCompiledAt: '2026-12-01T09:15:00Z',
    compileStatus: 'compiled',
    compileMessage: 'Java 21 bytecode verified for PeakShavingLoadBalancer.class',
    avgExecTimeUs: 24,
    params: [
      { key: 'maxPowerKw', label: 'Site Power Ceiling', value: 6.5, min: 2.0, max: 15.0, step: 0.5, unit: 'kW' },
    ],
    sourceCode: `package io.simstudio.plugins.energy;

import io.simstudio.sdk.PluginMetadata;
import io.simstudio.sdk.SimulationContext;
import io.simstudio.sdk.SmartHomeAlgorithm;

@PluginMetadata(id = "peak-shaver", priority = 5)
public class PeakShavingLoadBalancer extends SmartHomeAlgorithm {

    private final double maxPowerKw = 6.5;

    @Override
    public void onTick(SimulationContext ctx) {
        double currentKw = ctx.getSitePowerMeter().readKilowatts();
        if (currentKw > maxPowerKw) {
            double scale = maxPowerKw / currentKw;
            ctx.scaleNonCriticalActuators(scale);
        }
    }
}`,
  },
  {
    id: 'plugin-night-purge',
    className: 'NightPurgeCooling',
    fileName: 'NightPurgeCooling.java',
    packageName: 'io.simstudio.plugins.thermal',
    description: 'Passive economizer opening smart windows when outdoor ambient drops below indoor thermal mass.',
    targetDeviceTypes: [DeviceType.SMART_WINDOW],
    enabled: false,
    lastCompiledAt: '2026-12-01T09:15:00Z',
    compileStatus: 'compiled',
    compileMessage: 'Java 21 bytecode verified for NightPurgeCooling.class',
    avgExecTimeUs: 14,
    params: [
      { key: 'outdoorDeltaC', label: 'Min Outdoor Delta', value: 2.5, min: 0.5, max: 6.0, step: 0.5, unit: '°C' },
    ],
    sourceCode: `package io.simstudio.plugins.thermal;

import io.simstudio.sdk.PluginMetadata;
import io.simstudio.sdk.SimulationContext;
import io.simstudio.sdk.SmartHomeAlgorithm;
import io.simstudio.sdk.devices.WindowActuator;

@PluginMetadata(id = "night-purge", priority = 30)
public class NightPurgeCooling extends SmartHomeAlgorithm {

    private final double outdoorDeltaC = 2.5;

    @Override
    public void onTick(SimulationContext ctx) {
        double outdoorTemp = ctx.getEnvironment().outdoorTempC();
        for (var room : ctx.getRooms()) {
            boolean purge = room.currentTempC() > room.targetTempC() + 0.5
                         && outdoorTemp < room.currentTempC() - outdoorDeltaC;
            ctx.getActuators(room.id(), WindowActuator.class)
               .forEach(w -> w.setOpeningFraction(purge ? 0.85 : 0.0));
        }
    }
}`,
  },
];

export const SEED_ENVIRONMENT: EnvironmentConfig = {
  outdoorTempC: 4.5,
  windSpeedMs: 3.4,
  windDirectionDeg: 245,
  solarIrradianceWm2: 320,
  timeOfDayHours: 10.5,
  ambientCo2Ppm: 420,
};

export const SEED_VULKAN_CONFIG: VulkanRenderConfig = {
  resolution: '1920x1080',
  voxelGridResolutionCm: 25,
  thermalHeatmapPass: true,
  airflowVectorPass: true,
  co2DispersionPass: false,
  humidityFieldPass: false,
  lightFieldPass: false,
  wallOcclusionCulling: true,
  presentMode: 'MAILBOX',
  colorFormat: 'VK_FORMAT_R16G16B16A16_SFLOAT',
  asyncComputeQueue: true,
  validationLayers: true,
};

export const SEED_BENCHMARK_SCENARIOS: BenchmarkScenario[] = [
  {
    id: 'sc-vacuum-room',
    name: 'Vacuum route · 15 min',
    description: 'Compare route strategies on the current blueprint with constant environmental inputs.',
    durationHours: .25,
    outdoorTempProfile: 'summer_heatwave',
    baseOutdoorTempC: 22,
    peakOutdoorTempC: 22,
    occupantLoad: 0,
    injectSensorFault: false,
  },
  {
    id: 'sc-winter-snap',
    name: 'Winter Cold Snap (-12°C)',
    description: '24-hour sub-zero cold front with high conductive wall losses and low solar gain.',
    durationHours: 12,
    outdoorTempProfile: 'winter_snap',
    baseOutdoorTempC: -12,
    peakOutdoorTempC: -4,
    occupantLoad: 2,
    injectSensorFault: false,
  },
  {
    id: 'sc-summer-heatwave',
    name: 'Summer Heatwave (+38°C)',
    description: 'Peak afternoon solar irradiance testing cooling capacity and peak-shaving limits.',
    durationHours: 12,
    outdoorTempProfile: 'summer_heatwave',
    baseOutdoorTempC: 24,
    peakOutdoorTempC: 38,
    occupantLoad: 3,
    injectSensorFault: false,
  },
  {
    id: 'sc-party-surge',
    name: 'High Occupancy Surge (10 ppl)',
    description: 'Sudden metabolic heat & CO2 load spike across Living Lab and Kitchen zones.',
    durationHours: 8,
    outdoorTempProfile: 'party_surge',
    baseOutdoorTempC: 16,
    peakOutdoorTempC: 21,
    occupantLoad: 10,
    injectSensorFault: false,
  },
  {
    id: 'sc-fault-resilience',
    name: 'Thermistor Drift Fault Test',
    description: 'Injects +2.6°C sensor drift into Living Lab to evaluate control stability.',
    durationHours: 8,
    outdoorTempProfile: 'fault_resilience',
    baseOutdoorTempC: 2,
    peakOutdoorTempC: 8,
    occupantLoad: 2,
    injectSensorFault: true,
  },
];

export const DEVICE_CATALOG_META: Record<
  DeviceType,
  { label: string; category: DeviceCategory; defaultPowerW: number; unit: string; shortCode: string }
> = {
  [DeviceType.HVAC_HEAT_PUMP]: {
    label: 'HVAC Heat Pump',
    category: DeviceCategory.ACTUATOR,
    defaultPowerW: 2400,
    unit: '%',
    shortCode: 'HP',
  },
  [DeviceType.RADIANT_HEATER]: {
    label: 'Radiant Floor Zone',
    category: DeviceCategory.ACTUATOR,
    defaultPowerW: 1500,
    unit: '%',
    shortCode: 'RF',
  },
  [DeviceType.MOTORIZED_VENT]: {
    label: 'Motorized Damper',
    category: DeviceCategory.ACTUATOR,
    defaultPowerW: 24,
    unit: '%',
    shortCode: 'MV',
  },
  [DeviceType.EXHAUST_FAN]: {
    label: 'Exhaust Fan',
    category: DeviceCategory.ACTUATOR,
    defaultPowerW: 280,
    unit: '%',
    shortCode: 'EF',
  },
  [DeviceType.SMART_WINDOW]: {
    label: 'Smart Window',
    category: DeviceCategory.ACTUATOR,
    defaultPowerW: 35,
    unit: '%',
    shortCode: 'SW',
  },
  [DeviceType.LED_ARRAY]: {
    label: 'LED Luminaire',
    category: DeviceCategory.ACTUATOR,
    defaultPowerW: 120,
    unit: '%',
    shortCode: 'LD',
  },
  [DeviceType.THERMISTOR]: {
    label: 'Precision Thermistor',
    category: DeviceCategory.SENSOR,
    defaultPowerW: 2,
    unit: '°C',
    shortCode: 'TH',
  },
  [DeviceType.AIRFLOW_PROBE]: {
    label: 'Airflow Probe',
    category: DeviceCategory.SENSOR,
    defaultPowerW: 3,
    unit: 'm/s',
    shortCode: 'AF',
  },
  [DeviceType.CO2_SENSOR]: {
    label: 'NDIR CO2 Sensor',
    category: DeviceCategory.SENSOR,
    defaultPowerW: 3,
    unit: 'ppm',
    shortCode: 'C2',
  },
  [DeviceType.HYGROMETER]: {
    label: 'Hygrometer',
    category: DeviceCategory.SENSOR,
    defaultPowerW: 2,
    unit: '%RH',
    shortCode: 'HY',
  },
  [DeviceType.OCCUPANCY_RADAR]: {
    label: 'mmWave Radar',
    category: DeviceCategory.SENSOR,
    defaultPowerW: 4,
    unit: 'ppl',
    shortCode: 'OC',
  },
  [DeviceType.POWER_METER]: {
    label: 'Power Meter',
    category: DeviceCategory.SENSOR,
    defaultPowerW: 2,
    unit: 'kW',
    shortCode: 'PM',
  },
  [DeviceType.LUX_SENSOR]: {
    label: 'Lux Sensor', category: DeviceCategory.SENSOR, defaultPowerW: 1, unit: 'lx', shortCode: 'LX',
  },
  [DeviceType.ROBOT_VACUUM]: {
    label: 'Robot Vacuum', category: DeviceCategory.ACTUATOR, defaultPowerW: 45, unit: 'W', shortCode: 'RV',
  },
  [DeviceType.SMART_SPEAKER]: {
    label: 'Smart Speaker', category: DeviceCategory.ACTUATOR, defaultPowerW: 12, unit: 'W', shortCode: 'SP',
  },
  [DeviceType.MUSIC_SYSTEM]: {
    label: 'Music System', category: DeviceCategory.ACTUATOR, defaultPowerW: 36, unit: 'W', shortCode: 'MS',
  },
  [DeviceType.WIFI_ROUTER]: {
    label: 'Wi-Fi Router',
    category: DeviceCategory.ACTUATOR,
    defaultPowerW: 12,
    unit: '%',
    shortCode: 'WF',
  },
  [DeviceType.SOUND_METER]: {
    label: 'Sound Level Meter',
    category: DeviceCategory.SENSOR,
    defaultPowerW: 1,
    unit: 'dB',
    shortCode: 'DB',
  },
};
