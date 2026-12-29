import * as THREE from 'three';
import type { Room } from '../../types/studio';

export type Vec2 = { x: number; z: number };

export interface WallHit {
  /** Inward normal of the nearest wall. */
  nx: number;
  nz: number;
  /** Projection of the point onto that wall (world coordinates). */
  x: number;
  z: number;
}

/** Same rule as Java `Airflow.facing`: nearest wall, ties resolved y-min, y-max, x-min, x-max. */
export function nearestWall(room: Room, x: number, z: number): WallHit {
  const north = z - room.y;
  const south = room.y + room.height - z;
  const west = x - room.x;
  const east = room.x + room.width - x;
  const min = Math.min(north, south, west, east);
  if (min === north) return { nx: 0, nz: 1, x, z: room.y };
  if (min === south) return { nx: 0, nz: -1, x, z: room.y + room.height };
  if (min === west) return { nx: 1, nz: 0, x: room.x, z };
  return { nx: -1, nz: 0, x: room.x + room.width, z };
}

export function matte(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, ...extra });
}

export function box(
  parent: THREE.Object3D,
  material: THREE.Material,
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
  shadow = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function cylinder(
  parent: THREE.Object3D,
  material: THREE.Material,
  rTop: number,
  rBottom: number,
  h: number,
  x = 0,
  y = 0,
  z = 0,
  segments = 28
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, segments), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function disposeTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const renderable = obj as THREE.Mesh;
    // Sprites share one module-level geometry; only their material/texture is ours.
    if (!(obj as THREE.Sprite).isSprite) renderable.geometry?.dispose();
    const materials = Array.isArray(renderable.material)
      ? renderable.material
      : renderable.material
        ? [renderable.material]
        : [];
    for (const mat of materials) {
      (mat as THREE.MeshStandardMaterial).map?.dispose();
      mat.dispose();
    }
  });
}

/** Text sprite on a dark pill; only redraws when the text changes. */
export class Label {
  readonly sprite: THREE.Sprite;
  private text = '';
  private readonly canvas = document.createElement('canvas');

  constructor(private readonly worldHeight: number) {
    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false })
    );
    this.sprite.renderOrder = 20;
    this.sprite.visible = false;
  }

  set(text: string): void {
    if (text === this.text) return;
    this.text = text;
    this.sprite.visible = text !== '';
    if (!text) return;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const font = '600 44px system-ui, sans-serif';
    ctx.font = font;
    const width = Math.ceil(ctx.measureText(text).width) + 36;
    this.canvas.width = width;
    this.canvas.height = 64;
    ctx.font = font;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(0, 0, width, 64, 16);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 18, 34);
    const material = this.sprite.material;
    material.map?.dispose();
    material.map = new THREE.CanvasTexture(this.canvas);
    material.map.colorSpace = THREE.SRGBColorSpace;
    material.needsUpdate = true;
    this.sprite.scale.set((this.worldHeight * width) / 64, this.worldHeight, 1);
  }
}
