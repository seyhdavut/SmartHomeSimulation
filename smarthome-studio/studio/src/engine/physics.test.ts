import test from 'node:test';
import assert from 'node:assert/strict';
import { runBenchmarkComparison, stepSimulation } from './physics';
import {
  SEED_BENCHMARK_SCENARIOS,
  SEED_DEVICES,
  SEED_ENVIRONMENT,
  SEED_PLUGINS,
  SEED_PORTALS,
  SEED_ROOMS,
} from '../data/seedProject';

test('stepSimulation updates temperatures, telemetry, and traces deterministically', () => {
  const output = stepSimulation({
    rooms: SEED_ROOMS,
    portals: SEED_PORTALS,
    devices: SEED_DEVICES,
    plugins: SEED_PLUGINS,
    env: SEED_ENVIRONMENT,
    tick: 6,
    simTimeSec: 180,
    dtSeconds: 30,
    integralErrors: {},
  });

  assert.equal(output.telemetry.tick, 7);
  assert.equal(output.telemetry.simTimeSec, 210);
  assert.ok(output.telemetry.totalPowerKw > 0);
  assert.equal(output.rooms.length, SEED_ROOMS.length);
  assert.equal(output.devices.length, SEED_DEVICES.length);
  assert.ok(output.traces.length >= 1);
});

test('runBenchmarkComparison produces comparative metrics for all selected algorithms', () => {
  const results = runBenchmarkComparison(
    SEED_BENCHMARK_SCENARIOS[0],
    ['plugin-pid-thermal', 'baseline-bang-bang', 'mpc-predictive'],
    SEED_ROOMS,
    SEED_PLUGINS
  );

  assert.equal(results.length, 3);
  for (const res of results) {
    assert.ok(res.totalEnergyKwh > 0);
    assert.ok(res.series.length > 10);
    assert.ok(res.avgExecTimeUs > 0);
  }
});
