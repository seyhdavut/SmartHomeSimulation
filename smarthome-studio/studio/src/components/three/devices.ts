import * as THREE from 'three';
import { DeviceType, Room, VirtualDevice } from '../../types/studio';
import { Label, box, cylinder, disposeTree, matte, nearestWall } from './common';
import { deviceTag } from '../../domain/deviceTag';

export type VisualKind =
  | 'ac' | 'heater' | 'vent' | 'exhaust' | 'window' | 'led' | 'fan' | 'vacuum' | 'speaker' | 'music'
  | 'thermistor' | 'airflow' | 'co2' | 'hygrometer' | 'radar' | 'power' | 'lux' | 'router' | 'soundmeter';

const BY_TYPE: Record<DeviceType, VisualKind> = {
  [DeviceType.HVAC_HEAT_PUMP]: 'ac',
  [DeviceType.RADIANT_HEATER]: 'heater',
  [DeviceType.MOTORIZED_VENT]: 'vent',
  [DeviceType.EXHAUST_FAN]: 'exhaust',
  [DeviceType.SMART_WINDOW]: 'window',
  [DeviceType.LED_ARRAY]: 'led',
  [DeviceType.THERMISTOR]: 'thermistor',
  [DeviceType.AIRFLOW_PROBE]: 'airflow',
  [DeviceType.CO2_SENSOR]: 'co2',
  [DeviceType.HYGROMETER]: 'hygrometer',
  [DeviceType.OCCUPANCY_RADAR]: 'radar',
  [DeviceType.POWER_METER]: 'power',
  [DeviceType.LUX_SENSOR]: 'lux',
  [DeviceType.ROBOT_VACUUM]: 'vacuum',
  [DeviceType.SMART_SPEAKER]: 'speaker',
  [DeviceType.MUSIC_SYSTEM]: 'music',
  [DeviceType.WIFI_ROUTER]: 'router',
  [DeviceType.SOUND_METER]: 'soundmeter',
};

const BY_MODEL: Record<string, VisualKind> = {
  AC: 'ac', BULB: 'led', FAN: 'fan', HEATER: 'heater', WINDOW: 'window', EXHAUST: 'exhaust',
  VACUUM: 'vacuum', SMART_SPEAKER: 'speaker', MUSIC_SYSTEM: 'music', WIFI_ROUTER: 'router', SOUND_METER: 'soundmeter',
};

export function visualKind(device: VirtualDevice): VisualKind {
  return (device.model && BY_MODEL[device.model.kind]) || BY_TYPE[device.type] || 'thermistor';
}

/** Depth from the wall surface for units that hang on a wall. */
const WALL_DEPTH: Partial<Record<VisualKind, number>> = {
  ac: 0.14, heater: 0.1, vent: 0.05, exhaust: 0.08, window: 0.06,
  thermistor: 0.05, co2: 0.07, power: 0.07, radar: 0.07,
};

export const isActive = (device: VirtualDevice) => device.enabled && !device.failed;

export const fanSpeed = (device: VirtualDevice) =>
  (device.manual ? device.fan : device.activeFan ?? device.fan) ?? 0.75;

/** Level the device emits; before the first engine frame a playing speaker is estimated. */
export const soundLevel = (device: VirtualDevice) => {
  if (!isActive(device) || device.online === false) return 0;
  if (device.soundDb !== undefined) return device.soundDb;
  const audio = device.type === 'smart_speaker' || device.type === 'music_system';
  return audio && (device.audioCommand ?? device.audio) === 'play' ? 35 + 45 * (device.volume ?? 0.6) : 0;
};

/** Flat rings spreading from a point; used for sound (violet) and Wi-Fi (teal). */
function ringSet(color: number, count: number, tube: number) {
  const group = new THREE.Group();
  const rings = Array.from({ length: count }, () => {
    const material = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, tube, 6, 56), material);
    ring.rotation.x = Math.PI / 2;
    ring.raycast = () => {};
    group.add(ring);
    return ring;
  });
  return {
    group,
    update(time: number, speed: number, reach: number, opacity: number) {
      rings.forEach((ring, i) => {
        const p = (time * speed + i / rings.length) % 1;
        const radius = 0.15 + p * reach;
        // The tube stays thin while the ring grows.
        ring.scale.set(radius, radius, 1);
        ring.material.opacity = (1 - p) * opacity;
      });
    },
  };
}

