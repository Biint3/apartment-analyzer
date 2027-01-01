// Adds a flat to a synced account: runs the app's own brochure reader on the PDFs, applies an
// information sheet (all its fields), and uploads the case with its photos, so it shows up in
// Analysis cases on every device signed in with that email.
//
//   npm run build && node scripts/add-to-account.cjs --sheet private/<flat>/information-sheet.json private/<flat>/*.pdf
//
// The photos come from the broker's own listing page when the flat is for sale at Nybolig, Estate, home or EDC (all of them,
// the floor plan last: scripts/listing-photos.mjs), otherwise from the PDFs. A flat never ends up with fewer than it had.
// --drop 21,22 leaves out those pictures of the listing (stock photos of the area, say).
// --sheet is optional, so are the PDFs (but give at least one). --base defaults to https://apartments.kontoro.app.
// --out case.json writes the flat, photos included, to a cases file instead of uploading it: open the app's
// Analysis cases and drop the file there (or use Import cases). No token is needed for that.
// Authenticates with the Worker's IMPORT_TOKEN (see worker/sync.js): set SYNC_TOKEN, or let a proxy add the
// "Authorization: Bearer …" header for the host. A flat already in the account (same case number or address)
// is updated in place: its status, notes, bid and place on the map are kept.
// The reading happens in a local headless Chromium with outside services blocked (Playwright must be installed).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const base = (opt('--base') || 'https://apartments.kontoro.app').replace(/\/$/, '');
const sheetFile = opt('--sheet');
const outFile = opt('--out');
const drop = new Set((opt('--drop') || '').split(',').filter(Boolean).map(Number)); // pictures of the listing to leave out, counted from 1
const pdfs = args.map((f) => path.resolve(f));
if (!pdfs.length && !sheetFile) { console.error('usage: node scripts/add-to-account.cjs [--sheet sheet.json] brochure.pdf [...] [--drop 21,22] [--base URL]'); process.exit(2); }
const sheet = sheetFile ? JSON.parse(fs.readFileSync(sheetFile, 'utf8')) : null;
const KEY = 'apartment-analyzer.cases.v1';
const dist = path.join(__dirname, '..', 'dist');
const headers = process.env.SYNC_TOKEN ? { authorization: `Bearer ${process.env.SYNC_TOKEN}` } : {};

async function call(p, opts = {}) {
  const r = await fetch(base + '/api/' + p, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  const text = await r.text();
  if (!r.ok) { const e = new Error(`${r.status} ${text.slice(0, 300)}`); e.status = r.status; throw e; }
  return text;
}
const b64url = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const normAddr = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9æøå]/g, '');

// The flat's place on the map, from its listing on Boligsiden (the Worker matches the exact address), or null
async function findPin(c) {
  const { listingQuery } = await import('../js/listing.js');
  const q = listingQuery(c);
  if (!q) return null;
  const { raw } = JSON.parse(await call(`listing?${new URLSearchParams({ ...q, city: c.f.city || '', raw: '1' })}`));
  const at = raw?.case?.address?.coordinates || raw?.case?.coordinates;
  return Number.isFinite(at?.lat) && Number.isFinite(at?.lon) ? { lat: at.lat, lng: at.lon, source: 'address' } : null;
}

