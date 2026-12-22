// Sharing the list of flats by link. The owner makes a link per person (/s/<token>); whoever has it sees the flats
// without signing in and can mark each one (♥ or not for me) and write a note.
//
//   The owner, signed in:  GET /api/shares · POST {name, notes} · PATCH {id, name?, notes?, off?} · DELETE ?id=…
//   A visitor, x-share header: GET /api/shared (the flats) · /photos?id=… · /designs · /design?id=… · /items?ids=…
//                              PUT /api/shared/mark {id, vote?, note?}
//
// A visitor never writes to the owner's documents: marks have a table of their own. What a visitor gets is picked
// field by field below, so something new and private in a case is not shared until it is added here on purpose.
// The floor designs come from the Floor planner's database (binding FP_DB), for the same email.

import { who, schema } from './sync.js';
import { addrKey, caseAddress } from '../js/floorplan.js';

const MAX_SHARES = 20;
const MAX_NOTE = 4000;
const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const fail = (status, error) => json(status, { error });
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

let ready = null;
function tables(db) {
  if (!ready) {
    ready = schema(db).then(() => db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS shares (id TEXT PRIMARY KEY, token TEXT UNIQUE, email TEXT, name TEXT, notes INTEGER, off INTEGER, created INTEGER, seen INTEGER)'),
      db.prepare('CREATE TABLE IF NOT EXISTS marks (share TEXT, cid TEXT, vote TEXT, note TEXT, at INTEGER, PRIMARY KEY (share, cid))'),
    ])).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

/** A synced document as bytes, or null. */
async function readBytes(db, email, k) {
  const cur = await db.prepare('SELECT del FROM docs WHERE email = ? AND k = ?').bind(email, k).first();
  if (!cur || cur.del) return null;
  const { results } = await db.prepare('SELECT data FROM chunks WHERE email = ? AND k = ? ORDER BY i').bind(email, k).all();
  const parts = results.map((r) => new Uint8Array(r.data));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
async function readJson(db, email, k) {
  const b = await readBytes(db, email, k);
  try { return b && JSON.parse(new TextDecoder().decode(b)); } catch { return null; }
}

// ---------- what a visitor gets ----------
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

/** One flat for a visitor. The owner's notes, bid and viewing only with `notes`; the sheet's bidding advice never. */
export function sharedCase(c, notes) {
  const out = pick(c, ['id', 'created', 'status', 'f', 'd', 'loc', 'links', 'listing', 'roadNoise', 'routes', 'transit', 'floorPlan', 'soldAuto', 'feat', 'bath', ...(notes ? ['notes', 'bid', 'viewing'] : [])]);
  if (c.review) { const { bid, ...sheet } = c.review; out.review = sheet; }
  return out;
}
export function sharedCases(store, notes) {
  return {
    ...pick(store, ['bikeKmh', 'rentMode', 'rentArea', 'fit']),
    cases: (store?.cases || []).map((c) => sharedCase(c, notes)),
    places: (store?.places || []).map((p) => pick(p, ['id', 'name', 'loc', 'mode'])),
  };
}

// The model's inputs work out each flat's figures. The owner's budget is not needed for that and stays out.
const BUDGET = ['salary', 'salaryGrowth', 'otherFixed', 'groceries'];
const EXTRA = ['roomRental', 'airbnb'];
export function sharedModel(state) {
  if (!state?.inputs) return null;
  // a flat open in the owner's model has put its figures in the inputs: the owner's own ones are in `before`
  const inputs = { ...state.inputs, ...state.fromCase?.before };
  const drop = [...BUDGET, ...(inputs.countExtraIncome ? [] : EXTRA)];
  return { ...pick(state, ['reviewDefault', 'myStart', 'outlook', 'scenarios', 'ratesApplied', 'subject']),
    inputs: Object.fromEntries(Object.entries(inputs).filter(([k]) => !drop.includes(k))), base: {} };
}

/** The planner's designs of these flats: named after a flat's address, or linked to one by hand. */
export function sharedDesigns(designs, cases) {
  const streets = new Set(cases.map((c) => addrKey(caseAddress(c))?.street).filter(Boolean));
  const linked = new Set(cases.map((c) => c.floorPlan?.id).filter(Boolean));
  return designs.filter((d) => linked.has(d.id) || streets.has(addrKey(d.name)?.street));
}
// The designs' names without reading them whole: a design holds the traced picture and can be large
async function designList(db, email) {
  const { results } = await db.prepare(`SELECT d.k AS k, d.u AS u, CASE WHEN d.chunks = 1 THEN json_extract(CAST(c.data AS TEXT), '$.name') END AS name,
    CASE WHEN d.chunks > 1 THEN substr(CAST(c.data AS TEXT), 1, 500) END AS head
    FROM docs d JOIN chunks c ON c.email = d.email AND c.k = d.k AND c.i = 0 WHERE d.email = ? AND d.del = 0 AND d.k LIKE 'project:%'`).bind(email).all();
  return results.map((r) => {
    let name = r.name || '';
    const m = r.head && /"name":("(?:[^"\\]|\\.)*")/.exec(r.head);
    if (m) try { name = JSON.parse(m[1]); } catch { /* no name */ }
    return { id: r.k.slice(8), u: r.u, name };
  });
}

