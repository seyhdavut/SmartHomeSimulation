import * as THREE from 'three';
import type { FieldSample, RoomField } from '../../domain/experiment';
import { SIGNAL_RANGES, type FloorMode } from '../../domain/space';
import type { Room } from '../../types/studio';

export const HEAT_STOPS = ['#2b50d8', '#2fa8e0', '#8fd6b4', '#f6e27a', '#f59e3d', '#d92d20'];
const STOPS = HEAT_STOPS.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));

export interface HeatRange {
  lo: number;
  hi: number;
}

/** Building-wide colour range: average room temperature ±4 °C, widened to the data if that is wider. */
export function heatRange(rooms: Room[]): HeatRange {
  if (rooms.length === 0) return { lo: 18, hi: 26 };
  const mean = rooms.reduce((sum, room) => sum + room.currentTempC, 0) / rooms.length;
  let lo = mean - 4;
  let hi = mean + 4;
  for (const room of rooms) {
    lo = Math.min(lo, room.currentTempC);
    hi = Math.max(hi, room.currentTempC);
    for (const cell of room.field?.cells ?? []) {
      lo = Math.min(lo, cell.tempC);
      hi = Math.max(hi, cell.tempC);
    }
  }
  return { lo, hi };
}

function heatRgb(t: number): [number, number, number] {
  const p = Math.max(0, Math.min(0.9999, t)) * (STOPS.length - 1);
  const i = Math.floor(p);
  const k = p - i;
  return [0, 1, 2].map((c) => STOPS[i][c] + (STOPS[i + 1][c] - STOPS[i][c]) * k) as [number, number, number];
}

/** Bilinear sample of the Java field; coordinates are metres local to the room. */
export function sampleField(field: RoomField, room: Room, lx: number, lz: number, out: FieldSample): FieldSample {
  const u = Math.max(0, Math.min(field.cols - 1, (lx / room.width) * field.cols - 0.5));
  const v = Math.max(0, Math.min(field.rows - 1, (lz / room.height) * field.rows - 0.5));
  const c0 = Math.floor(u);
  const r0 = Math.floor(v);
  const c1 = Math.min(field.cols - 1, c0 + 1);
  const r1 = Math.min(field.rows - 1, r0 + 1);
  const a = field.cells[r0 * field.cols + c0];
  const b = field.cells[r0 * field.cols + c1];
  const c = field.cells[r1 * field.cols + c0];
  const d = field.cells[r1 * field.cols + c1];
  if (!a || !b || !c || !d) return out;
  const fu = u - c0;
  const fv = v - r0;
  const mix = (key: keyof FieldSample, fallback = 0) =>
    ((a[key] ?? fallback) * (1 - fu) + (b[key] ?? fallback) * fu) * (1 - fv)
    + ((c[key] ?? fallback) * (1 - fu) + (d[key] ?? fallback) * fu) * fv;
  out.tempC = mix('tempC');
  out.humidityPct = mix('humidityPct');
  out.lux = mix('lux');
  out.vx = mix('vx');
  out.vz = mix('vz');
  out.noiseDb = mix('noiseDb', SIGNAL_RANGES.sound.lo);
  out.rssiDbm = mix('rssiDbm', -100);
  return out;
}

export interface FloorLayers {
  thermal: boolean;
  humidity: boolean;
  lux: boolean;
  co2: boolean;
}

const PX_PER_METER = 16;

class Layer {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');

  constructor(room: Room, y: number, opacity: number, blending: THREE.Blending = THREE.NormalBlending) {
    this.canvas.width = Math.max(8, Math.min(256, Math.round(room.width * PX_PER_METER)));
    this.canvas.height = Math.max(8, Math.min(256, Math.round(room.height * PX_PER_METER)));
    const texture = new THREE.CanvasTexture(this.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    // Unlit and excluded from tone mapping so screen colours match the legend exactly.
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.max(0.3, room.width - 0.12), Math.max(0.3, room.height - 0.12)),
      new THREE.MeshBasicMaterial({
        map: texture, transparent: true, opacity, blending, depthWrite: false, toneMapped: false,
      })
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(room.x + room.width / 2, y, room.y + room.height / 2);
  }

  paint(room: Room, color: (sample: FieldSample) => [number, number, number, number]): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = this.canvas;
    const image = ctx.createImageData(width, height);
    const sample: FieldSample = { tempC: 0, humidityPct: 0, lux: 0, vx: 0, vz: 0 };
    for (let y = 0; y < height; y++) {
      sample.noiseDb = room.noiseDb;
      sample.rssiDbm = undefined;
      for (let x = 0; x < width; x++) {
        Object.assign(sample, { tempC: room.currentTempC, humidityPct: room.humidityPct, lux: 300 });
        if (room.field) sampleField(room.field, room, ((x + 0.5) / width) * room.width, ((y + 0.5) / height) * room.height, sample);
        const [r, g, b, a] = color(sample);
        const i = (y * width + x) * 4;
        image.data[i] = r;
        image.data[i + 1] = g;
        image.data[i + 2] = b;
        image.data[i + 3] = a * 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    this.mesh.material.map!.needsUpdate = true;
  }
}

/** Data planes lying on one room's floor slab. */
export class RoomFloor {
  readonly group = new THREE.Group();
  private readonly thermal: Layer;
  private readonly humidity: Layer;
  private readonly lux: Layer;
  private readonly co2: Layer;

  constructor(room: Room) {
    this.thermal = new Layer(room, 0.044, 0.92);
    this.humidity = new Layer(room, 0.048, 0.85);
    this.lux = new Layer(room, 0.052, 0.9);
    this.co2 = new Layer(room, 0.056, 1);
    this.group.add(this.thermal.mesh, this.humidity.mesh, this.lux.mesh, this.co2.mesh);
  }

  /** The base plane shows temperature, or the sound / Wi-Fi field when one of those is chosen. */
  update(room: Room, layers: FloorLayers, range: HeatRange, mode: FloorMode): void {
    this.thermal.mesh.visible = layers.thermal || mode !== 'temp';
    this.humidity.mesh.visible = layers.humidity;
    this.lux.mesh.visible = layers.lux;
    this.co2.mesh.visible = layers.co2;
    const span = Math.max(0.1, range.hi - range.lo);
    if (mode !== 'temp') {
      const { lo, hi } = SIGNAL_RANGES[mode];
      this.thermal.paint(room, (s) => {
        const value = (mode === 'sound' ? s.noiseDb : s.rssiDbm) ?? (mode === 'sound' ? lo : -100);
        return [...heatRgb((value - lo) / (hi - lo)), 1];
      });
    } else if (layers.thermal) {
      this.thermal.paint(room, (s) => [...heatRgb((s.tempC - range.lo) / span), 1]);
    }
    if (layers.humidity) {
      this.humidity.paint(room, (s) => [14, 165, 233, Math.min(0.4, Math.max(0.04, (s.humidityPct - 30) / 140))]);
    }
    if (layers.lux) {
      this.lux.paint(room, (s) => [250, 204, 21, Math.min(0.42, Math.max(0.03, (s.lux - 80) / 900))]);
    }
    if (layers.co2) {
      const alpha = Math.min(0.42, Math.max(0.06, (room.co2Ppm - 400) / 1400));
      this.co2.paint(room, () => [180, 83, 9, alpha]);
    }
  }
}