// The listing's whole gallery as data URLs, shrunk like the app's own photos, or [] (the brochure's photos are used)
async function findPhotos(c) {
  const [{ listingQuery }, { fetchGallery }] = await Promise.all([import('../js/listing.js'), import('./listing-photos.mjs')]);
  const q = listingQuery(c);
  if (!q) return [];
  const { raw } = JSON.parse(await call(`listing?${new URLSearchParams({ ...q, city: c.f.city || '', raw: '1' })}`));
  const g = raw?.case ? await fetchGallery(raw.case) : null;
  if (!g) return [];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const out = [];
    for (const [i, b] of [...g.photos, ...g.plans].entries()) {
      if (drop.has(i + 1)) continue;
      const plan = i >= g.photos.length;
      out.push(await page.evaluate(async ({ b64, long, q }) => {
        const img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
        const k = Math.min(1, long / Math.max(img.width, img.height));
        const cv = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
        const x = cv.getContext('2d');
        x.imageSmoothingQuality = 'high';
        x.drawImage(img, 0, 0, cv.width, cv.height);
        return cv.toDataURL('image/webp', q);
      }, { b64: b.toString('base64'), long: plan ? 1600 : 1280, q: plan ? 0.88 : 0.77 }));
    }
    console.log(`Listing: ${g.photos.length} photos and ${g.plans.length} floor plan${g.plans.length === 1 ? '' : 's'} from ${g.page}`);
    return out;
  } finally { await browser.close(); }
}

// The road noise there, from the national noise map, or null (the app then asks when it is next open)
async function findNoise(c) {
  const { noiseQuery, noiseUrl, mergeNoise, noiseSummary } = await import('../js/noise.js');
  const q = noiseQuery(c);
  if (!q) return null;
  const rec = mergeNoise(null, q, JSON.parse(await call(noiseUrl(q).replace('/api/', ''))));
  const s = noiseSummary({ ...c, roadNoise: rec });
  console.log(s ? `Road noise: ${s.day} (${s.word}), ${s.night} at night.` : 'Road noise: not mapped there.');
  return rec;
}

// 1. Read the flat in the app itself, locally
async function readLocally() {
  const server = http.createServer((req, res) => {
    const p = path.join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = p.endsWith(path.sep) ? path.join(p, 'index.html') : p;
    if (!file.startsWith(dist) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port, origin = `http://localhost:${port}`;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route((url) => !url.href.startsWith(origin), (r) => r.abort());
    await page.goto(`${origin}/#cases`);
    if (pdfs.length) {
      await page.setInputFiles('#pdffile', pdfs);
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('apartment-analyzer.cases.v1') || '{"cases":[]}').cases.length >= 1, null, { timeout: 120000 });
      // every PDF read and its photos stored: the status stops saying "Reading…"
      await page.waitForFunction(() => !/^Reading/.test(document.getElementById('casestatus')?.textContent || 'Reading'), null, { timeout: 300000 });
      await page.waitForTimeout(500);
    }
    if (sheet) {
      await page.goto(`${origin}/#review=${b64url(JSON.stringify(sheet))}`);
      await page.waitForSelector('#crvapply', { timeout: 20000 });
      await page.click('#crvapply'); // every changed field is ticked by default
      await page.waitForTimeout(500);
    }
    return await page.evaluate(async (k) => {
      const store = JSON.parse(localStorage.getItem(k));
      const c = store.cases.find((x) => x.id === store.selected) || store.cases[store.cases.length - 1];
      const blobs = await new Promise((resolve) => {
        const r = indexedDB.open('apartment-analyzer-photos', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('photos');
        r.onsuccess = () => { const g = r.result.transaction('photos').objectStore('photos').get(c.id); g.onsuccess = () => resolve(g.result || []); g.onerror = () => resolve([]); };
        r.onerror = () => resolve([]);
      });
      const urls = await Promise.all(blobs.map((b) => new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); })));
      return { c, photos: urls };
    }, KEY);
  } finally {
    await browser.close();
    server.close();
  }
}

