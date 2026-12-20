import React, { useMemo, useState } from 'react';
import { Search, Trash2, Power, AlertTriangle } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { DEVICE_CATALOG_META } from '../data/seedProject';
import { DeviceCategory, Room, VirtualDevice } from '../types/studio';
import { ProductModelEditor } from './ProductModelEditor';

interface DevicesPanelProps {
  devices: VirtualDevice[];
  rooms: Room[];
  onUpdateDevice: (deviceId: string, patch: Partial<VirtualDevice>) => void;
  onDeleteDevice: (deviceId: string) => void;
  children?: React.ReactNode;
  readOnly?: boolean;
}

export const DevicesPanel: React.FC<DevicesPanelProps> = ({
  devices,
  rooms,
  onUpdateDevice,
  onDeleteDevice,
  children,
  readOnly,
}) => {
  const { prefs, t, themeSpec } = usePreferences();
  const tr = prefs.language === 'tr';
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DeviceCategory>('all');
  const [roomFilter, setRoomFilter] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = devices.find(device => device.id === editingId);

  const filteredDevices = useMemo(() => {
    return devices.filter((dev) => {
      if (categoryFilter !== 'all' && dev.category !== categoryFilter) return false;
      if (roomFilter !== 'all' && dev.roomId !== roomFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const catalogLabel = t.devices.catalog[dev.type] ?? DEVICE_CATALOG_META[dev.type].label;
        if (!dev.name.toLowerCase().includes(q) && !catalogLabel.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [devices, categoryFilter, roomFilter, searchQuery, t.devices.catalog]);

  const totalLoadWatts = devices.reduce((sum, device) => sum + device.powerWatts, 0);
  const faultCount = devices.filter(device => device.failed || device.faultInjected !== 'none').length;

  return (
    <div
      data-module="devices"
      className="flex-1 overflow-y-auto p-6 bg-transparent text-slate-900 dark:text-slate-100"
    >
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header & summary */}
        <div className="studio-glass-panel border rounded-xl flex flex-col sm:flex-row sm:items-end justify-between gap-4 p-5 shadow-lg">
          <div>
            <h1 className={`text-xl font-semibold ${themeSpec.accentTextClass}`}>
              {t.devices.title}
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              {t.devices.subtitle}
            </p>
          </div>
          <div className="flex items-center gap-6 text-xs font-mono tabular-nums">
            <div>
              <span className="text-slate-600 dark:text-slate-400 block">{t.devices.activeDevices}</span>
              <span className="text-base font-semibold text-emerald-600 dark:text-emerald-300">
                {devices.filter((d) => d.enabled).length} / {devices.length}
              </span>
            </div>
            <div>
              <span className="text-slate-600 dark:text-slate-400 block">{t.devices.aggregateLoad}</span>
              <span className={`text-base font-semibold ${themeSpec.accentTextClass}`}>
                {(totalLoadWatts / 1000).toFixed(2)} kW
              </span>
            </div>
            <div>
              <span className="text-slate-600 dark:text-slate-400 block">{t.devices.activeFaults}</span>
              <span
                className={`text-base font-semibold ${
                  faultCount > 0 ? 'text-rose-500 dark:text-rose-400' : 'text-fuchsia-600 dark:text-fuchsia-300'
                }`}
              >
                {faultCount}
              </span>
            </div>
          </div>
        </div>

        {/* Filter bar */}
        <div className="studio-glass-panel border rounded-xl flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 p-3">
          <div className="flex items-center gap-2 flex-1">
            <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.devices.searchPlaceholder}
              aria-label={t.devices.searchAria}
              className="w-full bg-transparent text-sm placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="studio-glass-card border flex items-center gap-1 p-1 rounded-lg">
              {(
                [
                  { id: 'all', label: t.devices.filters.all },
                  { id: DeviceCategory.SENSOR, label: t.devices.filters.sensors },
                  { id: DeviceCategory.ACTUATOR, label: t.devices.filters.actuators },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    categoryFilter === tab.id
                      ? `${themeSpec.chipActiveClass} border`
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              aria-label={t.devices.filters.allZones}
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              className="px-3 py-1.5 bg-white dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-800 rounded-lg text-xs"
            >
              <option value="all">{t.devices.filters.allZones}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* High-density registry table */}
        <div className="studio-glass-panel border rounded-xl overflow-x-auto shadow-lg">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className={`border-b border-slate-300/70 dark:border-white/10 text-[11px] font-semibold uppercase tracking-wider ${themeSpec.accentTextClass}`}>
                <th className="py-3 px-4">{t.devices.columns.device}</th>
                <th className="py-3 px-4">{t.devices.columns.zone}</th>
                <th className="py-3 px-4">{tr ? 'Bağlantı' : 'Connection'}</th>
                <th className="py-3 px-4 text-right">{t.devices.columns.telemetry}</th>
                <th className="py-3 px-4 text-right">{t.devices.columns.power}</th>
                <th className="py-3 px-4 text-right">{t.devices.columns.rate}</th>
                <th className="py-3 px-4">{t.devices.columns.faultSimulation}</th>
                <th className="py-3 px-4 text-right">{t.devices.columns.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70 text-xs">
              {filteredDevices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-600 dark:text-slate-400">
                    {t.devices.empty}
                  </td>
                </tr>
              ) : (
                filteredDevices.map((dev) => {
                  const room = rooms.find((r) => r.id === dev.roomId);
                  const typeLabel = t.devices.catalog[dev.type] ?? DEVICE_CATALOG_META[dev.type].label;
                  return (
                    <tr key={dev.id} className="hover:bg-slate-200/40 dark:hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{dev.name}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          {typeLabel} · {dev.category === DeviceCategory.ACTUATOR ? t.devices.actuator : t.devices.sensor}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                        {room?.name ?? t.devices.unassigned}
                      </td>
                      <td className="py-2.5 px-4">
                        <label className="inline-flex items-center gap-2 whitespace-nowrap">
                          <input type="checkbox" aria-label={(tr ? 'Çevrimiçi' : 'Online') + ': ' + dev.name}
                            disabled={readOnly} checked={dev.online !== false}
                            onChange={event => onUpdateDevice(dev.id, { online: event.target.checked })} />
                          {dev.online === false ? (tr ? 'Çevrimdışı' : 'Offline') : (tr ? 'Çevrimiçi' : 'Online')}
                        </label>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">
                        {dev.category === DeviceCategory.SENSOR && dev.measurement?.valid && dev.online !== false && dev.enabled
                          ? (
                            <>
                              {dev.measurement.value.toFixed(2)} {dev.measurement.unit}
                              <span className="block text-[10px] text-slate-500">
                                {dev.measurement.measuredAt.toFixed(2)} s → {dev.measurement.arrivedAt.toFixed(2)} s
                              </span>
                            </>
                          )
                          : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {dev.powerWatts.toFixed(1)} W
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {dev.category === DeviceCategory.SENSOR && (
                          <>
                            {dev.samplingRateHz} Hz
                            <label className="mt-1 flex items-center justify-end gap-1 whitespace-nowrap">
                              {tr ? 'Gecikme (s)' : 'Delay (s)'}
                              <input type="number" min={0} max={60} step={.1} disabled={readOnly}
                                aria-label={(tr ? 'Gecikme' : 'Sensor delay') + ': ' + dev.name}
                                className="w-16 rounded border border-slate-400/50 bg-transparent px-1"
                                value={dev.measurementDelaySec ?? 0} onChange={event => {
                                  const delay = event.target.valueAsNumber;
                                  if (Number.isFinite(delay)) onUpdateDevice(dev.id, { measurementDelaySec: Math.min(60, Math.max(0, delay)) });
                                }} />
                            </label>
                          </>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2">
                          {dev.faultInjected !== 'none' && (
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" aria-hidden="true" />
                          )}
                          <select
                            aria-label={`${t.devices.columns.faultSimulation}: ${dev.name}`}
                            value={dev.faultInjected}
                            disabled={readOnly}
                            onChange={(e) =>
                              onUpdateDevice(dev.id, {
                                faultInjected: e.target.value as VirtualDevice['faultInjected'],
                              })
                            }
                            className={`px-2 py-1 rounded border text-xs bg-white dark:bg-[#0B0F17] ${
                              dev.faultInjected === 'none'
                                ? 'border-slate-300 dark:border-slate-700'
                                : 'border-rose-500 text-rose-600 dark:text-rose-300'
                            }`}
                          >
                            <option value="none">{t.devices.faultShort.none}</option>
                            <option value="sensor_drift">{t.devices.faultShort.sensor_drift}</option>
                            <option value="stuck_valve">{t.devices.faultShort.stuck_valve}</option>
                            <option value="packet_loss">{t.devices.faultShort.packet_loss}</option>
                          </select>
                        </div>
                        <label className="mt-1 inline-flex items-center gap-2">
                          <input type="checkbox" checked={dev.failed === true} disabled={readOnly}
                            aria-label={(tr ? 'Arızalı' : 'Failed') + ': ' + dev.name}
                            onChange={event => onUpdateDevice(dev.id, { failed: event.target.checked })} />
                          {tr ? 'Arızalı' : 'Failed'}
                        </label>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {dev.category === DeviceCategory.ACTUATOR && !readOnly && (
                            <button type="button" className="rounded border px-1.5 py-1"
                              aria-label={(tr ? 'Ürün modeli' : 'Product model') + ': ' + dev.name}
                              onClick={() => setEditingId(dev.id)}>{tr ? 'Model' : 'Model'}</button>
                          )}
                          <button
                            type="button"
                            onClick={() => onUpdateDevice(dev.id, { enabled: !dev.enabled })}
                            disabled={readOnly}
                            aria-label={(tr ? 'Güç' : 'Power') + ': ' + dev.name}
                            aria-pressed={dev.enabled}
                            className={`p-1.5 rounded border transition-colors ${
                              dev.enabled
                                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'border-slate-300 dark:border-slate-700 bg-slate-200 dark:bg-slate-800 text-slate-500'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteDevice(dev.id)}
                            disabled={readOnly}
                            aria-label={(tr ? 'Sil' : 'Delete') + ': ' + dev.name}
                            className="p-1.5 rounded border border-slate-300 dark:border-slate-800 text-slate-500 hover:text-rose-500 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {children}
      </div>
      {editing && <ProductModelEditor key={editing.id} device={editing} onClose={() => setEditingId(null)}
        onUpdate={patch => onUpdateDevice(editing.id, patch)} />}
    </div>
  );
};
