import {
  Room,
  ThreeCameraPreset,
  VulkanPipelineProfile,
  VulkanPipelineStage,
  VulkanRenderConfig,
} from '../types/studio';

export interface BuildingBounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  centerX: number;
  centerZ: number;
  spanX: number;
  spanZ: number;
  maxCeiling: number;
  totalVolumeM3: number;
}

/**
 * Maps room temperature (12C..30C) to calibrated normalized RGB [0..1]
 * matching the studio thermal ramp (deep cobalt -> cyan/emerald -> warm amber-crimson).
 */
export function tempToThermalRgb(tempC: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, (tempC - 12) / 18));
  if (t < 0.5) {
    const k = t * 2;
    const r = (28 + k * (16 - 28)) / 255;
    const g = (78 + k * (168 - 78)) / 255;
    const b = (182 + k * (152 - 182)) / 255;
    return [r, g, b];
  }
  const k = (t - 0.5) * 2;
  const r = (16 + k * (232 - 16)) / 255;
  const g = (168 + k * (72 - 168)) / 255;
  const b = (152 + k * (44 - 152)) / 255;
  return [r, g, b];
}

export function clampCutawayHeight(heightMeters: number): number {
  return Math.max(0.4, Math.min(3.1, Math.round(heightMeters * 100) / 100));
}

