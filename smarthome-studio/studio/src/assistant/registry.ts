import { FunctionMetadata, RiskLevel } from './types';

export const PROHIBITED_CAPABILITIES = new Set<string>([
  'modify_source_code',
  'execute_shell',
  'run_command',
  'read_secrets',
  'write_file',
  'delete_file',
  'raw_sql_query',
  'override_permissions',
]);

export const ASSISTANT_FUNCTION_REGISTRY: FunctionMetadata[] = [
  // Level 0: Read-Only Inspection
  {
    name: 'get_system_state',
    title: 'Inspect System State',
    description:
      'Retrieve current simulation status (running/paused, speed, tick), active studio module, environment boundaries, rooms, and active automation plugins.',
    riskLevel: RiskLevel.READ_ONLY,
    requiresConfirmation: false,
    rollbackSupported: false,
    requiredTier: 'observer',
    dependenciesDescription: 'None',
    expectedOutput: 'Sanitized summary of current simulation state, rooms, environment, and plugins.',
    parameters: {},
  },
  {
    name: 'get_available_modules',
    title: 'List Modules & Plugins',
    description:
      'List all studio workspace sections and Java automation algorithm plugins with their enabled status, compile state, and tunable parameter ranges.',
    riskLevel: RiskLevel.READ_ONLY,
    requiresConfirmation: false,
    rollbackSupported: false,
    requiredTier: 'observer',
    dependenciesDescription: 'None',
    expectedOutput: 'List of studio sections and Java automation plugins with parameter bounds.',
    parameters: {},
  },
  {
    name: 'get_module_dependencies',
    title: 'Check Module Dependencies',
    description:
      'Inspect required virtual sensors/actuators, compile state, and current satisfaction status for a studio section or Java plugin.',
    riskLevel: RiskLevel.READ_ONLY,
    requiresConfirmation: false,
    rollbackSupported: false,
    requiredTier: 'observer',
    dependenciesDescription: 'Valid plugin or studio section ID.',
    expectedOutput: 'Dependency status, matching devices, and warnings for the requested module.',
    parameters: {
      module_id: {
        type: 'STRING',
        description:
          'Plugin ID or class name (e.g., plugin-pid-thermal, plugin-co2-vent, plugin-peak-shaving, plugin-night-purge) or studio module (blueprint, devices, automation, physics, benchmarks).',
        required: true,
      },
    },
  },
  {
    name: 'get_performance_metrics',
    title: 'Analyze System Performance',
    description:
      'Analyze thermal tracking error, site power draw, CO2 levels, airflow CFM, plugin execution latency (µs), and Vulkan render pipeline frame time and VRAM.',
    riskLevel: RiskLevel.READ_ONLY,
    requiresConfirmation: false,
    rollbackSupported: false,
    requiredTier: 'observer',
    dependenciesDescription: 'None',
    expectedOutput: 'Aggregated performance metrics and bottleneck diagnostics.',
    parameters: {},
  },
  {
    name: 'get_system_logs',
    title: 'Inspect Traces & Faults',
    description:
      'Retrieve recent Java plugin execution traces, device fault injections, and plugin compilation errors or warnings.',
    riskLevel: RiskLevel.READ_ONLY,
    requiresConfirmation: false,
    rollbackSupported: false,
    requiredTier: 'observer',
    dependenciesDescription: 'None',
    expectedOutput: 'Recent filtered execution traces, active faults, and plugin compile diagnostics.',
    parameters: {
      limit: {
        type: 'INTEGER',
        description: 'Maximum number of trace entries to return (1 to 30).',
        min: 1,
        max: 30,
        integer: true,
        required: false,
      },
      severity: {
        type: 'STRING',
        description: 'Filter traces by severity level.',
        enum: ['all', 'info', 'warn', 'fault'],
        required: false,
      },
    },
  },

  // Level 1: Standard Operational Control (Reversible)
  {
    name: 'navigate_to',
    title: 'Navigate Workspace',
    description:
      'Switch the active Smart Home Simulation Studio module (blueprint, devices, automation, physics, benchmarks) and optionally select a physics render pipeline view.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'observer',
    dependenciesDescription: 'Valid StudioModule ID.',
    expectedOutput: 'Active workspace section updated.',
    parameters: {
      section_id: {
        type: 'STRING',
        description: 'Target studio section to display.',
        enum: ['blueprint', 'devices', 'automation', 'physics', 'benchmarks'],
        required: true,
      },
      physics_view_mode: {
        type: 'STRING',
        description: 'Optional render sub-view when navigating to physics.',
        enum: ['three_3d', 'vulkan_pipeline', 'physics_2d'],
        required: false,
      },
    },
  },
  {
    name: 'start_simulation',
    title: 'Start Simulation',
    description: 'Start or resume the real-time thermal, airflow, and automation simulation loop.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'At least one room in the virtual home.',
    expectedOutput: 'Simulation loop running.',
    parameters: {},
  },
  {
    name: 'pause_simulation',
    title: 'Pause Simulation',
    description: 'Pause the active simulation loop while preserving all room temperatures, ticks, and telemetry.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'None',
    expectedOutput: 'Simulation paused.',
    parameters: {},
  },
  {
    name: 'resume_simulation',
    title: 'Resume Simulation',
    description: 'Resume a paused simulation loop from the current tick.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'At least one room in the virtual home.',
    expectedOutput: 'Simulation resumed.',
    parameters: {},
  },
  {
    name: 'stop_simulation',
    title: 'Stop Simulation',
    description: 'Stop the simulation execution loop without resetting room/device project state.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'None',
    expectedOutput: 'Simulation stopped cleanly.',
    parameters: {},
  },
  {
    name: 'step_simulation',
    title: 'Step Simulation Ticks',
    description: 'Advance the simulation deterministically by 1 to 20 ticks (30 seconds per tick).',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: false,
    requiredTier: 'developer',
    dependenciesDescription: 'At least one room in the virtual home.',
    expectedOutput: 'Updated tick count and simulation clock.',
    parameters: {
      steps: {
        type: 'INTEGER',
        description: 'Number of 30s simulation ticks to advance (1 to 20).',
        min: 1,
        max: 20,
        integer: true,
        required: true,
      },
    },
  },
  {
    name: 'set_simulation_speed',
    title: 'Set Simulation Speed',
    description: 'Set the simulation clock speed multiplier between 1x and 20x (standard presets: 1, 5, 20).',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'Multiplier must be an integer between 1 and 20.',
    expectedOutput: 'Updated simulation speed multiplier.',
    parameters: {
      multiplier: {
        type: 'INTEGER',
        description: 'Speed multiplier from 1 to 20 (standard presets: 1, 5, 20).',
        min: 1,
        max: 20,
        integer: true,
        required: true,
      },
    },
  },
  {
    name: 'activate_module',
    title: 'Activate Automation Module',
    description:
      'Enable a Java automation plugin module (plugin-pid-thermal, plugin-co2-vent, plugin-peak-shaving, plugin-night-purge) after verifying device dependencies and compile status.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription:
      'Target plugin must exist, have no compile errors, and have at least one enabled target actuator/device.',
    expectedOutput: 'Plugin module activated.',
    parameters: {
      module_id: {
        type: 'STRING',
        description:
          'Plugin ID or class name: plugin-pid-thermal (PidThermalController), plugin-co2-vent (Co2DemandVentilation), plugin-peak-shaving (PeakShavingLoadBalancer), plugin-night-purge (NightPurgeCooling).',
        required: true,
      },
    },
  },
  {
    name: 'deactivate_module',
    title: 'Deactivate Automation Module',
    description: 'Disable an active Java automation plugin module cleanly.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'Target plugin must exist.',
    expectedOutput: 'Plugin module deactivated.',
    parameters: {
      module_id: {
        type: 'STRING',
        description: 'Plugin ID or class name to disable.',
        required: true,
      },
    },
  },
  {
    name: 'update_plugin_param',
    title: 'Tune Plugin Parameter',
    description: 'Update a numeric parameter on a Java automation plugin within its declared safety bounds.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'Plugin and parameter key must exist; value must be within [min, max].',
    expectedOutput: 'Plugin parameter updated and clamped to step precision.',
    parameters: {
      plugin_id: {
        type: 'STRING',
        description: 'Plugin ID or class name.',
        required: true,
      },
      param_key: {
        type: 'STRING',
        description: 'Parameter key (e.g., kp, ki, kd, co2ThresholdPpm, minDamperPct, maxPowerKw, outdoorDeltaC).',
        required: true,
      },
      value: {
        type: 'NUMBER',
        description: 'New numeric value within the parameter allowed min/max bounds.',
        required: true,
      },
    },
  },
  {
    name: 'compile_plugin',
    title: 'Compile Java Plugin',
    description: 'Validate and compile a Java automation plugin against the SDK contract.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: false,
    requiredTier: 'developer',
    dependenciesDescription: 'Plugin ID must exist.',
    expectedOutput: 'Compile status (compiled or error) and verification message.',
    parameters: {
      plugin_id: {
        type: 'STRING',
        description: 'Plugin ID or class name to compile.',
        required: true,
      },
    },
  },
  {
    name: 'set_room_target_temp',
    title: 'Set Room Target Temperature',
    description: 'Set the thermal setpoint (°C) for a virtual room within 10°C to 32°C.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'Room must exist and target temperature must be between 10 and 32 °C.',
    expectedOutput: 'Updated room target temperature.',
    parameters: {
      room_id: {
        type: 'STRING',
        description: 'Room ID (e.g., room-living) or exact room name (e.g., Living Lab).',
        required: true,
      },
      target_temp_c: {
        type: 'NUMBER',
        description: 'Desired target temperature in Celsius (10.0 to 32.0).',
        min: 10,
        max: 32,
        required: true,
      },
    },
  },
  {
    name: 'set_environment_params',
    title: 'Update Environment Boundary',
    description:
      'Adjust external physics boundary conditions: outdoorTempC (-20..42°C), windSpeedMs (0..20 m/s), or solarIrradianceWm2 (0..1000 W/m²).',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'At least one valid environmental parameter within bounds.',
    expectedOutput: 'Updated outdoor environmental configuration.',
    parameters: {
      outdoor_temp_c: {
        type: 'NUMBER',
        description: 'Outdoor ambient temperature in Celsius (-20 to 42).',
        min: -20,
        max: 42,
        required: false,
      },
      wind_speed_ms: {
        type: 'NUMBER',
        description: 'Wind velocity in m/s (0 to 20).',
        min: 0,
        max: 20,
        required: false,
      },
      solar_irradiance_wm2: {
        type: 'NUMBER',
        description: 'Solar irradiance in W/m² (0 to 1000).',
        min: 0,
        max: 1000,
        required: false,
      },
    },
  },
  {
    name: 'toggle_device',
    title: 'Toggle Virtual Device',
    description: 'Enable or disable a virtual sensor or actuator by device ID or name.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'Device must exist.',
    expectedOutput: 'Device enabled state updated.',
    parameters: {
      device_id: {
        type: 'STRING',
        description: 'Device ID (e.g., dev-hp-living) or device name.',
        required: true,
      },
      enabled: {
        type: 'BOOLEAN',
        description: 'True to enable the device, false to disable it.',
        required: true,
      },
    },
  },
  {
    name: 'configure_render_pipeline',
    title: 'Configure Render Passes',
    description:
      'Toggle Three.js / Vulkan physics visualization passes (thermal heatmap, airflow vectors, CO2 dispersion, wall occlusion culling) or adjust framebuffer resolution / voxel grid size.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'At least one valid render configuration field.',
    expectedOutput: 'Updated Vulkan and Three.js render configuration.',
    parameters: {
      thermal_heatmap_pass: {
        type: 'BOOLEAN',
        description: 'Enable or disable thermal field heatmap visualization.',
        required: false,
      },
      airflow_vector_pass: {
        type: 'BOOLEAN',
        description: 'Enable or disable airflow velocity vectors.',
        required: false,
      },
      co2_dispersion_pass: {
        type: 'BOOLEAN',
        description: 'Enable or disable CO2 dispersion overlay.',
        required: false,
      },
      wall_occlusion_culling: {
        type: 'BOOLEAN',
        description: 'Enable or disable Hi-Z wall occlusion culling.',
        required: false,
      },
      resolution: {
        type: 'STRING',
        description: 'Target Vulkan framebuffer resolution.',
        enum: ['1280x720', '1920x1080', '2560x1440'],
        required: false,
      },
      voxel_grid_resolution_cm: {
        type: 'INTEGER',
        description: 'Voxel grid cell size in cm (10, 25, or 50).',
        enum: ['10', '25', '50'],
        min: 10,
        max: 50,
        integer: true,
        required: false,
      },
    },
  },
  {
    name: 'run_benchmark',
    title: 'Run Benchmark Scenario',
    description:
      'Execute a deterministic benchmark scenario comparing control algorithms (PidThermalController, BangBangBaseline, MpcThermalOptimizer).',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: false,
    requiredTier: 'developer',
    dependenciesDescription: 'Valid scenario_id and at least one valid algorithm_id.',
    expectedOutput: 'Comparative benchmark energy, comfort drift, peak load, and latency summary.',
    parameters: {
      scenario_id: {
        type: 'STRING',
        description: 'Scenario ID to evaluate.',
        enum: ['sc-winter-snap', 'sc-summer-heatwave', 'sc-party-surge', 'sc-fault-resilience'],
        required: true,
      },
      algorithm_ids: {
        type: 'ARRAY',
        itemsType: 'STRING',
        description:
          'Optional list of algorithm IDs (defaults to ["plugin-pid-thermal", "baseline-bang-bang", "mpc-predictive"]).',
        required: false,
      },
    },
  },
  {
    name: 'undo_last_action',
    title: 'Undo Last Assistant Action',
    description: 'Roll back the most recent reversible system change executed by the AI assistant.',
    riskLevel: RiskLevel.STANDARD_CONTROL,
    requiresConfirmation: false,
    rollbackSupported: false,
    requiredTier: 'developer',
    dependenciesDescription: 'At least one reversible action on the assistant undo stack.',
    expectedOutput: 'Previous studio state restored.',
    parameters: {},
  },

  // Level 2: Critical Operations (Confirmation Required)
  {
    name: 'reset_simulation',
    title: 'Reset Simulation State',
    description:
      'Reset all virtual rooms, devices, portals, environment parameters, telemetry history, and execution traces back to seed defaults. Requires explicit user confirmation.',
    riskLevel: RiskLevel.CRITICAL,
    requiresConfirmation: true,
    rollbackSupported: true,
    requiredTier: 'developer',
    dependenciesDescription: 'Explicit user confirmation required.',
    expectedOutput: 'All simulation state reset to tick 0.',
    parameters: {},
  },
  {
    name: 'inject_device_fault',
    title: 'Inject or Clear Device Fault',
    description:
      'Inject a simulated hardware fault (sensor_drift, stuck_valve, packet_loss) into a virtual device for resilience testing, or clear fault to none. Injecting a fault requires confirmation.',
    riskLevel: RiskLevel.CRITICAL,
    requiresConfirmation: true,
    rollbackSupported: true,
    requiredTier: 'lead_engineer',
    dependenciesDescription: 'Device must exist; Lead Control Engineer or Developer permission required; fault injection requires confirmation.',
    expectedOutput: 'Device fault state updated.',
    parameters: {
      device_id: {
        type: 'STRING',
        description: 'Target virtual device ID or name.',
        required: true,
      },
      fault: {
        type: 'STRING',
        description: 'Fault mode to apply.',
        enum: ['none', 'sensor_drift', 'stuck_valve', 'packet_loss'],
        required: true,
      },
    },
  },
];

export const FUNCTION_REGISTRY_MAP: Record<string, FunctionMetadata> = Object.fromEntries(
  ASSISTANT_FUNCTION_REGISTRY.map((fn) => [fn.name, fn])
);

export function getFunctionMetadata(name: string): FunctionMetadata | undefined {
  return FUNCTION_REGISTRY_MAP[name];
}
