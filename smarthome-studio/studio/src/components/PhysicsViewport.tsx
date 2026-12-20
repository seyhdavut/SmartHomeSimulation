import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Cpu, Grid } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import {
  BackendConnectionState,
  EnvironmentConfig,
  RenderViewMode,
  Room,
  TelemetryPoint,
  VirtualDevice,
  VulkanRenderConfig,
  WallPortal,
} from '../types/studio';
import { computeVulkanPipelineProfile } from '../engine/renderPipeline';
import { ThreeRenderPipeline } from './ThreeRenderPipeline';
import { VulkanPipelineSegment } from './VulkanPipelineSegment';

interface PhysicsViewportProps {
  rooms: Room[];
  portals: WallPortal[];
  devices: VirtualDevice[];
  env: EnvironmentConfig;
  vulkanConfig: VulkanRenderConfig;
  telemetryHistory: TelemetryPoint[];
  isRunning: boolean;
  connection: BackendConnectionState;
  authToken: string;
  runId?: string;
  /** Fixed 3D engine, chosen once in Settings → Rendering and enforced server-side; cannot be toggled per click. */
  engineMode: 'three_3d' | 'vulkan_pipeline';
  viewMode?: RenderViewMode;
  onChangeViewMode?: (mode: RenderViewMode) => void;
  onUpdateEnv: (patch: Partial<EnvironmentConfig>) => void;
  onUpdateVulkan: (patch: Partial<VulkanRenderConfig>) => void;
}

