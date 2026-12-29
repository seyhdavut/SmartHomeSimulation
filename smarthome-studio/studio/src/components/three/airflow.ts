import * as THREE from 'three';
import type { FieldSample } from '../../domain/experiment';
import { EnvironmentConfig, Room, VirtualDevice, WallPortal } from '../../types/studio';
import { portalCenter } from './building';
import { nearestWall } from './common';
import { acHeight, climateMode, fanSpeed, isActive, visualKind } from './devices';
import { sampleField } from './floor';

interface Emitter {
  key: string;
  type: 'ambient' | 'jet' | 'rise' | 'portal';
  room: Room;
  count: number;
  /** Outlet position, direction into the room and half width of the opening. */
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  spread: number;
  speed: number;
  /** Supply air temperature offset relative to the room (used when the field has none yet). */
  delta: number;
}

interface Particle {
  emitter: Emitter;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  delta: number;
}

const NEUTRAL = new THREE.Color(0x64748b);
const HOT = new THREE.Color(0xf4511e);
const HOT_MAX = new THREE.Color(0xd50000);
const COLD = new THREE.Color(0x0091ff);
const COLD_MAX = new THREE.Color(0x0036d6);

function tempColor(delta: number, out: THREE.Color): THREE.Color {
  const k = Math.min(1, Math.abs(delta) / 1.6);
  out.copy(NEUTRAL).lerp(delta > 0 ? HOT : COLD, k);
  if (Math.abs(delta) > 2.5) out.lerp(delta > 0 ? HOT_MAX : COLD_MAX, Math.min(1, (Math.abs(delta) - 2.5) / 2));
  return out;
}

function dotTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(16, 16, 14, 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(canvas);
}

/** Particles advected through the Java velocity/temperature field, coloured by temperature. */
export class AirflowSystem {
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  private emitters: Emitter[] = [];
  private points: THREE.Points | null = null;
  private streaks: THREE.LineSegments | null = null;
  private signature = '';
  private readonly sprite = dotTexture();
  private readonly sample: FieldSample = { tempC: 0, humidityPct: 0, lux: 0, vx: 0, vz: 0 };
  private readonly color = new THREE.Color();

  sync(rooms: Room[], portals: WallPortal[], devices: VirtualDevice[], env: EnvironmentConfig, cutHeight: number): void {
    const emitters: Emitter[] = [];
    for (const room of rooms) {
      const base = { room, x: 0, y: 0, z: 0, nx: 0, nz: 0, spread: 0, speed: 0, delta: 0 };
      emitters.push({
        ...base, key: `a:${room.id}`, type: 'ambient',
        count: Math.max(30, Math.min(160, Math.round(room.width * room.height * 4))),
        y: Math.min(room.ceilingHeight, cutHeight),
      });
    }
    for (const device of devices) {
      const room = rooms.find((r) => r.id === device.roomId);
      if (!room || !isActive(device)) continue;
      const kind = visualKind(device);
      const wall = nearestWall(room, device.x, device.y);
      const base = { room, nx: wall.nx, nz: wall.nz };
      if (kind === 'ac' || kind === 'fan') {
        const fan = fanSpeed(device);
        if (fan <= 0) continue;
        const mode = kind === 'ac' ? climateMode(device) : 'fan';
        const ac = kind === 'ac';
        emitters.push({
          ...base, key: `j:${device.id}`, type: 'jet', count: 170,
          x: ac ? wall.x + wall.nx * 0.35 : device.x + wall.nx * 0.15,
          y: ac ? acHeight(cutHeight) - 0.14 : 0.98,
          z: ac ? wall.z + wall.nz * 0.35 : device.y + wall.nz * 0.15,
          spread: ac ? 0.44 : 0.22,
          speed: fan,
          delta: mode === 'heat' ? 5 * fan : mode === 'cool' ? -5 * fan : 0,
        });
      } else if (kind === 'heater') {
        emitters.push({
          ...base, key: `r:${device.id}`, type: 'rise', count: 60,
          x: wall.x + wall.nx * 0.24, y: 0.65, z: wall.z + wall.nz * 0.24,
          spread: 0.36, speed: 0.55, delta: 5,
        });
      }
    }
    for (const portal of portals) {
      const room = rooms.find((r) => r.id === portal.roomId);
      if (!room || portal.openFraction < 0.08) continue;
      const c = portalCenter(room, portal);
      const other = rooms.find((r) => r.id === portal.targetRoomId);
      emitters.push({
        key: `p:${portal.id}`, type: 'portal', room, count: Math.round(20 + portal.openFraction * 30),
        x: c.x + c.nx * 0.1, y: portal.type === 'window' ? Math.min(1.45, cutHeight * 0.7) : 0.8,
        z: c.z + c.nz * 0.1, nx: c.nx, nz: c.nz,
        spread: portal.widthMeters / 2, speed: 0.35 + portal.openFraction * 0.8,
        delta: (other ? other.currentTempC : env.outdoorTempC) - room.currentTempC,
      });
    }

    const signature = emitters.map((e) => `${e.key}:${e.count}`).join('|');
    if (signature !== this.signature) {
      this.rebuild(emitters, signature);
      return;
    }
    // Same emitter set: keep particles in flight, only refresh parameters.
    emitters.forEach((next, i) => Object.assign(this.emitters[i], next));
  }