// ---------- requests ----------
const sameSite = (request, url) => {
  const origin = request.headers.get('origin'), site = request.headers.get('sec-fetch-site');
  return !(origin && origin !== url.origin) && !(site && site !== 'same-origin');
};

/** Handles /api/shares and /api/shared*; returns null for any other path. */
export async function handleShare(request, env) {
  const url = new URL(request.url), path = url.pathname;
  if (path !== '/api/shares' && !/^\/api\/shared(\/|$)/.test(path)) return null;
  const db = env.SYNC_DB;
  if (!db) return fail(503, 'Sharing is not set up on this server.');
  if (request.method !== 'GET' && !sameSite(request, url)) return fail(403, 'Not allowed');
  await tables(db);
  return path === '/api/shares' ? owner(request, env, db, url) : visitor(request, env, db, url, path.slice('/api/shared'.length));
}

async function owner(request, env, db, url) {
  const email = await who(request, db, env);
  if (!email) return fail(401, 'Not signed in');
  const now = Date.now();
  const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40);

  if (request.method === 'GET') {
    const [{ results: shares }, { results: marks }] = await Promise.all([
      db.prepare('SELECT id, token, name, notes, off, created, seen FROM shares WHERE email = ? ORDER BY created').bind(email).all(),
      db.prepare('SELECT m.share, m.cid, m.vote, m.note, m.at FROM marks m JOIN shares s ON s.id = m.share WHERE s.email = ?').bind(email).all(),
    ]);
    return json(200, { shares: shares.map((s) => ({ ...s, notes: !!s.notes, off: !!s.off,
      marks: Object.fromEntries(marks.filter((m) => m.share === s.id).map((m) => [m.cid, { vote: m.vote || '', note: m.note || '', at: m.at }])) })) });
  }
  const body = request.method === 'DELETE' ? {} : await request.json().catch(() => ({}));
  if (request.method === 'POST') {
    const name = cleanName(body.name);
    if (!name) return fail(400, 'Say who the link is for.');
    const n = await db.prepare('SELECT COUNT(*) AS n FROM shares WHERE email = ?').bind(email).first();
    if (n.n >= MAX_SHARES) return fail(400, `You have ${MAX_SHARES} links already. Delete one you no longer need.`);
    const id = hex(6);
    await db.prepare('INSERT INTO shares (id, token, email, name, notes, off, created, seen) VALUES (?, ?, ?, ?, ?, 0, ?, NULL)')
      .bind(id, hex(16), email, name, body.notes ? 1 : 0, now).run();
    return json(200, { id });
  }
  const id = request.method === 'DELETE' ? url.searchParams.get('id') : body.id;
  const cur = await db.prepare('SELECT id, name, notes, off FROM shares WHERE id = ? AND email = ?').bind(String(id || ''), email).first();
  if (!cur) return fail(404, 'No such link');
  if (request.method === 'PATCH') {
    const flag = (k) => (typeof body[k] === 'boolean' ? +body[k] : cur[k]);
    await db.prepare('UPDATE shares SET name = ?, notes = ?, off = ? WHERE id = ?').bind(cleanName(body.name) || cur.name, flag('notes'), flag('off'), cur.id).run();
    return json(200, { ok: true });
  }
  if (request.method === 'DELETE') {
    await db.batch([db.prepare('DELETE FROM marks WHERE share = ?').bind(cur.id), db.prepare('DELETE FROM shares WHERE id = ?').bind(cur.id)]);
    return json(200, { ok: true });
  }
  return fail(405, 'Not allowed');
}

