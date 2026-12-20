import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  Layers,
  Wind,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import type { FieldSample } from '../domain/experiment';
import {
  DeviceCategory,
  DeviceType,
  EnvironmentConfig,
  PortalType,
  Room,
  ThreeCameraPreset,
  ThreeRenderStats,
  VirtualDevice,
  VulkanRenderConfig,
  WallPortal,
} from '../types/studio';
import {
  clampCutawayHeight,
  computeBuildingBounds,
  getCameraPresetPose,
  tempToThermalRgb,
} from '../engine/renderPipeline';

interface ThreeRenderPipelineProps {
  rooms: Room[];
  portals: WallPortal[];
  devices: VirtualDevice[];
  env: EnvironmentConfig;
  vulkanConfig: VulkanRenderConfig;
  isRunning: boolean;
  onUpdateVulkan: (patch: Partial<VulkanRenderConfig>) => void;
}

function disposeMaterial(mat: THREE.Material): void {
  const maps = ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap'] as const;
  for (const key of maps) {
    const texture = (mat as unknown as Record<string, THREE.Texture | null>)[key];
    texture?.dispose();
  }
  mat.dispose();
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments || (obj as THREE.Points).isPoints) {
      const renderable = obj as THREE.Mesh;
      if (renderable.geometry) {
        renderable.geometry.dispose();
      }
      const mat = renderable.material;
      if (Array.isArray(mat)) {
        mat.forEach(disposeMaterial);
      } else if (mat) {
        disposeMaterial(mat);
      }
    }
  });
}

