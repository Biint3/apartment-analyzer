// /api/listing: a flat's listing on Boligsiden (the portal that carries every agent's listings), looked up by
// address: asking price, days on the market and its price changes. The app asks once a day per flat and keeps
// what it learns, so a price cut shows even when the portal forgets it. Boligsiden's public API needs no key.
// Only answers the app's own pages (or a signed-in script), and caches each answer for six hours.

export const API = 'https://api.boligsiden.dk';
const TTL = 6 * 3600;
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'private, max-age=600', ...extra } });

// compared without case, accents, spaces and punctuation
const norm = (x) => String(x ?? '').toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
// "st", "0", "stuen" are the same floor; "kl" the basement
const normFloor = (x) => { const s = norm(x); return s === '' ? '' : /^(st|stuen|0|ground)/.test(s) ? '0' : /^(kl|kld|kaelder|basement|-1)/.test(s) ? '-1' : s.replace(/sal$/, ''); };
const normDoor = (x) => norm(x).replace(/^(tv|venstre)$/, 'tv').replace(/^(th|hoejre)$/, 'th').replace(/^(mf|midt)$/, 'mf');

// the first of several possible keys that holds a value
const pick = (o, ...keys) => { for (const k of keys) { const v = k.split('.').reduce((x, p) => (x == null ? x : x[p]), o); if (v != null && v !== '') return v; } return null; };
const addrOf = (c) => ({
  road: pick(c, 'address.roadName', 'roadName', 'address.road', 'address.streetName'),
  number: pick(c, 'address.houseNumber', 'houseNumber', 'address.number'),
  floor: pick(c, 'address.floor', 'floor'),
  door: pick(c, 'address.door', 'door'),
  zip: pick(c, 'address.zipCode', 'zipCode', 'address.zip', 'address.postalCode'),
});
const dateOf = (e) => pick(e, 'date', 'createdAt', 'created', 'timestamp', 'eventDate', 'registeredDate', 'listingDate');
const priceOf = (e) => { const v = pick(e, 'priceCash', 'price', 'cashPrice', 'newPrice', 'amount', 'data.priceCash', 'data.price'); return typeof v === 'number' ? v : null; };

export function matchCase(cases, q) {
  const want = { road: norm(q.street), number: norm(q.number), floor: normFloor(q.floor), door: normDoor(q.door) };
  const hits = (cases || []).filter((c) => { const a = addrOf(c); return norm(a.road) === want.road && norm(a.number) === want.number; });
  if (!want.floor && !want.door) return hits.length === 1 ? hits[0] : null;
  return hits.find((c) => { const a = addrOf(c); return (!want.floor || normFloor(a.floor) === want.floor) && (!want.door || normDoor(a.door) === want.door); }) || null;
}

