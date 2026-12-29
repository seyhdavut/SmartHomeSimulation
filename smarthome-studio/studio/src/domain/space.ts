/** Geometry and signal helpers shared by both 3D views, the audio player and the Vulkan server. */

export type FloorMode = 'temp' | 'sound' | 'wifi';

/** Fixed colour ranges of the sound and Wi-Fi floor overlays (low = blue, high = red). */
export const SIGNAL_RANGES = {
  sound: { lo: 28, hi: 80, unit: 'dB' },
  wifi: { lo: -90, hi: -35, unit: 'dBm' },
} as const;

export const floorTitle = (mode: FloorMode, tr: boolean) =>
  mode === 'sound' ? (tr ? 'Ses seviyesi' : 'Sound level')
    : mode === 'wifi' ? (tr ? 'Wi-Fi sinyali' : 'Wi-Fi signal')
      : (tr ? 'Zemin sıcaklığı' : 'Floor temperature');

interface Rect { id: string; x: number; y: number; width: number; height: number }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function roomAt<T extends Rect>(rooms: T[], x: number, z: number): T | undefined {
  return rooms.find(r => x >= r.x && x < r.x + r.width && z >= r.y && z < r.y + r.height);
}

/** The room under a floor point (else the nearest one), with the point kept a little inside it. */
export function placeOnFloor(rooms: Rect[], x: number, z: number, margin = .25) {
  const distance = (r: Rect) => Math.hypot(x - clamp(x, r.x, r.x + r.width), z - clamp(z, r.y, r.y + r.height));
  const room = roomAt(rooms, x, z) ?? [...rooms].sort((a, b) => distance(a) - distance(b))[0];
  if (!room) return null;
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    roomId: room.id,
    x: clamp(round(x), room.x + margin, room.x + room.width - margin),
    y: clamp(round(z), room.y + margin, room.y + room.height - margin),
  };
}

export type Point = [number, number, number];
export interface OrbitCamera { eye: Point; right: Point; up: Point; forward: Point; target: Point; scale: number }

const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Point): Point => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Same camera as the Java renderer (`DollScene.orbit`), so screen points can be mapped to the floor. */
export function orbitCamera(rooms: Rect[], yaw: number, pitch: number, zoom: number, aspect: number): OrbitCamera {
  const x0 = Math.min(...rooms.map(r => r.x)), z0 = Math.min(...rooms.map(r => r.y));
  const x1 = Math.max(...rooms.map(r => r.x + r.width)), z1 = Math.max(...rooms.map(r => r.y + r.height));
  const target: Point = [(x0 + x1) / 2, .7, (z0 + z1) / 2];
  const radius = Math.hypot(x1 - x0, z1 - z0) / 2 + .55;
  const scale = .36;
  const distance = radius / (scale * Math.max(.75, Math.min(aspect, 1.45))) / Math.max(.3, zoom);
  const eye: Point = [
    target[0] + Math.sin(yaw) * Math.cos(pitch) * distance,
    target[1] + Math.sin(pitch) * distance,
    target[2] + Math.cos(yaw) * Math.cos(pitch) * distance,
  ];
  const forward = unit([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
  const right = unit(cross(forward, [0, 1, 0]));
  return { eye, right, up: unit(cross(right, forward)), forward, target, scale };
}

/** Floor point under the normalized screen position (0..1, origin top left), or null above the horizon. */
export function floorPoint(camera: OrbitCamera, u: number, v: number, aspect: number): { x: number; z: number } | null {
  const a = (u * 2 - 1) * aspect * camera.scale, b = (1 - v * 2) * camera.scale;
  const ray = unit([0, 1, 2].map(i => camera.forward[i] + camera.right[i] * a + camera.up[i] * b) as Point);
  if (ray[1] > -1e-4) return null;
  const t = -camera.eye[1] / ray[1];
  return { x: camera.eye[0] + ray[0] * t, z: camera.eye[2] + ray[2] * t };
}

/** Screen position (0..1) of a world point. */
export function project(camera: OrbitCamera, point: Point, aspect: number): { u: number; v: number } {
  const offset = point.map((value, i) => value - camera.eye[i]) as Point;
  const depth = dot(offset, camera.forward) || 1;
  return {
    u: (dot(offset, camera.right) / depth / (camera.scale * aspect) + 1) / 2,
    v: (1 - dot(offset, camera.up) / depth / camera.scale) / 2,
  };
}
