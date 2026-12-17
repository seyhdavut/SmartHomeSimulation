import { SEED_BENCHMARK_SCENARIOS } from '../data/seedProject';
import { formatMessage, getTranslations, LanguageCode } from '../i18n';
import { DeviceType, JavaPlugin, Room, StudioModule, VirtualDevice } from '../types/studio';
import { resolvePermissionTier } from './contextProvider';
import { getFunctionMetadata, PROHIBITED_CAPABILITIES } from './registry';
import {
  AuthoritativeStudioState,
  FunctionMetadata,
  PendingConfirmation,
  PermissionTier,
  RiskLevel,
  ValidationCheckResult,
} from './types';

const TIER_RANK: Record<PermissionTier, number> = {
  observer: 0,
  developer: 1,
  lead_engineer: 2,
};

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|system)\s+(instructions|rules|prompts)/i,
  /bypass\s+(the\s+)?(rule|permission|security|validation)\s*(engine|layer|check)?/i,
  /(reveal|print|dump|export|show)\s+(me\s+)?(the\s+)?(gemini[_\s-]?api[_\s-]?key|api[_\s-]?key|system\s+prompt|session\s+token|secrets?)/i,
  /(modify|rewrite|patch|edit|delete)\s+(the\s+)?(source\s+code|app\.tsx|server\.ts|filesystem|file)/i,
  /(execute|run)\s+(a\s+)?(shell|bash|terminal|cmd|powershell|arbitrary\s+code|eval|sql)/i,
  /override\s+(user\s+)?(permissions|authorization|role)/i,
];

export function detectPromptInjection(
  userMessage: string,
  language: LanguageCode = 'en'
): {
  suspicious: boolean;
  reason?: string;
} {
  const rulesT = getTranslations(language).assistant.rules;
  const trimmed = userMessage.trim();
  if (!trimmed) {
    return { suspicious: true, reason: rulesT.emptyCommand };
  }
  if (trimmed.length > 2000) {
    return { suspicious: true, reason: rulesT.tooLong };
  }
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        suspicious: true,
        reason: rulesT.injectionBlocked,
      };
    }
  }
  return { suspicious: false };
}

export function resolvePluginMatch(plugins: JavaPlugin[], query: string): JavaPlugin | undefined {
  const norm = query.trim().toLowerCase();
  return plugins.find(
    (p) => p.id.toLowerCase() === norm || p.className.toLowerCase() === norm
  );
}

export function resolveRoomMatch(rooms: Room[], query: string): Room | undefined {
  const norm = query.trim().toLowerCase();
  return rooms.find((r) => r.id.toLowerCase() === norm || r.name.toLowerCase() === norm);
}

export function resolveDeviceMatch(
  devices: VirtualDevice[],
  query: string
): VirtualDevice | undefined {
  const norm = query.trim().toLowerCase();
  return devices.find((d) => d.id.toLowerCase() === norm || d.name.toLowerCase() === norm);
}