  private rebuild(emitters: Emitter[], signature: string): void {
    const previous = new Map<string, Particle[]>();
    for (const p of this.particles) {
      const list = previous.get(p.emitter.key);
      if (list) list.push(p);
      else previous.set(p.emitter.key, [p]);
    }
    this.signature = signature;
    this.emitters = emitters;
    this.particles = [];
    for (const emitter of emitters) {
      const old = previous.get(emitter.key);
      for (let i = 0; i < emitter.count; i++) {
        let p = old?.[i];
        if (p) p.emitter = emitter;
        else {
          p = { emitter, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, delta: 0 };
          this.spawn(p);
          // Stagger so jets stream continuously instead of pulsing.
          p.age = p.emitter.type === 'ambient' ? Math.random() * p.life : -Math.random() * p.life;
        }
        this.particles.push(p);
      }
    }
    this.clear();
    const n = this.particles.length;
    if (n === 0) return;
    const attribute = (size: number) => new THREE.BufferAttribute(new Float32Array(size), 3).setUsage(THREE.DynamicDrawUsage);
    const pointGeometry = new THREE.BufferGeometry();
    pointGeometry.setAttribute('position', attribute(n * 3));
    pointGeometry.setAttribute('color', attribute(n * 3));
    this.points = new THREE.Points(pointGeometry, new THREE.PointsMaterial({
      size: 0.11, map: this.sprite, alphaTest: 0.4, vertexColors: true, transparent: true, opacity: 0.95,
      depthWrite: false, toneMapped: false,
    }));
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', attribute(n * 6));
    lineGeometry.setAttribute('color', attribute(n * 6));
    this.streaks = new THREE.LineSegments(lineGeometry, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false,
    }));
    this.points.frustumCulled = false;
    this.streaks.frustumCulled = false;
    this.group.add(this.points, this.streaks);
  }

  private spawn(p: Particle): void {
    const e = p.emitter;
    const r = e.room;
    p.age = 0;
    p.vx = p.vy = p.vz = 0;
    p.delta = 0;
    if (e.type === 'ambient') {
      p.x = r.x + 0.15 + Math.random() * (r.width - 0.3);
      p.z = r.y + 0.15 + Math.random() * (r.height - 0.3);
      p.y = 0.15 + Math.random() * Math.max(0.2, e.y - 0.3);
      p.life = 4 + Math.random() * 4;
      return;
    }
    const across = (Math.random() - 0.5) * 2 * e.spread;
    p.x = e.x + e.nz * across;
    p.z = e.z - e.nx * across;
    p.y = e.y + (Math.random() - 0.5) * (e.type === 'portal' ? 0.7 : 0.06);
    p.delta = e.delta;
    p.life = e.type === 'rise' ? 1.6 + Math.random() : 2.2 + Math.random() * 1.4;
    if (e.type === 'jet') p.vy = -0.45;
  }

  update(dt: number): void {
    if (!this.points || !this.streaks) return;
    const position = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const colors = this.points.geometry.attributes.color as THREE.BufferAttribute;
    const linePosition = this.streaks.geometry.attributes.position as THREE.BufferAttribute;
    const lineColors = this.streaks.geometry.attributes.color as THREE.BufferAttribute;

    this.particles.forEach((p, i) => {
      const e = p.emitter;
      const room = e.room;
      p.age += dt;
      if (p.age > p.life) this.spawn(p);
      if (p.age < 0) {
        // Not born yet: park below the floor.
        position.setXYZ(i, p.x, -5, p.z);
        linePosition.setXYZ(i * 2, p.x, -5, p.z);
        linePosition.setXYZ(i * 2 + 1, p.x, -5, p.z);
        return;
      }

      let vx = 0;
      let vz = 0;
      let delta = 0;
      if (room.field) {
        const s = sampleField(room.field, room, p.x - room.x, p.z - room.y, this.sample);
        vx = s.vx;
        vz = s.vz;
        delta = s.tempC - room.currentTempC;
      }

      if (e.type === 'jet') {
        const along = Math.max(0, (p.x - e.x) * e.nx + (p.z - e.z) * e.nz);
        if (Math.hypot(vx, vz) < 0.15) {
          const push = (e.speed * 2.6) / (1 + 0.5 * along);
          vx = e.nx * push;
          vz = e.nz * push;
        }
        // Supply air starts at the outlet temperature and blends into the field value.
        const supply = e.delta / (1 + 0.45 * along);
        p.delta = Math.abs(supply) > Math.abs(delta) ? supply : delta;
        p.vy += (p.delta * 0.16 - p.vy * 0.9) * dt;
      } else if (e.type === 'rise') {
        p.delta = e.delta / (1 + p.age * 1.4);
        p.vy = e.speed;
        vx = vx * 0.5 + e.nx * 0.12;
        vz = vz * 0.5 + e.nz * 0.12;
      } else if (e.type === 'portal') {
        const fade = Math.max(0, 1 - p.age / p.life);
        vx += e.nx * e.speed * fade;
        vz += e.nz * e.speed * fade;
        p.delta = e.delta * (0.35 + 0.65 * fade);
        p.vy += (p.delta * 0.06 - p.vy) * dt;
      } else {
        p.delta = delta;
        // Warm air rises, cold air sinks; a faint drift keeps still rooms alive.
        p.vy += (delta * 0.12 - p.vy * 0.8) * dt;
        vx += Math.sin(p.age * 1.3 + i) * 0.06;
        vz += Math.cos(p.age * 1.1 + i * 2) * 0.06;
      }

      p.vx = THREE.MathUtils.damp(p.vx, vx * 0.85, 6, dt);
      p.vz = THREE.MathUtils.damp(p.vz, vz * 0.85, 6, dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      p.x = Math.max(room.x + 0.09, Math.min(room.x + room.width - 0.09, p.x));
      p.z = Math.max(room.y + 0.09, Math.min(room.y + room.height - 0.09, p.z));
      const top = room.ceilingHeight - 0.05;
      if (p.y < 0.1 || p.y > top) {
        p.y = Math.max(0.1, Math.min(top, p.y));
        p.vy = 0;
      }

      tempColor(p.delta, this.color);
      position.setXYZ(i, p.x, p.y, p.z);
      colors.setXYZ(i, this.color.r, this.color.g, this.color.b);
      const tail = e.type === 'ambient' ? 0.18 : 0.14;
      linePosition.setXYZ(i * 2, p.x, p.y, p.z);
      linePosition.setXYZ(i * 2 + 1, p.x - p.vx * tail, p.y - p.vy * tail, p.z - p.vz * tail);
      lineColors.setXYZ(i * 2, this.color.r, this.color.g, this.color.b);
      lineColors.setXYZ(i * 2 + 1, this.color.r, this.color.g, this.color.b);
    });

    position.needsUpdate = colors.needsUpdate = linePosition.needsUpdate = lineColors.needsUpdate = true;
  }

  private clear(): void {
    for (const object of [this.points, this.streaks]) {
      if (!object) continue;
      this.group.remove(object);
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    }
    this.points = null;
    this.streaks = null;
  }

  dispose(): void {
    this.clear();
    this.sprite.dispose();
  }
}
