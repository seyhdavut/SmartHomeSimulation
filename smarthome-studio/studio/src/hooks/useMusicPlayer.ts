import { useEffect, useRef, useSyncExternalStore } from 'react';
import { linkedSystem, musicSystems } from '../domain/audioLink';
import { placeOnFloor, roomAt, type Point } from '../domain/space';
import type { Room, VirtualDevice, WallPortal } from '../types/studio';

/**
 * Plays the chosen track for every running speaker and music system. The listener stands where the open 3D view
 * looks (reported through `setListener`), or in the chosen room without one. Loudness fades with the distance to
 * the device, the walls in between and how far the camera is zoomed out.
 */

export interface Listener { eye: Point; target: Point; right: Point }
export interface Track { id: string; name: string }

let listener: Listener | null = null;
export const setListener = (next: Listener | null) => { listener = next; };

interface Link { system: string; name: string; playing: boolean; track?: string }
interface AudioState {
  tracks: Track[];
  heard: Record<string, number>;
  /** Music systems in the house, and which one each linked speaker follows. */
  systems: { id: string; name: string }[];
  links: Record<string, Link>;
  rooms: { id: string; name: string }[];
  /** The room the listener is in, and whether the 3D camera decides it. */
  listenerRoom: string;
  fromCamera: boolean;
  /** The room picked by hand, used while no 3D view is open. */
  chosenRoom: string;
}
let state: AudioState = { tracks: [], heard: {}, systems: [], links: {}, rooms: [], listenerRoom: '', fromCamera: false, chosenRoom: '' };
const subscribers = new Set<() => void>();
const publish = (patch: Partial<AudioState>) => {
  state = { ...state, ...patch };
  subscribers.forEach(notify => notify());
};
const subscribe = (notify: () => void) => {
  subscribers.add(notify);
  return () => { subscribers.delete(notify); };
};
export const setListenerRoom = (chosenRoom: string) => publish({ chosenRoom, listenerRoom: chosenRoom });
/** Track list, listener room and the perceived loudness (0–100) per playing device. */
export const useAudioState = () => useSyncExternalStore(subscribe, () => state);

export const isAudioDevice = (device: VirtualDevice) =>
  device.model ? ['SMART_SPEAKER', 'MUSIC_SYSTEM'].includes(device.model.kind)
    : device.type === 'smart_speaker' || device.type === 'music_system';

export const isPlaying = (device: VirtualDevice) => isAudioDevice(device) && device.enabled
  && (device.online ?? true) && !device.failed && (device.audioCommand ?? device.audio) === 'play';

export const defaultTrack = (tracks: Track[]) => (tracks.find(track => !/chime/i.test(track.name)) ?? tracks[0])?.id;

/** How a room's sound insulation scales what passes its walls. */
const INSULATION = { low: 1.3, normal: 1, high: .6, studio: .25 };

/** Fraction of the level that survives the walls between the listener and the device. */
function wallFactor(rooms: Room[], portals: WallPortal[], ax: number, az: number, bx: number, bz: number) {
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / .2));
  let previous = roomAt(rooms, ax, az);
  let factor = 1;
  for (let step = 1; step <= steps; step++) {
    const x = ax + (bx - ax) * step / steps, z = az + (bz - az) * step / steps;
    const current = roomAt(rooms, x, z);
    if (current === previous) continue;
    const open = portals.some(portal => {
      if (portal.openFraction <= 0) return false;
      if (![previous?.id, current?.id].includes(portal.roomId)) return false;
      const owner = rooms.find(room => room.id === portal.roomId)!;
      const vertical = portal.wall === 'east' || portal.wall === 'west';
      const wall = portal.wall === 'north' ? owner.y : portal.wall === 'south' ? owner.y + owner.height
        : portal.wall === 'west' ? owner.x : owner.x + owner.width;
      const start = (vertical ? owner.y : owner.x) + portal.offsetMeters;
      const along = vertical ? z : x;
      return Math.abs((vertical ? x : z) - wall) <= .45 && along >= start - .15 && along <= start + portal.widthMeters + .15;
    });
    // Both rooms' insulation counts for a closed wall.
    factor *= open ? .85 : .55 * INSULATION[previous?.soundInsulation ?? 'normal'] * INSULATION[current?.soundInsulation ?? 'normal'];
    previous = current;
  }
  return factor;
}

