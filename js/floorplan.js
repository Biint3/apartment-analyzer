// The flat's floor design from the Floor planner (floor-planner.kontoro.app), shown on its case page.
// The planner runs in a frame in a view-only mode (#embed=<design id>) and tells this page which designs
// there are (name, area, rooms) with postMessage. A design belongs to a flat when its name is the flat's
// address, which the planner's brochure import gives it, or when it is linked by hand on the case page.
// Both apps are on kontoro.app, so the frame sees the planner's own saved and synced designs.

import { storage, shareToken, sharedFetch } from './storage.js';

// ---------- matching (pure, tested in test/floorplan.test.mjs) ----------

// "Prøvegade Allé 12, st. th., 2400 København NV" -> { street: 'provegadealle12', unit: 'stth' }
export function addrKey(s) {
  const plain = String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ø/g, 'o').replace(/æ/g, 'ae');
  const parts = plain.split(',').map((x) => x.trim()).filter((x) => x && !/^\d{4}\b/.test(x)); // drop "2720 Vanløse"
  if (!parts.length) return null;
  const compact = (x) => x.replace(/[^a-z0-9]/g, '');
  // a floor written in the first part: "Prøvegade 12 st. th"
  const m = /^(.*?\d+\s?[a-z]?)\b\s+((?:st|stuen|kl|kld|\d{1,2})\.?\s*(?:tv|th|mf)?\.?)$/.exec(parts[0]);
  const street = compact(m ? m[1] : parts[0]);
  const unit = compact([m ? m[2] : '', ...parts.slice(1)].join(' ')).replace(/^stuen/, 'st').replace(/^kld/, 'kl');
  return street ? { street, unit } : null;
}

export const caseAddress = (c) => [c.f?.address, c.f?.postcode && `${c.f.postcode} ${c.f.city || ''}`].filter(Boolean).join(', ');

// The design for a case: the one linked by hand, else the one named after its address.
// how: 'linked' | 'address' | 'street' (same street and number, one of them without a floor) | null
export function matchDesign(c, designs) {
  const list = designs || [];
  const link = c.floorPlan?.id;
  if (link === 'none') return { design: null, how: 'none' };
  if (link) {
    const d = list.find((x) => x.id === link);
    if (d) return { design: d, how: 'linked' };
  }
  const k = addrKey(caseAddress(c));
  if (!k) return { design: null, how: null };
  const keyed = list.map((d) => ({ d, k: addrKey(d.name) })).filter((x) => x.k && x.k.street === k.street);
  const newest = (xs) => xs.sort((a, b) => (b.d.updated || 0) - (a.d.updated || 0))[0]?.d;
  const exact = newest(keyed.filter((x) => x.k.unit === k.unit));
  if (exact) return { design: exact, how: 'address' };
  const loose = keyed.filter((x) => !x.k.unit || !k.unit);
  if (loose.length === 1) return { design: loose[0].d, how: 'street' };
  return { design: null, how: null };
}

// The flat's own designs: its variants in the planner, all named after its address (oldest first).
export function variantsOf(c, designs) {
  const k = addrKey(caseAddress(c));
  if (!k) return [];
  return (designs || []).filter((d) => { const o = addrKey(d.name); return o && o.street === k.street && o.unit === k.unit; })
    .sort((a, b) => a.id.localeCompare(b.id));
}
export const variantName = (d, i) => d.variant || `Variant ${i + 1}`;

// The case of a flat, from its address (the planner's link #flat=<address>): the same street, number and
// floor; with loose, also the only case in that street and number when one of the two has no floor.
// One flat has one case, so a brochure for an address that already has a case fills that case.
export function caseForAddress(cases, address, { loose = false } = {}) {
  const k = addrKey(address);
  if (!k) return null;
  const keyed = (cases || []).map((c) => ({ c, k: addrKey(caseAddress(c)) })).filter((x) => x.k && x.k.street === k.street);
  const exact = keyed.find((x) => x.k.unit === k.unit);
  if (exact) return exact.c;
  if (!loose) return null;
  const near = keyed.filter((x) => !x.k.unit || !k.unit);
  return near.length === 1 ? near[0].c : null;
}

// ---------- the section on the case page ----------

const FP_DEFAULT = 'https://floor-planner.kontoro.app';
// another address for the planner (local development): localStorage 'aa.floorPlannerUrl'
const fpBase = () => { try { return (storage.getItem('aa.floorPlannerUrl') || FP_DEFAULT).replace(/\/+$/, ''); } catch { return FP_DEFAULT; } };
const fpOrigin = () => { try { return new URL(fpBase()).origin; } catch { return FP_DEFAULT; } };
const CACHE = 'apartment-analyzer.floorplans.v1';
const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const m2 = (n) => `${(Math.round(n * 10) / 10).toLocaleString('en-GB')} m²`;

