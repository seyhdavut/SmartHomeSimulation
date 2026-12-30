import React, { useState } from 'react';
import { usePreferences } from '../context/PreferencesContext';
import { DEVICE_CATALOG_META } from '../data/seedProject';
import type { ProductModel } from '../domain/experiment';
import { clampDeviceToRoom } from '../engine/validation';
import { DeviceType, type Room, type VirtualDevice } from '../types/studio';
import { AlgorithmPicker, algorithmKind } from './AlgorithmPicker';

/** Behaviour a new device borrows: engine physics, 3D model, Turkish label, English label, default watts. */
const KINDS: [ProductModel['kind'], DeviceType, string, string, number][] = [
  ['AC', DeviceType.HVAC_HEAT_PUMP, 'Klima', 'Air conditioner', 900],
  ['HEATER', DeviceType.RADIANT_HEATER, 'Isıtıcı', 'Heater', 1200],
  ['VACUUM', DeviceType.ROBOT_VACUUM, 'Robot süpürge', 'Robot vacuum', 40],
  ['EXHAUST', DeviceType.EXHAUST_FAN, 'Havalandırma fanı', 'Exhaust fan', 55],
  ['BULB', DeviceType.LED_ARRAY, 'Lamba', 'Light', 40],
  ['WINDOW', DeviceType.SMART_WINDOW, 'Akıllı pencere', 'Smart window', 12],
  ['SMART_SPEAKER', DeviceType.SMART_SPEAKER, 'Akıllı hoparlör', 'Smart speaker', 15],
  ['MUSIC_SYSTEM', DeviceType.MUSIC_SYSTEM, 'Müzik sistemi', 'Music system', 60],
  ['WIFI_ROUTER', DeviceType.WIFI_ROUTER, 'Wi-Fi yönlendirici', 'Wi-Fi router', 12],
  ['SOUND_METER', DeviceType.SOUND_METER, 'Ses ölçer (dB)', 'Sound level meter', 1],
];

export const NewDeviceForm: React.FC<{ room: Room | null; onAdd: (device: VirtualDevice) => void }> = ({ room, onAdd }) => {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const [kind, setKind] = useState<ProductModel['kind']>('AC');
  const [name, setName] = useState('');
  const [watts, setWatts] = useState(900);
  const [algorithm, setAlgorithm] = useState<VirtualDevice['algorithm']>();
  const chosen = KINDS.find(entry => entry[0] === kind)!;
  const [, type, turkish, english] = chosen;
  const choice = algorithmKind({ type });
  const field = 'mt-1 w-full rounded-md border border-slate-500 bg-slate-900 px-2 py-1 text-slate-100';

  const add = () => {
    if (!room) return;
    const meta = DEVICE_CATALOG_META[type];
    const position = clampDeviceToRoom(room.x + room.width / 2, room.y + room.height / 2, room);
    const id = 'dev-' + Date.now();
    onAdd({
      id, name: name.trim() || (tr ? turkish : english), type, category: meta.category, roomId: room.id,
      x: position.x, y: position.y, enabled: true, powerWatts: 0, maxPowerWatts: watts, readingValue: 0,
      readingUnit: meta.unit, samplingRateHz: 5, noiseSigma: .03, faultInjected: 'none', algorithm,
      model: { id: 'custom-' + id, version: '1', kind, watts,
        thermalCapacityWatts: kind === 'AC' ? Math.min(30_000, Math.round(watts * 2.9)) : 0 },
    });
    setName('');
  };

  return (
    <details className="mt-3 rounded-lg border border-slate-500 p-2 text-xs">
      <summary className="cursor-pointer font-semibold">{tr ? 'Yeni cihaz oluştur' : 'Create a new device'}</summary>
      <div className="mt-2 space-y-2">
        <label className="block">{tr ? 'Tür' : 'Type'}
          <select className={field} value={kind} onChange={event => {
            const next = KINDS.find(entry => entry[0] === event.target.value)!;
            setKind(next[0]);
            setWatts(next[4]);
            setAlgorithm(undefined);
          }}>
            {KINDS.map(entry => <option key={entry[0]} value={entry[0]}>{entry[tr ? 2 : 3]}</option>)}
          </select>
        </label>
        <label className="block">{tr ? 'Ad' : 'Name'}
          <input className={field} maxLength={60} value={name} placeholder={tr ? turkish : english}
            onChange={event => setName(event.target.value)} />
        </label>
        <label className="block">{tr ? 'Güç (W)' : 'Power (W)'}
          <input className={field} type="number" min={1} max={30000} value={watts}
            onChange={event => setWatts(Math.min(30000, Math.max(0, Number(event.target.value))))} />
        </label>
        {choice ? <AlgorithmPicker kind={choice} value={algorithm} onChange={setAlgorithm} />
          : <p className="opacity-80">{tr ? 'Bu türde algoritma seçimi yoktur; siz veya kurallar yönetir.'
            : 'This type has no algorithm; you or the rules drive it.'}</p>}
        <button type="button" disabled={!room} onClick={add}
          className="w-full rounded-md border border-slate-500 px-2 py-1 font-semibold">
          {tr ? 'Odaya ekle' : 'Add to room'}{room ? ': ' + room.name : ''}
        </button>
      </div>
    </details>
  );
};