export const climateMode = (device: VirtualDevice): 'cool' | 'heat' | 'fan' =>
  device.activeMode ?? (device.mode && device.mode !== 'auto' ? device.mode : 'fan');

/** Height of the AC outlet; follows the wall cutaway so the unit stays on the wall. */
export const acHeight = (cutHeight: number) => Math.max(0.35, Math.min(2.15, cutHeight - 0.2));

interface Frame {
  dt: number;
  time: number;
}

const MAX_TRAIL = 1600;

export class DeviceVisual {
  /** Positioned in world space; holds the model, labels and click target. */
  readonly root = new THREE.Group();
  /** Things that live in world space next to the root (vacuum dock + trail). */
  readonly extras = new THREE.Group();
  private readonly model = new THREE.Group();
  private readonly selection: THREE.Mesh;
  private readonly beacon: THREE.Mesh;
  private readonly reading = new Label(0.3);
  /** The floating tag; clicking it opens the device like clicking the model. */
  get tag(): THREE.Sprite { return this.reading.sprite; }
  private device: VirtualDevice;
  private animate: (frame: Frame, active: boolean) => void = () => {};
  private light: THREE.PointLight | null = null;
  private readonly sound = ringSet(0x8b5cf6, 3, 0.014);
  private wifi: ReturnType<typeof ringSet> | null = null;
  private waves = true;

  // Vacuum interpolation state
  private readonly from = new THREE.Vector2();
  private readonly to = new THREE.Vector2();
  private travel = 1;
  private travelSeconds = 1;
  private heading = 0;
  private placed = false;
  private trail: THREE.InstancedMesh | null = null;
  private trailCount = 0;
  private trailNext = 0;
  private readonly lastStamp = new THREE.Vector2(Infinity, Infinity);
  private dock: THREE.Group | null = null;

