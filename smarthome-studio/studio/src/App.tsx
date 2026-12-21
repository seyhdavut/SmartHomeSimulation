import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackendConnectionState,
  BenchmarkScenario,
  EnvironmentConfig,
  ExecutionTraceEntry,
  JavaPlugin,
  RenderViewMode,
  Room,
  StudioModule,
  TelemetryPoint,
  UserSession,
  VirtualDevice,
  VulkanRenderConfig,
  WallPortal,
} from './types/studio';
import {
  SEED_BENCHMARK_SCENARIOS,
  SEED_DEVICES,
  SEED_ENVIRONMENT,
  SEED_PORTALS,
  SEED_PROJECT_NAME,
  SEED_ROOMS,
  SEED_VULKAN_CONFIG,
} from './data/seedProject';
import { createControllerDraft } from './data/controllerDraft';
import { ASSISTANT_MODELS, DEFAULT_ASSISTANT_MODEL } from './assistant/models';
import {
  checkBackendHealth,
  getSavedBackendUrl,
  getSavedSession,
  normalizeBackendUrl,
  saveBackendUrl,
  saveSession,
  studioApi,
  StudioApiError,
} from './api/client';
import {
  AssistantStatusResponse,
  fetchAssistantStatus,
  GeminiContentPayload,
  runAssistantTurn,
} from './api/assistantClient';
import { validateJavaPluginSource } from './engine/validation';
import { computeVulkanPipelineProfile } from './engine/renderPipeline';
import { DEFAULT_PIPELINE, type EngineFrame, type Pipeline } from './domain/experiment';
import { definition, telemetry, traces as frameTraces, type Scene } from './domain/scene';
import { useSimulationSession } from './hooks/useSimulationSession';
import { AssistantAuditLogger } from './assistant/auditLog';
import { buildSystemContextSnapshot } from './assistant/contextProvider';
import { SystemControlExecutor } from './assistant/executor';
import {
  AuditLogEntry,
  AuthoritativeStudioState,
  ChatMessage,
  PendingConfirmation,
  SystemControlHandlers,
} from './assistant/types';
import { usePreferences } from './context/PreferencesContext';
import { AuthScreen } from './components/AuthScreen';
import { TopBar } from './components/TopBar';
import { StudioToolbar } from './components/StudioToolbar';
import { BlueprintDesigner } from './components/BlueprintDesigner';
import { DevicesPanel } from './components/DevicesPanel';
import { ProductDesigner } from './components/ProductDesigner';
import { BenchmarkSuite } from './components/BenchmarkSuite';
import { BackendSettingsModal } from './components/BackendSettingsModal';
import { SettingsModal } from './components/SettingsModal';
import { LavaLampBackground } from './components/LavaLampBackground';
import { AssistantPanel } from './components/AssistantPanel';
import { QuickChatDock } from './components/QuickChatDock';
import { WaterDropOverlay } from './components/WaterDropOverlay';
import { AccountDialog } from './components/AccountDialog';
import { ExperimentDialog } from './components/ExperimentDialog';
import { PipelineDialog } from './components/PipelineDialog';
import { MusicPlayer } from './components/MusicPlayer';

const PhysicsViewport = lazy(async () => ({ default: (await import('./components/PhysicsViewport')).PhysicsViewport }));

function createInitialTelemetry(): TelemetryPoint[] {
  const avgIn =
    Math.round((SEED_ROOMS.reduce((s, r) => s + r.currentTempC, 0) / SEED_ROOMS.length) * 100) /
    100;
  const target =
    Math.round((SEED_ROOMS.reduce((s, r) => s + r.targetTempC, 0) / SEED_ROOMS.length) * 100) /
    100;
  return [
    {
      tick: 0,
      simTimeSec: 0,
      avgIndoorTempC: avgIn,
      targetTempC: target,
      outdoorTempC: SEED_ENVIRONMENT.outdoorTempC,
      totalPowerKw: 0,
      avgCo2Ppm: SEED_ROOMS.reduce((sum, room) => sum + room.co2Ppm, 0) / SEED_ROOMS.length,
      airflowCfm: 0,
    },
  ];
}

