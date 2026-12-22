// Road noise (js/noise.js, worker/noise.js) with made-up flats and stand-ins for the noise map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bandOf, noiseQuery, noiseDue, mergeNoise, noiseSummary, noiseWithin, noiseFlag } from '../js/noise.js';
import { noiseAt, noiseUrl, bandsIn, handleNoise, MAPS } from '../worker/noise.js';
import { fitScore } from '../js/fit.js';
import { merge3 } from '../js/merge.js';
import { sharedCase } from '../worker/share.js';

const at = { lat: 55.7, lng: 12.5 };
const answer = (...names) => ({ type: 'FeatureCollection', ...(names.length ? { features: names.map((n) => ({ properties: { category: { href: `http://dd.eionet.europa.eu/vocabulary/noise/NoiseIndicatorRangeValue/${n}` } } })) } : {}) });
const flat = (day, night = null, more = {}) => ({ id: 'f', f: { address: 'Prøvevej 12, 3. th', postcode: '2700' }, loc: { ...at, source: 'address' }, roadNoise: { key: 'at:55.70000,12.50000', checked: '2026-12-01T10:00:00.000Z', map: 'city', day, night, year: 2022 }, ...more });

test('the map\'s band names', () => {
  assert.deepEqual([bandOf('Lden5559'), bandOf('Lnight5054'), bandOf('LdenGreaterThan75'), bandOf('LnightGreaterThan70'), bandOf('Lden'), bandOf(null)], [[55, 59], [50, 54], [75, null], [70, null], null, null]);
  assert.throws(() => bandsIn({ error: 'down' }));
  assert.deepEqual(bandsIn(answer()), []);
});

test('a place takes the loudest band near it; none means quiet only where the map covers the place', async () => {
  const map = (near, wide) => async (url) => {
    const [, id] = /org\.223\.([0-9a-f-]+)_wms/.exec(url), [s, , n] = new URL(url).searchParams.get('BBOX').split(',').map(Number);
    return answer(...((n - s > 0.01 ? wide : near)[id] || []));
  };
  const { city, major } = MAPS;
  assert.deepEqual(await noiseAt(at, map({ [city.day]: ['Lden5559', 'Lden7074', 'Lden6569'], [city.night]: ['Lnight6064'] }, {})), { map: 'city', day: [70, 74], night: [60, 64] });
  assert.deepEqual(await noiseAt(at, map({}, { [city.day]: ['Lden5559'] })), { map: 'city', day: null, night: null });
  assert.deepEqual(await noiseAt(at, map({ [major.day]: ['Lden5559'] }, {})), { map: 'major', day: [55, 59], night: null });
  assert.deepEqual(await noiseAt(at, map({}, {})), { map: null, day: null, night: null });
  await assert.rejects(noiseAt(at, async () => ({ fault: 1 })));
  assert.match(noiseUrl('x', at, 2), /GetFeatureInfo/);
});

test('only the app itself may ask, and only for places in Denmark', async () => {
  const ask = (q, headers = { 'sec-fetch-site': 'same-origin' }) => handleNoise(new Request('https://app.example/api/noise' + q, { headers }), {});
  assert.equal((await ask('?lat=55.7&lng=12.5', {})).status, 403);
  assert.equal((await ask('?lat=48.8&lng=2.3')).status, 400);
  assert.equal((await ask('?addr=../x')).status, 400);
  assert.equal(await handleNoise(new Request('https://app.example/api/other'), {}), null);
});

test('when a flat is looked up', () => {
  const now = Date.parse('2026-12-10');
  const c = flat([60, 64]);
  assert.equal(noiseDue(c, now), false);
  assert.equal(noiseDue({ ...c, roadNoise: undefined }, now), true);
  assert.equal(noiseDue({ ...c, loc: { lat: 55.71, lng: 12.5, source: 'manual' } }, now), true); // moved
  assert.equal(noiseDue({ ...c, listing: { addressId: 'a1' } }, now), true); // a better position
  assert.equal(noiseDue({ ...c, roadNoise: { ...c.roadNoise, error: 'x' } }, now), true);
  assert.equal(noiseDue({ ...c, status: 'rejected', roadNoise: undefined }, now), false);
  assert.equal(noiseQuery({ loc: { ...at, source: 'postcode' } }), null);
  // a failed look-up keeps the level of the same place, not of another
  const q = noiseQuery(c);
  assert.deepEqual([mergeNoise(c.roadNoise, q, { error: 'down' }).day, mergeNoise({ ...c.roadNoise, key: 'at:1,2' }, q, null).day], [[60, 64], undefined]);
  assert.deepEqual(mergeNoise(null, q, { map: 'city', day: [55, 59], night: null, year: 2022 }, new Date(now)), { key: q.key, checked: '2026-12-10T00:00:00.000Z', map: 'city', day: [55, 59], night: null, year: 2022 });
});

test('the words, the point and the fit rule', () => {
  assert.deepEqual([null, [55, 59], [60, 64], [65, 69], [75, null]].map((d) => noiseSummary(flat(d)).word), ['quiet', 'around the limit', 'above the limit', 'noisy', 'very noisy']);
  assert.equal(noiseSummary(flat([75, null], [65, 69])).day, '75 dB or more');
  assert.equal(noiseSummary({ roadNoise: { key: 'at:1,2', map: null } }), null);
  assert.deepEqual([null, [55, 59], [60, 64], [70, 74]].map((d) => noiseFlag(flat(d))?.[0]), [undefined, undefined, 'warning', 'serious']);
  assert.deepEqual([noiseWithin(flat([60, 64]), 64), noiseWithin(flat([60, 64]), 62), noiseWithin(flat([65, 69]), 64), noiseWithin(flat(null), 55), noiseWithin({}, 60)], [true, null, false, true, null]);
  assert.equal(fitScore(flat([65, 69]), { noise: { w: 3, v: 64 } }).score, 0);
  assert.equal(fitScore(flat(null), { noise: { w: 3, v: 64 } }).score, 100);
});

test('the level is shared with visitors and merged whole, the newest look-up winning', () => {
  assert.deepEqual(sharedCase(flat([60, 64]), false).roadNoise.day, [60, 64]);
  const [older, newer] = [flat([60, 64]), flat([65, 69])];
  newer.roadNoise.checked = '2026-12-05T10:00:00.000Z';
  assert.deepEqual(merge3(flat(null), older, newer).roadNoise, newer.roadNoise);
});
