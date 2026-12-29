import * as THREE from 'three';
import { PortalType, Room, WallPortal } from '../../types/studio';
import { box, matte } from './common';

const THICKNESS = 0.12;
const DOOR_TOP = 2.05;
const SILL = 0.9;
const WINDOW_TOP = 2.0;

type Side = WallPortal['wall'];

interface WallEntry {
  material: THREE.MeshStandardMaterial;
  meshes: THREE.Mesh[];
  center: THREE.Vector3;
  outward: THREE.Vector3;
  shared: boolean;
}

interface Opening {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/** Centre of a portal in world coordinates. */
export function portalCenter(room: Room, portal: WallPortal): { x: number; z: number; nx: number; nz: number } {
  const along = portal.offsetMeters + portal.widthMeters / 2;
  switch (portal.wall) {
    case 'north': return { x: room.x + along, z: room.y, nx: 0, nz: 1 };
    case 'south': return { x: room.x + along, z: room.y + room.height, nx: 0, nz: -1 };
    case 'west': return { x: room.x, z: room.y + along, nx: 1, nz: 0 };
    default: return { x: room.x + room.width, z: room.y + along, nx: -1, nz: 0 };
  }
}

const sides: Side[] = ['north', 'south', 'west', 'east'];

function edge(room: Room, side: Side) {
  const horizontal = side === 'north' || side === 'south';
  const line = side === 'north' ? room.y : side === 'south' ? room.y + room.height : side === 'west' ? room.x : room.x + room.width;
  const start = horizontal ? room.x : room.y;
  const length = horizontal ? room.width : room.height;
  return { horizontal, line, start, length };
}

/** Walls with openings plus animated doors, windows and vents. */
export class Building {
  readonly group = new THREE.Group();
  private readonly walls: WallEntry[] = [];
  private readonly leaves = new Map<string, { pivot: THREE.Object3D; type: PortalType; open: number; target: number }>();

  constructor(rooms: Room[], portals: WallPortal[], cutHeight: number) {
    const slab = matte(0xd9d4ca, { roughness: 0.95 });
    for (const room of rooms) {
      box(this.group, slab, room.width, 0.08, room.height, room.x + room.width / 2, 0, room.y + room.height / 2, false);
      const height = Math.min(room.ceilingHeight, cutHeight);
      for (const side of sides) this.addWall(room, side, height, rooms, portals);
    }
    for (const portal of portals) {
      const room = rooms.find((r) => r.id === portal.roomId);
      if (room) this.addPortal(room, portal, Math.min(room.ceilingHeight, cutHeight));
    }
  }

  private addWall(room: Room, side: Side, height: number, rooms: Room[], portals: WallPortal[]): void {
    const { horizontal, line, start, length } = edge(room, side);
    const openings: Opening[] = [];
    let shared = false;

    for (const other of rooms) {
      if (other.id === room.id) continue;
      for (const otherSide of sides) {
        const e = edge(other, otherSide);
        if (e.horizontal === horizontal && Math.abs(e.line - line) < 0.08 &&
          Math.min(e.start + e.length, start + length) - Math.max(e.start, start) > 0.2) shared = true;
      }
    }

    // Openings come from this room's portals and from neighbours' portals on the same line.
    for (const portal of portals) {
      if (portal.type === PortalType.VENT) continue;
      const owner = rooms.find((r) => r.id === portal.roomId);
      if (!owner) continue;
      const e = edge(owner, portal.wall);
      if (e.horizontal !== horizontal || Math.abs(e.line - line) >= 0.08) continue;
      const from = Math.max(0, e.start + portal.offsetMeters - start);
      const to = Math.min(length, e.start + portal.offsetMeters + portal.widthMeters - start);
      if (to - from < 0.05) continue;
      const door = portal.type === PortalType.DOOR;
      openings.push({ from, to, bottom: door ? 0 : SILL, top: door ? DOOR_TOP : WINDOW_TOP });
    }
    openings.sort((a, b) => a.from - b.from);

    const material = matte(0xf4f2ed, { roughness: 0.9, transparent: true });
    const meshes: THREE.Mesh[] = [];
    const cap = matte(0x8a8479);
    const piece = (a: number, b: number, y0: number, y1: number) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      const mid = start + (a + b) / 2;
      const size = b - a;
      const mesh = box(
        this.group, material,
        horizontal ? size : THICKNESS, y1 - y0, horizontal ? THICKNESS : size,
        horizontal ? mid : line, 0.04 + (y0 + y1) / 2, horizontal ? line : mid
      );
      meshes.push(mesh);
      // Dark top edge keeps the floor plan readable even when the wall is see-through.
      if (Math.abs(y1 - height) < 0.01) {
        box(this.group, cap, horizontal ? size : THICKNESS + 0.01, 0.03, horizontal ? THICKNESS + 0.01 : size,
          mesh.position.x, 0.04 + height + 0.015, mesh.position.z, false);
      }
    };

