// Sold-flat watch (worker/watch.js), with made-up flats and a stand-in for D1 and Boligsiden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { step, saleSince, noticeMail, seenListed, runWatch } from '../worker/watch.js';

const today = '2026-11-10';
const listed = { caseID: 'case-1', status: 'open', priceCash: 3000000, address: { addressID: 'addr-1', roadName: 'Prøvevej', houseNumber: '12', floor: '3', door: 'th', zipCode: 2700 } };

test('a flat still for sale stays listed, without a notice', () => {
  const { row, notice } = step(null, listed, null, '2026-10-01', today);
  assert.equal(notice, null);
  assert.deepEqual([row.state, row.since, row.address_id, row.price], ['listed', '2026-10-01', 'addr-1', 3000000]);
});

test('a listing that ends: sold with the registered price, or off the market', () => {
  const prev = { state: 'listed', since: '2026-10-01', address_id: 'addr-1', price: 3000000 };
  const address = { registrations: [{ amount: 1500000, date: '2019-06-14', type: 'normal' }, { amount: 2950000, date: '2026-11-02', type: 'normal' }] };
  assert.deepEqual(step(prev, null, address, null, today).notice, { kind: 'sold', price: 2950000, date: '2026-11-02', agreed: null });
  // out of the search but the address record says it is still for sale, or can't be read: no news
  assert.deepEqual([step(prev, null, { isOnMarket: true, registrations: [] }, null, today).notice, step(prev, null, null, null, today).notice], [null, null]);
  assert.equal(step(prev, null, null, null, today).row.state, 'listed');
  const gone = step(prev, null, { isOnMarket: false, registrations: [{ amount: 1500000, date: '2019-06-14' }] }, null, today);
  assert.deepEqual([gone.row.state, gone.notice.kind], ['gone', 'gone']);
  // the sale reaches the register weeks later: one more notice, then nothing
  const later = step({ ...gone.row }, null, address, null, '2026-12-01');
  assert.deepEqual([later.row.state, later.notice.kind, later.notice.price], ['sold', 'sale', 2950000]);
  assert.equal(step({ ...gone.row }, null, { registrations: [] }, null, '2026-12-01').notice, null);
});

test('a listing marked sold on the portal is sold', () => {
  const r = step({ state: 'listed', since: '2026-10-01' }, { ...listed, status: 'sold' }, null, null, today);
  assert.equal(r.notice.kind, 'sold');
});

test('a flat never seen for sale gives no notice', () => {
  assert.deepEqual(step(null, null, null, null, today), { row: null, notice: null });
});

test('saleSince skips family transfers and older sales', () => {
  const a = { registrations: [{ amount: 900000, date: '2026-10-20', type: 'family' }, { amount: 2000000, date: '2020-01-01', type: 'normal' }] };
  assert.equal(saleSince(a, '2026-10-01'), null);
});

test('seenListed: the first day the app saw the listing', () => {
  assert.equal(seenListed({ listing: { found: true, checked: '2026-11-01T08:00:00Z', seen: [{ date: '2026-10-05', price: 1 }] } }), '2026-10-05');
  assert.equal(seenListed({ listing: { found: false, gone: '2026-10-01' } }), null);
  assert.equal(seenListed({}), null);
});

test('the email names each flat', () => {
  const c = { f: { address: 'Prøvevej 12, 3. th', postcode: '2700' } };
  const one = noticeMail([{ c, kind: 'sold', price: 2950000, date: '2026-11-02', askPrice: 3000000 }], 'https://example.org');
  assert.equal(one.subject, 'Prøvevej 12 has been sold');
  assert.match(one.text, /sold for 2\.950\.000 kr \(registered 2026-11-02\)/);
  const two = noticeMail([{ c, kind: 'gone' }, { c, kind: 'sold' }], 'https://example.org');
  assert.equal(two.subject, '2 of your flats are off the market');
});

// A stand-in for D1 that knows the few statements watch.js runs
function fakeDb(docs) {
  const watch = new Map(), outbox = new Map();
  const prepare = (sql) => {
    let args = [];
    const api = {
      bind: (...a) => { args = a; return api; },
      run: async () => {
        if (/INSERT OR REPLACE INTO watch_outbox/.test(sql)) outbox.set(args.slice(0, 3).join('|'), { email: args[0], cid: args[1], kind: args[2], body: args[3], created: args[4] });
        else if (/INSERT OR REPLACE INTO watch/.test(sql)) watch.set(args[0] + '|' + args[1], { email: args[0], cid: args[1], state: args[2], case_id: args[3], address_id: args[4], price: args[5], since: args[6], checked: args[7] });
        else if (/DELETE FROM watch_outbox/.test(sql)) outbox.delete(args.slice(0, 3).join('|'));
        return {};
      },
      first: async () => (/FROM watch_outbox/.test(sql) ? outbox.get(args.slice(0, 3).join('|')) || null : null),
      all: async () => {
        if (/FROM docs/.test(sql)) return { results: Object.keys(docs).map((email) => ({ email })) };
        if (/FROM chunks/.test(sql)) return { results: [{ data: new TextEncoder().encode(docs[args[0]]).buffer }] };
        if (/FROM watch_outbox/.test(sql)) return { results: [...outbox.values()].filter((r) => r.email === args[0]) };
        if (/FROM watch/.test(sql)) return { results: [...watch.values()].filter((r) => r.email === args[0]) };
        return { results: [] };
      },
    };
    return api;
  };
  const batch = async (stmts) => { for (const st of stmts) await st.run(); return []; };
  return { prepare, batch, watch, outbox };
}

