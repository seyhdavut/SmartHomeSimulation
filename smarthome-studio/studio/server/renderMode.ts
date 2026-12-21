
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type RenderMode = 'three_js' | 'vulkan';

export function readRenderMode(file: string): RenderMode {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed.mode === 'vulkan' ? 'vulkan' : 'three_js';
  } catch {
    return 'three_js';
  }
}

export function writeRenderMode(file: string, mode: RenderMode): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ mode }) + '\n');
}
