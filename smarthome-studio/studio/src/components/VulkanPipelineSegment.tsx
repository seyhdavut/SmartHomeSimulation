import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Layers,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import {
  BackendConnectionState,
  Room,
  VulkanRenderConfig,
} from '../types/studio';
import { computeVulkanPipelineProfile } from '../engine/renderPipeline';
import { errorMessage, studioApi } from '../api/client';

interface VulkanPipelineSegmentProps {
  rooms: Room[];
  vulkanConfig: VulkanRenderConfig;
  connection: BackendConnectionState;
  authToken: string;
  runId?: string;
  onUpdateVulkan: (patch: Partial<VulkanRenderConfig>) => void;
}

const QUEUE_BADGE_STYLES: Record<'TRANSFER' | 'COMPUTE' | 'GRAPHICS', string> = {
  TRANSFER: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  COMPUTE: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300',
  GRAPHICS: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
};

export const VulkanPipelineSegment: React.FC<VulkanPipelineSegmentProps> = ({
  rooms,
  vulkanConfig,
  connection,
  authToken,
  runId,
  onUpdateVulkan,
}) => {
  const { prefs, t, themeSpec } = usePreferences();
  const tr = prefs.language === 'tr';
  const api = useMemo(() => studioApi(connection.baseUrl, authToken), [connection.baseUrl, authToken]);
  const profile = useMemo(
    () => computeVulkanPipelineProfile(rooms, vulkanConfig),
    [rooms, vulkanConfig]
  );

  const [selectedStageId, setSelectedStageId] = useState<string>(profile.stages[1].id);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob>();
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewRoom, setPreviewRoom] = useState(rooms[0]?.id ?? '');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  useEffect(() => {
    if (!previewBlob) { setPreviewUrl(''); return; }
    const url = URL.createObjectURL(previewBlob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [previewBlob]);

  const selectedStage =
    profile.stages.find((s) => s.id === selectedStageId) || profile.stages[0];

  const getLocalizedStage = (stage: (typeof profile.stages)[number]) => {
    const loc = t.physics.vulkan.stages[stage.id];
    return {
      name: loc?.name || stage.name,
      desc: loc?.desc || stage.description,
    };
  };

  const selectedStageLoc = getLocalizedStage(selectedStage);

  const handleSyncPipeline = async () => {
    setSyncing(true);
    try {
      const report = await api.vulkan();
      setSyncNotice(report ? report.device + ' · ERROR ' + report.errors + ' · WARNING ' + report.warnings
        : (tr ? 'Bu Java sürümü için GPU testi kaydı yok.' : 'No GPU test recorded for this Java build.'));
    } catch (error) { setSyncNotice(errorMessage(error)); }
    finally { setSyncing(false); }
  };

  const renderPreview = async () => {
    if (!runId || !previewRoom) return;
    setPreviewBusy(true);
    setPreviewError('');
    try { setPreviewBlob(await api.vulkanPreview(runId, previewRoom)); }
    catch (error) { setPreviewError(errorMessage(error)); }
    finally { setPreviewBusy(false); }
  };

  const toggleStagePass = (stageId: string) => {
    if (stageId === 'vk-stage-thermal-compute') {
      onUpdateVulkan({ thermalHeatmapPass: !vulkanConfig.thermalHeatmapPass });
    } else if (stageId === 'vk-stage-airflow-cfd') {
      onUpdateVulkan({ airflowVectorPass: !vulkanConfig.airflowVectorPass });
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-5 gap-5 bg-transparent text-slate-900 dark:text-slate-100">
      {/* Header & Summary KPI Strip */}
      <div className="studio-glass-panel rounded-xl border p-4 shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-fuchsia-500 dark:text-fuchsia-400" />
              <h2 className="text-sm font-semibold">
                {t.physics.vulkan.title}
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              {tr ? 'Aşağıdaki grafik Studio’nun render tahminlerini gösterir. Yerel GPU testi ve kare Java’dan gelir.'
                : 'The graph below shows Studio render estimates. The native GPU test and preview frame come from Java.'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {syncNotice && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded-lg px-2.5 py-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {syncNotice}
              </span>
            )}
            <button
              type="button"
              onClick={handleSyncPipeline}
              disabled={syncing}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg disabled:opacity-60 transition-colors ${themeSpec.primaryBtnClass}`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? (tr ? 'Kontrol ediliyor…' : 'Checking…') : (tr ? 'Vulkan test sonucu' : 'Check Vulkan test')}</span>
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <label>
            {tr ? 'Vulkan önizleme odası' : 'Vulkan preview room'}
            <select className="ml-2 rounded border bg-white px-1.5 py-1 dark:bg-slate-950"
              value={previewRoom} onChange={event => { setPreviewRoom(event.target.value); setPreviewBlob(undefined); }}>
              {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
            </select>
          </label>
          <button type="button" className="rounded border px-2 py-1 disabled:opacity-50"
            disabled={!runId || !previewRoom || previewBusy} onClick={() => { void renderPreview(); }}>
            {tr ? 'Yerel Vulkan karesini oluştur' : 'Render native Vulkan frame'}
          </button>
          {!runId && <span>{tr ? 'Önce bir Java adımı çalıştırın.' : 'Run a Java simulation step first.'}</span>}
        </div>
        {previewError && <p role="alert" className="mt-2 text-xs text-rose-500">{previewError}</p>}
        {previewUrl && <img className="mt-3 w-full max-w-xl rounded-md" src={previewUrl}
          alt={tr ? 'Java Vulkan motorunun oluşturduğu oda' : 'Room rendered by the Java Vulkan engine'} />}

        {/* 5 Engineering Metric Cells */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="studio-glass-card rounded-lg border p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.physics.vulkan.gpuBudget}
            </div>
            <div className={`mt-1 text-base font-mono font-semibold tabular-nums ${themeSpec.accentTextClass}`}>
              {profile.totalFrameTimeUs} <span className="text-xs text-slate-500 dark:text-slate-400 normal-case">µs</span>
            </div>
          </div>

          <div className="studio-glass-card rounded-lg border p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.physics.vulkan.voxelCells}
            </div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums text-fuchsia-600 dark:text-fuchsia-300">
              {profile.voxelCount.toLocaleString()}
            </div>
          </div>

          <div className="studio-glass-card rounded-lg border p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.physics.vulkan.swapchainExtent}
            </div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums">
              {profile.swapchainExtent.width}×{profile.swapchainExtent.height}
            </div>
          </div>

          <div className="studio-glass-card rounded-lg border p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.physics.vulkan.estVram}
            </div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-300">
              {profile.vramEstimateMb.toFixed(1)} MB
            </div>
          </div>

          <div className="studio-glass-card rounded-lg border p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.physics.vulkan.cmdHash}
            </div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-300">
              {profile.commandBufferHash}
            </div>
          </div>
        </div>
      </div>

      {/* Render Graph DAG Pipeline Stages */}
      <div className="studio-glass-panel rounded-xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${themeSpec.accentTextClass}`}>
            <Layers className="w-3.5 h-3.5" />
            <span>{t.physics.vulkan.dagTitle}</span>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {t.physics.vulkan.throughput}: {profile.computeThroughputGflops} GFLOP/s · {connection.vulkanDevice}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 items-stretch">
          {profile.stages.map((stage, idx) => {
            const isSelected = stage.id === selectedStage.id;
            const canToggle =
              stage.id === 'vk-stage-thermal-compute' ||
              stage.id === 'vk-stage-airflow-cfd';
            const stageLoc = getLocalizedStage(stage);

            return (
              <div key={stage.id} className="flex items-stretch gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedStageId(stage.id)}
                  className={`flex-1 min-w-0 text-left rounded-xl border p-3 transition-all flex flex-col justify-between overflow-hidden ${
                    isSelected
                      ? themeSpec.chipActiveClass
                      : 'studio-glass-card hover:brightness-110'
                  } ${!stage.enabled ? 'opacity-55' : ''}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        PASS 0{stage.order}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-semibold whitespace-nowrap ${
                          QUEUE_BADGE_STYLES[stage.queueFamily]
                        }`}
                      >
                        {stage.queueFamily}
                      </span>
                    </div>
                    <div className="mt-2 text-xs font-semibold leading-snug">
                      {stageLoc.name}
                    </div>
                    <div
                      className="mt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate"
                      title={stage.shaderFile}
                    >
                      {stage.shaderFile}
                    </div>
                  </div>

                  <div className="mt-3 pt-2 border-t border-slate-300/70 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className={stage.enabled ? themeSpec.accentTextClass : 'text-slate-500'}>
                      {stage.enabled ? `${stage.execTimeUs} µs` : t.physics.vulkan.bypassed}
                    </span>
                    {canToggle && (
                      <span
                        role="switch"
                        aria-checked={stage.enabled}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleStagePass(stage.id);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[9px] cursor-pointer border ${
                          stage.enabled
                            ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300 bg-emerald-500/15'
                            : 'border-slate-400 dark:border-slate-600 text-slate-600 dark:text-slate-400 bg-slate-200 dark:bg-slate-800/70'
                        }`}
                      >
                        {stage.enabled ? t.physics.vulkan.on : t.physics.vulkan.off}
                      </span>
                    )}
                  </div>
                </button>
                {idx < profile.stages.length - 1 && (
                  <div className="hidden md:flex items-center opacity-60 shrink-0">
                    <ArrowRight className={`w-3.5 h-3.5 ${themeSpec.accentTextClass}`} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Split: Selected Stage Inspector + Swapchain / Physical Device Config */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Stage Shader & Descriptor Inspector */}
        <div className="studio-glass-panel xl:col-span-2 rounded-xl border p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className={`w-4 h-4 ${themeSpec.accentTextClass}`} />
              <h3 className="text-sm font-semibold">
                Pass 0{selectedStage.order}: {selectedStageLoc.name}
              </h3>
            </div>
            <span className="font-mono text-[11px] text-fuchsia-600 dark:text-fuchsia-300">
              {selectedStage.vulkanEntry}
            </span>
          </div>

          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            {selectedStageLoc.desc}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="studio-glass-card rounded-lg border p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                {t.physics.vulkan.descriptorsTitle}
              </div>
              <ul className={`space-y-1.5 font-mono text-[11px] ${themeSpec.accentTextClass}`}>
                {selectedStage.descriptorSets.map((desc) => (
                  <li key={desc} className="truncate">
                    • {desc}
                  </li>
                ))}
              </ul>
            </div>

            <div className="studio-glass-card rounded-lg border p-3 space-y-2">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.physics.vulkan.dispatchTitle}
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">{t.physics.vulkan.workgroup}</span>
                <span>{selectedStage.workgroupSize}</span>
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">{t.physics.vulkan.passVram}</span>
                <span className="text-emerald-600 dark:text-emerald-300">
                  {selectedStage.vramMb.toFixed(1)} MB
                </span>
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">{t.physics.vulkan.stageDuration}</span>
                <span className={themeSpec.accentTextClass}>{selectedStage.execTimeUs} µs</span>
              </div>
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              {t.physics.vulkan.kernelSource} ({selectedStage.shaderFile})
            </div>
            <pre className="rounded-lg border border-slate-300 dark:border-white/15 bg-slate-900 dark:bg-[#050811] p-3 text-[11px] font-mono text-cyan-100 overflow-x-auto leading-relaxed">
              {selectedStage.glslSnippet}
            </pre>
          </div>
        </div>

        {/* Vulkan Device & Swapchain Controls */}
        <div className="studio-glass-panel rounded-xl border p-4 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-fuchsia-500 dark:text-fuchsia-400" />
            <h3 className="text-sm font-semibold">
              {t.physics.vulkan.swapchainConfigTitle}
            </h3>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label htmlFor="vk-present-mode" className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                {t.physics.vulkan.presentMode}
              </label>
              <select
                id="vk-present-mode"
                value={vulkanConfig.presentMode}
                onChange={(e) =>
                  onUpdateVulkan({
                    presentMode: e.target.value as VulkanRenderConfig['presentMode'],
                  })
                }
                className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0B101D] border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-slate-900 dark:text-slate-100"
              >
                <option value="MAILBOX">VK_PRESENT_MODE_MAILBOX_KHR</option>
                <option value="FIFO">VK_PRESENT_MODE_FIFO_KHR</option>
                <option value="IMMEDIATE">VK_PRESENT_MODE_IMMEDIATE_KHR</option>
              </select>
            </div>

            <div>
              <label htmlFor="vk-color-format" className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                {t.physics.vulkan.colorFormat}
              </label>
              <select
                id="vk-color-format"
                value={vulkanConfig.colorFormat}
                onChange={(e) =>
                  onUpdateVulkan({
                    colorFormat: e.target.value as VulkanRenderConfig['colorFormat'],
                  })
                }
                className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0B101D] border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-slate-900 dark:text-slate-100"
              >
                <option value="VK_FORMAT_R16G16B16A16_SFLOAT">R16G16B16A16_SFLOAT (HDR)</option>
                <option value="VK_FORMAT_B8G8R8A8_SRGB">B8G8R8A8_SRGB (8-bit)</option>
              </select>
            </div>

            <div className="pt-2 border-t border-slate-300/70 dark:border-slate-800 space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                <span>{t.physics.vulkan.asyncCompute}</span>
                <input
                  type="checkbox"
                  checked={vulkanConfig.asyncComputeQueue}
                  onChange={(e) => onUpdateVulkan({ asyncComputeQueue: e.target.checked })}
                  className="accent-fuchsia-500"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                <span>{t.physics.vulkan.validationLayers}</span>
                <input
                  type="checkbox"
                  checked={vulkanConfig.validationLayers}
                  onChange={(e) => onUpdateVulkan({ validationLayers: e.target.checked })}
                  className="accent-cyan-500"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                <span>{t.physics.vulkan.co2Raymarch}</span>
                <input
                  type="checkbox"
                  checked={vulkanConfig.co2DispersionPass}
                  onChange={(e) => onUpdateVulkan({ co2DispersionPass: e.target.checked })}
                  className="accent-amber-500"
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                <span>{t.physics.vulkan.hizCulling}</span>
                <input
                  type="checkbox"
                  checked={vulkanConfig.wallOcclusionCulling}
                  onChange={(e) => onUpdateVulkan({ wallOcclusionCulling: e.target.checked })}
                  className="accent-cyan-500"
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
