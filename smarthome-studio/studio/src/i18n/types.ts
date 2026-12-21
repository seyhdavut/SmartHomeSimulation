import { DeviceType, StudioModule } from '../types/studio';

export type LanguageCode =
  | 'en'
  | 'tr'
  | 'pl'
  | 'ru'
  | 'zh'
  | 'es'
  | 'hi'
  | 'ar'
  | 'fr'
  | 'pt'
  | 'ja'
  | 'de';

export interface LanguageOption {
  code: LanguageCode;
  nativeName: string;
  englishName: string;
  dir: 'ltr' | 'rtl';
}

export const LANGUAGE_LIST: LanguageOption[] = [
  { code: 'en', nativeName: 'English', englishName: 'English', dir: 'ltr' },
  { code: 'tr', nativeName: 'Türkçe', englishName: 'Turkish', dir: 'ltr' },
  { code: 'pl', nativeName: 'Polski', englishName: 'Polish', dir: 'ltr' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian', dir: 'ltr' },
  { code: 'zh', nativeName: '简体中文', englishName: 'Chinese (Simplified)', dir: 'ltr' },
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', dir: 'ltr' },
  { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', dir: 'ltr' },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', dir: 'rtl' },
  { code: 'fr', nativeName: 'Français', englishName: 'French', dir: 'ltr' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese', dir: 'ltr' },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese', dir: 'ltr' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German', dir: 'ltr' },
];

export interface PreAnswerItem {
  id: string;
  question: string;
  answer: string;
}

export interface TranslationBundle {
  meta: {
    languageName: string;
    appTitle: string;
  };
  nav: Record<StudioModule, string> & {
    runSimulation: string;
    pauseSimulation: string;
  };
  toolbar: {
    projectName: string;
    simTime: string;
    tick: string;
    step: string;
    stepTitle: string;
    reset: string;
    resetTitle: string;
    javaConnected: string;
    localMode: string;
    aiAssistant: string;
    settings: string;
    signOut: string;
  };
  auth: {
    kicker: string;
    title: string;
    subtitle: string;
    features: {
      floorPlanTitle: string;
      floorPlanDesc: string;
      sdkTitle: string;
      sdkDesc: string;
      cfdTitle: string;
      cfdDesc: string;
      benchTitle: string;
      benchDesc: string;
    };
    signInTab: string;
    createAccountTab: string;
    devNameLabel: string;
    devNamePlaceholder: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    confirmPasswordLabel: string;
    confirmPasswordPlaceholder: string;
    showPassword: string;
    hidePassword: string;
    authenticating: string;
    signInBtn: string;
    createAccountBtn: string;
    openLocalPreview: string;
    showBackendUrl: string;
    hideBackendUrl: string;
    validation: {
      emailRequired: string;
      emailInvalid: string;
      passwordRequired: string;
      passwordMin: string;
      nameMin: string;
      passwordMismatch: string;
    };
  };
  settings: {
    title: string;
    subtitle: string;
    close: string;
    resetDefaults: string;
    tabs: {
      appearance: string;
      language: string;
      rendering: string;
    };
    rendering: {
      sectionTitle: string;
      sectionDesc: string;
      threeJs: { name: string; desc: string };
      vulkan: { name: string; desc: string };
      vulkanUnavailable: string;
      restarting: string;
      restartError: string;
    };
    languageSectionTitle: string;
    languageSectionDesc: string;
    themeSectionTitle: string;
    themeSectionDesc: string;
    backgroundSectionTitle: string;
    backgroundSectionDesc: string;
    effectsSectionTitle: string;
    glassLabel: string;
    glassOptions: {
      subtle: string;
      frosted: string;
      crisp: string;
    };
    reducedMotionLabel: string;
    reducedMotionDesc: string;
    activeLabel: string;
    aiModelSectionTitle: string;
    aiModelSectionDesc: string;
    testConnectionBtn: string;
    testingConnection: string;
    testConnectionOk: string;
    aiModels: {
      'gemini-4-hydrogen': { name: string; desc: string };
      'gemini-3.1-flash-lite': { name: string; desc: string };
    };
    themes: Record<
      'cyber-neon' | 'emerald-net' | 'amber-forge' | 'crimson-pulse' | 'arctic-cobalt' | 'ivory-daylight',
      { name: string; desc: string }
    >;
    backgrounds: Record<
      'lava-lamp' | 'cyber-net' | 'aurora-waves' | 'starfield-warp' | 'clean-obsidian',
      { name: string; desc: string }
    >;
  };
  blueprint: {
    toolsHeading: string;
    tools: {
      select: string;
      drawRoom: string;
      addDoor: string;
      addWindow: string;
      addVent: string;
    };
    paletteHeading: string;
    totalCount: string;
    paletteHint: string;
    insertInto: string;
    modePrefix: string;
    modes: {
      drawRoom: string;
      placeDevice: string;
      placeDoor: string;
      placeWindow: string;
      placeVent: string;
      select: string;
    };
    zoomOut: string;
    zoomIn: string;
    resetZoom: string;
    buildingSummary: string;
    area: string;
    zones: string;
    devices: string;
    deviceInspector: string;
    deviceName: string;
    xPos: string;
    yPos: string;
    devicePowered: string;
    enabled: string;
    disabled: string;
    faultMode: string;
    faultOptions: {
      none: string;
      sensor_drift: string;
      stuck_valve: string;
      packet_loss: string;
    };
    zoneInspector: string;
    zoneName: string;
    setpoint: string;
    wallRValue: string;
    simulatedOccupants: string;
    ambientTemp: string;
    co2Level: string;
    airExchange: string;
    netThermalFlux: string;
    selectHint: string;
    defaultRoomName: string;
  };
  devices: {
    title: string;
    subtitle: string;
    activeDevices: string;
    aggregateLoad: string;
    activeFaults: string;
    searchPlaceholder: string;
    searchAria: string;
    filters: {
      all: string;
      sensors: string;
      actuators: string;
      allZones: string;
    };
    columns: {
      device: string;
      zone: string;
      telemetry: string;
      power: string;
      rate: string;
      faultSimulation: string;
      actions: string;
    };
    empty: string;
    actuator: string;
    sensor: string;
    unassigned: string;
    offline: string;
    faultShort: {
      none: string;
      sensor_drift: string;
      stuck_valve: string;
      packet_loss: string;
    };
    catalog: Partial<Record<DeviceType, string>>;
  };
  automation: {
    heading: string;
    newBtn: string;
    classNameLabel: string;
    cancel: string;
    create: string;
    classErrorPrefix: string;
    classExistsError: string;
    active: string;
    off: string;
    modifiedNote: string;
    compiling: string;
    compileDeploy: string;
    paramTuning: string;
    traceDebugger: string;
    eventsCount: string;
    traceEmpty: string;
    pluginDescriptions: Record<string, string>;
    paramLabels: Record<string, string>;
    validationErrors: {
      emptySource: string;
      classMismatch: string;
      missingOnTick: string;
      unbalancedBraces: string;
      verified: string;
    };
  };
  physics: {
    envBoundary: string;
    outdoorTemp: string;
    windVelocity: string;
    solarIrradiance: string;
    fieldPasses: string;
    passes: {
      thermalHeatmapPass: string;
      airflowVectorPass: string;
      co2DispersionPass: string;
      humidityFieldPass: string;
      lightFieldPass: string;
      wallOcclusionCulling: string;
    };
    framebuffer: string;
    voxelGrid: string;
    javaVulkanGraph: string;
    inspectVulkan: string;
    views: {
      three_3d: string;
      vulkan_pipeline: string;
      physics_2d: string;
    };
    telemetryChartTitle: string;
    legendIndoor: string;
    legendTarget: string;
    legendOutdoor: string;
    three: {
      pipelineTitle: string;
      drawCalls: string;
      tris: string;
      frame: string;
      meshes: string;
      softwareGl: string;
      hardwareGpu: string;
      clear: string;
      controlsTitle: string;
      presets: {
        isometric: string;
        top_down: string;
        cutaway: string;
        interior: string;
      };
      cutaway: string;
      thermal: string;
      airflow: string;
      wireframe: string;
    };
    vulkan: {
      title: string;
      subtitle: string;
      syncing: string;
      syncBtn: string;
      gpuBudget: string;
      voxelCells: string;
      swapchainExtent: string;
      estVram: string;
      cmdHash: string;
      dagTitle: string;
      throughput: string;
      bypassed: string;
      on: string;
      off: string;
      descriptorsTitle: string;
      dispatchTitle: string;
      workgroup: string;
      passVram: string;
      stageDuration: string;
      kernelSource: string;
      swapchainConfigTitle: string;
      presentMode: string;
      colorFormat: string;
      asyncCompute: string;
      validationLayers: string;
      co2Raymarch: string;
      hizCulling: string;
      stages: Record<string, { name: string; desc: string }>;
    };
  };
  benchmarks: {
    scenarioHeading: string;
    algorithmsHeading: string;
    selectOneError: string;
    running: string;
    runBtn: string;
    evaluatingSubtitle: string;
    exportCsv: string;
    columns: {
      algorithm: string;
      energy: string;
      comfortDrift: string;
      peakLoad: string;
      tickTime: string;
      settling: string;
      oscillation: string;
    };
    empty: string;
    chartTitle: string;
    chartSubtitle: string;
    scenarios: Record<string, { name: string; desc: string }>;
  };
  backendModal: {
    title: string;
    description: string;
    baseUrlLabel: string;
    connectionState: string;
    connectedState: string;
    localState: string;
    runtime: string;
    renderer: string;
    persistence: string;
    close: string;
    probing: string;
    saveBtn: string;
  };
  assistant: {
    title: string;
    statusDisabled: string;
    statusConnected: string;
    statusStandby: string;
    simRunning: string;
    simPaused: string;
    pluginsSuffix: string;
    undo: string;
    tabs: {
      chat: string;
      audit: string;
    };
    disabledNotice: string;
    welcomeIntro: string;
    suggestedHeading: string;
    rulesHeading: string;
    preAnswersHeading: string;
    suggestedCommands: string[];
    rulesSummary: {
      l0: string;
      l1: string;
      l2: string;
      l3: string;
    };
    preAnswers: PreAnswerItem[];
    riskBadges: {
      l0: string;
      l1: string;
      l2: string;
      l3: string;
    };
    analyzing: string;
    confirmRequired: string;
    confirmExecute: string;
    cancel: string;
    composerPlaceholderEnabled: string;
    composerPlaceholderDisabled: string;
    stop: string;
    send: string;
    auditSubtitle: string;
    clearLog: string;
    auditEmpty: string;
    requestCancelled: string;
    requestFailed: string;
    quickBar: {
      miniLabel: string;
      miniTitle: string;
      chatHistory: string;
      openFull: string;
      minimize: string;
      you: string;
      assistant: string;
      oldChat: string;
      emptyHistory: string;
      inputPlaceholder: string;
      disabledPlaceholder: string;
      confirm: string;
      cancel: string;
    };
    rules: {
      emptyCommand: string;
      tooLong: string;
      injectionBlocked: string;
      prohibitedOp: string;
      unregisteredFn: string;
      permissionDenied: string;
      invalidPayload: string;
      unsupportedParam: string;
      missingParam: string;
      unknownModule: string;
      pluginCompileError: string;
      pluginDirtyWarning: string;
      unmetDependency: string;
      noThermistorsWarning: string;
      noRooms: string;
      alreadyRunning: string;
      alreadyPaused: string;
      sectionNotPlugin: string;
      unknownPlugin: string;
      disablingPidWarning: string;
      unknownParam: string;
      paramOutOfBounds: string;
      roomNotFound: string;
      envParamRequired: string;
      deviceNotFound: string;
      lastThermistorWarning: string;
      renderParamRequired: string;
      unknownScenario: string;
      unknownAlgorithm: string;
      noUndoAvailable: string;
      duplicateBlocked: string;
      validatedReason: string;
      wrongSession: string;
      confirmationExpired: string;
      stateChangedManually: string;
    };
    executor: {
      skippedStep: string;
      awaitingConfirmTitle: string;
      awaitingConfirmReason: string;
      impactReset: string;
      impactFault: string;
      impactGeneric: string;
      cancelledAction: string;
      cancelledByUser: string;
      systemStateMsg: string;
      listedModulesMsg: string;
      depsSatisfied: string;
      depsUnmet: string;
      perfMetricsMsg: string;
      logsMsg: string;
      navigatedWithMode: string;
      navigatedTo: string;
      simStarted: string;
      simResumed: string;
      simPaused: string;
      simStopped: string;
      steppedMsg: string;
      speedSetMsg: string;
      activatedMsg: string;
      deactivatedMsg: string;
      paramUpdatedMsg: string;
      compiledMsg: string;
      compileFailedMsg: string;
      roomTempSetMsg: string;
      envUpdatedMsg: string;
      deviceEnabledMsg: string;
      deviceDisabledMsg: string;
      renderUpdatedMsg: string;
      benchmarkExecutedMsg: string;
      rolledBackMsg: string;
      resetMsg: string;
      faultClearedMsg: string;
      faultInjectedMsg: string;
    };
    fnTitles: Record<string, string>;
    serverErrors: {
      rateLimit: string;
      notConfigured: string;
      unsupportedModel: string;
      invalidContents: string;
      err403: string;
      err400: string;
      err429: string;
      err404: string;
      err503: string;
      generic: string;
    };
  };
}
