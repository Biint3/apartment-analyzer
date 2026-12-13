import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, project } from '../js/engine.js';
import { OUTLOOK, SCENARIO_FIELDS, SCENARIO_DEFAULTS, scenarioInputs, cleanScenarios, setScenarios, getScenarios, scenariosAreDefault, scenarioNote, pickOutlook, outlookChanges } from '../js/outlook.js';

test('the outlook keys are model inputs', () => {
  for (const k of OUTLOOK) assert.ok(k in DEFAULTS, k);
});

test('pessimistic and optimistic move every guess about the years ahead', () => {
  const keys = SCENARIO_FIELDS.map(([k]) => k);
  // every long-run assumption but the rent level (today's fact, not a guess) has a scenario
  assert.deepEqual([...keys].sort(), OUTLOOK.filter((k) => k !== 'rent').sort());
  for (const [k, , eff] of SCENARIO_FIELDS) {
    // pessimistic moves against buying, optimistic for it
    assert.ok(Math.sign(SCENARIO_DEFAULTS.pessimistic[k]) === -eff, k);
    assert.ok(Math.sign(SCENARIO_DEFAULTS.optimistic[k]) === eff, k);
  }
});

test('pessimistic and optimistic outlooks bracket the result', () => {
  const p = { ...DEFAULTS, saleYear: 10, horizon: 10 };
  const lo = scenarioInputs(p, 'pessimistic'), hi = scenarioInputs(p, 'optimistic');
  assert.ok(Math.abs(lo.propertyGrowth - (p.propertyGrowth - 0.02)) < 1e-12);
  assert.ok(Math.abs(lo.portfolioReturn - (p.portfolioReturn + 0.01)) < 1e-12);
  assert.ok(Math.abs(hi.rateShock - (p.rateShock - 0.01)) < 1e-12);
  assert.ok(Math.abs(hi.growthRepairs - (p.growthRepairs - 0.005)) < 1e-12);
  assert.equal(lo.rent, p.rent);
  // the old names still work
  assert.deepEqual(scenarioInputs(p, 'weaker'), lo);
  const adv = (q) => project(q).years[9].rvb.advantage;
  assert.ok(adv(lo) < adv(p) && adv(p) < adv(hi));
});

test('your own offsets: kept when valid, defaults otherwise', () => {
  const c = cleanScenarios({ pessimistic: { propertyGrowth: -0.03, rentGrowth: 'x', hack: 1 }, optimistic: { portfolioReturn: 0.5 } });
  assert.equal(c.pessimistic.propertyGrowth, -0.03);
  assert.equal(c.pessimistic.rentGrowth, SCENARIO_DEFAULTS.pessimistic.rentGrowth);
  assert.equal('hack' in c.pessimistic, false);
  assert.equal(c.optimistic.portfolioReturn, SCENARIO_DEFAULTS.optimistic.portfolioReturn); // over 10 points
  assert.deepEqual(cleanScenarios(undefined), cleanScenarios({}));
  setScenarios(c);
  assert.equal(scenariosAreDefault(), false);
  assert.equal(scenarioInputs({ ...DEFAULTS }, 'pessimistic').propertyGrowth, DEFAULTS.propertyGrowth - 0.03);
  assert.match(scenarioNote(), /price growth −3 pp/);
  setScenarios(null);
  assert.equal(scenariosAreDefault(), true);
  assert.equal(getScenarios().pessimistic.propertyGrowth, -0.02);
});

test('changes from the saved outlook', () => {
  const saved = pickOutlook(DEFAULTS);
  assert.deepEqual(outlookChanges(DEFAULTS, saved), []);
  assert.deepEqual(outlookChanges({ ...DEFAULTS, rent: DEFAULTS.rent + 500 }, saved), ['rent']);
  assert.deepEqual(outlookChanges(DEFAULTS, null), []);
});
