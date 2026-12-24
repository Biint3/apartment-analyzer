// Sold-flat watch: once a day (the Worker's cron trigger, wrangler.jsonc) every signed-in account's flats are
// looked up on Boligsiden, and the account gets an email when a flat it follows is no longer for sale. Boligsiden
// keeps the address record after the listing ends: when it shows a new sale in the public register, the email
// says "sold" with the price; otherwise "taken off the market" (usually sold: the deed reaches the register
// weeks later), and a second email follows once the sale is registered. Rejected flats are left out.
// The same run reports changes of a listed flat's asking price (cuts and rises).
// What was last seen per flat is kept in the D1 table `watch` (the cases document itself is not touched). The news
// waits in `watch_outbox` until its email has gone out, so a failed email is sent again the next morning.

import { API, findListing, getJson, findAddressId } from './listing.js';
import { listingQuery } from '../js/listing.js';

const DAY = 864e5;
const LATE_SALE_DAYS = 120; // how long after a listing ends a registered sale is still looked for
const MAX_FETCHES = 40; // Boligsiden requests per run (a Worker may make 50 on the free plan)

let ready = null;
function schema(db) {
  if (!ready) {
    ready = db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS watch (email TEXT, cid TEXT, state TEXT, case_id TEXT, address_id TEXT, price INTEGER, since TEXT, checked TEXT, PRIMARY KEY (email, cid))'),
      db.prepare('CREATE TABLE IF NOT EXISTS watch_outbox (email TEXT, cid TEXT, kind TEXT, body TEXT, created TEXT, PRIMARY KEY (email, cid, kind))'),
    ]).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// "Prøvevej 12, 3. th" for the email
const addressOf = (c) => [c.f?.address, c.f?.postcode].filter(Boolean).join(', ') || c.f?.name || 'A flat';
const kr = (n) => Math.round(n).toLocaleString('en-GB').replace(/,/g, '.') + ' kr';
const pick = (o, ...keys) => { for (const k of keys) { const v = k.split('.').reduce((x, p) => (x == null ? x : x[p]), o); if (v != null && v !== '') return v; } return null; };

/** The newest sale registered on or after `since` (YYYY-MM-DD) in a Boligsiden address record, or null. */
export function saleSince(address, since) {
  const regs = Array.isArray(address?.registrations) ? address.registrations : [];
  return regs.filter((r) => r && typeof r.date === 'string' && r.date.slice(0, 10) >= since && r.amount > 0 && (!r.type || r.type === 'normal'))
    .sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}

/**
 * What one day's look at one flat means. `prev` is the flat's watch row (or null), `found` Boligsiden's case for
 * it (or null), `address` its address record when the listing is gone (or null), `seenListed` the first day the
 * app itself saw the listing (from c.listing), so the first run already knows the flats that were for sale.
 * Returns { row, notice } where notice is null or { kind: 'sold' | 'gone' | 'sale', price?, date? }.
 */
export function step(prev, found, address, seenListed, today) {
  const was = prev?.state || (seenListed ? 'listed' : null);
  const since = prev?.state === 'listed' ? prev.since : seenListed;
  if (found && !/sold|solgt/i.test(String(found.status || ''))) {
    const price = typeof found.priceCash === 'number' && found.priceCash > 0 ? found.priceCash : prev?.price ?? null;
    // a new asking price on a flat already followed (not on the first look, when there is nothing to compare)
    const changed = prev?.state === 'listed' && prev.price > 0 && price > 0 && price !== prev.price;
    return { row: { state: 'listed', case_id: pick(found, 'caseID', 'caseId', 'id'), address_id: pick(found, 'address.addressID', 'addressID'), price, since: was === 'listed' && since ? since : today }, notice: changed ? { kind: 'price', from: prev.price, to: price } : null };
  }
  const base = { case_id: prev?.case_id || (found && pick(found, 'caseID')) || null, address_id: prev?.address_id || (found && pick(found, 'address.addressID')) || null, price: prev?.price ?? null };
  const back90 = new Date(Date.parse(today) - 90 * DAY).toISOString().slice(0, 10);
  // the day Boligsiden says the last listing ended as sold (purchase agreement signed), if on or after `from`
  const agreedSince = (from) => { const d = address?.latestSoldCaseDescription?.date; return address?.isOnMarket === false && typeof d === 'string' && d.slice(0, 10) >= from ? d.slice(0, 10) : null; };
  if (was === 'listed') {
    // a sale registered after the listing started (no earlier than 90 days back when the start is unknown)
    const from = since && since < today ? since : back90;
    const sale = saleSince(address, from), agreed = agreedSince(from);
    if (sale || found || agreed) return { row: { ...base, state: 'sold', since: today }, notice: { kind: 'sold', price: sale?.amount ?? null, date: sale?.date?.slice(0, 10) ?? null, agreed } };
    // only out of the search: no news until the address record confirms it is off the market (a gap in the
    // search, a record that could not be read, or no address id yet are not a sale)
    if (address?.isOnMarket !== false) return { row: { ...base, state: 'listed', since: since || today }, notice: null };
    return { row: { ...base, state: 'gone', since: today }, notice: { kind: 'gone' } };
  }
  if (was === 'gone' && prev?.since && Date.parse(today) - Date.parse(prev.since) <= LATE_SALE_DAYS * DAY) {
    const sale = saleSince(address, new Date(Date.parse(prev.since) - 60 * DAY).toISOString().slice(0, 10));
    if (sale) return { row: { ...base, state: 'sold', since: today }, notice: { kind: 'sale', price: sale.amount, date: sale.date.slice(0, 10) } };
  }
  // a flat never seen for sale whose listing Boligsiden says ended as sold in the last 90 days
  if (!was || was === 'unlisted') {
    const agreed = agreedSince(back90);
    if (agreed) return { row: { ...base, state: 'sold', since: today }, notice: { kind: 'sold', agreed } };
    if (base.address_id) return { row: { ...base, state: 'unlisted', since: prev?.since || today }, notice: null };
  }
  return { row: prev ? { ...base, state: prev.state, since: prev.since } : null, notice: null };
}