// The listing's facts from Boligsiden's case and its timeline
export function listingFacts(c, timeline, now = Date.now()) {
  const price = priceOf(c);
  const listed = pick(c, 'timeOnMarket.current.startDate', 'listingDate', 'createdAt', 'created', 'firstListedDate', 'dateAdded');
  let days = pick(c, 'daysOnMarket', 'timeOnMarket.current.days', 'timeOnMarket.days', 'daysListed', 'daysForSale');
  if (typeof days !== 'number' && listed && !isNaN(Date.parse(listed))) days = Math.max(0, Math.round((now - Date.parse(listed)) / 864e5));
  const total = pick(c, 'timeOnMarket.total.days', 'daysOnMarketTotal');
  const changes = [];
  for (const e of Array.isArray(timeline) ? timeline : []) {
    const p = priceOf(e), d = dateOf(e);
    if (p > 0 && d && !isNaN(Date.parse(d))) changes.push({ date: new Date(d).toISOString().slice(0, 10), price: p });
  }
  changes.sort((a, b) => a.date.localeCompare(b.date));
  const dedup = changes.filter((x, i) => i === 0 || x.price !== changes[i - 1].price);
  const slug = pick(c, 'address.slug', 'slug', 'addressSlug');
  const url = pick(c, 'caseUrl', 'url', 'boligsidenUrl') || (slug ? `https://www.boligsiden.dk/adresse/${slug}` : null);
  return {
    found: true, source: 'boligsiden', caseID: pick(c, 'caseID', 'caseId', 'id'), addressId: pick(c, 'address.addressID', 'addressID'),
    price, days: typeof days === 'number' ? days : null, totalDays: typeof total === 'number' ? total : null,
    listed: listed && !isNaN(Date.parse(listed)) ? new Date(listed).toISOString().slice(0, 10) : null,
    changePct: typeof c.priceChangePercentage === 'number' ? c.priceChangePercentage : null,
    changes: dedup, url: typeof url === 'string' && /^https:\/\//.test(url) ? url : null,
    agent: pick(c, 'realtor.name', 'realtorName', 'agent.name'),
    // what the portal knows about the flat (true/false), and the next open house
    balcony: typeof c.hasBalcony === 'boolean' || typeof c.hasTerrace === 'boolean' ? !!(c.hasBalcony || c.hasTerrace) : null,
    lift: typeof c.hasElevator === 'boolean' ? c.hasElevator : null,
    openHouse: typeof c.nextOpenHouse?.date === 'string' ? c.nextOpenHouse.date : null,
  };
}

// From Boligsiden's address record: { onMarket: true/false/null, sale: { price, date } | null (the newest normal
// sale in the public register), soldCase: date | null (the day the last listing ended as sold: the purchase
// agreement, "købsaftale underskrevet", weeks before the sale is registered) }
export function addressStatus(a) {
  const onMarket = typeof a?.isOnMarket === 'boolean' ? a.isOnMarket : null;
  const sc = a?.latestSoldCaseDescription?.date;
  const soldCase = typeof sc === 'string' && /^\d{4}-\d\d-\d\d/.test(sc) ? sc.slice(0, 10) : null;
  const regs = (Array.isArray(a?.registrations) ? a.registrations : []).filter((r) => r && r.amount > 0 && typeof r.date === 'string' && (!r.type || r.type === 'normal'));
  regs.sort((x, y) => y.date.localeCompare(x.date));
  return { onMarket, soldCase, sale: regs[0] ? { price: regs[0].amount, date: regs[0].date.slice(0, 10) } : null };
}

// Boligsiden's address page name for a flat: "kastanie-alle-3-0-tv-2720-vanloese" style (made-up example)
export function addressSlug(q) {
  const s = (x) => String(x ?? '').toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const floor = normFloor(q.floor);
  if (!q.city || !floor) return null;
  return [s(q.street), s(q.number), floor, s(q.door), q.postcode, s(q.city)].join('-');
}

// A flat's Boligsiden address id when the search never had it: read from its address page, and checked against the
// address record. null when it can't be found.
export async function findAddressId(q, get = getJson, getText = getPage) {
  const slug = addressSlug(q);
  if (!slug) return null;
  const html = await getText(`https://www.boligsiden.dk/adresse/${slug}`).catch(() => '');
  const ids = [...new Set(String(html).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || [])].slice(0, 6);
  for (const id of ids) {
    const a = await get(`${API}/addresses/${id}`).catch(() => null);
    if (a && matchCase([{ address: { roadName: a.roadName, houseNumber: a.houseNumber, floor: a.floor, door: a.door } }], q)) return { id, record: a };
  }
  return null;
}

async function getPage(url) {
  const r = await fetch(url, { headers: { accept: 'text/html', 'user-agent': 'apartment-analyzer (personal use)' }, cf: { cacheTtlByStatus: { '200-299': TTL, '300-599': 0 }, cacheEverything: true } });
  if (!r.ok) throw new Error(`Boligsiden answered ${r.status}`);
  return r.text();
}

export async function getJson(url) {
  const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'apartment-analyzer (personal use)' }, cf: { cacheTtlByStatus: { '200-299': TTL, '300-599': 0 }, cacheEverything: true } });
  if (!r.ok) throw new Error(`Boligsiden answered ${r.status}`);
  if (!/json/i.test(r.headers.get('content-type') || '')) throw new Error('Boligsiden sent a page, not data');
  return r.json();
}

