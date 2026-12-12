import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, project } from '../js/engine.js';
import { parseBrochure } from '../js/brochure.js';
import { caseFromBrochure, caseInputs, analyzeCase, ejerudgiftSplit, postcodeCentre, streetPart, validCases } from '../js/cases-core.js';
import { PAGES } from './fixtures/brochure.mjs';

const model = { ...DEFAULTS };
const c = caseFromBrochure(parseBrochure(PAGES), 'test.pdf');

test('a case takes the editable fields from the brochure', () => {
  assert.equal(c.f.price, 3000000);
  assert.equal(c.f.ejerudgiftYear, 36000);
  assert.equal(c.f.area, 65);
  assert.equal(c.f.debtOutside, 60000);
  assert.equal(c.f.upfrontExtra, 30000); // the announced levy
  assert.equal(c.status, 'new');
  assert.ok(validCases([c]));
});

test('model inputs for a case', () => {
  const q = caseInputs(c, model);
  assert.equal(q.price, 3000000);
  assert.equal(q.ejerudgift, 3000);
  assert.equal(q.heating, 500);
  assert.equal(q.water, model.water); // not in the brochure: the model's value
  assert.equal(q.lawyerFee, 12000); // the brochure's buyer-adviser estimate replaces the model's
  assert.equal(q.otherCosts, model.otherCosts + 2500); // ejerskiftegebyr; deed tax is priced by the model
  assert.equal(q.oneOffDebt, 30000);
  assert.equal(q.downPayment, model.downPayment);
  assert.equal(caseInputs({ ...c, f: { ...c.f, price: 10_000_000 } }, model).downPayment, 500000); // legal 5 %
  assert.equal(caseInputs({ ...c, f: { ...c.f, rent: 12000 } }, model).rent, 12000);
});

test('analysis matches the engine run on the same inputs', () => {
  const a = analyzeCase(c, model, 10);
  const res = project(caseInputs(c, model));
  assert.ok(a.ok);
  assert.equal(a.advantage, res.years[9].rvb.advantage);
  assert.equal(analyzeCase(c, { ...model, horizon: 30, saleYear: 20 }).advantage, project({ ...caseInputs(c, model), horizon: 30 }).years[19].rvb.advantage); // follows "Sell at the end of year"
  assert.equal(analyzeCase(c, { ...model, horizon: 15, saleYear: 20 }).atYear, 15); // capped at "Years to project"
  assert.equal(caseInputs(c, model).propertyTaxes, 13000 / 12); // the brochure's ejendomsværdiskat + grundskyld
  assert.equal(a.cash, res.financing.upfront);
  assert.equal(a.breakEven, res.breakEven);
  assert.ok(Math.abs(a.perM2 - 3000000 / 65) < 1e-9);
  assert.equal(a.priceToValuation, 1.5);
  assert.equal(a.effectivePrice, 3060000);
});

test('flags point at what to check', () => {
  const text = analyzeCase(c, model).flags.map(([, t]) => t).join('\n');
  assert.match(text, /30\.000,00/); // announced levy
  assert.match(text, /Energy label E/);
  assert.match(text, /bevaringsværdi 4/);
  assert.match(text, /restricted/); // renting out needs board approval
  const none = analyzeCase(caseFromBrochure({}), model);
  assert.equal(none.ok, false);
  assert.equal(none.flags[0][0], 'serious');
});

test('ejerudgift split', () => {
  assert.deepEqual(ejerudgiftSplit([
    { label: 'Ejendomsværdiskat 2026', amount: 10 }, { label: 'Grundskyld', amount: 5 },
    { label: 'Fællesudgifter', amount: 20 }, { label: 'Fælleslån altanlån', amount: 7 },
    { label: 'Adm. bidrag fælleslån', amount: 1 }, { label: 'Rottebekæmpelse', amount: 1 },
  ]), { taxes: 15, common: 20, loans: 8, other: 1 });
});

test('addresses and postcodes', () => {
  assert.equal(streetPart('Prøvevej 12A, st. th.'), 'Prøvevej 12A');
  assert.deepEqual(postcodeCentre('2720'), [55.68804, 12.48473]);
  assert.ok(postcodeCentre('1452')); // København K range
  assert.equal(postcodeCentre('8000'), null);
});

test('distances between places', async () => {
  const { haversine, routeKey, directionsUrl } = await import('../js/cases-core.js');
  const norreport = { lat: 55.6833, lng: 12.5713 }, vanlose = { lat: 55.6874, lng: 12.4914 };
  const d = haversine(norreport, vanlose);
  assert.ok(d > 4.9 && d < 5.2, `about 5 km, got ${d}`);
  assert.equal(haversine(norreport, norreport), 0);
  assert.equal(routeKey(norreport, vanlose), '55.68330,12.57130,55.68740,12.49140');
  assert.match(directionsUrl(norreport, vanlose, 'bicycling'), /origin=55\.683300,12\.571300&destination=55\.687400,12\.491400&travelmode=bicycling$/);
});