let fpDesigns = (() => { try { return JSON.parse(storage.getItem(CACHE) || 'null'); } catch { return null; } })();
/** The designs the planner last reported (null until it has answered once in this browser). */
export const floorDesigns = () => fpDesigns;

// mount(): the section is built once and kept, so the frame is not reloaded when the case page redraws
let section = null, frame = null, current = null, heard = false, onLinkCb = null, onDesignsCb = null, waitTimer = 0;

const ROOM_ORDER = ['living', 'kitchen', 'dining', 'bedroom', 'office', 'bath', 'toilet', 'entry', 'hall', 'utility', 'storage', 'stairs', 'deck', 'garage', 'other'];

export function mountFloorPlan(host, { onLink, onDesigns }) {
  onLinkCb = onLink; onDesignsCb = onDesigns;
  if (section) { if (section.parentNode !== host) host.append(section); return; }
  section = document.createElement('section');
  section.className = 'floorplan';
  section.id = 'cfloorplan';
  section.innerHTML = `
    <div class="fphead">
      <h3>Floor plan</h3>
      <div class="fpactions">
        <label class="sel fppickwrap">Design <select id="fppick"></select></label>
        <button type="button" class="btn small" id="fpfull" title="Show the floor plan full screen">Full screen</button>
        <a class="btn small" id="fpopen" target="_blank" rel="noopener">Edit in Floor planner ↗</a>
      </div>
    </div>
    <p class="note fpmeta" id="fpmeta"></p>
    <div class="fpstage" id="fpstage">
      <div class="fploading" id="fploading"><span class="spin" aria-hidden="true"></span> Loading the floor plan…</div>
    </div>
    <ul class="fprooms" id="fprooms" aria-label="Rooms in the design"></ul>
    <div class="fpextra" id="fpextra"></div>
    <div class="fpempty" id="fpempty" hidden>
      <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 6h36v36H6zM6 24h16v-6M22 6v8M30 24h12M30 24v18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
      <div>
        <p><b>No floor design for this flat yet.</b></p>
        <p class="note" id="fpemptytext"></p>
        <div class="fpemptyact">
          <a class="btn solid" id="fpnew" target="_blank" rel="noopener">Make a floor design ↗</a>
          <label class="sel fplinkwrap">or show <select id="fplink"></select></label>
        </div>
      </div>
    </div>`;
  host.append(section);
  frame = document.createElement('iframe');
  frame.title = 'Floor plan';
  frame.allow = 'fullscreen';
  frame.src = `${fpBase()}/#${EMBED_AS}`;
  section.querySelector('#fpstage').prepend(frame);
  frame.addEventListener('load', () => {
    clearTimeout(waitTimer);
    waitTimer = setTimeout(() => { if (!heard) { heard = 'silent'; draw(); } }, 15000);
  });

  section.addEventListener('change', (e) => {
    if (e.target.id !== 'fppick' && e.target.id !== 'fplink') return;
    const v = e.target.value;
    onLinkCb?.(current, v === 'auto' ? null : { id: v });
  });
  section.querySelector('#fpfull').addEventListener('click', () => {
    const st = section.querySelector('#fpstage');
    if (document.fullscreenElement) document.exitFullscreen?.();
    else st.requestFullscreen?.().catch(() => {});
  });

  addEventListener('message', (e) => {
    if (e.origin !== fpOrigin() || e.source !== frame.contentWindow) return;
    const d = e.data;
    if (d?.source === 'floor-planner' && d.kind === 'ready' && shareToken) { sendSharedDesigns(); return; }
    if (!d || d.source !== 'floor-planner' || d.kind !== 'designs' || !Array.isArray(d.designs)) return;
    const designs = d.designs.filter((x) => x && typeof x.id === 'string').map((x) => ({
      id: x.id, name: String(x.name || ''), ...(x.variant ? { variant: String(x.variant).slice(0, 60) } : {}), updated: +x.updated || 0, floors: +x.floors || 1, area: +x.area || 0,
      rooms: (Array.isArray(x.rooms) ? x.rooms : []).map((r) => ({ name: String(r.name || ''), type: String(r.type || 'other'), area: +r.area || 0 })),
      ...cleanExtras(x),
    }));
    heard = true;
    const changed = JSON.stringify(designs) !== JSON.stringify(fpDesigns);
    fpDesigns = designs;
    if (changed) { try { storage.setItem(CACHE, JSON.stringify(designs)); } catch { /* full */ } onDesignsCb?.(); }
    shownId = d.shown || null;
    draw();
  });
}

let shownId = null;

