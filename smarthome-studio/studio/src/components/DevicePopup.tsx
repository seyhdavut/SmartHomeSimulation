import React from 'react';
import { X } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import type { Room, VirtualDevice } from '../types/studio';
import { isAudioDevice } from '../hooks/useMusicPlayer';
import { AudioControls } from './AudioControls';
import { isSpeaker } from '../domain/audioLink';
import { AlgorithmPicker, algorithmKind } from './AlgorithmPicker';

interface DevicePopupProps {
  device: VirtualDevice;
  rooms: Room[];
  readOnly?: boolean;
  onChange: (patch: Partial<VirtualDevice>) => void;
  onClose: () => void;
}

const CLIMATE = ['hvac_heat_pump', 'radiant_heater'];
const FANNED = ['hvac_heat_pump', 'exhaust_fan'];

/** Parameter editor opened by clicking a device in either 3D view. Changes apply to the running simulation. */
export const DevicePopup: React.FC<DevicePopupProps> = ({ device, rooms, readOnly, onChange, onClose }) => {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const sensor = device.category === 'sensor';
  const row = 'flex items-center justify-between gap-3';
  const select = 'rounded-md border border-slate-500 bg-slate-900 text-slate-100 px-2 py-1';

  const check = (label: string, checked: boolean, change: (value: boolean) => void) => (
    <label className={row}>
      <span>{label}</span>
      <input type="checkbox" className="h-5 w-5" checked={checked} disabled={readOnly}
        onChange={event => change(event.target.checked)} />
    </label>
  );
  const slider = (label: string, value: number, min: number, max: number, step: number, text: string,
    change: (value: number) => void) => (
    <label className="block">
      <span className={row}><span>{label}</span><strong>{text}</strong></span>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value} disabled={readOnly}
        onChange={event => change(Number(event.target.value))} />
    </label>
  );

  return (
    <div role="dialog" aria-label={device.name}
      className="absolute right-3 top-3 z-30 w-72 max-h-[calc(100%-1.5rem)] overflow-auto rounded-xl border border-slate-500 bg-slate-950/95 p-4 text-sm text-slate-100 shadow-2xl space-y-3">
      <div className={row}>
        <strong className="text-base">{device.name}</strong>
        <button type="button" aria-label={tr ? 'Kapat' : 'Close'} onClick={onClose} className="p-1"><X size={18} /></button>
      </div>

      {!sensor && check(tr ? 'Açık' : 'Power', device.enabled, value => onChange({ enabled: value, manual: true }))}

      {device.type === 'hvac_heat_pump' && (
        <label className={row}>
          <span>{tr ? 'Mod' : 'Mode'}</span>
          <select className={select} value={device.mode ?? 'auto'} disabled={readOnly}
            onChange={event => onChange({ mode: event.target.value as VirtualDevice['mode'] })}>
            <option value="auto">{tr ? 'Otomatik' : 'Auto'}</option>
            <option value="cool">{tr ? 'Soğutma' : 'Cool'}</option>
            <option value="heat">{tr ? 'Isıtma' : 'Heat'}</option>
            <option value="fan">{tr ? 'Yalnız fan' : 'Fan only'}</option>
          </select>
        </label>
      )}

      {CLIMATE.includes(device.type) && slider(tr ? 'Hedef sıcaklık' : 'Setpoint', device.setpoint ?? 22, 16, 30, .5,
        (device.setpoint ?? 22).toFixed(1) + ' °C', value => onChange({ setpoint: value }))}

      {FANNED.includes(device.type) && slider(tr ? 'Fan hızı' : 'Fan speed',
        device.manual ? device.fan ?? .75 : device.activeFan ?? device.fan ?? .75, .1, 1, .05,
        Math.round((device.manual ? device.fan ?? .75 : device.activeFan ?? device.fan ?? .75) * 100) + '%',
        value => onChange({ fan: value, manual: true }))}

      {!sensor && !isSpeaker(device) && check(tr ? 'Algoritma yönetsin' : 'Let the controller decide', !device.manual,
        value => onChange({ manual: !value, fan: device.activeFan ?? device.fan }))}

      {algorithmKind(device) && (
        <AlgorithmPicker kind={algorithmKind(device)!} value={device.algorithm} disabled={readOnly}
          onChange={algorithm => onChange({ algorithm, manual: false })} />
      )}

      {(device.type === 'robot_vacuum' || device.model?.kind === 'VACUUM') && (
        <fieldset className="space-y-1">
          <legend className="font-semibold">{tr ? 'Gezeceği odalar' : 'Rooms to clean'}</legend>
          {rooms.map(room => {
            const home = room.id === device.roomId;
            const order = home ? 0 : (device.rooms ?? []).indexOf(room.id) + 1;
            return (
              <label key={room.id} className={row}>
                <span>{room.name}{order > 0 ? ' (' + (order + 1) + '.)' : ''}</span>
                <input type="checkbox" className="h-5 w-5" disabled={readOnly || home} checked={home || order > 0}
                  onChange={event => onChange({ rooms: event.target.checked
                    ? [...(device.rooms ?? []), room.id]
                    : (device.rooms ?? []).filter(id => id !== room.id) })} />
              </label>
            );
          })}
          <p className="text-xs text-slate-400">{tr ? 'Başka odaya yalnızca açık kapıdan geçer.'
            : 'It reaches another room only through an open door.'}</p>
        </fieldset>
      )}

      {isAudioDevice(device) && <AudioControls device={device} readOnly={readOnly} onChange={onChange} />}

      {sensor && slider(tr ? 'Ölçüm gecikmesi' : 'Delay', device.measurementDelaySec ?? 0, 0, 60, 1,
        (device.measurementDelaySec ?? 0) + ' s', value => onChange({ measurementDelaySec: value }))}
      {sensor && slider(tr ? 'Gürültü' : 'Noise', Math.min(device.noiseSigma, 5), 0, 5, .1,
        device.noiseSigma.toFixed(1), value => onChange({ noiseSigma: value }))}

      {check(tr ? 'Çevrimiçi' : 'Online', device.online ?? true, value => onChange({ online: value }))}
      {check(tr ? 'Arızalı' : 'Failed', device.failed ?? false, value => onChange({ failed: value }))}

      <div className="border-t border-slate-700 pt-2 text-slate-300">
        {Math.round(device.powerWatts)} W
        {device.activeMode && device.type === 'hvac_heat_pump' && device.enabled && (
          <> · {device.activeMode === 'heat' ? (tr ? 'ısıtıyor' : 'heating')
            : device.activeMode === 'cool' ? (tr ? 'soğutuyor' : 'cooling') : 'fan'}</>
        )}
        {device.measurement && <> · {device.measurement.value.toFixed(1)} {device.measurement.unit}</>}
        {device.soundDb !== undefined && (
          <div>{tr ? 'Yaydığı ses (1 m)' : 'Emitted sound (1 m)'}: <strong>{device.soundDb.toFixed(0)} dB</strong></div>
        )}
        {device.rssiDbm !== undefined && (
          <div>{tr ? 'Wi-Fi sinyali' : 'Wi-Fi signal'}: <strong>{device.rssiDbm <= -100
            ? (tr ? 'yok' : 'none') : device.rssiDbm.toFixed(0) + ' dBm'}</strong></div>
        )}
      </div>
    </div>
  );
};
