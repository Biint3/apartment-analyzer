// Sharing by link (worker/share.js) against a real SQLite standing in for D1. All data is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { handleShare, sharedCase, sharedModel, sharedDesigns } from '../worker/share.js';
import { schema } from '../worker/sync.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
  });
  return { prepare, batch: async (list) => { for (const s of list) await s.run(); } };
}
const sha = (s) => createHash('sha256').update(s).digest('hex');
const SID = 'a'.repeat(64), OTHER = 'b'.repeat(64), O = 'https://app.example';
const put = async (db, email, k, obj) => {
  const b = Buffer.from(JSON.stringify(obj));
  await db.prepare('INSERT INTO docs VALUES (?, ?, 1, 0, ?, 1)').bind(email, k, b.length).run();
  await db.prepare('INSERT INTO chunks VALUES (?, ?, 0, ?)').bind(email, k, b).run();
};
const flat = { id: 'f1', status: 'bid', notes: 'my own note', bid: 2900000, file: 'x.pdf', somethingNew: 'private until allowed', viewing: { notes: 'smelled damp' },
  f: { address: 'Prøvevej 12, 3. th', postcode: '2700', price: 3000000 }, review: { v: 1, summary: 'Fine flat', bid: { open: 2800000 } } };

let made = null;
function setup() {
  made ||= (async () => {
    const env = { SYNC_DB: d1(), FP_DB: d1() };
    await schema(env.SYNC_DB);
    await env.FP_DB.batch(['CREATE TABLE docs (email TEXT, k TEXT, u INTEGER, del INTEGER, size INTEGER, chunks INTEGER)', 'CREATE TABLE chunks (email TEXT, k TEXT, i INTEGER, data BLOB)'].map((s) => env.FP_DB.prepare(s)));
    for (const [sid, email] of [[SID, 'owner@example.org'], [OTHER, 'other@example.org']]) await env.SYNC_DB.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind(sha(sid), email, Date.now() + 1e9).run();
    await put(env.SYNC_DB, 'owner@example.org', 'cases', { cases: [flat], places: [{ id: 'p', name: 'Work', address: 'Hemmelig 1', loc: null }] });
    await put(env.SYNC_DB, 'owner@example.org', 'photos:f1', ['data:,1']);
    await put(env.SYNC_DB, 'owner@example.org', 'photos:f1.v', ['data:,2']);
    await put(env.SYNC_DB, 'owner@example.org', 'photos:gone', ['data:,3']);
    await put(env.FP_DB, 'owner@example.org', 'project:d1', { id: 'd1', name: 'Prøvevej 12, 3. th, 2700 Brønshøj', floors: [] });
    await put(env.FP_DB, 'owner@example.org', 'project:d2', { id: 'd2', name: 'Holiday house', floors: [] });
    await put(env.FP_DB, 'owner@example.org', 'myitems', [{ kind: 'c-1' }, { kind: 'c-2' }]);
    return env;
  })();
  return made;
}
const ask = async (path, { sid, token, method = 'GET', body, headers = {} } = {}) => {
  const r = await handleShare(new Request(O + path, { method, headers: { ...(sid ? { cookie: 'sid=' + sid } : {}), ...(token ? { 'x-share': token } : {}), ...headers }, body: body && JSON.stringify(body) }), await setup());
  return { status: r.status, text: await r.text().then((t) => t), get json() { return JSON.parse(this.text); } };
};
const link = async (name) => {
  const { id } = (await ask('/api/shares', { sid: SID, method: 'POST', body: { name } })).json;
  return (await ask('/api/shares', { sid: SID })).json.shares.find((s) => s.id === id);
};

test('what a visitor gets is picked field by field', () => {
  assert.deepEqual(Object.keys(sharedCase(flat, false)).sort(), ['f', 'id', 'review', 'status']);
  assert.deepEqual(sharedCase(flat, false).review, { v: 1, summary: 'Fine flat' });
  const open = sharedCase(flat, true);
  assert.deepEqual([open.notes, open.bid, open.viewing.notes, open.somethingNew], ['my own note', 2900000, 'smelled damp', undefined]);
});

test('the budget and savings are not in the shared model, also under a loaded flat', () => {
  const m = sharedModel({ inputs: { salary: 1, groceries: 2, rent: 3, airbnb: 4 }, savings: { cash: 5 }, comps: [6], fromCase: { id: 'f1', label: 'x', before: { salary: 1, price: 7 } } });
  assert.deepEqual(m, { inputs: { rent: 3 }, base: {}, fromCase: { id: 'f1', label: 'x', before: { price: 7 } } });
  assert.equal(sharedModel({ inputs: { countExtraIncome: true, airbnb: 4 } }).inputs.airbnb, 4);
  assert.equal(sharedModel(null), null);
});

