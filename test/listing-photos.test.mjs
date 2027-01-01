import test from 'node:test';
import assert from 'node:assert/strict';
import { brokerPage, readGallery, fetchGallery } from '../scripts/listing-photos.mjs';

const b64 = (id, purpose) => Buffer.from(`IMediaData:{"MediaDataId":${id},"MediaPurposeId":${purpose}}`).toString('base64');
const mw = (site, id, purpose, q = '') => `https://${site}.mindworking.eu/api/mediaData/mediaDataMediaPurposeId/${b64(id, purpose)}/imageHash/abc${id}/imageSize/Assets/inline/True${q}`;
const address = { zipCode: 2720, cityName: 'Vanløse' };

test('finds the broker page from the case number on Boligsiden', () => {
  assert.equal(brokerPage({ providerCaseID: '12340000567991234nyb', address }).url, 'https://www.nybolig.dk/ejerlejlighed/2720/x/n991234/n9912340000567');
  assert.equal(brokerPage({ providerCaseID: '12340000567991234est', address }).url, 'https://www.estate.dk/ejerlejlighed/2720/x/n991234/n9912340000567');
  assert.equal(brokerPage({ providerCaseID: '9990001234999hom', address }).url, 'https://home.dk/salg/lejligheder/x/sag-9990001234');
  assert.equal(brokerPage({ providerCaseID: '12345678', address, realtor: { name: 'EDC Prøve' } }).url, 'https://www.edc.dk/alle-boliger/ejerlejlighed/2720-vanloese/x/12345678/');
  assert.equal(brokerPage({ providerCaseID: '12345678', address, realtor: { name: 'Another broker' } }), null);
  assert.equal(brokerPage({}), null);
});

test('Nybolig: the flat\'s photos once each, not the broker or other flats, and the plan apart', () => {
  const html = [mw('nybolig', 1, 24, '?w=2100'), mw('nybolig', 2, 22, '?fo=1&amp;w=1920&amp;h=1200'), mw('nybolig', 2, 22, '?w=310'), mw('nybolig', 3, 22, '?fo=1&w=1920'), mw('nybolig', 4, 22, '?w=534'), mw('nybolig', 5, 20)].map((u) => `<img src="${u}">`).join('');
  const g = readGallery('nybolig', html);
  assert.deepEqual(g.photos.map((u) => /abc(\d)/.exec(u)[1]), ['2', '3']);
  assert.deepEqual(g.plans.map((u) => /abc(\d)/.exec(u)[1]), ['1']);
});

test('Estate: the same as Nybolig, on its own photo server', () => {
  const html = [mw('estate', 1, 22, '?w=2100'), mw('estate', 1, 22, '?fo=1&amp;w=1920'), mw('estate', 2, 24, '?w=2100'), mw('estate', 3, 22, '?w=534')].map((u) => `<img src="${u}">`).join('');
  const g = readGallery('estate', html);
  assert.deepEqual([g.photos.length, g.plans.length], [1, 1]);
  assert.match(g.photos[0], /^https:\/\/estate\.mindworking\.eu\/.*abc1/);
});

test('home: the photos behind the "+4" button too, and one plan', () => {
  const data = [{ x: 1 }, { presentationMedia: 2, floorPlanMedia: 3 }, [4, 5], [6, 7], { url: 8 }, { url: 9 }, { url: 10 }, { url: 11 }, mw('home', 1, 13), mw('home', 2, 13), mw('home', 3, 14), mw('home', 4, 14)];
  const g = readGallery('home', `<script id="__NUXT_DATA__">${JSON.stringify(data)}</script>`);
  assert.equal(g.photos.length, 2);
  assert.equal(g.plans.length, 1);
  assert.match(g.plans[0], /abc3/);
});

test('EDC: photos, then the 3D view and the drawing; not the agent', () => {
  const id = (n) => `edcmedia/2026/01-January/0${n}/${String(n).repeat(8)}-0000-0000-0000-000000000000`;
  const u = (n, size) => `"https:\\/\\/billeder.edc.dk\\/${id(n)}_${size}.jpg"`;
  const g = readGallery('edc', [u(1, 'Size1920x1080'), u(1, 'Size3000x2000'), u(1, 'Size1920x1080'), u(2, 'Size1920x1080'), u(3, 'Size1920x1080'), u(4, 'Size220x293')].join(' '));
  assert.deepEqual(g.photos.map((x) => x.includes(id(1))), [true]);
  assert.deepEqual(g.plans.map((x) => [2, 3].find((n) => x.includes(id(n)))), [3, 2]);
});

test('a picture cut off in transfer is asked for again; a missing one fails the lot', async () => {
  const c = { providerCaseID: '12340000567991234nyb', address };
  const html = `<img src="${mw('nybolig', 2, 22, '?w=1920')}">`;
  const reply = (body, type) => ({ ok: true, status: 200, url: 'u', headers: new Headers({ 'content-type': type }), text: async () => body, arrayBuffer: async () => new TextEncoder().encode(body).buffer });
  let n = 0;
  const g = await fetchGallery(c, async (u) => { if (u.startsWith('https://www.nybolig.dk')) return reply(html, 'text/html'); if (++n < 3) throw new Error('cut off'); return reply('img', 'image/jpeg'); });
  assert.equal(g.photos[0].toString(), 'img');
  await assert.rejects(fetchGallery(c, async (u) => (u.startsWith('https://www.nybolig.dk') ? reply(html, 'text/html') : reply('', 'text/html'))));
});
