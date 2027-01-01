
import { expect, test } from '@playwright/test';

test('Studio signs in, edits a blueprint, runs Java, animates 3D and replays saved telemetry', async ({ page, request }, testInfo) => {
  const issues: string[] = [];
  const driverWarnings: string[] = [];
  page.on('pageerror', error => issues.push(error.message));
  page.on('console', message => {
    const text = message.text();
    if (message.type() === 'warning' && /GL Driver Message .*GPU stall due to ReadPixels/.test(text)) {
      driverWarnings.push(text);
    } else if (message.type() === 'error' || message.type() === 'warning') {
      issues.push(text);
    }
  });
  const healthResponse = await request.get('/api/health');
  expect(healthResponse.ok()).toBeTruthy();
  const health = await healthResponse.json();
  expect(health.engineVersion).toContain('SmartHomeSimulation (Java');

  await page.goto('/');
  await expect(page.locator('#auth-email')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('login.png'), animations: 'disabled' });
  if (health.setupRequired) {
    await page.getByRole('button', { name: 'Create Account', exact: true }).click();
    await page.locator('#auth-name').fill('Studio Browser QA');
    await page.locator('#auth-confirm').fill('browser-tests-only-123');
  }
  await page.locator('#auth-email').fill('browser-qa@example.test');
  await page.locator('#auth-password').fill('browser-tests-only-123');
  await page.getByRole('button', { name: health.setupRequired ? 'Create Account' : 'Sign In to Studio', exact: true }).click();

  const plan = page.getByTestId('blueprint-canvas');
  await expect(plan).toBeVisible();
  const beforeRooms = Number(await page.getByTestId('room-count').textContent());
  const beforeDevices = Number(await page.getByTestId('device-count').textContent());
  await page.getByRole('button', { name: /draw room/i }).click();
  const bounds = (await plan.boundingBox())!;
  await page.mouse.move(bounds.x + Math.min(bounds.width * .63, bounds.width - 170), bounds.y + 175);
  await page.mouse.down();
  await page.mouse.move(bounds.x + Math.min(bounds.width * .63, bounds.width - 170) + 142, bounds.y + 313, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByTestId('room-count')).toHaveText(String(beforeRooms + 1));
  await page.getByRole('button', { name: /: Robot Vacuum$/ }).click();
  await page.getByRole('button', { name: /: Smart Speaker$/ }).click();
  await page.getByRole('button', { name: /: Music System$/ }).click();
  await expect(page.getByTestId('device-count')).toHaveText(String(beforeDevices + 3));

  await page.getByTestId('nav-devices').click();
  const probe = page.getByLabel('Sensor delay: Living Thermistor T1', { exact: true });
  await expect(probe).toBeVisible();
  await probe.fill('2');
  await expect(probe).toHaveValue('2');
  // Only the music system is controlled; the speaker just outputs it, also after being offline.
  const speaker = page.getByRole('row').filter({ hasText: 'Smart Speaker' }).first();
  await expect(speaker.getByRole('button', { name: /^(Play|Pause):/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Play: .*Music System/ }).first().click();
  await expect(speaker).toContainText('Playing', { timeout: 15_000 });
  await speaker.getByRole('checkbox').uncheck();
  await expect(speaker).toContainText('Offline');
  await speaker.getByRole('checkbox').check();
  await expect(speaker).toContainText('Online');
  await expect(speaker).toContainText('Playing', { timeout: 15_000 });

  const javaResponse = page.waitForResponse(response => /\/api\/runs\/[^/]+\/step$/.test(response.url()), { timeout: 15_000 });
  await page.getByRole('button', { name: '5x', exact: true }).click();
  await page.getByTestId('toggle-run-btn').click();
  const advanced = await javaResponse;
  const result = await advanced.json();
  expect(advanced.ok(), JSON.stringify(result)).toBeTruthy();
  expect(result.run.currentSecond).toBe(5);
  expect(result.frames[0].devices.find((device: { id: string }) => device.id === 'dev-th-living').measurement).toMatchObject({
    valid: true,
  });
  await page.getByTestId('nav-physics').click();
  const viewport = page.getByTestId('threejs-canvas');
  await expect(viewport).toBeVisible();
  await expect(viewport).toHaveAttribute('data-rendered-frames', /[1-9]/);
  const rendered = Number(await viewport.getAttribute('data-rendered-frames'));
  await expect.poll(async () => Number(await viewport.getAttribute('data-rendered-frames'))).toBeGreaterThan(rendered);
  await page.getByTestId('toggle-run-btn').click();

  if (!health.vulkanDevice.includes('not recorded')) {
    const selectEngine = async (mode: 'three_js' | 'vulkan') => {
      await page.getByTestId('open-settings-btn').click();
      await page.getByTestId('render-mode-option-' + mode).click();
      await expect(page.getByTestId('render-mode-option-' + mode)).toHaveAttribute('aria-pressed', 'true');
      // Saved only: the running server keeps its engine until the application is restarted.
      await expect(page.getByTestId('render-mode-state')).toContainText('Running now: Three.js');
      await page.getByTestId('settings-close-btn').click();
    };
    await selectEngine('vulkan');
    await expect(viewport).toBeVisible();
    await selectEngine('three_js');
  }

  await page.getByRole('button', { name: 'Pipeline', exact: true }).click();
  const pipeline = page.getByRole('dialog', { name: 'Simulation pipeline' });
  await expect(pipeline.getByRole('combobox', { name: 'Controller', exact: true })).toHaveValue('proportional');
  await pipeline.getByRole('combobox', { name: 'Controller', exact: true }).selectOption('hysteresis');
  await expect(pipeline.getByRole('combobox', { name: 'Controller', exact: true })).toHaveValue('hysteresis');
  await pipeline.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Experiments', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Experiments and energy' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Saved experiment', exact: true })).toHaveValue(result.run.id);
  await expect(page.getByRole('img', { name: 'Energy over time' })).toBeVisible();
  await page.getByRole('button', { name: 'Frames from start', exact: true }).click();
  await expect(page.getByLabel(/Replay time/)).toHaveValue('0');
  await page.getByRole('button', { name: 'Show frame in 3D', exact: true }).click();
  await expect(viewport).toBeVisible();
  await expect(page.getByTestId('sim-clock')).toContainText('00:00:00');

  expect(issues, issues.join('\n')).toEqual([]);
  if (driverWarnings.length) {
    testInfo.annotations.push({ type: 'Headless GPU diagnostic', description: driverWarnings.join('\n') });
    console.info(testInfo.project.name + ': ' + driverWarnings.length + ' headless driver ReadPixels performance messages');
  }
  await page.screenshot({ path: testInfo.outputPath('viewport.png'), animations: 'disabled' });
});
