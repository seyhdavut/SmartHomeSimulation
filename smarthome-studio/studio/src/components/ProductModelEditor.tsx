
import { useState } from 'react';
import { errorMessage } from '../api/client';
import { ProductSchema, type ProductModel } from '../domain/experiment';
import { DeviceCategory, DeviceType, type VirtualDevice } from '../types/studio';
import { usePreferences } from '../context/PreferencesContext';
import { actionStyle, inputStyle, StudioDialog } from './StudioDialog';

export const VACUUM_MODEL = {
  id: 'virtual-x1', version: '1.0.0', kind: 'VACUUM', watts: 45, thermalCapacityWatts: 0,
  vacuum: { cellMeters: .35, speedMetersPerSec: .45, batteryWh: 35, returnAtPct: 18 },
} as const;

const PRODUCT_KINDS = ['AC', 'BULB', 'FAN', 'HEATER', 'WINDOW', 'EXHAUST', 'VACUUM', 'SMART_SPEAKER', 'MUSIC_SYSTEM', 'WIFI_ROUTER', 'SOUND_METER'] as const;

const DEVICE_TYPE_BY_KIND: Partial<Record<ProductModel['kind'], DeviceType>> = {
  VACUUM: DeviceType.ROBOT_VACUUM, AC: DeviceType.HVAC_HEAT_PUMP, FAN: DeviceType.EXHAUST_FAN,
  EXHAUST: DeviceType.EXHAUST_FAN, HEATER: DeviceType.RADIANT_HEATER,
  BULB: DeviceType.LED_ARRAY, WINDOW: DeviceType.SMART_WINDOW,
  SMART_SPEAKER: DeviceType.SMART_SPEAKER, MUSIC_SYSTEM: DeviceType.MUSIC_SYSTEM,
  WIFI_ROUTER: DeviceType.WIFI_ROUTER, SOUND_METER: DeviceType.SOUND_METER,
};

const KIND_BY_TYPE: Partial<Record<DeviceType, ProductModel['kind']>> = {
  [DeviceType.HVAC_HEAT_PUMP]: 'AC', [DeviceType.RADIANT_HEATER]: 'HEATER', [DeviceType.MOTORIZED_VENT]: 'WINDOW',
  [DeviceType.SMART_WINDOW]: 'WINDOW', [DeviceType.EXHAUST_FAN]: 'EXHAUST', [DeviceType.LED_ARRAY]: 'BULB',
  [DeviceType.ROBOT_VACUUM]: 'VACUUM', [DeviceType.SMART_SPEAKER]: 'SMART_SPEAKER', [DeviceType.MUSIC_SYSTEM]: 'MUSIC_SYSTEM',
  [DeviceType.WIFI_ROUTER]: 'WIFI_ROUTER', [DeviceType.SOUND_METER]: 'SOUND_METER',
};

/** Same heat capacity the Java engine assumes for a built-in air conditioner. */
const thermalCapacity = (kind: ProductModel['kind'], watts: number) => kind === 'AC' ? Math.min(30_000, Math.round(watts * 2.9)) : 0;

export function defaultModel(device: VirtualDevice): ProductModel {
  const kind = KIND_BY_TYPE[device.type] ?? 'VACUUM';
  if (kind === 'VACUUM') return ProductSchema.parse({ ...VACUUM_MODEL, watts: device.maxPowerWatts });
  return {
    id: 'virtual-' + kind.toLowerCase(), version: '1.0.0', kind, watts: device.maxPowerWatts,
    thermalCapacityWatts: thermalCapacity(kind, device.maxPowerWatts),
  };
}

export function applyProductModel(result: ProductModel): Partial<VirtualDevice> {
  return { model: result, type: DEVICE_TYPE_BY_KIND[result.kind],
    category: result.kind === 'SOUND_METER' ? DeviceCategory.SENSOR : DeviceCategory.ACTUATOR, maxPowerWatts: result.watts };
}

const KIND_LABELS: Record<ProductModel['kind'], [string, string]> = {
  FAN: ['Fan', 'Vantilatör'], VACUUM: ['Robot vacuum', 'Robot süpürge'], AC: ['Air conditioner', 'Klima'], HEATER: ['Heater', 'Isıtıcı'],
  WINDOW: ['Smart window', 'Akıllı pencere'], EXHAUST: ['Exhaust fan', 'Aspiratör'], BULB: ['Lamp', 'Lamba'],
  SMART_SPEAKER: ['Smart speaker', 'Akıllı hoparlör'], MUSIC_SYSTEM: ['Music system', 'Müzik sistemi'],
  WIFI_ROUTER: ['Wi-Fi router', 'Wi-Fi yönlendirici'], SOUND_METER: ['Sound level meter', 'Ses ölçer (dB)'],
};