// Boligsiden's case for an address ({street, number, floor, door, postcode}), or null: every flat for sale in the
// postcode (a terraced house can be an owner-occupied flat too), 100 at a time (a Copenhagen postcode has a few hundred at most). `get` fetches JSON (for tests).
export async function findListing(q, get = getJson) {
  let found = null, pages = 0;
  for (let page = 1; page <= 6 && !found; page++) {
    const p = new URLSearchParams({ zipCodes: q.postcode, addressTypes: 'condo,villa apartment,cooperative,terraced house', per_page: '100', page: String(page), sortBy: 'timeOnMarket', sortAscending: 'false' });
    const data = await get(`${API}/search/cases?${p}`);
    // an answer without a list of cases is a failure, not "not for sale"
    if (!Array.isArray(data?.cases)) throw new Error('Boligsiden sent no list of cases');
    const cases = data.cases;
    pages = page;
    found = matchCase(cases, q);
    if (cases.length < 100) break;
  }
  return { found, pages };
}

/** @param {Request} request @param {any} env @param {{ signedIn?: (r: Request) => Promise<boolean> }} [opts] */
export async function handleListing(request, env, opts = {}) {
  const url = new URL(request.url);
  if (!/\/api\/listing$/.test(url.pathname)) return null;
  if (request.method !== 'GET') return json({ error: 'GET only' }, 405);
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  const own = site === 'same-origin' || (origin && origin === url.origin);
  if (!own && !(opts.signedIn && (await opts.signedIn(request)))) return json({ error: 'Only for the app itself' }, 403);
  const q = Object.fromEntries(['street', 'number', 'floor', 'door', 'postcode', 'city'].map((k) => [k, (url.searchParams.get(k) || '').slice(0, 80)]));
  if (!q.street || !q.number || !/^\d{4}$/.test(q.postcode)) return json({ error: 'street, number and a four-digit postcode are needed' }, 400);

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(`${url.origin}/api/listing?${new URLSearchParams(q)}${url.searchParams.get('raw') ? '&raw=1' : ''}&addr=${encodeURIComponent((url.searchParams.get('addr') || '').slice(0, 40))}`);
  const hit = cache && !url.searchParams.get('fresh') ? await cache.match(key) : null;
  if (hit) return hit;

  let found = null, pages = 0;
  try {
    ({ found, pages } = await findListing(q));
  } catch (e) {
    return json({ error: String(e.message || e) }, 502);
  }
  let body;
  if (!found) {
    body = { found: false, source: 'boligsiden', pages };
    // Not in the search: ask the address record whether the flat is really off the market, and for a registered sale
    const addr = url.searchParams.get('addr') || '';
    if (/^[0-9a-f-]{36}$/i.test(addr)) {
      try { Object.assign(body, addressStatus(await getJson(`${API}/addresses/${addr}`))); } catch { body.onMarket = null; }
    } else {
      // never seen in the search: find the address record from Boligsiden's address page
      try { const hit = await findAddressId(q); if (hit) Object.assign(body, { addressId: hit.id }, addressStatus(hit.record)); } catch { /* no record */ }
    }
  }
  else {
    const id = pick(found, 'caseID', 'caseId', 'id');
    let timeline = [];
    try { const t = id ? await getJson(`${API}/cases/${encodeURIComponent(id)}/timeline`) : null; timeline = Array.isArray(t?.timeline) ? t.timeline : Array.isArray(t) ? t : []; } catch { /* the facts without the history */ }
    body = listingFacts(found, timeline);
    if (url.searchParams.get('raw')) body.raw = { case: found, timeline: timeline.slice(0, 20) };
  }
  const res = json(body, 200, { 'cache-control': `public, max-age=${TTL}` });
  if (cache) await cache.put(key, res.clone()).catch(() => {});
  return res;
}
