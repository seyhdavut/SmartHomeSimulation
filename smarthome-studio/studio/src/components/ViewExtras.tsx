import React from 'react';
import { floorTitle, SIGNAL_RANGES, type FloorMode } from '../domain/space';
import type { VirtualDevice } from '../types/studio';

/** Device patch for a drop at a new floor position. */
export function movePatch(device: VirtualDevice, spot: { roomId: string; x: number; y: number }): Partial<VirtualDevice> {
  return {
    ...spot,
    live: undefined,
    // A vacuum's extra rooms never include its new home room.
    ...(device.rooms ? { rooms: device.rooms.filter(id => id !== spot.roomId) } : {}),
  };
}

export const MoveHint: React.FC<{ name: string }> = ({ name }) => (
  <div role="status"
    className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 whitespace-nowrap rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
    {document.documentElement.lang === 'en'
      ? `Moving ${name}: click to drop · Esc to cancel`
      : `${name} taşınıyor: bırakmak için tıklayın · Esc ile vazgeçin`}
  </div>
);

interface FloorLegendProps {
  mode: FloorMode;
  tr: boolean;
  stops: string[];
  /** Colour range of the temperature overlay. */
  range: { lo: number; hi: number };
}

export const FloorLegend: React.FC<FloorLegendProps> = ({ mode, tr, stops, range }) => {
  const { lo, hi } = mode === 'temp' ? range : SIGNAL_RANGES[mode];
  const digits = mode === 'temp' ? 1 : 0;
  const unit = mode === 'temp' ? '°C' : SIGNAL_RANGES[mode].unit;
  return (
    <>
      <div className="mb-1">{floorTitle(mode, tr)}</div>
      <div className="h-3 w-44 rounded-sm" aria-hidden="true"
        style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} />
      <div className="mt-0.5 flex w-44 justify-between font-mono tabular-nums">
        <span>{lo.toFixed(digits)}</span>
        <span>{((lo + hi) / 2).toFixed(digits)}</span>
        <span>{hi.toFixed(digits)} {unit}</span>
      </div>
    </>
  );
};
