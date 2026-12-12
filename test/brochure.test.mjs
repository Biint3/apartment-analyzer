import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBrochure, groupLines, dkNum } from '../js/brochure.js';
import { PAGES } from './fixtures/brochure.mjs';

test('Danish number format', () => {
  assert.equal(dkNum('3.125.000'), 3125000);
  assert.equal(dkNum('12.345,67'), 12345.67);
  assert.equal(dkNum('93,84'), 93.84);
});

test('text items become lines of column segments', () => {
  const items = [
    { x: 20, y: 700, w: 60, h: 9, s: 'Grundskyld' },
    { x: 250, y: 700.4, w: 20, h: 9, s: 'kr.' },
    { x: 272.5, y: 700.4, w: 40, h: 9, s: '4.634,88' }, // a word space after "kr." -> same segment
    { x: 20, y: 688, w: 80, h: 9, s: 'Fællesudgifter' },
  ];
  const { lines } = groupLines(items, 600);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0].segs.map((s) => s.text), ['Grundskyld', 'kr. 4.634,88']);
  assert.ok(Math.abs(lines[0].segs[1].x - 250 / 600) < 1e-9);
});

test('standard brochure fields', () => {
  const d = parseBrochure(PAGES);
  assert.equal(d.address, 'Prøvevej 12, 3. th.');
  assert.equal(d.postcode, '2720');
  assert.equal(d.city, 'Vanløse');
  assert.equal(d.caseNo, 'TEST-0001');
  assert.equal(d.price, 3000000);
  assert.equal(d.ejerudgiftMonthly, 3000);
  assert.equal(d.areaBBR, 65);
  assert.equal(d.areaTinglyst, 62);
  assert.equal(d.built, 1932);
  assert.equal(d.energy, 'E');
  assert.equal(d.propertyValue, 2000000);
  assert.equal(d.heatingYear, 6000);
  assert.equal(d.security, 20000);
  assert.equal(d.stdDownPayment, 150000);
  assert.equal(d.stdNet, 13000);
});

test('ejerudgift and cash-at-purchase columns are kept apart', () => {
  const d = parseBrochure(PAGES);
  assert.deepEqual(d.ejerudgift.map((i) => i.amount), [8000, 5000, 18000, 5000]);
  assert.equal(d.ejerudgiftTotal, 36000);
  assert.deepEqual(d.kontantbehov.map((i) => i.label), ['Ejerskiftegebyr til administrator', 'Advokat/køberrådgiver, anslået', 'Andel af tinglysningsafgift vedr. skøde']);
  assert.equal(d.kontantbehovTotal, 3034350);
});

test('debt outside the price, levies and other matters', () => {
  const d = parseBrochure(PAGES);
  assert.deepEqual(d.debtOutside.items, [{ label: 'Fælleslån 1, Facade', amount: 60000 }]);
  assert.equal(d.debtOutside.total, 60000);
  assert.deepEqual(d.upcoming, [{ text: 'Lejlighedens andel forventes at udgøre kr. 30.000,00.', amount: 30000 }]);
  assert.equal(d.rental, 'Udlejning kræver bestyrelsens godkendelse.');
  assert.equal(d.pets, 'Kat tilladt.');
  assert.equal(d.preservation, 4); // sentence wraps in the right column beside other text
});

test('a page without brochure text gives no price or address', () => {
  const d = parseBrochure([{ lines: [{ segs: [{ x: 0.1, text: 'Velkommen til fremvisning' }] }] }]);
  assert.equal(d.price ?? null, null);
  assert.equal(d.address ?? null, null);
});

test('reads the seller\'s mortgages for the deed-tax reduction', async () => {
  const { parseBrochure } = await import('../js/brochure.js');
  const { PAGES } = await import('./fixtures/brochure.mjs');
  const d = parseBrochure(PAGES);
  assert.equal(d.pledgeReuse, 1150000);
  assert.deepEqual(d.pledgeReuseItems, [900000, 250000]);
  const none = parseBrochure([{ lines: [{ segs: [{ x: 0.5, text: 'Sælgers pant til brug for tinglysningsafgiftsreduktion:' }] }, { segs: [{ x: 0.03, text: 'Der er ikke tinglyst pant i ejendommen til brug for tinglysningsafgiftsreduktion.' }] }] }]);
  assert.equal(none.pledgeReuse, 0);
});