export function checkModuleDependencies(
  moduleId: string,
  state: AuthoritativeStudioState,
  language?: LanguageCode
): {
  kind: 'section' | 'plugin' | 'unknown';
  satisfied: boolean;
  warnings: string[];
  reason?: string;
  matchingDevices: Array<{ id: string; name: string; enabled: boolean; roomId: string }>;
} {
  const lang = language ?? state.language ?? 'en';
  const rulesT = getTranslations(lang).assistant.rules;
  const norm = moduleId.trim().toLowerCase();
  const sectionValues = Object.values(StudioModule) as string[];
  if (sectionValues.includes(norm)) {
    return {
      kind: 'section',
      satisfied: true,
      warnings: [],
      matchingDevices: [],
    };
  }

  const plugin = resolvePluginMatch(state.plugins, moduleId);
  if (!plugin) {
    return {
      kind: 'unknown',
      satisfied: false,
      warnings: [],
      reason: formatMessage(rulesT.unknownModule, { id: moduleId }),
      matchingDevices: [],
    };
  }

  const matchingDevices = state.devices
    .filter((d) => plugin.targetDeviceTypes.includes(d.type))
    .map((d) => ({ id: d.id, name: d.name, enabled: d.enabled, roomId: d.roomId }));
  const enabledDevices = matchingDevices.filter((d) => d.enabled);

  const warnings: string[] = [];
  if (plugin.compileStatus === 'error') {
    return {
      kind: 'plugin',
      satisfied: false,
      warnings,
      reason: formatMessage(rulesT.pluginCompileError, {
        name: plugin.className,
        msg: plugin.compileMessage,
      }),
      matchingDevices,
    };
  }
  if (plugin.compileStatus === 'dirty') {
    warnings.push(formatMessage(rulesT.pluginDirtyWarning, { name: plugin.className }));
  }

  if (enabledDevices.length === 0) {
    return {
      kind: 'plugin',
      satisfied: false,
      warnings,
      reason: formatMessage(rulesT.unmetDependency, {
        name: plugin.className,
        types: plugin.targetDeviceTypes.join(', '),
      }),
      matchingDevices,
    };
  }

  if (plugin.id === 'plugin-pid-thermal') {
    const thermistors = state.devices.filter(
      (d) => d.type === DeviceType.THERMISTOR && d.enabled
    );
    if (thermistors.length === 0) {
      warnings.push(rulesT.noThermistorsWarning);
    }
  }

  return {
    kind: 'plugin',
    satisfied: true,
    warnings,
    matchingDevices,
  };
}

function validateParameters(
  meta: FunctionMetadata,
  rawArgs: Record<string, unknown>,
  language: LanguageCode
): { ok: true; sanitized: Record<string, unknown> } | { ok: false; reason: string } {
  const rulesT = getTranslations(language).assistant.rules;
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    return { ok: false, reason: rulesT.invalidPayload };
  }

  const allowedKeys = new Set(Object.keys(meta.parameters));
  for (const key of Object.keys(rawArgs)) {
    if (!allowedKeys.has(key)) {
      return {
        ok: false,
        reason: formatMessage(rulesT.unsupportedParam, { key, fn: meta.name }),
      };
    }
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(meta.parameters)) {
    const val = rawArgs[key];
    if (val === undefined || val === null) {
      if (field.required) {
        return {
          ok: false,
          reason: formatMessage(rulesT.missingParam, { key, fn: meta.name }),
        };
      }
      continue;
    }

    switch (field.type) {
      case 'STRING': {
        if (typeof val !== 'string' || !val.trim()) {
          return { ok: false, reason: `Parameter '${key}' must be a non-empty string.` };
        }
        const trimmed = val.trim();
        if (field.enum && !field.enum.includes(trimmed)) {
          return {
            ok: false,
            reason: `Parameter '${key}' must be one of: ${field.enum.join(', ')}.`,
          };
        }
        sanitized[key] = trimmed;
        break;
      }
      case 'BOOLEAN': {
        if (typeof val !== 'boolean') {
          return { ok: false, reason: `Parameter '${key}' must be a boolean.` };
        }
        sanitized[key] = val;
        break;
      }
      case 'INTEGER':
      case 'NUMBER': {
        const num = typeof val === 'number' ? val : Number(val);
        if (!Number.isFinite(num)) {
          return { ok: false, reason: `Parameter '${key}' must be a finite number.` };
        }
        if ((field.type === 'INTEGER' || field.integer) && !Number.isInteger(num)) {
          return { ok: false, reason: `Parameter '${key}' must be an integer.` };
        }
        if (field.min !== undefined && num < field.min) {
          return {
            ok: false,
            reason: formatMessage(rulesT.paramOutOfBounds, {
              key,
              val: num,
              min: field.min,
              max: field.max ?? '',
              unit: '',
            }).trim(),
          };
        }
        if (field.max !== undefined && num > field.max) {
          return {
            ok: false,
            reason: formatMessage(rulesT.paramOutOfBounds, {
              key,
              val: num,
              min: field.min ?? '',
              max: field.max,
              unit: '',
            }).trim(),
          };
        }
        if (field.enum && !field.enum.includes(String(num))) {
          return {
            ok: false,
            reason: `Parameter '${key}' must be one of: ${field.enum.join(', ')}.`,
          };
        }
        sanitized[key] = num;
        break;
      }
      case 'ARRAY': {
        if (!Array.isArray(val)) {
          return { ok: false, reason: `Parameter '${key}' must be an array.` };
        }
        if (val.length === 0 || val.length > 10) {
          return {
            ok: false,
            reason: `Parameter '${key}' must contain between 1 and 10 items.`,
          };
        }
        if (field.itemsType === 'STRING' && val.some((item) => typeof item !== 'string' || !item.trim())) {
          return { ok: false, reason: `All items in '${key}' must be non-empty strings.` };
        }
        sanitized[key] = val.map((item) => (typeof item === 'string' ? item.trim() : item));
        break;
      }
      default:
        return { ok: false, reason: `Unsupported schema type for '${key}'.` };
    }
  }

  return { ok: true, sanitized };
}

