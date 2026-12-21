import test from 'node:test';
import assert from 'node:assert/strict';
import { fitScore, guessFeatures, featureOf, addressFloor, flatFloor, floorName } from '../js/fit.js';
import { listingQuery, mergeListing, listingSummary, listingFlag, listingDue } from '../js/listing.js';
import { viewingRooms, viewingScore, viewingText } from '../js/viewing.js';
import { matchCase, listingFacts } from '../worker/listing.js';
import { cleanReview } from '../js/review.js';

// made-up flats only
const flat = (f = {}, more = {}) => ({ id: 'x', status: 'new', f: { address: 'Prøvevej 12, 3. th.', postcode: '2400', price: 3000000, area: 72, rooms: 3, energy: 'C', ...f }, d: {}, ...more });

test('the floor is read from the address', () => {
  assert.equal(addressFloor('Prøvevej 12, 3. th.'), 3);
  assert.equal(addressFloor('Prøvevej 12, st. tv.'), 0);
  assert.equal(addressFloor('Prøvevej 12, stuen'), 0);
  assert.equal(addressFloor('Prøvevej 12, kl.'), -1);
  assert.equal(addressFloor('Prøvevej 12'), null);
  assert.equal(flatFloor(flat({}, { d: { floor: 2 } })), 2);
  assert.equal(floorName(1), '1st floor');
  assert.equal(floorName(12), '12th floor');
  assert.equal(floorName(0), 'ground floor');
});

test('the fit score weighs what matters, counts unknowns half and flags broken musts', () => {
  const c = flat();
  const a = { ok: true, cash: 500000, monthlyNet: 16000, advantage: 100000 };
  const rules = { rooms: { w: 3, v: 3 }, area: { w: 2, v: 80 }, 'f-balcony': { w: 1 }, monthly: { w: 0, v: 1 } };
  const f = fitScore(c, rules, { a });
  // rooms met (3), area missed (0 of 2), balcony unknown (0.5 of 1): 3.5 / 6
  assert.equal(f.score, Math.round((3.5 / 6) * 100));
  assert.deepEqual(f.broken, []);
  assert.equal(f.open.length, 1);
  const g = fitScore(flat({ rooms: 2 }), rules, { a });
  assert.deepEqual(g.broken, ['Rooms, at least']);
  assert.equal(fitScore(c, {}, { a }).score, null);
});

test('a lift is only needed above the floor you set, and trips use the place times', () => {
  const rules = { liftAbove: { w: 3, v: 2 }, 'pl-w': { w: 2, v: 20 } };
  const high = flat({}, { feat: { lift: false } });
  const r = fitScore(high, rules, { a: {}, trip: () => 25 * 60 });
  assert.deepEqual(r.broken, ['A lift above floor']);
  assert.equal(r.rows.find((x) => x.id === 'pl-w').ok, false);
  const low = flat({ address: 'Prøvevej 12, 1. th.' });
  assert.equal(fitScore(low, rules, { a: {}, trip: () => 600 }).score, 100);
});

test('features come from you, then the sheet, then the brochure', () => {
  const c = flat({}, { d: { otherText: 'Ejendommen har elevator. Til lejligheden hører et kælderrum.', pets: 'Hund og kat er ikke tilladt.' } });
  const g = guessFeatures(c, { rooms: [{ name: 'Altan', type: 'deck', area: 4 }] });
  assert.equal(g.lift, true);
  assert.equal(g.storage, true);
  assert.equal(g.balcony, true);
  assert.equal(g.pets, false);
  assert.equal(guessFeatures(flat({}, { d: { otherText: 'Der er ingen elevator i opgangen.' } })).lift, false);
  assert.deepEqual(featureOf({ ...c, review: { features: { lift: false } } }, 'lift', g), { v: false, from: 'sheet' });
  assert.deepEqual(featureOf({ ...c, feat: { lift: true }, review: { features: { lift: false } } }, 'lift', g), { v: true, from: 'you' });
  assert.equal(guessFeatures(flat({}, { d: { pets: 'Husdyr er tilladt efter ansøgning.' } })).pets, true);
});

test('the information sheet keeps known features only', () => {
  const r = cleanReview({ v: 1, summary: 'x', features: { balcony: true, lift: 'yes', sauna: true } });
  assert.deepEqual(r.features, { balcony: true });
});

