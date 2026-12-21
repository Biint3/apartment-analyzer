// Two devices syncing through one account: the real engine (js/sync-core.js) with an adapter that merges like
// js/sync.js does, against a small server in memory. All data is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSync, syncHash } from '../js/sync-core.js';
import { merge3, sameData } from '../js/merge.js';

function server() {
  const docs = new Map();
  let u = 0;
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const s = {
    docs, before: null,
    text: (k) => docs.get(k)?.text,
    async fetch(url, opts = {}) {
      const { pathname, searchParams: q } = new URL(url), method = opts.method || 'GET';
      if (s.before) await s.before(method, pathname, q.get('k'));
      if (pathname === '/api/auth/me') return json({ configured: true, email: 'test@example.com' });
      if (pathname === '/api/sync') return json({ docs: [...docs].map(([k, d]) => ({ k, u: d.u, del: d.del })) });
      const k = q.get('k'), cur = docs.get(k);
      if (method === 'GET') return cur && !cur.del ? new Response(cur.text) : json({ error: 'gone' }, 404);
      // the same check as worker/sync.js: a write must be based on the version that is there
      if (q.has('base') ? String(cur?.u) !== q.get('base') : cur && !cur.del) return json({ error: 'conflict' }, 409);
      docs.set(k, { u: ++u, del: method === 'DELETE' ? 1 : 0, text: opts.body });
      return json({ u });
    },
  };
  return s;
}

// one browser: its own storage, and the engine with an adapter that merges as js/sync.js does
function device(srv) {
  const ls = new Map(), data = {}, base = {}, dev = { data, unreadable: new Set() };
  const as = async (fn) => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) } });
    globalThis.location = { protocol: 'https:', href: 'https://app.example/' };
    globalThis.fetch = srv.fetch;
    globalThis.document ??= { addEventListener() {} };
    return fn();
  };
  const print = (k) => (data[k] === undefined || dev.unreadable.has(k) ? undefined : syncHash(data[k]));
  const engine = createSync({
    prefix: 'test',
    adapter: {
      list: () => Object.fromEntries(Object.keys(data).filter((k) => print(k)).map((k) => [k, print(k)])),
      read: (k) => data[k],
      write(k, t) { data[k] = t; return syncHash(t); },
      remove(k) { delete data[k]; },
      print, skip: (k) => dev.unreadable.has(k),
      synced(k, t) { base[k] = t; },
      merge(k, l, r, first) {
        const theirs = JSON.parse(r), m = merge3(first ? undefined : JSON.parse(base[k]), JSON.parse(l), theirs, { theirsWin: first });
        return sameData(m, theirs) ? r : JSON.stringify(m);
      },
    },
  });
  engine.state.email = 'test@example.com';
  dev.sync = () => as(async () => { await engine.sync(); assert.equal(engine.state.error, ''); });
  dev.get = () => JSON.parse(data.cases);
  dev.edit = (fn) => { const s = dev.get(); fn(s); data.cases = JSON.stringify(s); };
  return dev;
}
const start = async () => {
  const srv = server(), a = device(srv), b = device(srv);
  a.data.cases = JSON.stringify({ cases: [{ id: 'a', notes: '' }, { id: 'b', notes: '' }] });
  await a.sync(); await b.sync();
  assert.deepEqual(b.get(), a.get());
  return { srv, a, b };
};

test('notes on two flats from two devices both reach both', async () => {
  const { a, b } = await start();
  a.edit((s) => { s.cases[0].notes = 'phone'; });
  b.edit((s) => { s.cases[1].notes = 'laptop'; });
  await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) assert.deepEqual(d.get().cases.map((c) => c.notes), ['phone', 'laptop']);
});

test('an edit while a newer version downloads is kept', async () => {
  const { srv, a, b } = await start();
  a.edit((s) => { s.cases.push({ id: 'new', notes: '' }); });
  await a.sync();
  let once = true;
  srv.before = (m, p) => { if (once && m === 'GET' && p === '/api/sync/doc') { once = false; b.edit((s) => { s.cases[0].notes = 'typed meanwhile'; }); } };
  await b.sync(); srv.before = null; await a.sync();
  for (const d of [a, b]) {
    assert.equal(d.get().cases[0].notes, 'typed meanwhile');
    assert.equal(d.get().cases.length, 3);
  }
});

test('another device writing during our upload: both changes are kept', async () => {
  const { srv, a, b } = await start();
  a.edit((s) => { s.cases[0].notes = 'one'; });
  b.edit((s) => { s.cases[1].notes = 'two'; });
  let once = true;
  srv.before = (m) => {
    if (!once || m !== 'PUT') return;
    once = false;
    const d = srv.docs.get('cases'), s = JSON.parse(d.text);
    s.cases[0].notes = 'one'; srv.docs.set('cases', { u: d.u + 100, del: 0, text: JSON.stringify(s) });
  };
  await b.sync();
  assert.deepEqual(JSON.parse(srv.text('cases')).cases.map((c) => c.notes), ['one', 'two']);
});

test('a flat deleted on one device goes from the other, and a deletion does not undo an edit elsewhere', async () => {
  const { a, b } = await start();
  a.edit((s) => { s.cases.splice(0, 1); });
  b.edit((s) => { s.cases[1].notes = 'still here'; });
  await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) assert.deepEqual(d.get().cases, [{ id: 'b', notes: 'still here' }]);
});

test('photos that cannot be read are not deleted from the account', async () => {
  const { srv, a, b } = await start();
  a.data['photos:a'] = '["x"]';
  await a.sync(); await b.sync();
  b.unreadable.add('photos:a');
  await b.sync();
  assert.equal(srv.docs.get('photos:a').del, 0);
  b.unreadable.clear(); delete b.data['photos:a'];
  await b.sync();
  assert.equal(srv.docs.get('photos:a').del, 1); // really deleted: that does go through
});

test('a second sync with nothing changed writes nothing', async () => {
  const { srv, a, b } = await start();
  let writes = 0;
  srv.before = (m) => { if (m !== 'GET') writes++; };
  await a.sync(); await b.sync();
  assert.equal(writes, 0);
});
