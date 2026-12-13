import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../js/engine.js';
import { STEPS, STEP_LIMITS, stepLimits, nudge } from '../js/steps.js';

test('every step belongs to a model input', () => {
  for (const k of [...Object.keys(STEPS), ...Object.keys(STEP_LIMITS)]) assert.ok(k in DEFAULTS, k);
});

test('a step lands on a multiple of the step', () => {
  assert.equal(nudge(3.24, 0.05, 1), 3.25);
  assert.equal(nudge(3.25, 0.05, 1), 3.3);
  assert.equal(nudge(3.24, 0.05, -1), 3.2);
  assert.equal(nudge(3.6, 0.25, 1), 3.75);
  assert.equal(nudge(3.6, 0.25, -1), 3.5);
  assert.equal(nudge(3112345, 25000, 1), 3125000);
  assert.equal(nudge(3100000, 25000, -1), 3075000);
  assert.equal(nudge(0.1, 0.1, 1), 0.2); // no floating-point drift
});

test('steps stop at the limits', () => {
  assert.equal(nudge(80, 5, 1, stepLimits('maxLtv')), 80);
  assert.equal(nudge(0, 100, -1, stepLimits('repairs')), 0);
  assert.equal(nudge(0, 0.25, -1, stepLimits('propertyGrowth')), -0.25);
  assert.equal(nudge(1, 1, -1, stepLimits('saleYear')), 1);
  // lower limits are multiples of the step, so a box's own arrows count in round steps
  for (const [k, [lo]] of Object.entries(STEP_LIMITS)) if (STEPS[k]) assert.ok(Math.abs(lo / STEPS[k] - Math.round(lo / STEPS[k])) < 1e-9, k);
});