// On a shared page the planner has no designs of its own to show: this page hands it the owner's (worker/share.js),
// and it keeps them in memory only (#embed-shared).
const EMBED_AS = shareToken ? 'embed-shared' : 'embed';
let sharedPlans = null;
async function sendSharedDesigns() {
  sharedPlans ||= (async () => {
    const list = (await (await sharedFetch('/designs')).json()).designs;
    const got = await Promise.all(list.map((d) => sharedFetch(`/design?id=${encodeURIComponent(d.id)}&u=${d.u}`).then((r) => r.json()).catch(() => null)));
    const projects = got.filter((p) => p && Array.isArray(p.floors));
    const pieces = projects.flatMap((p) => p.floors.flatMap((f) => f.furniture || []));
    const own = [...new Set(pieces.flatMap((x) => [String(x.kind).startsWith('c-') && x.kind, x.bikeId]).filter(Boolean))];
    const { items, bikes } = own.length ? await (await sharedFetch('/items?ids=' + encodeURIComponent(own.join(',')))).json() : { items: [], bikes: [] };
    return { projects, items, bikes };
  })();
  try {
    frame.contentWindow.postMessage({ source: 'apartment-analyzer', kind: 'designs', ...(await sharedPlans) }, fpOrigin());
  } catch (e) { console.warn(e); sharedPlans = null; heard = 'silent'; draw(); }
}

// The renovation budget and the sunlight the planner works out, checked (they come from another page)
export function cleanExtras(x) {
  const out = {};
  const n = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : 0);
  if (x.reno && typeof x.reno === 'object' && n(x.reno.high) > 0) {
    out.reno = { low: n(x.reno.low), high: n(x.reno.high), jobs: (Array.isArray(x.reno.jobs) ? x.reno.jobs : []).slice(0, 30).map((j) => ({ label: String(j?.label || '').slice(0, 80), low: n(j?.low), high: n(j?.high) })) };
  }
  if (x.sun && typeof x.sun === 'object' && Array.isArray(x.sun.rooms)) {
    const t = (v) => (typeof v === 'string' && /^\d\d:\d\d$/.test(v) ? v : '');
    out.sun = { north: n(x.sun.north), rooms: x.sun.rooms.slice(0, 30).map((r) => ({ name: String(r?.name || '').slice(0, 60), type: String(r?.type || 'other'), facing: String(r?.facing || '').slice(0, 12), dec: n(r?.dec), mar: n(r?.mar), jun: n(r?.jun), decFrom: t(r?.decFrom), decTo: t(r?.decTo) })) };
  }
  return out;
}
// The living room's sun (else the sunniest room's): { name, facing, dec, mar, jun } or null
export function mainSun(design) {
  const rooms = design?.sun?.rooms || [];
  if (!rooms.length) return null;
  return rooms.find((r) => r.type === 'living') || rooms.filter((r) => r.type !== 'deck').sort((a, b) => b.mar - a.mar)[0] || rooms[0];
}
const kk = (n) => (n >= 995000 ? `${(n / 1e6).toFixed(2).replace(/0$/, '')}m` : `${Math.round(n / 1000)}k`);
function extrasHtml(d) {
  const out = [];
  if (d.sun?.rooms?.length) {
    const h = (x) => `${x.toFixed(x < 10 ? 1 : 0)} h`;
    out.push(`<div class="fpsun"><b>☀ Direct sun</b> <span class="note">21 Dec · 20 Mar · 21 Jun</span><ul>${d.sun.rooms.map((r) => `<li class="${r.type === 'living' ? 'main' : ''}"><span>${escH(r.name)} <small>${escH(r.facing)}</small></span><span title="${r.decFrom ? `21 Dec ${r.decFrom}–${r.decTo}` : 'No direct sun on 21 Dec'}">${r.dec ? h(r.dec) : '–'} · ${r.mar ? h(r.mar) : '–'} · ${r.jun ? h(r.jun) : '–'}</span></li>`).join('')}</ul></div>`);
  }
  if (d.reno) out.push(`<div class="fpreno"><b>🔨 Renovation budget</b> ${kk(d.reno.low)}–${kk(d.reno.high)} kr <span class="note">${escH(d.reno.jobs.map((j) => j.label).join(', '))}</span></div>`);
  return out.join('');
}

/** Show the floor plan of case c (called whenever the case page is drawn). */
export function showFloorPlan(c) {
  current = c;
  draw();
}

