import type { VirtualDevice } from '../types/studio';

const kindOf = (device: VirtualDevice) => device.model?.kind ?? device.type.toUpperCase();
export const isSpeaker = (device: VirtualDevice) => kindOf(device) === 'SMART_SPEAKER';
export const musicSystems = (devices: VirtualDevice[]) => devices.filter(device => kindOf(device) === 'MUSIC_SYSTEM');

/** The music system a speaker follows: the chosen one, else the first in the house; none if unlinked. */
export function linkedSystem(device: VirtualDevice, devices: VirtualDevice[]): VirtualDevice | undefined {
  if (!isSpeaker(device) || device.source === 'none') return undefined;
  const systems = musicSystems(devices);
  return systems.find(system => system.id === device.source) ?? systems[0];
}

/** A speaker is only an output: its play state and track are always those of its music system. */
export function mirrorSystems(devices: VirtualDevice[]): VirtualDevice[] {
  return devices.map(device => {
    if (!isSpeaker(device)) return device;
    const system = linkedSystem(device, devices);
    const command = system && system.enabled && (system.online ?? true) && !system.failed
      && (system.audioCommand ?? system.audio) === 'play' ? 'play' as const : 'pause' as const;
    return device.audio === command && device.audioCommand === command && device.track === system?.track ? device
      : { ...device, audio: command, audioCommand: command, track: system?.track };
  });
}

export function patchDevices(devices: VirtualDevice[], id: string, patch: Partial<VirtualDevice>): VirtualDevice[] {
  return mirrorSystems(devices.map(item => item.id === id ? { ...item, ...patch } : item));
}
