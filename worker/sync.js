// Email sign-in and cloud sync, shared by the Floor planner and the Apartment analyzer Workers
// (the same file is in both repositories: keep them identical).
//
// Sign-in: POST /api/auth/start {email} emails a 6-digit code; POST /api/auth/verify {email, code}
// sets an HttpOnly session cookie (180 days). GET /api/auth/me says who is signed in and whether
// sync is set up on this deployment; POST /api/auth/logout ends the session.
//
// Sync: every signed-in email has its own set of documents, each a key with a text body and a
// server stamp `u` (ms). GET /api/sync lists them; GET/PUT/DELETE /api/sync/doc?k=… reads, writes
// or deletes one (a delete leaves a tombstone so other devices delete it too). A write may carry
// ?base=<u>: if the document changed on the server since then, it answers 409 and the app merges.
//
// Needs, in wrangler.jsonc: a D1 database bound as SYNC_DB (tables are created on first use) and the
// var MAIL_FROM. The codes are sent by Resend (resend.com) when the secret RESEND_API_KEY is set, with
// MAIL_FROM on a domain verified there; otherwise by a Cloudflare send_email binding EMAIL, if there is
// one. Optional secret ALLOWED_EMAILS: a comma-separated list of the only emails that may sign in.
// Optional secrets IMPORT_TOKEN and IMPORT_EMAIL: a request with "Authorization: Bearer <IMPORT_TOKEN>"
// acts as IMPORT_EMAIL without a code, so scripts (scripts/add-to-account.*) can add to that account.
// Without SYNC_DB or a way to send, /api/auth/me answers { configured: false } and the app keeps
// working in the browser only.

const CODE_TTL = 10 * 60 * 1000;
const SESSION_TTL = 180 * 24 * 3600 * 1000;
const MAX_TRIES = 5;
const MAX_SENDS_PER_HOUR = 5; // per email
const MAX_SENDS_PER_IP_HOUR = 10;
const MAX_ACCOUNT = 200 * 1024 * 1024; // all of one email's documents
const MAX_DOC = 20 * 1024 * 1024;
const CHUNK = 1000 * 1000; // D1 caps a value at 2 MB
const KEY_RE = /^[\w.:@-]{1,200}$/;

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const fail = (status, error) => json(status, { error });

const enc = new TextEncoder();
async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
const normEmail = (e) => String(e || '').trim().toLowerCase();
const validEmail = (e) => e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

let ready = null;
export function schema(db) {
  if (!ready) {
    ready = db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS codes (email TEXT PRIMARY KEY, hash TEXT, exp INTEGER, tries INTEGER, sent INTEGER, since INTEGER)'),
      db.prepare('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, email TEXT, exp INTEGER)'),
      db.prepare('CREATE TABLE IF NOT EXISTS docs (email TEXT, k TEXT, u INTEGER, del INTEGER, size INTEGER, chunks INTEGER, PRIMARY KEY (email, k))'),
      db.prepare('CREATE TABLE IF NOT EXISTS chunks (email TEXT, k TEXT, i INTEGER, data BLOB, PRIMARY KEY (email, k, i))'),
      db.prepare('CREATE TABLE IF NOT EXISTS limits (id TEXT PRIMARY KEY, n INTEGER, since INTEGER)'),
    ]).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

function cookie(request, name) {
  const m = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}