test('designs: by address or linked by hand', () => {
  const ds = [{ id: 'a', name: 'Prøvevej 12, 3. th, 2700 Brønshøj' }, { id: 'b', name: 'Prøvevej 14' }, { id: 'c', name: 'My draft' }];
  assert.deepEqual(sharedDesigns(ds, [flat]).map((d) => d.id), ['a']);
  assert.deepEqual(sharedDesigns(ds, [{ ...flat, floorPlan: { id: 'c' } }]).map((d) => d.id), ['a', 'c']);
});

test('a link shows the flats, without the private parts, and nothing else of the account', async () => {
  const { token } = await link('Anna');
  const r = await ask('/api/shared', { token });
  assert.equal(r.json.cases.cases.length, 1);
  for (const x of ['my own note', '2900000', 'damp', '2800000', 'Hemmelig', 'owner@', 'x.pdf']) assert.ok(!r.text.includes(x), x);
  assert.deepEqual(Object.keys(r.json.photos), ['f1']);
  assert.deepEqual((await ask('/api/shared/photos?id=f1', { token })).json, ['data:,1']);
  for (const id of ['f1.v', 'gone', '']) assert.equal((await ask('/api/shared/photos?id=' + id, { token })).status, 404);
  assert.deepEqual((await ask('/api/shared/designs', { token })).json.designs.map((d) => d.id), ['d1']);
  assert.equal((await ask('/api/shared/design?id=d2', { token })).status, 404);
  assert.deepEqual((await ask('/api/shared/items?ids=c-2', { token })).json.items, [{ kind: 'c-2' }]);
});

test('a visitor marks a flat; the owner sees it and the cases are untouched', async () => {
  const s = await link('Bo'), { token } = s;
  const mark = (body, headers) => ask('/api/shared/mark', { token, method: 'PUT', body, headers });
  await mark({ id: 'f1', note: 'Nice kitchen' });
  await mark({ id: 'f1', vote: 'yes' }); // the note stays
  assert.equal((await mark({ id: 'nope', vote: 'yes' })).status, 404);
  assert.equal((await mark({ id: 'f1', vote: 'no' }, { origin: 'https://evil.example' })).status, 403);
  const seen = (await ask('/api/shares', { sid: SID })).json.shares.find((x) => x.id === s.id).marks.f1;
  assert.deepEqual([seen.vote, seen.note], ['yes', 'Nice kitchen']);
  assert.deepEqual((await ask('/api/shared', { token })).json.marks.f1, { vote: 'yes', note: 'Nice kitchen' });
  await mark({ id: 'f1', vote: '' });
  assert.deepEqual((await ask('/api/shared', { token })).json.marks.f1, { vote: '', note: 'Nice kitchen' });
  const doc = await (await setup()).SYNC_DB.prepare("SELECT data FROM chunks WHERE k = 'cases'").first();
  assert.deepEqual(JSON.parse(Buffer.from(doc.data).toString()).cases, [flat]);
});

test('turning a link off closes it, and only its owner can', async () => {
  const s = await link('Cy'), patch = (sid, body) => ask('/api/shares', { sid, method: 'PATCH', body: { id: s.id, ...body } });
  assert.equal((await patch(OTHER, { off: true })).status, 404);
  assert.equal((await ask('/api/shares', { method: 'POST', body: { name: 'x' } })).status, 401);
  assert.deepEqual((await ask('/api/shares', { sid: OTHER })).json.shares, []);
  await patch(SID, { notes: true });
  assert.match((await ask('/api/shared', { token: s.token })).text, /my own note/);
  await patch(SID, { off: true });
  for (const p of ['', '/photos?id=f1', '/designs']) assert.equal((await ask('/api/shared' + p, { token: s.token })).status, 404);
  assert.equal((await ask('/api/shared/mark', { token: s.token, method: 'PUT', body: { id: 'f1', vote: 'yes' } })).status, 404);
  await patch(SID, { off: false });
  assert.equal((await ask('/api/shared', { token: s.token })).status, 200);
  await ask('/api/shares?id=' + s.id, { sid: SID, method: 'DELETE' });
  assert.equal((await ask('/api/shared', { token: s.token })).status, 404);
});

test('no module reads or writes localStorage itself: a shared page must not touch this browser\'s own data', async () => {
  const dir = new URL('../js/', import.meta.url);
  for (const f of await readdir(dir)) {
    if (['storage.js', 'sync.js', 'sync-core.js', 'sync-ui.js'].includes(f)) continue; // sync does not start on a shared page
    assert.doesNotMatch(await readFile(new URL(f, dir), 'utf8'), /\blocalStorage\s*[.[]/, f);
  }
});