/** Rasterizes the Java-computed per-cell temperature grid into a texture for the floor heatmap plane. */
function buildThermalTexture(room: Room): THREE.CanvasTexture {
  const field = room.field;
  const cols = field?.cols ?? 1;
  const rows = field?.rows ?? 1;
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (ctx && field) {
    const image = ctx.createImageData(cols, rows);
    field.cells.forEach((cell, i) => {
      const [r, g, b] = tempToThermalRgb(cell.tempC);
      image.data[i * 4] = Math.round(r * 255);
      image.data[i * 4 + 1] = Math.round(g * 255);
      image.data[i * 4 + 2] = Math.round(b * 255);
      image.data[i * 4 + 3] = 255;
    });
    ctx.putImageData(image, 0, 0);
  } else if (ctx) {
    const [r, g, b] = tempToThermalRgb(room.currentTempC);
    ctx.fillStyle = `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
    ctx.fillRect(0, 0, cols, rows);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Sky-blue tint whose alpha scales with the Java-computed per-cell humidity, matching the 2D field overlay. */
function humidityCellRgba(humidityPct: number): [number, number, number, number] {
  const alpha = Math.min(0.4, Math.max(0.04, (humidityPct - 30) / 140));
  return [14, 165, 233, alpha];
}

/** Amber/lux tint whose alpha scales with the Java-computed per-cell illuminance, matching the 2D field overlay. */
function luxCellRgba(lux: number): [number, number, number, number] {
  const alpha = Math.min(0.42, Math.max(0.03, (lux - 80) / 900));
  return [250, 204, 21, alpha];
}

function buildFieldOverlayTexture(
  room: Room,
  cellRgba: (value: number) => [number, number, number, number],
  sample: (cell: FieldSample) => number,
  roomFallback: (room: Room) => number
): THREE.CanvasTexture {
  const field = room.field;
  const cols = field?.cols ?? 1;
  const rows = field?.rows ?? 1;
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (ctx && field) {
    const image = ctx.createImageData(cols, rows);
    field.cells.forEach((cell, i) => {
      const [r, g, b, a] = cellRgba(sample(cell));
      image.data[i * 4] = r;
      image.data[i * 4 + 1] = g;
      image.data[i * 4 + 2] = b;
      image.data[i * 4 + 3] = Math.round(a * 255);
    });
    ctx.putImageData(image, 0, 0);
  } else if (ctx) {
    const [r, g, b, a] = cellRgba(roomFallback(room));
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`;
    ctx.fillRect(0, 0, cols, rows);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function buildHumidityTexture(room: Room): THREE.CanvasTexture {
  return buildFieldOverlayTexture(room, humidityCellRgba, cell => cell.humidityPct, r => r.humidityPct);
}

function buildLuxTexture(room: Room): THREE.CanvasTexture {
  return buildFieldOverlayTexture(room, luxCellRgba, cell => cell.lux, () => 300);
}

function buildCompositeDeviceGroup(
  device: VirtualDevice,
  isSelected: boolean,
  wireframe: boolean
): { group: THREE.Group; rotor?: THREE.Object3D } {
  const group = new THREE.Group();
  group.name = `device-${device.id}`;
  group.userData = { deviceId: device.id };

  const statusHex = !device.enabled
    ? 0x64748b
    : device.faultInjected !== 'none'
      ? 0xf43f5e
      : device.category === DeviceCategory.ACTUATOR
        ? 0x22d3ee
        : 0xe879f9;

  const emissiveIntensity = isSelected ? 2.2 : device.enabled ? 1.25 : 0.25;

  const chassisMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0x334155 : 0x1e293b,
    metalness: 0.72,
    roughness: 0.34,
    wireframe,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.85,
    roughness: 0.22,
    wireframe,
  });

  const neonMat = new THREE.MeshStandardMaterial({
    color: statusHex,
    emissive: statusHex,
    emissiveIntensity,
    metalness: 0.2,
    roughness: 0.25,
    wireframe,
  });

  let rotor: THREE.Object3D | undefined;

  if (
    device.type === DeviceType.HVAC_HEAT_PUMP ||
    device.type === DeviceType.RADIANT_HEATER
  ) {
    // 1. Mounting plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.07, 0.48), trimMat);
    plinth.position.y = 0.075;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    group.add(plinth);

    // 2. Main brushed aluminum cabinet
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.52, 0.40), chassisMat);
    cabinet.position.y = 0.37;
    cabinet.castShadow = true;
    cabinet.receiveShadow = true;
    group.add(cabinet);

    // 3. Top heat-exchanger cap
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.05, 0.44), trimMat);
    cap.position.y = 0.65;
    group.add(cap);

    // 4. Cylindrical fan shroud
    const shroud = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.06, 20),
      trimMat
    );
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(0, 0.37, 0.21);
    group.add(shroud);

    // 5. Spinning 4-blade impeller inside shroud
    const fanAssembly = new THREE.Group();
    fanAssembly.position.set(0, 0.37, 0.235);
    const bladeGeo = new THREE.BoxGeometry(0.24, 0.045, 0.015);
    const blade1 = new THREE.Mesh(bladeGeo, chassisMat);
    const blade2 = new THREE.Mesh(bladeGeo, chassisMat);
    blade2.rotation.z = Math.PI / 2;
    fanAssembly.add(blade1, blade2);
    group.add(fanAssembly);
    rotor = fanAssembly;

    // 6. Glowing status ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.016, 8, 24), neonMat);
    ring.position.set(0, 0.37, 0.24);
    group.add(ring);
  } else if (
    device.type === DeviceType.EXHAUST_FAN ||
    device.type === DeviceType.MOTORIZED_VENT ||
    device.type === DeviceType.SMART_WINDOW
  ) {
    // 1. Floor/wall anchor collar
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.30, 0.06, 20),
      trimMat
    );
    base.position.y = 0.07;
    group.add(base);

    // 2. Duct housing cylinder
    const duct = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.28, 20),
      chassisMat
    );
    duct.position.y = 0.24;
    duct.castShadow = true;
    group.add(duct);

    // 3. Top damper bezel
    const bezel = new THREE.Mesh(
      new THREE.TorusGeometry(0.22, 0.025, 10, 24),
      trimMat
    );
    bezel.rotation.x = Math.PI / 2;
    bezel.position.y = 0.38;
    group.add(bezel);

    // 4. Rotating rotor vanes
    const fanAssembly = new THREE.Group();
    fanAssembly.position.y = 0.37;
    const vaneGeo = new THREE.BoxGeometry(0.34, 0.015, 0.055);
    const v1 = new THREE.Mesh(vaneGeo, neonMat);
    const v2 = new THREE.Mesh(vaneGeo, neonMat);
    v2.rotation.y = Math.PI / 2;
    fanAssembly.add(v1, v2);
    group.add(fanAssembly);
    rotor = fanAssembly;

    // 5. Status collar light
    const statusRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.235, 0.015, 8, 24),
      neonMat
    );
    statusRing.rotation.x = Math.PI / 2;
    statusRing.position.y = 0.14;
    group.add(statusRing);
  } else {
    // Precision Sensor / Probe / Meter Assembly (5-part pedestal probe)
    // 1. Weighted base disc
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.20, 0.23, 0.05, 18),
      trimMat
    );
    base.position.y = 0.065;
    base.castShadow = true;
    group.add(base);

    // 2. Machined mast stem
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.07, 0.42, 14),
      chassisMat
    );
    stem.position.y = 0.30;
    stem.castShadow = true;
    group.add(stem);

    // 3. Sensor collar head
    const head = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.11, 0.14, 16),
      trimMat
    );
    head.position.y = 0.56;
    group.add(head);

    // 4. Optical/telemetry glass-like dome
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: statusHex,
        emissive: statusHex,
        emissiveIntensity: isSelected ? 1.8 : 0.75,
        roughness: 0.12,
        metalness: 0.1,
        transparent: true,
        opacity: 0.85,
        wireframe,
      })
    );
    dome.position.y = 0.63;
    group.add(dome);

    // 5. Glowing diagnostic ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.016, 8, 22),
      neonMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.56;
    group.add(ring);
  }

  if (isSelected) {
    const selRing = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.44, 28),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        side: THREE.DoubleSide,
      })
    );
    selRing.rotation.x = -Math.PI / 2;
    selRing.position.y = 0.055;
    group.add(selRing);
  }

  group.position.set(device.x, 0, device.y);
  return { group, rotor };
}

