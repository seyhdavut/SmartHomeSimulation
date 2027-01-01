import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_DEVICES, SEED_ROOMS } from '../data/seedProject';
import { DEFAULT_PIPELINE, type Pipeline } from './experiment';
import { pipelineProblems } from './pipelineProblems';

test('pipeline form problems name the rule and field', () => {
  assert.deepEqual(pipelineProblems(DEFAULT_PIPELINE, SEED_ROOMS, SEED_DEVICES, false), []);
  const broken: Pipeline = {
    ...DEFAULT_PIPELINE,
    rules: [{
      id: 'r1', priority: 10,
      when: { op: 'and', items: [{ op: 'test', source: 'room', id: SEED_ROOMS[0].id, metric: 'co2', compare: 'gt', value: NaN }] },
      actions: [{ deviceId: SEED_DEVICES[0].id }],
    }],
  };
  const problems = pipelineProblems(broken, SEED_ROOMS, SEED_DEVICES, false);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /Rule 1 · condition 1\.1: enter a comparison value/);
  assert.match(problems[1], /Rule 1 · action 1: choose at least one/);
});
