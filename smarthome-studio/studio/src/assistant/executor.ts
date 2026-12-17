import { SEED_BENCHMARK_SCENARIOS } from '../data/seedProject';
import { clampPluginParam } from '../engine/validation';
import { formatMessage, getTranslations, LanguageCode } from '../i18n';
import { RenderViewMode, StudioModule, VirtualDevice } from '../types/studio';
import { AssistantAuditLogger } from './auditLog';
import { buildSystemContextSnapshot } from './contextProvider';
import { getFunctionMetadata } from './registry';
import {
  checkModuleDependencies,
  createConfirmationTicket,
  resolveDeviceMatch,
  resolvePluginMatch,
  resolveRoomMatch,
  validateToolCall,
  verifyConfirmationTicket,
} from './ruleEngine';
import {
  AuthoritativeStudioState,
  ExecutedActionRecord,
  PendingConfirmation,
  RiskLevel,
  StateSnapshotForRollback,
  SystemControlHandlers,
} from './types';

export interface ProposedToolCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ExecutionBatchResult {
  executedRecords: ExecutedActionRecord[];
  pendingConfirmations: PendingConfirmation[];
  toolOutputsForModel: Array<{
    callId?: string;
    name: string;
    response: Record<string, unknown>;
  }>;
}

export class SystemControlExecutor {
  private readonly handlers: SystemControlHandlers;
  public readonly auditLog: AssistantAuditLogger;
  private rollbackStack: StateSnapshotForRollback[] = [];
  private recentMutations = new Map<string, number>();

  constructor(handlers: SystemControlHandlers, auditLog = new AssistantAuditLogger()) {
    this.handlers = handlers;
    this.auditLog = auditLog;
  }

  public canRollback(): boolean {
    return this.rollbackStack.length > 0;
  }

  public clearRollbackStack(): void {
    this.rollbackStack = [];
  }

  private getLang(state: AuthoritativeStudioState): LanguageCode {
    return state.language ?? 'en';
  }

  private getTitle(fnName: string, lang: LanguageCode): string {
    const t = getTranslations(lang);
    return t.assistant.fnTitles[fnName] ?? getFunctionMetadata(fnName)?.title ?? fnName;
  }

  private captureSnapshot(label: string, state: AuthoritativeStudioState): StateSnapshotForRollback {
    return {
      label,
      activeModule: state.activeModule,
      physicsViewMode: state.physicsViewMode,
      isRunning: state.isRunning,
      speedMultiplier: state.speedMultiplier,
      rooms: state.rooms.map((r) => ({ ...r })),
      devices: state.devices.map((d) => ({ ...d })),
      plugins: state.plugins.map((p) => ({
        ...p,
        params: p.params.map((pm) => ({ ...pm })),
        targetDeviceTypes: [...p.targetDeviceTypes],
      })),
      env: { ...state.env },
      vulkanConfig: { ...state.vulkanConfig },
    };
  }

  private describeConfirmationImpact(
    fnName: string,
    args: Record<string, unknown>,
    lang: LanguageCode
  ): string {
    const execT = getTranslations(lang).assistant.executor;
    if (fnName === 'reset_simulation') {
      return execT.impactReset;
    }
    if (fnName === 'inject_device_fault') {
      return formatMessage(execT.impactFault, {
        fault: String(args.fault),
        device: String(args.device_id),
      });
    }
    return formatMessage(execT.impactGeneric, { fn: fnName });
  }

