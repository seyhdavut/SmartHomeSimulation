import React, { useEffect, useRef, useState } from 'react';
import { usePreferences } from '../context/PreferencesContext';
import {
  EnvironmentConfig,
  Room,
  ThreeCameraPreset,
  VirtualDevice,
  VulkanRenderConfig,
  WallPortal,
} from '../types/studio';
import { DevicePopup } from './DevicePopup';
import { FloorLegend, MoveHint, movePatch } from './ViewExtras';
import type { FloorMode } from '../domain/space';
import { HEAT_STOPS, HeatRange } from './three/floor';
import { SceneController } from './three/sceneController';

interface ThreeRenderPipelineProps {
  rooms: Room[];
  portals: WallPortal[];
  devices: VirtualDevice[];
  env: EnvironmentConfig;
  vulkanConfig: VulkanRenderConfig;
  isRunning: boolean;
  onUpdateDevice: (deviceId: string, patch: Partial<VirtualDevice>) => void;
  readOnly?: boolean;
  floorMode: FloorMode;
  waves: boolean;
}

export const ThreeRenderPipeline: React.FC<ThreeRenderPipelineProps> = ({
  rooms,
  portals,
  devices,
  env,
  vulkanConfig,
  onUpdateDevice,
  readOnly,
  floorMode,
  waves,
}) => {
  const { t, themeSpec, prefs } = usePreferences();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<SceneController | null>(null);
  const [cameraPreset, setCameraPreset] = useState<ThreeCameraPreset>('isometric');
  const [cutawayHeight, setCutawayHeight] = useState<number>(2.15);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [range, setRange] = useState<HeatRange>({ lo: 18, hi: 26 });
  const [movingId, setMovingId] = useState<string | null>(null);
  // The controller is created once, so the drop callback reads the latest props through a ref.
  const drop = useRef((_id: string, _roomId: string, _x: number, _y: number) => {});
  drop.current = (id, roomId, x, y) => {
    const device = devices.find((item) => item.id === id);
    if (device) onUpdateDevice(id, movePatch(device, { roomId, x, y }));
  };
  // The scene is created once; props are patched into it below.
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    let controller: SceneController;
    try {
      controller = new SceneController(container, {
        onSelect: setSelectedDeviceId,
        onStats: () => {},
        onMoving: setMovingId,
        onMove: (...move) => drop.current(...move),
        onRange: (next) =>
          setRange((prev) => (prev.lo === next.lo && prev.hi === next.hi ? prev : next)),
      });
    } catch {
      setWebglError(true);
      return;
    }
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.sync({
      rooms,
      portals,
      devices,
      env,
      vulkanConfig,
      cutawayHeight,
      wireframe: false,
      selectedDeviceId,
      floorMode,
      waves,
      readOnly,
    });
  }, [rooms, portals, devices, env, vulkanConfig, cutawayHeight, selectedDeviceId, floorMode, waves, readOnly]);

  useEffect(() => {
    controllerRef.current?.setTheme(themeSpec.isLight);
  }, [themeSpec]);

  const handleSelectPreset = (preset: ThreeCameraPreset) => {
    setCameraPreset(preset);
    controllerRef.current?.applyPreset(preset);
  };

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) || null;

  const hudBg = themeSpec.isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(7, 11, 19, 0.90)';

  return (
    <div
      className="relative flex-1 min-h-[340px] overflow-hidden"
      style={{ backgroundColor: themeSpec.threeBgHex }}
    >
      {/* Isolated WebGL mount container — NO backdrop-blur layered over this canvas */}
      <div ref={mountRef} className="w-full h-full" />
      {webglError && (
        <p role="alert" className="absolute inset-x-4 top-24 rounded border bg-slate-950 p-3 text-sm text-white">
          WebGL2 is unavailable. Use the 2D physics view.
        </p>
      )}

      {selectedDevice && (
        <DevicePopup
          device={selectedDevice}
          rooms={rooms}
          readOnly={readOnly}
          onChange={(patch) => onUpdateDevice(selectedDevice.id, patch)}
          onClose={() => setSelectedDeviceId(null)}
        />
      )}

      {movingId && <MoveHint name={devices.find((d) => d.id === movingId)?.name ?? ''} />}

      {/* Floor legend */}
      {(vulkanConfig.thermalHeatmapPass || floorMode !== 'temp') && (
        <div
          className={`absolute bottom-3 left-3 z-10 rounded-lg border px-3 py-2 text-xs font-semibold pointer-events-none ${themeSpec.accentBorderClass} ${
            themeSpec.isLight ? 'text-slate-900' : 'text-slate-100'
          }`}
          style={{ backgroundColor: hudBg }}
        >
          <FloorLegend mode={floorMode} tr={prefs.language === 'tr'} stops={HEAT_STOPS} range={range} />
        </div>
      )}

      {/* Camera and wall height (solid rgba — no backdrop-filter) */}
      <div
        className={`absolute bottom-3 right-3 z-10 rounded-xl border text-xs max-w-[70%] ${themeSpec.accentBorderClass} ${
          themeSpec.isLight ? 'text-slate-900' : 'text-slate-200'
        }`}
        style={{ backgroundColor: hudBg }}
      >
          <div className="px-2.5 py-1.5 flex items-center gap-2.5 whitespace-nowrap overflow-x-auto">
            {/* Camera Presets */}
            <div className="flex items-center gap-0.5 bg-slate-200/80 dark:bg-slate-900/90 p-0.5 rounded-lg border border-slate-300 dark:border-slate-800 shrink-0">
              {(
                [
                  { id: 'isometric', label: t.physics.three.presets.isometric },
                  { id: 'top_down', label: t.physics.three.presets.top_down },
                  { id: 'interior', label: t.physics.three.presets.interior },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset.id)}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors border ${
                    cameraPreset === preset.id
                      ? themeSpec.chipActiveClass
                      : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Wall Cutaway Height */}
            <div className="flex items-center gap-1.5 shrink-0">
              <label htmlFor="three-cutaway-height" className="text-[11px] text-slate-600 dark:text-slate-400">
                {t.physics.three.cutaway}
              </label>
              <input
                id="three-cutaway-height"
                type="range"
                min="0.4"
                max="3.0"
                step="0.1"
                value={cutawayHeight}
                onChange={(e) => setCutawayHeight(Number(e.target.value))}
                className="w-16 accent-cyan-500"
              />
              <span className={`font-mono tabular-nums text-[11px] w-8 ${themeSpec.accentTextClass}`}>
                {cutawayHeight.toFixed(1)}m
              </span>
            </div>

          </div>
      </div>
    </div>
  );
};