export const ThreeRenderPipeline: React.FC<ThreeRenderPipelineProps> = ({
  rooms,
  portals,
  devices,
  env,
  vulkanConfig,
  isRunning,
  onUpdateVulkan,
}) => {
  const { t, themeSpec } = usePreferences();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [cameraPreset, setCameraPreset] = useState<ThreeCameraPreset>('isometric');
  const [cutawayHeight, setCutawayHeight] = useState<number>(2.15);
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [dockOpen, setDockOpen] = useState<boolean>(true);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [stats, setStats] = useState<ThreeRenderStats>({
    rendererBackend: 'Initializing WebGL2...',
    isSoftwareGl: false,
    drawCalls: 0,
    triangles: 0,
    frameTimeMs: 0,
    activeLights: 2,
    deviceMeshCount: 0,
  });

  // Live prop mirror for isolated Three.js lifecycle
  const latestRef = useRef({
    rooms,
    portals,
    devices,
    env,
    vulkanConfig,
    isRunning,
    cutawayHeight,
    wireframe,
    selectedDeviceId,
    themeSpec,
  });
  latestRef.current = {
    rooms,
    portals,
    devices,
    env,
    vulkanConfig,
    isRunning,
    cutawayHeight,
    wireframe,
    selectedDeviceId,
    themeSpec,
  };

  const sceneSyncFnRef = useRef<(() => void) | null>(null);
  const themeSyncFnRef = useRef<(() => void) | null>(null);
  const cameraApplyFnRef = useRef<((preset: ThreeCameraPreset) => void) | null>(null);

  // Initialize Three.js renderer, scene, camera, lighting, and controls ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'high-performance' });
    if (!gl) { setWebglError(true); return; }
    const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true });
    renderer.setClearColor(0x000000, 0);

    const rendererName = String(gl.getParameter(gl.RENDERER) || 'WebGL2');
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.backgroundColor = 'transparent';
    renderer.domElement.setAttribute('data-testid', 'threejs-canvas');
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const initialTheme = latestRef.current.themeSpec;
    scene.background = null;
    scene.fog = null;

    // Precomputed IBL environment so PBR metal/rough device materials reflect something
    // other than flat black — biggest single-setting lift for perceived render quality.
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRenderTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRenderTarget.texture;
    pmremGenerator.dispose();

    const bounds = computeBuildingBounds(latestRef.current.rooms);
    const initialPose = getCameraPresetPose('isometric', bounds);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 160);
    camera.position.set(...initialPose.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialPose.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 3.5;
    controls.maxDistance = 45;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.update();

    // Studio & Daylight lighting (identical intensities across GPU and SwiftShader)
    const hemiLight = new THREE.HemisphereLight(0xd9f4ff, 0x59667d, 1.8);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.85);
    keyLight.position.set(bounds.centerX + 9, 14, bounds.centerZ + 7);
    keyLight.target.position.set(bounds.centerX, 0, bounds.centerZ);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 2048;
      keyLight.shadow.mapSize.height = 2048;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 42;
      keyLight.shadow.camera.left = -14;
      keyLight.shadow.camera.right = 14;
      keyLight.shadow.camera.top = 14;
      keyLight.shadow.camera.bottom = -14;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);
    scene.add(keyLight.target);

    // Architectural base plane & reference grid (offset below floor slabs to prevent Z-fighting)
    const baseGroundMat = new THREE.MeshStandardMaterial({
      color: initialTheme.isLight ? 0xcbd5e1 : 0x090f1d,
      roughness: 0.92,
      metalness: 0.1,
      transparent: true,
      opacity: initialTheme.isLight ? 0.22 : 0.18,
    });
    const baseGround = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), baseGroundMat);
    baseGround.rotation.x = -Math.PI / 2;
    baseGround.position.set(bounds.centerX, -0.04, bounds.centerZ);
    baseGround.receiveShadow = true;
    scene.add(baseGround);

    let gridHelper = new THREE.GridHelper(
      32,
      32,
      new THREE.Color(initialTheme.threeGridPrimaryHex),
      new THREE.Color(initialTheme.threeGridSecondaryHex)
    );
    gridHelper.position.set(bounds.centerX, -0.02, bounds.centerZ);
    (gridHelper.material as THREE.Material).transparent = true;
    (gridHelper.material as THREE.Material).opacity = 0.35;
    scene.add(gridHelper);

    // Dynamic building, devices & airflow groups
    const buildingGroup = new THREE.Group();
    const devicesGroup = new THREE.Group();
    const airflowGroup = new THREE.Group();
    scene.add(buildingGroup, devicesGroup, airflowGroup);

    const rotors: THREE.Object3D[] = [];
    let particleSystem: THREE.Points | null = null;
    let particleVelocities: Float32Array = new Float32Array(0);
    let particleOrigins: Float32Array = new Float32Array(0);

    // Smooth camera preset interpolation targets
    let camTargetPos: THREE.Vector3 | null = null;
    let camTargetLook: THREE.Vector3 | null = null;

    // Post-processing: SMAA via composer's own AA-friendly render path + restrained bloom,
    // limited to emissive status rings/vents so they actually read as "glowing" rather than flat-lit.
    // Skipped on software-GL fallback to keep that path cheap.
    const composer = isSoftwareGl ? null : new EffectComposer(renderer);
    if (composer) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
      composer.addPass(new RenderPass(scene, camera));
      const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.45, 0.4, 0.85);
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }

    let rafId = 0;
    let renderScheduled = false;
    let disposed = false;
    let lastDrawTime = performance.now();
    let renderedFrames = 0;

    const doRender = () => {
      if (disposed) return;
      renderScheduled = false;
      const t0 = performance.now();

      // Update camera preset interpolation if active
      if (camTargetPos && camTargetLook) {
        if (isSoftwareGl) {
          camera.position.copy(camTargetPos);
          controls.target.copy(camTargetLook);
          camTargetPos = null;
          camTargetLook = null;
        } else {
          const dt = Math.min(0.05, (t0 - lastDrawTime) / 1000);
          camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetPos.x, 7, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetPos.y, 7, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetPos.z, 7, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, camTargetLook.x, 7, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, camTargetLook.y, 7, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, camTargetLook.z, 7, dt);
          if (camera.position.distanceTo(camTargetPos) < 0.04) {
            camTargetPos = null;
            camTargetLook = null;
          } else {
            scheduleRender();
          }
        }
      }

      controls.update();
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
      canvas.dataset.renderedFrames = String(++renderedFrames);

      const frameMs = Math.max(0.1, Math.round((performance.now() - t0) * 10) / 10);
      lastDrawTime = t0;

      const snapshotStats = {
        rendererBackend: rendererName,
        isSoftwareGl,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        frameTimeMs: frameMs,
        activeLights: 2,
        deviceMeshCount: devicesGroup.children.length,
      };

      setStats(snapshotStats);
    };

    const scheduleRender = () => {
      if (disposed || renderScheduled) return;
      renderScheduled = true;
      rafId = requestAnimationFrame(doRender);
    };

    const rebuildSceneGeometry = () => {
      const cur = latestRef.current;

      // Clear previous dynamic children & free GPU buffers
      while (buildingGroup.children.length > 0) {
        const child = buildingGroup.children[0];
        buildingGroup.remove(child);
        disposeObjectTree(child);
      }
      while (devicesGroup.children.length > 0) {
        const child = devicesGroup.children[0];
        devicesGroup.remove(child);
        disposeObjectTree(child);
      }
      while (airflowGroup.children.length > 0) {
        const child = airflowGroup.children[0];
        airflowGroup.remove(child);
        disposeObjectTree(child);
      }
      rotors.length = 0;
      particleSystem = null;

      const wallColor = cur.vulkanConfig.wallOcclusionCulling ? 0x1a2538 : 0x26354d;
      const wallMat = new THREE.MeshStandardMaterial({
        color: wallColor,
        roughness: 0.65,
        metalness: 0.25,
        wireframe: cur.wireframe,
      });

      const neonEdgeMat = new THREE.LineBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.72,
      });

      const wallThickness = 0.14;
      const wallHeightClamp = clampCutawayHeight(cur.cutawayHeight);

      for (const room of cur.rooms) {
        const cx = room.x + room.width / 2;
        const cz = room.y + room.height / 2;
        const roomH = Math.min(room.ceilingHeight, wallHeightClamp);

        // 1. Structural floor slab
        const slabGeo = new THREE.BoxGeometry(room.width, 0.08, room.height);
        const slabMat = new THREE.MeshStandardMaterial({
          color: 0x101827,
          roughness: 0.82,
          metalness: 0.14,
          wireframe: cur.wireframe,
        });
        const slab = new THREE.Mesh(slabGeo, slabMat);
        slab.position.set(cx, 0, cz);
        slab.receiveShadow = true;
        buildingGroup.add(slab);

        // 2. Thermal field floor plane (offset >= 0.025 above slab to eliminate Z-fighting),
        // textured from the Java-computed per-cell temperature grid when available.
        const thermalTexture = buildThermalTexture(room);
        const thermalGeo = new THREE.PlaneGeometry(
          Math.max(0.4, room.width - 0.18),
          Math.max(0.4, room.height - 0.18)
        );
        const thermalMat = new THREE.MeshStandardMaterial({
          map: cur.vulkanConfig.thermalHeatmapPass ? thermalTexture : null,
          color: cur.vulkanConfig.thermalHeatmapPass ? 0xffffff : 0x131d2e,
          emissiveMap: cur.vulkanConfig.thermalHeatmapPass ? thermalTexture : null,
          emissive: cur.vulkanConfig.thermalHeatmapPass ? 0xffffff : 0x000000,
          emissiveIntensity: cur.vulkanConfig.thermalHeatmapPass ? 0.65 : 0,
          roughness: 0.9,
          metalness: 0.0,
          envMapIntensity: 0.25,
          transparent: true,
          opacity: cur.vulkanConfig.thermalHeatmapPass ? 0.88 : 0.45,
          wireframe: cur.wireframe,
        });
        const thermalPlane = new THREE.Mesh(thermalGeo, thermalMat);
        thermalPlane.rotation.x = -Math.PI / 2;
        thermalPlane.position.set(cx, 0.044, cz);
        thermalPlane.receiveShadow = true;
        buildingGroup.add(thermalPlane);

        // 3. Optional CO2 volumetric floor haze layer
        if (cur.vulkanConfig.co2DispersionPass) {
          const co2Opacity = Math.min(0.42, Math.max(0.06, (room.co2Ppm - 400) / 1400));
          const co2Geo = new THREE.BoxGeometry(
            Math.max(0.3, room.width - 0.3),
            0.22,
            Math.max(0.3, room.height - 0.3)
          );
          const co2Mat = new THREE.MeshStandardMaterial({
            color: 0xf59e0b,
            emissive: 0xd97706,
            emissiveIntensity: 0.25,
            transparent: true,
            opacity: co2Opacity,
            depthWrite: false,
          });
          const co2Mesh = new THREE.Mesh(co2Geo, co2Mat);
          co2Mesh.position.set(cx, 0.18, cz);
          buildingGroup.add(co2Mesh);
        }

        // 3b. Humidity field floor plane, textured from the Java-computed per-cell humidity grid.
        if (cur.vulkanConfig.humidityFieldPass) {
          const humidityTexture = buildHumidityTexture(room);
          const humidityGeo = new THREE.PlaneGeometry(
            Math.max(0.4, room.width - 0.18),
            Math.max(0.4, room.height - 0.18)
          );
          const humidityMat = new THREE.MeshBasicMaterial({
            map: humidityTexture,
            transparent: true,
            opacity: 0.85,
            depthWrite: false,
            wireframe: cur.wireframe,
          });
          const humidityPlane = new THREE.Mesh(humidityGeo, humidityMat);
          humidityPlane.rotation.x = -Math.PI / 2;
          humidityPlane.position.set(cx, 0.05, cz);
          buildingGroup.add(humidityPlane);
        }

        // 3c. Light/lux field floor plane, textured from the Java-computed per-cell illuminance grid.
        if (cur.vulkanConfig.lightFieldPass) {
          const luxTexture = buildLuxTexture(room);
          const luxGeo = new THREE.PlaneGeometry(
            Math.max(0.4, room.width - 0.18),
            Math.max(0.4, room.height - 0.18)
          );
          const luxMat = new THREE.MeshBasicMaterial({
            map: luxTexture,
            blending: THREE.AdditiveBlending,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            wireframe: cur.wireframe,
          });
          const luxPlane = new THREE.Mesh(luxGeo, luxMat);
          luxPlane.rotation.x = -Math.PI / 2;
          luxPlane.position.set(cx, 0.056, cz);
          buildingGroup.add(luxPlane);
        }

        // 4. Cutaway structural walls (North, South, West, East)
        const wallDefs = [
          { w: room.width + wallThickness, d: wallThickness, x: cx, z: room.y },
          { w: room.width + wallThickness, d: wallThickness, x: cx, z: room.y + room.height },
          { w: wallThickness, d: room.height, x: room.x, z: cz },
          { w: wallThickness, d: room.height, x: room.x + room.width, z: cz },
        ];

        for (const wd of wallDefs) {
          const wallGeo = new THREE.BoxGeometry(wd.w, roomH, wd.d);
          const wallMesh = new THREE.Mesh(wallGeo, wallMat);
          wallMesh.position.set(wd.x, roomH / 2 + 0.02, wd.z);
          wallMesh.castShadow = !isSoftwareGl;
          wallMesh.receiveShadow = true;
          buildingGroup.add(wallMesh);

          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(wallGeo, 25), neonEdgeMat);
          edges.position.copy(wallMesh.position);
          buildingGroup.add(edges);
        }
      }

      // 5. Render wall portals (doors, smart windows, vents)
      for (const portal of cur.portals) {
        const room = cur.rooms.find((r) => r.id === portal.roomId);
        if (!room) continue;

        const isHorizontal = portal.wall === 'north' || portal.wall === 'south';
        const px =
          portal.wall === 'north' || portal.wall === 'south'
            ? room.x + portal.offsetMeters + portal.widthMeters / 2
            : portal.wall === 'west'
              ? room.x
              : room.x + room.width;
        const pz =
          portal.wall === 'west' || portal.wall === 'east'
            ? room.y + portal.offsetMeters + portal.widthMeters / 2
            : portal.wall === 'north'
              ? room.y
              : room.y + room.height;

        const portalColor =
          portal.type === PortalType.WINDOW
            ? 0x38bdf8
            : portal.type === PortalType.VENT
              ? 0xe879f9
              : 0x34d399;

        const portalH = Math.min(wallHeightClamp, portal.type === PortalType.WINDOW ? 1.45 : 1.95);
        const portalY = portal.type === PortalType.WINDOW ? Math.min(wallHeightClamp * 0.55, 1.15) : portalH / 2 + 0.03;

        const frameGeo = new THREE.BoxGeometry(
          isHorizontal ? portal.widthMeters : 0.22,
          portalH,
          isHorizontal ? 0.22 : portal.widthMeters
        );
        const frameMat = new THREE.MeshStandardMaterial({
          color: portalColor,
          emissive: portalColor,
          emissiveIntensity: 0.45 + portal.openFraction * 0.45,
          roughness: 0.2,
          metalness: 0.35,
          transparent: true,
          opacity: portal.type === PortalType.WINDOW ? 0.52 : 0.78,
          wireframe: cur.wireframe,
        });
        const frameMesh = new THREE.Mesh(frameGeo, frameMat);
        frameMesh.position.set(px, portalY, pz);
        buildingGroup.add(frameMesh);
      }

      // 6. Composite 3D Device Assemblies
      for (const device of cur.devices) {
        const built = buildCompositeDeviceGroup(
          device,
          cur.selectedDeviceId === device.id,
          cur.wireframe
        );
        devicesGroup.add(built.group);
        if (built.rotor && device.enabled) {
          rotors.push(built.rotor);
        }
      }

      // 7. Convective Airflow Particles & Streamlines
      if (cur.vulkanConfig.airflowVectorPass) {
        const activePortals = cur.portals.filter((p) => p.openFraction >= 0.08);
        const particlesPerPortal = 14;
        const totalParticles = Math.max(1, activePortals.length) * particlesPerPortal;
        const positions = new Float32Array(totalParticles * 3);
        const origins = new Float32Array(totalParticles * 3);
        const velocities = new Float32Array(totalParticles * 3);

        let idx = 0;
        for (const portal of activePortals) {
          const room = cur.rooms.find((r) => r.id === portal.roomId);
          if (!room) continue;
          const baseX =
            portal.wall === 'north' || portal.wall === 'south'
              ? room.x + portal.offsetMeters + portal.widthMeters / 2
              : portal.wall === 'west'
                ? room.x
                : room.x + room.width;
          const baseZ =
            portal.wall === 'west' || portal.wall === 'east'
              ? room.y + portal.offsetMeters + portal.widthMeters / 2
              : portal.wall === 'north'
                ? room.y
                : room.y + room.height;

          const dirX = portal.wall === 'west' ? 1 : portal.wall === 'east' ? -1 : 0;
          const dirZ = portal.wall === 'north' ? 1 : portal.wall === 'south' ? -1 : 0;

          for (let i = 0; i < particlesPerPortal; i++) {
            const phase = i / particlesPerPortal;
            const spread = ((i % 5) - 2) * 0.14;
            const ox = baseX + (dirZ !== 0 ? spread : -dirX * 0.6);
            const oy = 0.45 + ((i % 4) * 0.25);
            const oz = baseZ + (dirX !== 0 ? spread : -dirZ * 0.6);

            origins[idx * 3] = ox;
            origins[idx * 3 + 1] = oy;
            origins[idx * 3 + 2] = oz;

            positions[idx * 3] = ox + dirX * phase * 1.8 * portal.openFraction;
            positions[idx * 3 + 1] = oy;
            positions[idx * 3 + 2] = oz + dirZ * phase * 1.8 * portal.openFraction;

            velocities[idx * 3] = dirX * (0.7 + portal.openFraction * 1.1);
            velocities[idx * 3 + 1] = 0.05;
            velocities[idx * 3 + 2] = dirZ * (0.7 + portal.openFraction * 1.1);
            idx++;
          }
        }

        if (idx > 0) {
          const ptGeo = new THREE.BufferGeometry();
          ptGeo.setAttribute('position', new THREE.BufferAttribute(positions.slice(0, idx * 3), 3));
          const ptMat = new THREE.PointsMaterial({
            color: 0x22d3ee,
            size: 0.13,
            sizeAttenuation: true,
            transparent: true,
            opacity: 0.9,
          });
          particleSystem = new THREE.Points(ptGeo, ptMat);
          particleOrigins = origins.slice(0, idx * 3);
          particleVelocities = velocities.slice(0, idx * 3);
          airflowGroup.add(particleSystem);
        }

        // 7b. Per-cell airflow arrows from the Java-computed velocity field (device-driven jets, not just portals)
        const arrowSpots: { x: number; z: number; angle: number; speed: number }[] = [];
        for (const room of cur.rooms) {
          const field = room.field;
          if (!field) continue;
          const cellW = room.width / field.cols;
          const cellD = room.height / field.rows;
          field.cells.forEach((cell, i) => {
            const speed = Math.hypot(cell.vx, cell.vz);
            if (speed < 0.1) return;
            const col = i % field.cols;
            const row = Math.floor(i / field.cols);
            arrowSpots.push({
              x: room.x + (col + 0.5) * cellW,
              z: room.y + (row + 0.5) * cellD,
              angle: Math.atan2(cell.vx, cell.vz),
              speed,
            });
          });
        }
        if (arrowSpots.length > 0) {
          const capped = arrowSpots.slice(0, 400);
          const arrowGeo = new THREE.ConeGeometry(0.045, 0.18, 8);
          const arrowMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 });
          const arrows = new THREE.InstancedMesh(arrowGeo, arrowMat, capped.length);
          const dummy = new THREE.Object3D();
          capped.forEach((spot, i) => {
            dummy.position.set(spot.x, 0.5, spot.z);
            dummy.rotation.set(Math.PI / 2, 0, -spot.angle);
            const scale = Math.min(1.4, 0.5 + spot.speed * 0.3);
            dummy.scale.set(scale, scale, scale);
            dummy.updateMatrix();
            arrows.setMatrixAt(i, dummy.matrix);
          });
          arrows.instanceMatrix.needsUpdate = true;
          airflowGroup.add(arrows);
        }
      }

      scheduleRender();
    };

    sceneSyncFnRef.current = rebuildSceneGeometry;

    themeSyncFnRef.current = () => {
      const nextTheme = latestRef.current.themeSpec;
      scene.background = null;
      scene.fog = null;
      baseGroundMat.color.setHex(nextTheme.isLight ? 0xcbd5e1 : 0x090f1d);
      baseGroundMat.opacity = nextTheme.isLight ? 0.22 : 0.18;
      hemiLight.color.set(nextTheme.threeGridPrimaryHex);
      hemiLight.groundColor.setHex(nextTheme.isLight ? 0xe2e8f0 : 0x0f172a);

      const curBounds = computeBuildingBounds(latestRef.current.rooms);
      scene.remove(gridHelper);
      disposeObjectTree(gridHelper);
      gridHelper = new THREE.GridHelper(
        32,
        32,
        new THREE.Color(nextTheme.threeGridPrimaryHex),
        new THREE.Color(nextTheme.threeGridSecondaryHex)
      );
      gridHelper.position.set(curBounds.centerX, -0.02, curBounds.centerZ);
      (gridHelper.material as THREE.Material).transparent = true;
      (gridHelper.material as THREE.Material).opacity = 0.35;
      scene.add(gridHelper);
      scheduleRender();
    };

    cameraApplyFnRef.current = (preset: ThreeCameraPreset) => {
      const b = computeBuildingBounds(latestRef.current.rooms);
      const pose = getCameraPresetPose(preset, b);
      camTargetPos = new THREE.Vector3(...pose.position);
      camTargetLook = new THREE.Vector3(...pose.target);
      scheduleRender();
    };

    rebuildSceneGeometry();

    // Pointer selection raycaster
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownXY = { x: 0, y: 0 };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownXY = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - pointerDownXY.x, ev.clientY - pointerDownXY.y);
      if (dist > 6) return; // Ignore orbit drags

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(devicesGroup.children, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData?.deviceId) {
          obj = obj.parent;
        }
        const deviceId = (obj?.userData?.deviceId as string) || null;
        setSelectedDeviceId(deviceId);
      } else {
        setSelectedDeviceId(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    controls.addEventListener('change', scheduleRender);

    // Lightweight particle/rotor animation interval only when simulation is actively running
    const animTimer = window.setInterval(() => {
      if (disposed) return;
      if (!latestRef.current.isRunning && !latestRef.current.vulkanConfig.airflowVectorPass) return;
      if (!latestRef.current.isRunning && rotors.length === 0) return;

      let dirty = false;
      if (latestRef.current.isRunning) {
        for (const r of rotors) {
          r.rotation.y += 0.25;
          r.rotation.z += 0.15;
        }
        dirty = true;
      }

      if (particleSystem && latestRef.current.isRunning) {
        const attr = particleSystem.geometry.attributes.position as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i] += particleVelocities[i] * 0.08;
          arr[i + 1] += particleVelocities[i + 1] * 0.03;
          arr[i + 2] += particleVelocities[i + 2] * 0.08;
          const traveled = Math.hypot(
            arr[i] - particleOrigins[i],
            arr[i + 2] - particleOrigins[i + 2]
          );
          if (traveled > 2.2) {
            arr[i] = particleOrigins[i];
            arr[i + 1] = particleOrigins[i + 1];
            arr[i + 2] = particleOrigins[i + 2];
          }
        }
        attr.needsUpdate = true;
        dirty = true;
      }

      if (dirty) scheduleRender();
    }, isSoftwareGl ? 250 : 60);

    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !container) return;
      const nw = Math.max(320, container.clientWidth);
      const nh = Math.max(240, container.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      composer?.setSize(nw, nh);
      scheduleRender();
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      window.clearInterval(animTimer);
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', scheduleRender);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposeObjectTree(scene);
      envRenderTarget.dispose();
      composer?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      sceneSyncFnRef.current = null;
      themeSyncFnRef.current = null;
      cameraApplyFnRef.current = null;
    };
  }, []);

  // Re-sync 3D geometry whenever simulation state or viewport controls change
  useEffect(() => {
    sceneSyncFnRef.current?.();
  }, [rooms, portals, devices, vulkanConfig, cutawayHeight, wireframe, selectedDeviceId]);

  // Re-sync Three.js scene background, fog & grid dynamically when theme changes
  useEffect(() => {
    themeSyncFnRef.current?.();
  }, [themeSpec]);

  const handleSelectPreset = (preset: ThreeCameraPreset) => {
    setCameraPreset(preset);
    cameraApplyFnRef.current?.(preset);
  };

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) || null;
  const selectedRoom = selectedDevice
    ? rooms.find((r) => r.id === selectedDevice.roomId) || null
    : null;

  const hudBg = themeSpec.isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(7, 11, 19, 0.90)';

  return (
    <div
      className="relative flex-1 min-h-[340px] overflow-hidden"
      style={{ backgroundColor: themeSpec.threeBgHex }}
    >
      {/* Isolated WebGL mount container — NO backdrop-blur layered over this canvas */}
      <div ref={mountRef} className="w-full h-full" />
      {webglError && (
        <p role="alert" className="absolute inset-x-4 top-24 rounded border bg-slate-950 p-3 text-sm text-white">
          WebGL2 is unavailable. Use the 2D physics view.
        </p>
      )}

      {/* Top-Left Compact Pipeline Telemetry Strip (solid rgba — no backdrop-filter) */}
      <div
        className={`absolute top-3 left-3 z-10 rounded-lg border px-3 py-2 text-[11px] font-mono pointer-events-none ${themeSpec.accentBorderClass} ${
          themeSpec.isLight ? 'text-slate-900' : 'text-slate-200'
        }`}
        style={{ backgroundColor: hudBg }}
      >
        <div className={`flex items-center gap-2 font-semibold ${themeSpec.accentTextClass}`}>
          <Cpu className="w-3.5 h-3.5" />
          <span>{t.physics.three.pipelineTitle}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
          <span>
            {t.physics.three.drawCalls}: {stats.drawCalls}
          </span>
          <span>
            {t.physics.three.tris}: {stats.triangles.toLocaleString()}
          </span>
          <span>
            {t.physics.three.frame}: {stats.frameTimeMs} ms
          </span>
          <span>
            {t.physics.three.meshes}: {stats.deviceMeshCount}
          </span>
          <span className="text-slate-500">
            {stats.isSoftwareGl ? t.physics.three.softwareGl : stats.rendererBackend}
          </span>
        </div>
      </div>

      {/* Top-Right Selected Device Chip (solid rgba — no backdrop-filter) */}
      {selectedDevice && (
        <div
          className={`absolute top-3 right-3 z-10 rounded-lg border border-fuchsia-400/40 px-3 py-2 text-xs max-w-xs ${
            themeSpec.isLight ? 'text-slate-900' : 'text-slate-100'
          }`}
          style={{ backgroundColor: hudBg }}
        >
          <div className="flex items-center justify-between gap-4">
            <span className="font-semibold text-fuchsia-600 dark:text-fuchsia-300">
              {selectedDevice.name}
            </span>
            <button
              type="button"
              onClick={() => setSelectedDeviceId(null)}
              className="text-[10px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              {t.physics.three.clear}
            </button>
          </div>
          <div className="mt-1 flex items-center gap-3 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
            <span>{selectedRoom?.name || selectedDevice.roomId}</span>
            <span className={themeSpec.accentTextClass}>
              {selectedDevice.readingValue} {selectedDevice.readingUnit}
            </span>
            <span>{selectedDevice.powerWatts}W</span>
          </div>
        </div>
      )}

      {/* Bottom Collapsible Control Dock (solid rgba — no backdrop-filter) */}
      <div
        className={`absolute bottom-3 left-1/2 -translate-x-1/2 z-10 rounded-xl border text-xs max-w-[95%] ${themeSpec.accentBorderClass} ${
          themeSpec.isLight ? 'text-slate-900' : 'text-slate-200'
        }`}
        style={{ backgroundColor: hudBg }}
      >
        <div className="flex items-center justify-between gap-4 px-3 py-1.5 border-b border-slate-300/70 dark:border-slate-800/80">
          <div className={`flex items-center gap-2 text-[11px] font-medium ${themeSpec.accentTextClass}`}>
            <Camera className="w-3.5 h-3.5" />
            <span>{t.physics.three.controlsTitle}</span>
          </div>
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            aria-label={t.physics.three.controlsTitle}
            className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-cyan-200 p-0.5"
          >
            {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>

        {dockOpen && (
          <div className="px-2.5 py-1.5 flex items-center gap-2.5 whitespace-nowrap overflow-x-auto">
            {/* Camera Presets */}
            <div className="flex items-center gap-0.5 bg-slate-200/80 dark:bg-slate-900/90 p-0.5 rounded-lg border border-slate-300 dark:border-slate-800 shrink-0">
              {(
                [
                  { id: 'isometric', label: t.physics.three.presets.isometric },
                  { id: 'top_down', label: t.physics.three.presets.top_down },
                  { id: 'cutaway', label: t.physics.three.presets.cutaway },
                  { id: 'interior', label: t.physics.three.presets.interior },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset.id)}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors border ${
                    cameraPreset === preset.id
                      ? themeSpec.chipActiveClass
                      : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Wall Cutaway Height */}
            <div className="flex items-center gap-1.5 shrink-0">
              <label htmlFor="three-cutaway-height" className="text-[11px] text-slate-600 dark:text-slate-400">
                {t.physics.three.cutaway}
              </label>
              <input
                id="three-cutaway-height"
                type="range"
                min="0.4"
                max="3.0"
                step="0.1"
                value={cutawayHeight}
                onChange={(e) => setCutawayHeight(Number(e.target.value))}
                className="w-16 accent-cyan-500"
              />
              <span className={`font-mono tabular-nums text-[11px] w-8 ${themeSpec.accentTextClass}`}>
                {cutawayHeight.toFixed(1)}m
              </span>
            </div>

            {/* Pipeline Layer Toggles */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onUpdateVulkan({ thermalHeatmapPass: !vulkanConfig.thermalHeatmapPass })
                }
                className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition-colors ${
                  vulkanConfig.thermalHeatmapPass
                    ? themeSpec.chipActiveClass
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>{t.physics.three.thermal}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateVulkan({ airflowVectorPass: !vulkanConfig.airflowVectorPass })
                }
                className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition-colors ${
                  vulkanConfig.airflowVectorPass
                    ? 'border-fuchsia-500/50 bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-200'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                <Wind className="w-3 h-3" />
                <span>{t.physics.three.airflow}</span>
              </button>

              <button
                type="button"
                onClick={() => setWireframe((w) => !w)}
                className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition-colors ${
                  wireframe
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>{t.physics.three.wireframe}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
