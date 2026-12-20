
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
  await expect(page.getByTestId('device-count')).toHaveText(String(beforeDevices + 2));

  await page.getByTestId('nav-devices').click();
  const probe = page.getByLabel('Sensor delay: Living Thermistor T1', { exact: true });
  await expect(probe).toBeVisible();
  await probe.fill('2');
  await expect(probe).toHaveValue('2');
  const speaker = page.getByRole('combobox', { name: 'Audio device', exact: true });
  const firstSpeaker = speaker.locator('option').nth(1);
  await speaker.selectOption((await firstSpeaker.getAttribute('value'))!);
  const tracks = page.getByRole('combobox', { name: 'Track', exact: true });
  const track = tracks.locator('option', { hasText: 'studio-chime.wav' });
  await tracks.selectOption((await track.getAttribute('value'))!);
  const play = page.getByRole('button', { name: 'Play music', exact: true });
  await expect(play).toBeEnabled();
  const audio = page.locator('audio');
  await audio.evaluate(node => node.addEventListener('play', () => { node.dataset.played = 'yes'; }, { once: true }));
  await play.click();
  await expect(audio).toHaveAttribute('data-played', 'yes');
  await page.getByLabel('Volume', { exact: true }).fill('0.3');
  await expect.poll(() => audio.evaluate(node => (node as HTMLAudioElement).volume)).toBeCloseTo(.3);

  const javaResponse = page.waitForResponse(response => /\/api\/runs\/[^/]+\/step$/.test(response.url()), { timeout: 15_000 });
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
    await page.getByRole('tab', { name: /Java Vulkan Pipeline/ }).click();
    await page.getByRole('button', { name: 'Check Vulkan test', exact: true }).click();
    await expect(page.getByText(/ERROR 0/)).toBeVisible();
    await page.getByRole('button', { name: 'Render native Vulkan frame', exact: true }).click();
    await expect(page.getByRole('img', { name: 'Room rendered by the Java Vulkan engine' })).toBeVisible();
  }

  await page.getByRole('button', { name: 'Experiments', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Experiments and energy' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Saved experiment', exact: true })).toHaveValue(result.run.id);
  await expect(page.getByRole('img', { name: 'Energy over time' })).toBeVisible();
  await page.getByRole('button', { name: 'Frames from start', exact: true }).click();
  await expect(page.getByLabel(/Replay time/)).toHaveValue('0');
  await page.getByRole('button', { name: 'Show frame in 3D', exact: true }).click();
  await expect(viewport).toBeVisible();
  await expect(page.getByTestId('sim-tick')).toContainText('0');

  expect(issues, issues.join('\n')).toEqual([]);
  if (driverWarnings.length) {
    testInfo.annotations.push({ type: 'Headless GPU diagnostic', description: driverWarnings.join('\n') });
    console.info(testInfo.project.name + ': ' + driverWarnings.length + ' headless driver ReadPixels performance messages');
  }
  await page.screenshot({ path: testInfo.outputPath('viewport.png'), animations: 'disabled' });
});
