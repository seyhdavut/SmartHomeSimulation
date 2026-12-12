
import { defineConfig, devices } from '@playwright/test';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const data = join(root, '.cache', 'browser-data-' + process.pid);
const port = Number(process.env.STUDIO_BROWSER_PORT || 3218);
const baseURL = 'http://127.0.0.1:' + port;
const chromiumFlags = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

export default defineConfig({
  testDir: './browser',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  outputDir: join(root, '.cache', 'browser-results-' + port),
  use: { baseURL, viewport: { width: 1520, height: 950 }, trace: { mode: 'retain-on-failure', screenshots: false } },
  projects: [
    { name: 'Chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome', launchOptions: { args: chromiumFlags } } },
    { name: 'Edge', use: { ...devices['Desktop Edge'], channel: 'msedge', launchOptions: { args: chromiumFlags } } },
    { name: 'Firefox', use: { ...devices['Desktop Firefox'], launchOptions: {
      firefoxUserPrefs: { 'webgl.force-enabled': true },
    } } },
  ],
  webServer: {
    command: 'node --import tsx server.ts --production',
    url: baseURL + '/api/health',
    env: { STUDIO_DATA_DIR: data, STUDIO_LEGACY_DB: join(data, 'missing-legacy.db'), STUDIO_PORT: String(port), STUDIO_HOST: '127.0.0.1' },
    reuseExistingServer: false,
    timeout: 45_000,
    stdout: 'ignore', stderr: 'pipe',
  },
});