export default function App() {
  const { prefs, t } = usePreferences();
  const [backendUrl, setBackendUrl] = useState<string>(() => getSavedBackendUrl());
  const [session, setSession] = useState<UserSession | null>(getSavedSession);
  const api = useMemo(() => session ? studioApi(backendUrl, session.token) : null, [backendUrl, session?.token]);
  const readOnly = session?.role === 'viewer';

  const [connection, setConnection] = useState<BackendConnectionState>({
    baseUrl: backendUrl,
    connected: false,
    lastCheckedAt: null,
    engineVersion: 'Java unavailable',
    vulkanDevice: 'Host Vulkan status unavailable',
    sqliteDbPath: 'Unavailable',
  });
  const [backendModalOpen, setBackendModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'appearance' | 'language' | 'rendering'>('appearance');
  const [dialog, setDialog] = useState<'pipeline' | 'experiments' | 'account' | null>(null);

  // Studio Workspace State
  const [activeModule, setActiveModule] = useState<StudioModule>(StudioModule.BLUEPRINT);
  const [physicsViewMode, setPhysicsViewMode] = useState<RenderViewMode>('three_3d');
  const [engineMode, setEngineMode] = useState<'three_3d' | 'vulkan_pipeline'>('three_3d');
  const [rooms, setRooms] = useState<Room[]>(SEED_ROOMS);
  const [portals, setPortals] = useState<WallPortal[]>(SEED_PORTALS);
  const [devices, setDevices] = useState<VirtualDevice[]>(SEED_DEVICES);
  const [plugins, setPlugins] = useState<JavaPlugin[]>(() => [createControllerDraft('ExampleThermostat')]);
  const [env, setEnv] = useState<EnvironmentConfig>(SEED_ENVIRONMENT);
  const [pipeline, setPipeline] = useState<Pipeline>(DEFAULT_PIPELINE);
  const [projectName, setProjectName] = useState(SEED_PROJECT_NAME);
  const [seed, setSeed] = useState(21);
  const [vulkanConfig, setVulkanConfig] = useState<VulkanRenderConfig>(SEED_VULKAN_CONFIG);
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetryPoint[]>(createInitialTelemetry);
  const [traces, setTraces] = useState<ExecutionTraceEntry[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [tickCount, setTickCount] = useState(0);
  const [simTimeSec, setSimTimeSec] = useState(0);

  // Assistant UI & Controller State
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [selectedModel, setSelectedModel] = useState(() => {
    if (typeof window === 'undefined') return DEFAULT_ASSISTANT_MODEL;
    return window.localStorage.getItem('simstudio_ai_model_v2') || DEFAULT_ASSISTANT_MODEL;
  });
  const [assistantStatus, setAssistantStatus] = useState<AssistantStatusResponse | null>(null);
  const [assistantMessages, setAssistantMessages] = useState<ChatMessage[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [isAssistantStreaming, setIsAssistantStreaming] = useState(false);
  const [canRollback, setCanRollback] = useState(false);

  const vulkanProfile = useMemo(
    () => computeVulkanPipelineProfile(rooms, vulkanConfig),
    [rooms, vulkanConfig]
  );

  const stateVersionRef = useRef(1);
  const stateRef = useRef({
    session,
    activeModule,
    physicsViewMode,
    isRunning,
    speedMultiplier,
    rooms,
    portals,
    devices,
    plugins,
    env,
    vulkanConfig,
    vulkanProfile,
    telemetryHistory,
    traces,
    connection,
    tickCount,
    simTimeSec,
    backendUrl,
    language: prefs.language,
    scene: { name: projectName, seed, rooms, portals, devices, environment: env, pipeline },
  });
  stateRef.current = {
    session,
    activeModule,
    physicsViewMode,
    isRunning,
    speedMultiplier,
    rooms,
    portals,
    devices,
    plugins,
    env,
    vulkanConfig,
    vulkanProfile,
    telemetryHistory,
    traces,
    connection,
    tickCount,
    simTimeSec,
    backendUrl,
    language: prefs.language,
    scene: { name: projectName, seed, rooms, portals, devices, environment: env, pipeline },
  };

  // Bump stateVersion only on structural/configuration state changes (not background sim ticks)
  useEffect(() => {
    stateVersionRef.current += 1;
  }, [activeModule, physicsViewMode, isRunning, speedMultiplier, plugins, env, vulkanConfig]);

  // Probe backend health on startup
  useEffect(() => {
    let current = true;
    const probe = () => { void checkBackendHealth(backendUrl).then(state => { if (current) setConnection(state); }); };
    probe();
    const timer = window.setInterval(probe, 15_000);
    return () => { current = false; window.clearInterval(timer); };
  }, [backendUrl]);

  // Load the server-wide render engine choice (Settings → Rendering). This is a fixed,
  // process-level setting — switching it restarts the whole Studio server.
  useEffect(() => {
    if (!api) return;
    let current = true;
    void api.renderMode().then(res => {
      if (current) setEngineMode(res.mode === 'vulkan' ? 'vulkan_pipeline' : 'three_3d');
    }).catch(() => {});
    return () => { current = false; };
  }, [api]);

  const authenticate = useCallback((updated: UserSession | null) => {
    saveSession(updated);
    setSession(updated);
    if (updated) setConnection(previous => ({ ...previous, setupRequired: false }));
  }, []);

  useEffect(() => {
    if (!api) return;
    let current = true;
    void api.session().catch(error => {
      if (current && error instanceof StudioApiError && error.status === 401) authenticate(null);
    });
    return () => { current = false; };
  }, [api, authenticate]);

  // Check server-side Gemini availability once
  useEffect(() => {
    void fetchAssistantStatus()
      .then((status) => {
        setAssistantStatus(status);
        setSelectedModel((prev) =>
          window.localStorage.getItem('simstudio_ai_model_v2') && status.allowedModels.includes(prev)
            ? prev : status.defaultModel
        );
      })
      .catch(() => {
        setAssistantStatus({
          configured: false,
          defaultModel: DEFAULT_ASSISTANT_MODEL,
          allowedModels: ASSISTANT_MODELS,
        });
      });
  }, []);

  const handleSelectModel = useCallback((model: string) => {
    setSelectedModel(model);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('simstudio_ai_model_v2', model);
      } catch {
        // ignore quota errors
      }
    }
  }, []);

  const acceptFrames = useCallback((scene: Scene, frames: EngineFrame[], replace: boolean) => {
    setRooms(scene.rooms);
    setDevices(scene.devices);
    setPortals(scene.portals);
    setEnv(scene.environment);
    setPipeline(scene.pipeline);
    setProjectName(scene.name);
    setSeed(scene.seed);
    const samples = frames.map(frame => telemetry(scene, frame));
    const latest = samples.at(-1)!;
    setTickCount(latest.tick);
    setSimTimeSec(latest.simTimeSec);
    setTelemetryHistory(prev => [...(replace ? [] : prev), ...samples].slice(-120));
    setTraces(prev => [...frameTraces(frames), ...(replace ? [] : prev)].slice(0, 80));
  }, []);

  const simulation = useSimulationSession({
    scene: stateRef.current.scene, api: readOnly ? null : api, running: isRunning, speed: speedMultiplier,
    onFrames: acceptFrames, onError: error => {
      setIsRunning(false);
      if (error instanceof StudioApiError && error.status === 401) authenticate(null);
    },
  });
  const { clear: clearSimulation, step: performStep } = simulation;

  const handleResetSimulation = useCallback(() => {
    stateVersionRef.current += 1;
    setIsRunning(false);
    clearSimulation();
    setRooms(SEED_ROOMS);
    setPortals(SEED_PORTALS);
    setDevices(SEED_DEVICES);
    setEnv(SEED_ENVIRONMENT);
    setPipeline(DEFAULT_PIPELINE);
    setProjectName(SEED_PROJECT_NAME);
    setSeed(21);
    setTickCount(0);
    setSimTimeSec(0);
    setTelemetryHistory(createInitialTelemetry());
    setTraces([]);
  }, [clearSimulation]);

  const handleSaveAndProbeBackend = async (nextUrl: string) => {
    const clean = normalizeBackendUrl(nextUrl);
    if (clean !== backendUrl) {
      authenticate(null);
      setIsRunning(false);
      clearSimulation();
    }
    saveBackendUrl(clean);
    setBackendUrl(clean);
    const status = await checkBackendHealth(clean);
    setConnection(status);
  };

  const handleCompilePlugin = useCallback(async (pluginId: string) => {
    const cur = stateRef.current;
    const target = cur.plugins.find((p) => p.id === pluginId);
    if (!target || !cur.session) {
      return { valid: false, message: 'Plugin or active session not found.' };
    }
    const res = validateJavaPluginSource(target.sourceCode, target.className, cur.language);
    setPlugins((prev) =>
      prev.map((p) =>
        p.id === pluginId
          ? {
              ...p,
              compileStatus: res.valid ? 'compiled' : 'error',
              compileMessage: res.valid ? 'Draft checked. Build and install its JAR to add it to the Java pipeline.' : res.message,
              lastCompiledAt: res.valid ? new Date().toISOString() : p.lastCompiledAt,
            }
          : p
      )
    );
    return { valid: res.valid, message: res.message };
  }, []);

  const handleRunBenchmark = useCallback(
    async (scenario: BenchmarkScenario, algorithmIds: string[], kind: 'controller' | 'route' = 'controller') => {
      const cur = stateRef.current;
      if (!cur.session) throw new Error('Sign in to compare algorithms.');
      setIsRunning(false);
      const input = definition({ ...cur.scene, name: scenario.name }, {
        seconds: Math.round(scenario.durationHours * 3600), fromC: scenario.baseOutdoorTempC,
        toC: scenario.peakOutdoorTempC, occupants: scenario.occupantLoad, injectSensorFault: scenario.injectSensorFault,
      });
      return studioApi(cur.backendUrl, cur.session.token).compare(input, scenario, algorithmIds, kind);
    },
    []
  );

  // Assistant System Control Adapter & Executor
  const auditLoggerRef = useRef<AssistantAuditLogger>(new AssistantAuditLogger());
  const geminiHistoryRef = useRef<GeminiContentPayload[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);

  const systemControlHandlers = useMemo<SystemControlHandlers>(
    () => ({
      getState: (): AuthoritativeStudioState => {
        const cur = stateRef.current;
        if (!cur.session) throw new Error('Sign in to use the Studio assistant.');
        return {
          session: cur.session,
          activeModule: cur.activeModule,
          physicsViewMode: cur.physicsViewMode,
          isRunning: cur.isRunning,
          speedMultiplier: cur.speedMultiplier,
          tickCount: cur.tickCount,
          simTimeSec: cur.simTimeSec,
          rooms: cur.rooms,
          portals: cur.portals,
          devices: cur.devices,
          plugins: cur.plugins,
          env: cur.env,
          vulkanConfig: cur.vulkanConfig,
          vulkanProfile: cur.vulkanProfile,
          telemetryHistory: cur.telemetryHistory,
          traces: cur.traces,
          connection: cur.connection,
          language: cur.language,
        };
      },
      getStateVersion: () => stateVersionRef.current,
      setActiveModule: (mod) => setActiveModule(mod),
      setPhysicsViewMode: (mode) => setPhysicsViewMode(mode),
      setIsRunning: (running) => setIsRunning(running),
      setSpeedMultiplier: (spd) => setSpeedMultiplier(spd),
      stepSimulationMultiple: async (steps) => {
        const run = await performStep(steps);
        if (!run) throw new Error('Java did not complete the requested simulation step.');
        return { newTick: Math.ceil(run.currentSecond / 5), simTimeSec: run.currentSecond };
      },
      resetSimulation: handleResetSimulation,
      togglePluginEnabled: (pluginId, enabled) => {
        setPlugins((prev) =>
          prev.map((p) => (p.id === pluginId ? { ...p, enabled } : p))
        );
      },
      updatePluginParam: (pluginId, paramKey, value) => {
        setPlugins((prev) =>
          prev.map((p) =>
            p.id === pluginId
              ? {
                  ...p,
                  compileStatus: 'dirty',
                  compileMessage: 'Parameters adjusted; recompile recommended',
                  params: p.params.map((pm) =>
                    pm.key === paramKey ? { ...pm, value } : pm
                  ),
                }
              : p
          )
        );
      },
      compilePlugin: handleCompilePlugin,
      setRoomTargetTemp: (roomId, targetTempC) => {
        stateVersionRef.current += 1;
        setRooms((prev) =>
          prev.map((r) => (r.id === roomId ? { ...r, targetTempC } : r))
        );
      },
      updateEnvironment: (patch) => {
        setEnv((prev) => ({ ...prev, ...patch }));
      },
      toggleDeviceEnabled: (deviceId, enabled) => {
        stateVersionRef.current += 1;
        setDevices((prev) =>
          prev.map((d) => (d.id === deviceId ? { ...d, enabled } : d))
        );
      },
      setDeviceFault: (deviceId, fault) => {
        stateVersionRef.current += 1;
        setDevices((prev) =>
          prev.map((d) => (d.id === deviceId ? { ...d, faultInjected: fault } : d))
        );
      },
      updateVulkanConfig: (patch) => {
        setVulkanConfig((prev) => ({ ...prev, ...patch }));
      },
      runBenchmark: async (scenarioId, algorithmIds) => {
        const scenario =
          SEED_BENCHMARK_SCENARIOS.find((s) => s.id === scenarioId) ||
          SEED_BENCHMARK_SCENARIOS[0];
        return handleRunBenchmark(scenario, algorithmIds);
      },
      restoreSnapshot: (snap) => {
        stateVersionRef.current += 1;
        setActiveModule(snap.activeModule);
        setPhysicsViewMode(snap.physicsViewMode);
        setIsRunning(snap.isRunning);
        setSpeedMultiplier(snap.speedMultiplier);
        setRooms(snap.rooms);
        setDevices(snap.devices);
        setPlugins(snap.plugins);
        setEnv(snap.env);
        setVulkanConfig(snap.vulkanConfig);
      },
    }),
    [handleCompilePlugin, handleResetSimulation, handleRunBenchmark, performStep]
  );

  const executorRef = useRef<SystemControlExecutor | null>(null);
  if (!executorRef.current) {
    executorRef.current = new SystemControlExecutor(
      systemControlHandlers,
      auditLoggerRef.current
    );
  }

  const syncAssistantMeta = useCallback(() => {
    setAuditEntries(auditLoggerRef.current.getEntries());
    setCanRollback(executorRef.current?.canRollback() ?? false);
  }, []);

  const handleSendAssistantMessage = useCallback(
    async (text: string) => {
      if (!aiEnabled || !executorRef.current) return;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const userMsgId = `msg-u-${Date.now()}`;
      const assistantMsgId = `msg-a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const nowIso = new Date().toISOString();

      setAssistantMessages((prev) => [
        ...prev,
        { id: userMsgId, role: 'user', content: text, timestamp: nowIso },
        {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          timestamp: nowIso,
          streaming: true,
          model: selectedModel,
        },
      ]);
      setIsAssistantStreaming(true);

      try {
        const outcome = await runAssistantTurn({
          userMessage: text,
          model: selectedModel,
          language: stateRef.current.language,
          history: geminiHistoryRef.current,
          buildContext: () =>
            buildSystemContextSnapshot(
              systemControlHandlers.getState(),
              stateVersionRef.current,
              executorRef.current?.canRollback() ?? false
            ),
          executor: executorRef.current,
          signal: controller.signal,
          onStreamText: (accumulated) => {
            setAssistantMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: accumulated } : m
              )
            );
          },
          onActionsUpdated: (actions) => {
            setAssistantMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, actions } : m))
            );
            syncAssistantMeta();
          },
        });

        geminiHistoryRef.current = outcome.updatedHistory;
        setAssistantMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: outcome.text,
                  actions: outcome.actions.length > 0 ? outcome.actions : undefined,
                  pendingConfirmations:
                    outcome.pendingConfirmations.length > 0
                      ? outcome.pendingConfirmations
                      : undefined,
                  streaming: false,
                }
              : m
          )
        );
      } catch (err) {
        if (controller.signal.aborted) {
          setAssistantMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: m.content
                      ? `${m.content}\n\n${t.assistant.requestCancelled}`
                      : t.assistant.requestCancelled,
                    streaming: false,
                  }
                : m
            )
          );
        } else {
          const message = err instanceof Error ? err.message : t.assistant.requestFailed;
          setAssistantMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, error: message, streaming: false }
                : m
            )
          );
        }
      } finally {
        setIsAssistantStreaming(false);
        syncAssistantMeta();
      }
    },
    [
      aiEnabled,
      selectedModel,
      syncAssistantMeta,
      systemControlHandlers,
      t.assistant.requestCancelled,
      t.assistant.requestFailed,
    ]
  );

  const handleTriggerPreAnswer = useCallback((question: string, answer: string) => {
    const nowIso = new Date().toISOString();
    const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setAssistantMessages((prev) => [
      ...prev,
      { id: `msg-pre-u-${uid}`, role: 'user', content: question, timestamp: nowIso },
      { id: `msg-pre-a-${uid}`, role: 'assistant', content: answer, timestamp: nowIso },
    ]);
  }, []);

  const handleCancelAssistantRequest = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleApproveConfirmation = useCallback(
    async (messageId: string, ticket: PendingConfirmation) => {
      if (!executorRef.current) return;
      const record = await executorRef.current.approveConfirmation(ticket);
      setAssistantMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          const remaining = (m.pendingConfirmations || []).filter(
            (c) => c.confirmationId !== ticket.confirmationId
          );
          const updatedActions = (m.actions || []).map((a) =>
            a.actionId === ticket.confirmationId ? record : a
          );
          return {
            ...m,
            pendingConfirmations: remaining.length > 0 ? remaining : undefined,
            actions: updatedActions,
          };
        })
      );
      syncAssistantMeta();
    },
    [syncAssistantMeta]
  );

  const handleRejectConfirmation = useCallback(
    (messageId: string, ticket: PendingConfirmation) => {
      if (!executorRef.current) return;
      const record = executorRef.current.rejectConfirmation(ticket);
      setAssistantMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          const remaining = (m.pendingConfirmations || []).filter(
            (c) => c.confirmationId !== ticket.confirmationId
          );
          const updatedActions = (m.actions || []).map((a) =>
            a.actionId === ticket.confirmationId ? record : a
          );
          return {
            ...m,
            pendingConfirmations: remaining.length > 0 ? remaining : undefined,
            actions: updatedActions,
          };
        })
      );
      syncAssistantMeta();
    },
    [syncAssistantMeta]
  );

  const handleUndoLastAction = useCallback(async () => {
    if (!executorRef.current) return;
    const res = await executorRef.current.executeBatch([
      { name: 'undo_last_action', args: {} },
    ]);
    syncAssistantMeta();
    if (res.executedRecords.length > 0) {
      setAssistantMessages((prev) => [
        ...prev,
        {
          id: `msg-undo-${Date.now()}`,
          role: 'assistant',
          content: res.executedRecords[0].message,
          actions: res.executedRecords,
          timestamp: new Date().toISOString(),
        },
      ]);
    }
  }, [syncAssistantMeta]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  if (!session) {
    return (
      <div className="relative min-h-screen overflow-hidden">
        <LavaLampBackground />
        <AuthScreen
          backendUrl={backendUrl}
          backendConnected={connection.connected}
          setupRequired={connection.setupRequired ?? false}
          onChangeBackendUrl={handleSaveAndProbeBackend}
          onAuthenticated={authenticate}
          onOpenSettings={(tab = 'appearance') => {
            setSettingsTab(tab);
            setSettingsOpen(true);
          }}
        />
        <SettingsModal
          isOpen={settingsOpen}
          initialTab={settingsTab}
          selectedModel={selectedModel}
          allowedModels={
            assistantStatus?.allowedModels ?? ASSISTANT_MODELS
          }
          onSelectModel={handleSelectModel}
          onClose={() => setSettingsOpen(false)}
        />
        <WaterDropOverlay />
      </div>
    );
  }

  return (
    <div className="relative h-screen w-screen flex flex-col text-slate-900 dark:text-slate-100 overflow-hidden">
      <LavaLampBackground />
      <div className="relative z-10 flex-1 flex flex-col min-h-0 overflow-hidden">
      <TopBar
        activeModule={activeModule}
        onSelectModule={setActiveModule}
        isRunning={isRunning}
        runDisabled={readOnly || !connection.connected}
        onToggleRun={() => setIsRunning((r) => !r)}
      />

      <StudioToolbar
        projectName={projectName}
        simTimeSec={simTimeSec}
        tickCount={tickCount}
        speedMultiplier={speedMultiplier}
        onChangeSpeed={setSpeedMultiplier}
        onStepOnce={() => { void performStep(); }}
        stepDisabled={readOnly || !connection.connected}
        onResetSimulation={handleResetSimulation}
        connection={connection}
        onOpenBackendSettings={() => setBackendModalOpen(true)}
        onOpenSettings={() => {
          setSettingsTab('appearance');
          setSettingsOpen(true);
        }}
        assistantOpen={assistantOpen}
        onToggleAssistant={() => setAssistantOpen((o) => !o)}
        session={session}
        onOpenPipeline={() => { setIsRunning(false); setDialog('pipeline'); }}
        onOpenExperiments={() => { setIsRunning(false); setDialog('experiments'); }}
        onOpenAccount={() => setDialog('account')}
        onSignOut={() => {
          abortControllerRef.current?.abort();
          setIsRunning(false);
          setDialog(null);
          void api?.logout().catch(() => undefined);
          handleResetSimulation();
          authenticate(null);
        }}
      />
      {simulation.error && (
        <p role="alert" className="shrink-0 bg-rose-100 px-5 py-2 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-100">{simulation.error}</p>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
      <main className="relative flex-1 flex min-w-0 min-h-0 overflow-hidden">
        {activeModule === StudioModule.BLUEPRINT && (
          <BlueprintDesigner
            rooms={rooms}
            portals={portals}
            devices={devices}
            onAddRoom={(room) => setRooms((prev) => [...prev, room])}
            onUpdateRoom={(roomId, patch) =>
              setRooms((prev) => prev.map((r) => (r.id === roomId ? { ...r, ...patch } : r)))
            }
            onDeleteRoom={(roomId) => {
              setRooms((prev) => prev.filter((r) => r.id !== roomId));
              setDevices((prev) => prev.filter((d) => d.roomId !== roomId));
              setPortals((prev) =>
                prev.filter((p) => p.roomId !== roomId && p.targetRoomId !== roomId)
              );
            }}
            onAddPortal={(portal) => setPortals((prev) => [...prev, portal])}
            onAddDevice={(device) => setDevices((prev) => [...prev, device])}
            onUpdateDevice={(deviceId, patch) =>
              setDevices((prev) =>
                prev.map((d) => (d.id === deviceId ? { ...d, ...patch } : d))
              )
            }
            onDeleteDevice={(deviceId) =>
              setDevices((prev) => prev.filter((d) => d.id !== deviceId))
            }
          />
        )}

        {activeModule === StudioModule.DEVICES && (
          <DevicesPanel
            devices={devices}
            rooms={rooms}
            readOnly={readOnly}
            onUpdateDevice={(deviceId, patch) =>
              setDevices((prev) =>
                prev.map((d) => (d.id === deviceId ? { ...d, ...patch } : d))
              )
            }
            onDeleteDevice={(deviceId) =>
              setDevices((prev) => prev.filter((d) => d.id !== deviceId))
            }
          >
            {api && <MusicPlayer api={api} devices={devices} />}
          </DevicesPanel>
        )}

        {activeModule === StudioModule.AUTOMATION && api && (
          <ProductDesigner
            api={api}
            rooms={rooms}
            devices={devices}
            pipeline={pipeline}
            traces={traces}
            onAddDevice={(device) => setDevices((prev) => [...prev, device])}
            onApplyPipeline={setPipeline}
          />
        )}

        {activeModule === StudioModule.PHYSICS && (
          <Suspense fallback={<p className="p-5">{prefs.language === 'tr' ? '3B görünüm yükleniyor…' : 'Loading 3D viewport…'}</p>}>
          <PhysicsViewport
            rooms={rooms}
            portals={portals}
            devices={devices}
            env={env}
            vulkanConfig={vulkanConfig}
            telemetryHistory={telemetryHistory}
            isRunning={isRunning}
            connection={connection}
            authToken={session.token}
            runId={simulation.run?.id}
            engineMode={engineMode}
            viewMode={physicsViewMode === 'physics_2d' ? 'physics_2d' : engineMode}
            onChangeViewMode={setPhysicsViewMode}
            onUpdateEnv={(patch) => setEnv((prev) => ({ ...prev, ...patch }))}
            onUpdateVulkan={(patch) => setVulkanConfig((prev) => ({ ...prev, ...patch }))}
          />
          </Suspense>
        )}

        {activeModule === StudioModule.BENCHMARKS && (
          <BenchmarkSuite
            rooms={rooms}
            api={api!}
            readOnly={readOnly}
            onRunBenchmark={handleRunBenchmark}
          />
        )}

        {!assistantOpen && (
          <QuickChatDock
            messages={assistantMessages}
            aiEnabled={aiEnabled}
            isStreaming={isAssistantStreaming}
            onSendMessage={handleSendAssistantMessage}
            onCancelRequest={handleCancelAssistantRequest}
            onOpenFullPanel={() => setAssistantOpen(true)}
            onApproveConfirmation={handleApproveConfirmation}
            onRejectConfirmation={handleRejectConfirmation}
          />
        )}
      </main>

      <AssistantPanel
        isOpen={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        aiEnabled={aiEnabled}
        onToggleAiEnabled={() => setAiEnabled((v) => !v)}
        selectedModel={selectedModel}
        onSelectModel={handleSelectModel}
        serverStatus={assistantStatus}
        messages={assistantMessages}
        auditEntries={auditEntries}
        isStreaming={isAssistantStreaming}
        isRunning={isRunning}
        speedMultiplier={speedMultiplier}
        plugins={plugins}
        canRollback={canRollback}
        onSendMessage={handleSendAssistantMessage}
        onTriggerPreAnswer={handleTriggerPreAnswer}
        onCancelRequest={handleCancelAssistantRequest}
        onResetChat={() => {
          abortControllerRef.current?.abort();
          geminiHistoryRef.current = [];
          setAssistantMessages([]);
        }}
        onClearAuditLog={() => {
          auditLoggerRef.current.clear();
          setAuditEntries([]);
        }}
        onApproveConfirmation={handleApproveConfirmation}
        onRejectConfirmation={handleRejectConfirmation}
        onUndoLastAction={handleUndoLastAction}
      />
      </div>

      {backendModalOpen && <BackendSettingsModal
          isOpen
          onClose={() => setBackendModalOpen(false)}
          connection={connection}
          onSaveAndProbe={handleSaveAndProbeBackend}
        />}

      {api && dialog === 'pipeline' && <PipelineDialog api={api} pipeline={pipeline}
        devices={devices} readOnly={readOnly} onApply={setPipeline} onClose={() => setDialog(null)} />}
      {api && dialog === 'experiments' && <ExperimentDialog api={api} currentRun={simulation.run?.id}
        readOnly={readOnly} onClose={() => setDialog(null)} onDisplay={(history, second, resume) => {
          simulation.display(history, second, resume);
          setActiveModule(StudioModule.PHYSICS);
          setPhysicsViewMode('three_3d');
        }} />}
      {api && dialog === 'account' && <AccountDialog api={api} session={session} onSession={authenticate} onClose={() => setDialog(null)} />}

      <SettingsModal
        isOpen={settingsOpen}
        initialTab={settingsTab}
        selectedModel={selectedModel}
        allowedModels={
          assistantStatus?.allowedModels ?? ASSISTANT_MODELS
        }
        onSelectModel={handleSelectModel}
        onClose={() => setSettingsOpen(false)}
        api={api}
        backendUrl={backendUrl}
      />
      </div>
      <WaterDropOverlay />
    </div>
  );
}