async function visitor(request, env, db, url, what) {
  const token = request.headers.get('x-share') || '';
  const share = /^[0-9a-f]{32}$/.test(token) ? await db.prepare('SELECT id, email, name, notes, seen FROM shares WHERE token = ? AND off = 0').bind(token).first() : null;
  if (!share) return fail(404, 'This link doesn’t work any more.');
  const { email } = share, notes = !!share.notes;
  const store = await readJson(db, email, 'cases');
  const cases = Array.isArray(store?.cases) ? store.cases : [];
  const has = (id) => cases.some((c) => c.id === id);
  // documents don't change under the same address (u), and the answer depends on the link
  const file = (bytes) => new Response(bytes, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'private, max-age=604800', vary: 'x-share' } });

  if (what === '/mark' && request.method === 'PUT') {
    const b = await request.json().catch(() => ({}));
    if (!has(b.id)) return fail(404, 'No such flat');
    const vote = b.vote === undefined ? null : ['yes', 'no'].includes(b.vote) ? b.vote : '';
    const note = b.note === undefined ? null : String(b.note).slice(0, MAX_NOTE);
    await db.prepare(`INSERT INTO marks (share, cid, vote, note, at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (share, cid) DO UPDATE SET vote = COALESCE(excluded.vote, vote), note = COALESCE(excluded.note, note), at = excluded.at`)
      .bind(share.id, b.id, vote, note, Date.now()).run();
    return json(200, { ok: true });
  }
  if (request.method !== 'GET') return fail(405, 'Not allowed');

  if (what === '' || what === '/') {
    const [model, { results: marks }, { results: photos }] = await Promise.all([
      readJson(db, email, 'model'),
      db.prepare('SELECT cid, vote, note FROM marks WHERE share = ?').bind(share.id).all(),
      db.prepare("SELECT k, u FROM docs WHERE email = ? AND del = 0 AND k LIKE 'photos:%'").bind(email).all(),
    ]);
    // the owner trying the link is not a visit
    if (Date.now() - (share.seen || 0) > 60000 && (await who(request, db, env)) !== email) await db.prepare('UPDATE shares SET seen = ? WHERE id = ?').bind(Date.now(), share.id).run();
    return json(200, {
      name: share.name,
      cases: sharedCases(store, notes),
      model: sharedModel(model),
      marks: Object.fromEntries(marks.map((m) => [m.cid, { vote: m.vote || '', note: m.note || '' }])),
      photos: Object.fromEntries(photos.map((p) => [p.k.slice(7), p.u]).filter(([id]) => mayPhoto(id))),
    });
  }
  // photos taken at a viewing (<id>.v) belong to the viewing notes
  function mayPhoto(id) { return has(id) || (notes && id.endsWith('.v') && has(id.slice(0, -2))); }
  const id = url.searchParams.get('id') || '';
  if (what === '/photos') {
    const b = mayPhoto(id) ? await readBytes(db, email, 'photos:' + id) : null;
    return b ? file(b) : fail(404, 'No such photos');
  }

  const fp = env.FP_DB;
  if (what === '/designs' || what === '/design') {
    const list = fp ? sharedDesigns(await designList(fp, email), cases) : [];
    if (what === '/designs') return json(200, { designs: list.map(({ id, u }) => ({ id, u })) });
    const b = list.some((d) => d.id === id) ? await readBytes(fp, email, 'project:' + id) : null;
    return b ? file(b) : fail(404, 'No such design');
  }
  // the owner's own furniture and bikes in those designs, by the ids the designs name
  if (what === '/items') {
    const ids = new Set((url.searchParams.get('ids') || '').split(',').filter(Boolean).slice(0, 200));
    const own = async (k, key) => { const l = fp && ids.size ? await readJson(fp, email, k) : null; return (Array.isArray(l) ? l : []).filter((x) => ids.has(x?.[key])); };
    const [items, bikes] = await Promise.all([own('myitems', 'kind'), own('mybikes', 'id')]);
    return json(200, { items, bikes });
  }
  return fail(404, 'Not found');
}