function draw() {
  if (!section || !current) return;
  const c = current;
  const $s = (id) => section.querySelector('#' + id);
  const designs = fpDesigns || [];
  const { design, how } = matchDesign(c, designs);
  const base = fpBase();
  const want = `${base}/#${EMBED_AS}${design ? '=' + design.id : ''}`;
  if (frame.src !== want) frame.src = want; // only the hash changes: the planner swaps the design without reloading

  const others = designs.slice().sort((a, b) => a.name.localeCompare(b.name));
  // the flat's variants first (by their label), then every other design
  const variants = variantsOf(c, designs);
  const vIds = new Set(variants.map((d) => d.id));
  const opt = (d, label) => `<option value="${escH(d.id)}"${c.floorPlan?.id === d.id ? ' selected' : ''}>${escH(label)}</option>`;
  const opts = `<option value="auto"${!c.floorPlan ? ' selected' : ''}>${variants.length > 1 ? 'Latest edited variant' : how === 'address' || how === 'street' ? 'Found by address' : 'Find by address'}</option>` +
    (variants.length > 1
      ? `<optgroup label="This flat's variants">${variants.map((d, i) => opt(d, variantName(d, i))).join('')}</optgroup><optgroup label="Other designs">${others.filter((d) => !vIds.has(d.id)).map((d) => opt(d, d.name || 'Untitled design')).join('')}</optgroup>`
      : others.map((d) => opt(d, d.name || 'Untitled design')).join('')) +
    `<option value="none"${c.floorPlan?.id === 'none' ? ' selected' : ''}>No design</option>`;

  const pending = heard === false;
  $s('fpstage').hidden = !design && !pending;
  $s('fploading').hidden = design ? shownId === design.id || heard === 'silent' : !pending;
  $s('fpempty').hidden = !!design || pending;
  $s('fpopen').hidden = !design;
  $s('fpfull').hidden = !design;
  $s('fppick').innerHTML = opts;
  section.querySelector('.fppickwrap').hidden = !designs.length || (!design && !c.floorPlan);
  $s('fplink').innerHTML = '<option value="auto" selected>a design I made…</option>' + others.map((d) => `<option value="${escH(d.id)}">${escH(d.name || 'Untitled design')}</option>`).join('');
  section.querySelector('.fplinkwrap').hidden = !designs.length;

  if (design) {
    $s('fpopen').href = `${base}/#open=${encodeURIComponent(design.id)}`;
    const brochure = c.f?.area > 0 ? c.f.area : null;
    // the brochure's BBR area counts inner walls and a share of the stairs: the rooms come to about 80–95 % of it
    const ratio = brochure && design.area ? design.area / brochure : null;
    const vi = variants.findIndex((d) => d.id === design.id);
    $s('fpmeta').innerHTML = [
      variants.length > 1 && vi >= 0 ? `<b>${escH(variantName(design, vi))}</b>, variant ${vi + 1} of ${variants.length} (switch under Design)` : '',
      how === 'linked' && vi < 0 ? `Linked by hand: ${escH(design.name)}` : how === 'street' ? `Found by street and number: ${escH(design.name)}. If it is another flat in the building, choose the right design.` : '',
      design.area ? `${m2(design.area)} of floor in the rooms${brochure ? ` (the brochure's ${m2(brochure)} includes the walls)${ratio != null && (ratio < 0.72 || ratio > 1.05) ? ` <span class="fpwarn">${Math.round(ratio * 100)} % of it: check the design's scale</span>` : ''}` : ''}` : '',
      design.floors > 1 ? `${design.floors} floors` : '',
    ].filter(Boolean).join(' · ');
    const rooms = design.rooms.filter((r) => r.area > 0.5).sort((a, b) => ROOM_ORDER.indexOf(a.type) - ROOM_ORDER.indexOf(b.type) || b.area - a.area);
    $s('fprooms').innerHTML = rooms.map((r) => `<li class="t-${escH(r.type)}"><span>${escH(r.name)}</span> ${m2(r.area)}</li>`).join('');
    $s('fprooms').hidden = !rooms.length;
    $s('fpextra').innerHTML = extrasHtml(design);
  } else {
    $s('fpextra').innerHTML = '';
    $s('fpmeta').innerHTML = '';
    $s('fprooms').hidden = true;
    const addr = caseAddress(c);
    $s('fpnew').href = `${base}/#new=${encodeURIComponent(addr || 'New flat')}`;
    const kontoro = /(^|\.)kontoro\.app$/.test(location.hostname) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    $s('fpemptytext').innerHTML = shareToken ? (heard === 'silent' ? 'The floor plan could not be loaded.' : '') : heard === 'silent'
      ? `The Floor planner did not answer${kontoro ? '' : ' (designs show here on apartments.kontoro.app)'}. You can still make or open the design there.`
      : how === 'none'
        ? 'You chose to show no design for this flat.'
        : `Import the brochure's floor plan in the Floor planner: the design is named after this address${addr ? ` (${escH(addr)})` : ''}, so it shows up here by itself, in 2D and 3D, with its rooms and areas.`;
  }
}
