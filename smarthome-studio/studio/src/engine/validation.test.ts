import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampDeviceToRoom,
  clampPluginParam,
  computeRoomArea,
  findContainingRoom,
  formatSimTime,
  roomsOverlap,
  validateJavaPluginSource,
  validateSignInInput,
  validateSignUpInput,
} from './validation';
import { SEED_ROOMS } from '../data/seedProject';

test('sign-in validation rejects empty and malformed inputs', () => {
  const empty = validateSignInInput('', '');
  assert.equal(empty.valid, false);
  assert.ok(empty.errors.email);
  assert.ok(empty.errors.password);

  const badEmail = validateSignInInput('not-an-email', 'secret123');
  assert.equal(badEmail.valid, false);
  assert.ok(badEmail.errors.email);

  const shortPass = validateSignInInput('dev@simstudio.io', '123');
  assert.equal(shortPass.valid, false);
  assert.ok(shortPass.errors.password);

  const ok = validateSignInInput('dev@simstudio.io', 'secret123');
  assert.equal(ok.valid, true);
});

test('sign-up validation checks name and matching passwords', () => {
  const mismatch = validateSignUpInput('Ada Lovelace', 'ada@sim.io', 'abcdef', 'abcdeg');
  assert.equal(mismatch.valid, false);
  assert.ok(mismatch.errors.confirmPassword);

  const ok = validateSignUpInput('Ada Lovelace', 'ada@sim.io', 'abcdef', 'abcdef');
  assert.equal(ok.valid, true);
});

test('room geometry and device clamping work accurately', () => {
  assert.equal(computeRoomArea({ width: 7, height: 5.5 }), 38.5);
  assert.equal(
    roomsOverlap({ x: 1, y: 1, width: 4, height: 4 }, { x: 5, y: 1, width: 4, height: 4 }),
    false
  );
  assert.equal(
    roomsOverlap({ x: 1, y: 1, width: 4, height: 4 }, { x: 3, y: 2, width: 4, height: 4 }),
    true
  );

  const clamped = clampDeviceToRoom(-5, 99, { x: 1, y: 1, width: 7, height: 5.5 }, 0.35);
  assert.equal(clamped.x, 1.35);
  assert.equal(clamped.y, 6.15);

  const found = findContainingRoom(4.5, 3.6, SEED_ROOMS);
  assert.equal(found?.id, 'room-living');
});

test('Java plugin validator catches missing onTick and unbalanced braces', () => {
  const missingHook = validateJavaPluginSource('public class Foo {}', 'Foo');
  assert.equal(missingHook.valid, false);

  const unbalanced = validateJavaPluginSource('public class Foo { void onTick() {}', 'Foo');
  assert.equal(unbalanced.valid, false);

  const valid = validateJavaPluginSource(
    'public class Foo { public void onTick(SimulationContext ctx) {} }',
    'Foo'
  );
  assert.equal(valid.valid, true);
});

test('plugin parameter clamping and time formatting', () => {
  const clamped = clampPluginParam(
    { key: 'kp', label: 'Kp', value: 1.8, min: 0.2, max: 5.0, step: 0.1, unit: '' },
    9.4
  );
  assert.equal(clamped, 5);
  assert.equal(formatSimTime(3665), '01:01:05');
});
