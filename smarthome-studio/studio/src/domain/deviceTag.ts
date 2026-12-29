import { DeviceCategory, type VirtualDevice } from '../types/studio';

/** Text of the tag floating over a device in the 3D views: a sensor's reading, else the name and what it does. */
export function deviceTag(device: VirtualDevice, tr: boolean): string {
  if (device.failed) return `${device.name} !`;
  if (device.online === false) return `${device.name} (${tr ? 'bağlantı yok' : 'offline'})`;
  const kind = device.model?.kind ?? device.type.toUpperCase();
  if (device.category === DeviceCategory.SENSOR) {
    // Before the first sample arrives there is no reading, which is not the same as zero.
    const sample = device.measurement;
    const value = !sample ? device.readingValue || NaN : sample.valid || sample.value ? sample.value : NaN;
    const unit = device.measurement?.unit ?? (kind === 'SOUND_METER' ? 'dB' : device.readingUnit);
    return `${Number.isFinite(value) ? Math.round(value * 10) / 10 : '-'} ${unit}`;
  }
  const state = !device.enabled ? (tr ? 'Kapalı' : 'Off')
    : kind === 'SMART_SPEAKER' || kind === 'MUSIC_SYSTEM'
      ? (device.audioCommand ?? device.audio) === 'play'
        ? `♪ ${device.soundDb ? Math.round(device.soundDb) + ' dB' : tr ? 'Çalıyor' : 'Playing'}`
        : (tr ? 'Duraklatıldı' : 'Paused')
      : kind === 'WIFI_ROUTER' ? (tr ? 'Yayında' : 'On air')
        : `${Math.round(device.powerWatts)} W`;
  return `${device.name} · ${state}`;
}