test('the daily run: emails the account once when a followed flat leaves the market', async () => {
  const cases = [
    { id: 'a', status: 'new', f: { address: 'Prøvevej 12, 3. th', postcode: '2700' }, listing: { found: true, checked: '2026-10-01T08:00:00Z' } },
    { id: 'b', status: 'new', f: { address: 'Eksempelgade 4, 1. tv', postcode: '2700' }, listing: { found: true, checked: '2026-10-01T08:00:00Z' } },
    { id: 'c', status: 'rejected', f: { address: 'Testvej 1, st', postcode: '2700' }, listing: { found: true, checked: '2026-10-01T08:00:00Z' } },
  ];
  const db = fakeDb({ 'someone@example.org': JSON.stringify({ cases }) });
  const env = { SYNC_DB: db, RESEND_API_KEY: 'x', MAIL_FROM: 'x@example.org' };
  const sent = [];
  let forSale = [listed, { caseID: 'case-2', status: 'open', priceCash: 2500000, address: { addressID: 'addr-2', roadName: 'Eksempelgade', houseNumber: '4', floor: '1', door: 'tv', zipCode: 2700 } }];
  const urls = [];
  const get = async (url) => { urls.push(url); return url.includes('/search/cases') ? { cases: forSale } : { isOnMarket: false, registrations: [] }; };
  const send = async (to, m) => { sent.push({ to, ...m }); };

  let report = await runWatch(env, { get, send, today: '2026-11-01' });
  assert.deepEqual(report.map((r) => r.state), ['listed', 'listed']); // the rejected flat is not checked
  assert.equal(sent.length, 0);
  assert.equal(urls.filter((u) => u.includes('/search/cases')).length, 1); // one search for the postcode

  forSale = [listed];
  report = await runWatch(env, { get, send, today: '2026-11-02' });
  assert.deepEqual(report.map((r) => [r.state, r.notice]), [['listed', null], ['gone', 'gone']]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'someone@example.org');
  assert.equal(sent[0].subject, 'Eksempelgade 4 is off the market');

  // the next day: no second email for the same flat; a dry run writes and sends nothing
  await runWatch(env, { get, send, today: '2026-11-03' });
  assert.equal(sent.length, 1);
  forSale = [];
  const before = JSON.stringify([...db.watch.values()]);
  report = await runWatch(env, { get, send, today: '2026-11-04', dry: true });
  assert.equal(report[0].notice, 'gone');
  assert.equal(sent.length, 1);
  assert.equal(JSON.stringify([...db.watch.values()]), before);
});

test('addressStatus: on the market, and the newest normal sale', async () => {
  const { addressStatus } = await import('../worker/listing.js');
  assert.deepEqual(addressStatus({ isOnMarket: false, registrations: [{ amount: 900000, date: '2026-10-20', type: 'family' }, { amount: 2000000, date: '2020-01-01T00:00:00Z', type: 'normal' }] }), { onMarket: false, soldCase: null, sale: { price: 2000000, date: '2020-01-01' } });
  assert.deepEqual(addressStatus(null), { onMarket: null, soldCase: null, sale: null });
  assert.equal(addressStatus({ isOnMarket: false, latestSoldCaseDescription: { date: '2026-12-16', title: 'x' } }).soldCase, '2026-12-16');
});