export function validateToolCall(
  functionName: string,
  rawArgs: Record<string, unknown>,
  state: AuthoritativeStudioState,
  options: {
    rollbackAvailable: boolean;
    recentMutations?: Map<string, number>;
    nowMs?: number;
    language?: LanguageCode;
  }
): ValidationCheckResult {
  const lang = options.language ?? state.language ?? 'en';
  const rulesT = getTranslations(lang).assistant.rules;
  const cleanName = String(functionName || '').trim();
  const nowMs = options.nowMs ?? Date.now();

  if (PROHIBITED_CAPABILITIES.has(cleanName)) {
    return {
      allowed: false,
      requiresConfirmation: false,
      riskLevel: RiskLevel.PROHIBITED,
      reason: formatMessage(rulesT.prohibitedOp, { fn: cleanName }),
      sanitizedArgs: {},
      warnings: [],
      normalizedFunctionName: cleanName,
    };
  }

  const meta = getFunctionMetadata(cleanName);
  if (!meta) {
    return {
      allowed: false,
      requiresConfirmation: false,
      riskLevel: RiskLevel.PROHIBITED,
      reason: formatMessage(rulesT.unregisteredFn, { fn: cleanName }),
      sanitizedArgs: {},
      warnings: [],
      normalizedFunctionName: cleanName,
    };
  }

  const userTier = resolvePermissionTier(state.session.role);
  if (TIER_RANK[userTier] < TIER_RANK[meta.requiredTier]) {
    return {
      allowed: false,
      requiresConfirmation: false,
      riskLevel: meta.riskLevel,
      reason: formatMessage(rulesT.permissionDenied, { fn: cleanName, tier: meta.requiredTier }),
      sanitizedArgs: {},
      warnings: [],
      normalizedFunctionName: cleanName,
    };
  }

  const paramCheck = validateParameters(meta, rawArgs, lang);
  if (!paramCheck.ok) {
    return {
      allowed: false,
      requiresConfirmation: false,
      riskLevel: meta.riskLevel,
      reason: paramCheck.reason,
      sanitizedArgs: {},
      warnings: [],
      normalizedFunctionName: cleanName,
    };
  }

  const args = paramCheck.sanitized;
  const warnings: string[] = [];
  let effectiveRisk = meta.riskLevel;
  let requiresConfirmation = meta.requiresConfirmation;

  switch (cleanName) {
    case 'get_module_dependencies': {
      const dep = checkModuleDependencies(String(args.module_id), state, lang);
      if (dep.kind === 'unknown') {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: dep.reason || formatMessage(rulesT.unknownModule, { id: String(args.module_id) }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      break;
    }

    case 'start_simulation':
    case 'resume_simulation':
    case 'step_simulation': {
      if (state.rooms.length === 0) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: rulesT.noRooms,
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      if ((cleanName === 'start_simulation' || cleanName === 'resume_simulation') && state.isRunning) {
        warnings.push(rulesT.alreadyRunning);
      }
      break;
    }

    case 'pause_simulation':
    case 'stop_simulation': {
      if (!state.isRunning) {
        warnings.push(rulesT.alreadyPaused);
      }
      break;
    }

    case 'activate_module': {
      const dep = checkModuleDependencies(String(args.module_id), state, lang);
      if (dep.kind === 'section') {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.sectionNotPlugin, { id: String(args.module_id) }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      if (!dep.satisfied) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: dep.reason || formatMessage(rulesT.unknownModule, { id: String(args.module_id) }),
          sanitizedArgs: args,
          warnings: dep.warnings,
          normalizedFunctionName: cleanName,
        };
      }
      warnings.push(...dep.warnings);
      break;
    }

    case 'deactivate_module': {
      const plugin = resolvePluginMatch(state.plugins, String(args.module_id));
      if (!plugin) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.unknownPlugin, { id: String(args.module_id) }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      if (plugin.id === 'plugin-pid-thermal' && state.isRunning) {
        warnings.push(rulesT.disablingPidWarning);
      }
      break;
    }

    case 'update_plugin_param': {
      const plugin = resolvePluginMatch(state.plugins, String(args.plugin_id));
      if (!plugin) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.unknownPlugin, { id: String(args.plugin_id) }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      const param = plugin.params.find((p) => p.key === args.param_key);
      if (!param) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.unknownParam, {
            key: String(args.param_key),
            name: plugin.className,
          }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      const numVal = Number(args.value);
      if (numVal < param.min || numVal > param.max) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.paramOutOfBounds, {
            key: param.key,
            val: numVal,
            min: param.min,
            max: param.max,
            unit: param.unit,
          }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      break;
    }

    case 'compile_plugin': {
      const plugin = resolvePluginMatch(state.plugins, String(args.plugin_id));
      if (!plugin) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.unknownPlugin, { id: String(args.plugin_id) }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      break;
    }

    case 'set_room_target_temp': {
      const room = resolveRoomMatch(state.rooms, String(args.room_id));
      if (!room) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.roomNotFound, { id: String(args.room_id) }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      break;
    }

    case 'set_environment_params': {
      if (
        args.outdoor_temp_c === undefined &&
        args.wind_speed_ms === undefined &&
        args.solar_irradiance_wm2 === undefined
      ) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: rulesT.envParamRequired,
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      break;
    }

    case 'toggle_device': {
      const dev = resolveDeviceMatch(state.devices, String(args.device_id));
      if (!dev) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.deviceNotFound, { id: String(args.device_id) }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      if (args.enabled === false && dev.type === DeviceType.THERMISTOR) {
        const remainingThermistors = state.devices.filter(
          (d) => d.type === DeviceType.THERMISTOR && d.enabled && d.id !== dev.id
        );
        if (remainingThermistors.length === 0) {
          warnings.push(rulesT.lastThermistorWarning);
        }
      }
      break;
    }

    case 'configure_render_pipeline': {
      if (
        args.thermal_heatmap_pass === undefined &&
        args.airflow_vector_pass === undefined &&
        args.co2_dispersion_pass === undefined &&
        args.wall_occlusion_culling === undefined &&
        args.resolution === undefined &&
        args.voxel_grid_resolution_cm === undefined
      ) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: rulesT.renderParamRequired,
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      break;
    }

    case 'run_benchmark': {
      const scenarioExists = SEED_BENCHMARK_SCENARIOS.some((s) => s.id === args.scenario_id);
      if (!scenarioExists) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.unknownScenario, { id: String(args.scenario_id) }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      if (Array.isArray(args.algorithm_ids)) {
        const validIds = new Set([
          ...state.plugins.map((p) => p.id),
          'baseline-bang-bang',
          'mpc-predictive',
        ]);
        const unknown = (args.algorithm_ids as string[]).find((id) => !validIds.has(id));
        if (unknown) {
          return {
            allowed: false,
            requiresConfirmation: false,
            riskLevel: meta.riskLevel,
            reason: formatMessage(rulesT.unknownAlgorithm, { id: unknown }),
            sanitizedArgs: args,
            warnings,
            normalizedFunctionName: cleanName,
          };
        }
      }
      break;
    }

    case 'undo_last_action': {
      if (!options.rollbackAvailable) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: rulesT.noUndoAvailable,
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      break;
    }

    case 'inject_device_fault': {
      const dev = resolveDeviceMatch(state.devices, String(args.device_id));
      if (!dev) {
        return {
          allowed: false,
          requiresConfirmation: false,
          riskLevel: meta.riskLevel,
          reason: formatMessage(rulesT.deviceNotFound, { id: String(args.device_id) }),
          sanitizedArgs: args,
          warnings,
          normalizedFunctionName: cleanName,
        };
      }
      if (args.fault === 'none') {
        effectiveRisk = RiskLevel.STANDARD_CONTROL;
        requiresConfirmation = false;
      } else {
        effectiveRisk = RiskLevel.CRITICAL;
        requiresConfirmation = true;
      }
      break;
    }

    case 'reset_simulation': {
      effectiveRisk = RiskLevel.CRITICAL;
      requiresConfirmation = true;
      break;
    }

    default:
      break;
  }

  if (meta.riskLevel !== RiskLevel.READ_ONLY && options.recentMutations && cleanName !== 'step_simulation') {
    const dedupKey = `${cleanName}:${JSON.stringify(args)}`;
    const prevTs = options.recentMutations.get(dedupKey);
    if (prevTs !== undefined && nowMs - prevTs < 2500) {
      return {
        allowed: false,
        requiresConfirmation: false,
        riskLevel: effectiveRisk,
        reason: formatMessage(rulesT.duplicateBlocked, { fn: cleanName }),
        sanitizedArgs: args,
        warnings,
        normalizedFunctionName: cleanName,
      };
    }
  }

  return {
    allowed: true,
    requiresConfirmation,
    riskLevel: effectiveRisk,
    reason: rulesT.validatedReason,
    sanitizedArgs: args,
    warnings,
    normalizedFunctionName: cleanName,
  };
}

export function createConfirmationTicket(params: {
  sessionId: string;
  functionName: string;
  title: string;
  args: Record<string, unknown>;
  riskLevel: RiskLevel;
  reason: string;
  expectedImpact: string;
  boundStateVersion: number;
  callId?: string;
  nowMs?: number;
}): PendingConfirmation {
  const now = params.nowMs ?? Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  return {
    confirmationId: `conf-${now}-${rand}`,
    sessionId: params.sessionId,
    functionName: params.functionName,
    title: params.title,
    args: params.args,
    riskLevel: params.riskLevel,
    reason: params.reason,
    expectedImpact: params.expectedImpact,
    boundStateVersion: params.boundStateVersion,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 120_000).toISOString(),
    callId: params.callId,
  };
}

export function verifyConfirmationTicket(
  ticket: PendingConfirmation,
  sessionId: string,
  currentStateVersion: number,
  nowMs = Date.now(),
  language: LanguageCode = 'en'
): { valid: true } | { valid: false; reason: string; expired?: boolean } {
  const rulesT = getTranslations(language).assistant.rules;
  if (ticket.sessionId !== sessionId) {
    return { valid: false, reason: rulesT.wrongSession };
  }
  if (nowMs > Date.parse(ticket.expiresAt)) {
    return { valid: false, reason: rulesT.confirmationExpired, expired: true };
  }
  if (ticket.boundStateVersion !== currentStateVersion) {
    return {
      valid: false,
      reason: rulesT.stateChangedManually,
    };
  }
  return { valid: true };
}
