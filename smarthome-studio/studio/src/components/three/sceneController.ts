import * as THREE from 'three';
import { setListener } from '../../hooks/useMusicPlayer';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  EnvironmentConfig,
  Room,
  ThreeCameraPreset,
  ThreeRenderStats,
  VirtualDevice,
  VulkanRenderConfig,
  WallPortal,
} from '../../types/studio';
import { placeOnFloor, type FloorMode } from '../../domain/space';
import { clampCutawayHeight, computeBuildingBounds, getCameraPresetPose } from '../../engine/renderPipeline';
import { AirflowSystem } from './airflow';
import { Building } from './building';
import { Label, disposeTree } from './common';
import { DeviceVisual, visualKind } from './devices';
import { HeatRange, RoomFloor, heatRange } from './floor';

export interface SceneState {
  rooms: Room[];
  portals: WallPortal[];
  devices: VirtualDevice[];
  env: EnvironmentConfig;
  vulkanConfig: VulkanRenderConfig;
  cutawayHeight: number;
  wireframe: boolean;
  selectedDeviceId: string | null;
  floorMode: FloorMode;
  waves: boolean;
  readOnly?: boolean;
}

export interface SceneCallbacks {
  onSelect: (deviceId: string | null) => void;
  onStats: (stats: ThreeRenderStats) => void;
  onRange: (range: HeatRange) => void;
  /** A double-clicked device started (id) or stopped (null) following the pointer. */
  onMoving: (deviceId: string | null) => void;
  onMove: (deviceId: string, roomId: string, x: number, y: number) => void;
}

/**
 * Owns a persistent Three.js scene. `sync` patches it from props; geometry is rebuilt only when
 * the building layout or a device's model changes. Animation runs on requestAnimationFrame.
 */
export class SceneController {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly keyLight = new THREE.DirectionalLight(0xfff1de, 1.7);
  private readonly ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private readonly structure = new THREE.Group();
  private readonly deviceGroup = new THREE.Group();
  private readonly airflow = new AirflowSystem();
  private readonly devices = new Map<string, DeviceVisual>();
  private readonly floors = new Map<string, { floor: RoomFloor; label: Label }>();
  private building: Building | null = null;
  private buildingSignature = '';
  private roomsSignature = '';
  private state: SceneState | null = null;
  private camGoal: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private rafId = 0;
  private lastTime = performance.now();
  private lastStats = 0;
  private lastFrameUpdate = performance.now();
  private updateInterval = 1;
  private liveSignature = '';
  private frames = 0;
  private pointerDown = { x: 0, y: 0 };
  private moving: { id: string; spot: { roomId: string; x: number; y: number } | null } | null = null;
  private selectTimer = 0;
  private droppedAt = 0;
  private readonly resizeObserver: ResizeObserver;
  private readonly rendererName: string;
  private readonly isSoftwareGl: boolean;