test('purchase agreement signed: the listing ended as sold, before the sale is registered', async () => {
  const off = { isOnMarket: false, latestSoldCaseDescription: { date: '2026-11-05' }, registrations: [] };
  // a flat that was listed
  const r = step({ state: 'listed', since: '2026-10-01' }, null, off, null, today);
  assert.deepEqual([r.row.state, r.notice.kind, r.notice.agreed], ['sold', 'sold', '2026-11-05']);
  // a flat the watch never saw listed (added after its listing ended), found through its address record
  const n = step({ state: null, address_id: 'addr-9' }, null, off, null, today);
  assert.deepEqual([n.row.state, n.notice.agreed], ['sold', '2026-11-05']);
  // an old sold listing is not news
  const old = step({ state: null, address_id: 'addr-9' }, null, { ...off, latestSoldCaseDescription: { date: '2025-01-01' } }, null, today);
  assert.deepEqual([old.row.state, old.notice], ['unlisted', null]);
  const m = noticeMail([{ c: { f: { address: 'Prøvevej 12, 3. th', postcode: '2700' } }, kind: 'sold', agreed: '2026-11-05' }], 'https://example.org');
  assert.match(m.text, /purchase agreement was signed on 2026-11-05/);
});

test('findAddressId reads the address page and checks the record', async () => {
  const { findAddressId, addressSlug } = await import('../worker/listing.js');
  const q = { street: 'Prøvevej', number: '12', floor: 'st', door: 'tv', postcode: '2700', city: 'Brønshøj' };
  assert.equal(addressSlug(q), 'proevevej-12-0-tv-2700-broenshoej');
  const page = 'x 11111111-2222-3333-4444-555555555555 y 0a000000-0000-0000-0000-000000000001 z';
  const rec = { '11111111-2222-3333-4444-555555555555': { roadName: 'Andenvej', houseNumber: '1' }, '0a000000-0000-0000-0000-000000000001': { roadName: 'Prøvevej', houseNumber: '12', floor: '0', door: 'tv', isOnMarket: false } };
  const hit = await findAddressId(q, async (u) => rec[u.split('/').pop()], async () => page);
  assert.equal(hit.id, '0a000000-0000-0000-0000-000000000001');
  assert.equal(await findAddressId({ ...q, city: '' }, async () => null, async () => page), null);
});

test('price changes: reported once, merged while unsent, and kept until the email goes out', async () => {
  const cases = [{ id: 'a', status: 'new', f: { address: 'Prøvevej 12, 3. th', postcode: '2700' }, listing: { found: true, checked: '2026-10-01T08:00:00Z' } }];
  const db = fakeDb({ 'someone@example.org': JSON.stringify({ cases }) });
  const env = { SYNC_DB: db, RESEND_API_KEY: 'x', MAIL_FROM: 'x@example.org' };
  let price = 3000000, failing = false;
  const sent = [];
  const get = async (url) => (url.includes('/search/cases') ? { cases: [{ ...listed, priceCash: price }] } : { isOnMarket: true, registrations: [] });
  const send = async (to, m) => { if (failing) throw new Error('down'); sent.push(m); };
  await runWatch(env, { get, send, today: '2026-11-01' });
  assert.equal(sent.length, 0); // first look: nothing to compare
  price = 2900000; failing = true;
  const r = await runWatch(env, { get, send, today: '2026-11-02' });
  assert.deepEqual([r[0].notice, r[0].from, r[0].to], ['price', 3000000, 2900000]);
  assert.equal(db.outbox.size, 1); // the email failed: kept
  price = 2850000; failing = false;
  await runWatch(env, { get, send, today: '2026-11-03' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'Prøvevej 12: price cut −5,0 %');
  assert.match(sent[0].text, /3\.000\.000 kr → 2\.850\.000 kr/);
  assert.equal(db.outbox.size, 0);
  await runWatch(env, { get, send, today: '2026-11-04' });
  assert.equal(sent.length, 1); // unchanged: no email
  price = 2950000;
  await runWatch(env, { get, send, today: '2026-11-05' });
  assert.match(sent[1].subject, /new price \+3,5 %/);
});

test('one email for a sale and a price change together', () => {
  const m = noticeMail([{ flat: 'Prøvevej 12, 3. th, 2700', kind: 'gone' }, { flat: 'Eksempelgade 4, 1. tv, 2700', kind: 'price', from: 2000000, to: 1900000 }], 'https://example.org');
  assert.equal(m.subject, 'Prøvevej 12 is off the market · Eksempelgade 4: price cut −5,0 %');
  assert.match(m.text, /New asking prices on Boligsiden:\n• Eksempelgade 4, 1\. tv, 2700: 2\.000\.000 kr → 1\.900\.000 kr \(−5,0 %, price cut\)/);
});

test('a terraced house that is an owner-occupied flat is found too', async () => {
  const { findListing } = await import('../worker/listing.js');
  const house = { addressType: 'terraced house', address: { roadName: 'Testgade', houseNumber: '3B', door: 'th', zipCode: 2720 } };
  const get = async (url) => ({ cases: new URL(url).searchParams.get('addressTypes').split(',').includes('terraced house') ? [house] : [] });
  const { found } = await findListing({ street: 'Testgade', number: '3B', floor: '', door: 'th', postcode: '2720' }, get);
  assert.equal(found, house);
});