test('the listing query splits the address', () => {
  assert.deepEqual(listingQuery(flat()), { street: 'Prøvevej', number: '12', floor: '3', door: 'th', postcode: '2400' });
  assert.deepEqual(listingQuery(flat({ address: 'Testgade 3B, st.' })), { street: 'Testgade', number: '3B', floor: 'st', door: '', postcode: '2400' });
  assert.equal(listingQuery(flat({ postcode: '' })), null);
});

test('the Worker finds the flat among the listings and reads its history', () => {
  const cases = [
    { caseID: 'a', priceCash: 2500000, address: { roadName: 'Prøvevej', houseNumber: '12', floor: '2', door: 'th', zipCode: 2400 } },
    { caseID: 'b', priceCash: 2900000, daysOnMarket: 120, priceChangePercentage: -6.5, address: { roadName: 'Prøvevej', houseNumber: '12', floor: '3', door: 'th', zipCode: 2400, slug: 'proevevej-12-3-th-2400' } },
  ];
  const hit = matchCase(cases, { street: 'Prøvevej', number: '12', floor: '3', door: 'th' });
  assert.equal(hit.caseID, 'b');
  assert.equal(matchCase(cases, { street: 'Prøvevej', number: '12', floor: '', door: '' }), null); // two flats: can't tell
  const facts = listingFacts(hit, [{ date: '2026-08-01T00:00:00Z', priceCash: 3100000 }, { date: '2026-10-01', priceCash: 2900000 }]);
  assert.equal(facts.days, 120);
  assert.equal(facts.changes.length, 2);
  assert.equal(facts.url, 'https://www.boligsiden.dk/adresse/proevevej-12-3-th-2400');
});

test('the listing record keeps the prices seen and reports cuts', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  let l = mergeListing(null, { found: true, price: 3100000, days: 60, changes: [] }, now);
  l = mergeListing(l, { found: true, price: 2950000, days: 75, changes: [] }, new Date('2026-12-16T10:00:00Z'));
  const s = listingSummary(l);
  assert.equal(s.cuts, 1);
  assert.ok(Math.abs(s.cutPct - (2950000 / 3100000 - 1)) < 1e-9);
  const flag = listingFlag(flat({ price: 2950000 }, { listing: l }));
  assert.match(flag[1], /75 days.*cut by 4\.8 %/);
  assert.equal(listingDue({ ...flat(), listing: l }, Date.parse('2026-12-16T20:00:00Z')), false);
  assert.equal(listingDue({ ...flat(), listing: l }, Date.parse('2026-12-17T20:00:00Z')), true);
  const gone = mergeListing(mergeListing(l, { found: false }, new Date('2026-12-20T10:00:00Z')), { found: false }, new Date('2026-12-20T14:00:00Z'));
  assert.equal(listingSummary(gone).gone, '2026-12-20');
});

test('the viewing rates the design\'s rooms, or the usual ones', () => {
  assert.deepEqual(viewingRooms(flat({ rooms: 2 })), ['Entré', 'Stue', 'Køkken', 'Badeværelse', 'Soveværelse', 'Opgang og trappe', 'Gård og omgivelser']);
  assert.deepEqual(viewingRooms(flat(), { rooms: [{ name: 'Stue', type: 'living', area: 20 }, { name: 'Gang', type: 'hall', area: 5 }] }), ['Stue', 'Opgang og trappe', 'Gård og omgivelser']);
  const c = flat({}, { viewing: { rooms: { Stue: { stars: 4 }, Køkken: { stars: 3, note: 'old' } } } });
  assert.equal(viewingScore(c), 3.5);
  assert.equal(viewingScore({ ...c, viewing: { ...c.viewing, overall: 5 } }), 5);
  assert.match(viewingText(c, ['Stue', 'Køkken']), /Køkken: ★★★☆☆ – old/);
});

test('Boligsiden\'s balcony and lift flags count as features', () => {
  const f = listingFacts({ caseID: 'z', priceCash: 1, hasBalcony: false, hasTerrace: true, hasElevator: false, nextOpenHouse: { date: '2026-12-21T10:00:00Z' } }, []);
  assert.equal(f.balcony, true);
  assert.equal(f.lift, false);
  const l = mergeListing(null, { ...f, found: true });
  assert.equal(l.openHouse, '2026-12-21T10:00:00Z');
  const g = guessFeatures(flat({}, { listing: l }));
  assert.equal(g.balcony, true);
  assert.equal(g.lift, false);
});
