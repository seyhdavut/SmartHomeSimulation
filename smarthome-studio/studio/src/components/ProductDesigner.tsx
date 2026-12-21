import { useEffect, useMemo, useState } from 'react';
import type { StudioApi } from '../api/client';
import { errorMessage } from '../api/client';
import { usePreferences } from '../context/PreferencesContext';
import { type AlgorithmOption, type AlgorithmParamSchema, type ProductModel, ProductSchema } from '../domain/experiment';
import type { Pipeline } from '../domain/experiment';
import { clampDeviceToRoom, findContainingRoom } from '../engine/validation';
import { DeviceCategory, type ExecutionTraceEntry, type Room, type VirtualDevice } from '../types/studio';
import { applyProductModel, ProductModelForm, VACUUM_MODEL } from './ProductModelEditor';
import { actionStyle, inputStyle } from './StudioDialog';

const CATALOG_STORAGE_KEY = 'simstudio_product_catalog_v1';

export interface ProductDefinition {
  id: string;
  name: string;
  model: ProductModel;
  behavior?: { role: 'controller' | 'route'; algorithmId: string; parameters: Record<string, number> };
}

function behaviorRoleForKind(kind: ProductModel['kind']): 'controller' | 'route' | null {
  if (kind === 'VACUUM') return 'route';
  if (kind === 'AC' || kind === 'HEATER') return 'controller';
  return null;
}

function loadCatalog(): ProductDefinition[] {
  try {
    const raw = window.localStorage.getItem(CATALOG_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ProductDefinition[]) : [];
  } catch { return []; }
}

function saveCatalog(products: ProductDefinition[]) {
  window.localStorage.setItem(CATALOG_STORAGE_KEY, JSON.stringify(products));
}

function defaultParameters(option: AlgorithmOption): Record<string, number> {
  const schema = option.paramSchema;
  if (!schema) return { ...option.parameters };
  const out: Record<string, number> = {};
  for (const entry of schema) out[entry.key] = option.parameters[entry.key] ?? entry.min;
  return out;
}