export function ProductModelForm({ model, onChange }: { model: ProductModel; onChange: (model: ProductModel) => void }) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const patch = (next: Partial<ProductModel>) => onChange({ ...model, ...next });
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="text-xs">{tr ? 'Cihaz türü' : 'Device kind'}
        <select className={inputStyle} value={model.kind}
          onChange={event => patch({
            kind: event.target.value as ProductModel['kind'],
            thermalCapacityWatts: thermalCapacity(event.target.value as ProductModel['kind'], model.watts),
            vacuum: event.target.value === 'VACUUM' ? (model.vacuum ?? VACUUM_MODEL.vacuum) : undefined,
          })}>
          {PRODUCT_KINDS.map(kind => <option key={kind} value={kind}>{KIND_LABELS[kind][tr ? 1 : 0]}</option>)}
        </select>
      </label>
      <label className="text-xs">{tr ? 'Güç (W)' : 'Power (W)'}
        <input type="number" min={0} max={30000} step={1} className={inputStyle} value={model.watts}
          onChange={event => patch({ watts: Number(event.target.value) })} />
      </label>
      {(model.kind === 'AC' || model.kind === 'HEATER') && (
        <label className="text-xs">{tr ? 'Isıl kapasite (W)' : 'Thermal capacity (W)'}
          <input type="number" min={0} max={30000} step={1} className={inputStyle} value={model.thermalCapacityWatts}
            onChange={event => patch({ thermalCapacityWatts: Number(event.target.value) })} />
        </label>
      )}
      {model.kind === 'VACUUM' && (
        <>
          <label className="text-xs">{tr ? 'Hücre boyutu (m)' : 'Cell size (m)'}
            <input type="number" min={.3} max={2} step={.01} className={inputStyle} value={model.vacuum?.cellMeters ?? VACUUM_MODEL.vacuum.cellMeters}
              onChange={event => patch({ vacuum: { ...(model.vacuum ?? VACUUM_MODEL.vacuum), cellMeters: Number(event.target.value) } })} />
          </label>
          <label className="text-xs">{tr ? 'Hız (m/s)' : 'Speed (m/s)'}
            <input type="number" min={.05} max={1.5} step={.01} className={inputStyle} value={model.vacuum?.speedMetersPerSec ?? VACUUM_MODEL.vacuum.speedMetersPerSec}
              onChange={event => patch({ vacuum: { ...(model.vacuum ?? VACUUM_MODEL.vacuum), speedMetersPerSec: Number(event.target.value) } })} />
          </label>
          <label className="text-xs">{tr ? 'Batarya (Wh)' : 'Battery (Wh)'}
            <input type="number" min={1} max={1000} step={1} className={inputStyle} value={model.vacuum?.batteryWh ?? VACUUM_MODEL.vacuum.batteryWh}
              onChange={event => patch({ vacuum: { ...(model.vacuum ?? VACUUM_MODEL.vacuum), batteryWh: Number(event.target.value) } })} />
          </label>
          <label className="text-xs">{tr ? 'Dönüş eşiği (%)' : 'Return threshold (%)'}
            <input type="number" min={2} max={95} step={1} className={inputStyle} value={model.vacuum?.returnAtPct ?? VACUUM_MODEL.vacuum.returnAtPct}
              onChange={event => patch({ vacuum: { ...(model.vacuum ?? VACUUM_MODEL.vacuum), returnAtPct: Number(event.target.value) } })} />
          </label>
        </>
      )}
    </div>
  );
}

export function ProductModelEditor({ device, onUpdate, onClose }: {
  device: VirtualDevice;
  onUpdate: (patch: Partial<VirtualDevice>) => void;
  onClose: () => void;
}) {
  const { prefs } = usePreferences();
  const tr = prefs.language === 'tr';
  const [model, setModel] = useState<ProductModel>(() => ProductSchema.parse(device.model ?? defaultModel(device)));
  const [error, setError] = useState('');
  const apply = () => {
    try {
      const patch = applyProductModel(ProductSchema.parse(model));
      // A damper stays a damper: only change the device type when the chosen kind differs.
      if (KIND_BY_TYPE[device.type] === model.kind) delete patch.type;
      onUpdate(patch);
      onClose();
    } catch (failure) { setError(errorMessage(failure)); }
  };
  return (
    <StudioDialog title={tr ? 'Sanal ürün modeli' : 'Virtual product model'} onClose={onClose}>
      <p className="mb-3 text-sm">{device.name} · {tr ? 'Sanal cihaz' : 'Virtual device'}</p>
      <ProductModelForm model={model} onChange={setModel} />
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