  public async executeBatch(calls: ProposedToolCall[]): Promise<ExecutionBatchResult> {
    const executedRecords: ExecutedActionRecord[] = [];
    const pendingConfirmations: PendingConfirmation[] = [];
    const toolOutputsForModel: ExecutionBatchResult['toolOutputsForModel'] = [];

    let haltDependentSteps = false;
    let haltReason = '';

    for (const call of calls) {
      const actionId = `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      const state = this.handlers.getState();
      const lang = this.getLang(state);
      const t = getTranslations(lang);
      const execT = t.assistant.executor;
      const stateVersion = this.handlers.getStateVersion();
      const meta = getFunctionMetadata(call.name);
      const fnTitle = this.getTitle(call.name, lang);

      if (haltDependentSteps) {
        const skippedMsg = formatMessage(execT.skippedStep, {
          fn: call.name,
          reason: haltReason,
        });
        const record: ExecutedActionRecord = {
          actionId,
          callId: call.id,
          functionName: call.name,
          title: fnTitle,
          args: call.args || {},
          riskLevel: meta?.riskLevel ?? RiskLevel.STANDARD_CONTROL,
          status: 'blocked',
          message: skippedMsg,
          rollbackSupported: false,
          timestamp: nowIso,
        };
        executedRecords.push(record);
        toolOutputsForModel.push({
          callId: call.id,
          name: call.name,
          response: { ok: false, status: 'skipped_due_to_prior_failure', error: skippedMsg },
        });
        this.auditLog.record({
          actionId,
          sessionId: state.session.id,
          userRole: state.session.role,
          functionName: call.name,
          validatedParams: call.args || {},
          timestamp: nowIso,
          permissionResult: 'denied',
          confirmationStatus: 'not_required',
          executionResult: 'blocked',
          error: skippedMsg,
        });
        continue;
      }

      const validation = validateToolCall(call.name, call.args || {}, state, {
        rollbackAvailable: this.canRollback(),
        recentMutations: this.recentMutations,
        language: lang,
      });

      if (!validation.allowed) {
        const record: ExecutedActionRecord = {
          actionId,
          callId: call.id,
          functionName: call.name,
          title: fnTitle,
          args: call.args || {},
          riskLevel: validation.riskLevel,
          status: 'blocked',
          message: validation.reason,
          warnings: validation.warnings,
          rollbackSupported: false,
          timestamp: nowIso,
        };
        executedRecords.push(record);
        toolOutputsForModel.push({
          callId: call.id,
          name: call.name,
          response: { ok: false, status: 'blocked', error: validation.reason },
        });
        this.auditLog.record({
          actionId,
          sessionId: state.session.id,
          userRole: state.session.role,
          functionName: call.name,
          validatedParams: call.args || {},
          timestamp: nowIso,
          permissionResult: 'denied',
          confirmationStatus: 'not_required',
          executionResult: 'blocked',
          error: validation.reason,
        });

        if (validation.riskLevel !== RiskLevel.READ_ONLY) {
          haltDependentSteps = true;
          haltReason = validation.reason;
        }
        continue;
      }

      if (validation.requiresConfirmation) {
        const resolvedTitle = this.getTitle(validation.normalizedFunctionName, lang);
        const ticket = createConfirmationTicket({
          sessionId: state.session.id,
          functionName: validation.normalizedFunctionName,
          title: resolvedTitle,
          args: validation.sanitizedArgs,
          riskLevel: validation.riskLevel,
          reason: execT.awaitingConfirmReason,
          expectedImpact: this.describeConfirmationImpact(
            validation.normalizedFunctionName,
            validation.sanitizedArgs,
            lang
          ),
          boundStateVersion: stateVersion,
          callId: call.id,
        });
        pendingConfirmations.push(ticket);
        const msg = formatMessage(execT.awaitingConfirmTitle, { title: ticket.title });
        const record: ExecutedActionRecord = {
          actionId: ticket.confirmationId,
          callId: call.id,
          functionName: validation.normalizedFunctionName,
          title: ticket.title,
          args: validation.sanitizedArgs,
          riskLevel: validation.riskLevel,
          status: 'awaiting_confirmation',
          message: msg,
          warnings: validation.warnings,
          rollbackSupported: Boolean(meta?.rollbackSupported),
          timestamp: nowIso,
        };
        executedRecords.push(record);
        toolOutputsForModel.push({
          callId: call.id,
          name: call.name,
          response: {
            ok: false,
            status: 'awaiting_confirmation',
            confirmationId: ticket.confirmationId,
            message: ticket.expectedImpact,
          },
        });
        this.auditLog.record({
          actionId: ticket.confirmationId,
          sessionId: state.session.id,
          userRole: state.session.role,
          functionName: validation.normalizedFunctionName,
          validatedParams: validation.sanitizedArgs,
          timestamp: nowIso,
          permissionResult: 'confirmation_required',
          confirmationStatus: 'pending',
          executionResult: 'pending',
        });
        haltDependentSteps = true;
        haltReason = execT.awaitingConfirmReason;
        continue;
      }

      const execOutcome = await this.executeValidatedAction(
        actionId,
        validation.normalizedFunctionName,
        validation.sanitizedArgs,
        validation.warnings,
        call.id,
        'not_required'
      );
      executedRecords.push(execOutcome.record);
      toolOutputsForModel.push({
        callId: call.id,
        name: call.name,
        response: execOutcome.modelResponse,
      });

      if (execOutcome.record.status === 'failed' && validation.riskLevel !== RiskLevel.READ_ONLY) {
        haltDependentSteps = true;
        haltReason = execOutcome.record.message;
      }
    }

    return { executedRecords, pendingConfirmations, toolOutputsForModel };
  }

  public async approveConfirmation(
    ticket: PendingConfirmation
  ): Promise<ExecutedActionRecord> {
    const state = this.handlers.getState();
    const lang = this.getLang(state);
    const version = this.handlers.getStateVersion();
    const check = verifyConfirmationTicket(ticket, state.session.id, version, Date.now(), lang);
    const nowIso = new Date().toISOString();

    if (!check.valid) {
      this.auditLog.updateEntry(ticket.confirmationId, {
        confirmationStatus: check.expired ? 'expired' : 'rejected',
        executionResult: 'blocked',
        error: check.reason,
      });
      return {
        actionId: ticket.confirmationId,
        callId: ticket.callId,
        functionName: ticket.functionName,
        title: ticket.title,
        args: ticket.args,
        riskLevel: ticket.riskLevel,
        status: 'blocked',
        message: check.reason,
        rollbackSupported: false,
        timestamp: nowIso,
      };
    }

    const res = await this.executeValidatedAction(
      ticket.confirmationId,
      ticket.functionName,
      ticket.args,
      [],
      ticket.callId,
      'approved'
    );
    return res.record;
  }

  public rejectConfirmation(ticket: PendingConfirmation): ExecutedActionRecord {
    const nowIso = new Date().toISOString();
    const state = this.handlers.getState();
    const execT = getTranslations(this.getLang(state)).assistant.executor;
    this.auditLog.updateEntry(ticket.confirmationId, {
      confirmationStatus: 'rejected',
      executionResult: 'blocked',
      error: execT.cancelledByUser,
    });
    return {
      actionId: ticket.confirmationId,
      callId: ticket.callId,
      functionName: ticket.functionName,
      title: ticket.title,
      args: ticket.args,
      riskLevel: ticket.riskLevel,
      status: 'cancelled',
      message: formatMessage(execT.cancelledAction, { title: ticket.title }),
      rollbackSupported: false,
      timestamp: nowIso,
    };
  }

  private async executeValidatedAction(
    actionId: string,
    fnName: string,
    args: Record<string, unknown>,
    warnings: string[],
    callId: string | undefined,
    confirmationStatus: 'not_required' | 'approved'
  ): Promise<{ record: ExecutedActionRecord; modelResponse: Record<string, unknown> }> {
    const nowIso = new Date().toISOString();
    const meta = getFunctionMetadata(fnName)!;
    const state = this.handlers.getState();
    const lang = this.getLang(state);
    const t = getTranslations(lang);
    const execT = t.assistant.executor;
    const fnTitle = this.getTitle(fnName, lang);

    let pushedSnapshot = false;
    if (meta.rollbackSupported && fnName !== 'undo_last_action') {
      const snap = this.captureSnapshot(fnTitle, state);
      this.rollbackStack = [...this.rollbackStack.slice(-14), snap];
      pushedSnapshot = true;
    }

    try {
      let message = '';
      let output: unknown = undefined;

      switch (fnName) {
        case 'get_system_state': {
          const snapshot = buildSystemContextSnapshot(
            state,
            this.handlers.getStateVersion(),
            this.canRollback()
          );
          output = {
            activeSection: snapshot.activeSection,
            physicsViewMode: snapshot.physicsViewMode,
            simulation: snapshot.simulation,
            environment: snapshot.environment,
            rooms: snapshot.rooms,
            activePlugins: snapshot.plugins.filter((p) => p.enabled).map((p) => p.className),
            inactivePlugins: snapshot.plugins.filter((p) => !p.enabled).map((p) => p.className),
          };
          message = formatMessage(execT.systemStateMsg, {
            status: state.isRunning ? t.automation.active.toLowerCase() : t.automation.off.toLowerCase(),
            speed: state.speedMultiplier,
            tick: state.tickCount,
            active: snapshot.plugins.filter((p) => p.enabled).length,
            total: snapshot.plugins.length,
          });
          break;
        }

        case 'get_available_modules': {
          output = {
            studioSections: [
              { id: StudioModule.BLUEPRINT, label: t.nav[StudioModule.BLUEPRINT] },
              { id: StudioModule.DEVICES, label: t.nav[StudioModule.DEVICES] },
              { id: StudioModule.AUTOMATION, label: t.nav[StudioModule.AUTOMATION] },
              { id: StudioModule.PHYSICS, label: t.nav[StudioModule.PHYSICS] },
              { id: StudioModule.BENCHMARKS, label: t.nav[StudioModule.BENCHMARKS] },
            ],
            plugins: state.plugins.map((p) => ({
              id: p.id,
              className: p.className,
              enabled: p.enabled,
              compileStatus: p.compileStatus,
              avgExecTimeUs: p.avgExecTimeUs,
              params: p.params.map((pm) => ({
                key: pm.key,
                value: pm.value,
                min: pm.min,
                max: pm.max,
                unit: pm.unit,
              })),
            })),
          };
          message = formatMessage(execT.listedModulesMsg, { count: state.plugins.length });
          break;
        }

        case 'get_module_dependencies': {
          const dep = checkModuleDependencies(String(args.module_id), state, lang);
          output = dep;
          message = dep.satisfied
            ? formatMessage(execT.depsSatisfied, { id: String(args.module_id) })
            : dep.reason || formatMessage(execT.depsUnmet, { id: String(args.module_id) });
          break;
        }

        case 'get_performance_metrics': {
          const latest =
            state.telemetryHistory.length > 0
              ? state.telemetryHistory[state.telemetryHistory.length - 1]
              : null;
          const totalPluginExecUs = state.plugins
            .filter((p) => p.enabled)
            .reduce((sum, p) => sum + p.avgExecTimeUs, 0);
          const avgAbsTempErrorC =
            Math.round(
              (state.rooms.reduce(
                (sum, r) => sum + Math.abs(r.targetTempC - r.currentTempC),
                0
              ) /
                Math.max(1, state.rooms.length)) *
                100
            ) / 100;
          const hottestRoom = [...state.rooms].sort((a, b) => b.currentTempC - a.currentTempC)[0];
          output = {
            latestTelemetry: latest,
            avgAbsTempErrorC,
            hottestZone: hottestRoom
              ? { name: hottestRoom.name, tempC: hottestRoom.currentTempC, targetC: hottestRoom.targetTempC }
              : null,
            activePluginCpuTimeUs: totalPluginExecUs,
            vulkanPipeline: {
              totalFrameTimeUs: state.vulkanProfile.totalFrameTimeUs,
              vramEstimateMb: state.vulkanProfile.vramEstimateMb,
              voxelCount: state.vulkanProfile.voxelCount,
              computeThroughputGflops: state.vulkanProfile.computeThroughputGflops,
              resolution: state.vulkanConfig.resolution,
              voxelGridResolutionCm: state.vulkanConfig.voxelGridResolutionCm,
            },
          };
          message = formatMessage(execT.perfMetricsMsg, {
            pluginUs: totalPluginExecUs,
            vulkanUs: state.vulkanProfile.totalFrameTimeUs,
          });
          break;
        }

        case 'get_system_logs': {
          const limit = typeof args.limit === 'number' ? args.limit : 15;
          const sev = typeof args.severity === 'string' ? args.severity : 'all';
          const filteredTraces = state.traces
            .filter((tr) => sev === 'all' || tr.severity === sev)
            .slice(0, limit);
          const deviceFaults = state.devices
            .filter((d) => d.faultInjected !== 'none')
            .map((d) => ({ id: d.id, name: d.name, roomId: d.roomId, fault: d.faultInjected }));
          const compileErrors = state.plugins
            .filter((p) => p.compileStatus !== 'compiled')
            .map((p) => ({
              id: p.id,
              className: p.className,
              compileStatus: p.compileStatus,
              compileMessage: p.compileMessage,
            }));
          output = { traces: filteredTraces, deviceFaults, compileErrors };
          message = formatMessage(execT.logsMsg, {
            traces: filteredTraces.length,
            faults: deviceFaults.length,
            errors: compileErrors.length,
          });
          break;
        }

        case 'navigate_to': {
          const section = args.section_id as StudioModule;
          this.handlers.setActiveModule(section);
          if (args.physics_view_mode && section === StudioModule.PHYSICS) {
            this.handlers.setPhysicsViewMode(args.physics_view_mode as RenderViewMode);
          }
          const sectionName = t.nav[section] ?? section;
          message =
            args.physics_view_mode && section === StudioModule.PHYSICS
              ? formatMessage(execT.navigatedWithMode, {
                  section: sectionName,
                  mode:
                    t.physics.views[args.physics_view_mode as RenderViewMode] ??
                    String(args.physics_view_mode),
                })
              : formatMessage(execT.navigatedTo, { section: sectionName });
          output = { activeSection: section, physicsViewMode: args.physics_view_mode };
          break;
        }

        case 'start_simulation':
        case 'resume_simulation': {
          this.handlers.setIsRunning(true);
          message = formatMessage(
            fnName === 'resume_simulation' ? execT.simResumed : execT.simStarted,
            { speed: state.speedMultiplier }
          );
          output = { isRunning: true, speedMultiplier: state.speedMultiplier };
          break;
        }

        case 'pause_simulation': {
          this.handlers.setIsRunning(false);
          message = formatMessage(execT.simPaused, { tick: state.tickCount });
          output = { isRunning: false, tickCount: state.tickCount };
          break;
        }

        case 'stop_simulation': {
          this.handlers.setIsRunning(false);
          message = formatMessage(execT.simStopped, { tick: state.tickCount });
          output = { isRunning: false, tickCount: state.tickCount };
          break;
        }

        case 'step_simulation': {
          const steps = Number(args.steps);
          const res = await this.handlers.stepSimulationMultiple(steps);
          message = formatMessage(execT.steppedMsg, { steps, tick: res.newTick });
          output = res;
          break;
        }

        case 'set_simulation_speed': {
          const multiplier = Number(args.multiplier);
          this.handlers.setSpeedMultiplier(multiplier);
          message = formatMessage(execT.speedSetMsg, { speed: multiplier });
          output = { speedMultiplier: multiplier };
          break;
        }

        case 'activate_module':
        case 'deactivate_module': {
          const plugin = resolvePluginMatch(state.plugins, String(args.module_id))!;
          const enabled = fnName === 'activate_module';
          this.handlers.togglePluginEnabled(plugin.id, enabled);
          message = formatMessage(enabled ? execT.activatedMsg : execT.deactivatedMsg, {
            name: plugin.className,
            id: plugin.id,
          });
          output = { pluginId: plugin.id, className: plugin.className, enabled };
          break;
        }

        case 'update_plugin_param': {
          const plugin = resolvePluginMatch(state.plugins, String(args.plugin_id))!;
          const param = plugin.params.find((p) => p.key === args.param_key)!;
          const clamped = clampPluginParam(param, Number(args.value));
          this.handlers.updatePluginParam(plugin.id, param.key, clamped);
          message = formatMessage(execT.paramUpdatedMsg, {
            name: plugin.className,
            key: param.key,
            prev: param.value,
            next: clamped,
            unit: param.unit,
          });
          output = { pluginId: plugin.id, paramKey: param.key, previous: param.value, next: clamped };
          break;
        }

        case 'compile_plugin': {
          const plugin = resolvePluginMatch(state.plugins, String(args.plugin_id))!;
          const result = await this.handlers.compilePlugin(plugin.id);
          message = formatMessage(result.valid ? execT.compiledMsg : execT.compileFailedMsg, {
            name: plugin.className,
            msg: result.message,
          });
          output = result;
          break;
        }

        case 'set_room_target_temp': {
          const room = resolveRoomMatch(state.rooms, String(args.room_id))!;
          const target = Math.round(Number(args.target_temp_c) * 10) / 10;
          this.handlers.setRoomTargetTemp(room.id, target);
          message = formatMessage(execT.roomTempSetMsg, {
            room: room.name,
            temp: target.toFixed(1),
          });
          output = { roomId: room.id, roomName: room.name, targetTempC: target };
          break;
        }

        case 'set_environment_params': {
          const patch: Record<string, number> = {};
          if (args.outdoor_temp_c !== undefined) patch.outdoorTempC = Number(args.outdoor_temp_c);
          if (args.wind_speed_ms !== undefined) patch.windSpeedMs = Number(args.wind_speed_ms);
          if (args.solar_irradiance_wm2 !== undefined) {
            patch.solarIrradianceWm2 = Number(args.solar_irradiance_wm2);
          }
          this.handlers.updateEnvironment(patch);
          const details = Object.entries(patch)
            .map(([k, v]) => `${k}=${v}`)
            .join(', ');
          message = formatMessage(execT.envUpdatedMsg, { details });
          output = patch;
          break;
        }

        case 'toggle_device': {
          const dev = resolveDeviceMatch(state.devices, String(args.device_id))!;
          const enabled = Boolean(args.enabled);
          this.handlers.toggleDeviceEnabled(dev.id, enabled);
          message = formatMessage(enabled ? execT.deviceEnabledMsg : execT.deviceDisabledMsg, {
            name: dev.name,
          });
          output = { deviceId: dev.id, name: dev.name, enabled };
          break;
        }

        case 'configure_render_pipeline': {
          const patch: Record<string, unknown> = {};
          if (args.thermal_heatmap_pass !== undefined) patch.thermalHeatmapPass = Boolean(args.thermal_heatmap_pass);
          if (args.airflow_vector_pass !== undefined) patch.airflowVectorPass = Boolean(args.airflow_vector_pass);
          if (args.co2_dispersion_pass !== undefined) patch.co2DispersionPass = Boolean(args.co2_dispersion_pass);
          if (args.wall_occlusion_culling !== undefined) patch.wallOcclusionCulling = Boolean(args.wall_occlusion_culling);
          if (args.resolution !== undefined) patch.resolution = String(args.resolution);
          if (args.voxel_grid_resolution_cm !== undefined) {
            patch.voxelGridResolutionCm = Number(args.voxel_grid_resolution_cm) as 10 | 25 | 50;
          }
          this.handlers.updateVulkanConfig(patch);
          message = execT.renderUpdatedMsg;
          output = patch;
          break;
        }

        case 'run_benchmark': {
          const scenarioId = String(args.scenario_id);
          const scenario = SEED_BENCHMARK_SCENARIOS.find((s) => s.id === scenarioId)!;
          const localizedScenarioName = t.benchmarks.scenarios[scenarioId]?.name ?? scenario.name;
          const algIds = Array.isArray(args.algorithm_ids)
            ? (args.algorithm_ids as string[])
            : ['plugin-pid-thermal', 'baseline-bang-bang', 'mpc-predictive'];
          const results = await this.handlers.runBenchmark(scenarioId, algIds);
          message = formatMessage(execT.benchmarkExecutedMsg, {
            scenario: localizedScenarioName,
            count: results.length,
          });
          output = results.map((r) => ({
            algorithm: r.algorithmName,
            totalEnergyKwh: r.totalEnergyKwh,
            comfortViolationDegHrs: r.comfortViolationDegHrs,
            peakDemandKw: r.peakDemandKw,
            avgExecTimeUs: r.avgExecTimeUs,
            settlingTimeMin: r.settlingTimeMin,
          }));
          break;
        }

        case 'undo_last_action': {
          const snap = this.rollbackStack.pop();
          if (!snap) {
            throw new Error(t.assistant.rules.noUndoAvailable);
          }
          this.handlers.restoreSnapshot(snap);
          message = formatMessage(execT.rolledBackMsg, { label: snap.label });
          output = { restoredLabel: snap.label, remainingUndoDepth: this.rollbackStack.length };
          break;
        }

        case 'reset_simulation': {
          this.handlers.resetSimulation();
          message = execT.resetMsg;
          output = { tickCount: 0, isRunning: false };
          break;
        }

        case 'inject_device_fault': {
          const dev = resolveDeviceMatch(state.devices, String(args.device_id))!;
          const fault = String(args.fault) as VirtualDevice['faultInjected'];
          this.handlers.setDeviceFault(dev.id, fault);
          message =
            fault === 'none'
              ? formatMessage(execT.faultClearedMsg, { name: dev.name })
              : formatMessage(execT.faultInjectedMsg, { fault, name: dev.name });
          output = { deviceId: dev.id, name: dev.name, fault };
          break;
        }

        default:
          throw new Error(`No handler bound for '${fnName}'.`);
      }

      if (meta.riskLevel !== RiskLevel.READ_ONLY && fnName !== 'step_simulation') {
        this.recentMutations.set(`${fnName}:${JSON.stringify(args)}`, Date.now());
      }

      const record: ExecutedActionRecord = {
        actionId,
        callId,
        functionName: fnName,
        title: fnTitle,
        args,
        riskLevel: meta.riskLevel,
        status: fnName === 'undo_last_action' ? 'rolled_back' : 'executed',
        message,
        output,
        warnings: warnings.length > 0 ? warnings : undefined,
        rollbackSupported: meta.rollbackSupported && fnName !== 'undo_last_action',
        timestamp: nowIso,
      };

      const auditEntry = {
        actionId,
        sessionId: state.session.id,
        userRole: state.session.role,
        functionName: fnName,
        validatedParams: args,
        timestamp: nowIso,
        permissionResult: confirmationStatus === 'approved' ? ('confirmation_required' as const) : ('allowed' as const),
        confirmationStatus,
        executionResult: fnName === 'undo_last_action' ? ('rolled_back' as const) : ('success' as const),
        rollbackInfo: fnName === 'undo_last_action' ? message : undefined,
      };

      if (confirmationStatus === 'approved') {
        this.auditLog.updateEntry(actionId, auditEntry);
      } else {
        this.auditLog.record(auditEntry);
      }

      return {
        record,
        modelResponse: { ok: true, message, warnings, data: output },
      };
    } catch (err) {
      if (pushedSnapshot) {
        this.rollbackStack.pop();
      }
      const errMsg = err instanceof Error ? err.message : 'Unexpected execution failure.';
      const record: ExecutedActionRecord = {
        actionId,
        callId,
        functionName: fnName,
        title: fnTitle,
        args,
        riskLevel: meta.riskLevel,
        status: 'failed',
        message: errMsg,
        rollbackSupported: false,
        timestamp: nowIso,
      };

      if (confirmationStatus === 'approved') {
        this.auditLog.updateEntry(actionId, {
          confirmationStatus: 'approved',
          executionResult: 'failed',
          error: errMsg,
        });
      } else {
        this.auditLog.record({
          actionId,
          sessionId: state.session.id,
          userRole: state.session.role,
          functionName: fnName,
          validatedParams: args,
          timestamp: nowIso,
          permissionResult: 'allowed',
          confirmationStatus,
          executionResult: 'failed',
          error: errMsg,
        });
      }

      return {
        record,
        modelResponse: { ok: false, error: errMsg },
      };
    }
  }
}