export function ProductDesigner({ api, rooms, devices, pipeline, traces, onAddDevice, onApplyPipeline }: {
  api: StudioApi;
  rooms: Room[];
  devices: VirtualDevice[];
  pipeline: Pipeline;
  traces: ExecutionTraceEntry[];
  onAddDevice: (device: VirtualDevice) => void;
  onApplyPipeline: (pipeline: Pipeline) => void;
}) {
  const { prefs, themeSpec } = usePreferences();
  const tr = prefs.language === 'tr';

  const [catalog, setCatalog] = useState<ProductDefinition[]>(() => loadCatalog());
  useEffect(() => saveCatalog(catalog), [catalog]);

  const [selectedId, setSelectedId] = useState<string | null>(catalog[0]?.id ?? null);
  const [name, setName] = useState('');
  const [model, setModel] = useState<ProductModel>(VACUUM_MODEL);
  const [algorithmId, setAlgorithmId] = useState<string>('');
  const [parameters, setParameters] = useState<Record<string, number>>({});
  const [roomId, setRoomId] = useState<string>(rooms[0]?.id ?? '');
  const [options, setOptions] = useState<AlgorithmOption[]>([]);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    let active = true;
    void api.algorithms().then(values => { if (active) setOptions(values); })
      .catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [api]);

  const role = behaviorRoleForKind(model.kind);
  const behaviorOptions = useMemo(() => options.filter(option => option.kind === role), [options, role]);
  const selectedAlgorithm = behaviorOptions.find(option => option.id === algorithmId);

  const selectAlgorithm = (id: string) => {
    setAlgorithmId(id);
    const option = behaviorOptions.find(value => value.id === id);
    setParameters(option ? defaultParameters(option) : {});
  };

  const loadFromCatalog = (product: ProductDefinition) => {
    setSelectedId(product.id);
    setName(product.name);
    setModel(product.model);
    if (product.behavior) {
      setAlgorithmId(product.behavior.algorithmId);
      setParameters(product.behavior.parameters);
    } else {
      setAlgorithmId('');
      setParameters({});
    }
    setError('');
    setStatus('');
  };

  const startNewProduct = () => {
    setSelectedId(null);
    setName('');
    setModel(VACUUM_MODEL);
    setAlgorithmId('');
    setParameters({});
    setError('');
    setStatus('');
  };

  const changeModel = (next: ProductModel) => {
    setModel(next);
    const nextRole = behaviorRoleForKind(next.kind);
    if (nextRole !== behaviorRoleForKind(model.kind)) { setAlgorithmId(''); setParameters({}); }
  };

  const saveProduct = () => {
    try {
      const parsed = ProductSchema.parse(model);
      if (!name.trim()) { setError(tr ? 'Bir ürün adı girin.' : 'Enter a product name.'); return; }
      const behavior = role && algorithmId ? { role, algorithmId, parameters } : undefined;
      const id = selectedId ?? `prod-${Date.now()}`;
      const entry: ProductDefinition = { id, name: name.trim(), model: parsed, behavior };
      setCatalog(prev => (selectedId && prev.some(item => item.id === selectedId))
        ? prev.map(item => (item.id === selectedId ? entry : item))
        : [...prev, entry]);
      setSelectedId(id);
      setError('');
      setStatus(tr ? 'Ürün kaydedildi.' : 'Product saved.');
    } catch (failure) { setError(errorMessage(failure)); }
  };

  const deleteProduct = (id: string) => {
    setCatalog(prev => prev.filter(item => item.id !== id));
    if (selectedId === id) startNewProduct();
  };

  const addToRoom = (product: ProductDefinition) => {
    const room = rooms.find(value => value.id === roomId) ?? rooms[0];
    if (!room) { setError(tr ? 'Önce bir oda ekleyin.' : 'Add a room first.'); return; }
    const center = clampDeviceToRoom(room.x + room.width / 2, room.y + room.height / 2, room);
    const patch = applyProductModel(product.model);
    const device: VirtualDevice = {
      id: `dev-${Date.now()}`,
      name: product.name,
      type: patch.type!,
      category: patch.category ?? DeviceCategory.ACTUATOR,
      roomId: findContainingRoom(center.x, center.y, rooms)?.id ?? room.id,
      x: center.x, y: center.y,
      enabled: true,
      powerWatts: Math.round(product.model.watts * .2),
      maxPowerWatts: patch.maxPowerWatts ?? product.model.watts,
      model: patch.model,
      readingValue: 0, readingUnit: '',
      samplingRateHz: 5, noiseSigma: .03, faultInjected: 'none',
    };
    onAddDevice(device);
    if (product.behavior) {
      onApplyPipeline({
        ...pipeline,
        [product.behavior.role]: { id: product.behavior.algorithmId, parameters: product.behavior.parameters },
      });
    }
    setStatus(tr ? `${room.name} odasına eklendi.` : `Added to ${room.name}.`);
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-transparent text-slate-900 dark:text-slate-100">
      <aside className="studio-glass-panel w-full lg:w-64 border-b lg:border-b-0 lg:border-r p-4 flex flex-col gap-3 overflow-y-auto shrink-0">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            {tr ? 'Ürün kataloğu' : 'Product catalog'}
          </h2>
          <button type="button" className={`px-2 py-1 text-xs font-medium rounded ${themeSpec.accentTextClass}`} onClick={startNewProduct}>
            {tr ? '+ Yeni' : '+ New'}
          </button>
        </div>
        <div className="space-y-1.5">
          {catalog.length === 0 && <p className="text-xs text-slate-500">{tr ? 'Henüz ürün yok.' : 'No products yet.'}</p>}
          {catalog.map(product => (
            <div key={product.id} className={`rounded-lg border p-2.5 ${selectedId === product.id ? themeSpec.chipActiveClass : 'studio-glass-card'}`}>
              <button type="button" className="text-left text-xs font-medium truncate w-full" onClick={() => loadFromCatalog(product)}>
                {product.name}
              </button>
              <p className="text-[11px] text-slate-500 mt-0.5">{product.model.kind} · {product.model.watts} W</p>
              <div className="mt-1.5 flex gap-2">
                <button type="button" className="text-[11px] underline" onClick={() => addToRoom(product)}>
                  {tr ? 'Odaya ekle' : 'Add to room'}
                </button>
                <button type="button" className="text-[11px] text-rose-600 dark:text-rose-400 underline" onClick={() => deleteProduct(product.id)}>
                  {tr ? 'Sil' : 'Delete'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 bg-transparent p-4 gap-4 overflow-y-auto">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
            {tr ? 'Ürün tasarımcısı' : 'Product designer'}
          </h2>
          <label className="block text-xs mb-3">
            {tr ? 'Ürün adı' : 'Product name'}
            <input className={inputStyle} value={name} onChange={event => setName(event.target.value)} placeholder={tr ? 'ör. Marka X Vakum' : 'e.g. Brand X Vacuum'} />
          </label>
          <ProductModelForm model={model} onChange={changeModel} />
        </div>

        {role && (
          <div className="pt-3 border-t border-slate-300/70 dark:border-white/10">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
              {tr ? 'Davranış profili' : 'Behavior profile'}
            </h3>
            <p className="text-[11px] text-slate-500 mb-2">
              {tr
                ? 'Bu davranış, bu türdeki tüm cihazlar için koşu genelinde paylaşılır (aynı anda yalnızca bir profil aktif olur).'
                : 'This behavior is shared across all devices of this kind for the run (only one profile is active at a time).'}
            </p>
            <select className={inputStyle} value={algorithmId} onChange={event => selectAlgorithm(event.target.value)}>
              <option value="">{tr ? 'Bir profil seçin' : 'Select a profile'}</option>
              {behaviorOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
            {selectedAlgorithm?.paramSchema && (
              <div className="mt-3 space-y-3">
                {selectedAlgorithm.paramSchema.map((entry: AlgorithmParamSchema) => (
                  <div key={entry.key}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <label htmlFor={`param-${entry.key}`}>{entry.label}</label>
                      <span className="font-mono tabular-nums">{parameters[entry.key] ?? entry.min}{entry.unit ? ` ${entry.unit}` : ''}</span>
                    </div>
                    <input id={`param-${entry.key}`} type="range" min={entry.min} max={entry.max} step={entry.step}
                      value={parameters[entry.key] ?? entry.min}
                      onChange={event => setParameters(prev => ({ ...prev, [entry.key]: Number(event.target.value) }))}
                      className="w-full accent-sky-500" />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="pt-3 border-t border-slate-300/70 dark:border-white/10 flex flex-wrap items-center gap-2">
          <label className="text-xs">
            {tr ? 'Hedef oda' : 'Target room'}
            <select className={inputStyle} value={roomId} onChange={event => setRoomId(event.target.value)}>
              {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
            </select>
          </label>
          <button type="button" className={actionStyle} onClick={saveProduct}>{tr ? 'Ürünü kaydet' : 'Save product'}</button>
          <button type="button" className={actionStyle} disabled={!selectedId && catalog.every(item => item.name !== name)}
            onClick={() => {
              const existing = catalog.find(item => item.id === selectedId);
              if (existing) addToRoom(existing);
              else setError(tr ? 'Odaya eklemeden önce kaydedin.' : 'Save the product before adding it to a room.');
            }}>
            {tr ? 'Odaya ekle' : 'Add to room'}
          </button>
        </div>
        {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-300">{error}</p>}
        {status && <p className="text-sm text-emerald-600 dark:text-emerald-300">{status}</p>}
      </div>

      <aside className="studio-glass-panel w-full lg:w-80 border-t lg:border-t-0 lg:border-l p-4 flex flex-col gap-2 overflow-y-auto shrink-0">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
          {tr ? 'Çalışma izi' : 'Execution trace'}
        </h3>
        {traces.length === 0 ? (
          <p className="text-xs text-slate-500">{tr ? 'Henüz olay yok.' : 'No events yet.'}</p>
        ) : (
          traces.slice(0, 25).map(entry => (
            <div key={entry.id} className="text-[11px] border-b border-slate-200 dark:border-slate-800/70 pb-1.5 last:border-b-0">
              <div className="flex items-center justify-between font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>{entry.simTimeLabel} · {entry.pluginClass}</span>
                <span>{entry.execTimeUs} µs</span>
              </div>
              <div className={entry.severity === 'fault' ? 'text-rose-600 dark:text-rose-300' : entry.severity === 'warn' ? 'text-amber-600 dark:text-amber-300' : ''}>
                [{entry.roomName}] {entry.action}
              </div>
            </div>
          ))
        )}
      </aside>
    </div>
  );
}