  constructor(device: VirtualDevice, readonly kind: VisualKind) {
    this.device = device;
    this.root.userData.deviceId = device.id;
    this.extras.userData.deviceId = device.id;

    this.selection = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.5, 40),
      new THREE.MeshBasicMaterial({ color: 0x0284c7, side: THREE.DoubleSide, toneMapped: false })
    );
    this.selection.rotation.x = -Math.PI / 2;
    this.selection.visible = false;

    this.beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.1),
      new THREE.MeshBasicMaterial({ color: 0xef4444, toneMapped: false })
    );

    // Invisible, generous click target.
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), new THREE.MeshBasicMaterial({ visible: false }));
    hit.name = 'hit';

    this.build();
    const hitY = this.kind === 'ac' ? 0 : this.kind === 'vacuum' ? 0.15 : 0.1;
    hit.position.y = hitY;
    this.root.add(this.model, this.selection, this.beacon, this.reading.sprite, hit, this.sound.group);
    if (this.kind === 'router') {
      this.wifi = ringSet(0x14b8a6, 4, 0.008);
      this.wifi.group.position.y = 0.3;
      this.root.add(this.wifi.group);
    }
  }

  dispose(): void {
    disposeTree(this.root);
    disposeTree(this.extras);
  }

  /** Applies new device state; never rebuilds geometry. */
  sync(device: VirtualDevice, room: Room | undefined, cutHeight: number, selected: boolean, interval: number,
    waves = true): void {
    this.device = device;
    this.waves = waves;
    const depth = WALL_DEPTH[this.kind];
    let x = device.x;
    let z = device.y;
    let y = 0;
    let yaw = 0;

    if (room && depth !== undefined) {
      const wall = nearestWall(room, x, z);
      x = wall.x + wall.nx * (depth + 0.07);
      z = wall.z + wall.nz * (depth + 0.07);
      yaw = Math.atan2(wall.nx, wall.nz);
    }

    const cut = Math.max(0.4, cutHeight);
    switch (this.kind) {
      case 'ac': y = acHeight(cut); break;
      case 'heater': y = 0.4; break;
      case 'exhaust': y = Math.max(0.3, Math.min(1.85, cut - 0.3)); break;
      case 'window': y = Math.max(0.45, Math.min(1.35, cut - 0.35)); break;
      case 'vent': y = 0.35; break;
      case 'thermistor': case 'co2': case 'power': y = Math.max(0.3, Math.min(1.35, cut - 0.2)); break;
      case 'radar': y = Math.max(0.35, Math.min(2.0, cut - 0.15)); break;
      case 'led': y = Math.max(1.2, Math.min(cut + 0.25, room?.ceilingHeight ?? 2.7)); break;
      default: y = 0.04;
    }
    this.sound.group.position.y = this.kind === 'speaker' || this.kind === 'music' ? 0.3 : 0.1;

    if (this.kind === 'vacuum') {
      this.syncVacuum(device, interval);
    } else {
      this.root.position.set(x, y, z);
      this.root.rotation.y = yaw;
    }

    const floorY = this.kind === 'vacuum' ? 0.03 : 0.07 - y;
    this.selection.position.y = floorY;
    this.selection.visible = selected;
    this.beacon.position.y = this.kind === 'vacuum' ? 0.55 : 0.48;
    this.reading.sprite.position.y = this.kind === 'vacuum' ? 0.45 : 0.4;

    this.reading.set(deviceTag(device, document.documentElement.lang !== 'en'));
  }

  update(frame: Frame): void {
    const device = this.device;
    this.beacon.visible = !!device.failed && Math.sin(frame.time * 6) > -0.3;
    this.beacon.rotation.y += frame.dt * 3;
    if (this.selection.visible) this.selection.scale.setScalar(1 + Math.sin(frame.time * 4) * 0.07);
    this.animate(frame, isActive(device));

    // Size, opacity and speed of the sound rings follow the emitted level.
    const db = soundLevel(device);
    this.sound.group.visible = this.waves && db > 0;
    if (this.sound.group.visible) {
      const k = THREE.MathUtils.clamp((db - 10) / 70, 0, 1);
      this.sound.update(frame.time, 0.25 + k * 0.6, k * k * 2.6 + 0.2, 0.08 + k * k * 0.75);
    }
    if (this.wifi) {
      this.wifi.group.visible = this.waves && isActive(device) && device.online !== false;
      if (this.wifi.group.visible) this.wifi.update(frame.time, 0.35, 5, 0.75);
    }
  }

  // ---- vacuum motion -------------------------------------------------------

  private syncVacuum(device: VirtualDevice, interval: number): void {
    const target = device.live ?? { x: device.x, y: device.y };
    this.dock?.position.set(device.x, 0, device.y);
    const jumped = this.placed && Math.hypot(target.x - this.to.x, target.y - this.to.y) > 3;
    if (!this.placed || jumped || !device.live) {
      // First placement, reset or teleport: no interpolation, fresh trail.
      this.placed = true;
      this.from.set(target.x, target.y);
      this.to.set(target.x, target.y);
      this.travel = 1;
      this.root.position.set(target.x, 0.04, target.y);
      this.clearTrail();
      return;
    }
    if (target.x === this.to.x && target.y === this.to.y) return;
    this.from.set(this.root.position.x, this.root.position.z);
    this.to.set(target.x, target.y);
    this.travel = 0;
    this.travelSeconds = interval;
  }

  private clearTrail(): void {
    this.trailCount = 0;
    this.trailNext = 0;
    this.lastStamp.set(Infinity, Infinity);
    if (this.trail) this.trail.count = 0;
  }

  private stampTrail(x: number, z: number): void {
    if (!this.trail || Math.hypot(x - this.lastStamp.x, z - this.lastStamp.y) < 0.1) return;
    this.lastStamp.set(x, z);
    const matrix = new THREE.Matrix4().makeTranslation(x, 0.062, z);
    this.trail.setMatrixAt(this.trailNext, matrix);
    this.trailNext = (this.trailNext + 1) % MAX_TRAIL;
    this.trailCount = Math.min(MAX_TRAIL, this.trailCount + 1);
    this.trail.count = this.trailCount;
    this.trail.instanceMatrix.needsUpdate = true;
  }

  private moveVacuum(dt: number): boolean {
    if (this.travel >= 1) return false;
    this.travel = Math.min(1, this.travel + dt / this.travelSeconds);
    const x = THREE.MathUtils.lerp(this.from.x, this.to.x, this.travel);
    const z = THREE.MathUtils.lerp(this.from.y, this.to.y, this.travel);
    this.root.position.x = x;
    this.root.position.z = z;
    const dx = this.to.x - this.from.x;
    const dz = this.to.y - this.from.y;
    if (Math.hypot(dx, dz) > 0.02) {
      const goal = Math.atan2(dx, dz);
      const diff = Math.atan2(Math.sin(goal - this.heading), Math.cos(goal - this.heading));
      this.heading += diff * Math.min(1, dt * 10);
      this.model.rotation.y = this.heading;
    }
    this.stampTrail(x, z);
    return true;
  }

  // ---- models (front is +z) -------------------------------------------------

  private build(): void {
    const g = this.model;
    const white = matte(0xf8fafc, { roughness: 0.4 });
    const gray = matte(0x94a3b8);
    const dark = matte(0x334155, { roughness: 0.5 });
    const led = new THREE.MeshBasicMaterial({ color: 0x64748b, toneMapped: false });
    const statusColor = (active: boolean) =>
      led.color.setHex(this.device.failed ? 0xef4444 : active ? 0x22c55e : 0x64748b);
    const dot = (x: number, y: number, z: number, r = 0.022) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), led);
      m.position.set(x, y, z);
      g.add(m);
    };
    const rotorOf = (parent: THREE.Object3D, radius: number, blades: number, material: THREE.Material) => {
      const rotor = new THREE.Group();
      for (let i = 0; i < blades; i++) {
        const blade = new THREE.Mesh(new THREE.CircleGeometry(radius, 12, 0, (Math.PI * 1.2) / blades), material);
        blade.rotation.z = (i / blades) * Math.PI * 2;
        rotor.add(blade);
      }
      cylinder(rotor, dark, radius * 0.2, radius * 0.2, 0.04).rotation.x = Math.PI / 2;
      parent.add(rotor);
      return rotor;
    };

    switch (this.kind) {
      case 'ac': {
        box(g, white, 1.05, 0.3, 0.24);
        box(g, matte(0xe2e8f0), 1.0, 0.06, 0.26, 0, 0.16, 0);
        for (let i = 0; i < 4; i++) box(g, gray, 0.94, 0.012, 0.012, 0, 0.1 - i * 0.035, 0.126, false);
        box(g, dark, 0.92, 0.07, 0.02, 0, -0.1, 0.118, false);
        // Hinged outlet louver
        const hinge = new THREE.Group();
        hinge.position.set(0, -0.075, 0.125);
        box(hinge, white, 0.94, 0.085, 0.015, 0, -0.045, 0.005);
        g.add(hinge);
        const glow = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false });
        box(g, glow, 0.9, 0.028, 0.012, 0, -0.12, 0.128, false);
        dot(0.44, -0.03, 0.125);
        let open = 0;
        this.animate = ({ dt, time }, active) => {
          open = THREE.MathUtils.damp(open, active ? 1 : 0, 4, dt);
          const swing = active ? Math.sin(time * 1.6) * 0.22 : 0;
          hinge.rotation.x = -open * (0.95 + swing);
          const mode = climateMode(this.device);
          glow.color.setHex(!active ? 0x334155 : mode === 'heat' ? 0xf97316 : mode === 'cool' ? 0x0ea5e9 : 0x22c55e);
          statusColor(active);
        };
        break;
      }
      case 'heater': {
        const fin = matte(0xcbd5e1, { emissive: 0xff4d00, emissiveIntensity: 0 });
        for (let i = 0; i < 9; i++) box(g, fin, 0.065, 0.5, 0.14, -0.36 + i * 0.09, 0, 0);
        box(g, gray, 0.82, 0.05, 0.08, 0, 0.18, -0.02);
        box(g, gray, 0.82, 0.05, 0.08, 0, -0.18, -0.02);
        box(g, dark, 0.05, 0.14, 0.05, -0.32, -0.31, 0);
        box(g, dark, 0.05, 0.14, 0.05, 0.32, -0.31, 0);
        dot(0.38, 0.28, 0.06);
        const haloMat = new THREE.MeshBasicMaterial({
          color: 0xff6a00, transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
        });
        const halo = new THREE.Mesh(new THREE.CircleGeometry(0.75, 32), haloMat);
        halo.rotation.x = -Math.PI / 2;
        halo.position.set(0, -0.325, 0.15);
        g.add(halo);
        let heat = 0;
        this.animate = ({ dt, time }, active) => {
          heat = THREE.MathUtils.damp(heat, active ? 1 : 0, 2.5, dt);
          const pulse = 0.85 + Math.sin(time * 4) * 0.15;
          fin.emissiveIntensity = heat * 0.95 * pulse;
          haloMat.opacity = heat * 0.4 * pulse;
          statusColor(active);
        };
        break;
      }
      case 'led': {
        cylinder(g, dark, 0.3, 0.3, 0.05);
        const lens = new THREE.MeshBasicMaterial({ color: 0x94a3b8, toneMapped: false });
        cylinder(g, lens, 0.24, 0.24, 0.02, 0, -0.035, 0).castShadow = false;
        const cone = new THREE.MeshBasicMaterial({
          color: 0xfff2b0, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        });
        const beam = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.2, 32, 1, true), cone);
        beam.position.y = -0.65;
        g.add(beam);
        this.light = new THREE.PointLight(0xffe2a8, 0, 7, 1.6);
        this.light.position.y = -0.25;
        g.add(this.light);
        this.animate = ({ dt }, active) => {
          const light = this.light!;
          light.intensity = THREE.MathUtils.damp(light.intensity, active ? 4.5 : 0, 6, dt);
          const level = light.intensity / 4.5;
          cone.opacity = level * 0.13;
          lens.color.setHex(0x64748b).lerp(new THREE.Color(0xfff7c2), level);
        };
        break;
      }
      case 'vacuum': {
        cylinder(g, matte(0x1e293b, { roughness: 0.35 }), 0.24, 0.25, 0.11, 0, 0.07, 0, 36);
        cylinder(g, white, 0.17, 0.17, 0.02, 0, 0.135, 0, 36);
        cylinder(g, dark, 0.06, 0.07, 0.06, 0, 0.17, -0.04);
        box(g, matte(0xf97316), 0.22, 0.035, 0.05, 0, 0.145, 0.16);
        dot(0, 0.21, -0.04, 0.03);
        const brushMat = matte(0xfacc15);
        const brushes = [-1, 1].map((side) => {
          const brush = new THREE.Group();
          for (let i = 0; i < 3; i++) box(brush, brushMat, 0.17, 0.012, 0.018, 0, 0, 0, false).rotation.y = (i * Math.PI) / 3;
          brush.position.set(side * 0.19, 0.02, 0.17);
          g.add(brush);
          return brush;
        });
        this.dock = new THREE.Group();
        box(this.dock, dark, 0.46, 0.03, 0.46, 0, 0.055, 0);
        box(this.dock, dark, 0.46, 0.2, 0.07, 0, 0.14, -0.28);
        box(this.dock, new THREE.MeshBasicMaterial({ color: 0x22c55e, toneMapped: false }), 0.16, 0.03, 0.01, 0, 0.2, -0.243, false);
        const disc = new THREE.CircleGeometry(0.21, 14);
        disc.rotateX(-Math.PI / 2);
        this.trail = new THREE.InstancedMesh(
          disc,
          // Stencil keeps overlapping stamps from stacking into a solid blot.
          new THREE.MeshBasicMaterial({
            color: 0x14b8a6, transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false,
            stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 1,
            stencilZPass: THREE.ReplaceStencilOp,
          }),
          MAX_TRAIL
        );
        this.trail.count = 0;
        this.trail.frustumCulled = false;
        this.trail.raycast = () => {};
        this.extras.add(this.dock, this.trail);
        this.animate = ({ dt, time }, active) => {
          const moving = this.moveVacuum(dt);
          if (active || moving) {
            brushes[0].rotation.y += dt * 12;
            brushes[1].rotation.y -= dt * 12;
          }
          statusColor(active || moving);
          if (active) led.color.setHex(Math.sin(time * 7) > 0 ? 0x22d3ee : 0x0e7490);
        };
        break;
      }
      case 'fan': {
        cylinder(g, dark, 0.22, 0.25, 0.05, 0, 0.025, 0);
        cylinder(g, gray, 0.03, 0.035, 0.85, 0, 0.47, 0);
        const head = new THREE.Group();
        head.position.y = 0.95;
        const cage = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.015, 8, 36), dark);
        head.add(cage, new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.008, 8, 28), dark));
        for (let i = 0; i < 4; i++) box(head, dark, 0.61, 0.008, 0.008, 0, 0, 0.03, false).rotation.z = (i * Math.PI) / 4;
        const rotor = rotorOf(head, 0.28, 3, matte(0x38bdf8, { side: THREE.DoubleSide }));
        cylinder(head, dark, 0.09, 0.09, 0.14, 0, 0, -0.09).rotation.x = Math.PI / 2;
        g.add(head);
        dot(0, 0.06, 0.2);
        this.animate = ({ dt, time }, active) => {
          if (active) {
            rotor.rotation.z -= dt * (6 + fanSpeed(this.device) * 14);
            head.rotation.y = Math.sin(time * 0.8) * 0.4;
          }
          statusColor(active);
        };
        break;
      }
      case 'exhaust': {
        box(g, white, 0.56, 0.56, 0.08);
        cylinder(g, dark, 0.23, 0.23, 0.03, 0, 0, 0.04).rotation.x = Math.PI / 2;
        const holder = new THREE.Group();
        holder.position.z = 0.068;
        g.add(holder);
        const rotor = rotorOf(holder, 0.2, 5, matte(0xe2e8f0, { side: THREE.DoubleSide }));
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.022, 8, 36), gray);
        rim.position.z = 0.07;
        g.add(rim);
        dot(0.23, -0.23, 0.05);
        this.animate = ({ dt }, active) => {
          if (active) rotor.rotation.z += dt * (5 + fanSpeed(this.device) * 12);
          statusColor(active);
        };
        break;
      }
      case 'vent': {
        box(g, dark, 0.62, 0.34, 0.03);
        for (const y of [0.17, -0.17]) box(g, white, 0.66, 0.035, 0.06, 0, y, 0.01);
        for (const x of [0.315, -0.315]) box(g, white, 0.035, 0.34, 0.06, x, 0, 0.01);
        const flaps = [0, 1, 2, 3].map((i) => box(g, gray, 0.58, 0.075, 0.012, 0, 0.115 - i * 0.077, 0.045));
        dot(0.27, 0.22, 0.02);
        const streamMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9, transparent: true, toneMapped: false });
        const streams = [0, 1, 2].map(() => box(g, streamMat, 0.42, 0.012, 0.012, 0, 0, 0.1, false));
        let open = 0;
        this.animate = ({ dt, time }, active) => {
          open = THREE.MathUtils.damp(open, active ? 1 : 0, 4, dt);
          for (const flap of flaps) flap.rotation.x = open * 1.15;
          streams.forEach((s, i) => {
            const p = (time * 0.8 + i / 3) % 1;
            s.visible = active;
            s.position.z = 0.08 + p * 0.55;
            s.position.y = (i - 1) * 0.08;
            s.scale.x = 1 - p * 0.7;
          });
          statusColor(active);
        };
        break;
      }
      case 'window': {
        const frame = matte(0xf8fafc);
        for (const y of [0.42, -0.42]) box(g, frame, 1.0, 0.07, 0.1, 0, y, 0);
        for (const x of [0.465, -0.465]) box(g, frame, 0.07, 0.84, 0.1, x, 0, 0);
        const sash = new THREE.Group();
        sash.position.set(-0.43, 0, 0.05);
        box(sash, matte(0x7dd3fc, { transparent: true, opacity: 0.55, roughness: 0.1 }), 0.84, 0.74, 0.02, 0.43, 0, 0, false);
        box(sash, frame, 0.04, 0.76, 0.04, 0.43, 0, 0);
        box(sash, dark, 0.04, 0.16, 0.05, 0.8, 0, 0.02);
        g.add(sash);
        dot(0.46, 0.49, 0.05);
        let open = 0;
        this.animate = ({ dt }, active) => {
          open = THREE.MathUtils.damp(open, active ? 1 : 0, 2.5, dt);
          sash.rotation.y = -open * 1.15;
          statusColor(active);
        };
        break;
      }
      case 'speaker':
      case 'music': {
        if (this.kind === 'speaker') {
          cylinder(g, dark, 0.14, 0.15, 0.3, 0, 0.17, 0);
          cylinder(g, gray, 0.142, 0.142, 0.14, 0, 0.13, 0);
        } else {
          box(g, matte(0x7c4a25), 0.9, 0.24, 0.34, 0, 0.14, 0);
          for (const x of [-0.3, 0.3]) {
            box(g, dark, 0.24, 0.44, 0.24, x, 0.48, 0);
            cylinder(g, gray, 0.08, 0.08, 0.02, x, 0.42, 0.125).rotation.x = Math.PI / 2;
            cylinder(g, gray, 0.035, 0.035, 0.02, x, 0.6, 0.125).rotation.x = Math.PI / 2;
          }
          box(g, white, 0.28, 0.08, 0.2, 0, 0.3, 0);
        }
        const ringLight = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.014, 8, 28), led);
        ringLight.rotation.x = Math.PI / 2;
        ringLight.position.y = this.kind === 'speaker' ? 0.325 : 0.345;
        g.add(ringLight);
        this.animate = (_, active) => {
          const playing = active && (this.device.audioCommand ?? this.device.audio) === 'play';
          statusColor(active);
          if (playing) led.color.setHex(0x8b5cf6);
        };
        break;
      }
      case 'router': {
        box(g, dark, 0.44, 0.08, 0.28, 0, 0.06, 0);
        box(g, white, 0.4, 0.02, 0.24, 0, 0.11, 0);
        for (const side of [-1, 0, 1]) {
          const antenna = cylinder(g, dark, 0.012, 0.016, 0.3, side * 0.17, 0.25, -0.11);
          antenna.rotation.z = -side * 0.25;
        }
        const blink = new THREE.MeshBasicMaterial({ color: 0x22c55e, toneMapped: false });
        const lamps = [0, 1, 2, 3].map((i) => box(g, blink.clone(), 0.025, 0.018, 0.008, -0.09 + i * 0.06, 0.06, 0.143, false));
        this.animate = ({ time }, active) => {
          lamps.forEach((lamp, i) => {
            (lamp.material as THREE.MeshBasicMaterial).color.setHex(
              this.device.failed ? 0xef4444 : active && Math.sin(time * 5 + i * 2) > -0.6 ? 0x22c55e : 0x334155);
          });
        };
        break;
      }
      case 'soundmeter': {
        cylinder(g, dark, 0.12, 0.14, 0.04, 0, 0.02, 0);
        cylinder(g, gray, 0.015, 0.015, 0.4, 0, 0.23, 0);
        box(g, matte(0xfbbf24), 0.18, 0.3, 0.07, 0, 0.57, 0);
        const screen = new THREE.MeshBasicMaterial({ color: 0x0f172a, toneMapped: false });
        box(g, screen, 0.13, 0.11, 0.008, 0, 0.61, 0.04, false);
        const bars = [0, 1, 2, 3, 4].map((i) => box(g, new THREE.MeshBasicMaterial({ color: 0x22c55e, toneMapped: false }),
          0.016, 0.08, 0.004, -0.044 + i * 0.022, 0.61, 0.047, false));
        cylinder(g, gray, 0.022, 0.028, 0.09, 0, 0.765, 0);
        const foam = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), dark);
        foam.position.y = 0.85;
        g.add(foam);
        dot(0, 0.47, 0.04);
        this.animate = ({ time }, active) => {
          const db = this.device.measurement?.value ?? this.device.readingValue;
          const level = active ? THREE.MathUtils.clamp((db - 25) / 60, 0, 1) : 0;
          bars.forEach((bar, i) => {
            bar.visible = level * 5 > i - 0.2;
            bar.scale.y = 0.6 + 0.4 * Math.abs(Math.sin(time * 6 + i));
          });
          statusColor(active);
        };
        break;
      }
      case 'thermistor': {
        box(g, white, 0.24, 0.32, 0.06);
        const tube = new THREE.MeshBasicMaterial({ color: 0xef4444, toneMapped: false });
        cylinder(g, tube, 0.014, 0.014, 0.17, -0.05, 0.015, 0.04);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 14, 10), tube);
        bulb.position.set(-0.05, -0.085, 0.04);
        g.add(bulb);
        for (let i = 0; i < 4; i++) box(g, dark, 0.045, 0.008, 0.004, 0.025, 0.09 - i * 0.045, 0.033, false);
        dot(0.075, -0.11, 0.035);
        this.animate = (_, active) => { statusColor(active); };
        break;
      }
      case 'airflow': {
        cylinder(g, dark, 0.16, 0.18, 0.04, 0, 0.02, 0);
        cylinder(g, gray, 0.018, 0.018, 0.75, 0, 0.4, 0);
        const cups = new THREE.Group();
        cups.position.y = 0.8;
        const cup = matte(0x06b6d4, { side: THREE.DoubleSide });
        for (let i = 0; i < 3; i++) {
          const arm = new THREE.Group();
          arm.rotation.y = (i * Math.PI * 2) / 3;
          box(arm, dark, 0.2, 0.012, 0.012, 0.1, 0, 0);
          const shell = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 10, 0, Math.PI), cup);
          shell.position.x = 0.22;
          arm.add(shell);
          cups.add(arm);
        }
        g.add(cups);
        dot(0, 0.06, 0.15);
        this.animate = ({ dt }, active) => {
          const speed = Math.abs(this.device.measurement?.value ?? this.device.readingValue) || 0.2;
          if (active) cups.rotation.y += dt * (2 + Math.min(12, speed * 6));
          statusColor(active);
        };
        break;
      }
      case 'co2': {
        box(g, white, 0.34, 0.24, 0.09);
        const screen = new THREE.MeshBasicMaterial({ color: 0x22c55e, toneMapped: false });
        box(g, screen, 0.2, 0.11, 0.008, -0.04, 0.02, 0.05, false);
        for (let i = 0; i < 3; i++) box(g, dark, 0.05, 0.012, 0.006, 0.115, 0.04 - i * 0.04, 0.048, false);
        dot(0.12, -0.08, 0.05);
        this.animate = (_, active) => {
          const ppm = this.device.measurement?.value ?? this.device.readingValue;
          screen.color.setHex(!active ? 0x475569 : ppm > 1200 ? 0xef4444 : ppm > 800 ? 0xf59e0b : 0x22c55e);
          statusColor(active);
        };
        break;
      }
      case 'hygrometer': {
        cylinder(g, white, 0.14, 0.17, 0.08, 0, 0.04, 0);
        const water = matte(0x0ea5e9, { roughness: 0.2, emissive: 0x0369a1, emissiveIntensity: 0.25 });
        const drop = new THREE.Group();
        const belly = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 16), water);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.104, 0.17, 24), water);
        tip.position.y = 0.145;
        drop.add(belly, tip);
        drop.position.y = 0.2;
        g.add(drop);
        dot(0, 0.05, 0.165);
        this.animate = ({ time }, active) => {
          drop.position.y = 0.2 + (active ? Math.sin(time * 2) * 0.025 : 0);
          statusColor(active);
        };
        break;
      }
      case 'radar': {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), white);
        dome.rotation.x = Math.PI / 2;
        g.add(dome);
        const sweepMat = new THREE.MeshBasicMaterial({
          color: 0xa855f7, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        });
        const sweep = new THREE.Group();
        const sector = new THREE.Mesh(new THREE.CircleGeometry(0.85, 24, -Math.PI / 2 - 0.22, 0.44), sweepMat);
        sector.rotation.x = -Math.PI / 2;
        sector.raycast = () => {};
        sweep.add(sector);
        g.add(sweep);
        dot(0, 0.07, 0.11);
        this.animate = ({ time }, active) => {
          sweep.visible = active;
          sweep.rotation.y = Math.sin(time * 1.5) * 0.9;
          statusColor(active);
        };
        break;
      }
      case 'power': {
        box(g, matte(0xfbbf24), 0.3, 0.38, 0.09);
        box(g, dark, 0.22, 0.13, 0.008, 0, 0.08, 0.05, false);
        const barMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, toneMapped: false });
        const bars = [0, 1, 2, 3].map((i) => box(g, barMat, 0.032, 0.09, 0.006, -0.063 + i * 0.042, 0.08, 0.058, false));
        box(g, dark, 0.14, 0.025, 0.006, 0, -0.06, 0.05, false);
        dot(0.1, -0.14, 0.05);
        this.animate = ({ time }, active) => {
          bars.forEach((bar, i) => { bar.scale.y = active ? 0.35 + 0.65 * Math.abs(Math.sin(time * 2 + i)) : 0.15; });
          statusColor(active);
        };
        break;
      }
      case 'lux': {
        cylinder(g, dark, 0.14, 0.16, 0.05, 0, 0.025, 0);
        cylinder(g, gray, 0.02, 0.02, 0.45, 0, 0.27, 0);
        cylinder(g, white, 0.11, 0.09, 0.07, 0, 0.52, 0);
        const lens = new THREE.Mesh(
          new THREE.SphereGeometry(0.085, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
          matte(0xfacc15, { emissive: 0xf59e0b, emissiveIntensity: 0.6, roughness: 0.2 })
        );
        lens.position.y = 0.55;
        g.add(lens);
        const rays = new THREE.Group();
        rays.position.y = 0.56;
        const rayMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false });
        for (let i = 0; i < 8; i++) {
          const ray = new THREE.Group();
          ray.rotation.y = (i * Math.PI) / 4;
          box(ray, rayMat, 0.06, 0.012, 0.012, 0.155, 0, 0, false);
          rays.add(ray);
        }
        g.add(rays);
        dot(0, 0.06, 0.14);
        this.animate = ({ dt }, active) => {
          rays.visible = active;
          rays.rotation.y += dt * 0.8;
          statusColor(active);
        };
        break;
      }
    }
  }
}