export function computeBuildingBounds(rooms: Room[]): BuildingBounds {
  if (rooms.length === 0) {
    return {
      minX: 0,
      minZ: 0,
      maxX: 14,
      maxZ: 14,
      centerX: 7,
      centerZ: 7,
      spanX: 14,
      spanZ: 14,
      maxCeiling: 2.9,
      totalVolumeM3: 0,
    };
  }

  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  let maxCeiling = 2.7;
  let totalVolumeM3 = 0;

  for (const r of rooms) {
    minX = Math.min(minX, r.x);
    minZ = Math.min(minZ, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxZ = Math.max(maxZ, r.y + r.height);
    maxCeiling = Math.max(maxCeiling, r.ceilingHeight);
    totalVolumeM3 += r.width * r.height * r.ceilingHeight;
  }

  const spanX = Math.max(4, maxX - minX);
  const spanZ = Math.max(4, maxZ - minZ);
  return {
    minX,
    minZ,
    maxX,
    maxZ,
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    spanX,
    spanZ,
    maxCeiling,
    totalVolumeM3: Math.round(totalVolumeM3 * 10) / 10,
  };
}

export function getCameraPresetPose(
  preset: ThreeCameraPreset,
  bounds: BuildingBounds
): { position: [number, number, number]; target: [number, number, number] } {
  const maxSpan = Math.max(bounds.spanX, bounds.spanZ);
  const cx = bounds.centerX;
  const cz = bounds.centerZ;

  switch (preset) {
    case 'top_down':
      return {
        position: [cx, maxSpan * 1.45, cz + 0.01],
        target: [cx, 0, cz],
      };
    case 'interior':
      return {
        position: [bounds.minX + 1.4, 2.0, bounds.maxZ - 1.2],
        target: [cx + 1.2, 1.0, cz - 1.0],
      };
    case 'cutaway':
      return {
        position: [cx + maxSpan * 0.85, maxSpan * 0.58, cz + maxSpan * 0.92],
        target: [cx, 0.85, cz],
      };
    case 'isometric':
    default:
      return {
        position: [cx + maxSpan * 0.95, maxSpan * 0.85, cz + maxSpan * 0.98],
        target: [cx, 0.6, cz],
      };
  }
}

export function parseResolutionExtent(resolution: VulkanRenderConfig['resolution']): {
  width: number;
  height: number;
} {
  const [w, h] = resolution.split('x').map((n) => Number(n));
  return { width: w || 1920, height: h || 1080 };
}

export function computeVulkanPipelineProfile(
  rooms: Room[],
  config: VulkanRenderConfig
): VulkanPipelineProfile {
  const bounds = computeBuildingBounds(rooms);
  const extent = parseResolutionExtent(config.resolution);
  const voxelMeters = config.voxelGridResolutionCm / 100;
  const voxelX = Math.max(8, Math.ceil((bounds.spanX + 2) / voxelMeters));
  const voxelY = Math.max(4, Math.ceil((bounds.maxCeiling + 0.5) / voxelMeters));
  const voxelZ = Math.max(8, Math.ceil((bounds.spanZ + 2) / voxelMeters));
  const voxelCount = voxelX * voxelY * voxelZ;

  const pixelCount = extent.width * extent.height;
  const formatBpp = config.colorFormat === 'VK_FORMAT_R16G16B16A16_SFLOAT' ? 8 : 4;
  const resScale = pixelCount / (1920 * 1080);
  const voxelScale = voxelCount / 64000;
  const asyncFactor = config.asyncComputeQueue ? 0.82 : 1.0;

  const stage1Us = Math.round(95 + rooms.length * 14);
  const stage2Us = config.thermalHeatmapPass
    ? Math.round((420 + voxelScale * 185) * asyncFactor)
    : 0;
  const stage3Us = config.airflowVectorPass
    ? Math.round((310 + voxelScale * 140) * asyncFactor)
    : 0;
  const stage4Us = Math.round(
    (config.co2DispersionPass ? 640 : 410) *
      resScale *
      (config.wallOcclusionCulling ? 0.78 : 1.15)
  );
  const stage5Us = Math.round(180 * resScale * (formatBpp === 8 ? 1.2 : 1.0));

  const stages: VulkanPipelineStage[] = [
    {
      id: 'vk-stage-scene-ubo',
      order: 1,
      name: 'Scene & Room UBO Sync',
      queueFamily: 'TRANSFER',
      vulkanEntry: 'vkCmdCopyBuffer2 + MemoryBarrier2',
      shaderFile: 'ZoneStatePacker.java (LWJGL ByteBuffer)',
      workgroupSize: `${rooms.length} zones · 128B aligned`,
      execTimeUs: stage1Us,
      vramMb: Math.round((rooms.length * 0.15 + 4.2) * 10) / 10,
      enabled: true,
      descriptorSets: [
        'set=0, binding=0: UniformBuffer<EnvironmentState>',
        'set=0, binding=1: StorageBuffer<RoomThermalGpu[]>',
      ],
      description:
        'Packs Java 21 simulation room state, portal aperture fractions, and device power flux into host-visible staging memory.',
      glslSnippet: `// LWJGL 3.3 -> Vulkan 1.4.363.1 Host-Coherent SSBO Struct
struct RoomThermalGpu {
    vec4 boundsMinMaxXZ; // (x0, z0, x1, z1) meters
    float currentTempC;
    float targetTempC;
    float co2Ppm;
    float airflowAch;
};`,
    },
    {
      id: 'vk-stage-thermal-compute',
      order: 2,
      name: 'Voxel Thermal Diffusion',
      queueFamily: 'COMPUTE',
      vulkanEntry: 'vkCmdDispatch (SPIR-V 1.6)',
      shaderFile: 'thermal_field.comp.spv',
      workgroupSize: `8×4×8 (${voxelX}×${voxelY}×${voxelZ} grid)`,
      execTimeUs: stage2Us,
      vramMb: Math.round(((voxelCount * 16) / (1024 * 1024)) * 10) / 10,
      enabled: config.thermalHeatmapPass,
      descriptorSets: [
        'set=1, binding=0: image3D rgba16f uThermalFieldOut',
        'set=1, binding=1: readonly StorageBuffer<RoomThermalGpu[]>',
      ],
      description:
        'Evaluates 3D finite-difference heat conduction and radiant floor boundary flux across the building voxel volume.',
      glslSnippet: `#version 460
layout(local_size_x = 8, local_size_y = 4, local_size_z = 8) in;
layout(rgba16f, set = 1, binding = 0) uniform image3D uThermalField;

void main() {
    ivec3 gid = ivec3(gl_GlobalInvocationID);
    float neighborAvg = sampleSixNeighbors(gid);
    float nextTemp = mix(imageLoad(uThermalField, gid).r, neighborAvg, 0.18);
    imageStore(uThermalField, gid, vec4(nextTemp, 0.0, 0.0, 1.0));
}`,
    },
    {
      id: 'vk-stage-airflow-cfd',
      order: 3,
      name: 'Convective Airflow CFD',
      queueFamily: 'COMPUTE',
      vulkanEntry: 'vkCmdDispatchIndirect',
      shaderFile: 'airflow_advect.comp.spv',
      workgroupSize: `8×8×4 (${config.asyncComputeQueue ? 'Async Queue' : 'Main Queue'})`,
      execTimeUs: stage3Us,
      vramMb: Math.round(((voxelCount * 16) / (1024 * 1024)) * 10) / 10,
      enabled: config.airflowVectorPass,
      descriptorSets: [
        'set=2, binding=0: image3D rgba16f uVelocityField',
        'set=2, binding=1: StorageBuffer<PortalVector[]>',
      ],
      description:
        'Solves semi-Lagrangian portal pressure advection and buoyancy plumes for exhaust fans, vents, and open doors.',
      glslSnippet: `#version 460
layout(local_size_x = 8, local_size_y = 8, local_size_z = 4) in;
layout(rgba16f, set = 2, binding = 0) uniform image3D uVelocity;

void main() {
    ivec3 cell = ivec3(gl_GlobalInvocationID);
    vec3 vel = advectPortalStreamline(cell, uPushConstants.dtSeconds);
    imageStore(uVelocity, cell, vec4(vel, length(vel)));
}`,
    },
    {
      id: 'vk-stage-raymarch',
      order: 4,
      name: 'Occlusion & Volumetric Pass',
      queueFamily: 'GRAPHICS',
      vulkanEntry: 'vkCmdBeginRendering (Dynamic Rendering)',
      shaderFile: 'voxel_raymarch.frag.spv',
      workgroupSize: `${extent.width}×${extent.height} · ${config.wallOcclusionCulling ? 'Hi-Z Culled' : 'Full Frustum'}`,
      execTimeUs: stage4Us,
      vramMb: Math.round(((pixelCount * formatBpp * 2) / (1024 * 1024)) * 10) / 10,
      enabled: true,
      descriptorSets: [
        'set=3, binding=0: sampler3D uThermalField',
        'set=3, binding=1: sampler3D uCo2Density',
        'set=3, binding=2: sampler2D uDepthPyramid',
      ],
      description:
        'Raymarches thermal iso-volumes and CO2 dispersion clouds against hardware depth/wall occlusion bounds.',
      glslSnippet: `#version 460
layout(location = 0) out vec4 outHdrColor;
void main() {
    vec3 radiance = raymarchThermalAndCo2(vRayOrigin, vRayDir, uOcclusionCull);
    outHdrColor = vec4(radiance, 1.0);
}`,
    },
    {
      id: 'vk-stage-tonemap',
      order: 5,
      name: 'ACES HDR & Swapchain Present',
      queueFamily: 'GRAPHICS',
      vulkanEntry: `vkQueuePresentKHR (${config.presentMode})`,
      shaderFile: 'aces_present.frag.spv',
      workgroupSize: `${config.colorFormat.replace('VK_FORMAT_', '')}`,
      execTimeUs: stage5Us,
      vramMb: Math.round(((pixelCount * formatBpp) / (1024 * 1024)) * 10) / 10,
      enabled: true,
      descriptorSets: [
        'set=4, binding=0: sampler2D uHdrResolve',
        'PushConstant: float exposure = 1.05',
      ],
      description:
        'Applies ACES Filmic tone mapping and presents via LWJGL GLFW/offscreen Vulkan swapchain.',
      glslSnippet: `#version 460
vec3 acesFilmic(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}`,
    },
  ];

  const totalFrameTimeUs = stages.reduce((sum, s) => sum + (s.enabled ? s.execTimeUs : 0), 0);
  const vramEstimateMb =
    Math.round(stages.reduce((sum, s) => sum + (s.enabled ? s.vramMb : 0), 0) * 10) / 10;
  const computeThroughputGflops = Math.round(
    ((voxelCount * (config.thermalHeatmapPass ? 28 : 4) * (config.airflowVectorPass ? 1.8 : 1)) /
      Math.max(1, totalFrameTimeUs)) *
      10
  ) / 10;

  // Deterministic lightweight hash reflecting current pipeline configuration
  const seedStr = `${config.resolution}|${config.voxelGridResolutionCm}|${config.presentMode}|${config.colorFormat}|${config.thermalHeatmapPass}|${config.airflowVectorPass}|${config.co2DispersionPass}|${config.wallOcclusionCulling}|${config.asyncComputeQueue}`;
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const commandBufferHash = `0x${(hash >>> 0).toString(16).padStart(8, '0').toUpperCase()}`;

  return {
    stages,
    totalFrameTimeUs,
    vramEstimateMb,
    voxelCount,
    swapchainExtent: extent,
    computeThroughputGflops,
    commandBufferHash,
  };
}