/** The first day the app saw the flat's listing (c.listing), or null when it never did. */
export function seenListed(c) {
  const l = c?.listing;
  if (!l?.found) return null; // never seen, or already gone when the app looked (the case page shows that)
  const days = [l.listed, l.seen?.[0]?.date, l.history?.[0]?.date, l.checked?.slice(0, 10)].filter((d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d/.test(d));
  return days.sort()[0]?.slice(0, 10) || null;
}

const pct = (from, to) => `${to < from ? '−' : '+'}${Math.abs((to / from - 1) * 100).toFixed(1).replace('.', ',')} %`;

/** The email's subject and text for an account's notices: [{ flat or c, kind, price, date, agreed, from, to }]. */
export function noticeMail(items, origin) {
  const name = (x) => x.flat || addressOf(x.c);
  const prices = items.filter((x) => x.kind === 'price');
  const ends = items.filter((x) => x.kind !== 'price');
  const priceLine = (x) => `• ${name(x)}: ${kr(x.from)} → ${kr(x.to)} (${pct(x.from, x.to)}${x.to < x.from ? ', price cut' : ', price raised'})`;
  const line = (x) => {
    const a = name(x);
    const was = x.askPrice ? ` (asking ${kr(x.askPrice)})` : '';
    if (x.agreed && !x.price) return `• ${a}${was} has been sold: the purchase agreement was signed on ${x.agreed} (Boligsiden). The sale shows in the public register a few weeks later.`;
    if (x.kind === 'gone') return `• ${a}${was} is no longer for sale on Boligsiden. It was most likely sold; the sale shows in the public register a few weeks later, and you'll get another email then.`;
    return `• ${a}${was} has been sold${x.price ? ` for ${kr(x.price)}` : ''}${x.date ? ` (registered ${x.date})` : ''}.`;
  };
  const sold = ends.filter((x) => x.kind !== 'gone').length;
  const short = (x) => name(x).split(',')[0];
  const endSubject = ends.length === 1 ? `${short(ends[0])} ${ends[0].kind === 'gone' ? 'is off the market' : 'has been sold'}`
    : ends.length ? `${ends.length} of your flats are ${sold === ends.length ? 'sold' : 'off the market'}` : '';
  const priceSubject = prices.length === 1 ? `${short(prices[0])}: ${prices[0].to < prices[0].from ? 'price cut' : 'new price'} ${pct(prices[0].from, prices[0].to)}`
    : prices.length ? `${prices.length} of your flats have a new price` : '';
  const subject = [endSubject, priceSubject].filter(Boolean).join(' · ');
  const parts = [ends.length ? ends.map(line).join('\n\n') : '', prices.length ? `New asking prices on Boligsiden:\n${prices.map(priceLine).join('\n')}` : ''].filter(Boolean);
  const text = `${parts.join('\n\n')}\n\nYour cases: ${origin}\n\nThe Apartment analyzer checks your flats on Boligsiden every morning. A flat you mark as Discarded is no longer checked.`;
  return { subject, text };
}

async function getPageText(url) {
  const r = await fetch(url, { headers: { accept: 'text/html', 'user-agent': 'apartment-analyzer (personal use)' } });
  if (!r.ok) throw new Error(`Boligsiden answered ${r.status}`);
  return r.text();
}

async function sendMail(env, to, { subject, text }) {
  const app = env.APP_NAME || 'Apartment analyzer';
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: `${app} <${env.MAIL_FROM}>`, to: [to], subject, text }),
  });
  if (!r.ok) throw new Error(`Resend answered ${r.status}`);
}

async function readDoc(db, email, k) {
  const { results } = await db.prepare('SELECT data FROM chunks WHERE email = ? AND k = ? ORDER BY i').bind(email, k).all();
  return results.map((r) => new TextDecoder().decode(new Uint8Array(r.data))).join('');
}

/**
 * The daily run. Options for tests and a dry run: get (Boligsiden JSON), send (an email), today, dry (no writes,
 * no emails). Returns a report: [{ email, flat, state, notice }].
 */