function sessionCookie(request, value, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `sid=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function who(request, db, env) {
  const bearer = (request.headers.get('authorization') || '').match(/^Bearer\s+(\S+)$/i);
  if (bearer) {
    const token = String(env.IMPORT_TOKEN || '');
    return token.length >= 32 && env.IMPORT_EMAIL && sameText(bearer[1], token) ? normEmail(env.IMPORT_EMAIL) : null;
  }
  const sid = cookie(request, 'sid');
  if (!sid || !/^[0-9a-f]{64}$/.test(sid)) return null;
  const row = await db.prepare('SELECT email, exp FROM sessions WHERE id = ?').bind(await sha256(sid)).first();
  return row && row.exp > Date.now() ? row.email : null;
}

function allowed(env, email) {
  const list = String(env.ALLOWED_EMAILS || '').split(',').map(normEmail).filter(Boolean);
  return !list.length || list.includes(email);
}

/** Counts one more use of `id` in the current hour; false when that makes more than `max`. */
async function underLimit(db, id, max, now) {
  const row = await db.prepare('SELECT n, since FROM limits WHERE id = ?').bind(id).first();
  const fresh = !row || now - row.since > 3600 * 1000;
  const n = fresh ? 1 : row.n + 1;
  await db.prepare('INSERT OR REPLACE INTO limits (id, n, since) VALUES (?, ?, ?)').bind(id, n, fresh ? now : row.since).run();
  return n <= max;
}

const canSend = (env) => !!(env.MAIL_FROM && (env.RESEND_API_KEY || env.EMAIL));

async function sendCode(env, email, code, origin) {
  const app = env.APP_NAME || 'the app';
  const subject = `${code} is your sign-in code for ${app}`;
  const text = `Your sign-in code for ${app} is ${code}\n\nType it in the sign-in box at ${origin}. It works for 10 minutes.\nIf you didn't ask for it, ignore this email.`;
  if (env.RESEND_API_KEY) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: `${app} <${env.MAIL_FROM}>`, to: [email], subject, text }),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      const e = new Error(j.message || `Resend answered ${r.status}`);
      e.code = j.name || `HTTP_${r.status}`;
      throw e;
    }
    return;
  }
  await env.EMAIL.send({ from: { email: env.MAIL_FROM, name: app }, to: email, subject, text });
}

