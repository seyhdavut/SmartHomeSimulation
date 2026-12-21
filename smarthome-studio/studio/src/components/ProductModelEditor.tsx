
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

const PRODUCT_KINDS = ['AC', 'BULB', 'FAN', 'HEATER', 'WINDOW', 'EXHAUST', 'VACUUM', 'SMART_SPEAKER', 'MUSIC_SYSTEM'] as const;

const DEVICE_TYPE_BY_KIND: Partial<Record<ProductModel['kind'], DeviceType>> = {
  VACUUM: DeviceType.ROBOT_VACUUM, AC: DeviceType.HVAC_HEAT_PUMP, FAN: DeviceType.EXHAUST_FAN,
  EXHAUST: DeviceType.EXHAUST_FAN, HEATER: DeviceType.RADIANT_HEATER,
  BULB: DeviceType.LED_ARRAY, WINDOW: DeviceType.SMART_WINDOW,
  SMART_SPEAKER: DeviceType.SMART_SPEAKER, MUSIC_SYSTEM: DeviceType.MUSIC_SYSTEM,
};

export function applyProductModel(result: ProductModel): Partial<VirtualDevice> {
  return { model: result, type: DEVICE_TYPE_BY_KIND[result.kind], category: DeviceCategory.ACTUATOR, maxPowerWatts: result.watts };
}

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
            vacuum: event.target.value === 'VACUUM' ? (model.vacuum ?? VACUUM_MODEL.vacuum) : undefined,
          })}>
          {PRODUCT_KINDS.map(kind => <option key={kind} value={kind}>{kind}</option>)}
        </select>
      </label>
      <label className="text-xs">{tr ? 'Güç (W)' : 'Power (W)'}
        <input type="number" min={0} max={30000} step={1} className={inputStyle} value={model.watts}
          onChange={event => patch({ watts: Number(event.target.value) })} />
      </label>
      <label className="text-xs">{tr ? 'Isıl kapasite (W)' : 'Thermal capacity (W)'}
        <input type="number" min={0} max={30000} step={1} className={inputStyle} value={model.thermalCapacityWatts}
          onChange={event => patch({ thermalCapacityWatts: Number(event.target.value) })} />
      </label>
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
  const [model, setModel] = useState<ProductModel>(() => ProductSchema.parse(device.model ?? VACUUM_MODEL));
  const [error, setError] = useState('');
  const apply = () => {
    try {
      onUpdate(applyProductModel(ProductSchema.parse(model)));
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