    let cursor = -THICKNESS / 2;
    for (const o of openings) {
      piece(cursor, o.from, 0, height);
      const from = Math.max(cursor, o.from);
      piece(from, o.to, 0, Math.min(height, o.bottom));
      piece(from, o.to, Math.min(height, o.top), height);
      cursor = Math.max(cursor, o.to);
    }
    piece(cursor, length + THICKNESS / 2, 0, height);

    const inward = side === 'north' || side === 'west' ? 1 : -1;
    const mid = start + length / 2;
    this.walls.push({
      material,
      meshes,
      shared,
      center: new THREE.Vector3(horizontal ? mid : line, height / 2, horizontal ? line : mid),
      outward: new THREE.Vector3(horizontal ? 0 : -inward, 0, horizontal ? -inward : 0),
    });
  }

  private addPortal(room: Room, portal: WallPortal, wallHeight: number): void {
    const c = portalCenter(room, portal);
    const holder = new THREE.Group();
    holder.position.set(c.x, 0.04, c.z);
    // Local +x runs along the wall, local +z points into the room.
    holder.rotation.y = Math.atan2(c.nx, c.nz);
    const pivot = new THREE.Group();
    const w = portal.widthMeters;

    if (portal.type === PortalType.DOOR) {
      const h = Math.min(DOOR_TOP, wallHeight);
      const frame = matte(0x5b3a1e);
      for (const x of [-w / 2, w / 2]) box(holder, frame, 0.06, h, 0.16, x, h / 2, 0);
      pivot.position.x = -w / 2;
      box(pivot, matte(0xb7793f), w - 0.04, h - 0.04, 0.05, w / 2, h / 2, 0);
      box(pivot, matte(0x1f2937), 0.05, 0.05, 0.11, w - 0.14, Math.min(1, h * 0.6), 0, false);
    } else if (portal.type === PortalType.WINDOW) {
      const y0 = Math.min(SILL, wallHeight);
      const y1 = Math.min(WINDOW_TOP, wallHeight);
      const h = Math.max(0.12, y1 - y0);
      const frame = matte(0x475569);
      box(holder, frame, w, 0.05, 0.18, 0, y0, 0);
      box(holder, frame, w, 0.05, 0.18, 0, y0 + h, 0);
      for (const x of [-w / 2, w / 2]) box(holder, frame, 0.05, h, 0.18, x, y0 + h / 2, 0);
      pivot.position.x = -w / 2;
      const glass = matte(0x38bdf8, { transparent: true, opacity: 0.5, roughness: 0.1 });
      box(pivot, glass, w - 0.06, h - 0.06, 0.03, w / 2, y0 + h / 2, 0, false);
      box(pivot, frame, 0.04, h - 0.06, 0.05, w - 0.06, y0 + h / 2, 0, false);
    } else {
      const y = Math.min(0.45, wallHeight / 2);
      box(holder, matte(0x334155), w, 0.3, 0.16, 0, y, 0);
      pivot.position.y = y;
      for (let i = -1; i <= 1; i++) box(pivot, matte(0xcbd5e1), w - 0.08, 0.06, 0.02, 0, i * 0.085, 0.09, false);
    }

    holder.add(pivot);
    this.group.add(holder);
    this.leaves.set(portal.id, { pivot, type: portal.type, open: portal.openFraction, target: portal.openFraction });
  }

  setPortals(portals: WallPortal[]): void {
    for (const portal of portals) {
      const leaf = this.leaves.get(portal.id);
      if (leaf) leaf.target = portal.openFraction;
    }
  }

  /** Fades walls standing between the camera and their room (dollhouse view). */
  update(dt: number, camera: THREE.Vector3): void {
    const toCamera = new THREE.Vector3();
    for (const wall of this.walls) {
      const facing = toCamera.copy(camera).sub(wall.center).dot(wall.outward) > 0;
      const goal = facing ? 0.1 : wall.shared ? 0.45 : 1;
      const m = wall.material;
      m.opacity = THREE.MathUtils.damp(m.opacity, goal, 10, dt);
      const solid = m.opacity > 0.95;
      m.depthWrite = solid;
      for (const mesh of wall.meshes) mesh.castShadow = solid;
    }
    for (const leaf of this.leaves.values()) {
      leaf.open = THREE.MathUtils.damp(leaf.open, leaf.target, 4, dt);
      if (leaf.type === PortalType.VENT) {
        for (const flap of leaf.pivot.children) flap.rotation.x = leaf.open * 1.2;
      } else {
        leaf.pivot.rotation.y = -leaf.open * (leaf.type === PortalType.DOOR ? 1.65 : 1.1);
      }
    }
  }
}