function tempToThermalColor(tempC: number, alpha = 0.55): string {
  const t = Math.max(0, Math.min(1, (tempC - 12) / 18));
  if (t < 0.5) {
    const k = t * 2;
    const r = Math.round(28 + k * (16 - 28));
    const g = Math.round(78 + k * (152 - 78));
    const b = Math.round(168 + k * (129 - 168));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const k = (t - 0.5) * 2;
  const r = Math.round(16 + k * (220 - 16));
  const g = Math.round(152 + k * (68 - 152));
  const b = Math.round(129 + k * (38 - 129));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function humidityOverlayColor(humidityPct: number): string {
  const alpha = Math.min(0.4, Math.max(0.04, (humidityPct - 30) / 140));
  return `rgba(14, 165, 233, ${alpha})`;
}

function luxOverlayColor(lux: number): string {
  const alpha = Math.min(0.42, Math.max(0.03, (lux - 80) / 900));
  return `rgba(250, 204, 21, ${alpha})`;
}

export const PhysicsViewport: React.FC<PhysicsViewportProps> = ({
  rooms,
  portals,
  devices,
  env,
  vulkanConfig,
  telemetryHistory,
  isRunning,
  connection,
  authToken,
  runId,
  engineMode,
  viewMode: controlledViewMode,
  onChangeViewMode,
  onUpdateEnv,
  onUpdateVulkan,
}) => {
  const { t, themeSpec } = usePreferences();
  const [internalViewMode, setInternalViewMode] = useState<RenderViewMode>(engineMode);
  const viewMode = controlledViewMode ?? internalViewMode;
  const setViewMode = (mode: RenderViewMode) => {
    setInternalViewMode(mode);
    onChangeViewMode?.(mode);
  };
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const vulkanSummary = useMemo(
    () => computeVulkanPipelineProfile(rooms, vulkanConfig),
    [rooms, vulkanConfig]
  );

  // Render 2D thermal & airflow physics canvas when active
  useEffect(() => {
    if (viewMode !== 'physics_2d') return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;

      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = themeSpec.isLight
        ? 'rgba(241, 245, 249, 0.20)'
        : 'rgba(7, 11, 19, 0.14)';
      ctx.fillRect(0, 0, w, h);

      const maxX = Math.max(14, ...rooms.map((r) => r.x + r.width + 1));
      const maxY = Math.max(14, ...rooms.map((r) => r.y + r.height + 1));
      const scale = Math.min((w - 48) / maxX, (h - 48) / maxY);
      const ox = 24;
      const oy = 24;

      for (const room of rooms) {
        const rx = ox + room.x * scale;
        const ry = oy + room.y * scale;
        const rw = room.width * scale;
        const rh = room.height * scale;

        const field = room.field;
        if (vulkanConfig.thermalHeatmapPass && field) {
          const cellW = rw / field.cols;
          const cellH = rh / field.rows;
          for (let row = 0; row < field.rows; row += 1) {
            for (let col = 0; col < field.cols; col += 1) {
              const cell = field.cells[row * field.cols + col];
              ctx.fillStyle = tempToThermalColor(cell.tempC);
              ctx.fillRect(rx + col * cellW, ry + row * cellH, cellW + 0.5, cellH + 0.5);
            }
          }
        } else if (vulkanConfig.thermalHeatmapPass) {
          const grad = ctx.createRadialGradient(
            rx + rw * 0.5,
            ry + rh * 0.5,
            4,
            rx + rw * 0.5,
            ry + rh * 0.5,
            Math.max(rw, rh) * 0.8
          );
          grad.addColorStop(0, tempToThermalColor(room.currentTempC + 0.4));
          grad.addColorStop(1, tempToThermalColor(room.currentTempC - 0.6));
          ctx.fillStyle = grad;
          ctx.fillRect(rx, ry, rw, rh);
        } else {
          ctx.fillStyle = themeSpec.roomFillHex;
          ctx.fillRect(rx, ry, rw, rh);
        }

        if (vulkanConfig.co2DispersionPass) {
          const co2Alpha = Math.min(0.45, Math.max(0.04, (room.co2Ppm - 400) / 1400));
          ctx.fillStyle = `rgba(245, 158, 11, ${co2Alpha})`;
          ctx.fillRect(rx, ry, rw, rh);
        }

        if (vulkanConfig.humidityFieldPass && field) {
          const cellW = rw / field.cols;
          const cellH = rh / field.rows;
          for (let row = 0; row < field.rows; row += 1) {
            for (let col = 0; col < field.cols; col += 1) {
              const cell = field.cells[row * field.cols + col];
              ctx.fillStyle = humidityOverlayColor(cell.humidityPct);
              ctx.fillRect(rx + col * cellW, ry + row * cellH, cellW + 0.5, cellH + 0.5);
            }
          }
        }

        if (vulkanConfig.lightFieldPass && field) {
          const cellW = rw / field.cols;
          const cellH = rh / field.rows;
          for (let row = 0; row < field.rows; row += 1) {
            for (let col = 0; col < field.cols; col += 1) {
              const cell = field.cells[row * field.cols + col];
              ctx.fillStyle = luxOverlayColor(cell.lux);
              ctx.fillRect(rx + col * cellW, ry + row * cellH, cellW + 0.5, cellH + 0.5);
            }
          }
        }

        ctx.strokeStyle = themeSpec.isLight
          ? vulkanConfig.wallOcclusionCulling
            ? '#64748b'
            : '#94a3b8'
          : vulkanConfig.wallOcclusionCulling
            ? '#475569'
            : '#334155';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rx, ry, rw, rh);

        ctx.fillStyle = themeSpec.isLight && !vulkanConfig.thermalHeatmapPass ? '#0f172a' : '#F8FAFC';
        ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(room.name, rx + 8, ry + 18);

        ctx.fillStyle = themeSpec.isLight && !vulkanConfig.thermalHeatmapPass ? '#1e293b' : '#E2E8F0';
        ctx.font = '600 12px "JetBrains Mono", monospace';
        ctx.fillText(`${room.currentTempC.toFixed(1)}°C`, rx + 8, ry + 36);

        ctx.fillStyle = themeSpec.isLight && !vulkanConfig.thermalHeatmapPass ? '#475569' : '#CBD5E1';
        ctx.font = '400 10px "JetBrains Mono", monospace';
        ctx.fillText(
          `${room.airflowAch.toFixed(2)} ACH · ${room.co2Ppm} ppm`,
          rx + 8,
          ry + 52
        );
      }

      if (vulkanConfig.airflowVectorPass) {
        ctx.strokeStyle = themeSpec.accentHex;
        ctx.fillStyle = themeSpec.accentHex;
        ctx.shadowBlur = 0;
        ctx.lineWidth = 1.25;

        for (const room of rooms) {
          if (!room.field) continue;
          const rx = ox + room.x * scale;
          const ry = oy + room.y * scale;
          const rw = room.width * scale;
          const rh = room.height * scale;
          const cellW = rw / room.field.cols;
          const cellH = rh / room.field.rows;
          for (let row = 0; row < room.field.rows; row += 1) {
            for (let col = 0; col < room.field.cols; col += 1) {
              const cell = room.field.cells[row * room.field.cols + col];
              const speed = Math.hypot(cell.vx, cell.vz);
              if (speed < 0.05) continue;
              const cx = rx + (col + 0.5) * cellW;
              const cy = ry + (row + 0.5) * cellH;
              const length = Math.min(cellW, cellH) * 0.45 * Math.min(1, speed / 2);
              const dx = (cell.vx / speed) * length;
              const dy = (cell.vz / speed) * length;
              ctx.beginPath();
              ctx.moveTo(cx - dx, cy - dy);
              ctx.lineTo(cx + dx, cy + dy);
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(cx + dx, cy + dy, 1.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        ctx.shadowColor = themeSpec.accentHex;
        ctx.shadowBlur = 8;
        ctx.lineWidth = 1.75;

        for (const portal of portals) {
          if (portal.openFraction < 0.08) continue;
          const room = rooms.find((r) => r.id === portal.roomId);
          if (!room) continue;

          let cx = ox + room.x * scale;
          let cy = oy + room.y * scale;
          let dx = 0;
          let dy = 0;

          if (portal.wall === 'north') {
            cx = ox + (room.x + portal.offsetMeters + portal.widthMeters / 2) * scale;
            cy = oy + room.y * scale;
            dy = 16 * portal.openFraction;
          } else if (portal.wall === 'south') {
            cx = ox + (room.x + portal.offsetMeters + portal.widthMeters / 2) * scale;
            cy = oy + (room.y + room.height) * scale;
            dy = 16 * portal.openFraction;
          } else if (portal.wall === 'west') {
            cx = ox + room.x * scale;
            cy = oy + (room.y + portal.offsetMeters + portal.widthMeters / 2) * scale;
            dx = 16 * portal.openFraction;
          } else {
            cx = ox + (room.x + room.width) * scale;
            cy = oy + (room.y + portal.offsetMeters + portal.widthMeters / 2) * scale;
            dx = 16 * portal.openFraction;
          }

          ctx.beginPath();
          ctx.moveTo(cx - dx, cy - dy);
          ctx.lineTo(cx + dx, cy + dy);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(cx + dx, cy + dy, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.shadowBlur = 0;
      }

      ctx.restore();
    };

    render();
    const observer = new ResizeObserver(render);
    observer.observe(container);
    return () => observer.disconnect();
  }, [rooms, portals, vulkanConfig, viewMode, themeSpec]);

  // SVG Time-Series Chart dimensions
  const chartW = 960;
  const chartH = 155;
  const padL = 42;
  const padR = 16;
  const padT = 14;
  const padB = 22;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const series = telemetryHistory.slice(-40);
  const minTemp = Math.min(0, Math.floor(env.outdoorTempC / 5) * 5);
  const maxTemp = Math.max(30, Math.ceil(env.outdoorTempC / 5) * 5);
  const yTicks = [
    minTemp,
    Math.round((minTemp + maxTemp) / 3),
    Math.round(((minTemp + maxTemp) * 2) / 3),
    maxTemp,
  ];
  const tempToY = (tVal: number) =>
    padT +
    plotH -
    ((Math.max(minTemp, Math.min(maxTemp, tVal)) - minTemp) / (maxTemp - minTemp)) * plotH;

  const buildPolyline = (getter: (pt: TelemetryPoint) => number) => {
    if (series.length === 0) return '';
    return series
      .map((pt, idx) => {
        const x = padL + (series.length === 1 ? plotW / 2 : (idx / (series.length - 1)) * plotW);
        const y = tempToY(getter(pt));
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const hoveredPoint =
    hoverIndex !== null && series[hoverIndex] ? series[hoverIndex] : series[series.length - 1];

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-transparent text-slate-900 dark:text-slate-100">
      {/* Left Environmental Boundary & Render Pass Controls */}
      <aside className="studio-glass-panel w-full lg:w-72 border-b lg:border-b-0 lg:border-e p-4 space-y-5 overflow-y-auto shrink-0">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-3">
            {t.physics.envBoundary}
          </h2>
          <div className="space-y-3.5 text-xs">
            <div>
              <div className="flex justify-between mb-1">
                <label htmlFor="env-outdoor-temp" className="text-slate-700 dark:text-slate-300">
                  {t.physics.outdoorTemp}
                </label>
                <span className={`font-mono tabular-nums ${themeSpec.accentTextClass}`}>
                  {env.outdoorTempC.toFixed(1)} °C
                </span>
              </div>
              <input
                id="env-outdoor-temp"
                type="range"
                min="-20"
                max="42"
                step="0.5"
                value={env.outdoorTempC}
                onChange={(e) => onUpdateEnv({ outdoorTempC: Number(e.target.value) })}
                className="w-full accent-sky-500"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <label htmlFor="env-wind" className="text-slate-700 dark:text-slate-300">
                  {t.physics.windVelocity}
                </label>
                <span className={`font-mono tabular-nums ${themeSpec.accentTextClass}`}>
                  {env.windSpeedMs.toFixed(1)} m/s
                </span>
              </div>
              <input
                id="env-wind"
                type="range"
                min="0"
                max="20"
                step="0.5"
                value={env.windSpeedMs}
                onChange={(e) => onUpdateEnv({ windSpeedMs: Number(e.target.value) })}
                className="w-full accent-sky-500"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <label htmlFor="env-solar" className="text-slate-700 dark:text-slate-300">
                  {t.physics.solarIrradiance}
                </label>
                <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  {env.solarIrradianceWm2} W/m²
                </span>
              </div>
              <input
                id="env-solar"
                type="range"
                min="0"
                max="1000"
                step="20"
                value={env.solarIrradianceWm2}
                onChange={(e) => onUpdateEnv({ solarIrradianceWm2: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-300/70 dark:border-slate-800">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-3">
            {t.physics.fieldPasses}
          </h2>
          <div className="space-y-2 text-xs">
            {(
              [
                { key: 'thermalHeatmapPass', label: t.physics.passes.thermalHeatmapPass },
                { key: 'airflowVectorPass', label: t.physics.passes.airflowVectorPass },
                { key: 'co2DispersionPass', label: t.physics.passes.co2DispersionPass },
                { key: 'humidityFieldPass', label: t.physics.passes.humidityFieldPass },
                { key: 'lightFieldPass', label: t.physics.passes.lightFieldPass },
                { key: 'wallOcclusionCulling', label: t.physics.passes.wallOcclusionCulling },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between py-1 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={vulkanConfig[item.key]}
                  onChange={(e) => onUpdateVulkan({ [item.key]: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-700 accent-cyan-500"
                />
              </label>
            ))}

            <div className="pt-2 grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="vulkan-res" className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t.physics.framebuffer}
                </label>
                <select
                  id="vulkan-res"
                  value={vulkanConfig.resolution}
                  onChange={(e) =>
                    onUpdateVulkan({
                      resolution: e.target.value as VulkanRenderConfig['resolution'],
                    })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded text-[11px] font-mono text-slate-900 dark:text-slate-200"
                >
                  <option value="1280x720">1280×720</option>
                  <option value="1920x1080">1920×1080</option>
                  <option value="2560x1440">2560×1440</option>
                </select>
              </div>
              <div>
                <label htmlFor="voxel-res" className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t.physics.voxelGrid}
                </label>
                <select
                  id="voxel-res"
                  value={vulkanConfig.voxelGridResolutionCm}
                  onChange={(e) =>
                    onUpdateVulkan({
                      voxelGridResolutionCm: Number(e.target.value) as 10 | 25 | 50,
                    })
                  }
                  className="w-full px-2 py-1 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded text-[11px] font-mono text-slate-900 dark:text-slate-200"
                >
                  <option value={10}>10 cm</option>
                  <option value={25}>25 cm</option>
                  <option value={50}>50 cm</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Live Java Vulkan Render Pipeline Summary Card (only when Vulkan is the active engine) */}
        {engineMode === 'vulkan_pipeline' && (
          <div className="pt-4 border-t border-slate-300/70 dark:border-slate-800">
            <div className="studio-glass-card rounded-xl border p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-fuchsia-600 dark:text-fuchsia-300 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5" />
                  {t.physics.javaVulkanGraph}
                </span>
                <span className={`font-mono text-[10px] ${themeSpec.accentTextClass}`}>
                  {vulkanSummary.commandBufferHash}
                </span>
              </div>
              <div className="flex justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                <span>{vulkanSummary.totalFrameTimeUs} µs</span>
                <span>{vulkanSummary.vramEstimateMb.toFixed(1)} MB VRAM</span>
              </div>
              <button
                type="button"
                onClick={() => setViewMode('vulkan_pipeline')}
                className="w-full py-1.5 rounded-lg border border-fuchsia-500/40 bg-fuchsia-500/15 hover:bg-fuchsia-500/25 text-fuchsia-700 dark:text-fuchsia-200 font-medium text-[11px] transition-colors"
              >
                {t.physics.inspectVulkan}
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Main Render Pipeline Stage + Bottom Telemetry Chart */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Render Pipeline Switcher & Thermal Scale Header */}
        <div className="studio-glass-panel h-11 px-4 border-b flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-1.5" role="tablist" aria-label={t.physics.fieldPasses}>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === engineMode}
              onClick={() => setViewMode(engineMode)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                viewMode === engineMode
                  ? themeSpec.chipActiveClass
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/50'
              }`}
            >
              {engineMode === 'vulkan_pipeline' ? <Cpu className="w-3.5 h-3.5" /> : <Box className="w-3.5 h-3.5" />}
              <span>{t.physics.views[engineMode]}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'physics_2d'}
              onClick={() => setViewMode('physics_2d')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                viewMode === 'physics_2d'
                  ? themeSpec.chipActiveClass
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/50'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              <span>{t.physics.views.physics_2d}</span>
            </button>
          </div>

          <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300">
            <span>12°C</span>
            <div
              className="w-24 h-2.5 rounded-sm"
              style={{
                background: 'linear-gradient(90deg, #1c4eb6 0%, #10a898 50%, #e8482c 100%)',
              }}
              aria-hidden="true"
            />
            <span>30°C</span>
          </div>
        </div>

        {/* Active Pipeline Viewport */}
        {viewMode === 'three_3d' && (
          <ThreeRenderPipeline
            rooms={rooms}
            portals={portals}
            devices={devices}
            env={env}
            vulkanConfig={vulkanConfig}
            isRunning={isRunning}
            onUpdateVulkan={onUpdateVulkan}
          />
        )}

        {viewMode === 'vulkan_pipeline' && (
          <VulkanPipelineSegment
            rooms={rooms}
            vulkanConfig={vulkanConfig}
            connection={connection}
            authToken={authToken}
            runId={runId}
            onUpdateVulkan={onUpdateVulkan}
          />
        )}

        {viewMode === 'physics_2d' && (
          <div
            ref={containerRef}
            className="flex-1 min-h-[260px] relative bg-transparent"
          >
            <canvas
              ref={canvasRef}
              data-testid="physics-canvas"
              className="block w-full h-full"
            />
          </div>
        )}

        {/* Bottom Multi-Channel Telemetry Chart (kept visible below 3D and 2D viewports) */}
        {viewMode !== 'vulkan_pipeline' && (
          <div className="studio-glass-panel border-t px-4 py-3 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-1.5 text-xs">
              <div className="flex items-center gap-4">
                <span className="font-semibold text-slate-900 dark:text-slate-200">
                  {t.physics.telemetryChartTitle}
                </span>
                <span className={`flex items-center gap-1.5 ${themeSpec.accentTextClass}`}>
                  <span
                    className="w-3 h-0.5 inline-block"
                    style={{ backgroundColor: themeSpec.accentHex }}
                  />{' '}
                  {t.physics.legendIndoor}
                </span>
                <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                  <span className="w-3 h-0.5 border-t border-dashed border-slate-500 dark:border-slate-400 inline-block" />{' '}
                  {t.physics.legendTarget}
                </span>
                <span className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                  <span className="w-3 h-0.5 bg-amber-500 inline-block" /> {t.physics.legendOutdoor}
                </span>
              </div>

              {hoveredPoint && (
                <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300 flex items-center gap-4">
                  <span>
                    {t.toolbar.tick} {hoveredPoint.tick}
                  </span>
                  <span>{hoveredPoint.avgIndoorTempC.toFixed(2)}°C</span>
                  <span>{hoveredPoint.totalPowerKw.toFixed(2)} kW</span>
                  <span>{hoveredPoint.airflowCfm} CFM</span>
                </div>
              )}
            </div>

            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-32 overflow-visible"
              role="img"
              aria-label={t.physics.telemetryChartTitle}
            >
              {yTicks.map((val) => {
                const y = tempToY(val);
                return (
                  <g key={val}>
                    <line
                      x1={padL}
                      x2={chartW - padR}
                      y1={y}
                      y2={y}
                      stroke={themeSpec.isLight ? '#cbd5e1' : '#1E293B'}
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3}
                      textAnchor="end"
                      fill={themeSpec.isLight ? '#475569' : '#64748B'}
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {val}°
                    </text>
                  </g>
                );
              })}

              {series.length > 0 && (
                <polyline
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                  points={buildPolyline((p) => p.targetTempC)}
                />
              )}

              {series.length > 0 && (
                <polyline
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="1.5"
                  points={buildPolyline((p) => p.outdoorTempC)}
                />
              )}

              {series.length > 0 && (
                <polyline
                  fill="none"
                  stroke={themeSpec.accentHex}
                  strokeWidth="2.25"
                  points={buildPolyline((p) => p.avgIndoorTempC)}
                />
              )}

              {series.map((pt, idx) => {
                const x =
                  padL + (series.length === 1 ? plotW / 2 : (idx / (series.length - 1)) * plotW);
                return (
                  <rect
                    key={pt.tick}
                    x={x - 6}
                    y={padT}
                    width={12}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoverIndex(idx)}
                    onMouseLeave={() => setHoverIndex(null)}
                  />
                );
              })}
            </svg>
          </div>
        )}
      </div>
    </div>
  );
};
