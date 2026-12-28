import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { deviceTag } from '../domain/deviceTag';
import { setListener } from '../hooks/useMusicPlayer';
import { usePreferences } from '../context/PreferencesContext';
import type { Room, VirtualDevice } from '../types/studio';
import { errorMessage } from '../api/client';
import { DevicePopup } from './DevicePopup';
import { FloorLegend, MoveHint, movePatch } from './ViewExtras';
import { floorPoint, orbitCamera, placeOnFloor, project, type FloorMode } from '../domain/space';

interface VulkanLiveViewProps {
  rooms: Room[];
  devices: VirtualDevice[];
  baseUrl: string;
  authToken: string;
  runId?: string;
  heatmap: boolean;
  airflow: boolean;
  onUpdateDevice: (deviceId: string, patch: Partial<VirtualDevice>) => void;
  readOnly?: boolean;
  floorMode: FloorMode;
  waves: boolean;
}

const HOME_CAMERA = { yaw: .45, pitch: .82, zoom: 1 };
const ASPECT = 16 / 9;
const STOPS = ['#2947d9', '#1aa8f2', '#40d199', '#f5db47', '#f78021', '#d9241f'];
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Live picture of the running simulation, rendered frame by frame by the native Vulkan worker. */
export const VulkanLiveView: React.FC<VulkanLiveViewProps> = ({
  rooms, devices, baseUrl, authToken, runId, heatmap, airflow, onUpdateDevice, readOnly, floorMode, waves,
}) => {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const camera = useRef({ ...HOME_CAMERA });
  const drag = useRef<{ x: number; y: number; moved: boolean }>(undefined);
  const [room, setRoom] = useState('');
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [hasFrame, setHasFrame] = useState(false);

  const [moving, setMoving] = useState('');
  const [ghost, setGhost] = useState<{ roomId: string; x: number; y: number }>();
  /** Camera of the picture on screen, so the device tags stay on their devices. */
  const [shownCamera, setShownCamera] = useState('');
  const clickTimer = useRef(0);
  const droppedAt = useRef(0);

  const activeRoom = rooms.some(item => item.id === room) ? room : '';
  // The frame loop reads the latest options without restarting.
  const options = useRef({ room: '', selected: '', heatmap, airflow, floorMode, waves, rooms });
  options.current = { room: activeRoom, selected, heatmap, airflow, floorMode, waves, rooms };

  const viewCamera = () => {
    const { rooms: all, room: only } = options.current;
    const shown = all.filter(item => !only || item.id === only);
    const { yaw, pitch, zoom } = camera.current;
    return shown.length ? orbitCamera(shown, yaw, pitch, zoom, ASPECT) : null;
  };

  const url = useMemo(() => (kind: 'frame' | 'pick', extra: Record<string, string> = {}) => {
    const current = options.current;
    const query = new URLSearchParams({
      width: '1280', yaw: camera.current.yaw.toFixed(3), pitch: camera.current.pitch.toFixed(3),
      zoom: camera.current.zoom.toFixed(3), airflow: current.airflow ? '1' : '0',
      heatmap: current.heatmap || current.floorMode !== 'temp' ? '1' : '0',
      floor: current.floorMode, waves: current.waves ? '1' : '0',
      ...(current.room ? { room: current.room } : {}), ...(current.selected ? { selected: current.selected } : {}),
      ...extra,
    });
    return baseUrl + '/api/runs/' + encodeURIComponent(runId ?? '') + '/vulkan-' + kind + '?' + query;
  }, [baseUrl, runId]);

  const request = async (address: string, signal: AbortSignal) => {
    // The token travels in the header only, never in the address.
    const response = await fetch(address, { headers: { Authorization: 'Bearer ' + authToken }, signal });
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { message?: string };
      throw new Error(body.message || 'HTTP ' + response.status);
    }
    return response;
  };

  useEffect(() => {
    setHasFrame(false);
    if (!runId) return;
    const abort = new AbortController();
    const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    void (async () => {
      while (!abort.signal.aborted) {
        const started = performance.now();
        try {
          const canvas = canvasRef.current;
          if (document.hidden || !canvas || !canvas.offsetParent) { setListener(null); await pause(250); continue; }
          setListener(viewCamera());
          const drawn = JSON.stringify(viewCamera());
          const response = await request(url('frame'), AbortSignal.any([abort.signal, AbortSignal.timeout(25_000)]));
          const image = await createImageBitmap(await response.blob());
          if (abort.signal.aborted) { image.close(); break; }
          if (canvas.width !== image.width) { canvas.width = image.width; canvas.height = image.height; }
          canvas.getContext('2d')?.drawImage(image, 0, 0);
          image.close();
          setHasFrame(true);
          setShownCamera(drawn);
          setError('');
          // Cap at about 30 frames per second.
          await pause(Math.max(0, 33 - (performance.now() - started)));
        } catch (failure) {
          if (abort.signal.aborted) break;
          setError(errorMessage(failure));
          await pause(2000);
        }
      }
    })();
    return () => { abort.abort(); setListener(null); };
  }, [runId, url, authToken]);

  const endMove = () => {
    setMoving('');
    setGhost(undefined);
    setSelected('');
    droppedAt.current = performance.now();
  };

  useEffect(() => {
    if (!moving) return;
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') endMove(); };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [moving]);

  useEffect(() => () => window.clearTimeout(clickTimer.current), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const zoom = (event: WheelEvent) => {
      event.preventDefault();
      camera.current.zoom = clamp(camera.current.zoom * Math.exp(-event.deltaY * .0012), .5, 4);
    };
    canvas.addEventListener('wheel', zoom, { passive: false });
    return () => canvas.removeEventListener('wheel', zoom);
  }, [runId]);

  const screenPoint = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      u: clamp((event.clientX - box.left) / box.width, 0, 1),
      v: clamp((event.clientY - box.top) / box.height, 0, 1),
    };
  };

  const pick = async ({ u, v }: { u: number; v: number }) => {
    try {
      const response = await request(url('pick', { u: u.toFixed(4), v: v.toFixed(4) }), AbortSignal.timeout(10_000));
      const { deviceId } = await response.json() as { deviceId: string | null };
      return deviceId ?? '';
    } catch (failure) { setError(errorMessage(failure)); return ''; }
  };

  const spotAt = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const view = viewCamera();
    const { u, v } = screenPoint(event);
    const point = view && floorPoint(view, u, v, ASPECT);
    const shown = rooms.filter(item => !activeRoom || item.id === activeRoom);
    return point ? placeOnFloor(shown, point.x, point.z) : null;
  };

  const device = devices.find(item => item.id === selected);
  const mover = devices.find(item => item.id === moving);
  const view = ghost && viewCamera();
  const marker = view && ghost ? project(view, [ghost.x, 0, ghost.y], ASPECT) : null;
  const control = 'rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1';

  if (!runId) {
    return (
      <div className="flex min-h-64 flex-1 items-center justify-center rounded-xl border border-dashed border-slate-400 p-6 text-center text-sm">
        {tr ? 'Canlı görüntü için önce simülasyonu başlatın (Çalıştır veya tek adım). Görüntü kendiliğinden burada belirir.'
          : 'Start the simulation first (Run or a single step). The live picture then appears here.'}
      </div>
    );
  }

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select aria-label={tr ? 'Görünen oda' : 'Room shown'} className={control} value={activeRoom}
          onChange={event => setRoom(event.target.value)}>
          <option value="">{tr ? 'Tüm ev' : 'Whole house'}</option>
          {rooms.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button type="button" className={control + ' flex items-center gap-1'}
          onClick={() => { camera.current = { ...HOME_CAMERA }; }}>
          <RotateCcw className="h-3.5 w-3.5" /> {tr ? 'Görünümü sıfırla' : 'Reset view'}
        </button>
        <span className="text-slate-600 dark:text-slate-400">
          {tr ? 'Sürükle: döndür · Cihaza tıkla: ayarla · Çift tıkla: taşı'
            : 'Drag: rotate · Click a device: settings · Double-click: move'}
        </span>
        <span className="ml-auto font-mono tabular-nums" aria-live="off">
          {hasFrame && !error ? (tr ? '● CANLI' : '● LIVE') : ''}
        </span>
      </div>

      {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}

      {/* The picture takes all free space and keeps 16:9, so clicks still map to the right spot. */}
      <div className="flex flex-1 min-h-0 items-center justify-center [container-type:size]">
      <div className="relative w-[min(100cqw,177.78cqh)] overflow-hidden rounded-xl bg-slate-200">
        <canvas ref={canvasRef} width={960} height={540} tabIndex={0}
          aria-label={tr ? 'Evin canlı Vulkan görüntüsü' : 'Live Vulkan view of the house'}
          className="block aspect-video w-full touch-none cursor-grab active:cursor-grabbing"
          onPointerDown={event => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.clientX, y: event.clientY, moved: false };
          }}
          onPointerMove={event => {
            const start = drag.current;
            if (moving) {
              setGhost(spotAt(event) ?? ghost);
              if (!start) return;
              // No orbiting while a device is being moved.
              if (Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 5) start.moved = true;
              return;
            }
            if (!start) return;
            const dx = event.clientX - start.x, dy = event.clientY - start.y;
            if (!start.moved && Math.hypot(dx, dy) < 5) return;
            camera.current.yaw = (camera.current.yaw - dx * .008) % (Math.PI * 2);
            camera.current.pitch = clamp(camera.current.pitch + dy * .006, .2, 1.45);
            drag.current = { x: event.clientX, y: event.clientY, moved: true };
          }}
          onPointerUp={event => {
            const click = drag.current && !drag.current.moved && event.button === 0;
            drag.current = undefined;
            if (!click) return;
            if (mover) {
              const spot = spotAt(event) ?? ghost;
              if (spot) onUpdateDevice(mover.id, movePatch(mover, spot));
              endMove();
              return;
            }
            // The popup waits a moment so that a double click can start a move instead.
            const point = screenPoint(event);
            window.clearTimeout(clickTimer.current);
            clickTimer.current = window.setTimeout(() => { void pick(point).then(setSelected); }, 260);
          }}
          onDoubleClick={event => {
            if (readOnly || moving || performance.now() - droppedAt.current < 500) return;
            window.clearTimeout(clickTimer.current);
            const spot = spotAt(event);
            void pick(screenPoint(event)).then(id => {
              if (!id) return;
              setSelected(id);
              setMoving(id);
              setGhost(spot ?? undefined);
            });
          }}
          onPointerCancel={() => { drag.current = undefined; }}
          onKeyDown={event => {
            if (event.key === 'ArrowLeft') camera.current.yaw += .12;
            else if (event.key === 'ArrowRight') camera.current.yaw -= .12;
            else if (event.key === '+') camera.current.zoom = clamp(camera.current.zoom * 1.15, .5, 4);
            else if (event.key === '-') camera.current.zoom = clamp(camera.current.zoom / 1.15, .5, 4);
            else return;
            event.preventDefault();
          }} />
        {!hasFrame && !error && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-700">
            {tr ? 'Vulkan görüntüsü hazırlanıyor…' : 'Preparing the Vulkan picture…'}
          </div>
        )}
        {hasFrame && shownCamera && !moving && devices.filter(item => !activeRoom || item.roomId === activeRoom).map(item => {
          const spot = project(JSON.parse(shownCamera), [item.live?.x ?? item.x, 1, item.live?.y ?? item.y], ASPECT);
          return (
            <button key={item.id} type="button" onClick={() => setSelected(item.id)}
              className="absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-slate-900/85 px-1.5 py-0.5 text-[11px] font-semibold text-white hover:bg-sky-700"
              style={{ left: spot.u * 100 + '%', top: spot.v * 100 + '%' }}>
              {deviceTag(item, tr)}
            </button>
          );
        })}
        {mover && <MoveHint name={mover.name} />}
        {mover && marker && (
          <div aria-hidden="true" className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: marker.u * 100 + '%', top: marker.v * 100 + '%' }}>
            <div className="h-6 w-12 animate-pulse rounded-[50%] border-2 border-dashed border-sky-700 bg-sky-400/50" />
            <div className="absolute left-1/2 top-full -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-1.5 text-[11px] text-white">
              {mover.name}
            </div>
          </div>
        )}
        {device && !moving && (
          <DevicePopup device={device} rooms={rooms} readOnly={readOnly} onClose={() => setSelected('')}
            onChange={patch => onUpdateDevice(device.id, patch)} />
        )}
      </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
        {(heatmap || floorMode !== 'temp') && (
          <div><FloorLegend mode={floorMode} tr={tr} stops={STOPS} range={{ lo: 14, hi: 32 }} /></div>
        )}
        {airflow && <span>{tr ? 'Hava tanecikleri: mavi soğuk, kırmızı sıcak' : 'Air tracers: blue is cold, red is warm'}</span>}
      </div>
    </div>
  );
};
