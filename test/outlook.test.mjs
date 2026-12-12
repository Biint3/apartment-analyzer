import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, project } from '../js/engine.js';
import { OUTLOOK, scenarioInputs, pickOutlook, outlookChanges } from '../js/outlook.js';

test('the outlook keys are model inputs', () => {
  for (const k of OUTLOOK) assert.ok(k in DEFAULTS, k);
});

test('weaker and stronger outlooks bracket the result', () => {
  const p = { ...DEFAULTS, saleYear: 10, horizon: 10 };
  const lo = scenarioInputs(p, 'weaker'), hi = scenarioInputs(p, 'stronger');
  assert.ok(Math.abs(lo.propertyGrowth - (p.propertyGrowth - 0.02)) < 1e-12);
  assert.ok(Math.abs(hi.rateShock - (p.rateShock - 0.01)) < 1e-12);
  assert.equal(lo.rent, p.rent);
  const adv = (q) => project(q).years[9].rvb.advantage;
  assert.ok(adv(lo) < adv(p) && adv(p) < adv(hi));
});

test('changes from the saved outlook', () => {
  const saved = pickOutlook(DEFAULTS);
  assert.deepEqual(outlookChanges(DEFAULTS, saved), []);
  assert.deepEqual(outlookChanges({ ...DEFAULTS, rent: DEFAULTS.rent + 500 }, saved), ['rent']);
  assert.deepEqual(outlookChanges(DEFAULTS, null), []);
});