export async function runWatch(env, { get = getJson, send = (to, m) => sendMail(env, to, m), today = new Date().toISOString().slice(0, 10), dry = false, origin = 'https://apartments.kontoro.app' } = {}) {
  const db = env.SYNC_DB;
  if (!db) return [];
  await schema(db);
  let fetches = 0;
  const memo = new Map();
  const limited = (url) => {
    if (!memo.has(url)) {
      if (++fetches > MAX_FETCHES) return Promise.reject(new Error('Too many lookups for one run'));
      memo.set(url, get(url));
    }
    return memo.get(url);
  };
  const report = [];
  const { results: owners } = await db.prepare("SELECT email FROM docs WHERE k = 'cases' AND del = 0").all();
  for (const { email } of owners) {
    let cases = [];
    try { cases = JSON.parse(await readDoc(db, email, 'cases'))?.cases || []; } catch { continue; }
    const { results: rows } = await db.prepare('SELECT * FROM watch WHERE email = ?').bind(email).all();
    const prevOf = new Map(rows.map((r) => [r.cid, r]));
    for (const c of cases) {
      const q = c && c.id && c.status !== 'rejected' ? listingQuery(c) : null;
      if (!q) continue;
      const prev = prevOf.get(c.id) || null;
      if (prev?.state === 'sold') continue; // nothing more to learn
      try {
        const { found } = await findListing(q, limited);
        let addrId = !found || /sold|solgt/i.test(String(found.status || '')) ? prev?.address_id || c.listing?.addressId || (found && pick(found, 'address.addressID')) : null;
        let address = addrId ? await limited(`${API}/addresses/${encodeURIComponent(addrId)}`).catch(() => null) : null;
        if (!found && !addrId && c.f?.city) {
          // never in the search: find its address record from Boligsiden's address page
          const hit = await findAddressId({ ...q, city: c.f.city }, limited, (u) => (++fetches > MAX_FETCHES ? Promise.reject(new Error('Too many lookups')) : getPageText(u))).catch(() => null);
          if (hit) { addrId = hit.id; address = hit.record; }
        }
        const { row, notice } = step(prev ? prev : addrId ? { state: null, address_id: addrId } : null, found, address, seenListed(c), today);
        report.push({ email, flat: addressOf(c), state: row?.state || 'not listed', notice: notice?.kind || null, ...(notice?.kind === 'price' ? { from: notice.from, to: notice.to } : {}) });
        if (notice && !dry) {
          // into the outbox first: the email goes out from there, and stays there until it has gone
          const item = { flat: addressOf(c), ...notice, askPrice: notice.kind === 'price' ? null : row?.price || c.listing?.price || null };
          const old = notice.kind === 'price' ? await db.prepare('SELECT body FROM watch_outbox WHERE email = ? AND cid = ? AND kind = ?').bind(email, c.id, 'price').first() : null;
          if (old) { try { item.from = JSON.parse(old.body).from ?? item.from; } catch { /* keep this one */ } } // unsent cut + new cut: one line, first price to last
          if (item.kind !== 'price' || item.from !== item.to) {
            await db.prepare('INSERT OR REPLACE INTO watch_outbox (email, cid, kind, body, created) VALUES (?, ?, ?, ?, ?)').bind(email, c.id, notice.kind, JSON.stringify(item), today).run();
          } else await db.prepare('DELETE FROM watch_outbox WHERE email = ? AND cid = ? AND kind = ?').bind(email, c.id, 'price').run();
        }
        if (row && !dry) {
          await db.prepare('INSERT OR REPLACE INTO watch (email, cid, state, case_id, address_id, price, since, checked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(email, c.id, row.state, row.case_id || null, row.address_id || null, row.price ?? null, row.since || today, today).run();
        }
      } catch (e) {
        report.push({ email, flat: addressOf(c), state: 'error', notice: null, error: String(e.message || e) });
        if (fetches > MAX_FETCHES) break;
      }
    }
    if (!dry && env.RESEND_API_KEY && env.MAIL_FROM) {
      // everything waiting for this account, today's news and any an earlier email failed to deliver
      const { results: queued } = await db.prepare('SELECT cid, kind, body FROM watch_outbox WHERE email = ? ORDER BY created').bind(email).all();
      const items = queued.map((r) => { try { return JSON.parse(r.body); } catch { return null; } }).filter(Boolean);
      if (items.length) {
        try {
          await send(email, noticeMail(items, origin));
          await db.batch(queued.map((r) => db.prepare('DELETE FROM watch_outbox WHERE email = ? AND cid = ? AND kind = ?').bind(email, r.cid, r.kind)));
        } catch (e) { console.error('watch mail failed, kept for tomorrow', e && e.message); }
      }
    }
  }
  return report;
}

/** GET /api/watch (import token only): today's run without writes or emails, for checking. */
export async function handleWatch(request, env, signedIn) {
  const url = new URL(request.url);
  if (!/\/api\/watch$/.test(url.pathname)) return null;
  const head = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  if (!(await signedIn(request))) return new Response(JSON.stringify({ error: 'Not allowed' }), { status: 403, headers: head });
  const report = await runWatch(env, { dry: url.searchParams.get('run') !== '1', origin: url.origin });
  return new Response(JSON.stringify({ report }), { headers: head });
}
