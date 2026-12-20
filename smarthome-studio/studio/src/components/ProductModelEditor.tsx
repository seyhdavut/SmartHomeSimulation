
import { useState } from 'react';
import { errorMessage } from '../api/client';
import { ProductSchema } from '../domain/experiment';
import { DeviceCategory, DeviceType, type VirtualDevice } from '../types/studio';
import { usePreferences } from '../context/PreferencesContext';
import { actionStyle, inputStyle, StudioDialog } from './StudioDialog';

export const VACUUM_MODEL = {
  id: 'virtual-x1', version: '1.0.0', kind: 'VACUUM', watts: 45, thermalCapacityWatts: 0,
  vacuum: { cellMeters: .35, speedMetersPerSec: .45, batteryWh: 35, returnAtPct: 18 },
} as const;

export function ProductModelEditor({ device, onUpdate, onClose }: {
  device: VirtualDevice;
  onUpdate: (patch: Partial<VirtualDevice>) => void;
  onClose: () => void;
}) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const [model, setModel] = useState(JSON.stringify(device.model ?? VACUUM_MODEL, null, 2));
  const [error, setError] = useState('');
  const apply = () => {
    try {
      const result = ProductSchema.parse(JSON.parse(model));
      const types: Partial<Record<typeof result.kind, DeviceType>> = {
        VACUUM: DeviceType.ROBOT_VACUUM, AC: DeviceType.HVAC_HEAT_PUMP, FAN: DeviceType.EXHAUST_FAN,
        EXHAUST: DeviceType.EXHAUST_FAN, HEATER: DeviceType.RADIANT_HEATER,
        BULB: DeviceType.LED_ARRAY, WINDOW: DeviceType.SMART_WINDOW,
        SMART_SPEAKER: DeviceType.SMART_SPEAKER, MUSIC_SYSTEM: DeviceType.MUSIC_SYSTEM,
      };
      onUpdate({ model: result, type: types[result.kind], category: DeviceCategory.ACTUATOR, maxPowerWatts: result.watts });
      onClose();
    } catch (failure) { setError(errorMessage(failure)); }
  };
  return (
    <StudioDialog title={tr ? 'Sanal ürün modeli' : 'Virtual product model'} onClose={onClose}>
      <p className="mb-3 text-sm">{device.name} · {tr ? 'Sanal cihaz' : 'Virtual device'}</p>
      <textarea aria-label="Product model JSON" className={inputStyle + ' font-mono'} spellCheck={false} rows={13}
        value={model} onChange={event => setModel(event.target.value)} />
      <div className="mt-3 flex items-center gap-2">
        <button type="button" className={actionStyle} onClick={apply}>{tr ? 'Modeli uygula' : 'Apply model'}</button>
        <button type="button" className={actionStyle} onClick={() => { onUpdate({ model: undefined }); onClose(); }}>
          {tr ? 'Varsayılanı kullan' : 'Use built-in model'}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 whitespace-pre-wrap text-sm text-rose-600">{error}</p>}
    </StudioDialog>
  );
}
