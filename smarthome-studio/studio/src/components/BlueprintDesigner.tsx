import React, { useEffect, useRef, useState } from 'react';
import {
  MousePointer,
  Square,
  DoorOpen,
  Wind,
  AppWindow,
  Plus,
  Trash2,
  Maximize2,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { DEVICE_CATALOG_META } from '../data/seedProject';
import { clampDeviceToRoom, computeRoomArea, findContainingRoom } from '../engine/validation';
import { formatMessage } from '../i18n';
import { NewDeviceForm } from './NewDeviceForm';
import { AlgorithmPicker, algorithmKind } from './AlgorithmPicker';
import { AudioControls } from './AudioControls';
import { isAudioDevice } from '../hooks/useMusicPlayer';
import {
  BlueprintTool,
  DeviceType,
  PortalType,
  Room,
  VirtualDevice,
  WallPortal,
} from '../types/studio';

interface BlueprintDesignerProps {
  rooms: Room[];
  portals: WallPortal[];
  devices: VirtualDevice[];
  onAddRoom: (room: Room) => void;
  onUpdateRoom: (roomId: string, patch: Partial<Room>) => void;
  onDeleteRoom: (roomId: string) => void;
  onMoveRoom: (roomId: string, x: number, y: number) => void;
  onAddPortal: (portal: WallPortal) => void;
  onAddDevice: (device: VirtualDevice) => void;
  onUpdateDevice: (deviceId: string, patch: Partial<VirtualDevice>) => void;
  onDeleteDevice: (deviceId: string) => void;
}

const PIXELS_PER_METER = 44;
const ORIGIN_PX = 24;
const PAN_STEP_PX = 40;
const HOME_VIEW = { zoom: 1, x: 0, y: 0 };

const clampZoom = (z: number) => Math.min(1.6, Math.max(0.7, Number(z.toFixed(2))));

/** Where a picked-up room would land: 0.1 m snap, schema coordinate limits, no overlap. */
const placeRoom = (room: Room, x: number, y: number, rooms: Room[]) => {
  const snap = (v: number, size: number) =>
    Math.min(500 - size, Math.max(-500, Math.round(v * 10) / 10));
  const nx = snap(x, room.width);
  const ny = snap(y, room.height);
  const eps = 1e-6; // shared walls are fine
  const valid = !rooms.some(
    (o) =>
      o.id !== room.id &&
      nx < o.x + o.width - eps &&
      o.x < nx + room.width - eps &&
      ny < o.y + o.height - eps &&
      o.y < ny + room.height - eps
  );
  return { roomId: room.id, x: nx, y: ny, valid };
};

export const BlueprintDesigner: React.FC<BlueprintDesignerProps> = ({
  rooms,
  portals,
  devices,
  onAddRoom,
  onUpdateRoom,
  onDeleteRoom,
  onMoveRoom,
  onAddPortal,
  onAddDevice,
  onUpdateDevice,
  onDeleteDevice,
}) => {
  const { prefs, t, themeSpec } = usePreferences();
  const tr = prefs.language === 'tr';
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [tool, setTool] = useState<BlueprintTool>('select');
  const [pendingDeviceType, setPendingDeviceType] = useState<DeviceType>(DeviceType.THERMISTOR);
  const [selectedRoomId, setSelectedRoomId] = useState<string>(rooms[0]?.id ?? '');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [cursorMeters, setCursorMeters] = useState<{ x: number; y: number } | null>(null);
  const [view, setView] = useState(HOME_VIEW); // x/y: camera pan in screen pixels
  const { zoom } = view;
  const [roomMove, setRoomMove] = useState<ReturnType<typeof placeRoom> | null>(null);
  const roomMoveRef = useRef<{
    roomId: string;
    grabX: number;
    grabY: number;
    held: boolean;
    pickupPress: boolean;
    dragged: boolean;
  } | null>(null);
  const panRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const spaceRef = useRef(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const hoverRef = useRef(false);

  const dragStateRef = useRef<{
    kind: 'none' | 'draw-room' | 'move-device';
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    deviceId?: string;
  }>({ kind: 'none', startX: 0, startY: 0, currentX: 0, currentY: 0 });

  const [drawPreview, setDrawPreview] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const selectedRoom = rooms.find((r) => r.id === selectedRoomId) || rooms[0] || null;
  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) || null;

  const totalAreaM2 = rooms.reduce((sum, r) => sum + computeRoomArea(r), 0);

  const getDeviceLabel = (type: DeviceType) =>
    t.devices.catalog[type] ?? DEVICE_CATALOG_META[type].label;

  const clientToRawMeters = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scale = PIXELS_PER_METER * zoom;
    return {
      x: (clientX - rect.left - ORIGIN_PX - view.x) / scale,
      y: (clientY - rect.top - ORIGIN_PX - view.y) / scale,
    };
  };

  const clientToMeters = (clientX: number, clientY: number) => {
    const raw = clientToRawMeters(clientX, clientY);
    return { x: Math.round(raw.x * 4) / 4, y: Math.round(raw.y * 4) / 4 };
  };

  /** Changes zoom while keeping the canvas pixel (px, py) over the same spot of the plan. */
  const zoomAt = (delta: number, px?: number, py?: number) => {
    const container = containerRef.current;
    const cx = px ?? (container?.clientWidth ?? 0) / 2;
    const cy = py ?? (container?.clientHeight ?? 0) / 2;
    setView((v) => {
      const next = clampZoom(v.zoom + delta);
      const ratio = next / v.zoom;
      return {
        zoom: next,
        x: cx - ORIGIN_PX - (cx - ORIGIN_PX - v.x) * ratio,
        y: cy - ORIGIN_PX - (cy - ORIGIN_PX - v.y) * ratio,
      };
    });
  };

  const cancelRoomMove = () => {
    roomMoveRef.current = null;
    setRoomMove(null);
  };

  const roomMoveAt = (clientX: number, clientY: number) => {
    const move = roomMoveRef.current;
    const room = move && rooms.find((r) => r.id === move.roomId);
    if (!move || !room) return null;
    const pt = clientToRawMeters(clientX, clientY);
    return placeRoom(room, pt.x - move.grabX, pt.y - move.grabY, rooms);
  };

  // Choosing another tool drops a picked-up room back where it was.
  useEffect(() => {
    cancelRoomMove();
  }, [tool]);

  // Wheel pans, ctrl+wheel (and trackpad pinch) zooms. Native listener so preventDefault works.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        const rect = canvas.getBoundingClientRect();
        const delta = Math.max(-0.15, Math.min(0.15, -e.deltaY * unit * 0.0025));
        zoomAt(delta, e.clientX - rect.left, e.clientY - rect.top);
        return;
      }
      const sideways = e.shiftKey && e.deltaX === 0;
      const dx = (sideways ? e.deltaY : e.deltaX) * unit;
      const dy = (sideways ? 0 : e.deltaY) * unit;
      setView((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const setSpace = (held: boolean) => {
      spaceRef.current = held;
      setSpaceHeld(held);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key === 'Escape') {
        cancelRoomMove();
        return;
      }
      if (target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.code === 'Space') {
        if (hoverRef.current || target === document.body) {
          e.preventDefault();
          setSpace(true);
        }
        return;
      }
      const step = {
        ArrowLeft: [1, 0],
        ArrowRight: [-1, 0],
        ArrowUp: [0, 1],
        ArrowDown: [0, -1],
      }[e.key];
      const ours = target === document.body || !!rootRef.current?.contains(target);
      if (!step || !ours || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      setView((v) => ({ ...v, x: v.x + step[0] * PAN_STEP_PX, y: v.y + step[1] * PAN_STEP_PX }));
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      if (spaceRef.current) e.preventDefault();
      setSpace(false);
    };
    const onBlur = () => setSpace(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Render floor plan on canvas
  useEffect(() => {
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
      ctx.fillStyle = themeSpec.isLight ? 'rgba(241, 245, 249, 0.20)' : 'rgba(7, 11, 19, 0.14)';
      ctx.fillRect(0, 0, w, h);

      const scale = PIXELS_PER_METER * zoom;
      const ox = ORIGIN_PX + view.x;
      const oy = ORIGIN_PX + view.y;

      const minMetersX = Math.floor(-ox / scale);
      const minMetersY = Math.floor(-oy / scale);
      const maxMetersX = Math.ceil((w - ox) / scale) + 1;
      const maxMetersY = Math.ceil((h - oy) / scale) + 1;

      ctx.lineWidth = 1;
      for (let mx = minMetersX; mx <= maxMetersX; mx += 0.5) {
        const px = ox + mx * scale;
        ctx.strokeStyle = mx % 1 === 0 ? themeSpec.canvasMajorGridHex : themeSpec.canvasGridHex;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, h);
        ctx.stroke();
      }
      for (let my = minMetersY; my <= maxMetersY; my += 0.5) {
        const py = oy + my * scale;
        ctx.strokeStyle = my % 1 === 0 ? themeSpec.canvasMajorGridHex : themeSpec.canvasGridHex;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(w, py);
        ctx.stroke();
      }

      // A picked-up room (and its devices; portals are room-relative) is drawn at the pointer.
      const moved = roomMove && rooms.find((r) => r.id === roomMove.roomId);
      const shownRooms = moved
        ? [...rooms.filter((r) => r !== moved), { ...moved, x: roomMove.x, y: roomMove.y }]
        : rooms;
      const shownDevices = moved
        ? devices.map((d) =>
            d.roomId === moved.id
              ? { ...d, x: d.x + roomMove.x - moved.x, y: d.y + roomMove.y - moved.y }
              : d
          )
        : devices;

      for (const room of shownRooms) {
        const rx = ox + room.x * scale;
        const ry = oy + room.y * scale;
        const rw = room.width * scale;
        const rh = room.height * scale;
        const isSelected = room.id === selectedRoomId && !selectedDeviceId;

        ctx.fillStyle = isSelected ? themeSpec.roomFillSelectedHex : themeSpec.roomFillHex;
        ctx.fillRect(rx, ry, rw, rh);

        ctx.shadowColor = isSelected ? themeSpec.accentHex : 'transparent';
        ctx.shadowBlur = isSelected ? 10 : 0;
        ctx.strokeStyle = isSelected
          ? themeSpec.accentHex
          : themeSpec.isLight
            ? '#64748b'
            : 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = isSelected ? 2 : 1.25;
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.shadowBlur = 0;

        if (roomMove && !roomMove.valid && room.id === roomMove.roomId) {
          ctx.fillStyle = 'rgba(244, 63, 94, 0.30)';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = '#F43F5E';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(rx, ry, rw, rh);
        }

        ctx.fillStyle = themeSpec.isLight ? '#0f172a' : '#E2E8F0';
        ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(room.name, rx + 8, ry + 16);

        ctx.fillStyle = themeSpec.isLight ? '#475569' : '#94A3B8';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.fillText(
          `${room.width.toFixed(1)}m × ${room.height.toFixed(1)}m · ${room.currentTempC.toFixed(1)}°C`,
          rx + 8,
          ry + 29
        );
      }

      for (const portal of portals) {
        const room = shownRooms.find((r) => r.id === portal.roomId);
        if (!room) continue;
        let px = ox + room.x * scale;
        let py = oy + room.y * scale;
        let pw = 4;
        let ph = 4;

        if (portal.wall === 'north' || portal.wall === 'south') {
          px = ox + (room.x + portal.offsetMeters) * scale;
          py = oy + (portal.wall === 'north' ? room.y : room.y + room.height) * scale - 3;
          pw = portal.widthMeters * scale;
          ph = 6;
        } else {
          px = ox + (portal.wall === 'west' ? room.x : room.x + room.width) * scale - 3;
          py = oy + (room.y + portal.offsetMeters) * scale;
          pw = 6;
          ph = portal.widthMeters * scale;
        }

        if (portal.type === PortalType.WINDOW) {
          ctx.fillStyle = themeSpec.accentHex;
        } else if (portal.type === PortalType.DOOR) {
          ctx.fillStyle = themeSpec.secondaryHex;
        } else {
          ctx.fillStyle = '#10b981';
        }
        ctx.fillRect(px, py, pw, ph);
      }

      for (const dev of shownDevices) {
        const dx = ox + dev.x * scale;
        const dy = oy + dev.y * scale;
        const isSel = dev.id === selectedDeviceId;
        const meta = DEVICE_CATALOG_META[dev.type];

        ctx.beginPath();
        ctx.arc(dx, dy, isSel ? 13 : 11, 0, Math.PI * 2);
        if (!dev.enabled) {
          ctx.fillStyle = themeSpec.isLight ? '#94a3b8' : '#1E293B';
        } else if (dev.faultInjected !== 'none') {
          ctx.fillStyle = '#F43F5E';
        } else if (dev.category === 'actuator') {
          ctx.fillStyle = themeSpec.isLight ? '#0284c7' : '#0891B2';
        } else {
          ctx.fillStyle = '#059669';
        }
        ctx.shadowColor = !dev.enabled
          ? 'transparent'
          : dev.faultInjected !== 'none'
            ? 'rgba(244, 63, 94, 0.7)'
            : themeSpec.accentHex;
        ctx.shadowBlur = 8;
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.lineWidth = isSel ? 2 : 1.25;
        ctx.strokeStyle = isSel
          ? themeSpec.isLight
            ? '#0f172a'
            : '#F8FAFC'
          : themeSpec.isLight
            ? '#ffffff'
            : '#0B0F17';
        ctx.stroke();

        ctx.fillStyle = '#F8FAFC';
        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(meta.shortCode, dx, dy);

        ctx.fillStyle = themeSpec.isLight ? '#1e293b' : '#CBD5E1';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textBaseline = 'top';
        // Only sensors have a reading; actuators show what they are drawing.
        ctx.fillText(dev.category === 'sensor' ? `${Math.round(dev.readingValue * 10) / 10}${dev.readingUnit}` : `${Math.round(dev.powerWatts)}W`, dx, dy + 14);
        ctx.textAlign = 'left';
      }

      if (drawPreview) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.strokeStyle = themeSpec.accentHex;
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.5;
        const px = ox + drawPreview.x * scale;
        const py = oy + drawPreview.y * scale;
        const pw = drawPreview.w * scale;
        const ph = drawPreview.h * scale;
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeRect(px, py, pw, ph);
        ctx.setLineDash([]);
        ctx.fillStyle = themeSpec.isLight ? '#0f172a' : '#E0F2FE';
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillText(`${drawPreview.w.toFixed(1)}m × ${drawPreview.h.toFixed(1)}m`, px + 8, py + 18);
      }

      ctx.restore();
    };

    render();
    const observer = new ResizeObserver(render);
    observer.observe(container);
    return () => observer.disconnect();
  }, [rooms, portals, devices, selectedRoomId, selectedDeviceId, view, roomMove, drawPreview, themeSpec]);

  const startPan = (e: React.MouseEvent) => {
    panRef.current = { clientX: e.clientX, clientY: e.clientY };
    setPanning(true);
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button === 1 || (e.button === 0 && spaceRef.current)) {
      e.preventDefault();
      startPan(e);
      return;
    }
    if (e.button !== 0) return;

    if (roomMoveRef.current) {
      roomMoveRef.current.held = true;
      roomMoveRef.current.pickupPress = false;
      return;
    }

    const pt = clientToMeters(e.clientX, e.clientY);

    if (tool === 'draw-room') {
      dragStateRef.current = {
        kind: 'draw-room',
        startX: pt.x,
        startY: pt.y,
        currentX: pt.x,
        currentY: pt.y,
      };
      return;
    }

    if (tool === 'place-device') {
      const targetRoom = findContainingRoom(pt.x, pt.y, rooms);
      if (!targetRoom) return;
      const clamped = clampDeviceToRoom(pt.x, pt.y, targetRoom);
      const meta = DEVICE_CATALOG_META[pendingDeviceType];
      const newDev: VirtualDevice = {
        id: `dev-${Date.now()}`,
        name: `${targetRoom.name.split(' ')[0]} ${getDeviceLabel(pendingDeviceType)}`,
        type: pendingDeviceType,
        category: meta.category,
        roomId: targetRoom.id,
        x: clamped.x,
        y: clamped.y,
        enabled: true,
        powerWatts: meta.category === 'actuator' ? Math.round(meta.defaultPowerW * 0.2) : 2,
        maxPowerWatts: meta.defaultPowerW,
        readingValue: meta.category === 'sensor' ? targetRoom.currentTempC : 20,
        readingUnit: meta.unit,
        samplingRateHz: 5,
        noiseSigma: 0.03,
        faultInjected: 'none',
      };
      onAddDevice(newDev);
      setSelectedDeviceId(newDev.id);
      setSelectedRoomId(targetRoom.id);
      setTool('select');
      return;
    }

    if (tool === 'place-door' || tool === 'place-window' || tool === 'place-vent') {
      const targetRoom = findContainingRoom(pt.x, pt.y, rooms);
      if (!targetRoom) return;
      const dNorth = Math.abs(pt.y - targetRoom.y);
      const dSouth = Math.abs(pt.y - (targetRoom.y + targetRoom.height));
      const dWest = Math.abs(pt.x - targetRoom.x);
      const dEast = Math.abs(pt.x - (targetRoom.x + targetRoom.width));
      const minD = Math.min(dNorth, dSouth, dWest, dEast);
      const wall: WallPortal['wall'] =
        minD === dNorth ? 'north' : minD === dSouth ? 'south' : minD === dWest ? 'west' : 'east';
      const maxLen = wall === 'north' || wall === 'south' ? targetRoom.width : targetRoom.height;
      const widthM = tool === 'place-vent' ? 0.6 : tool === 'place-window' ? 1.6 : 1.0;
      const rawOffset =
        wall === 'north' || wall === 'south' ? pt.x - targetRoom.x : pt.y - targetRoom.y;
      const offsetMeters = Math.max(0.2, Math.min(maxLen - widthM - 0.2, rawOffset));

      onAddPortal({
        id: `portal-${Date.now()}`,
        type:
          tool === 'place-door'
            ? PortalType.DOOR
            : tool === 'place-window'
              ? PortalType.WINDOW
              : PortalType.VENT,
        roomId: targetRoom.id,
        wall,
        offsetMeters: Math.round(offsetMeters * 100) / 100,
        widthMeters: widthM,
        openFraction: tool === 'place-window' ? 0.25 : 0.85,
      });
      setTool('select');
      return;
    }

    const hitDevice = devices.find((d) => Math.hypot(d.x - pt.x, d.y - pt.y) < 0.45);
    if (hitDevice) {
      setSelectedDeviceId(hitDevice.id);
      setSelectedRoomId(hitDevice.roomId);
      dragStateRef.current = {
        kind: 'move-device',
        startX: pt.x,
        startY: pt.y,
        currentX: pt.x,
        currentY: pt.y,
        deviceId: hitDevice.id,
      };
      return;
    }

    const raw = clientToRawMeters(e.clientX, e.clientY);
    const hitRoom = findContainingRoom(raw.x, raw.y, rooms);
    if (!hitRoom) {
      startPan(e);
      return;
    }
    setSelectedDeviceId(null);
    setSelectedRoomId(hitRoom.id);
    if (e.detail === 2) {
      // Double-click on empty floor picks the room up.
      e.preventDefault();
      roomMoveRef.current = {
        roomId: hitRoom.id,
        grabX: raw.x - hitRoom.x,
        grabY: raw.y - hitRoom.y,
        held: true,
        pickupPress: true,
        dragged: false,
      };
      setRoomMove({ roomId: hitRoom.id, x: hitRoom.x, y: hitRoom.y, valid: true });
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = clientToMeters(e.clientX, e.clientY);
    setCursorMeters(pt);

    const pan = panRef.current;
    if (pan) {
      const dx = e.clientX - pan.clientX;
      const dy = e.clientY - pan.clientY;
      panRef.current = { clientX: e.clientX, clientY: e.clientY };
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      return;
    }

    const move = roomMoveRef.current;
    if (move) {
      const next = roomMoveAt(e.clientX, e.clientY);
      if (!next) return;
      const room = rooms.find((r) => r.id === move.roomId)!;
      if (move.held && (next.x !== room.x || next.y !== room.y)) move.dragged = true;
      setRoomMove(next);
      return;
    }

    const ds = dragStateRef.current;
    if (ds.kind === 'draw-room') {
      const x = Math.min(ds.startX, pt.x);
      const y = Math.min(ds.startY, pt.y);
      const w = Math.abs(pt.x - ds.startX);
      const h = Math.abs(pt.y - ds.startY);
      setDrawPreview({ x, y, w, h });
    } else if (ds.kind === 'move-device' && ds.deviceId) {
      const dev = devices.find((d) => d.id === ds.deviceId);
      const room = dev ? rooms.find((r) => r.id === dev.roomId) : undefined;
      if (dev && room) {
        const clamped = clampDeviceToRoom(pt.x, pt.y, room);
        onUpdateDevice(dev.id, { x: clamped.x, y: clamped.y });
      }
    }
  };

  const handleCanvasMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const move = roomMoveRef.current;
    if (!panRef.current && move?.held && e.button === 0) {
      // Releasing the second click of the double-click keeps the room on the pointer.
      if (move.pickupPress && !move.dragged) {
        move.held = false;
        move.pickupPress = false;
        return;
      }
      const drop = roomMoveAt(e.clientX, e.clientY);
      if (drop?.valid) onMoveRoom(drop.roomId, drop.x, drop.y);
      cancelRoomMove();
      return;
    }
    endDrag();
  };

  const endDrag = () => {
    panRef.current = null;
    setPanning(false);
    const ds = dragStateRef.current;
    if (ds.kind === 'draw-room' && drawPreview) {
      if (drawPreview.w >= 2 && drawPreview.h >= 2) {
        const newRoom: Room = {
          id: `room-${Date.now()}`,
          name: formatMessage(t.blueprint.defaultRoomName, { index: rooms.length + 1 }),
          x: Math.max(-500, Math.min(470, drawPreview.x)),
          y: Math.max(-500, Math.min(470, drawPreview.y)),
          width: Math.min(30, Math.round(drawPreview.w * 2) / 2),
          height: Math.min(30, Math.round(drawPreview.h * 2) / 2),
          ceilingHeight: 2.8,
          insulationRValue: 3.8,
          targetTempC: 21.0,
          currentTempC: 20.0,
          humidityPct: 45.0,
          co2Ppm: 480,
          airflowAch: 0.6,
          occupantCount: 0,
          thermalFluxWatts: 0,
        };
        onAddRoom(newRoom);
        setSelectedRoomId(newRoom.id);
        setSelectedDeviceId(null);
      }
      setDrawPreview(null);
      setTool('select');
    }
    dragStateRef.current = { kind: 'none', startX: 0, startY: 0, currentX: 0, currentY: 0 };
  };

  const handleQuickAddDevice = (type: DeviceType) => {
    const targetRoom = selectedRoom || rooms[0];
    if (!targetRoom) return;
    const meta = DEVICE_CATALOG_META[type];
    const offset = (devices.filter((d) => d.roomId === targetRoom.id).length % 4) * 0.6;
    const pos = clampDeviceToRoom(
      targetRoom.x + targetRoom.width / 2 + offset - 0.6,
      targetRoom.y + targetRoom.height / 2,
      targetRoom
    );
    const newDev: VirtualDevice = {
      id: `dev-${Date.now()}`,
      name: `${targetRoom.name.split(' ')[0]} ${getDeviceLabel(type)}`,
      type,
      category: meta.category,
      roomId: targetRoom.id,
      x: pos.x,
      y: pos.y,
      enabled: true,
      powerWatts: meta.category === 'actuator' ? Math.round(meta.defaultPowerW * 0.25) : 2,
      maxPowerWatts: meta.defaultPowerW,
      readingValue: meta.category === 'sensor' ? targetRoom.currentTempC : 25,
      readingUnit: meta.unit,
      samplingRateHz: 5,
      noiseSigma: 0.03,
      faultInjected: 'none',
    };
    onAddDevice(newDev);
    setSelectedDeviceId(newDev.id);
  };

  const roomLabel = selectedRoom?.name ?? t.blueprint.zones;

  return (
    <div ref={rootRef} className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden text-slate-900 dark:text-slate-100">
      {/* Left Tool & Device Palette */}
      <aside className="studio-glass-panel w-full lg:w-64 border-b lg:border-b-0 lg:border-r p-4 flex flex-col gap-5 overflow-y-auto shrink-0">
        <div>
          <h2 className={`text-xs font-semibold uppercase tracking-wider mb-2.5 ${themeSpec.accentTextClass}`}>
            {t.blueprint.toolsHeading}
          </h2>
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
            {(
              [
                { id: 'select', label: t.blueprint.tools.select, icon: MousePointer },
                { id: 'draw-room', label: t.blueprint.tools.drawRoom, icon: Square },
                { id: 'place-door', label: t.blueprint.tools.addDoor, icon: DoorOpen },
                { id: 'place-window', label: t.blueprint.tools.addWindow, icon: AppWindow },
                { id: 'place-vent', label: t.blueprint.tools.addVent, icon: Wind },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTool(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                    active
                      ? `${themeSpec.chipActiveClass} border`
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-300/70 dark:border-white/10">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              {t.blueprint.paletteHeading}
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {formatMessage(t.blueprint.totalCount, { count: devices.length })}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 mb-3 leading-relaxed">
            {formatMessage(t.blueprint.paletteHint, { room: roomLabel })}
          </p>
          <div className="space-y-1.5">
            {(Object.keys(DEVICE_CATALOG_META) as DeviceType[]).map((type) => {
              const meta = DEVICE_CATALOG_META[type];
              const label = getDeviceLabel(type);
              const isPlacing = tool === 'place-device' && pendingDeviceType === type;
              return (
                <div
                  key={type}
                  className={`flex items-center justify-between gap-1 rounded-lg border transition-colors ${
                    isPlacing
                      ? themeSpec.chipActiveClass
                      : 'studio-glass-card hover:brightness-110'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setPendingDeviceType(type);
                      setTool('place-device');
                    }}
                    className="flex-1 flex items-center gap-2 px-2.5 py-1.5 text-left text-xs min-w-0"
                  >
                    <span className="font-mono text-[11px] px-1.5 py-0.5 bg-slate-200 dark:bg-slate-800 rounded text-slate-700 dark:text-slate-300 shrink-0">
                      {meta.shortCode}
                    </span>
                    <span className="truncate">{label}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`${formatMessage(t.blueprint.insertInto, { room: roomLabel })}: ${label}`}
                    onClick={() => handleQuickAddDevice(type)}
                    className={`p-1.5 text-slate-500 dark:text-slate-400 hover:${themeSpec.accentTextClass} transition-colors shrink-0`}
                    title={formatMessage(t.blueprint.insertInto, { room: roomLabel })}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
          <NewDeviceForm room={selectedRoom} onAdd={(device) => {
            onAddDevice(device);
            setSelectedDeviceId(device.id);
          }} />
        </div>
      </aside>

      {/* Center 2D Architectural Canvas */}
      <div className="flex-1 flex flex-col min-w-0 bg-transparent">
        <div className="studio-glass-panel h-10 px-4 border-b flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400 truncate">
            <span>
              {t.blueprint.modePrefix}{' '}
              <strong className={`font-medium ${themeSpec.accentTextClass}`}>
                {tool === 'draw-room'
                  ? t.blueprint.modes.drawRoom
                  : tool === 'place-device'
                    ? formatMessage(t.blueprint.modes.placeDevice, {
                        device: getDeviceLabel(pendingDeviceType),
                      })
                    : tool === 'place-door'
                      ? t.blueprint.modes.placeDoor
                      : tool === 'place-window'
                        ? t.blueprint.modes.placeWindow
                        : tool === 'place-vent'
                          ? t.blueprint.modes.placeVent
                          : t.blueprint.modes.select}
              </strong>
            </span>
            <span
              className="truncate text-[11px]"
              title={tr
                ? 'Odada boş yere çift tıkla: odayı taşı, tıkla/bırak: yerleştir, Esc: iptal. Kaydır: boş alanı sürükle, tekerlek, ok tuşları, Boşluk veya orta tuşla sürükle. Ctrl+tekerlek: yakınlaştır.'
                : 'Double-click empty floor to move a room, click/release to place, Esc cancels. Pan: drag the background, wheel, arrow keys, Space or middle-button drag. Ctrl+wheel zooms.'}
            >
              {tr
                ? 'Çift tık: odayı taşı (Esc: iptal) · Kaydır: sürükle / tekerlek / oklar'
                : 'Double-click: move room (Esc cancels) · Pan: drag / wheel / arrows'}
            </span>
          </div>
          <div className="flex items-center gap-4 font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
            {cursorMeters && (
              <span>
                ({cursorMeters.x.toFixed(2)}m, {cursorMeters.y.toFixed(2)}m)
              </span>
            )}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => zoomAt(-0.15)}
                className="px-2 py-0.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 rounded text-slate-800 dark:text-slate-200"
                aria-label={t.blueprint.zoomOut}
              >
                -
              </button>
              <span className="px-1.5">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => zoomAt(0.15)}
                className="px-2 py-0.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 rounded text-slate-800 dark:text-slate-200"
                aria-label={t.blueprint.zoomIn}
              >
                +
              </button>
              <button
                type="button"
                onClick={() => setView(HOME_VIEW)}
                title={tr ? 'Görünümü sıfırla' : 'Reset view'}
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                aria-label={t.blueprint.resetZoom}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div ref={containerRef} className="flex-1 relative min-h-[360px] bg-transparent" dir="ltr">
          <canvas
            ref={canvasRef}
            data-testid="blueprint-canvas"
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseEnter={() => {
              hoverRef.current = true;
            }}
            onMouseLeave={() => {
              hoverRef.current = false;
              setCursorMeters(null);
              endDrag();
            }}
            className={`block w-full h-full ${
              panning || roomMove ? 'cursor-grabbing' : spaceHeld ? 'cursor-grab' : 'cursor-crosshair'
            }`}
          />
        </div>
      </div>

      {/* Right Property Inspector */}
      <aside className="studio-glass-panel w-full lg:w-72 border-t lg:border-t-0 lg:border-l p-4 flex flex-col gap-5 overflow-y-auto shrink-0">
        <div className="pb-4 border-b border-slate-300/70 dark:border-white/10">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-3">
            {t.blueprint.buildingSummary}
          </h2>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <span className="text-slate-600 dark:text-slate-400 block">{t.blueprint.area}</span>
              <span className="font-mono tabular-nums text-sm font-semibold">
                {totalAreaM2.toFixed(1)} m²
              </span>
            </div>
            <div>
              <span className="text-slate-600 dark:text-slate-400 block">{t.blueprint.zones}</span>
              <span className="font-mono tabular-nums text-sm font-semibold" data-testid="room-count">
                {rooms.length}
              </span>
            </div>
            <div>
              <span className="text-slate-600 dark:text-slate-400 block">{t.blueprint.devices}</span>
              <span className="font-mono tabular-nums text-sm font-semibold" data-testid="device-count">
                {devices.length}
              </span>
            </div>
          </div>
        </div>

        {selectedDevice ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className={`text-xs font-semibold uppercase tracking-wider ${themeSpec.accentTextClass}`}>
                {t.blueprint.deviceInspector}
              </h3>
              <button
                type="button"
                onClick={() => {
                  onDeleteDevice(selectedDevice.id);
                  setSelectedDeviceId(null);
                }}
                aria-label={selectedDevice.name}
                className="p-1 text-slate-500 hover:text-rose-500 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label htmlFor="dev-name-input" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                {t.blueprint.deviceName}
              </label>
              <input
                id="dev-name-input"
                type="text"
                value={selectedDevice.name}
                onChange={(e) => onUpdateDevice(selectedDevice.id, { name: e.target.value })}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-slate-600 dark:text-slate-400 block mb-1">{t.blueprint.xPos}</span>
                <span className="font-mono tabular-nums">{selectedDevice.x.toFixed(2)}</span>
              </div>
              <div>
                <span className="text-slate-600 dark:text-slate-400 block mb-1">{t.blueprint.yPos}</span>
                <span className="font-mono tabular-nums">{selectedDevice.y.toFixed(2)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between py-2 border-y border-slate-300/70 dark:border-white/10">
              <span className="text-xs text-slate-700 dark:text-slate-300">{t.blueprint.devicePowered}</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateDevice(selectedDevice.id, { enabled: !selectedDevice.enabled })
                }
                className={`px-3 py-1 rounded text-xs font-medium border ${
                  selectedDevice.enabled
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                }`}
              >
                {selectedDevice.enabled ? t.blueprint.enabled : t.blueprint.disabled}
              </button>
            </div>

            {isAudioDevice(selectedDevice) && (
              <div className="text-xs">
                <AudioControls device={selectedDevice}
                  onChange={(patch) => onUpdateDevice(selectedDevice.id, patch)} />
              </div>
            )}

            {algorithmKind(selectedDevice) && (
              <div className="text-xs">
                <AlgorithmPicker kind={algorithmKind(selectedDevice)!} value={selectedDevice.algorithm}
                  onChange={(algorithm) => onUpdateDevice(selectedDevice.id, { algorithm })} />
              </div>
            )}

            <div>
              <label htmlFor="dev-fault-select" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                {t.blueprint.faultMode}
              </label>
              <select
                id="dev-fault-select"
                value={selectedDevice.faultInjected}
                onChange={(e) =>
                  onUpdateDevice(selectedDevice.id, {
                    faultInjected: e.target.value as VirtualDevice['faultInjected'],
                  })
                }
                className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md text-xs"
              >
                <option value="none">{t.blueprint.faultOptions.none}</option>
                <option value="sensor_drift">{t.blueprint.faultOptions.sensor_drift}</option>
                <option value="stuck_valve">{t.blueprint.faultOptions.stuck_valve}</option>
                <option value="packet_loss">{t.blueprint.faultOptions.packet_loss}</option>
              </select>
            </div>
          </div>
        ) : selectedRoom ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className={`text-xs font-semibold uppercase tracking-wider ${themeSpec.accentTextClass}`}>
                {t.blueprint.zoneInspector}
              </h3>
              {rooms.length > 1 && (
                <button
                  type="button"
                  onClick={() => onDeleteRoom(selectedRoom.id)}
                  aria-label={selectedRoom.name}
                  className="p-1 text-slate-500 hover:text-rose-500 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            <div>
              <label htmlFor="room-name-input" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                {t.blueprint.zoneName}
              </label>
              <input
                id="room-name-input"
                type="text"
                value={selectedRoom.name}
                onChange={(e) => onUpdateRoom(selectedRoom.id, { name: e.target.value })}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="room-target-temp" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  {t.blueprint.setpoint}
                </label>
                <input
                  id="room-target-temp"
                  type="number"
                  step="0.5"
                  min="10"
                  max="30"
                  value={selectedRoom.targetTempC}
                  onChange={(e) =>
                    onUpdateRoom(selectedRoom.id, {
                      targetTempC: Number(e.target.value) || 20,
                    })
                  }
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="room-rvalue" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  {t.blueprint.wallRValue}
                </label>
                <input
                  id="room-rvalue"
                  type="number"
                  step="0.2"
                  min="0.5"
                  max="10"
                  value={selectedRoom.insulationRValue}
                  onChange={(e) =>
                    onUpdateRoom(selectedRoom.id, {
                      insulationRValue: Number(e.target.value) || 3.5,
                    })
                  }
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md text-xs font-mono tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="room-sound" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                {prefs.language === 'tr' ? 'Ses yalıtımı' : 'Sound insulation'}
              </label>
              <select
                id="room-sound"
                value={selectedRoom.soundInsulation ?? 'normal'}
                onChange={(e) =>
                  onUpdateRoom(selectedRoom.id, { soundInsulation: e.target.value as Room['soundInsulation'] })
                }
                className="w-full px-2.5 py-1.5 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 rounded-md text-xs"
              >
                <option value="low">{prefs.language === 'tr' ? 'Zayıf' : 'Low'}</option>
                <option value="normal">Normal</option>
                <option value="high">{prefs.language === 'tr' ? 'İyi' : 'High'}</option>
                <option value="studio">{prefs.language === 'tr' ? 'Stüdyo (çok iyi)' : 'Studio (very high)'}</option>
              </select>
            </div>

            <div>
              <label htmlFor="room-occupants" className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                {formatMessage(t.blueprint.simulatedOccupants, { count: selectedRoom.occupantCount })}
              </label>
              <input
                id="room-occupants"
                type="range"
                min="0"
                max="8"
                step="1"
                value={selectedRoom.occupantCount}
                onChange={(e) =>
                  onUpdateRoom(selectedRoom.id, { occupantCount: Number(e.target.value) })
                }
                className="w-full accent-sky-500"
              />
            </div>

            <div className="pt-3 border-t border-slate-300/70 dark:border-white/10 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">{t.blueprint.ambientTemp}</span>
                <span className="font-mono tabular-nums">
                  {selectedRoom.currentTempC.toFixed(2)} °C
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">{t.blueprint.co2Level}</span>
                <span className="font-mono tabular-nums">
                  {Math.round(selectedRoom.co2Ppm)} ppm
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">{t.blueprint.airExchange}</span>
                <span className="font-mono tabular-nums">
                  {selectedRoom.airflowAch.toFixed(2)} ACH
                </span>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-600 dark:text-slate-400">{t.blueprint.selectHint}</p>
        )}
      </aside>
    </div>
  );
};
