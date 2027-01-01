// Every photo of a flat, from its broker's own listing page. Brochures carry only a selection, and Boligsiden's API
// gives the first five. The broker's page is found from the listing's `providerCaseID` on Boligsiden:
// Nybolig, Estate, home and EDC are known; another broker gives null and the brochure's photos are used.
// The galleries hold the flat only: no broker portraits, shop fronts or adverts. The floor plan comes last.
const UA = { 'user-agent': 'apartment-analyzer (personal use)' };

const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
const slug = (s) => String(s ?? '').toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// The broker's page for a Boligsiden case, or null. The sites redirect to the right street by the case number.
export function brokerPage(c) {
  const id = String(c?.providerCaseID || ''), a = c?.address || {};
  let m;
  // office (4 digits), case (7), office with its prefix (6): 1234 0000567 991234 nyb
  if ((m = /^\d{4}(\d{7})(\d{6})nyb$/.exec(id))) return { broker: 'nybolig', url: `https://www.nybolig.dk/ejerlejlighed/${a.zipCode || 0}/x/n${m[2]}/n${m[2]}${m[1]}` };
  // the same at Estate, without the prefix in the address
  if ((m = /^\d{4}(\d{7})(\d{6})est$/.exec(id))) return { broker: 'estate', url: `https://www.estate.dk/ejerlejlighed/${a.zipCode || 0}/x/n${m[2]}/n${m[2]}${m[1]}` };
  // case, then the office (3 digits)
  if ((m = /^(\d{7,})\d{3}hom$/.exec(id))) return { broker: 'home', url: `https://home.dk/salg/lejligheder/x/sag-${m[1]}` };
  if (/^\d{8}$/.test(id) && /^EDC\b/i.test(c?.realtor?.name || '')) return { broker: 'edc', url: `https://www.edc.dk/alle-boliger/ejerlejlighed/${a.zipCode || 0}-${slug(a.cityName || a.city?.name) || 'x'}/x/${id}/` };
  return null;
}

// Nybolig's, Estate's and home's image ids: {"MediaDataId":123,"MediaPurposeId":22} in base64
const media = (b64) => { const m = /"MediaDataId":(\d+),"MediaPurposeId":(\d+)/.exec(Buffer.from(b64, 'base64').toString('latin1')); return m ? { id: m[1], purpose: +m[2] } : null; };

// The gallery in a broker's page: { photos: [url], plans: [url] }, in the page's order
export function readGallery(broker, html) {
  const photos = new Map(), plans = new Map();
  if (broker === 'nybolig' || broker === 'estate') {
    // the flat's own photos (22) are offered at full width; those of other flats on the page only as small cards
    for (const m of unescape(html).matchAll(/(https:\/\/(?:nybolig|estate)\.mindworking\.eu\/api\/mediaData\/mediaDataMediaPurposeId\/([\w=+-]+)\/imageHash\/\w+\/imageSize\/Assets\/inline\/True)([^"'\s]*)/g)) {
      const k = media(m[2]), url = `${m[1]}?bgcolor=ffffff&dpi=72&jq=85&tp=rgb&fo=1&w=1920`;
      if (k?.purpose === 24) plans.set(k.id, url);
      else if (k?.purpose === 22 && /[?&]w=1920\b/.test(m[3])) photos.set(k.id, url);
    }
  } else if (broker === 'home') {
    // Nuxt's data: a flat list whose numbers point at other entries
    const raw = /id="__NUXT_DATA__">([\s\S]*?)<\/script>/.exec(html)?.[1];
    const all = raw ? JSON.parse(raw) : [];
    const own = all.find((x) => x && !Array.isArray(x) && typeof x === 'object' && 'presentationMedia' in x) || {};
    const list = (key) => (Array.isArray(all[own[key]]) ? all[own[key]] : []).map((i) => all[all[i]?.url]).filter((u) => /^https:\/\/home\.mindworking\.eu\//.test(u));
    for (const [key, to] of [['presentationMedia', photos], ['floorPlanMedia', plans]]) {
      for (const u of list(key)) { const id = media(/PurposeId\/([^/]+)/.exec(u)?.[1] || '')?.id; if (id) to.set(id, `${u.split('?')[0]}?width=1600&quality=85`); }
    }
    // the same plan again as a tall page
    if (plans.size > 1) for (const k of [...plans.keys()].slice(1)) plans.delete(k);
  } else if (broker === 'edc') {
    const t = unescape(html), at = (size) => [...t.matchAll(new RegExp(`billeder\\.edc\\.dk/(edcmedia/\\d+/[\\w-]+/\\d+/[\\w-]{36})_${size}\\.jpg`, 'g'))].map((m) => m[1]);
    const big = new Set(at('Size3000x2000')); // photos come this large, floor plans don't
    for (const x of at('Size1920x1080')) (big.has(x) ? photos : plans).set(x, `https://billeder.edc.dk/${x}_Size1920x1080.jpg`);
    if (plans.size > 1) { const [first, ...rest] = [...plans]; plans.clear(); for (const [k, v] of [...rest, first]) plans.set(k, v); } // the drawing after the 3D view
  }
  return { photos: [...photos.values()], plans: [...plans.values()] };
}

// The pictures themselves: { page, photos, plans } of image Buffers, or null when the broker isn't known.
// One that doesn't arrive whole after three tries fails the lot: better the brochure's photos than a gap nobody sees.
export async function fetchGallery(c, get = fetch) {
  const at = brokerPage(c);
  if (!at) return null;
  const page = await get(at.url, { headers: UA });
  if (!page.ok) throw new Error(`${at.url} answered ${page.status}`);
  const g = readGallery(at.broker, await page.text());
  if (!g.photos.length) throw new Error(`no photos found on ${at.url}`);
  const one = async (u) => {
    for (let n = 1; ; n++) {
      try {
        const r = await get(u, { headers: UA });
        if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) throw new Error(`${u} answered ${r.status}`);
        return Buffer.from(await r.arrayBuffer());
      } catch (e) { if (n === 3) throw e; }
    }
  };
  const all = [];
  for (const u of [...g.photos, ...g.plans]) all.push(await one(u));
  return { page: page.url || at.url, photos: all.slice(0, g.photos.length), plans: all.slice(g.photos.length) };
}