/** Handles /api/auth/* and /api/sync*; returns null for any other path. */
export async function handleSync(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^.*?(\/api\/(auth|sync)\b)/, '$1');
  if (!/^\/api\/(auth|sync)\b/.test(path)) return null;

  const db = env.SYNC_DB;
  const configured = !!(db && canSend(env));
  if (path === '/api/auth/me' && !configured) return json(200, { configured: false, email: null });
  if (!configured) return fail(503, 'Sync is not set up on this server yet.');

  // Only the app's own pages may call this (the session cookie is SameSite=Strict too).
  if (request.method !== 'GET') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return fail(403, 'Not allowed');
    const site = request.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin') return fail(403, 'Not allowed');
  }

  await schema(db);
  const now = Date.now();

  if (path === '/api/auth/me') return json(200, { configured: true, email: await who(request, db, env) });

  if (path === '/api/auth/start' && request.method === 'POST') {
    const { email: raw } = await request.json().catch(() => ({}));
    const email = normEmail(raw);
    if (!validEmail(email)) return fail(400, 'That doesn’t look like an email address.');
    if (!allowed(env, email)) return fail(403, 'This email can’t sign in here.');
    const row = await db.prepare('SELECT sent, since FROM codes WHERE email = ?').bind(email).first();
    const fresh = !row || now - row.since > 3600 * 1000;
    const sent = fresh ? 1 : row.sent + 1;
    if (sent > MAX_SENDS_PER_HOUR) return fail(429, 'Too many codes asked for. Try again in an hour.');
    const ip = request.headers.get('cf-connecting-ip') || 'local';
    if (!(await underLimit(db, 'ip:' + ip, MAX_SENDS_PER_IP_HOUR, now))) return fail(429, 'Too many codes asked for. Try again in an hour.');
    const code = randomCode();
    await db.prepare('INSERT OR REPLACE INTO codes (email, hash, exp, tries, sent, since) VALUES (?, ?, ?, 0, ?, ?)')
      .bind(email, await sha256(`${email}:${code}`), now + CODE_TTL, sent, fresh ? now : row.since).run();
    try {
      await sendCode(env, email, code, url.origin);
    } catch (e) {
      const c = e && e.code;
      console.error('send_email failed', c, e && e.message);
      const why = c === 'E_RECIPIENT_NOT_ALLOWED' || c === 'E_RECIPIENT_PLAN_RESTRICTED'
        ? 'This address isn’t a verified destination on the Cloudflare account yet.'
        : c === 'validation_error' && /domain/i.test(e.message || '') ? 'The sending domain isn’t verified in Resend yet.'
        : c === 'daily_quota_exceeded' || c === 'rate_limit_exceeded' ? 'Too many sign-in emails today. Try again tomorrow.'
        : 'The email could not be sent: ' + (e.message || c || 'unknown error');
      return fail(502, why);
    }
    return json(200, { ok: true });
  }

  if (path === '/api/auth/verify' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const email = normEmail(body.email), code = String(body.code || '').replace(/\D/g, '');
    const row = await db.prepare('SELECT hash, exp, tries FROM codes WHERE email = ?').bind(email).first();
    if (!row || !row.hash || row.exp < now) return fail(400, 'The code has expired. Ask for a new one.');
    if (row.tries >= MAX_TRIES) return fail(400, 'Too many wrong tries. Ask for a new code.');
    if (row.hash !== (await sha256(`${email}:${code}`))) {
      await db.prepare('UPDATE codes SET tries = tries + 1 WHERE email = ?').bind(email).run();
      return fail(400, 'That code is not right.');
    }
    const sid = randomHex(32);
    await db.batch([
      db.prepare("UPDATE codes SET hash = '', exp = 0 WHERE email = ?").bind(email),
      db.prepare('INSERT INTO sessions (id, email, exp) VALUES (?, ?, ?)').bind(await sha256(sid), email, now + SESSION_TTL),
      db.prepare('DELETE FROM sessions WHERE exp < ?').bind(now),
    ]);
    return json(200, { email }, { 'set-cookie': sessionCookie(request, sid, SESSION_TTL / 1000) });
  }

  if (path === '/api/auth/logout' && request.method === 'POST') {
    const sid = cookie(request, 'sid');
    if (sid) await db.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(sid)).run();
    return json(200, { ok: true }, { 'set-cookie': sessionCookie(request, '', 0) });
  }

  const email = await who(request, db, env);
  if (!email) return fail(401, 'Not signed in');

  if (path === '/api/sync' && request.method === 'GET') {
    const { results } = await db.prepare('SELECT k, u, del, size FROM docs WHERE email = ?').bind(email).all();
    return json(200, { email, docs: results.map((r) => ({ k: r.k, u: r.u, del: !!r.del, size: r.size })) });
  }

  if (path === '/api/sync/doc') {
    const k = url.searchParams.get('k') || '';
    if (!KEY_RE.test(k)) return fail(400, 'Bad key');
    const cur = await db.prepare('SELECT u, del, chunks FROM docs WHERE email = ? AND k = ?').bind(email, k).first();

    if (request.method === 'GET') {
      if (!cur || cur.del) return fail(404, 'No such document');
      const { results } = await db.prepare('SELECT data FROM chunks WHERE email = ? AND k = ? ORDER BY i').bind(email, k).all();
      const parts = results.map((r) => new Uint8Array(r.data));
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { out.set(p, at); at += p.length; }
      return new Response(out, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-sync-u': String(cur.u) } });
    }

    if (request.method === 'PUT' || request.method === 'DELETE') {
      const base = url.searchParams.get('base');
      if (base !== null && cur && String(cur.u) !== base) return json(409, { error: 'Changed elsewhere', u: cur.u, del: !!cur.del });
      if (base === null && cur && !cur.del && request.method === 'PUT' && url.searchParams.get('new') === '1') return json(409, { error: 'Exists', u: cur.u, del: false });
      const u = Math.max(now, (cur ? cur.u : 0) + 1);
      const stmts = [db.prepare('DELETE FROM chunks WHERE email = ? AND k = ?').bind(email, k)];
      let size = 0, n = 0;
      if (request.method === 'PUT') {
        const body = new Uint8Array(await request.arrayBuffer());
        if (body.length > MAX_DOC) return fail(413, 'Too large to sync (max 20 MB)');
        const used = await db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM docs WHERE email = ? AND k != ?').bind(email, k).first();
        if (used.n + body.length > MAX_ACCOUNT) return fail(413, 'Your account is full (200 MB). Delete some projects or photos.');
        size = body.length;
        for (let i = 0; i * CHUNK < body.length || i === 0; i++, n++) {
          stmts.push(db.prepare('INSERT INTO chunks (email, k, i, data) VALUES (?, ?, ?, ?)').bind(email, k, i, body.slice(i * CHUNK, (i + 1) * CHUNK).buffer));
        }
      }
      stmts.push(db.prepare('INSERT OR REPLACE INTO docs (email, k, u, del, size, chunks) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(email, k, u, request.method === 'DELETE' ? 1 : 0, size, n));
      await db.batch(stmts);
      return json(200, { u });
    }
  }

  return fail(404, 'Not found');
}