/** Where the listener stands: the floor point in the middle of the 3D view, or mid-room without a camera. */
function standingPoint(rooms: Room[]) {
  if (listener) {
    const { eye, target } = listener;
    // Extend the line of sight from the camera down to the floor.
    const reach = eye[1] > target[1] ? eye[1] / (eye[1] - target[1]) : 1;
    return placeOnFloor(rooms, eye[0] + (target[0] - eye[0]) * reach, eye[2] + (target[2] - eye[2]) * reach);
  }
  const room = rooms.find(item => item.id === state.chosenRoom) ?? rooms[0];
  return room ? { roomId: room.id, x: room.x + room.width / 2, y: room.y + room.height / 2 } : null;
}

function hearing(device: VirtualDevice, rooms: Room[], portals: WallPortal[]) {
  const volume = device.volume ?? .6;
  const here = standingPoint(rooms);
  if (!here) return { gain: volume, pan: 0 };
  const dx = device.x - here.x, dz = device.y - here.y;
  const distance = Math.max(.1, Math.hypot(dx, dz));
  // Zooming out moves away from the whole house.
  const zoom = listener ? Math.max(.4, Math.min(1, 15 / Math.hypot(listener.eye[0] - here.x, listener.eye[1], listener.eye[2] - here.y))) : 1;
  const gain = volume * zoom * Math.min(1, 4 / distance) * wallFactor(rooms, portals, here.x, here.y, device.x, device.y);
  const right = listener?.right ?? [1, 0, 0];
  return { gain, pan: .6 * (dx * right[0] + dz * right[2]) / Math.max(1, distance) };
}

/** Synthesized three-note loop, used only when no track can be played. */
function chime(context: AudioContext) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, rate * 2, rate);
  const data = buffer.getChannelData(0);
  [523, 659, 784].forEach((frequency, index) => {
    const start = Math.floor(index * .18 * rate);
    for (let i = 0; i < rate * .35; i++) {
      data[start + i] += .3 * Math.sin(2 * Math.PI * frequency * i / rate) * Math.exp(-i / (rate * .09));
    }
  });
  return buffer;
}

/** What one music system (or one unlinked device) is playing. */
interface Stream { track: string; source?: AudioBufferSourceNode; out: GainNode }
/** How one device lets a stream be heard: its own loudness and direction. */
interface Voice { stream: Stream; gain: GainNode; pan: StereoPannerNode }

