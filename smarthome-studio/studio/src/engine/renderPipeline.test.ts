import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCutawayHeight,
  computeBuildingBounds,
  computeVulkanPipelineProfile,
  getCameraPresetPose,
  tempToThermalRgb,
} from './renderPipeline.ts';
import { SEED_ROOMS, SEED_VULKAN_CONFIG } from '../data/seedProject.ts';

test('tempToThermalRgb transitions smoothly from cool blue to warm crimson', () => {
  const cold = tempToThermalRgb(12);
  const mid = tempToThermalRgb(21);
  const hot = tempToThermalRgb(30);

  assert.ok(cold[2] > cold[0], '12C should be blue-dominant');
  assert.ok(mid[1] > mid[0], '21C should be green/cyan-dominant');
  assert.ok(hot[0] > hot[2], '30C should be red-dominant');
});

test('computeBuildingBounds calculates exact footprint and volume for seed rooms', () => {
  const bounds = computeBuildingBounds(SEED_ROOMS);
  assert.equal(bounds.minX, 1);
  assert.equal(bounds.minZ, 1);
  assert.equal(bounds.maxX, 13);
  assert.equal(bounds.maxZ, 13.5);
  assert.ok(bounds.totalVolumeM3 > 400);
});

test('computeVulkanPipelineProfile scales voxel count and frame budget with grid resolution', () => {
  const coarse = computeVulkanPipelineProfile(SEED_ROOMS, {
    ...SEED_VULKAN_CONFIG,
    voxelGridResolutionCm: 50,
  });
  const fine = computeVulkanPipelineProfile(SEED_ROOMS, {
    ...SEED_VULKAN_CONFIG,
    voxelGridResolutionCm: 10,
  });

  assert.equal(coarse.stages.length, 5);
  assert.ok(fine.voxelCount > coarse.voxelCount);
  assert.ok(fine.totalFrameTimeUs > coarse.totalFrameTimeUs);
  assert.notEqual(fine.commandBufferHash, coarse.commandBufferHash);
});

test('getCameraPresetPose and clampCutawayHeight return valid 3D camera coordinates', () => {
  const bounds = computeBuildingBounds(SEED_ROOMS);
  const iso = getCameraPresetPose('isometric', bounds);
  const top = getCameraPresetPose('top_down', bounds);

  assert.ok(iso.position[1] > 5);
  assert.ok(top.position[1] > iso.position[1]);
  assert.equal(clampCutawayHeight(0.1), 0.4);
  assert.equal(clampCutawayHeight(5.0), 3.1);
});