  constructor(private readonly container: HTMLElement, private readonly callbacks: SceneCallbacks) {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: true, antialias: true, stencil: true, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, stencil: true });
    this.rendererName = String(gl.getParameter(gl.RENDERER) || 'WebGL2');
    this.isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(this.rendererName);

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.setAttribute('data-testid', 'threejs-canvas');
    container.replaceChildren(canvas);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 200);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    // Scrolling over a room moves the view, and with it the listener, towards that room.
    this.controls.zoomToCursor = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 50;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.addEventListener('start', this.cancelCameraGoal);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8b8577, 1.7));
    if (!this.isSoftwareGl) {
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(2048, 2048);
      this.keyLight.shadow.radius = 4;
      this.keyLight.shadow.bias = -0.0004;
      this.keyLight.shadow.normalBias = 0.03;
    }
    this.scene.add(this.keyLight, this.keyLight.target);

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 1, transparent: true, opacity: 0.22 })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.05;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground, this.structure, this.deviceGroup, this.airflow.group);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('dblclick', this.onDoubleClick);
    window.addEventListener('keydown', this.onKeyDown);
    this.resizeObserver = new ResizeObserver(() => {
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
    this.resizeObserver.observe(container);
    this.rafId = requestAnimationFrame(this.tick);
  }

  setTheme(isLight: boolean): void {
    this.ground.material.color.setHex(isLight ? 0x94a3b8 : 0x64748b);
    this.ground.material.opacity = isLight ? 0.25 : 0.2;
  }

  applyPreset(preset: ThreeCameraPreset): void {
    if (!this.state) return;
    const pose = getCameraPresetPose(preset, computeBuildingBounds(this.state.rooms));
    this.camGoal = {
      position: new THREE.Vector3(...pose.position),
      target: new THREE.Vector3(...pose.target),
    };
  }

  sync(state: SceneState): void {
    this.state = state;
    const cut = clampCutawayHeight(state.cutawayHeight);
    const layout = JSON.stringify([
      cut,
      state.rooms.map((r) => [r.id, r.x, r.y, r.width, r.height, r.ceilingHeight]),
      state.portals.map((p) => [p.id, p.type, p.roomId, p.wall, p.offsetMeters, p.widthMeters]),
    ]);
    if (layout !== this.buildingSignature) {
      this.buildingSignature = layout;
      this.rebuildBuilding(state, cut);
    }
    this.building?.setPortals(state.portals);

    // Floor heatmap and room labels
    const range = heatRange(state.rooms);
    const layers = {
      thermal: state.vulkanConfig.thermalHeatmapPass,
      humidity: state.vulkanConfig.humidityFieldPass,
      lux: state.vulkanConfig.lightFieldPass,
      co2: state.vulkanConfig.co2DispersionPass,
    };
    for (const room of state.rooms) {
      const entry = this.floors.get(room.id);
      if (!entry) continue;
      entry.floor.update(room, layers, range, state.floorMode);
      const noise = state.floorMode === 'sound' && room.noiseDb !== undefined ? ` · ${room.noiseDb.toFixed(0)} dB` : '';
      entry.label.set(`${room.name} · ${room.currentTempC.toFixed(1)} °C${noise}`);
    }
    this.callbacks.onRange(range);

    this.syncDevices(state, cut);

    this.airflow.group.visible = state.vulkanConfig.airflowVectorPass;
    this.airflow.sync(state.rooms, state.portals, state.devices, state.env, cut);

    for (const root of [this.structure, this.deviceGroup]) {
      root.traverse((obj) => {
        const mat = (obj as THREE.Mesh).material as (THREE.Material & { wireframe?: boolean }) | undefined;
        if (mat && typeof mat.wireframe === 'boolean') mat.wireframe = state.wireframe;
      });
    }
  }

  private rebuildBuilding(state: SceneState, cut: number): void {
    for (const child of [...this.structure.children]) {
      this.structure.remove(child);
      disposeTree(child);
    }
    this.floors.clear();
    this.building = new Building(state.rooms, state.portals, cut);
    this.structure.add(this.building.group);
    for (const room of state.rooms) {
      const floor = new RoomFloor(room);
      const label = new Label(0.34);
      label.sprite.position.set(room.x + room.width / 2, Math.min(room.ceilingHeight, cut) + 0.45, room.y + room.height / 2);
      this.floors.set(room.id, { floor, label });
      this.structure.add(floor.group, label.sprite);
    }

    const bounds = computeBuildingBounds(state.rooms);
    const half = Math.max(bounds.spanX, bounds.spanZ) * 0.75 + 2;
    this.ground.position.x = bounds.centerX;
    this.ground.position.z = bounds.centerZ;
    this.keyLight.position.set(bounds.centerX + 6, 14, bounds.centerZ + 4);
    this.keyLight.target.position.set(bounds.centerX, 0, bounds.centerZ);
    const shadowCamera = this.keyLight.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -half;
    shadowCamera.right = shadowCamera.top = half;
    shadowCamera.updateProjectionMatrix();

    // Keep the user's camera; only reframe on first load or when a different set of rooms arrives.
    const roomsSignature = state.rooms.map((r) => r.id).sort().join();
    const replaced = !state.rooms.some((r) => this.roomsSignature.split(',').includes(r.id));
    if (!this.roomsSignature || replaced) {
      const pose = getCameraPresetPose('isometric', bounds);
      this.camera.position.set(...pose.position);
      this.controls.target.set(...pose.target);
      this.controls.update();
    }
    this.roomsSignature = roomsSignature;
  }

  private syncDevices(state: SceneState, cut: number): void {
    // Measure how often the engine moves things, so motion can be spread over that interval.
    const live = JSON.stringify(state.devices.map((d) => d.live));
    if (live !== this.liveSignature) {
      const now = performance.now();
      const gap = (now - this.lastFrameUpdate) / 1000;
      if (gap < 6) this.updateInterval = THREE.MathUtils.clamp(gap * 1.05, 0.1, 3);
      this.lastFrameUpdate = now;
      this.liveSignature = live;
    }

    const seen = new Set<string>();
    for (const source of state.devices) {
      // A device being moved is previewed at the pointer; nothing is saved until it is dropped.
      const spot = this.moving?.id === source.id ? this.moving.spot : null;
      const device = spot ? { ...source, ...spot, live: undefined } : source;
      seen.add(device.id);
      const kind = visualKind(device);
      let visual = this.devices.get(device.id);
      if (visual && visual.kind !== kind) {
        this.removeDevice(device.id, visual);
        visual = undefined;
      }
      if (!visual) {
        visual = new DeviceVisual(device, kind);
        this.devices.set(device.id, visual);
        this.deviceGroup.add(visual.root, visual.extras);
      }
      visual.sync(
        device,
        state.rooms.find((r) => r.id === device.roomId),
        cut,
        state.selectedDeviceId === device.id || this.moving?.id === device.id,
        this.updateInterval,
        state.waves
      );
    }
    for (const [id, visual] of this.devices) {
      if (!seen.has(id)) this.removeDevice(id, visual);
    }
  }

  private removeDevice(id: string, visual: DeviceVisual): void {
    this.deviceGroup.remove(visual.root, visual.extras);
    visual.dispose();
    this.devices.delete(id);
  }

  private tick = (now: number): void => {
    this.rafId = requestAnimationFrame(this.tick);
    const elapsed = now - this.lastTime;
    // Software rasterizers get a low frame rate so the page stays responsive.
    if (this.isSoftwareGl && elapsed < 100) return;
    this.lastTime = now;
    const dt = Math.min(this.isSoftwareGl ? 0.15 : 0.05, Math.max(0, elapsed / 1000));
    const time = now / 1000;
    const started = performance.now();

    if (this.camGoal) {
      const k = 1 - Math.exp(-7 * dt);
      this.camera.position.lerp(this.camGoal.position, k);
      this.controls.target.lerp(this.camGoal.target, k);
      if (this.camera.position.distanceTo(this.camGoal.position) < 0.04) this.camGoal = null;
    }
    this.controls.update();
    this.reportListener();
    this.building?.update(dt, this.camera.position);
    let lights = 2;
    for (const visual of this.devices.values()) {
      visual.update({ dt, time });
      if (visual.kind === 'led') lights++;
    }
    if (this.airflow.group.visible) this.airflow.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.renderer.domElement.dataset.renderedFrames = String(++this.frames);

    if (now - this.lastStats > 500) {
      this.lastStats = now;
      this.callbacks.onStats({
        rendererBackend: this.rendererName,
        isSoftwareGl: this.isSoftwareGl,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        frameTimeMs: Math.round((performance.now() - started) * 10) / 10,
        activeLights: lights,
        deviceMeshCount: this.devices.size,
      });
    }
  };

  private cancelCameraGoal = (): void => {
    this.camGoal = null;
  };

  private onPointerDown = (ev: PointerEvent): void => {
    this.pointerDown = { x: ev.clientX, y: ev.clientY };
  };

  private reportListener(): void {
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    setListener({ eye: this.camera.position.toArray(), target: this.controls.target.toArray(), right: right.toArray() });
  }

  private rayAt(ev: MouseEvent): THREE.Raycaster {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      -((ev.clientY - rect.top) / rect.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, this.camera);
    return raycaster;
  }

  private deviceAt(ev: MouseEvent): string | null {
    const raycaster = this.rayAt(ev);
    const targets = [...this.devices.values()].flatMap((v) => [v.root.getObjectByName('hit')!, ...(v.tag.visible ? [v.tag] : [])]);
    this.scene.updateMatrixWorld();
    let obj: THREE.Object3D | null = raycaster.intersectObjects(targets, false)[0]?.object ?? null;
    while (obj && !obj.userData.deviceId) obj = obj.parent;
    return (obj?.userData.deviceId as string | undefined) ?? null;
  }

  private onPointerUp = (ev: PointerEvent): void => {
    if (ev.button !== 0) return;
    if (Math.hypot(ev.clientX - this.pointerDown.x, ev.clientY - this.pointerDown.y) > 6) return; // orbit drag
    if (this.moving) {
      this.drop(ev);
      return;
    }
    // The popup waits a moment so that a double click can start a move instead.
    const id = this.deviceAt(ev);
    window.clearTimeout(this.selectTimer);
    this.selectTimer = window.setTimeout(() => this.callbacks.onSelect(id), id ? 260 : 0);
  };

  private onDoubleClick = (ev: MouseEvent): void => {
    if (this.moving || this.state?.readOnly || performance.now() - this.droppedAt < 500) return;
    const id = this.deviceAt(ev);
    if (!id) return;
    window.clearTimeout(this.selectTimer);
    this.callbacks.onSelect(null);
    this.moving = { id, spot: null };
    this.controls.enabled = false;
    this.callbacks.onMoving(id);
    this.refreshDevices();
  };

  private spotAt(ev: MouseEvent) {
    const point = this.rayAt(ev).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return point && this.state ? placeOnFloor(this.state.rooms, point.x, point.z) : null;
  }

  private onPointerMove = (ev: PointerEvent): void => {
    if (!this.moving) return;
    this.moving.spot = this.spotAt(ev) ?? this.moving.spot;
    this.refreshDevices();
  };

  private drop(ev: PointerEvent): void {
    const moving = this.moving!;
    const spot = this.spotAt(ev) ?? moving.spot;
    this.endMove();
    if (spot) this.callbacks.onMove(moving.id, spot.roomId, spot.x, spot.y);
  }

  private onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape' || !this.moving) return;
    this.endMove();
    this.refreshDevices();
  };

  private endMove(): void {
    this.moving = null;
    this.droppedAt = performance.now();
    this.controls.enabled = true;
    this.callbacks.onMoving(null);
  }

  private refreshDevices(): void {
    if (this.state) this.syncDevices(this.state, clampCutawayHeight(this.state.cutawayHeight));
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp);
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.removeEventListener('dblclick', this.onDoubleClick);
    window.removeEventListener('keydown', this.onKeyDown);
    window.clearTimeout(this.selectTimer);
    this.controls.removeEventListener('start', this.cancelCameraGoal);
    this.controls.dispose();
    setListener(null);
    this.airflow.dispose();
    this.airflow.group.removeFromParent();
    disposeTree(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