(async () => {
  if (!outFile) console.log(`Signed in as ${JSON.parse(await call('sync')).email}.`);
  const { c, photos: fromPdf } = await readLocally();
  const gallery = await findPhotos(c).catch((e) => { console.error(`Listing photos failed, using the brochure's: ${e.message}`); return []; });
  // a brochure with more pictures than the listing would be unusual: look at them before mixing the two
  const photos = gallery.length ? gallery : fromPdf;
  if (!gallery.length) console.log('Photos from the brochure only: look for more on the listing, and check for portraits and adverts.');
  // outside services are blocked here, so the map pin is at best the postcode centre: the app looks the address up
  if (c.loc?.source !== 'manual') c.loc = null;
  console.log(`Read ${c.f.address || 'the flat'}: ${photos.length} photos${c.review ? ', information sheet applied' : ''}.`);
  if (outFile) {
    fs.writeFileSync(outFile, JSON.stringify({ version: 1, cases: [c], places: [], photos: photos.length ? { [c.id]: photos } : {} }));
    console.log(`Wrote ${outFile}: drop it on the app's Analysis cases, or use Import cases.`);
    return;
  }

  if (!c.loc) c.loc = await findPin(c).catch((e) => { console.error(`Map pin lookup failed: ${e.message}`); return null; });
  const noise = await findNoise(c).catch((e) => { console.error(`Road noise lookup failed (the app asks again when it is next open): ${e.message}`); return null; });
  if (noise) c.roadNoise = noise;
  const { bathSummary } = await import('../js/bath.js');
  console.log(`Bathroom: ${bathSummary(c)?.text || 'NOT in the sheet, add it (docs/brochure-analysis.md)'}.`);

  // 2. Merge it into the account's case list (retry if another device changes it meanwhile)
  for (let tries = 0; ; tries++) {
    const cur = JSON.parse(await call('sync')).docs.find((d) => d.k === 'cases');
    const store = cur && !cur.del ? JSON.parse(await call('sync/doc?k=cases')) : { cases: [] };
    store.cases = Array.isArray(store.cases) ? store.cases : [];
    const same = store.cases.find((x) => (c.d?.caseNo && x.d?.caseNo === c.d.caseNo) || (normAddr(c.f.address) && normAddr(x.f?.address) === normAddr(c.f.address)));
    let id = c.id;
    if (same) {
      id = same.id;
      if (!same.loc || same.loc.source === 'postcode') same.loc = c.loc || same.loc;
      if (!same.roadNoise && c.roadNoise) same.roadNoise = c.roadNoise;
      Object.assign(same, { f: { ...same.f, ...c.f, rent: same.f?.rent ?? c.f.rent }, d: c.d, file: c.file || same.file, review: c.review || same.review, links: [...(same.links || []), ...(c.links || []).filter((l) => !(same.links || []).some((m) => m.url === l.url))] });
    } else store.cases.push(c);
    try {
      await call(`sync/doc?k=cases${cur ? `&base=${cur.u}` : '&new=1'}`, { method: 'PUT', headers: { 'content-type': 'text/plain; charset=utf-8' }, body: JSON.stringify(store) });
      console.log(`${same ? 'Updated' : 'Added'} case ${store.cases.indexOf(same || c) + 1}: ${c.f.address}.`);
    } catch (e) {
      if (e.status === 409 && tries < 3) continue;
      throw e;
    }
    const pin = (same || c).loc;
    console.log(pin ? `On the map at ${pin.lat}, ${pin.lng} (${pin.source}).` : 'NOT on the map yet: the app looks the address up when it is next open; check that the pin appears.');
    // 3. Photos, under the case's id in the account
    if (photos.length) {
      const k = `photos:${id}`;
      const pc = JSON.parse(await call('sync')).docs.find((d) => d.k === k);
      const had = pc && !pc.del ? JSON.parse(await call(`sync/doc?k=${encodeURIComponent(k)}`)).length : 0;
      if (had >= photos.length) { console.log(`Kept the flat's ${had} photos (found ${photos.length}).`); break; }
      await call(`sync/doc?k=${encodeURIComponent(k)}${pc ? `&base=${pc.u}` : '&new=1'}`, { method: 'PUT', headers: { 'content-type': 'text/plain; charset=utf-8' }, body: JSON.stringify(photos) });
      console.log(`Uploaded ${photos.length} photos.`);
    }
    break;
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