export function useMusicPlayer(devices: VirtualDevice[], rooms: Room[], portals: WallPortal[],
  baseUrl: string, token: string | undefined) {
  const scene = useRef({ devices, rooms, portals });
  scene.current = { devices, rooms, portals };

  useEffect(() => {
    if (!token || typeof AudioContext === 'undefined') return;
    const headers = { Authorization: 'Bearer ' + token };
    const abort = new AbortController();
    const voices = new Map<string, Voice>();
    const streams = new Map<string, Stream>();
    const buffers = new Map<string, Promise<AudioBuffer>>();
    let context: AudioContext | undefined;
    let listed = false;

    const loadList = () => fetch(baseUrl + '/api/music', { headers, signal: abort.signal })
      .then(response => response.ok ? response.json() as Promise<Track[]> : Promise.reject(new Error()))
      .then(tracks => {
        if (JSON.stringify(tracks) !== JSON.stringify(state.tracks)) publish({ tracks });
      })
      .catch(() => undefined)
      .finally(() => { listed = true; });
    void loadList();
    // Files added to or removed from the music folder show up without reloading the page.
    const rescan = window.setInterval(() => { void loadList(); }, 3000);

    const load = (id: string, audio: AudioContext) => {
      let buffer = buffers.get(id);
      if (!buffer) {
        buffer = id === ''
          ? Promise.resolve(chime(audio))
          : fetch(baseUrl + '/api/music/' + encodeURIComponent(id), { headers, signal: abort.signal })
            .then(response => response.ok ? response.arrayBuffer() : Promise.reject(new Error()))
            .then(bytes => audio.decodeAudioData(bytes))
            // A file that is still being copied is tried again the next time it is chosen.
            .catch(() => { buffers.delete(id); return chime(audio); });
        buffers.set(id, buffer);
      }
      return buffer;
    };

    const stop = (id: string, voice: Voice) => {
      voice.stream.out.disconnect(voice.gain);
      voice.gain.disconnect();
      voices.delete(id);
    };
    const end = (key: string, stream: Stream) => {
      stream.source?.stop();
      streams.delete(key);
    };
    const start = (key: string, track: string, audio: AudioContext) => {
      const stream: Stream = { track, out: audio.createGain() };
      streams.set(key, stream);
      void load(track, audio).then(buffer => {
        if (streams.get(key) !== stream) return;
        stream.source = audio.createBufferSource();
        stream.source.buffer = buffer;
        stream.source.loop = true;
        stream.source.connect(stream.out);
        stream.source.start();
      });
      return stream;
    };

    // Browsers only start audio after the user has touched the page.
    const unlock = () => { if (context?.state === 'suspended') void context.resume(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);

    const timer = window.setInterval(() => {
      const { devices, rooms, portals } = scene.current;
      const systems = musicSystems(devices).map(({ id, name }) => ({ id, name }));
      const links: Record<string, Link> = {};
      // A linked speaker takes play state and track from its system but keeps its own volume and position.
      const effective = devices.map(device => {
        const system = linkedSystem(device, devices);
        if (!system) return device;
        const playing = isPlaying(system);
        links[device.id] = { system: system.id, name: system.name, playing, track: system.track };
        return { ...device, track: system.track, audio: playing ? 'play' as const : 'pause' as const,
          audioCommand: playing ? 'play' as const : 'pause' as const };
      });
      const named = rooms.map(({ id, name }) => ({ id, name }));
      const listenerRoom = standingPoint(rooms)?.roomId ?? '';
      const fromCamera = listener !== null;
      if (JSON.stringify([systems, links, named, listenerRoom, fromCamera])
        !== JSON.stringify([state.systems, state.links, state.rooms, state.listenerRoom, state.fromCamera])) {
        publish({ systems, links, rooms: named, listenerRoom, fromCamera });
      }
      const playing = listed ? effective.filter(isPlaying) : [];
      if (playing.length && !context) context = new AudioContext();
      const heard: Record<string, number> = {};
      for (const [id, voice] of voices) if (!playing.some(device => device.id === id)) stop(id, voice);
      const used = new Set<string>();
      for (const device of playing) {
        const audio = context!;
        const track = state.tracks.some(item => item.id === device.track) ? device.track! : defaultTrack(state.tracks) ?? '';
        // Linked speakers share their music system's stream, so they pick up where it is.
        const key = links[device.id]?.system ?? device.id;
        used.add(key);
        let stream = streams.get(key);
        if (stream && stream.track !== track) {
          end(key, stream);
          stream = undefined;
        }
        stream ??= start(key, track, audio);
        let voice = voices.get(device.id);
        if (voice && voice.stream !== stream) {
          stop(device.id, voice);
          voice = undefined;
        }
        const { gain, pan } = hearing(device, rooms, portals);
        if (!voice) {
          voice = { stream, gain: audio.createGain(), pan: audio.createStereoPanner() };
          voice.gain.gain.value = 0;
          stream.out.connect(voice.gain).connect(voice.pan).connect(audio.destination);
          voices.set(device.id, voice);
        }
        voice.gain.gain.setTargetAtTime(gain, audio.currentTime, .08);
        voice.pan.pan.setTargetAtTime(pan, audio.currentTime, .08);
        heard[device.id] = Math.round(gain * 100);
      }
      for (const [key, stream] of streams) if (!used.has(key)) end(key, stream);
      if (JSON.stringify(heard) !== JSON.stringify(state.heard)) publish({ heard });
    }, 100);

    return () => {
      window.clearInterval(timer);
      window.clearInterval(rescan);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      abort.abort();
      for (const [id, voice] of voices) stop(id, voice);
      for (const [key, stream] of streams) end(key, stream);
      void context?.close();
      publish({ heard: {} });
    };
  }, [baseUrl, token]);
}
