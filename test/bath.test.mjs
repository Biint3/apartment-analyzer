import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanBath, bathOf, bathSummary } from '../js/bath.js';
import { cleanReview, reviewPrompt } from '../js/review.js';
import { fitScore, guessFeatures, rulesFor, RULES } from '../js/fit.js';
import { noiseWithin, NOISE_STEPS } from '../js/noise.js';
import { sharedCase } from '../worker/share.js';

// made-up flats only
const flat = (more = {}) => ({ id: 'x', status: 'new', f: { address: 'Prøvevej 12, 3. th.' }, d: {}, ...more });

test('a bathroom record keeps known values only', () => {
  assert.deepEqual(cleanBath({ type: 'tiny', state: 'odd', m2: 2.04, note: ' x ', by: 'you' }), { type: 'tiny', m2: 2, note: 'x' });
  assert.equal(cleanBath({ type: 'sauna' }), null);
  assert.equal(cleanBath(null), null);
});

test('the bathroom comes from you, then the sheet, then what was filled in', () => {
  const review = { bathroom: { type: 'wet' } };
  assert.equal(bathOf(flat({ review, bath: { type: 'tiny', by: 'you' } })).type, 'tiny');
  assert.equal(bathOf(flat({ review, bath: { type: 'tiny' } })).type, 'wet');
  assert.equal(bathOf(flat({ bath: { type: 'tiny' } })).type, 'tiny');
  assert.equal(bathOf(flat()), null);
});

test('the summary reads well and sorts from tiny and dated up', () => {
  const s = bathSummary(flat({ bath: { type: 'shower', state: 'renovated', m2: 3.3 } }));
  assert.equal(s.text, 'Separate shower, renovated, 3.3 m²');
  const level = (type, state) => bathSummary(flat({ bath: { type, state } })).level;
  assert.ok(level('tiny', 'dated') < level('tiny', 'renovated') && level('tiny', 'new') < level('wet', 'dated'));
  assert.equal(bathSummary(flat({ bath: { state: 'dated' } })).text, 'Dated');
  assert.equal(bathSummary(flat({ bath: { m2: 3 } })).level, null);
});

test('the information sheet carries the bathroom, and visitors see it', () => {
  assert.deepEqual(cleanReview({ v: 1, bathroom: { type: 'tub', x: 1 } }).bathroom, { type: 'tub' });
  assert.match(reviewPrompt(flat()), /"bathroom"/);
  assert.equal(sharedCase(flat({ bath: { type: 'tub' } }), false).bath.type, 'tub');
});

test('a washing machine is one in the flat, not a dishwasher, a laundry or room for one', () => {
  const g = (otherText) => guessFeatures(flat({ d: { otherText } })).washer;
  assert.equal(g('Emhætte, opvaskemaskine, vaskemaskine.'), true);
  assert.equal(g('Køkken med opvaskemaskine.'), undefined);
  assert.equal(g('Vaskemaskine medfølger ikke.'), false);
  assert.equal(g('Plads til vaskemaskine i badet.'), undefined);
  assert.equal(g('Fælles vaskemaskine i kælderen.'), undefined);
  assert.equal(guessFeatures(flat(), { rooms: [{ name: 'Bryggers', type: 'utility' }] }).washer, undefined);
});

test('a dishwasher is read from the brochure, apart from the washing machine', () => {
  const g = (otherText) => guessFeatures(flat({ d: { otherText } })).dishwasher;
  assert.equal(g('Emhætte, opvaskemaskine, vaskemaskine.'), true);
  assert.equal(g('Opvaskemaskine medfølger ikke.'), false);
  assert.equal(g('Plads til opvaskemaskine.'), undefined);
  assert.equal(g('Vaskemaskine i badet.'), undefined);
  assert.deepEqual(cleanReview({ v: 1, features: { dishwasher: false } }).features, { dishwasher: false });
});

test('a saved washing machine must-have still counts', () => {
  assert.equal(fitScore(flat({ review: { features: { washer: true } } }), { 'f-washer': { w: 1 } }).score, 100);
});

test('road noise is among the must-haves, by the levels of the map', () => {
  assert.ok(rulesFor([]).some((r) => r.id === 'noise'));
  const r = RULES.find((x) => x.id === 'noise');
  assert.ok(NOISE_STEPS.some(([v]) => v === r.dflt));
  const at = (day) => flat({ roadNoise: { key: 'at:1,1', map: 'city', day, night: null } });
  assert.deepEqual([noiseWithin(at(null), 54), noiseWithin(at([55, 59]), 54), noiseWithin(at([55, 59]), 59), noiseWithin(at([75, null]), 74)], [true, false, true, false]);
});
