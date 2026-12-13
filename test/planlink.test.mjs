import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, REVIEW } from '../js/engine.js';
import { rateInputs } from '../js/rates.js';
import { parseBrochure } from '../js/brochure.js';
import { caseFromBrochure, caseInputs } from '../js/cases-core.js';
import { planHome, planUrl, PLAN_URL } from '../js/planlink.js';
import { PAGES } from './fixtures/brochure.mjs';

const model = { ...DEFAULTS, ...REVIEW, ...rateInputs(0.8), propertyGrowth: 0.03, sellerFees: 60000 };
const c = caseFromBrochure(parseBrochure(PAGES), 'test.pdf');
const q = caseInputs(c, model);
const today = new Date(2026, 11, 13);

test('a flat as a home of the plan', () => {
  const p = planHome(c, q, 10, today);
  assert.equal(p.v, 1);
  assert.equal(p.from, 'apartment-analyzer');
  const h = p.home;
  assert.equal(h.country, 'dk');
  assert.equal(h.price, 3000000);
  assert.equal(h.buyDate, '2027-03-01');
  assert.equal(h.sellDate, '2037-03-01');
  assert.equal(h.sell, true);
  assert.equal(h.downPct, Math.round((q.downPayment / 3000000) * 1e4) / 1e4);
  // realkredit up to 80 %, the rest above the down payment is the bank loan
  assert.ok(h.mortgagePct <= 0.8 + 1e-9);
  assert.equal(h.appreciation, 0.03);
  assert.equal(h.sellCostPct, 0.02);
  // ejerudgift less its taxes, then heating and water
  assert.equal(h.ownerCosts, Math.round(q.ejerudgift - q.propertyTaxes));
  assert.equal(h.utilities, Math.round(q.heating + q.water));
  assert.ok(h.otherClosing > 0);
  assert.ok(['fixed', 'variable'].includes(h.rateType));
  assert.ok(h.mortgageRate > 0 && h.mortgageRate < 0.2);
});

test('the prospectus taxes go over split, or as one amount with no land tax on top', () => {
  const split = planHome(c, q, 5, today).home;
  assert.equal(split.evsYear, 8000);
  assert.equal(split.grundYear, 5000);
  assert.equal(split.landShare, undefined);
  const one = planHome({ ...c, d: { ...c.d, ejerudgift: [] } }, { ...q, propertyTaxes: 600 }, 5, today).home;
  assert.equal(one.evsYear, 7200);
  assert.equal(one.grundYear, 0);
  assert.equal(one.landShare, 0);
});

test('loan choices', () => {
  const fixed = planHome(c, { ...q, fixedShare: 1 }, 5, today).home;
  assert.equal(fixed.rateType, 'fixed');
  assert.equal(fixed.mortgageRate, q.rateFixed);
  const prio = planHome(c, { ...q, fixedShare: 0, variableType: 'PRIO', rateShock: 0.01 }, 5, today).home;
  assert.equal(prio.resetYears, 1);
  assert.equal(prio.bidrag, 0);
  assert.equal(prio.rateLater, Math.round((q.ciborRate + q.prioMargin + 0.01) * 1e4) / 1e4);
  const f5 = planHome(c, { ...q, fixedShare: 0, variableType: 'F5' }, 5, today).home;
  assert.equal(f5.resetYears, 5);
});

test('the link round-trips, Danish letters included', () => {
  const p = planHome({ ...c, f: { ...c.f, address: 'Prøvevej 12, 2. tv.' } }, q, 5, today);
  const url = planUrl(p);
  assert.ok(url.startsWith(PLAN_URL + '#home='));
  const data = url.split('#home=')[1];
  assert.match(data, /^[A-Za-z0-9_-]+$/);
  const back = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  assert.deepEqual(back, p);
  assert.equal(back.home.name, 'Prøvevej 12, 2. tv');
});
