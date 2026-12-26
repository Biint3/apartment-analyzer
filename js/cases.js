import { pdfLines, parseBrochure } from './brochure.js';
import { linePrices } from './pline.js';
import { caseFromBrochure, caseInputs, analyzeCase, bidColumns, analyzeBid, bidWorth, maxPrice, normUrl, linkLabel, listingSearchUrl, validCases, postcodeCentre, streetPart, addressSearchUrls, pickAddress, haversine, routeKey, directionsUrl, weekdayMorning, transitUrl, parseTransit } from './cases-core.js';
import { CPH_LAND } from './basemap.js';
import { POSTCODE_AREAS } from './postcodes.js';
import { bus, modelLink, storageTrouble, storeText, whenIdle } from './bus.js';
import { merge3, sameData, assignInto } from './merge.js';
import { scenarioInputs, scenarioNote } from './outlook.js';
import { project } from './engine.js';
import { planHome, planUrl } from './planlink.js';
import { TOPICS, TOPIC_STATUS, CHECK_STATUS, VERDICTS, REVIEW_FIELDS, cleanReview, parseReviewText, findCaseFor, fieldChanges, reviewFromHash, reviewPrompt, claudeUrl } from './review.js';
import { enLabel, enHeatingType, enSentences, googleTranslate } from './danish.js';
import { mountFloorPlan, showFloorPlan, matchDesign, floorDesigns, mainSun, caseForAddress } from './floorplan.js';
import { WEIGHTS, FEATURES, rulesFor, fitScore, guessFeatures, featureOf, flatFloor, floorName } from './fit.js';
import { VIEWING_CHECKS, viewingRooms, viewingScore, viewingProgress, viewingText } from './viewing.js';
import { listingQuery, listingUrl, listingDue, mergeListing, listingSummary, applySold } from './listing.js';
import { BATH_TYPES, BATH_STATES, bathOf, bathSummary } from './bath.js';
import { noiseQuery, noiseUrl, noiseDue, mergeNoise, noiseSummary, NOISE_NOTE } from './noise.js';
import { storage } from './storage.js';
import { guest, markOf, setMark, markState } from './guest.js';
import { marksFor, openShare } from './share.js';
import { extractPhotos, MAX_PHOTOS, setSharedPhotos, photosGet, photosPut, photosDelete, photosIds, photosKept, blobToDataUrl, dataUrlToBlob } from './photos.js';

/* global L, pdfjsLib */
{
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nf = (n) => (n == null || !isFinite(n) ? '–' : Math.round(n).toLocaleString('en-GB'));
const kr = (n) => (n == null || !isFinite(n) ? '–' : nf(n) + ' kr');
const krs = (n) => (n == null || !isFinite(n) ? '–' : (n > 0 ? '+' : n < 0 ? '−' : '') + kr(Math.abs(n)));
const krk = (n) => { const a = Math.abs(n), sg = n < 0 ? '−' : n > 0 ? '+' : ''; return a >= 995000 ? sg + (a / 1e6).toFixed(1) + 'm' : sg + Math.round(a / 1000) + 'k'; };
const pct = (x, d = 1) => (x == null || !isFinite(x) ? '–' : (x * 100).toFixed(d) + ' %');

const STATUSES = [['new', 'New'], ['shortlist', 'Shortlisted'], ['viewing', 'Viewing booked'], ['bid', 'Bid made'], ['rejected', 'Discarded'], ['sold', 'Sold']];
// discarded (stored as 'rejected') and sold flats are out of the running: left out of the headline, the best/worst marks and browsing
const inactive = (c) => c.status === 'rejected' || c.status === 'sold';
// which flats the table and the map show (ui.list): 'active' (all but sold, the default), 'sold' or 'all'
const visible = (c) => (ui.list === 'all' ? true : ui.list === 'fav' ? isFav(c) : ui.list === 'sold' ? c.status === 'sold' : c.status !== 'sold');
// ♥ from the people the list is shared with; on a shared page, the visitor's own
const isFav = (c) => (guest ? markOf(c.id).vote === 'yes' : marksFor(c.id).some((m) => m.vote === 'yes'));
const statusName = (s) => (STATUSES.find(([k]) => k === s) || STATUSES[0])[1];
const statusOptions = (c) => STATUSES.map(([k, n]) => `<option value="${k}"${k === (c.status || 'new') ? ' selected' : ''}>${n}</option>`).join('');
// the model's "Sell at the end of year", capped at its "Years to project"
const atYear = () => { const m = modelLink.inputs(); return Math.min(Math.max(1, Math.round(m.saleYear || 10)), Math.max(1, Math.round(m.horizon || 10))); };

// ---------- state ----------
const KEY = 'apartment-analyzer.cases.v1';
let store = { cases: [], selected: null, sort: ['n', 1], places: [], bikeKmh: 18, rentMode: 'same', rentArea: null, rankStyle: 'marks', view: 'overview', shownCols: null, picked: [], comparing: false, fit: {} };
let seen = null; // the stored text this page last read or wrote: another tab or a sync may have stored something else since
const START = structuredClone(store);
try {
  seen = storage.getItem(KEY);
  const saved = JSON.parse(seen || 'null');
  if (saved && validCases(saved.cases)) store = { ...store, ...saved };
} catch { /* storage unavailable */ }
function tidy(s) {
  if (!Array.isArray(s.places)) s.places = [];
  if (!Array.isArray(s.picked)) s.picked = [];
  if (!s.fit || typeof s.fit !== 'object') s.fit = {};
  // the colour scale was on for everyone: the new marks replace it, unless it had been switched off
  if (!['marks', 'tint', 'off'].includes(s.rankStyle)) s.rankStyle = s.rankColours === false ? 'off' : 'marks';
  delete s.rankColours;
  // a choice of columns made before there was a road noise column gets it once; it can be ticked off again
  if (!s.noiseCol) { s.noiseCol = true; if (Array.isArray(s.shownCols) && s.shownCols.length && !s.shownCols.includes('noise')) s.shownCols.push('noise'); }
  // the same for the bathroom column
  if (!s.bathCol) { s.bathCol = true; if (Array.isArray(s.shownCols) && s.shownCols.length && !s.shownCols.includes('bath')) s.shownCols.push('bath'); }
  // and for the washing machine
  if (!s.washerCol) { s.washerCol = true; if (Array.isArray(s.shownCols) && s.shownCols.length && !s.shownCols.includes('washer')) s.shownCols.push('washer'); }
  // and for the dishwasher
  if (!s.dishwasherCol) { s.dishwasherCol = true; if (Array.isArray(s.shownCols) && s.shownCols.length && !s.shownCols.includes('dishwasher')) s.shownCols.push('dishwasher'); }
  // information sheets as stored are checked like pasted ones
  for (const c of s.cases) { if (c.review !== undefined) { const r = cleanReview(c.review); if (r) c.review = r; else delete c.review; } }
  return s;
}
tidy(store);
const readStored = (text) => { try { const s = JSON.parse(text); return s && validCases(s.cases) ? tidy({ ...structuredClone(START), ...s }) : null; } catch { return null; } };
// Take in what another tab or a sync has stored, next to the changes made here (merge.js). The flats stay the
// same objects, and the flat you have open stays open.
function absorb() {
  const stored = storage.getItem(KEY);
  if (stored === null || stored === seen) return;
  const theirs = readStored(stored);
  if (!theirs) return;
  const mine = JSON.parse(JSON.stringify(store));
  const merged = { ...merge3(readStored(seen) || START, mine, theirs), selected: mine.selected };
  seen = stored;
  if (sameData(merged, mine)) return;
  assignInto(store, merged);
  redraw();
}
const save = () => {
  try {
    absorb();
    const text = JSON.stringify(store);
    storeText(KEY, text);
    seen = text;
    storageTrouble('analysis cases', false);
    dispatchEvent(new Event('aa:saved'));
  } catch (e) { console.warn(e); storageTrouble('analysis cases', true); }
};
addEventListener('storage', (e) => { if (e.key === KEY) absorb(); });
addEventListener('aa:stored', (e) => { if (e.detail === KEY) absorb(); });
// show what came in, once you are not typing
let redrawing = false;
const photosDue = new Set();
function redraw() {
  dirty = true;
  if (redrawing) return;
  redrawing = true;
  whenIdle(async () => {
    redrawing = false;
    const due = new Set(photosDue);
    photosDue.clear();
    for (const c of store.cases) if (!photoUrls.has(c.id)) due.add(c.id);
    for (const id of due) await loadPhotos(id);
    whenIdle(() => {
      $('bikespeed').value = $('bikeslider').value = bikeKmh();
      showCount(); renderPlaces(); renderPlaceMarkers();
      dirty = true;
      placeMissing().then(refreshNoise); // a flat added elsewhere (another device, a script) may have no pin or noise level yet
      if (!isCases()) return;
      if ($('casesview').classList.contains('vmode') && byId(store.selected)) renderViewing(byId(store.selected));
      else { refreshKeepingFocus(); renderFitBox(); }
    });
  });
}
addEventListener('aa:photos', (e) => { photosDue.add(e.detail); redraw(); });
const byId = (id) => store.cases.find((c) => c.id === id);
const label = (c) => c.f.address || c.file || 'Untitled flat';
const named = (c) => esc(label(c).replace(/\.$/, '')); // for use mid-sentence
const numberOf = (c) => store.cases.indexOf(c) + 1;

let analyses = new Map();
// The model's rent is for a flat of rentArea m²; scaled, each flat without its own rent pays the same per m²
const rentArea = () => store.rentArea || modelLink.area() || 70;
const rentOpts = (model = modelLink.inputs()) => (store.rentMode === 'size' ? { rentPerM2: model.rent / rentArea() } : {});
const analyse = () => {
  const model = modelLink.inputs(), opts = rentOpts(model), at = atYear();
  analyses = new Map(store.cases.map((c) => {
    const o = { ...opts, renovation: renoMid(c) };
    const a = analyzeCase(c, model, at, o);
    // the same flat under the pessimistic and optimistic outlooks (outlook.js)
    if (a.ok) {
      // how far buying is ahead for every sale year, in your outlook and the two others (the case page's chart)
      a.curve = { base: a.res.years.map((y) => y.rvb.advantage) };
      for (const s of ['pessimistic', 'optimistic']) {
        a.curve[s] = project(scenarioInputs(a.inputs, s)).years.map((y) => y.rvb.advantage);
        a[s] = a.curve[s][a.atYear - 1];
      }
      a.maxPrice = maxPrice(c, model, a.atYear, o);
      a.maxPriceWeak = maxPrice(c, model, a.atYear, o, (q) => scenarioInputs(q, 'pessimistic'));
    }
    return [c.id, a];
  }));
};

const status = (html) => { $('casestatus').innerHTML = html; };

// ---------- how well each flat suits you (fit.js) ----------
const designOf = (c) => matchDesign(c, floorDesigns()).design;
// the floor design's renovation budget, the middle of its range (0 without one)
const caseOpts = (c, model) => ({ ...rentOpts(model), renovation: renoMid(c) });
const renoMid = (c) => { const r = designOf(c)?.reno; return r && r.high > 0 ? Math.round((r.low + r.high) / 2 / 5000) * 5000 : 0; };
const fitOn = () => Object.values(store.fit).some((r) => r?.w > 0);
function fitOf(c) {
  const place = (id) => store.places.find((p) => p.id === id);
  return fitScore(c, store.fit, { a: analyses.get(c.id) || {}, guessed: guessFeatures(c, designOf(c)), sun: mainSun(designOf(c)), trip: (id) => (place(id) ? tripSortValue(c, place(id)) : null) });
}
const fitTip = (f) => f.rows.map((r) => `${r.ok === true ? '✓' : r.ok === false ? '✕' : '?'} ${r.label}${r.text ? ': ' + r.text : ': not known yet'}${r.w === 3 ? ' (must)' : ''}`).join('\n');
function fitBadge(f, big) {
  if (f.score == null) return '';
  const cls = f.broken.length ? 'bad' : f.score >= 80 ? 'good' : f.score >= 55 ? 'mid' : 'low';
  return `<span class="fitb ${cls}${big ? ' big' : ''}" title="${esc((f.broken.length ? `Breaks a must: ${f.broken.join(', ')}\n\n` : '') + fitTip(f))}">${f.broken.length ? '✕ ' : ''}${f.score}</span>`;
}

// ---------- photos (IndexedDB, see photos.js) ----------
const photoUrls = new Map(); // case id -> object URLs of its photos
async function loadPhotos(id) {
  const blobs = await photosGet(id).catch(() => []);
  (photoUrls.get(id) || []).forEach((u) => URL.revokeObjectURL(u));
  if (blobs.length) photoUrls.set(id, blobs.map((b) => URL.createObjectURL(b)));
  else photoUrls.delete(id);
}
async function keepPhotos(id, blobs) {
  try { await photosPut(id, blobs); storageTrouble('photos', false); } catch (e) { console.warn(e); storageTrouble('photos', true); }
}
async function setPhotos(id, blobs) {
  await keepPhotos(id, blobs);
  await loadPhotos(id);
}
const firstPhoto = (c) => photoUrls.get(c.id)?.[0];

// ---------- views ----------
const isCases = () => !!guest || /^#cases?\b|^#case-|^#viewing-|^#review=|^#flat=/.test(location.hash);
let dirty = true;
const showCount = () => { $('casecount').textContent = store.cases.length ? `(${store.cases.length})` : ''; };
function route() {
  showCount();
  const on = isCases();
  $('modelview').hidden = on;
  $('casesview').hidden = !on;
  document.querySelectorAll('.views a').forEach((a) => a.setAttribute('aria-current', String((a.getAttribute('href') === '#cases') === on)));
  if (on && !guest && location.hash.startsWith('#review=')) { takeReviewLink(); return; }
  if (on && location.hash.startsWith('#flat=')) { takeFlatLink(); return; }
  const vm = on && !guest && location.hash.match(/^#viewing-(.+)$/);
  $('casesview').classList.toggle('vmode', !!(vm && byId(vm[1])));
  if (vm && byId(vm[1])) { store.selected = vm[1]; if (dirty) { dirty = false; analyse(); } renderViewing(byId(vm[1])); scrollTo(0, 0); dirty = true; return; } // back on the case page, it is drawn again with the viewing
  $('viewing').hidden = true;
  if (on) {
    const m = location.hash.match(/^#case-(.+)$/);
    const moved = m && byId(m[1]) && store.selected !== m[1];
    if (moved) store.selected = m[1];
    if (dirty) render(); else { renderMap(); if (moved) { renderTable(); renderDetail(); highlightPins(); } }
    if (m) requestAnimationFrame(() => $('casedetail').scrollIntoView({ block: 'start' }));
  }
}
addEventListener('hashchange', route);
bus.addEventListener('model', () => { dirty = true; if (isCases()) render(); });

function render() {
  dirty = false;
  analyse();
  showCount();
  renderHeadline();
  renderAssume();
  renderTable();
  renderDetail();
  renderMap();
}

function renderHeadline() {
  const ok = store.cases.filter((c) => analyses.get(c.id)?.ok && !inactive(c));
  if (guest) {
    const n = store.cases.filter((c) => c.status !== 'sold').length;
    $('compare').querySelector('h2').textContent = 'The flats';
    $('casefinding').textContent = `Hi ${guest.name}, here ${n === 1 ? 'is 1 flat' : `are ${n} flats`}`;
    $('caseintro').hidden = true;
    $('caseassume').hidden = false;
    $('caseassume').textContent = 'Open a flat to see its photos, floor plan and costs. Mark the ones you like with ♥ and write notes: the person who shared the list sees them. The rest of the list is theirs and stays as it is.';
    return;
  }
  $('caseintro').hidden = ok.length > 0;
  if (!store.cases.length) {
    $('casefinding').textContent = 'Add a sales brochure to analyse a flat';
    return;
  }
  if (!ok.length) { $('casefinding').textContent = `${store.cases.length} flat${store.cases.length > 1 ? 's' : ''}, none with a price to analyse yet`; return; }
  const best = ok.reduce((a, b) => (analyses.get(b.id).advantage > analyses.get(a.id).advantage ? b : a));
  const a = analyses.get(best.id);
  if (a.advantage > 0) $('casefinding').innerHTML = `<span class="cbtag">Best so far</span> <a href="#case-${best.id}">${esc(streetPart(label(best)))}</a> <span class="cbnum">${kr(a.advantage)} ahead of renting after ${a.atYear} year${a.atYear === 1 ? '' : 's'}</span>`;
  else $('casefinding').textContent = `None of the ${ok.length} flats beats renting after ${atYear()} years on your assumptions`;
}

// ---------- main assumptions, editable above the table (they are the model's own) ----------
const LOANS = [['F3', 'F3', { fixedShare: 0, variableType: 'F3' }], ['F5', 'F5', { fixedShare: 0, variableType: 'F5' }], ['PRIO', 'Prioritetslån', { fixedShare: 0, variableType: 'PRIO' }],
  ['fixed', '30-year fixed', { fixedShare: 1 }], ['mix', 'Half fixed, half F5', { fixedShare: 0.5, variableType: 'F5' }]];
const loanKey = (m) => (m.fixedShare >= 1 ? 'fixed' : m.fixedShare === 0.5 && m.variableType === 'F5' ? 'mix' : m.fixedShare === 0 ? m.variableType : 'other');
const ASSUME = [
  ['propertyGrowth', 'Price growth', '% a yr', 0.25, -5, 15, 'long'],
  ['rent', 'Rent, similar flat', 'kr/md', 250, 0, 100000, 'long'],
  ['rentMode', 'Rent for each flat', 'rent', 0, 0, 0, 'long'],
  ['rentGrowth', 'Rent increase', '% a yr', 0.25, -5, 15, 'long'],
  ['portfolioReturn', 'Investment return', '% a yr', 0.25, -5, 20, 'long'],
  ['saleYear', 'Sell after', 'yrs', 1, 1, 40, 'mine'],
  ['downPayment', 'Down payment', 'kr', 10000, 0, 1e8, 'mine'],
  ['loan', 'Loan', 'sel', 0, 0, 0, 'mine'],
  ['interestOnlyYears', 'Interest-only', 'yrs', 1, 0, 10, 'mine'],
  ['countExtraIncome', 'Count extra income', 'bool', 0, 0, 0, 'mine'],
];
const isPct = (k) => /Growth|Return/.test(k);
function renderAssume() {
  const m = modelLink.inputs(), form = $('caseinputs');
  if (!form.firstChild) {
    const field = ([k, name, unit, step, min, max]) => `<label class="af">${name}${unit === 'sel'
      ? `<select data-a="${k}">${LOANS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}<option value="other" hidden>As set in the model</option></select>`
      : unit === 'bool' ? `<select data-a="${k}"><option value="true">Yes</option><option value="false">No</option></select>`
      : unit === 'rent' ? `<span class="rentmode"><select data-a="rentMode"><option value="same">The same rent</option><option value="size">Scaled to its size</option></select><span class="unit" id="rentareabox"><input data-a="rentArea" type="number" inputmode="numeric" step="1" min="10" max="400" aria-label="The rent above is for a flat of this many m²"><span>m²</span></span></span>`
      : `<span class="unit"><input data-a="${k}" type="number" inputmode="decimal" step="${step}" min="${min}" max="${max}"><span>${unit}</span></span>`}</label>`;
    form.innerHTML = `<fieldset class="ag"><legend>Long-run assumptions <span class="note">your outlook, rarely changed</span> <span id="caseostate" class="kostate"></span></legend>${ASSUME.filter((x) => x[6] === 'long').map(field).join('')}</fieldset>` +
      `<fieldset class="ag"><legend>Your choices</legend>${ASSUME.filter((x) => x[6] === 'mine').map(field).join('')}<a class="amore" href="#model">All assumptions in the model →</a></fieldset>`;
  }
  for (const el of form.querySelectorAll('[data-a]')) {
    if (el === document.activeElement) continue;
    const k = el.dataset.a;
    el.value = k === 'loan' ? loanKey(m) : k === 'countExtraIncome' ? String(!!m.countExtraIncome) : k === 'rentMode' ? store.rentMode : k === 'rentArea' ? rentArea() : isPct(k) ? +(m[k] * 100).toFixed(2) : m[k];
  }
  $('rentareabox').hidden = store.rentMode !== 'size';
  $('rentareabox').title = `The rent above is for a flat of this size: ${nf(m.rent / rentArea())} kr per m² a month`;
  const ch = modelLink.outlook().changed;
  const loan = LOANS.find(([k]) => k === loanKey(m))?.[1];
  $('assumesum').innerHTML = [`prices <b>${isFinite(m.propertyGrowth) ? +(m.propertyGrowth * 100).toFixed(2) : '–'} %</b> a year`, `rent <b>${nf(m.rent)} kr</b>`, `investments <b>${+(m.portfolioReturn * 100).toFixed(2)} %</b>`,
    `sell after <b>${m.saleYear} yr${m.saleYear === 1 ? '' : 's'}</b>`, `<b>${nf(m.downPayment)} kr</b> down`, loan ? `<b>${loan}</b> loan` : '']
    .filter(Boolean).map((t) => `<span>${t}</span>`).join('') + (ch.length ? '<span class="ochanged">Changed from your saved outlook</span>' : '');
  $('caseostate').innerHTML = ch.length ? `<span class="ochanged">Changed from your saved outlook.</span> <button type="button" class="btn small" data-outlook="save">Save as my outlook</button> <button type="button" class="btn small" data-outlook="revert">Go back to it</button>` : '';
}
$('caseinputs').addEventListener('click', (e) => { const b = e.target.closest('[data-outlook]'); if (b) modelLink.outlookAction(b.dataset.outlook); });
function readAssume(el) {
  const k = el.dataset.a;
  if (k === 'rentMode' || k === 'rentArea') {
    if (k === 'rentMode') store.rentMode = el.value === 'size' ? 'size' : 'same';
    else { const n = Math.round(parseFloat(el.value)); if (!(n >= 10 && n <= 400)) return null; store.rentArea = n; }
    save(); render();
    modelLink.rederive(); // a flat open in the model takes the new rent
    return null;
  }
  if (k === 'loan') return (LOANS.find(([v]) => v === el.value) || [])[2] || null;
  if (k === 'countExtraIncome') return { countExtraIncome: el.value === 'true' };
  const n = parseFloat(el.value);
  if (!isFinite(n)) return null;
  const v = isPct(k) ? n / 100 : ['saleYear', 'interestOnlyYears'].includes(k) ? Math.round(n) : n;
  if (k === 'saleYear') { const h = modelLink.inputs().horizon; return v > h ? { saleYear: v, horizon: v } : { saleYear: Math.max(1, v) }; }
  if (k === 'interestOnlyYears') return { interestOnlyYears: Math.max(0, Math.min(10, v)) };
  return { [k]: v };
}
let assumeTimer = 0;
const applyAssume = (el) => { const v = readAssume(el); if (v) modelLink.set(v); };
$('caseinputs').addEventListener('input', (e) => {
  if (!e.target.dataset.a || e.target.tagName === 'SELECT') return;
  clearTimeout(assumeTimer);
  assumeTimer = setTimeout(() => applyAssume(e.target), 450);
});
$('caseinputs').addEventListener('change', (e) => { if (e.target.dataset.a) { clearTimeout(assumeTimer); applyAssume(e.target); } });
$('caseinputs').addEventListener('submit', (e) => e.preventDefault());

// ---------- comparison table ----------
const COLS = [
  ['n', '#', (c) => numberOf(c)],
  ['address', 'Flat', (c) => label(c).toLowerCase()],
  ['status', 'Status', (c) => STATUSES.findIndex(([k]) => k === c.status)],
  ['price', 'Price, kr', (c) => c.f.price],
  ['area', 'm²', (c) => c.f.area],
  ['rooms', 'Rooms', (c) => c.f.rooms],
  ['bath', 'Bathroom', (c) => bathSummary(c)?.level ?? null],
  ['washer', 'Washing machine', (c) => { const v = machineOf(c, 'washer').v; return v == null ? null : +v; }],
  ['dishwasher', 'Dishwasher', (c) => { const v = machineOf(c, 'dishwasher').v; return v == null ? null : +v; }],
  ['noise', 'Road noise', (c) => noiseSummary(c)?.level ?? null],
  ['perM2', 'kr/m²', (c, a) => a.perM2],
  ['ejer', 'Ejerudgift/md, kr', (c, a) => a.ejerudgiftMonthly],
  ['cash', 'Cash needed, kr', (c, a) => a.cash],
  ['monthly', 'Month 1 after deduction, kr', (c, a) => a.monthlyNet],
  ['adv', () => `Ahead of renting, ${atYear()} yrs, kr`, (c, a) => a.advantage],
  ['maxp', 'Price headroom vs asking', (c, a) => headroom(c, a)],
  ['be', 'Break-even year', (c, a) => a.breakEven],
  ['irr', 'IRR', (c, a) => a.irr],
  ['loanrate', 'Loan rate after tax', (c, a) => a.res?.loanRate?.afterTax],
  ['flags', 'Points', (c, a) => (a.flags || []).filter(([l]) => l !== 'info').length],
  ['fit', 'Fit', (c) => { const f = fitOf(c); return f.score == null ? null : f.score - (f.broken.length ? 1000 : 0); }],
  ['market', 'On the market', (c) => listingDays(c)],
  ['viewing', 'Viewing', (c) => viewingScore(c)],
];
// how far above (or below) the asking price the flat still beats renting, as a share of the asking price
function headroom(c, a) {
  const m = a.maxPrice;
  if (!m || !c.f.price) return null;
  const h = m.price != null ? m.price / c.f.price - 1 : m.above ? m.above / c.f.price - 1 : -1;
  return Math.round(h * 100) / 100; // whole percent, as shown, so flats that show the same aren't ranked apart
}
const headroomText = (c, a) => {
  const m = a.maxPrice, h = headroom(c, a);
  if (h == null) return '–';
  if (m.price == null) return m.above ? `over +${Math.round(h * 100)} %` : 'none';
  return `${h >= 0 ? '+' : '−'}${Math.abs(Math.round(h * 100))} %`;
};
// the highest price as text
const mpText = (m, short) => (!m ? '–' : m.price != null ? (short ? nf(m.price) : kr(m.price)) : m.above ? `over ${short ? nf(m.above) : kr(m.above)}` : 'none');
const MP_NOTE = 'The highest price at which this flat still beats renting after the sale year, against the asking price: the same flat, still worth the asking price, bought for more, with everything else (ejerudgift, costs, your down payment) as it is. “Over …”: buying keeps winning even at twice the asking price; “none”: it doesn\'t win at any price from 30 % of the asking price up.';
// the flat's links, re-checked on the way out (an imported file could hold anything)
const linksOf = (c) => (c.links || []).map((l) => normUrl(l.url)).filter(Boolean);
// one column per place: bike time along the streets, or public transport for an airport
const placeCols = () => store.places.map((p) => [`pl-${p.id}`, `→ ${p.name}`, (c) => tripSortValue(c, p)]);
// every column there is, in order
function cols() {
  const i = COLS.findIndex(([k]) => k === 'loanrate') + 1;
  return [...COLS.slice(0, i), ...placeCols(), ...COLS.slice(i)];
}
// Column sets. "pl:top" is the place that matters most in your must-haves (else the first), "pl:*" all of them.
// Status is in every set, as you change it in the table; on a shared page only once the flats' statuses differ. The ones in SOME only when a flat has a value.
const VIEWS = [
  ['overview', 'Overview', ['price', 'area', 'bath', 'washer', 'dishwasher', 'noise', 'monthly', 'adv', 'pl:top', 'flags', 'fit']],
  ['home', 'The flat', ['price', 'area', 'rooms', 'bath', 'washer', 'dishwasher', 'noise', 'fit', 'viewing']],
  ['money', 'Money', ['price', 'perM2', 'ejer', 'cash', 'monthly', 'adv', 'maxp', 'be', 'irr', 'loanrate', 'market']],
  ['around', 'Getting around', ['price', 'area', 'noise', 'pl:*', 'fit']],
  ['all', 'All columns', null],
];
const FIXED = ['n', 'address'];
const SOME = { fit: () => fitOn(), market: () => store.cases.some((c) => c.listing?.days != null), noise: () => store.cases.some((c) => noiseSummary(c)), bath: () => store.cases.some((c) => bathSummary(c)), washer: () => store.cases.some((c) => machineOf(c, 'washer').v != null), dishwasher: () => store.cases.some((c) => machineOf(c, 'dishwasher').v != null), viewing: () => store.cases.some((c) => viewingScore(c) != null) };
const topPlace = () => [...store.places].sort((a, b) => (+store.fit[`pl-${b.id}`]?.w || 0) - (+store.fit[`pl-${a.id}`]?.w || 0))[0];
function viewKeys(view) {
  const all = cols().map(([k]) => k);
  if (view === 'custom') return new Set([...FIXED, ...(store.shownCols || []).filter((k) => all.includes(k))]);
  const v = VIEWS.find(([k]) => k === view) || VIEWS[0];
  if (!v[2]) return new Set(all);
  const keys = new Set(FIXED);
  for (const k of v[2]) {
    if (k === 'pl:top') { const p = topPlace(); if (p) keys.add(`pl-${p.id}`); }
    else if (k === 'pl:*') store.places.forEach((p) => keys.add(`pl-${p.id}`));
    else if (!SOME[k] || SOME[k]()) keys.add(k);
  }
  if (!guest || new Set(store.cases.map((c) => c.status || 'new')).size > 1) keys.add('status');
  return keys;
}
const shownCols = () => { const keys = viewKeys(store.view); return cols().filter(([k]) => keys.has(k)); };
const colName = (name) => (typeof name === 'function' ? name() : name);

function sortedCases() {
  const [key, dir] = store.sort;
  const col = cols().find(([k]) => k === key) || COLS[0];
  const always = ['n', 'address', 'status', 'flags', 'fit', 'market', 'noise', 'rooms', 'bath', 'washer', 'dishwasher', 'viewing'].includes(key) || key.startsWith('pl-');
  const val = (c) => { const a = analyses.get(c.id) || {}; const v = a.ok || always ? col[2](c, a) : null; return v ?? null; };
  return [...store.cases].sort((x, y) => {
    const a = val(x), b = val(y);
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return (a < b ? -1 : 1) * dir;
  });
}
// Best to worst in each column: which way is better, and the value compared (rejected flats left out).
const RANK_DIR = { price: -1, area: 1, perM2: -1, ejer: -1, cash: -1, monthly: -1, adv: 1, maxp: 1, be: -1, irr: 1, loanrate: -1, flags: -1, fit: 1, market: 0, noise: -1, viewing: 1 };
const rankDir = (k) => RANK_DIR[k] ?? (k.startsWith('pl-') ? -1 : 0);
const rankValue = (k, c, a, col) => {
  if (k === 'flags') { const f = (a.flags || []); return f.filter(([l]) => l === 'serious').length * 100 + f.filter(([l]) => l === 'warning').length; }
  return col[2](c, a);
};
function columnRanks(list) {
  const ranks = new Map(); // key -> Map(case id -> 0 best … 1 worst)
  if (store.rankStyle === 'off') return ranks;
  const rows = list.filter((c) => !inactive(c));
  for (const col of cols()) {
    const k = col[0], dir = rankDir(k);
    if (!dir) continue;
    const vals = new Map();
    for (const c of rows) {
      const a = analyses.get(c.id) || {};
      if (!a.ok && !k.startsWith('pl-') && !['flags', 'price', 'area', 'rooms', 'fit', 'market', 'noise', 'viewing'].includes(k)) continue;
      const v = rankValue(k, c, a, col);
      if (typeof v === 'number' && !Number.isNaN(v)) vals.set(c.id, v);
    }
    const distinct = [...new Set(vals.values())].sort((x, y) => (x - y) * -dir); // best first
    if (distinct.length < 2) continue;
    const m = new Map();
    for (const [id, v] of vals) m.set(id, distinct.indexOf(v) / (distinct.length - 1));
    ranks.set(k, m);
  }
  return ranks;
}
// the cell's mark: ▲ best and ▼ worst, or a tint from teal (best) to orange (worst)
function rankAttr(ranks, k, c, cls = '') {
  const t = ranks.get(k)?.get(c.id);
  if (t == null) return cls ? ` class="${cls}"` : '';
  const n = ranks.get(k).size;
  const word = t === 0 ? 'best' : t === 1 ? 'worst' : t < 0.5 ? 'better half' : t > 0.5 ? 'worse half' : 'middle';
  if (store.rankStyle === 'tint') {
    const s = Math.round(Math.abs(1 - 2 * t) * 24);
    return `${cls ? ` class="${cls}"` : ''} data-rank="${word} of ${n}"${s ? ` style="background:color-mix(in srgb,var(${t < 0.5 ? '--buy' : '--rent'}) ${s}%,transparent)"` : ''}`;
  }
  const mk = k === 'flags' ? '' : t === 0 ? 'best' : t === 1 ? 'worst' : ''; // the points' dots are marks already
  const all = [cls, mk].filter(Boolean).join(' ');
  return `${all ? ` class="${all}"` : ''} data-rank="${word} of ${n}"`;
}
// a place's time in one line: the usual way there, the other in its tooltip
function tripCellShort(c, p) {
  const t = trip(c, p);
  if (!t) return '–';
  const pt = t.transit?.s ? `${fmtMin(t.transit.s)} transit${t.transit.transfers ? ` · ${t.transit.transfers}×` : ''}${t.transit.lines?.length ? ` (${t.transit.lines.join(' → ')})` : ''}` : t.transit?.none ? 'no public transport journey found' : '';
  const bike = t.bike ? `${fmtMin(bikeSec(t.bike.km))} by bike, ${fmtKm(t.bike.km)}` : `${fmtKm(t.km)} in a straight line`;
  const transit = placeMode(p) === 'transit' && t.transit?.s;
  const text = transit ? fmtMin(t.transit.s) : t.bike ? fmtMin(bikeSec(t.bike.km)) : fmtKm(t.km);
  const tip = [transit ? `Public transport, weekday 08:00: ${pt}` : `By bike: ${bike}`, transit ? `By bike: ${bike}` : pt && `Public transport, weekday 08:00: ${pt}`].filter(Boolean).join('\n');
  return `<span title="${esc(tip)}">${text}<span class="via">${transit ? ' 🚆' : t.bike ? ' 🚲' : ''}</span></span>`;
}

// the table's cells, one renderer per column
function cellHtml(k, c, a, rk, maxAdv) {
  const flags = a.flags || [];
  switch (k) {
    case 'n': {
      const picked = store.picked.includes(c.id);
      return `<td class="nc"><span class="ncw">${guest ? '' : `<button type="button" class="grip" data-grip="${c.id}" title="Drag to move this flat; or focus it and use the arrow keys" aria-label="Move ${esc(label(c))}: arrow keys up and down">⠿</button>`}<input type="checkbox" class="pick" data-pick="${c.id}"${picked ? ' checked' : ''} aria-label="Compare ${esc(label(c))}">${guest ? heartButton(c) : ''}<span class="pin-n">${numberOf(c)}</span></span></td>`;
    }
    case 'address': {
      const photo = firstPhoto(c);
      const link = linksOf(c)[0];
      const v = c.review?.verdict;
      return `<td class="addr"><div class="addrwrap">${photo ? `<img class="thumb" src="${photo}" alt="" loading="lazy" data-zoom="${c.id}">` : '<span class="thumb none"></span>'}<div class="an"><span class="l1"><a href="#case-${c.id}">${esc(label(c))}</a>${planBadge(c, true)}${link ? `<a class="ext" href="${esc(link)}" target="_blank" rel="noopener noreferrer" title="Listing: ${esc(linkLabel(link))}" aria-label="Listing">↗</a>` : ''}</span><small>${esc([c.f.postcode, c.f.city].filter(Boolean).join(' '))}${v ? ` <span class="rv ${v}" title="Information sheet: ${esc(VERDICTS[v])}">${esc(VERDICTS[v])}</span>` : ''}${modelLink.current() === c.id ? ' <span class="inmodel" title="This flat is open in the model">in the model</span>' : ''}</small>${markLine(c)}</div></div></td>`;
    }
    case 'status': return guest ? `<td class="st">${statusName(c.status)}</td>`
      : `<td class="st"><select id="st-${c.id}" class="stsel" data-status="${c.id}" aria-label="Status of ${esc(label(c))}">${statusOptions(c)}</select></td>`;
    case 'price': return `<td${rk(k, c)}>${nf(c.f.price)}</td>`;
    case 'area': return `<td${rk(k, c)}>${nf(c.f.area)}</td>`;
    case 'perM2': return `<td${rk(k, c)}>${nf(a.perM2)}</td>`;
    case 'ejer': return `<td${rk(k, c)}>${nf(a.ejerudgiftMonthly)}</td>`;
    case 'cash': return `<td${rk(k, c)}>${nf(a.cash)}</td>`;
    case 'monthly': return `<td${rk(k, c)}>${nf(a.monthlyNet)}</td>`;
    case 'adv': {
      const adv = a.ok ? a.advantage : null;
      const w = adv == null ? 0 : (Math.abs(adv) / maxAdv) * 100;
      const tip = adv == null ? '' : ` title="${esc(`${krk(a.pessimistic)} to ${krk(a.optimistic)} from the pessimistic to the optimistic outlook. ${scenarioNote()}`)}"`;
      return `<td${rk(k, c, 'advcell')}${tip}><span class="advbar ${adv < 0 ? 'neg' : ''}" style="width:${w}%"></span>${adv == null ? '–' : (adv > 0 ? '+' : adv < 0 ? '−' : '') + nf(Math.abs(adv))}</td>`;
    }
    case 'maxp': {
      const tip = a.ok ? `Highest price that beats renting: ${mpText(a.maxPrice)} (asking ${kr(c.f.price)}); under the pessimistic outlook ${mpText(a.maxPriceWeak)}.\n\n${MP_NOTE}` : MP_NOTE;
      return `<td title="${esc(tip)}"${rk(k, c)}>${a.ok ? headroomText(c, a) : '–'}</td>`;
    }
    case 'be': return `<td${rk(k, c)}>${a.breakEven ?? (a.ok ? `>${a.res.years.length}` : '–')}</td>`;
    case 'irr': return `<td${rk(k, c)}>${pct(a.irr)}</td>`;
    case 'loanrate': return `<td${rk(k, c)} title="${a.res?.loanRate ? `${pct(a.res.loanRate.beforeTax, 2)} before the interest deduction, over ${a.res.loanRate.years} years` : ''}">${a.ok ? pct(a.res.loanRate?.afterTax, 2) : '–'}</td>`;
    case 'flags': {
      const serious = flags.filter(([l]) => l === 'serious').length, warn = flags.filter(([l]) => l === 'warning').length;
      return `<td${rk(k, c)}>${serious ? `<span class="dot serious" title="Serious">${serious}</span>` : ''}${warn ? `<span class="dot warning" title="To check">${warn}</span>` : ''}${!serious && !warn ? '–' : ''}</td>`;
    }
    case 'fit': { const f = fitOf(c); return `<td${rk(k, c)}>${f.score == null ? '–' : fitBadge(f)}</td>`; }
    case 'market': return `<td${rk(k, c)}>${marketCell(c)}</td>`;
    case 'noise': return `<td${rk(k, c)}>${noiseCell(c)}</td>`;
    case 'rooms': return `<td${rk(k, c)}>${nf(c.f.rooms)}</td>`;
    case 'bath': return `<td class="bathc">${bathCell(c)}</td>`;
    case 'washer': case 'dishwasher': return `<td>${machineCell(c, k)}</td>`;
    case 'viewing': { const v = viewingScore(c); return `<td${rk(k, c)}>${v == null ? '–' : `<span title="Your rating at the viewing">${'★'.repeat(Math.round(v))}<small>${v.toFixed(1)}</small></span>`}</td>`; }
    default: {
      const p = store.places.find((x) => `pl-${x.id}` === k);
      return p ? `<td${rk(k, c)}>${tripCellShort(c, p)}</td>` : '<td></td>';
    }
  }
}

// what the people you shared the list with said, under the address
const markLine = (c) => { const ms = guest ? [] : marksFor(c.id); return ms.length ? `<span class="gmarks">${ms.map((m) => `<span class="gm ${m.vote}" title="${esc(m.note || '')}">${m.vote === 'yes' ? '♥ ' : m.vote === 'no' ? '✕ ' : ''}${esc(m.name)}${m.note?.trim() ? ' 💬' : ''}</span>`).join(' ')}</span>` : ''; };
const heartButton = (c) => { const on = isFav(c); return `<button type="button" class="heart${on ? ' on' : ''}" data-heart="${c.id}" aria-pressed="${on}" aria-label="Favourite: ${esc(label(c))}">${on ? '♥' : '♡'}</button>`; };
// the same on the case page; on a shared page, the visitor's own marks to fill in
function markBox(c) {
  if (guest) {
    const m = markOf(c.id);
    return `<div class="gbox"><div class="gvotes"><button type="button" class="btn gyes" data-gvote="yes" aria-pressed="${m.vote === 'yes'}">♥ Favourite</button><button type="button" class="btn gno" data-gvote="no" aria-pressed="${m.vote === 'no'}">✕ Not for me</button><span class="note" id="gstate" role="status">${m.vote || m.note ? markState() : ''}</span></div>
      <label for="gnote">Your notes</label><textarea id="gnote" rows="3" maxlength="4000" placeholder="What you like, what worries you, questions…">${esc(m.note || '')}</textarea></div>`;
  }
  const ms = marksFor(c.id);
  return ms.length ? `<div class="gbox said">${ms.map((m) => `<p><b>${esc(m.name)}</b> ${m.vote ? `<span class="gm ${m.vote}">${m.vote === 'yes' ? '♥ Favourite' : '✕ Not for me'}</span>` : ''}${m.note?.trim() ? `<br>${para(m.note)}` : ''}</p>`).join('')}</div>` : '';
}

function renderTable() {
  const t = $('casetable');
  $('compare').hidden = !store.cases.length;
  store.picked = store.picked.filter((id) => byId(id));
  if (!store.cases.length) { t.innerHTML = ''; $('casetools').innerHTML = ''; renderSoldBar(); renderCompare(); return; }
  const list = sortedCases().filter(visible);
  const advs = list.map((c) => analyses.get(c.id)).filter((a) => a?.ok).map((a) => Math.abs(a.advantage));
  const maxAdv = Math.max(1, ...advs);
  const [sk, sd] = store.sort;
  const ranks = columnRanks(list);
  const rk = (k, c, cls) => rankAttr(ranks, k, c, cls);
  const shown = shownCols();
  renderTools();
  t.innerHTML = `<thead><tr>${shown.map(([k, name]) => `<th aria-sort="${k === sk ? (sd > 0 ? 'ascending' : 'descending') : 'none'}"${k === 'n' ? ' class="nc"' : ''}><button class="sort" data-sort="${k}" type="button">${colName(name)}${k === sk ? (sd > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}<th><span class="vh">Delete</span></th></tr></thead><tbody>${list.map((c) => {
    const a = analyses.get(c.id) || {};
    return `<tr data-id="${c.id}" class="${c.id === store.selected ? 'hl' : ''} ${inactive(c) ? 'dim' : ''} ${store.picked.includes(c.id) ? 'picked' : ''}">
      ${shown.map(([k]) => cellHtml(k, c, a, rk, maxAdv)).join('')}
      <td>${guest ? '' : `<button class="x" type="button" data-del="${c.id}" aria-label="Delete ${esc(label(c))}">×</button>`}</td>
    </tr>`;
  }).join('')}</tbody>`;
  renderSoldBar();
  renderCompare();
}

// under the table: how many sold flats are hidden, and a button to show them (or hide them again)
function renderSoldBar() {
  const bar = $('soldbar');
  const sold = store.cases.filter((c) => c.status === 'sold');
  const left = ui.left && byId(ui.left.id);
  const undo = left && !visible(left) ? `<span role="status">${named(left)} is now ${statusName(left.status)}, so it left this list.</span> <button type="button" class="btn small" data-undostatus>Undo</button>` : '';
  bar.hidden = !sold.length && !undo;
  if (!sold.length) { bar.innerHTML = undo; return; }
  const names = sold.map((c) => esc(label(c).replace(/\.$/, ''))).join(', ');
  bar.innerHTML = undo + (ui.list !== 'active'
    ? `Showing ${sold.length} sold flat${sold.length > 1 ? 's' : ''} (greyed out). <button type="button" class="btn small" data-showsold>Hide sold</button>`
    : `<b>${sold.length} sold flat${sold.length > 1 ? 's' : ''} hidden:</b> <span>${names}</span> <button type="button" class="btn small pri" data-showsold>Show sold flats</button>`);
}
// a status picked in the table or on the case page; a flat that drops out of the list shown can be brought back
function setStatus(id, to) {
  const c = byId(id);
  if (!c) return;
  const was = c.status || 'new', shown = visible(c);
  c.status = to;
  ui.left = shown && !visible(c) ? { id, was } : null;
  save(); refreshKeepingFocus();
}
$('soldbar').addEventListener('click', (e) => {
  if (e.target.closest('[data-undostatus]') && ui.left) { const { id, was } = ui.left; setStatus(id, was); $(`st-${id}`)?.focus(); return; }
  if (e.target.closest('[data-showsold]')) { ui.list = ui.list === 'active' ? 'all' : 'active'; renderTable(); renderMap(); }
});

// the bar above the table: column sets, the columns menu, how to mark best and worst, and compare
function renderTools() {
  const box = $('casetools');
  const menuOpen = box.querySelector('details.colmenu')?.open;
  const keys = viewKeys(store.view);
  const n = store.picked.length;
  const sold = store.cases.filter((c) => c.status === 'sold').length, favs = store.cases.filter(isFav).length;
  box.innerHTML = `<div class="seg" role="group" aria-label="Columns to show">${VIEWS.map(([k, name]) => `<button type="button" data-view="${k}" aria-pressed="${store.view === k}">${name}</button>`).join('')}${store.shownCols?.length ? `<button type="button" data-view="custom" aria-pressed="${store.view === 'custom'}" title="The columns you ticked under Columns">Yours</button>` : ''}</div>
    <details class="colmenu"${menuOpen ? ' open' : ''}><summary class="btn small">Columns${store.view === 'custom' ? ' (yours)' : ''}</summary><div class="colpop">${cols().filter(([k]) => !FIXED.includes(k)).map(([k, name]) => `<label><input type="checkbox" data-col="${k}"${keys.has(k) ? ' checked' : ''}> ${colName(name)}</label>`).join('')}</div></details>
    <label class="rkpick">Mark <select id="rkstyle"><option value="marks"${store.rankStyle === 'marks' ? ' selected' : ''}>▲ best and ▼ worst</option><option value="tint"${store.rankStyle === 'tint' ? ' selected' : ''}>a colour scale</option><option value="off"${store.rankStyle === 'off' ? ' selected' : ''}>nothing</option></select></label>
    <button type="button" class="btn small${fitOn() ? '' : ' pri'}" data-fitopen aria-expanded="${!!ui.fitOpen}">Your must-haves${fitOn() ? ` (${Object.values(store.fit).filter((r) => r?.w > 0).length})` : '…'}</button>
    <div class="seg" role="group" aria-label="Which flats to show">${[['active', `For sale (${store.cases.length - sold})`], ['sold', `Sold (${sold})`], ['all', `All (${store.cases.length})`], ...(favs || ui.list === 'fav' ? [['fav', `♥ Favourites (${favs})`]] : [])].map(([k, name]) => `<button type="button" data-list="${k}" aria-pressed="${ui.list === k}">${name}</button>`).join('')}</div>
    <span class="cmpbtns">${n ? `<button type="button" class="btn small" data-cmp="clear">Clear ${n} ticked</button>
      <button type="button" class="btn small pri" data-cmp="show"${n < 2 ? ' disabled title="Tick two or more flats in the table"' : ''}>Compare ${n >= 2 ? n + ' ' : ''}side by side</button>` : ''}</span>`;
  $('tablenote').innerHTML = `Click a row for the flat's page, a heading to sort. Tick flats to compare them side by side. Drag <b>⠿</b> to put them in your own order; the numbers on the map follow. Hover a cell for more.${store.rankStyle === 'off' ? '' : ' For the best and worst marks, lower is better for costs, times and points, higher for area, gains, IRR and the price headroom; discarded and sold flats are left out.'}`;
}
$('casetools').addEventListener('click', (e) => {
  const lf = e.target.closest('[data-list]');
  if (lf) { ui.list = lf.dataset.list; renderTable(); renderMap(); return; }
  if (e.target.closest('[data-fitopen]')) { ui.fitOpen = !ui.fitOpen; renderTools(); renderFitBox(); return; }
  const v = e.target.closest('[data-view]');
  if (v) { store.view = v.dataset.view; save(); renderTable(); return; }
  const b = e.target.closest('[data-cmp]');
  if (b?.dataset.cmp === 'clear') { store.picked = []; store.comparing = false; save(); renderTable(); return; }
  if (b?.dataset.cmp === 'show') { store.comparing = true; save(); renderCompare(); $('cmpbox').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
});
$('casetools').addEventListener('change', (e) => {
  if (e.target.id === 'rkstyle') { store.rankStyle = e.target.value; save(); renderTable(); return; }
  const k = e.target.dataset.col;
  if (!k) return;
  const keys = viewKeys(store.view);
  if (e.target.checked) keys.add(k); else keys.delete(k);
  store.shownCols = [...keys].filter((x) => !FIXED.includes(x));
  store.view = 'custom'; save(); renderTable();
});
addEventListener('click', (e) => { const m = $('casetools').querySelector('details.colmenu[open]'); if (m && !m.contains(e.target)) m.open = false; });

// ---------- your must-haves: the rules of the fit score ----------
function renderFitBox() {
  const box = $('fitbox');
  box.hidden = !ui.fitOpen;
  if (!ui.fitOpen) { box.innerHTML = ''; return; }
  const row = (r) => {
    const rule = store.fit[r.id] || {}, w = +rule.w || 0, v = rule.v ?? r.dflt;
    const val = r.kind === 'energy'
      ? `<select data-fitv="${r.id}"${w ? '' : ' disabled'}>${['A', 'B', 'C', 'D', 'E', 'F'].map((x) => `<option${x === v ? ' selected' : ''}>${x}</option>`).join('')}</select>`
      : r.options ? `<select data-fitv="${r.id}" aria-label="${esc(r.label)}"${w ? '' : ' disabled'}>${(r.options.some(([x]) => x === +v) ? r.options : [[+v, `${+v} dB`], ...r.options]).map(([x, n]) => `<option value="${x}"${x === +v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`
      : r.unit ? `<span class="unit"><input type="number" inputmode="numeric" data-fitv="${r.id}" value="${esc(v)}" step="${r.step || 1}" min="${r.kind === 'floor' ? -1 : 0}"${w ? '' : ' disabled'}><span>${r.unit === 'floor' ? '' : r.unit}</span></span>` : '';
    return `<li class="${w ? 'on w' + w : ''}"><span class="fl">${esc(r.label)}</span>${val}<span class="seg" role="group" aria-label="${esc(r.label)}: how much it matters">${WEIGHTS.map(([k, n]) => `<button type="button" data-fitw="${r.id}" data-w="${k}" aria-pressed="${w === k}">${n}</button>`).join('')}</span></li>`;
  };
  box.innerHTML = `<div class="fithead"><h3>Your must-haves</h3><button type="button" class="btn small" data-fitopen>Done</button></div>
    <p class="note">Say what matters to you and how much. Every flat gets a fit score from 0 to 100: the share of what you want that it has, weighted (Must 3, Important 2, Nice 1); what isn't known yet counts half. A flat that fails a <b>Must</b> is marked ✕ in the table. Balcony, lift and the other features are read from the brochure, the information sheet and the floor design; correct them on a flat's page.</p>
    <ul class="fitrules">${rulesFor(store.places).map(row).join('')}</ul>`;
}
$('fitbox').addEventListener('click', (e) => {
  if (e.target.closest('[data-fitopen]')) { ui.fitOpen = false; renderTools(); renderFitBox(); return; }
  const b = e.target.closest('[data-fitw]');
  if (!b) return;
  const id = b.dataset.fitw, r = rulesFor(store.places).find((x) => x.id === id);
  store.fit[id] = { ...(store.fit[id] || {}), w: +b.dataset.w, ...(r?.place ? { label: r.label } : {}) };
  if (store.fit[id].v == null && r?.dflt != null) store.fit[id].v = r.dflt;
  save(); renderFitBox(); renderTable(); renderDetail();
});
$('fitbox').addEventListener('change', (e) => {
  const id = e.target.dataset.fitv;
  if (!id) return;
  const r = rulesFor(store.places).find((x) => x.id === id);
  const v = r?.kind === 'energy' ? e.target.value : parseFloat(e.target.value);
  if (r?.kind !== 'energy' && !isFinite(v)) return;
  store.fit[id] = { ...(store.fit[id] || { w: 0 }), v };
  save(); renderTable(); renderDetail();
});

// ---------- side by side: the ticked flats as columns, every figure as a row ----------
const CMP_ROWS = [
  ['status', 'Status'], ['verdict', 'Information sheet'],
  ['price', 'Price', 'kr'], ['area', 'Area', 'm2'], ['perM2', 'kr per m²', 'kr'], ['ejer', 'Ejerudgift a month', 'kr'],
  ['cash', 'Cash needed', 'kr'], ['monthly', 'Month 1 after deduction', 'kr'], ['adv', null, 'krs'], ['pess', 'Ahead of renting, pessimistic outlook', 'krs'],
  ['maxpkr', 'Highest price that beats renting', 'kr'], ['maxp', 'Price headroom vs asking', 'pp0'],
  ['be', 'Break-even year', 'yr'], ['irr', 'IRR', 'pp'], ['loanrate', 'Loan rate after tax', 'pp2'], ['places'], ['noise', 'Road noise'], ['bath', 'Bathroom'], ['washer', 'Washing machine'], ['dishwasher', 'Dishwasher'], ['flags', 'Points to check', 'n'], ['fit', 'Fit score', 'n'], ['viewing', 'Viewing rating', 'n1'],
];
function cmpValue(k, c, a) {
  if (k === 'pess') return a.ok ? a.pessimistic : null;
  if (k === 'maxpkr') return a.ok ? a.maxPrice?.price ?? null : null;
  if (k === 'flags') return (a.flags || []).filter(([l]) => l !== 'info').length;
  if (k === 'fit') return fitOf(c).score;
  if (k === 'viewing') return viewingScore(c);
  const col = cols().find(([x]) => x === k);
  if (!col) return null;
  return a.ok || ['price', 'area', 'flags'].includes(k) || k.startsWith('pl-') ? col[2](c, a) ?? null : null;
}
function cmpText(kind, v, c, a, k) {
  if (v == null) return '–';
  if (k === 'maxp') return headroomText(c, a);
  if (kind === 'kr') return nf(v);
  if (kind === 'krs') return (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v));
  if (kind === 'pp') return pct(v);
  if (kind === 'pp2') return pct(v, 2);
  if (kind === 'min') return fmtMin(v);
  if (kind === 'n1') return v.toFixed(1);
  return nf(v);
}
function cmpDiff(kind, d) {
  if (!d || !isFinite(d)) return '';
  const s = d > 0 ? '+' : '−', x = Math.abs(d);
  if (kind === 'pp' || kind === 'pp0' || kind === 'pp2') { const p = x * 100; return `${s}${p.toFixed(kind === 'pp2' ? 2 : kind === 'pp0' ? 0 : 1)} pp`; }
  if (kind === 'min') return Math.round(x / 60) ? `${s}${Math.round(x / 60)} min` : '';
  return s + nf(x);
}
function renderCompare() {
  const box = $('cmpbox');
  const list = sortedCases().filter((c) => store.picked.includes(c.id));
  if (!store.comparing || list.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  const as = list.map((c) => analyses.get(c.id) || {});
  const rows = CMP_ROWS.flatMap(([k, name, kind]) => (k === 'places' ? store.places.map((p) => [`pl-${p.id}`, `→ ${p.name}`, 'min']) : [[k, name ?? `Ahead of renting after ${atYear()} years`, kind]]));
  const body = rows.map(([k, name, kind]) => {
    if (['status', 'verdict', 'noise', 'bath', 'washer', 'dishwasher'].includes(k)) {
      const txt = list.map((c) => (k === 'status' ? statusName(c.status) : k === 'noise' ? noiseCell(c) : k === 'bath' ? bathCell(c) : k === 'washer' || k === 'dishwasher' ? machineCell(c, k) : c.review?.verdict ? `<span class="rv ${c.review.verdict}">${esc(VERDICTS[c.review.verdict])}</span>` : '–'));
      if (k !== 'status' && txt.every((x) => x === '–')) return '';
      return `<tr><th scope="row">${name}</th>${txt.map((x) => `<td>${x}</td>`).join('')}</tr>`;
    }
    const vals = list.map((c, i) => cmpValue(k, c, as[i]));
    if (vals.every((v) => v == null)) return '';
    const dir = k === 'maxpkr' ? 0 : k === 'pess' ? 1 : rankDir(k);
    const nums = vals.filter((v) => typeof v === 'number');
    const best = dir && new Set(nums).size > 1 ? (dir > 0 ? Math.max(...nums) : Math.min(...nums)) : null;
    const base = vals[0];
    return `<tr><th scope="row">${esc(name)}</th>${vals.map((v, i) => {
      const d = i && typeof v === 'number' && typeof base === 'number' ? v - base : 0;
      const diff = cmpDiff(kind, d);
      const good = dir ? (d > 0) === (dir > 0) : null;
      return `<td class="${v === best ? 'best' : ''}">${cmpText(kind, v, list[i], as[i], k)}${diff ? `<small class="${good == null ? '' : good ? 'g' : 'b'}">${diff}</small>` : ''}</td>`;
    }).join('')}</tr>`;
  }).join('');
  box.innerHTML = `<div class="cmphead"><h3>Side by side</h3><p class="note">Differences are against the first flat; the best of each row is in bold. In the table's order: drag a flat up to make it the one to compare against.</p><button type="button" class="btn small" data-cmp="close">Close</button></div>
    <div class="scroll"><table class="num cmptable"><thead><tr><th></th>${list.map((c) => `<th scope="col"><a href="#case-${c.id}">${firstPhoto(c) ? `<img class="cthumb" src="${firstPhoto(c)}" alt="">` : ''}<span class="pin-n">${numberOf(c)}</span> ${esc(label(c))}</a></th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
}
$('cmpbox').addEventListener('click', (e) => {
  if (e.target.closest('[data-cmp="close"]')) { store.comparing = false; save(); renderCompare(); }
});

// ---------- your own order: drag a row by its handle, or use the arrow keys on it ----------
function moveCase(id, targetId, after) {
  const order = sortedCases();
  const c = byId(id);
  if (!c || id === targetId) return;
  order.splice(order.indexOf(c), 1);
  const t = order.findIndex((x) => x.id === targetId);
  if (t < 0) return;
  order.splice(t + (after ? 1 : 0), 0, c);
  store.cases.splice(0, store.cases.length, ...order);
  store.sort = ['n', 1];
  save();
  renderTable(); renderDetail(); renderMap(); highlightPins();
}
let drag = null;
const dropMarks = () => $('casetable').querySelectorAll('.dropbefore,.dropafter').forEach((r) => r.classList.remove('dropbefore', 'dropafter'));
$('casetable').addEventListener('pointerdown', (e) => {
  const g = e.target.closest('.grip');
  if (!g || e.button) return;
  e.preventDefault();
  const tr = g.closest('tr');
  drag = { id: g.dataset.grip, tr, over: null, after: false };
  g.setPointerCapture(e.pointerId);
  tr.classList.add('dragging');
});
$('casetable').addEventListener('pointermove', (e) => {
  if (!drag) return;
  dropMarks();
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('#casetable tbody tr[data-id]');
  drag.over = el && el !== drag.tr ? el : null;
  if (drag.over) {
    const r = el.getBoundingClientRect();
    drag.after = e.clientY > r.top + r.height / 2;
    el.classList.add(drag.after ? 'dropafter' : 'dropbefore');
  }
});
const endDrag = (go) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  dropMarks();
  d.tr.classList.remove('dragging');
  if (go && d.over) moveCase(d.id, d.over.dataset.id, d.after);
};
$('casetable').addEventListener('pointerup', () => endDrag(true));
$('casetable').addEventListener('pointercancel', () => endDrag(false));
$('casetable').addEventListener('keydown', (e) => {
  const g = e.target.closest('.grip');
  if (!g || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  const order = sortedCases();
  const i = order.findIndex((c) => c.id === g.dataset.grip);
  const j = i + (e.key === 'ArrowUp' ? -1 : 1);
  if (j < 0 || j >= order.length) return;
  moveCase(g.dataset.grip, order[j].id, e.key === 'ArrowDown');
  $('casetable').querySelector(`.grip[data-grip="${g.dataset.grip}"]`)?.focus();
});

// ---------- a bigger photo while the pointer is on a row's thumbnail ----------
const zoom = document.createElement('img');
zoom.className = 'thumbzoom';
zoom.alt = '';
zoom.hidden = true;
document.body.append(zoom);
$('casetable').addEventListener('pointerover', (e) => {
  const img = e.target.closest('img[data-zoom]');
  if (!img || e.pointerType === 'touch') return;
  zoom.src = img.src;
  const r = img.getBoundingClientRect();
  zoom.style.left = `${Math.round(r.right + 10)}px`;
  zoom.style.top = `${Math.round(Math.max(8, Math.min(innerHeight - 208, r.top + r.height / 2 - 100)))}px`;
  zoom.hidden = false;
});
$('casetable').addEventListener('pointerout', (e) => { if (e.target.closest('img[data-zoom]')) zoom.hidden = true; });
addEventListener('scroll', () => { zoom.hidden = true; }, { passive: true });

$('casetable').addEventListener('change', (e) => {
  if (e.target.dataset.status) { setStatus(e.target.dataset.status, e.target.value); return; }
  const p = e.target.closest('[data-pick]');
  if (!p) return;
  const id = p.dataset.pick;
  store.picked = p.checked ? [...new Set([...store.picked, id])] : store.picked.filter((x) => x !== id);
  if (store.picked.length < 2) store.comparing = false;
  save(); renderTable();
});
$('casetable').addEventListener('click', (e) => {
  if (e.target.closest('.grip,.pick') || (!guest && e.target.closest('td.st'))) return;
  const s = e.target.closest('[data-sort]');
  if (s) {
    const k = s.dataset.sort;
    store.sort = [k, store.sort[0] === k ? -store.sort[1] : (['adv', 'irr', 'area', 'maxp'].includes(k) ? -1 : 1)];
    save(); renderTable(); return;
  }
  const ht = e.target.closest('[data-heart]');
  if (ht) { vote(ht.dataset.heart, 'yes'); return; }
  const del = e.target.closest('[data-del]');
  if (del) { remove(del.dataset.del); return; }
  const fp = e.target.closest('[data-fpgo]');
  if (fp) { e.preventDefault(); select(fp.dataset.fpgo); $('cfloorplan')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  const row = e.target.closest('tr[data-id]');
  if (row && !e.target.closest('a')) select(row.dataset.id, true);
});

// a visitor's ♥ or not for me; the same one again takes it back
function vote(id, v) { setMark(id, { vote: markOf(id).vote === v ? '' : v }); renderTable(); renderMap(); refreshMarks(); }
const refreshMarks = () => { const c = byId(store.selected); if (guest && c) for (const b of $('casedetail').querySelectorAll('[data-gvote]')) b.setAttribute('aria-pressed', String(markOf(c.id).vote === b.dataset.gvote)); };
addEventListener('aa:markstate', () => { if ($('gstate')) $('gstate').textContent = markState(); });
addEventListener('aa:marks', () => { dirty = true; if (isCases() && !$('casesview').classList.contains('vmode')) whenIdle(refreshKeepingFocus); });
$('sharelist').addEventListener('click', openShare);

function select(id, scroll) {
  store.selected = id; save();
  renderTable(); renderDetail(); highlightPins();
  if (scroll) $('casedetail').scrollIntoView({ block: 'start' });
}

// ---------- delete with undo ----------
let lastDeleted = null;
const DELETED = 'apartment-analyzer.deleted'; // the flats deleted in this browser, whose photos can go
const deletedIds = () => { try { const l = JSON.parse(storage.getItem(DELETED) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
function remove(id) {
  const i = store.cases.findIndex((c) => c.id === id);
  if (i < 0) return;
  const [c] = store.cases.splice(i, 1);
  lastDeleted = { c, i };
  try { storage.setItem(DELETED, JSON.stringify([...deletedIds(), id].slice(-200))); } catch { /* its photos stay */ }
  // its photos stay until the next visit, so Undo brings them back; then they are cleared (see the end of this file)
  if (store.selected === id) store.selected = store.cases[Math.min(i, store.cases.length - 1)]?.id ?? null;
  save(); render();
  status(`Deleted ${named(c)}. <button id="undodel" class="btn small inv" type="button">Undo</button>`);
}
$('casestatus').addEventListener('click', (e) => {
  if (e.target.id !== 'undodel' || !lastDeleted) return;
  store.cases.splice(Math.min(lastDeleted.i, store.cases.length), 0, lastDeleted.c);
  store.selected = lastDeleted.c.id;
  status(`Restored ${named(lastDeleted.c)}.`);
  lastDeleted = null;
  save(); render();
});

// ---------- floor plan (floorplan.js) ----------
function planBadge(c, iconOnly) {
  const d = matchDesign(c, floorDesigns()).design;
  return d ? ` <a class="fpbadge${iconOnly ? ' ico' : ''}" href="#case-${c.id}" data-fpgo="${c.id}" title="Floor design: ${esc(d.name)}"${iconOnly ? ' aria-label="Floor plan"' : ''}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2h12v12H2zM2 8h5V5M7 2v1M10 8h4M10 8v6" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>${iconOnly ? '' : 'plan'}</a>` : '';
}
function linkFloorPlan(c, link) {
  if (!c) return;
  if (link) c.floorPlan = link; else delete c.floorPlan;
  save(); renderTable(); showFloorPlan(c);
  status(!link ? `${named(c)} shows the design named after its address.` : link.id === 'none' ? `No floor design is shown for ${named(c)}.` : `The design is now linked to ${named(c)}.`);
}

// a simple lightbox for the gallery
let photoBox = null;
function openPhoto(id, i) {
  const urls = photoUrls.get(id) || [];
  if (!urls.length) return;
  if (!photoBox) {
    photoBox = document.createElement('dialog');
    photoBox.className = 'photobox';
    photoBox.innerHTML = '<img alt=""><button type="button" class="pb-prev" aria-label="Previous photo">‹</button><button type="button" class="pb-next" aria-label="Next photo">›</button><button type="button" class="pb-close" aria-label="Close">×</button><span class="pb-n"></span>';
    document.body.append(photoBox);
    const step = (k) => openPhoto(photoBox.dataset.id, (+photoBox.dataset.i + k + (photoUrls.get(photoBox.dataset.id) || [1]).length) % (photoUrls.get(photoBox.dataset.id) || [1]).length);
    photoBox.addEventListener('click', (e) => {
      if (e.target.closest('.pb-prev')) step(-1);
      else if (e.target.closest('.pb-next')) step(1);
      else if (e.target.closest('.pb-close') || e.target === photoBox) photoBox.close();
    });
    photoBox.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });
  }
  photoBox.dataset.id = id; photoBox.dataset.i = i;
  photoBox.querySelector('img').src = urls[i];
  photoBox.querySelector('.pb-n').textContent = `${i + 1} / ${urls.length}`;
  if (!photoBox.open) photoBox.showModal();
}

const FIELDS = [
  ['address', 'Address', 'text'],
  ['postcode', 'Postcode', 'text'],
  ['city', 'City', 'text'],
  ['price', 'Cash price', 'kr'],
  ['ejerudgiftYear', 'Ejerudgift, first year', 'kr', 'Property taxes, common charges and the association\'s loans'],
  ['heatingYear', 'Heating a year', 'kr', 'Blank uses the model; 0 if it is in the fællesudgifter'],
  ['waterYear', 'Water a year', 'kr', 'Blank uses the model; 0 if it is in the fællesudgifter'],
  ['area', 'Floor area (BBR)', 'm²'],
  ['rooms', 'Rooms', 'num'],
  ['built', 'Built', 'num'],
  ['energy', 'Energy label', 'text'],
  ['valuation', 'Public valuation', 'kr'],
  ['debtOutside', 'Association debt outside the price', 'kr', 'The flat\'s share, paid through the ejerudgift'],
  ['plannedLoan', 'Association loan coming, this flat\'s share', 'kr', 'Decided but not yet in the ejerudgift (e.g. for a new roof). The analysis adds its payments to the ejerudgift'],
  ['upfrontExtra', 'Extra cash at purchase', 'kr', 'Announced levies and other one-off costs'],
  ['renovation', 'Renovation after buying', 'kr', 'Paid in cash and counted in the cash needed. Blank uses the floor design\'s renovation budget (its middle) when it has one; 0 leaves it out'],
  ['pledgeReuse', 'Seller\'s mortgages you can reuse', 'kr', 'Total principal under “Sælgers pant til brug for tinglysningsafgiftsreduktion”. You pay the 1.25 % mortgage deed tax only on loans above it'],
  ['rent', 'Rent for a comparable flat, per month', 'kr'],
  ['compValue', 'Value from comparable sales', 'kr', 'What sold flats nearby say this one is worth (e.g. Boligsiden\'s sold prices, per m² × the area). The bid table can value the flat at it'],
];

// Arrow steps for a case's own figures (yearly amounts from the brochure; see steps.js for the model's)
const CASE_STEPS = { price: 25000, ejerudgiftYear: 1000, heatingYear: 500, waterYear: 500, area: 1, built: 1,
  valuation: 25000, compValue: 25000, debtOutside: 5000, plannedLoan: 5000, upfrontExtra: 1000, renovation: 10000, pledgeReuse: 10000, rent: 250 };
// How the bid tables value the flat (shared with the model): what you pay unless you chose otherwise
// (stored as bidWorth: the older bidValue setting defaulted to the asking price and is left behind)
const bidMode = () => (store.bidWorth === 'asking' || store.bidWorth === 'comps' ? store.bidWorth : 'paid');
function bidValueNote(mode, worth, asking, what) {
  if (mode === 'asking') return `The flat is worth the ${what} whatever you pay, so a bid accepted lower counts as a gain on day one, and the flat grows from the ${what}. This is the optimistic view: a seller who accepts less is a sign the flat is worth less.`;
  if (mode === 'comps' && worth > 0) return `The flat is worth ${kr(worth)} from comparable sales (${pct(Math.abs(asking - worth) / asking)} ${worth <= asking ? 'below' : 'above'} the ${what}) whatever you pay, and grows from there. Paying less than that is a gain, paying more a loss, in every column including the ${what}.`;
  return `${mode === 'comps' ? '<b>No value from comparable sales yet</b>: enter it in the fields above (Value from comparable sales). Until then, ' : ''}The flat is worth what you pay, as if the market agrees with your price: it grows from it, so a lower bid changes only the costs. Choose the comparable sales to judge a bid against what similar flats sold for.`;
}
// The named prices of a flat's bid table: your bid and the information sheet's advice
function bidNames(c, own = c.bid > 0 ? c.bid : null) {
  const b = c.review?.bid;
  return [[own, 'Your bid'], [b?.open, 'Sheet: first bid'], [b?.max, 'Sheet: most']]
    .filter(([p]) => p > 0).map(([price, tag]) => ({ price, tag }));
}

// ---------- detail ----------
// The case page, top to bottom: photos and floor plan; the flat in one line (verdict, chips, summary,
// the sheet's topics as a strip); the money (figures, a chart over the sale years, month 1); bidding
// (every price that matters on one line, a short bid table); one list of what to do before bidding;
// getting around; and the reference parts (fields, brochure facts, the sheet's tools) folded away.
const ui = { topic: null, summary: false, bidAll: false, folds: {}, fitOpen: false, list: 'active' }; // page state that is not saved
const foldOpen = (id, dflt = false) => (id in ui.folds ? ui.folds[id] : dflt);

function photosHtml(c) {
  const urls = photoUrls.get(c.id) || [];
  if (!urls.length) return '';
  const shown = urls.slice(0, 5), more = urls.length - shown.length;
  return `<div class="cphead"><h3>Photos <small>${urls.length}</small></h3><button type="button" class="btn small" id="cdelphotos">Remove photos</button></div>
    <div class="cpphotos n${shown.length}" aria-label="Photos from the brochure">${shown.map((u, i) => `<button type="button" class="ph${i === 0 ? ' big' : ''}" data-ph="${i}" aria-label="Photo ${i + 1} of ${urls.length}"><img src="${u}" alt="" loading="lazy">${i === shown.length - 1 && more > 0 ? `<span class="more">+${more} photo${more > 1 ? 's' : ''}</span>` : ''}</button>`).join('')}</div>`;
}

// where the flat is: a small map with the flat and your places, and the times to them
let mini = null;
const miniPins = [];
function renderLocation(c, locText) {
  const boxEl = $('cdloc');
  boxEl.hidden = !c.loc;
  if (!c.loc) { if (mini) { mini.remove(); mini = null; } return; }
  const places = store.places.filter((p) => p.loc);
  $('cdlocwhere').textContent = [[c.f.postcode, c.f.city].filter(Boolean).join(' '), c.loc.source === 'postcode' ? 'approximate' : ''].filter(Boolean).join(' · ');
  $('cdlocwhere').title = locText;
  $('cdlocgm').href = `https://www.google.com/maps/search/?api=1&query=${c.loc.lat.toFixed(6)},${c.loc.lng.toFixed(6)}`;
  $('cdloctrips').innerHTML = places.map((p) => `<span class="lt"><span class="pl-tag">${placeTag(p)}</span> ${esc(p.name)} ${tripCellShort(c, p)}</span>`).join('')
    || `<span class="note">${esc(locText)} Add your places next to the map of all flats to see the times to them here.</span>`;
  if (!window.L) return;
  if (!mini) {
    mini = L.map('cdminimap', { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    mini.createPane('base').style.zIndex = 150;
    L.polygon(CPH_LAND, { pane: 'base', className: 'land', interactive: false }).addTo(mini);
    const t = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(mini);
    // no street tiles here (the artifact viewer, offline): the postcode areas, as on the big map
    let ok = false, errs = 0;
    t.on('tileload', () => { ok = true; });
    t.on('tileerror', () => {
      if (ok || ++errs < 3 || !mini) return;
      mini.removeLayer(t);
      mini.createPane('labels').style.zIndex = 450;
      mini.getPane('labels').style.pointerEvents = 'none';
      for (const a of POSTCODE_AREAS) {
        L.polygon(a.rings, { pane: 'base', className: 'pcarea', interactive: false }).addTo(mini);
        L.marker(a.c, { pane: 'labels', interactive: false, keyboard: false,
          icon: L.divIcon({ className: 'pclabel', html: `<b>${a.from === a.to ? a.from : `${a.from}–${a.to}`}</b><span>${esc(a.name)}</span>`, iconSize: [120, 32], iconAnchor: [60, 16] }) }).addTo(mini);
      }
      $('cdminimap').classList.add('offline');
    });
    mini._for = null;
  }
  for (const m of miniPins.splice(0)) mini.removeLayer(m);
  const here = [c.loc.lat, c.loc.lng];
  miniPins.push(L.marker(here, { icon: pinIcon(c), keyboard: false, title: label(c), zIndexOffset: 1000 }).addTo(mini));
  for (const p of places) {
    miniPins.push(L.marker([p.loc.lat, p.loc.lng], { keyboard: false, title: p.name, icon: L.divIcon({ className: 'place', html: `<span>${placeTag(p)}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }) })
      .bindTooltip(esc(p.name), { direction: 'top', offset: [0, -14], className: 'maptip' }).addTo(mini));
  }
  // fit the flat and your places on first show and when the flat or the places move; keep your own pan/zoom otherwise
  const key = [c.id, ...[c.loc, ...places.map((p) => p.loc)].map((l) => `${l.lat.toFixed(5)},${l.lng.toFixed(5)}`)].join('|') + `|${$('cdphotos').childElementCount}`; // photos arriving change the map's height
  requestAnimationFrame(() => {
    if (!mini) return;
    mini.invalidateSize();
    if (mini._for === key) return;
    mini._for = key;
    if (places.length) mini.fitBounds(L.latLngBounds([here, ...places.map((p) => [p.loc.lat, p.loc.lng])]), { padding: [24, 24], maxZoom: 14 });
    else mini.setView(here, 14);
  });
}

// the flat in a row of short facts
function chipsHtml(c, a) {
  const f = c.f, d = c.d || {}, r = c.review;
  const chip = (html, t) => (html ? `<span class="chip"${t ? ` title="${esc(t)}"` : ''}>${html}</span>` : '');
  const small = (t) => (t ? ` <small>${t}</small>` : '');
  const topic = (id) => r?.topics.find((t) => t.id === id);
  const tchip = (id, name) => { const t = topic(id); return t ? chip(`${name} <b class="ts-${t.status}">${esc(TOPIC_STATUS[t.status].toLowerCase())}</b>`) : ''; };
  const heat = f.heatingYear === 0 ? 'Heating in the fællesudgifter' : f.heatingYear > 0 ? `${d.heatingType ? esc(enHeatingType(d.heatingType)).replace(/^./, (x) => x.toUpperCase()) : 'Heating'} <b>${nf(f.heatingYear / 12)}</b>/mo` : '';
  return `<div class="chips">
    ${f.price > 0 ? chip(`<b>${kr(f.price)}</b>`) : ''}
    ${f.area > 0 ? chip(`<b>${nf(f.area)} m²</b>${small(d.areaTinglyst && d.areaTinglyst !== f.area ? `${d.areaTinglyst} tinglyst` : '')}`) : ''}
    ${a.perM2 ? chip(`<b>${nf(a.perM2)}</b> kr/m²${small(a.priceToValuation ? `${a.priceToValuation.toFixed(2)}× valuation` : '')}`) : ''}
    ${f.rooms > 0 ? chip(`<b>${nf(f.rooms)}</b> room${f.rooms > 1 ? 's' : ''}`) : ''}
    ${f.built > 0 ? chip(`Built <b>${f.built}</b>`) : ''}
    ${f.energy ? chip(`Energy <b>${esc(f.energy)}</b>`) : ''}
    ${f.ejerudgiftYear > 0 ? chip(`Ejerudgift <b>${nf(f.ejerudgiftYear / 12)}</b>/mo${small(a.plannedLoanMonthly ? `+${nf(a.plannedLoanMonthly)} coming` : '')}`, a.plannedLoanMonthly ? 'The association\'s decided loan adds this once it starts' : '') : ''}
    ${heat ? chip(heat) : ''}
    ${f.debtOutside > 0 ? chip(`Association debt <b>${kr(f.debtOutside)}</b>`, 'The flat\'s share, on top of the price') : ''}
    ${tchip('pets', 'Pets')}${tchip('letting', 'Renting out')}
    ${(() => { const s = mainSun(designOf(c)); return s ? chip(`☀ ${esc(s.name)} faces <b>${esc(s.facing)}</b>${small(`${s.dec} h sun 21 Dec, ${s.jun} h 21 Jun`)}`, 'Direct sun through the windows, from the floor design (north as set there)') : ''; })()}
    ${(() => { const s = noiseSummary(c); return s ? chip(`Road noise <b class="nz-${s.tone}">${s.day}</b>${small(`${s.word}, ${s.night} at night${s.atPin ? ', at the pin' : ''}`)}`, NOISE_NOTE) : c.roadNoise && !c.roadNoise.error ? chip('Road noise <b>not mapped here</b>', NOISE_NOTE) : ''; })()}
    ${listingText(c) ? chip(`${c.listing.url ? `<a href="${esc(c.listing.url)}" target="_blank" rel="noopener noreferrer">` : ''}${esc(listingText(c))}${c.listing.url ? ' ↗</a>' : ''}`, 'From the listing on Boligsiden, checked ' + (c.listing.checked || '').slice(0, 10)) : ''}
  </div>`;
}

// the fit score's rules for this flat, and its features (click one to say yes, no or don't know)
function fitHtml(c) {
  const f = fitOf(c), guessed = guessFeatures(c, designOf(c));
  const FROM = { you: 'set by you', sheet: 'from the information sheet', brochure: 'guessed from the brochure or the floor design' };
  const feats = FEATURES.map(([k, n]) => {
    const fv = featureOf(c, k, guessed);
    return `<button type="button" class="feat ${fv.v === true ? 'yes' : fv.v === false ? 'no' : 'unk'}" data-feat="${k}" title="${esc(`${n}: ${fv.v == null ? 'not known' : fv.v ? 'yes' : 'no'}${fv.from ? ` (${FROM[fv.from]})` : ''}. Click to change.`)}">${fv.v === true ? '✓' : fv.v === false ? '✕' : '?'} ${esc(n.replace(/ \(.*\)$/, '').replace(/^Has a (.)/, (m, x) => x.toUpperCase()))}${fv.from === 'you' ? '' : fv.from ? '<i>*</i>' : ''}</button>`;
  }).join('');
  const fl = flatFloor(c);
  const rules = f.score == null ? `<button type="button" class="lnk" data-fitset>Set your must-haves</button> to score how well each flat suits you.`
    : `${fitBadge(f, true)} <span class="fitrows">${f.rows.map((r) => `<span class="fr ${r.ok === true ? 'ok' : r.ok === false ? (r.w === 3 ? 'bad must' : 'bad') : 'unk'}" title="${esc(r.text || 'Not known yet')}">${r.ok === true ? '✓' : r.ok === false ? '✕' : '?'} ${esc(r.label.replace(/, at (least|most)$/, ''))}</span>`).join('')}</span> <button type="button" class="lnk" data-fitset>Change</button>`;
  return `<div class="fitline"><div class="fitscore"><b>Fit</b> ${rules}</div><div class="feats"><b>Has</b>${fl != null ? `<span class="feat flr" title="Floor, from the address">${esc(floorName(fl))}</span>` : ''}${feats}</div>${bathLine(c)}</div>`;
}

// the bathroom, in words on a shared page and to correct on your own
function bathLine(c) {
  const b = bathOf(c), s = bathSummary(c);
  const note = s?.note ? `<span class="bnote">${esc(s.note)}</span>` : '';
  if (guest) return s ? `<div class="feats"><b>Bathroom</b>${esc(s.text)}${note}</div>` : '';
  const sel = (k, name, list) => `<select data-bath="${k}" aria-label="Bathroom: ${name}"><option value="">${name} not known</option>${list.map(([x, n, d]) => `<option value="${x}" title="${esc(d)}"${b?.[k] === x ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  return `<div class="feats"><b>Bathroom</b>${sel('type', 'Type', BATH_TYPES)}${sel('state', 'Condition', BATH_STATES)}${s?.m2 ? `<span>${esc(s.m2)}</span>` : ''}${note}</div>`;
}

// the sheet's topics as one strip; a click shows the topic's text under it
function topicStrip(r) {
  if (!r?.topics.length) return '';
  const order = TOPICS.map(([k]) => k), names = Object.fromEntries(TOPICS);
  const topics = [...r.topics].sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
  const open = topics.find((t) => t.id === ui.topic);
  const mark = { warn: '▲ ', bad: '■ ', ok: '✓ ', unknown: '? ', note: '' };
  return `<div class="tstrip" role="group" aria-label="The information sheet's topics">${topics.map((t) => `<button type="button" class="ts ${t.status}${open === t ? ' on' : ''}" data-topic="${t.id}" aria-expanded="${open === t}">${esc(names[t.id].replace(' and its finances', '').replace(', registrations and soil', ' and soil'))}<i>${mark[t.status]}${esc(TOPIC_STATUS[t.status])}</i></button>`).join('')}</div>
    ${open ? `<div class="tsopen ${open.status}"><h4>${esc(names[open.id])} <span>${esc(TOPIC_STATUS[open.status])}</span></h4><p>${para(open.text)}</p></div>` : ''}`;
}

// ---- charts (drawn after the page, at its width) ----
const svgNum = (n) => Math.round(n * 10) / 10;
const short = (n) => krk(n);
// how far buying is ahead, for each year you could sell: your outlook, and the band to the two others
function advChart(a, W) {
  const H = 260, L = 64, R = 14, T = 16, B = 28;
  const N = Math.min(a.curve.base.length, Math.max(15, a.atYear + 5));
  const pick = (arr) => arr.slice(0, N);
  const base = pick(a.curve.base), pes = pick(a.curve.pessimistic), opt = pick(a.curve.optimistic);
  const top = Math.max(...base, 1) * 1.3;
  const low = Math.max(Math.min(0, ...base, ...pes) * 1.1, -0.6 * top);
  const x = (i) => L + (N > 1 ? (i / (N - 1)) * (W - L - R) : 0);
  const y = (v) => T + (1 - (Math.min(Math.max(v, low), top) - low) / (top - low)) * (H - T - B);
  const step = [50000, 100000, 250000, 500000, 1e6, 2e6, 5e6].find((s) => (top - low) / s <= 5) || 1e7;
  let g = '';
  for (let v = Math.ceil(low / step) * step; v <= top; v += step) {
    g += `<line x1="${L}" x2="${W - R}" y1="${svgNum(y(v))}" y2="${svgNum(y(v))}" class="${v === 0 ? 'zero' : 'grid'}"/><text x="${L - 8}" y="${svgNum(y(v) + 4)}" text-anchor="end">${v === 0 ? '0' : short(v).replace(/^\+/, '')}</text>`;
  }
  const every = N > 20 ? 5 : N > 10 ? 2 : 1;
  for (let i = 0; i < N; i++) if ((i + 1) % every === 0 || i === 0) g += `<text x="${svgNum(x(i))}" y="${H - 8}" text-anchor="middle">${i === 0 ? 'year 1' : i + 1}</text>`;
  const line = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${svgNum(x(i))},${svgNum(y(v))}`).join('');
  const band = line(opt) + pes.map((v, i) => `L${svgNum(x(N - 1 - i))},${svgNum(y(pes[N - 1 - i]))}`).join('') + 'Z';
  const s = a.atYear - 1, sx = x(s);
  // where the pessimistic outlook turns: renting wins from that year on
  let turn = null;
  for (let i = s + 1; i < N; i++) if (pes[i] < 0 && pes[i - 1] >= 0) { turn = i; break; }
  const lab = (tx, ty, text, cls, anchor = 'start') => `<text x="${svgNum(tx)}" y="${svgNum(ty)}" class="${cls}" text-anchor="${anchor}">${esc(text)}</text>`;
  const hit = base.map((v, i) => `<rect x="${svgNum(x(i) - (W - L - R) / (2 * Math.max(1, N - 1)))}" y="${T}" width="${svgNum((W - L - R) / Math.max(1, N - 1))}" height="${H - T - B}" fill="transparent" data-t="Sell after year ${i + 1}: buying ${v >= 0 ? 'ahead by' : 'behind by'} ${kr(Math.abs(v))} in your outlook; pessimistic ${krs(pes[i])}, optimistic ${krs(opt[i])}"/>`).join('');
  return `<svg class="advchart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="How far buying is ahead of renting for each year you could sell, in your outlook ${krs(base[s])} after year ${a.atYear}">
    <defs><clipPath id="advclip"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></clipPath></defs>
    ${g}<g clip-path="url(#advclip)"><path d="${band}" class="oband"/><path d="${line(pes)}" class="pes"/><path d="${line(base)}" class="base"/></g>
    <line x1="${svgNum(sx)}" x2="${svgNum(sx)}" y1="${T}" y2="${H - B}" class="sale"/><circle cx="${svgNum(sx)}" cy="${svgNum(y(base[s]))}" r="5" class="dot"/>
    ${lab(sx + (sx > W * 0.7 ? -8 : 8), T + 12, `You sell after year ${a.atYear}: ${short(base[s])}`, 'lab', sx > W * 0.7 ? 'end' : 'start')}
    ${turn != null ? `<circle cx="${svgNum(x(turn))}" cy="${svgNum(y(pes[turn]))}" r="4" class="pdot"/>${lab(Math.min(x(turn), W - R - 4), y(pes[turn]) + 20, `Pessimistic: renting wins from year ${turn + 1}`, 'plab', x(turn) > W * 0.6 ? 'end' : 'middle')}` : ''}
    ${hit}</svg>`;
}

// every price that matters on one line, coloured by where buying still beats renting (pline.js)
const priceLine = (c, a, W) => linePrices({ asking: c.f.price, valuation: c.f.valuation, compValue: c.f.compValue, open: c.review?.bid?.open, max: c.review?.bid?.max, maxPrice: a.maxPrice, maxPriceWeak: a.maxPriceWeak, own: c.bid }, W);

function drawCharts(c, a) {
  if (!a?.ok) return;
  const w = (id) => Math.max(280, Math.floor($(id)?.clientWidth || 0));
  if ($('cpchart')) $('cpchart').innerHTML = advChart(a, w('cpchart'));
  if ($('cpline')) $('cpline').innerHTML = priceLine(c, a, w('cpline'));
}
let resizeT = 0;
addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { const c = byId(store.selected); if (c && !$('casedetail').hidden) drawCharts(c, analyses.get(c.id)); }, 150); });

// month 1: where the money goes, buying against renting
function monthHtml(a) {
  const y = a.res.years[0], m = (v) => v / 12;
  const parts = [
    ['Interest', m(y.interest.total), 'gone'], ['Ejerudgift', m(y.costs.ejer), 'gone2'],
    ['Heating', m(y.costs.heat), 'run'], ['Water', m(y.costs.water), 'run'], ['Repairs', m(y.costs.repairs), 'run2'],
    ['Paid off the loan', m(y.principal.total), 'kept'],
  ].filter(([, v]) => v > 0.5);
  const rent = m(y.rent), max = Math.max(m(y.cashOut), rent);
  const seg = ([n, v, cls]) => `<span class="mseg ${cls}" style="width:${(v / max) * 100}%" data-t="${esc(n)}: ${kr(v)} a month">${v / max > 0.11 ? `<b>${esc(n)}</b>${nf(v)}` : ''}</span>`;
  const running = parts.filter(([, , cls]) => cls.startsWith('run')).reduce((s, [, v]) => s + v, 0);
  return `<div class="month">
    <div class="mrow"><span class="mname">Buying</span><div class="mtrack">${parts.map(seg).join('')}</div></div>
    <div class="mrow"><span class="mname">Renting</span><div class="mtrack">${seg(['Rent', rent, 'rentc'])}</div></div>
    <div class="mlegend"><span><i class="gone"></i>Gone for good</span><span><i class="run"></i>Running costs</span><span><i class="kept"></i>Stays yours</span></div>
    <p class="note">The interest deduction gives back ${kr(m(y.deduction))}, so month 1 costs ${kr(a.monthlyNet)}. Of that, <b>${kr(a.monthlyLost)}</b> is interest and ejerudgift, gone for good, against ${kr(rent)} of rent; ${kr(m(y.principal.total))} pays off the loan and stays yours${running > 0.5 ? `; ${kr(running)} is heating, water and repairs` : ''}.</p></div>`;
}

// ---- bidding ----
// The flat at the asking price, a few lower bids and your own bid, side by side: what a lower price
// does to the cash, the loans, the monthly cost and how far buying beats renting.
function bidBlock(c, a) {
  if (!a.ok || guest) return ''; // bidding is the owner's
  const model = modelLink.inputs(), opts = caseOpts(c, model), asking = c.f.price;
  const own = c.bid > 0 && c.bid < asking * 1.2 ? c.bid : null;
  const mode = bidMode(), worth = bidWorth(c, mode);
  // valued at the price paid or the asking price, the asking column is the flat's own analysis
  const same = (price) => price === asking && (!worth || worth === asking);
  const named = bidNames(c, own);
  const all = bidColumns(asking, named);
  // the short table: the asking price and the named prices, or the steps below it when there are none
  const shown = ui.bidAll || !named.length ? all : all.filter((x) => x.price === asking || x.tags.length);
  const cols = shown.map(({ price, tags }) => {
    const b = same(price) ? a : analyzeBid(c, model, a.atYear, price, opts, mode);
    return { price, tags, b, weak: same(price) ? a.pessimistic : project(scenarioInputs(b.inputs, 'pessimistic')).years[b.atYear - 1].rvb.advantage };
  });
  const base = cols.find((x) => x.price === asking).b, baseWeak = cols.find((x) => x.price === asking).weak;
  // the change from the asking price, in small: + is better for you
  const diff = (v, ref, better, fmt = nf, eps = 0.5) => (v == null || ref == null || Math.abs(v - ref) < eps ? '' : `<small class="${(v - ref) * better > 0 ? 'up' : 'down'}">${v > ref ? '+' : '−'}${fmt(Math.abs(v - ref))}</small>`);
  const pp = (x) => (x * 100).toFixed(1) + ' pt';
  const rows = [
    ['Below the asking price', (x) => (x.price === asking ? 'asking price' : (x.price > asking ? `${kr(x.price - asking)} above <small>${pct((x.price - asking) / asking)}</small>` : `${kr(asking - x.price)} <small>${pct((asking - x.price) / asking)}</small>`)), '', true],
    ['Price per m²', (x) => (x.b.perM2 ? nf(x.b.perM2) + diff(x.b.perM2, base.perM2, -1) : '–')],
    ['× public valuation', (x) => (x.b.priceToValuation ? x.b.priceToValuation.toFixed(2) + '×' : '–')],
    ['Cash needed at purchase', (x) => nf(x.b.cash) + diff(x.b.cash, base.cash, -1), 'Your down payment stays the same cash; the deed tax (0.6 % of the price) and the loan fees fall with the price'],
    ['Loans', (x) => nf(x.b.loans) + diff(x.b.loans, base.loans, -1)],
    ['Month 1 after the interest deduction', (x) => nf(x.b.monthlyNet) + diff(x.b.monthlyNet, base.monthlyNet, -1), 'Interest, bidragssats, principal, ejerudgift, heating, water and repairs, less the deduction. The ejerudgift and property taxes follow the public valuation, not the price, so they stay the same', true],
    ['of which interest and ejerudgift', (x) => nf(x.b.monthlyLost) + diff(x.b.monthlyLost, base.monthlyLost, -1), 'The part that is gone for good; the principal stays yours as equity'],
    [`Ahead of renting after ${a.atYear} years`, (x) => krs(x.b.advantage) + diff(x.b.advantage, base.advantage, 1), '', true],
    ['  under the pessimistic outlook', (x) => krs(x.weak) + diff(x.weak, baseWeak, 1), '', true],
    ['IRR', (x) => pct(x.b.irr) + diff(x.b.irr, base.irr, 1, pp, 0.0005)],
    ['Break-even year', (x) => (x.b.breakEven ?? `>${x.b.res.years.length}`)],
    ['Effective loan rate after tax', (x) => (x.b.res.loanRate ? pct(x.b.res.loanRate.afterTax, 2) : '–')],
  ].filter((r) => ui.bidAll || r[3]);
  const lo = Math.floor((asking * 0.8) / 5000) * 5000;
  const r = c.review;
  return `<section class="cpsec" id="cbids"><h2 class="cph">Bidding</h2>
    <p class="note">The asking price, the information sheet's advice, the public valuation, the comparable sales and the model's highest prices on one line. Where the line is <span class="k ok">teal</span>, buying beats renting after ${a.atYear} years even in the pessimistic outlook; <span class="k mid">amber</span>, only in your outlook; <span class="k bad">red</span>, renting wins. Click the line to bid there.</p>
    <div id="cpline" class="cpline"></div>
    <div class="bidset"><label for="cbid">Your bid</label><div class="unit"><input id="cbid" type="number" inputmode="decimal" step="5000" min="0" value="${own ?? ''}" placeholder="${nf(asking)}"><span>kr</span></div>
      <input id="cbidslider" class="slider" type="range" min="${lo}" max="${asking}" step="5000" value="${own ?? asking}" aria-label="Your bid">
      <span class="note">${own ? `${kr(asking - own)} (${pct((asking - own) / asking)}) below the asking price` : 'Type, drag or click the line to add a bid as a column'}</span>
      <label class="sel">The flat is worth <select id="cbidvalue">${[['paid', 'what you pay'], ['comps', 'the comparable sales'], ['asking', 'the asking price']].map(([k, n]) => `<option value="${k}"${mode === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <p class="note">${bidValueNote(mode, worth, asking, 'asking price')} Under each figure, the change from the asking price, <span class="up">teal</span> where it is better for you.</p>
    <div class="scroll"><table class="num bidtable"><thead><tr><th></th>${cols.map((x) => `<th class="${x.tags.length ? 'own' : ''}">${x.tags.map((t) => esc(t) + '<br>').join('')}${nf(x.price)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([n, fn, t]) => `<tr><th${t ? ` title="${esc(t)}"` : ''} class="${n.startsWith('  ') ? 'sub' : ''}">${n.trim()}</th>${cols.map((x) => `<td class="${x.tags.length ? 'own' : ''}">${fn(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="note"><button type="button" class="lnk" id="cbidall">${ui.bidAll ? 'Fewer rows and prices' : 'Every row, and prices 2.5–10 % below the asking price'}</button></p>
    ${r?.bid ? `<details class="fold" data-fold="sheetbid"${foldOpen('sheetbid') ? ' open' : ''}><summary>The information sheet's advice</summary>${bidAdvice(r, c)}</details>` : ''}
  </section>`;
}

// ---- before you bid: the sheet's checklist and questions, and the analysis's own points, in one list ----
function todoHtml(c, a) {
  const r = c.review, flags = (a.flags || []).filter(([, t]) => !/buying beats renting only if/.test(t));
  const list = r ? r.checklist.map((t, i) => ({ ...t, i })) : [];
  const item = (t) => `<li class="${t.status}${t.done ? ' done' : ''}"><input type="checkbox" id="crc${t.i}" data-ri="${t.i}" ${t.done ? 'checked' : ''}><label for="crc${t.i}">${esc(t.text)}${t.note ? `<small>${esc(t.note)}</small>` : ''}</label></li>`;
  const group = (status, name) => { const xs = list.filter((t) => t.status === status); return xs.length ? `<h4>${name} <span class="n">${xs.filter((t) => !t.done).length}</span></h4><ul class="rcheck">${xs.map(item).join('')}</ul>` : ''; };
  const open = list.filter((t) => t.status !== 'ok' && !t.done).length;
  const fine = list.filter((t) => t.status === 'ok');
  const flagHtml = flags.length ? `<h4>From the analysis <span class="n">${flags.length}</span></h4><ul class="checks">${flags.map(([lvl, t]) => `<li class="${lvl}"><b>${lvl === 'serious' ? 'Ask first' : lvl === 'warning' ? 'Check' : 'Note'}</b>${esc(t)}</li>`).join('')}</ul>` : '';
  // the questions go in the shorter of the two columns
  const count = (...ss) => list.filter((t) => ss.includes(t.status)).length, asks = count('ask'), own = count('bad', 'check');
  const questions = r?.questions.length ? `<h4>Questions to send <span class="n">${r.questions.length}</span> <button id="ccopyq" class="btn small" type="button">Copy them</button></h4><ol class="rq">${r.questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>` : '';
  return `<section class="cpsec" id="ctodo"><h2 class="cph">Before you bid${r ? ` <small>${open} of ${list.filter((t) => t.status !== 'ok').length} open</small>` : ''}</h2>
    ${r ? '' : '<p class="note">An information sheet adds a checklist and questions for the agent here. <button type="button" class="lnk" data-goto="creview">Get one</button></p>'}
    <div class="todo">
      ${r ? `<div>${group('bad', 'Problems')}${group('check', 'Check yourself')}${asks > own ? questions : ''}</div>
      <div>${group('ask', 'Ask the agent')}${asks > own ? '' : questions}</div>` : ''}
      <div>${flagHtml}${fine.length ? `<details class="fold" data-fold="fine"${foldOpen('fine') ? ' open' : ''}><summary>Fine <span class="n">${fine.length}</span></summary><ul class="rcheck">${fine.map(item).join('')}</ul></details>` : ''}</div>
    </div></section>`;
}

// the case's own figures, grouped
const FIELD_GROUPS = [
  ['The flat', ['address', 'postcode', 'city', 'area', 'rooms', 'built', 'energy']],
  ['Price and costs', ['price', 'ejerudgiftYear', 'heatingYear', 'waterYear', 'upfrontExtra', 'renovation', 'pledgeReuse']],
  ['The association', ['valuation', 'debtOutside', 'plannedLoan']],
  ['Your assumptions', ['rent', 'compValue']],
];
function fieldsHtml(c, a) {
  const one = ([k, name, type, hint]) => `<div class="field ${type === 'text' ? 'wide' : ''}"><label for="cf-${k}">${name}</label>${type === 'text'
    ? `<input id="cf-${k}" data-k="${k}" type="text" value="${esc(c.f[k] ?? '')}" class="txt">`
    : `<div class="unit"><input id="cf-${k}" data-k="${k}" type="number" inputmode="decimal" step="${CASE_STEPS[k] ?? (type === 'kr' ? 100 : 1)}" min="0" value="${c.f[k] ?? ''}"${k === 'rent' && a.ok ? ` placeholder="${Math.round(a.inputs.rent)}"` : ''}><span>${type === 'num' ? '' : type}</span></div>`}${k === 'rent' ? `<small>${c.f.rent > 0 ? 'This flat\'s own rent' : store.rentMode === 'size' && c.f.area > 0 ? `Blank: the model's rent scaled to ${nf(c.f.area)} m² (${nf(modelLink.inputs().rent / rentArea())} kr/m²)` : 'Blank uses the model\'s rent'}</small>` : hint ? `<small>${hint}</small>` : ''}</div>`;
  return `<form id="cfields" class="cfields cpfields" autocomplete="off">${FIELD_GROUPS.map(([g, keys]) => `<fieldset><legend>${g}</legend>${keys.map((k) => one(FIELDS.find(([fk]) => fk === k))).join('')}</fieldset>`).join('')}</form>`;
}

function renderDetail() {
  const box = $('casedetail');
  const c = byId(store.selected) || store.cases[0];
  if (!c) { box.hidden = true; return; }
  if (!$('cdhero')) {
    box.innerHTML = '<nav id="cdnav" class="cpnav" aria-label="Parts of the case page"></nav><div id="cdhead" class="casehead"></div><div id="cdhero" class="cphero"><div id="cdleft"><div id="cdphotos"></div><div id="cdloc" class="cploc"><div class="cphead"><h3>Location <small id="cdlocwhere"></small></h3><a id="cdlocgm" class="btn small" target="_blank" rel="noopener noreferrer">Google Maps ↗</a></div><div id="cdminimap" class="map minimap" role="region" aria-label="Where the flat is"></div><p id="cdloctrips" class="loctrips"></p></div></div><div id="cdfloor"></div></div><div id="cdtop"></div>';
    mountFloorPlan($('cdfloor'), { onLink: linkFloorPlan, onDesigns: () => { if (guest) whenIdle(refreshKeepingFocus); else if (isCases()) renderTable(); } });
  }
  if (box.dataset.id !== c.id) { ui.topic = null; ui.summary = false; box.dataset.id = c.id; }
  store.selected = c.id;
  box.hidden = false;
  const a = analyses.get(c.id) || {};
  const d = c.d || {}, r = c.review;
  const fact = (k, v) => (v == null || v === '' ? '' : `<div><dt>${k}</dt><dd>${v}</dd></div>`);
  const items = (list) => (list && list.length ? `<ul class="plain">${list.map((i) => `<li><span title="${esc(i.label)}">${esc(enLabel(i.label))}</span><span>${kr(i.amount)}</span></li>`).join('')}</ul>` : '');
  // brochure text in English; sentences not in the phrase list stay Danish, with a link to translate them
  const da = (text) => {
    if (!text) return '';
    const ss = enSentences(text);
    const html = ss.map((x) => (x.en ? esc(x.en) : `<i lang="da" title="Not in the translation list">${esc(x.da)}</i>`)).join(' ');
    return `<span title="${esc('Danish: ' + text.replace(/\s+/g, ' ').trim())}">${html}</span>${ss.some((x) => !x.en) ? ` <a class="tr" href="${googleTranslate(text)}" target="_blank" rel="noopener">Translate</a>` : ''}`;
  };
  const locText = !c.loc ? 'Not on the map yet.' : c.loc.source === 'address' ? 'Placed from the address.' : c.loc.source === 'postcode' ? 'Placed at the postcode centre (approximate). Drag the pin or click “Place on map”.' : 'Placed by hand.';
  const growth = (a.flags || []).find(([, t]) => /buying beats renting only if/.test(t));
  const openTodo = r ? r.checklist.filter((t) => t.status !== 'ok' && !t.done).length : 0;

  $('cdnav').innerHTML = [['cdhead', 'Overview'], ['cmoney', 'Money', a.ok], ['cbids', 'Bidding', a.ok && !guest], ['ctodo', `Before you bid${openTodo ? ` <small>${openTodo}</small>` : ''}`], ['cviewing', 'Viewing', !!c.viewing], ['ctrips', 'Getting around', store.places.length], ['cref', guest ? 'Brochure' : 'Fields and brochure']]
    .filter(([, , show]) => show !== false && show !== 0).map(([id, n]) => `<button type="button" data-goto="${id}">${n}</button>`).join('');
  const ph = photosHtml(c);
  $('cdphotos').innerHTML = ph;
  $('cdhero').classList.toggle('nophotos', !ph && !c.loc);
  renderLocation(c, locText);

  const growthNote = growth ? growth[1].replace(/^Model: /, '') : '';
  $('cdhead').innerHTML = `
    <div class="cptitle">
      <h2><span class="pin-n big">${numberOf(c)}</span> ${esc(label(c))} <small>${esc([c.f.postcode, c.f.city].filter(Boolean).join(' '))}</small></h2>
      ${r?.verdict ? `<span class="rv big ${r.verdict}">${esc(VERDICTS[r.verdict])}</span>` : ''}
    </div>
    <div class="bar">
      ${guest ? `<span class="chip">Status <b>${esc(statusName(c.status))}</b></span>` : `<label class="sel">Status <select id="cstatus">${statusOptions(c)}</select></label>
      <button id="cmodel" class="btn solid" type="button" ${a.ok ? '' : 'disabled'}>Open in the model</button>
      ${a.ok ? `<a id="cplan" class="btn" href="${esc(planUrl(planHome(c, a.inputs, a.atYear)))}" target="_blank" rel="noopener noreferrer" title="Opens your plan on plan.kontoro.app with this flat as a new home: price, loan, running costs, the prospectus's property taxes, buying and selling costs, price growth, sold after ${a.atYear} years. The flat travels in the link only.">Add to my plan ↗</a>` : ''}`}
      ${linksOf(c).slice(0, 2).map((u) => `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(linkLabel(u))} ↗</a>`).join('')}
      <a class="btn" href="${esc(listingSearchUrl(c))}" target="_blank" rel="noopener noreferrer" title="A web search for this flat's listing${c.d?.agency ? ` at ${esc(c.d.agency)}` : ''}. Paste the page's address under Listing pages to keep it.">Find the listing ↗</a>
      ${guest ? '' : `<a class="btn" href="#viewing-${c.id}" title="A page for your phone at the viewing: rate the rooms, tick off the checks, note the agent's answers, take photos">Viewing mode</a>
      <details class="menu"><summary class="btn" aria-label="More actions for this flat">⋯</summary><div class="menubox">
        <button id="cplace" class="btn small" type="button">Place on map</button>
        <button id="cdelete" class="btn small" type="button">Delete</button></div></details>`}
    </div>`;
  $('cdtop').innerHTML = `
  <div class="casehead">
    ${markBox(c)}
    ${chipsHtml(c, a)}
    ${fitHtml(c)}
    ${r?.summary ? `<div class="cpsum${ui.summary ? ' open' : ''}"><div class="rvtext">${para(r.summary)}</div><button type="button" class="lnk" id="csumall">${ui.summary ? 'Less' : 'More'}</button></div>` : `<p class="note">${r ? '' : 'No information sheet yet: <button type="button" class="lnk" data-goto="creview">ask Claude for one</button> for a summary, the topics below, a checklist and questions for the agent. '}${!c.loc || c.loc.source === 'postcode' ? esc(locText) : ''}</p>`}
    ${topicStrip(r)}
  </div>
  ${a.ok ? `<section class="cpsec" id="cmoney"><h2 class="cph">Money</h2>
    <dl class="cpfig">
      <div><dt>Ahead of renting after ${a.atYear} years</dt><dd class="big ${a.advantage < 0 ? 'neg' : ''}">${krs(a.advantage)}</dd>
        ${(() => { const lo = Math.min(a.pessimistic, a.advantage), hi = Math.max(a.optimistic, a.advantage), span = hi - lo || 1; return `<div class="orng" title="${esc(scenarioNote())}"><span class="obar"></span><span class="odot" style="left:${((a.advantage - lo) / span) * 100}%"></span></div><div class="oends"><span>pessimistic ${krs(a.pessimistic)}</span><span>optimistic ${krs(a.optimistic)}</span></div>`; })()}
        <small>${a.breakEven ? `Buying pulls ahead in year ${a.breakEven}` : `Renting stays ahead for all ${a.res.years.length} years`}</small></div>
      <div><dt>Highest price that beats renting</dt><dd>${mpText(a.maxPrice)}</dd><small>${a.maxPrice?.price ? `${a.maxPrice.price >= c.f.price ? `${kr(a.maxPrice.price - c.f.price)} above` : `${kr(c.f.price - a.maxPrice.price)} below`} the asking price. ` : ''}Pessimistic outlook: ${mpText(a.maxPriceWeak)}. <span class="u" title="${MP_NOTE}">What this means</span></small></div>
      <div><dt>Cash needed at purchase</dt><dd>${kr(a.cash)}</dd><small>Down payment ${kr(a.inputs.downPayment)} + costs ${kr(a.transaction)}${a.inputs.oneOffDebt - (a.inputs.renovation || 0) > 0 ? ` + one-off ${kr(a.inputs.oneOffDebt - (a.inputs.renovation || 0))}` : ''}${a.inputs.renovation ? ` + renovation ${kr(a.inputs.renovation)}${c.f.renovation == null ? ` (the floor design's budget, ${krk(designOf(c).reno.low)}–${krk(designOf(c).reno.high)})` : ''}` : ''}</small></div>
      <div><dt>Month 1, after the interest deduction</dt><dd>${kr(a.monthlyNet)}</dd><small>${kr(a.monthlyLost)} of it is interest and ejerudgift · rent ${kr(a.res.years[0].rent / 12)}</small></div>
    </dl>
    <p class="note cpmore">IRR if sold after year ${a.saleYear}: <b>${pct(a.irr)}</b> · Effective loan rate after tax: <b>${a.res.loanRate ? pct(a.res.loanRate.afterTax, 2) : '–'}</b>${a.res.loanRate ? ` (${pct(a.res.loanRate.beforeTax, 2)} before)` : ''}${c.f.debtOutside || c.f.plannedLoan ? ` · Price with the association debt${c.f.plannedLoan ? ' and the coming loan' : ''}: <b>${kr(a.effectivePrice)}</b>` : ''}</p>
    <div class="cptwo">
      <div><h3>Ahead of renting, by the year you sell</h3><div id="cpchart" class="cpchart"></div>
        <div class="clegend"><span><i class="base"></i>Your outlook${a.curve.base.length >= 15 ? ` (${krs(a.curve.base[14])} after 15 years)` : ''}</span><span><i class="oband"></i>Pessimistic to optimistic</span><span><i class="pes"></i>Pessimistic</span></div></div>
      <div><h3>Where month 1's money goes</h3>${monthHtml(a)}${growthNote ? `<p class="callout">${esc(growthNote)}</p>` : ''}</div>
    </div>
  </section>` : '<p class="result">Enter the cash price under <button type="button" class="lnk" data-goto="cfields">Fields</button> to analyse this flat.</p>'}
  ${bidBlock(c, a)}
  ${todoHtml(c, a)}
  ${viewingSummary(c)}
  ${store.places.length ? `<section class="cpsec" id="ctrips">${tripsBlock(c)}</section>` : ''}
  <section class="cpsec" id="cref"><h2 class="cph">${guest ? 'Brochure and listing' : 'Fields and brochure'}</h2>
    <details class="fold" data-fold="fields"${!a.ok || foldOpen('fields') ? ' open' : ''}><summary>The flat's figures <small>edit them here; the page follows</small></summary>${fieldsHtml(c, a)}</details>
    <details class="fold" data-fold="brochure"${foldOpen('brochure') ? ' open' : ''}><summary>From the brochure${c.file ? ` <small>${esc(c.file)}</small>` : ''}</summary>
    <dl class="facts">
      ${fact('Case no.', esc(d.caseNo))}${fact('Brochure date', esc(d.date))}
      ${fact('Broker\'s standard financing', d.stdDownPayment ? `Down payment ${kr(d.stdDownPayment)}; ${kr(d.stdGross)} gross, ${kr(d.stdNet)} net a month after the interest deduction, before the owner's costs (ejerudgift)` : '')}
      ${fact('Registered area (tinglyst)', d.areaTinglyst ? d.areaTinglyst + ' m²' : '')}
      ${fact('Public valuation', d.valuationYear ? `${d.valuationYear}: property ${kr(d.propertyValue)}, land ${kr(d.landValue)}` : '')}
      ${fact('Heating', [d.heatingType ? `<span title="${esc(d.heatingType)}">${esc(enHeatingType(d.heatingType))}</span>` : '', d.heatingIncluded ? 'in the common charges (fællesudgifter)' : d.heatingYear ? `${kr(d.heatingYear)} a year${d.heatingSource ? ` (${da(d.heatingSource)})` : ''}` : ''].filter(Boolean).join(', '))}
      ${fact('Water', d.water === 'stated' ? `${kr(d.waterYear)} a year` : d.water === 'included' ? 'in the common charges (fællesudgifter)' : d.water === 'not stated' ? 'no amount given (likely in the common charges)' : '')}
      ${fact('Share of the association', esc(d.share))}
      ${fact('Security to the association', d.security ? kr(d.security) : '')}
      ${fact('Preservation value', d.preservation ? `${d.preservation} (1 highest, 9 lowest)` : '')}
      ${fact('Renting out', da(d.rental))}
      ${fact('Pets', da(d.pets))}
      ${fact('Association debt outside the price', d.debtOutside?.items?.length ? items(d.debtOutside.items) : da(d.debtOutside?.text || ''))}
      ${fact('Owner\'s costs (ejerudgift), first year', items(d.ejerudgift))}
      ${fact('Cash at purchase in the brochure', items(d.kontantbehov))}
    </dl>
    ${d.otherText ? `<details class="other"><summary>Other matters of importance (Danish text from the brochure)</summary><p><a class="tr" href="${googleTranslate(d.otherText)}" target="_blank" rel="noopener">Translate in Google Translate</a>${d.otherText.length > 4500 ? ' (the first part)' : ''}</p><p>${esc(d.otherText).replace(/\n/g, '<br>')}</p></details>` : ''}
    </details>
    <details class="fold" data-fold="sheet"${foldOpen('sheet', !r) || pendingReview?.id === c.id ? ' open' : ''}><summary>Information sheet${r ? ` <small>${esc(r.by)}${r.date ? `, ${esc(r.date)}` : ''}</small>` : ' <small>none yet</small>'}</summary>${reviewBlock(c)}</details>
    <details class="fold" data-fold="links"${foldOpen('links') ? ' open' : ''}><summary>Listing pages <small>${linksOf(c).length || 'none yet'}</small></summary>
    <div class="caselinks">
      <p class="note">${c.listing?.found ? `On Boligsiden: ${esc(listingText(c)) || 'listed'}${c.listing.history?.length > 1 ? ` · asking prices ${c.listing.history.map((x) => `${esc(x.date)} ${nf(x.price)} kr`).join(' → ')}` : ''}.` : c.listing?.found === false ? 'Not found on Boligsiden when last checked.' : c.listing?.error ? `Boligsiden could not be checked: ${esc(c.listing.error)}.` : 'The app looks for this flat on Boligsiden once a day: days on the market and price cuts.'}${c.listing?.checked ? ` Checked ${esc(c.listing.checked.slice(0, 10))}.` : ''} <button type="button" class="btn small" id="clistcheck">Check Boligsiden now</button></p>
      <ul class="linklist">${linksOf(c).map((u, i) => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(linkLabel(u))}</a> <span class="note">${esc(u.length > 70 ? u.slice(0, 70) + '…' : u)}</span> <button class="x" type="button" data-dellink="${i}" aria-label="Remove the link to ${esc(linkLabel(u))}">×</button></li>`).join('') || '<li class="note">None yet.</li>'}</ul>
      <div class="linkadd"><label class="vh" for="clink">Address of a listing page</label><input id="clink" type="url" inputmode="url" placeholder="Paste the listing's address, e.g. from the agent's site or Boligsiden" autocomplete="off"><button id="caddlink" class="btn" type="button">Add link</button>
      <a class="btn" href="${esc(listingSearchUrl(c))}" target="_blank" rel="noopener noreferrer">Search for the listing${c.d?.agency ? ` (${esc(c.d.agency)})` : ''} ↗</a></div>
    </div></details>
    ${!(photoUrls.get(c.id) || []).length && c.file ? '<p class="note">No photos for this flat. Upload its brochure PDF again to add them (the fields you edited are kept).</p>' : ''}
    <p class="note">${esc(locText)}</p>
    ${guest ? (c.notes || c.bid ? `<h3>Notes from the owner of the list</h3>${c.notes ? `<p>${para(c.notes)}</p>` : ''}${c.bid ? `<p>Bid in mind: <b>${kr(c.bid)}</b></p>` : ''}` : '') : `<label class="notes">Your notes<textarea id="cnotes" rows="3">${esc(c.notes)}</textarea></label>`}
  </section>`;
  showFloorPlan(c);
  drawCharts(c, a);
}

const box = $('casedetail');
box.addEventListener('input', (e) => {
  const c = byId(store.selected);
  if (!c) return;
  if (e.target.id === 'cbid' || e.target.id === 'cbidslider') {
    const v = parseFloat(e.target.value);
    c.bid = v > 0 ? Math.round(v) : null;
    if (e.target.id === 'cbidslider') { $('cbid').value = c.bid ?? ''; }
    save();
    clearTimeout(box._b);
    box._b = setTimeout(refreshKeepingFocus, e.target.id === 'cbidslider' ? 60 : 300);
    return;
  }
  const k = e.target.dataset.k;
  if (k) {
    const field = FIELDS.find(([fk]) => fk === k);
    const raw = e.target.value.trim();
    c.f[k] = field[2] === 'text' ? raw : raw === '' ? null : parseFloat(raw);
    if (field[2] !== 'text' && !isFinite(c.f[k])) c.f[k] = null;
    save();
    clearTimeout(box._t);
    box._t = setTimeout(() => { refreshKeepingFocus(); if (modelLink.current() === c.id) modelLink.rederive(); }, 250);
  } else if (e.target.id === 'gnote') setMark(c.id, { note: e.target.value });
  else if (e.target.id === 'cnotes') { c.notes = e.target.value; save(); }
});
box.addEventListener('change', (e) => {
  const c = byId(store.selected);
  if (!c) return;
  if (e.target.id === 'cbidvalue') { store.bidWorth = e.target.value; save(); renderDetail(); return; }
  if (e.target.id === 'cstatus') setStatus(c.id, e.target.value);
  const bk = e.target.dataset.bath;
  if (bk) {
    c.bath = { ...bathOf(c), [bk]: e.target.value, by: 'you' };
    save(); refreshKeepingFocus(); renderTable(); return;
  }
  const ri = e.target.dataset.ri;
  if (ri != null && c.review?.checklist?.[+ri]) { c.review.checklist[+ri].done = e.target.checked; save(); e.target.closest('li')?.classList.toggle('done', e.target.checked); }
  if (['address', 'postcode'].includes(e.target.dataset.k) && c.loc?.source !== 'manual') locate(c, true);
});
box.addEventListener('click', (e) => {
  const c = byId(store.selected);
  if (!c) return;
  if (e.target.id === 'cdelete') remove(c.id);
  const go = e.target.closest('[data-goto]');
  if (go) {
    const el = $(go.dataset.goto);
    // a part folded away opens first
    for (let p = el?.parentElement; p && p !== box; p = p.parentElement) if (p.tagName === 'DETAILS') { p.open = true; ui.folds[p.dataset.fold] = true; }
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  const gv = e.target.closest('[data-gvote]');
  if (gv) { vote(c.id, gv.dataset.gvote); return; }
  const ft = !guest && e.target.closest('[data-feat]');
  if (ft) {
    // unknown -> yes -> no -> back to what the brochure or sheet says
    const k = ft.dataset.feat, cur = c.feat?.[k];
    c.feat = { ...(c.feat || {}) };
    if (cur === true) c.feat[k] = false; else if (cur === false) delete c.feat[k]; else c.feat[k] = true;
    save(); refreshKeepingFocus(); renderTable(); return;
  }
  if (e.target.closest('[data-fitset]')) { ui.fitOpen = true; renderTools(); renderFitBox(); $('fitbox').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  const tp = e.target.closest('[data-topic]');
  if (tp) { ui.topic = ui.topic === tp.dataset.topic ? null : tp.dataset.topic; renderDetail(); return; }
  if (e.target.id === 'csumall') { ui.summary = !ui.summary; renderDetail(); return; }
  if (e.target.id === 'cbidall') { ui.bidAll = !ui.bidAll; renderDetail(); return; }
  const line = e.target.closest('svg.pline');
  if (line) {
    // a click on the price line bids there, in whole 5,000s
    const rc = line.getBoundingClientRect(), { lo, hi, l, r } = Object.fromEntries(Object.entries(line.dataset).map(([k, v]) => [k, +v]));
    const v = Math.round((lo + ((e.clientX - rc.left - l) / (rc.width - l - r)) * (hi - lo)) / 5000) * 5000;
    if (v > 0) { c.bid = v; save(); refreshKeepingFocus(); }
    return;
  }
  if (e.target.id === 'cplace') startPlacing(c);
  if (e.target.id === 'cmodel') openInModel(c);
  if (e.target.id === 'caddlink') addLink(c);
  if (e.target.id === 'clistcheck') { const keep = c.listing?.checked; if (c.listing) c.listing.checked = null; refreshListings().then(() => { if (c.listing && !c.listing.checked) c.listing.checked = keep; render(); status(c.listing?.found ? `Found ${named(c)} on Boligsiden.` : c.listing?.error ? `Boligsiden could not be checked: ${esc(c.listing.error)}` : `${named(c)} is not listed on Boligsiden.`); }); }
  if (e.target.id === 'caskclaude') {
    const prompt = promptFor(c);
    copyText(prompt).then((ok) => status(claudeUrl(prompt) === CLAUDE_NEW_URL
      ? `${ok ? 'The prompt is copied: paste it' : 'Copy the prompt with “Copy the prompt” and paste it'} into the new Claude chat, attach the brochure (and the energy label, vedtægter, accounts if you have them), send it, then paste Claude's answer here.`
      : `A new Claude chat opens with the prompt filled in${ok ? ' (also copied)' : ''}. Attach the brochure (and the energy label, vedtægter, accounts if you have them), send it, then paste Claude's answer here with “Paste Claude's answer”.`));
  }
  if (e.target.id === 'ccopyprompt') copyText(promptFor(c)).then((ok) => status(ok ? 'The prompt is copied. Paste it into a new Claude chat with the brochure attached.' : 'This browser would not copy: select the prompt in the box and copy it.'));
  if (e.target.id === 'cpastetoggle') { const el = $('cpaste'); el.hidden = !el.hidden; if (!el.hidden) $('cpastebox').focus(); }
  if (e.target.id === 'cpasteread') {
    const r = parseReviewText($('cpastebox').value);
    if (r.error) { status(esc(r.error)); return; }
    pendingReview = { id: c.id, review: r.review };
    render(); requestAnimationFrame(() => $('creview')?.scrollIntoView({ block: 'start' }));
  }
  if (e.target.id === 'crvapply') applyReview(c);
  if (e.target.id === 'crvcancel') { pendingReview = null; render(); status('The sheet was not used.'); }
  if (e.target.id === 'cdelreview') { const keep = c.review; delete c.review; save(); render(); status(`Removed the information sheet of ${named(c)}. <button type="button" class="btn small" id="undoreview">Undo</button>`); lastRemovedReview = { id: c.id, review: keep }; }
  if (e.target.id === 'ccopyq') copyText((c.review?.questions || []).map((q, i) => `${i + 1}. ${q}`).join('\n')).then((ok) => status(ok ? 'Questions copied.' : 'This browser would not copy them.'));
  const dl = e.target.closest('[data-dellink]');
  if (dl) {
    const u = linksOf(c)[+dl.dataset.dellink];
    c.links = (c.links || []).filter((l) => normUrl(l.url) !== u);
    save(); render(); status(`Removed the link to ${esc(linkLabel(u))}.`);
  }
  const ph = e.target.closest('[data-ph]');
  if (ph) openPhoto(c.id, +ph.dataset.ph);
  if (e.target.id === 'cdelphotos') {
    photosDelete(c.id).catch(() => {}).then(() => loadPhotos(c.id)).then(() => { render(); status(`Removed the photos of ${named(c)}.`); });
  }
});
// remember which parts are open, so a redraw keeps them
box.addEventListener('toggle', (e) => { if (e.target.dataset?.fold) ui.folds[e.target.dataset.fold] = e.target.open; }, true);
box.addEventListener('keydown', (e) => { if (e.target.id === 'clink' && e.key === 'Enter') { e.preventDefault(); const c = byId(store.selected); if (c) addLink(c); } });
// ---------- listing watch: days on the market and price cuts, from Boligsiden (listing.js) ----------
const listingDays = (c) => (c.listing?.found && c.listing.days != null ? c.listing.days : null);
function listingText(c) {
  const s = listingSummary(c.listing);
  if (!s) return '';
  if (s.gone) return `Gone from Boligsiden since ${s.gone}`;
  const oh = c.listing.openHouse && Date.parse(c.listing.openHouse) > Date.now() ? `open house ${new Date(c.listing.openHouse).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Copenhagen' })}` : '';
  return [s.days != null ? `${s.days} days on the market` : '', s.cutPct < -0.001 ? `price cut ${Math.abs(s.cutPct * 100).toFixed(1)} %` : s.cutPct > 0.001 ? `price raised ${(s.cutPct * 100).toFixed(1)} %` : '', oh].filter(Boolean).join(', ');
}
function marketCell(c) {
  const s = listingSummary(c.listing);
  if (!s) return '–';
  if (s.gone) return '<span class="mk gone" title="No longer listed on Boligsiden: sold or taken off the market?">gone</span>';
  const h = (c.listing.history || []).map((x) => `${x.date}: ${nf(x.price)} kr`).join('\n');
  return `<span class="mk" title="${esc(`On Boligsiden${c.listing.listed ? ` since ${c.listing.listed}` : ''}${h ? `\n\nAsking prices:\n${h}` : ''}\nChecked ${c.listing.checked.slice(0, 10)}`)}">${s.days ?? '?'} d${s.cutPct < -0.001 ? ` <b class="cut">↓${Math.abs(s.cutPct * 100).toFixed(1)} %</b>` : s.cutPct > 0.001 ? ` <b class="rise">↑${(s.cutPct * 100).toFixed(1)} %</b>` : ''}</span>`;
}
let listingBusy = false;
async function refreshListings(force) {
  if (listingBusy || !/^https?:$/.test(location.protocol)) return;
  const due = store.cases.filter((c) => (force ? listingQuery(c) && c.status !== 'rejected' : listingDue(c)));
  if (!due.length) return;
  listingBusy = true;
  let changed = 0;
  for (const c of due) {
    let ans;
    try {
      const r = await fetch(listingUrl(listingQuery(c), c.listing?.addressId, c.f?.city) + (force ? '&fresh=1' : ''), { headers: { accept: 'application/json' } });
      ans = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
      if (r.status === 404 || r.status === 405) { listingBusy = false; return; } // no listing service here (a static copy)
    } catch (e) { ans = { error: String(e.message || e) }; }
    const before = JSON.stringify(c.listing?.history || null) + c.listing?.days + c.listing?.found;
    c.listing = mergeListing(c.listing, ans);
    if (before !== JSON.stringify(c.listing.history || null) + c.listing.days + c.listing.found) changed++;
    if (applySold(c)) changed++;
    save();
    await new Promise((res) => setTimeout(res, 800));
  }
  listingBusy = false;
  if (changed || force) { dirty = true; if (isCases() && !$('casesview').classList.contains('vmode')) refreshKeepingFocus(); }
  if (force) status(`Checked ${due.length} flat${due.length > 1 ? 's' : ''} on Boligsiden.`);
}

// ---------- the bathroom (bath.js) ----------
function bathCell(c) {
  const s = bathSummary(c);
  if (!s) return '–';
  const main = s.type || s.state || s.m2, small = [s.type && s.state, s.m2].filter((x) => x && x !== main).join(', ');
  return `<span title="${esc([s.text, s.note].filter(Boolean).join('\n'))}">${esc(main)}${small ? `<small>${esc(small)}</small>` : ''}</span>`;
}

// ---------- the washing machine and the dishwasher (fit.js) ----------
const machineOf = (c, k) => featureOf(c, k, guessFeatures(c, designOf(c)));
const MACHINE_FROM = { you: 'set by you', sheet: 'from the information sheet', brochure: 'read from the brochure' };
const MACHINES = { washer: ['There is a washing machine in the flat', 'No washing machine comes with the flat'], dishwasher: ['There is a dishwasher in the flat', 'There is no dishwasher in the flat'] };
function machineCell(c, k) {
  const { v, from } = machineOf(c, k);
  if (v == null) return '<span title="Not known yet: ask the agent, and set it on the flat\'s page">?</span>';
  return `<span class="${v ? 'nz-ok' : 'wno'}" title="${esc(`${MACHINES[k][v ? 0 : 1]} (${MACHINE_FROM[from]}). Correct it on the flat's page.`)}">${v ? '✓ Yes' : '✕ No'}</span>`;
}

// ---------- road noise, from the national noise map (noise.js) ----------
function noiseCell(c) {
  const s = noiseSummary(c);
  if (!s) return '–';
  return `<span class="mk nz-${s.tone}" title="${esc(`${s.day}, ${s.word}; ${s.night} at night.\n${NOISE_NOTE}`)}">${esc(s.day.replace(' or more', '+').replace('under ', '<').replace(/ dB/, '').replace(/$/, ' dB'))}</span>`;
}
// Every flat without a level, or moved since, is looked up: also those added on another device or by a script
let noiseBusy = false;
async function refreshNoise() {
  if (guest || noiseBusy || !/^https?:$/.test(location.protocol)) return;
  noiseBusy = true;
  let changed = false;
  try {
    for (const id of store.cases.filter((c) => noiseDue(c)).map((c) => c.id)) {
      const q = byId(id) && noiseQuery(byId(id));
      if (!q) continue;
      let ans;
      try {
        const r = await fetch(noiseUrl(q), { headers: { accept: 'application/json' } });
        if (r.status === 404 || r.status === 405 || !/json/.test(r.headers.get('content-type') || '')) return; // no noise service here (a static copy)
        ans = await r.json();
      } catch (e) { ans = { error: String(e.message || e) }; }
      const c = byId(id);
      if (!c || noiseQuery(c)?.key !== q.key) continue; // deleted or moved meanwhile
      c.roadNoise = mergeNoise(c.roadNoise, q, ans);
      changed = true;
      save();
    }
  } finally {
    noiseBusy = false;
    if (changed) { dirty = true; if (isCases() && !$('casesview').classList.contains('vmode')) refreshKeepingFocus(); }
  }
}

// ---------- the viewing: a page for your phone (viewing.js) ----------
const viewingPhotoId = (c) => c.id + '.v';
const stars = (n, attr) => `<span class="stars" role="group">${[1, 2, 3, 4, 5].map((i) => `<button type="button" ${attr} data-s="${i}" class="${i <= (n || 0) ? 'on' : ''}" aria-label="${i} of 5">★</button>`).join('')}</span>`;
function viewingSummary(c) {
  const v = c.viewing;
  if (!v) return '';
  const rooms = viewingRooms(c, designOf(c)), pr = viewingProgress(c, rooms), sc = viewingScore(c);
  const bad = VIEWING_CHECKS.filter(([k]) => v.general?.[k]?.ok === false);
  const ph = photoUrls.get(viewingPhotoId(c)) || [];
  return `<section class="cpsec" id="cviewing"><h2 class="cph">At the viewing${v.date ? ` <small>${esc(v.date)}</small>` : ''}</h2>
    <p>${sc != null ? `<span class="vstar">${'★'.repeat(Math.round(sc))}${'☆'.repeat(5 - Math.round(sc))}</span> ${sc.toFixed(1)} · ` : ''}${v.bid ? `Would bid: <b>${esc({ yes: 'yes', maybe: 'maybe', no: 'no' }[v.bid])}</b> · ` : ''}${pr.rated} of ${pr.rooms} rooms rated, ${pr.checked} of ${pr.checks} checks done${ph.length ? ` · ${ph.length} photo${ph.length > 1 ? 's' : ''}` : ''} · <a href="#viewing-${c.id}">Open the viewing</a></p>
    ${bad.length ? `<p class="callout">Problems found: ${bad.map(([k, t]) => `${esc(t.split(':')[0])}${v.general[k].note ? ` (${esc(v.general[k].note)})` : ''}`).join('; ')}</p>` : ''}
    <ul class="vroomsum">${rooms.filter((n) => v.rooms?.[n]?.stars || v.rooms?.[n]?.note).map((n) => `<li><b>${esc(n)}</b> ${v.rooms[n].stars ? '★'.repeat(v.rooms[n].stars) : ''} ${esc(v.rooms[n].note || '')}</li>`).join('')}</ul>
    ${v.notes ? `<p>${para(v.notes)}</p>` : ''}
    ${ph.length ? `<div class="vphotos">${ph.map((u, i) => `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="Viewing photo ${i + 1}" loading="lazy"></a>`).join('')}</div>` : ''}
  </section>`;
}
function renderViewing(c) {
  const box = $('viewing');
  box.hidden = false;
  const v = c.viewing || {};
  const rooms = viewingRooms(c, designOf(c));
  const r = c.review;
  const photos = [...(photoUrls.get(c.id) || []).slice(0, 6), ...(photoUrls.get(viewingPhotoId(c)) || [])];
  const nOwn = (photoUrls.get(viewingPhotoId(c)) || []).length;
  const pr = viewingProgress(c, rooms);
  box.innerHTML = `<div class="vtop"><a class="btn small" href="#case-${c.id}">← Case page</a><span class="vprog">${pr.rated}/${pr.rooms} rooms · ${pr.checked}/${pr.checks} checks</span></div>
    <h2 class="vh2">${esc(label(c))} <small>${esc([c.f.postcode, c.f.city].filter(Boolean).join(' '))}</small></h2>
    <p class="vfacts">${[c.f.price > 0 && kr(c.f.price), c.f.area > 0 && `${nf(c.f.area)} m²`, c.f.rooms > 0 && `${c.f.rooms} rooms`, c.f.ejerudgiftYear > 0 && `ejerudgift ${nf(c.f.ejerudgiftYear / 12)}/mo`].filter(Boolean).join(' · ')}</p>
    <label class="vdate">Viewing on <input type="date" id="vdate" value="${esc(v.date || new Date().toISOString().slice(0, 10))}"></label>
    <div class="vstrip">${photos.map((u) => `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="" loading="lazy"></a>`).join('')}
      <label class="vcam" for="vcam"><span>📷</span>Take photos${nOwn ? ` <small>${nOwn} taken</small>` : ''}</label><input id="vcam" type="file" accept="image/*" capture="environment" multiple hidden></div>
    <section class="vsec"><h3>Overall</h3><div class="vrow">${stars(v.overall, 'data-vover')}</div>
      <div class="vrow">Would you bid? <span class="seg">${[['yes', 'Yes'], ['maybe', 'Maybe'], ['no', 'No']].map(([k, n]) => `<button type="button" data-vbid="${k}" aria-pressed="${v.bid === k}">${n}</button>`).join('')}</span></div></section>
    <section class="vsec"><h3>Room by room</h3><ul class="vrooms">${rooms.map((n, i) => `<li><div class="vrow"><b>${esc(n)}</b>${stars(v.rooms?.[n]?.stars, `data-vroom="${i}"`)}</div><input type="text" data-vrnote="${i}" value="${esc(v.rooms?.[n]?.note || '')}" placeholder="Note"></li>`).join('')}</ul></section>
    <section class="vsec"><h3>Check at every viewing</h3><ul class="vchecks">${VIEWING_CHECKS.map(([k, t]) => { const g = v.general?.[k] || {}; return `<li class="${g.ok === true ? 'ok' : g.ok === false ? 'bad' : ''}"><div class="vrow"><span>${esc(t)}</span><span class="seg"><button type="button" data-vck="${k}" data-ok="1" aria-pressed="${g.ok === true}" aria-label="Fine">✓</button><button type="button" data-vck="${k}" data-ok="0" aria-pressed="${g.ok === false}" aria-label="Problem">✕</button></span></div><input type="text" data-vcnote="${k}" value="${esc(g.note || '')}" placeholder="Note"></li>`; }).join('')}</ul></section>
    ${r?.checklist?.length ? `<section class="vsec"><h3>From the information sheet</h3><ul class="vlist">${r.checklist.map((t, i) => `<li><label><input type="checkbox" data-ri="${i}"${t.done ? ' checked' : ''}> ${esc(t.text)}</label>${t.note ? `<small>${esc(t.note)}</small>` : ''}</li>`).join('')}</ul></section>` : ''}
    ${r?.questions?.length ? `<section class="vsec"><h3>Ask the agent</h3><ol class="vqs">${r.questions.map((q, i) => `<li><span>${esc(q)}</span><input type="text" data-vans="${i}" value="${esc(v.answers?.[i] || '')}" placeholder="The answer"></li>`).join('')}</ol></section>` : ''}
    <section class="vsec"><h3>Notes</h3><textarea id="vnotes" rows="4" placeholder="Anything else: the neighbours, the smell of the stairwell, what the agent said about other bids…">${esc(v.notes || '')}</textarea></section>
    <div class="vbar"><button type="button" class="btn" id="vcopy">Copy as text</button><a class="btn solid" href="#case-${c.id}">Done</a></div>`;
}
function viewingOf(c) { c.viewing = c.viewing || { date: new Date().toISOString().slice(0, 10) }; return c.viewing; }
const vbox = $('viewing');
vbox.addEventListener('click', (e) => {
  const c = byId(store.selected);
  if (!c) return;
  const rooms = viewingRooms(c, designOf(c));
  const b = e.target.closest('button');
  if (!b) return;
  const v = () => viewingOf(c);
  if (b.dataset.vover != null && b.dataset.s) { const n = +b.dataset.s; v().overall = v().overall === n ? 0 : n; }
  else if (b.dataset.vroom != null) { const n = rooms[+b.dataset.vroom], s = +b.dataset.s; v().rooms = v().rooms || {}; const r = v().rooms[n] || {}; r.stars = r.stars === s ? 0 : s; v().rooms[n] = r; }
  else if (b.dataset.vbid) v().bid = v().bid === b.dataset.vbid ? '' : b.dataset.vbid;
  else if (b.dataset.vck) { v().general = v().general || {}; const g = v().general[b.dataset.vck] || {}; const ok = b.dataset.ok === '1'; g.ok = g.ok === ok ? null : ok; v().general[b.dataset.vck] = g; }
  else if (b.id === 'vcopy') { copyText(viewingText(c, rooms, c.review?.questions || [])).then((ok) => { b.textContent = ok ? 'Copied' : 'Could not copy'; }); return; }
  else return;
  save(); renderViewing(c);
});
vbox.addEventListener('input', (e) => {
  const c = byId(store.selected);
  if (!c) return;
  const t = e.target, rooms = viewingRooms(c, designOf(c));
  if (t.dataset.vrnote != null) { const v = viewingOf(c); v.rooms = v.rooms || {}; const n = rooms[+t.dataset.vrnote]; v.rooms[n] = { ...(v.rooms[n] || {}), note: t.value }; }
  else if (t.dataset.vcnote) { const v = viewingOf(c); v.general = v.general || {}; v.general[t.dataset.vcnote] = { ...(v.general[t.dataset.vcnote] || {}), note: t.value }; }
  else if (t.dataset.vans != null) { const v = viewingOf(c); v.answers = { ...(v.answers || {}), [t.dataset.vans]: t.value }; }
  else if (t.id === 'vnotes') viewingOf(c).notes = t.value;
  else if (t.id === 'vdate') viewingOf(c).date = t.value;
  else return;
  save();
});
vbox.addEventListener('change', async (e) => {
  const c = byId(store.selected);
  if (!c) return;
  const ri = e.target.dataset.ri;
  if (ri != null && c.review?.checklist?.[+ri]) { c.review.checklist[+ri].done = e.target.checked; save(); return; }
  if (e.target.id !== 'vcam' || !e.target.files.length) return;
  viewingOf(c);
  const id = viewingPhotoId(c);
  const had = await photosGet(id).catch(() => null);
  if (!had) { storageTrouble('photos', true); return; } // never write over photos that can't be read just now
  const added = [];
  for (const f of e.target.files) { const b = await shrinkPhoto(f).catch(() => null); if (b) added.push(b); }
  await keepPhotos(id, [...had, ...added].slice(-30));
  await loadPhotos(id);
  save(); renderViewing(c);
});
// a phone photo, about 4000 px, as a 1280 px JPEG (about 0.2 MB)
async function shrinkPhoto(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.75));
}

// ---------- information sheet (review.js) ----------
let pendingReview = null, lastRemovedReview = null;
const CLAUDE_NEW_URL = 'https://claude.ai/new';
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch { return false; }
}
const para = (t) => esc(t).replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>');
const fieldName = (k) => (FIELDS.find(([fk]) => fk === k) || [k, k])[1];
const fieldShow = (k, v) => (v == null || v === '' ? '–' : REVIEW_FIELDS[k] === 'kr' ? kr(v) : esc(String(v)));
function reviewBlock(c) {
  const r = c.review, pend = pendingReview?.id === c.id ? pendingReview.review : null;
  const prompt = promptFor(c), url = claudeUrl(prompt);
  const changes = pend ? fieldChanges(c, pend) : [];
  const other = pend && pend.match.address && findCaseFor([c], pend) !== c;
  return `<section class="review" id="creview">
    <h3>Information sheet${r ? ` <small>${esc(r.by)}${r.date ? `, ${esc(r.date)}` : ''}${r.sources.length ? ` · from ${esc(r.sources.join(', '))}` : ''}</small>` : ''}</h3>
    <div class="bar">
      <a id="caskclaude" class="btn solid" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Opens a new chat on claude.ai with your own subscription: no AI runs in this app">Ask Claude ↗</a>
      <button id="ccopyprompt" class="btn" type="button">Copy the prompt</button>
      <button id="cpastetoggle" class="btn" type="button">Paste Claude's answer</button>
      ${r ? '<button id="cdelreview" class="btn" type="button">Remove the sheet</button>' : ''}
    </div>
    ${r || pend ? '' : '<p class="note">Claude reads the brochure and any other papers you have (energy label, the association\'s vedtægter, husorden, accounts, minutes) and fills this sheet: a summary, pets, renting out and Airbnb, the association, the building, a checklist and questions for the agent, and corrections to the fields above. <b>Ask Claude</b> opens a new chat in your own Claude account with the prompt filled in; attach the documents there, then paste the answer back with <b>Paste Claude\'s answer</b>. This app sends nothing anywhere.</p>'}
    <div id="cpaste" hidden><label class="vh" for="cpastebox">Claude's answer</label><textarea id="cpastebox" rows="6" placeholder="Paste Claude's whole answer here, including its json block"></textarea><button id="cpasteread" class="btn" type="button">Read the answer</button></div>
    ${pend ? `<div class="rvpend">
      <p><b>Claude's sheet${pend.match.address ? ` for ${esc(pend.match.address)}` : ''}.</b>${other ? ' <span class="neg">Its address differs from this flat\'s: check it is the right one.</span>' : ''} ${changes.length ? 'It corrects these fields; untick any you want to keep as they are:' : 'It changes none of the fields.'}</p>
      ${changes.length ? `<table class="rvchg"><thead><tr><th></th><th>Field</th><th>Now</th><th>Claude's</th></tr></thead><tbody>${changes.map((ch, i) => `<tr><td><input type="checkbox" id="crvf${i}" data-rvk="${ch.key}" checked></td><td><label for="crvf${i}">${esc(fieldName(ch.key))}</label></td><td>${fieldShow(ch.key, ch.from)}</td><td><b>${fieldShow(ch.key, ch.to)}</b></td></tr>`).join('')}</tbody></table>` : ''}
      <div class="bar"><button id="crvapply" class="btn solid" type="button">Use this sheet${changes.length ? ' and the ticked fields' : ''}</button><button id="crvcancel" class="btn" type="button">Cancel</button></div>
    </div>` : ''}
  </section>`;
}
// The prompt, with the model's highest price for this flat for Claude's bidding advice
function promptFor(c) {
  const a = analyses.get(c.id) || {};
  return reviewPrompt(c, undefined, a.ok ? { atYear: a.atYear, highest: a.maxPrice?.price, highestWeak: a.maxPriceWeak?.price } : {});
}
// The sheet's bidding advice, with what each amount does in the model
function bidAdvice(r, c) {
  const b = r.bid, a0 = analyses.get(c.id) || {};
  if (!b) return '';
  const asking = c.f.price, mode = bidMode();
  // the asking price valued as the bid table values it
  const a = a0.ok && bidWorth(c, mode) && bidWorth(c, mode) !== asking ? { ...a0, ...analyzeBid(c, modelLink.inputs(), a0.atYear, asking, caseOpts(c, modelLink.inputs()), mode) } : a0;
  const at = (price, name) => {
    if (!(price > 0)) return '';
    const off = asking > 0 ? asking - price : 0;
    let more = '';
    if (a.ok && price !== asking) {
      const x = analyzeBid(c, modelLink.inputs(), a.atYear, price, caseOpts(c, modelLink.inputs()), mode);
      more = `<small>${kr(x.monthlyNet)} a month after the deduction (${krs(x.monthlyNet - a.monthlyNet)}); ahead of renting after ${a.atYear} years ${krs(x.advantage)} (${krs(x.advantage - a.advantage)})</small>`;
    }
    return `<div><dt>${name}</dt><dd>${kr(price)}${asking > 0 ? ` <span class="note">${off >= 0 ? `${pct(off / asking)} below` : `${pct(-off / asking)} above`} the asking price</span>` : ''}${more}</dd></div>`;
  };
  const mp = a.ok && a.maxPrice?.price ? `<div><dt>The model's highest price</dt><dd>${mpText(a.maxPrice)}<small>Buying still beats renting after ${a.atYear} years; pessimistic outlook ${mpText(a.maxPriceWeak)}</small></dd></div>` : '';
  return `<div class="rbid"><h4 class="rh">Bidding</h4>
    ${b.open || b.max ? `<dl class="figures">${at(b.open, 'First bid')}${at(b.max, 'The most to pay')}${mp}</dl>` : ''}
    ${b.text ? `<p>${para(b.text)}</p>` : ''}</div>`;
}
function applyReview(c) {
  const p = pendingReview;
  if (!p || p.id !== c.id) return;
  const use = [...document.querySelectorAll('[data-rvk]')].filter((el) => el.checked).map((el) => el.dataset.rvk);
  for (const k of use) c.f[k] = p.review.fields[k];
  c.review = p.review;
  pendingReview = null;
  save(); render();
  if (use.length && modelLink.current() === c.id) modelLink.rederive();
  if (use.some((k) => k === 'address' || k === 'postcode') && c.loc?.source !== 'manual') locate(c, true);
  status(`Added Claude's information sheet to ${named(c)}${use.length ? ` and updated ${use.length} field${use.length > 1 ? 's' : ''} (${use.map((k) => esc(fieldName(k))).join('; ')})` : ''}.`);
  requestAnimationFrame(() => $('creview')?.scrollIntoView({ block: 'start' }));
}
// A sheet opened from a link (#review=…): shown on its flat for you to accept
// The Floor planner's link to a flat's case: #flat=<address> (its designs are named after the address)
function takeFlatLink() {
  let addr = location.hash.slice(6);
  try { addr = decodeURIComponent(addr); } catch { /* keep as is */ }
  const c = caseForAddress(store.cases, addr, { loose: true });
  history.replaceState(null, '', c ? `#case-${c.id}` : '#cases');
  if (c) store.selected = c.id;
  dirty = true; route();
  if (!c) status(`There is no case for ${esc(addr)} yet. Add its brochure here and the floor design shows on its case page.`);
}

function takeReviewLink() {
  const r = reviewFromHash(location.hash);
  if (!r) { history.replaceState(null, '', '#cases'); route(); status('That information sheet link could not be read: it may be cut short.'); return; }
  let c = findCaseFor(store.cases, r);
  if (!c) {
    // the case number is kept so that the flat's brochure, uploaded later, fills this case
    c = caseFromBrochure({ address: r.fields.address || r.match.address, postcode: r.fields.postcode, city: r.fields.city, caseNo: r.match.caseNo || undefined }, '');
    store.cases.push(c); save(); placeMissing().then(() => refreshListings()).then(refreshNoise);
    status(`No flat matched ${esc(r.match.address || 'the sheet')}, so it was added as a new one. Add its brochure to fill in the rest.`);
  }
  pendingReview = { id: c.id, review: r };
  store.selected = c.id;
  history.replaceState(null, '', `#case-${c.id}`);
  dirty = true; route();
  requestAnimationFrame(() => $('creview')?.scrollIntoView({ block: 'start' }));
}
$('casestatus').addEventListener('click', (e) => {
  if (e.target.id !== 'undoreview' || !lastRemovedReview) return;
  const c = byId(lastRemovedReview.id);
  if (c) { c.review = lastRemovedReview.review; save(); render(); status('The information sheet is back.'); }
  lastRemovedReview = null;
});

function addLink(c) {
  const el = $('clink'), u = normUrl(el.value);
  if (!u) { status(el.value.trim() ? 'That doesn\'t look like a web address.' : 'Paste the address of the listing page first.'); el.focus(); return; }
  c.links = c.links || [];
  if (!c.links.some((l) => normUrl(l.url) === u)) c.links.push({ url: u });
  save(); render(); status(`Linked ${esc(linkLabel(u))} to ${named(c)}.`);
}
box.addEventListener('pointermove', (e) => { const t = e.target.dataset?.t; t ? showTip(e, esc(t)) : hideTip(); });
box.addEventListener('pointerleave', hideTip);

function refreshKeepingFocus() {
  const id = document.activeElement?.id;
  const sel = document.activeElement && 'selectionStart' in document.activeElement ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  render();
  const el = id && $(id);
  if (el) { el.focus(); try { if (sel) el.setSelectionRange(...sel); } catch { /* number inputs */ } }
}

// Browse the flats in the model: the next or previous one in the table's order (rejected ones skipped)
modelLink.caseNav = (id, dir) => {
  if (dirty) analyse();
  const list = sortedCases().filter((c) => analyses.get(c.id)?.ok && !inactive(c));
  if (!list.length) return;
  const i = list.findIndex((c) => c.id === id);
  const next = list[((i < 0 ? (dir > 0 ? -1 : 0) : i) + dir + list.length) % list.length];
  store.selected = next.id; save();
  openInModel(next);
};
const MODEL_KEYS = ['price', 'ejerudgift', 'propertyTaxes', 'heating', 'water', 'rent', 'downPayment', 'lawyerFee', 'otherCosts', 'oneOffDebt', 'pledgeReuse'];
const caseValues = (c, model) => { const q = caseInputs(c, model, caseOpts(c, model)); return Object.fromEntries(MODEL_KEYS.map((k) => [k, q[k]])); };
// A flat's bid and its information sheet's advice, for the model's bid table; set stores a new bid
modelLink.caseBids = (id) => { const c = byId(id); return c ? bidNames(c) : []; };
modelLink.bidMode = () => bidMode();
modelLink.setBidMode = (v) => { store.bidWorth = v; save(); dirty = true; };
modelLink.caseCompValue = (id) => byId(id)?.f.compValue || 0;
modelLink.caseMarks = (id) => { const c = byId(id); return c ? { valuation: c.f.valuation, compValue: c.f.compValue, open: c.review?.bid?.open, max: c.review?.bid?.max } : null; };
modelLink.setCaseBid = (id, v) => { const c = byId(id); if (c) { c.bid = v > 0 ? Math.round(v) : null; save(); dirty = true; } };
modelLink.caseValues = (id, model) => { const c = byId(id); return c ? caseValues(c, model) : null; };
function openInModel(c) {
  modelLink.apply(c.id, caseValues(c, modelLink.inputs()), streetPart(label(c)));
  location.hash = '#model';
}

// ---------- tooltip (shared element) ----------
const tip = $('tip');
function showTip(ev, html) {
  tip.innerHTML = html; tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = ev.clientX + 14, y = ev.clientY + 14;
  if (x + w > innerWidth - 8) x = ev.clientX - w - 14;
  if (y + h > innerHeight - 8) y = ev.clientY - h - 14;
  tip.style.left = Math.max(8, x) + 'px'; tip.style.top = Math.max(8, y) + 'px';
}
function hideTip() { tip.hidden = true; }

// ---------- adding cases ----------
let pdfReady = null;
function pdfjs() {
  if (pdfReady) return pdfReady;
  pdfReady = (async () => {
    if (!window.pdfjsLib) throw new Error('the PDF reader did not load');
    const inline = document.getElementById('pdfworker');
    pdfjsLib.GlobalWorkerOptions.workerSrc = inline
      ? URL.createObjectURL(new Blob([inline.textContent], { type: 'text/javascript' }))
      : 'vendor/pdf.worker.min.js';
    return pdfjsLib;
  })();
  return pdfReady;
}

// Fill a case's blank fields from a fresh parse of its brochure; returns the names filled.
function refreshCase(c, d) {
  const fresh = caseFromBrochure(d, c.file).f, filled = [];
  for (const [k, v] of Object.entries(fresh)) {
    const blank = c.f[k] == null || c.f[k] === '';
    if (blank && v != null && v !== '' && !(k === 'upfrontExtra' && v === 0)) {
      c.f[k] = v;
      filled.push((FIELDS.find(([fk]) => fk === k)?.[1] || k).toLowerCase());
    }
  }
  c.d = { ...c.d, ...d };
  return filled;
}
let photosOk = true;
photosKept().then((ok) => { photosOk = ok; });

async function addPdfs(files) {
  const pdfs = [...files].filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  if (!pdfs.length) { status('Choose a PDF sales brochure (salgsopstilling).'); return; }
  const added = [], updated = [], failed = [], extra = [];
  for (const file of pdfs) {
    status(`Reading ${esc(file.name)}…`);
    try {
      const lib = await pdfjs();
      const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
      const pages = await pdfLines(doc);
      const d = parseBrochure(pages);
      if (!d.price && !d.address) {
        // not a salgsopstilling: a marketing brochure brings photos for its flat, if it has any
        status(`Reading ${esc(file.name)}: photos…`);
        const photos = await extractPhotos(doc, lib.OPS).catch(() => []);
        doc.destroy();
        if (photos.length) extra.push({ file, photos, caseNo: d.caseNo || '' });
        else failed.push(`${file.name} (no brochure text found; is it a scanned PDF?)`);
        continue;
      }
      status(`Reading ${esc(file.name)}: photos…`);
      const photos = await extractPhotos(doc, lib.OPS).catch(() => []);
      doc.destroy();
      const dup = store.cases.find((c) => (c.d?.caseNo && c.d.caseNo === d.caseNo && c.f.address === d.address) || (c.file && c.file === file.name))
        // a flat added without its brochure (from an information sheet link): same case number or address
        || findCaseFor(store.cases.filter((c) => !c.file), { match: { caseNo: d.caseNo, address: d.address } })
        // one flat, one case: a new brochure for a flat that already has a case (relisted, another agent) fills that case
        || caseForAddress(store.cases, [d.address, d.postcode && `${d.postcode} ${d.city || ''}`].filter(Boolean).join(', '));
      if (dup) {
        if (!dup.file) dup.file = file.name;
        // the same brochure again: fill what is blank (never what you edited) and add its photos
        const filled = refreshCase(dup, d);
        // its photos, unless the flat already has as many (the same brochure again): a marketing brochure
        // after a salgsopstilling without photos brings them
        const had = photoUrls.get(dup.id)?.length || 0, more = photos.length > had;
        if (more) await setPhotos(dup.id, photos);
        updated.push({ c: dup, filled, photos: more ? photos.length : 0 });
        continue;
      }
      const c = caseFromBrochure(d, file.name);
      store.cases.push(c);
      if (photos.length) await setPhotos(c.id, photos);
      added.push(c);
    } catch (err) {
      failed.push(`${file.name} (${err.message})`);
    }
  }
  // photos from marketing brochures go to their flat: by case number, else the one flat read with them,
  // else the flat that is open
  const photosTo = [];
  for (const { file, photos, caseNo } of extra) {
    const batch = [...added, ...updated.map((u) => u.c)];
    const c = (caseNo && store.cases.find((x) => x.d?.caseNo === caseNo)) || (batch.length === 1 ? batch[0] : null)
      || (!batch.length && /^#case-/.test(location.hash) ? byId(store.selected) : null);
    if (!c) { failed.push(`${file.name} (not a salgsopstilling; to add its photos, open its flat first or add it with the flat's brochure)`); continue; }
    const had = photoUrls.get(c.id)?.length || 0;
    if (photos.length <= had) { photosTo.push(`${esc(streetPart(label(c)))} already has ${had} photos`); continue; }
    await setPhotos(c.id, photos);
    photosTo.push(`added ${photos.length} photos from ${esc(file.name)} to ${esc(streetPart(label(c)))}`);
    if (!added.includes(c) && !updated.some((u) => u.c === c)) { save(); render(); }
  }
  if (added.length || updated.length) {
    store.selected = (added.length ? added[added.length - 1] : updated[updated.length - 1].c).id;
    save(); render();
    for (const c of added) await locate(c, false);
    for (const u of updated) if ((u.filled.includes('address') || u.filled.includes('postcode')) && u.c.loc?.source !== 'manual') await locate(u.c, false);
    refreshListings().then(refreshNoise);
    fitPins();
  }
  status([
    added.length ? `Added ${added.map((c) => `${esc(streetPart(label(c)))}${photoUrls.has(c.id) ? ` (${photoUrls.get(c.id).length} photos)` : ''}`).join(', ')}. Check the fields on the left against the brochure.` : '',
    updated.length ? `Updated ${updated.map(({ c, filled, photos }) => `${esc(streetPart(label(c)))}: ${[filled.length ? `filled ${filled.join(', ')}` : 'no blank fields to fill', photos ? `added ${photos} photos` : ''].filter(Boolean).join(', ')}`).join('; ')}.` : '',
    added.length + updated.length && !photosOk ? 'Photos are kept only until you close this page here: the browser blocks storage in this viewer.' : '',
    photosTo.length ? photosTo.join('; ').replace(/^./, (ch) => ch.toUpperCase()) + '.' : '',
    failed.length ? `Not added: ${failed.map(esc).join('; ')}.` : '',
  ].filter(Boolean).join(' '));
}
$('pdffile').addEventListener('change', (e) => { const fs = [...e.target.files]; e.target.value = ''; addPdfs(fs); });
const view = $('casesview');
view.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); view.classList.add('dropping'); } });
view.addEventListener('dragleave', (e) => { if (e.target === view || !view.contains(e.relatedTarget)) view.classList.remove('dropping'); });
view.addEventListener('drop', (e) => {
  e.preventDefault(); view.classList.remove('dropping');
  const files = [...e.dataTransfer.files], json = files.filter((f) => /\.json$/i.test(f.name) || f.type === 'application/json');
  (async () => {
    for (const f of json) await importCases(f);
    if (files.length > json.length || !json.length) await addPdfs(files.filter((f) => !json.includes(f)));
  })();
});

for (const el of document.querySelectorAll('.casebar .menubox .btn')) el.addEventListener('click', () => { el.closest('details').open = false; });
$('addcase').addEventListener('click', () => {
  const c = caseFromBrochure({}, '');
  store.cases.push(c);
  store.selected = c.id;
  save(); render();
  $('casedetail').scrollIntoView({ block: 'start' });
  $('cf-address')?.focus();
  status('Added an empty case. Fill in at least the address and price.');
});

// Inside the Claude artifact viewer plain download links are blocked; its downloads capability saves instead.
let dlPromise = null;
const viewerDownloads = () => {
  if (!dlPromise && window.claude?.use) dlPromise = window.claude.use('downloads').catch(() => null);
  return dlPromise || Promise.resolve(null);
};
viewerDownloads();
$('exportcases').addEventListener('click', async () => {
  const filename = 'analysis-cases.json';
  const photos = {};
  for (const c of store.cases) {
    const blobs = await photosGet(c.id).catch(() => []);
    if (blobs.length) photos[c.id] = await Promise.all(blobs.map(blobToDataUrl));
  }
  const text = JSON.stringify({ version: 1, cases: store.cases, places: store.places, photos }, null, 1);
  const done = `Exported ${store.cases.length} case${store.cases.length === 1 ? '' : 's'}.`;
  const dl = await viewerDownloads();
  if (dl) {
    try { await dl.save({ filename, data: text }); status(done); } catch (err) { status('Export cancelled or refused' + (err?.message ? ': ' + esc(err.message) : '.')); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  status(done);
});
$('importcases').addEventListener('change', (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) importCases(file); });
// A cases file (Export cases, or one flat prepared from its brochure): new flats are added with their
// photos; a flat already here (same id, case number or address) gets the photos it lacks, its blank
// fields filled and the information sheet if it has none, never losing what you edited.
async function importCases(file) {
  try {
    const obj = JSON.parse(await file.text());
    const list = Array.isArray(obj) ? obj : obj.cases;
    if (!validCases(list)) throw new Error('not a cases file from this tool');
    const photosOf = async (id) => {
      const urls = obj.photos && Array.isArray(obj.photos[id]) ? obj.photos[id].slice(0, MAX_PHOTOS + 5) : [];
      return (await Promise.all(urls.map((u) => dataUrlToBlob(u).catch(() => null)))).filter(Boolean);
    };
    const fresh = [], merged = [];
    for (const c of list) {
      const same = byId(c.id) || findCaseFor(store.cases, { match: { caseNo: c.d?.caseNo || '', address: c.f.address || '' } });
      if (!same) {
        store.cases.push(c);
        const blobs = await photosOf(c.id);
        if (blobs.length) await setPhotos(c.id, blobs);
        fresh.push(c);
        continue;
      }
      const got = [];
      for (const [k, v] of Object.entries(c.f)) if ((same.f[k] == null || same.f[k] === '') && v != null && v !== '') { same.f[k] = v; if (!got.includes('fields')) got.push('fields'); }
      if (c.d && typeof c.d === 'object') same.d = { ...c.d, ...(same.d || {}) };
      if (!same.file && c.file) same.file = c.file;
      if (!same.review && c.review) { const r = cleanReview(c.review); if (r) { same.review = r; got.push('the information sheet'); } }
      const links = (c.links || []).filter((l) => !(same.links || []).some((m) => m.url === l.url));
      if (links.length) same.links = [...(same.links || []), ...links];
      if (!same.loc && c.loc) same.loc = c.loc;
      if (!photoUrls.has(same.id)) {
        const blobs = await photosOf(c.id);
        if (blobs.length) { await setPhotos(same.id, blobs); got.push(`${blobs.length} photos`); }
      }
      merged.push({ c: same, got });
    }
    const havePlaces = new Set(store.places.map((p) => p.id));
    if (Array.isArray(obj.places)) store.places.push(...obj.places.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && !havePlaces.has(p.id)));
    if (list.length === 1) store.selected = (fresh[0] || merged[0].c).id;
    renderPlaces();
    save(); render(); fitPins();
    status([
      fresh.length || !merged.length ? `Imported ${fresh.length} case${fresh.length === 1 ? '' : 's'}${fresh.length ? ` (${fresh.map((c) => esc(streetPart(label(c)))).join(', ')})` : ''}.` : '',
      merged.length ? `Already here: ${merged.map(({ c, got }) => `${esc(streetPart(label(c)))}${got.length ? `, added ${got.join(', ')}` : ', nothing new'}`).join('; ')}.` : '',
    ].filter(Boolean).join(' '));
    await placeMissing();
    refreshNoise();
    fitPins();
  } catch (err) { status('Import failed: ' + esc(err.message)); }
}

// ---------- map ----------
let map = null, tiles = null, markers = new Map(), placing = null, tileOk = false;
// Standard OpenStreetMap tiles: no key needed. Dark mode darkens them with a CSS filter.
const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function initMap() {
  if (map || !window.L) {
    if (!window.L) $('mapnote').textContent = 'The map library did not load.';
    return;
  }
  map = L.map('map', { zoomControl: true, attributionControl: true, worldCopyJump: false }).setView([55.685, 12.53], 11);
  // Panes under the street tiles (tilePane is at 200): the offline base map shows only where tiles don't
  map.createPane('base').style.zIndex = 150;
  map.createPane('labels').style.zIndex = 450; // above shapes, under the pins
  map.getPane('labels').style.pointerEvents = 'none';
  L.polygon(CPH_LAND, { pane: 'base', className: 'land', interactive: false }).addTo(map);
  tiles = L.tileLayer(OSM, {
    maxZoom: 19,
    referrerPolicy: 'strict-origin-when-cross-origin', // OSM's tile policy wants a Referer
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  let errors = 0;
  tiles.on('tileload', () => { tileOk = true; });
  tiles.on('tileerror', () => {
    if (tileOk || ++errors < 3) return;
    map.removeLayer(tiles);
    showOfflineBase();
  });
  const zoomClass = () => $('map').classList.toggle('far', map.getZoom() < 11);
  map.on('zoomend', zoomClass); zoomClass();
  map.on('click', (e) => {
    if (measuring) { addMeasurePoint(e.latlng); return; }
    if (placingPlace) { setPlaceLoc(placingPlace, e.latlng); return; }
    if (!placing) return;
    const c = byId(placing);
    stopPlacing();
    if (!c) return;
    c.loc = { lat: e.latlng.lat, lng: e.latlng.lng, source: 'manual' };
    save(); renderMap(); renderDetail(); refreshRoutes();
    status(`Placed ${esc(streetPart(label(c)))} on the map.`);
  });
}

// Postcode areas with their names: the base map when street tiles can't load
// (the Claude artifact viewer, for one, blocks outside map tiles and the address lookup).
function showOfflineBase() {
  for (const a of POSTCODE_AREAS) {
    L.polygon(a.rings, { pane: 'base', className: 'pcarea', interactive: false }).addTo(map);
    const code = a.from === a.to ? String(a.from) : `${a.from}–${a.to}`;
    L.marker(a.c, { pane: 'labels', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'pclabel', html: `<b>${code}</b><span>${esc(a.name)}</span>`, iconSize: [120, 32], iconAnchor: [60, 16] }) }).addTo(map);
  }
  map.attributionControl.addAttribution('Postcodes: DAGI, SDFI · Coast: Natural Earth');
  $('map').classList.add('offline');
  renderMap();
}

function pinIcon(c) {
  const sel = c.id === store.selected;
  return L.divIcon({
    className: `pin ${sel ? 'sel' : ''} ${inactive(c) ? 'rej' : ''} ${c.loc?.source === 'postcode' ? 'approx' : ''}`,
    html: `<span>${numberOf(c)}</span>`,
    iconSize: [30, 30], iconAnchor: [15, 15],
  });
}

function renderMap() {
  if (!isCases()) return;
  initMap();
  if (!map) return;
  map.invalidateSize();
  const keep = new Set();
  for (const c of store.cases) {
    if (!c.loc || !visible(c)) continue;
    keep.add(c.id);
    const a = analyses.get(c.id) || {};
    const tipHtml = `${firstPhoto(c) ? `<img class="tipimg" src="${firstPhoto(c)}" alt="">` : ''}<b>${numberOf(c)}. ${esc(label(c))}</b><br>${c.f.price ? kr(c.f.price) : 'No price'}${c.f.area ? ` · ${c.f.area} m²` : ''}${a.ok ? `<br>${krs(a.advantage)} vs renting after ${a.atYear} yrs` : ''}`;
    let m = markers.get(c.id);
    if (!m) {
      m = L.marker([c.loc.lat, c.loc.lng], { icon: pinIcon(c), draggable: !guest, keyboard: true, title: label(c), riseOnHover: true }).addTo(map);
      m.on('click', () => select(c.id, false));
      m.on('dragend', () => {
        const ll = m.getLatLng();
        const cc = byId(c.id);
        if (!cc) return;
        cc.loc = { lat: ll.lat, lng: ll.lng, source: 'manual' };
        save(); renderDetail(); m.setIcon(pinIcon(cc)); renderTable(); refreshRoutes();
      });
      markers.set(c.id, m);
    }
    m.setLatLng([c.loc.lat, c.loc.lng]);
    m.setIcon(pinIcon(c));
    m.setZIndexOffset(c.id === store.selected ? 1000 : 0);
    m.unbindTooltip().bindTooltip(tipHtml, { direction: 'top', offset: [0, -14], className: 'maptip' });
  }
  for (const [id, m] of markers) if (!keep.has(id)) { map.removeLayer(m); markers.delete(id); }
  renderPlaceMarkers();
  const missing = store.cases.filter((c) => !c.loc).length;
  if ($('map').classList.contains('offline')) {
    $('mapnote').textContent = (window.claude ? 'The artifact viewer blocks street maps and the address lookup, so this map shows postcode areas. ' : 'The street map can\'t load here, so this map shows postcode areas. ') +
      'Pins start at the centre of their postcode (dashed ring): drag each to its spot, or select a flat and use “Place on map”.' +
      (window.claude ? ' Opened as a file in your own browser (dist/apartment-analyzer.html in the repository), the app shows the street map and finds each address.' : '');
  } else {
    $('mapnote').textContent = !store.cases.length ? 'Pins appear here as you add brochures.' : missing ? `${missing} flat${missing > 1 ? 's are' : ' is'} not on the map yet: select it and click “Place on map”.` : guest ? 'Pins with a dashed ring are at the centre of their postcode, not at the address.' : 'Drag a pin to correct its position. Pins at a postcode centre have a dashed ring.';
  }
}
function highlightPins() {
  if (!map) return;
  for (const [id, m] of markers) { const c = byId(id); if (c) { m.setIcon(pinIcon(c)); m.setZIndexOffset(id === store.selected ? 1000 : 0); } }
}
function fitPins() {
  if (!map) return;
  const pts = store.cases.filter((c) => c.loc).map((c) => [c.loc.lat, c.loc.lng]);
  if (pts.length === 1) map.setView(pts[0], 14);
  else if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
}
function startPlacing(c) {
  initMap();
  placing = c.id;
  $('map').classList.add('placing');
  $('map').scrollIntoView({ block: 'center' });
  status(`Click the map where ${esc(streetPart(label(c)))} is. <button id="cancelplace" class="btn small inv" type="button">Cancel</button>`);
}
function stopPlacing() { placing = null; $('map').classList.remove('placing'); }
$('casestatus').addEventListener('click', (e) => { if (e.target.id === 'cancelplace') { stopPlacing(); status(''); } });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && placing) { stopPlacing(); status(''); } });

// Address lookup in OpenStreetMap (Nominatim), one request a second as its policy asks; falls back
// to the postcode centre.
let lookupQueue = Promise.resolve();
function lookupJson(url) {
  const run = lookupQueue.then(() => fetchJson(url));
  lookupQueue = run.catch(() => null).then(() => new Promise((r) => setTimeout(r, 1100)));
  return run;
}
async function fetchJson(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? await r.json() : null; } finally { clearTimeout(t); }
}
async function geocode(f) {
  try {
    for (const url of addressSearchUrls(f)) {
      const hit = pickAddress(await lookupJson(url), f);
      if (hit) return hit;
    }
  } catch { /* offline or blocked: fall through */ }
  const pc = postcodeCentre(f.postcode);
  if (!pc) return null;
  // spread flats that share a postcode so their pins don't sit on top of each other
  const k = store.cases.filter((c) => c.loc?.source === 'postcode' && c.f.postcode === f.postcode).length;
  const ang = k * 2.39996, r = k ? 0.0025 * Math.sqrt(k) : 0;
  return { lat: pc[0] + r * Math.sin(ang), lng: pc[1] + (r * Math.cos(ang)) / 0.57, source: 'postcode' };
}
// Flats with no place on the map (added from a sheet link, a cases file or a script) and flats left
// at their postcode centre (the address service was out of reach): look their address up, one at a
// time, each at most once a visit; a postcode centre is retried at most once a week.
const placeTried = new Set();
let placing$ = null;
function placeMissing() {
  if (placing$) return placing$.then(() => placeMissing());
  placing$ = (async () => {
    const WEEK = 7 * 864e5;
    const due = (x) => !placeTried.has(x.id) && ((!x.loc && (x.f.address || x.f.postcode))
      || (x.loc?.source === 'postcode' && !(Date.now() - (x.locTried || 0) < WEEK)));
    for (let c; (c = store.cases.find(due));) {
      placeTried.add(c.id);
      const was = c.loc, loc = await geocode(c.f);
      if (!byId(c.id) || c.loc !== was) continue; // deleted or moved meanwhile
      if (was) { c.locTried = Date.now(); if (loc?.source !== 'address') { save(); continue; } }
      if (!loc) continue;
      c.loc = loc;
      save(); renderMap(); if (c.id === store.selected) renderDetail(); renderTable(); refreshRoutes();
    }
  })().finally(() => { placing$ = null; });
  return placing$;
}
async function locate(c, report) {
  const loc = await geocode(c.f);
  if (!byId(c.id)) return;
  c.loc = loc;
  save(); renderMap(); if (c.id === store.selected) renderDetail(); renderTable(); refreshRoutes();
  if (report) status(loc ? `Moved ${esc(streetPart(label(c)))} to ${loc.source === 'address' ? 'its address' : 'its postcode centre'}.` : `Couldn't place ${esc(streetPart(label(c)))}: use “Place on map”.`);
}

// ---------- places that matter, distances, measuring ----------
let placingPlace = null, measuring = null, routingDown = false, routing = false, transitDown = false, transitBusy = false;
// Transitous asks for a visible link to its data sources.
const TRANSITOUS = '<a href="https://transitous.org/sources/" target="_blank" rel="noopener">Transitous</a> (open timetable data)';
const placeMarkers = new Map();
const placeTag = (p) => esc((p.name.trim()[0] || '?').toUpperCase() + (store.places.filter((q) => q.name.trim()[0]?.toUpperCase() === p.name.trim()[0]?.toUpperCase()).length > 1 ? store.places.indexOf(p) + 1 : ''));
const fmtKm = (km) => (km < 10 ? km.toFixed(1) : Math.round(km)) + ' km';
const fmtMin = (s) => (s < 3600 ? Math.max(1, Math.round(s / 60)) + ' min' : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);

function trip(c, p) {
  if (!c.loc || !p.loc) return null;
  const r = c.routes?.[p.id];
  const fresh = r && r.key === routeKey(c.loc, p.loc) ? r : null;
  const tr = c.transit?.[p.id];
  return { km: haversine(c.loc, p.loc), bike: fresh?.bike || null, foot: fresh?.foot || null, transit: tr && tr.key === routeKey(c.loc, p.loc) ? tr : null };
}
const transitText = (t) => `${fmtMin(t.s)}${t.transfers ? `, ${t.transfers} change${t.transfers > 1 ? 's' : ''}` : ''}`;
// Bike time from the route's length at your speed. The routing service's own times assume about
// 15 km/h plus junction delays (≈ 13–14 km/h overall), well below how people ride in Copenhagen.
const bikeKmh = () => Math.min(35, Math.max(8, +store.bikeKmh || 18));
const bikeSec = (km) => (km / bikeKmh()) * 3600;
// How you usually get to a place: by bike, or by public transport (an airport, by its name, unless you chose)
const PLACE_MODES = [['bike', 'Bike'], ['transit', 'Transit']];
const placeMode = (p) => (p.mode === 'bike' || p.mode === 'transit' ? p.mode : /lufthavn|airport|kastrup/i.test(p.name || '') ? 'transit' : 'bike');
function tripSortValue(c, p) {
  const t = trip(c, p);
  if (!t) return null;
  if (placeMode(p) === 'transit' && t.transit?.s) return t.transit.s;
  return bikeSec(t.bike ? t.bike.km : t.km * 1.25); // streets run ~25 % longer than the straight line
}
function tripCell(c, p) {
  const t = trip(c, p);
  if (!t) return '–';
  const ptTitle = `Public transport, weekday 08:00${t.transit?.lines?.length ? ': ' + esc(t.transit.lines.join(' → ')) : ''}`;
  const ptText = t.transit?.s ? `${fmtMin(t.transit.s)} transit${t.transit.transfers ? ` · ${t.transit.transfers}×` : ''}` : '';
  const bikeTitle = t.bike ? `By bike, ${fmtKm(t.bike.km)}; ${fmtKm(t.km)} in a straight line` : 'Straight line';
  const bikeText = t.bike ? `${fmtMin(bikeSec(t.bike.km))} bike` : fmtKm(t.km);
  if (placeMode(p) === 'transit' && ptText) return `<span title="${ptTitle}">${ptText}</span><small class="pt" title="${bikeTitle}">${bikeText}</small>`;
  const pt = ptText ? `<small class="pt" title="${ptTitle}">${ptText}</small>` : t.transit?.none ? '<small class="pt" title="No public transport journey found">no transit</small>' : '';
  return `<span title="${bikeTitle}">${bikeText}</span>` + pt;
}
function tripsBlock(c) {
  if (!store.places.length) return '';
  if (!c.loc) return '<h2 class="cph">Getting around</h2><p class="note">Put this flat on the map to see its distances to your places.</p>';
  const rows = store.places.map((p) => {
    const t = trip(c, p);
    if (!t) return `<tr><td><span class="pl-tag">${placeTag(p)}</span> ${esc(p.name)}</td><td colspan="5">Place it on the map first</td></tr>`;
    const link = (mode, name) => `<a href="${directionsUrl(c.loc, p.loc, mode)}" target="_blank" rel="noopener">${name}</a>`;
    return `<tr><td><span class="pl-tag">${placeTag(p)}</span> ${esc(p.name)}</td><td>${fmtKm(t.km)}</td>
      <td>${t.bike ? `${fmtMin(bikeSec(t.bike.km))} · ${fmtKm(t.bike.km)}` : '–'}</td>
      <td class="txt">${t.transit?.s ? `${transitText(t.transit)}<small>${esc((t.transit.lines || []).join(' → '))}</small>` : t.transit?.none ? 'No journey found' : '–'}</td>
      <td>${t.foot ? `${fmtMin(t.foot.s)} · ${fmtKm(t.foot.km)}` : '–'}</td>
      <td>${link('transit', 'Public transport')} · ${link('bicycling', 'Bike')}</td></tr>`;
  }).join('');
  const note = [routingDown
    ? 'Routes along the streets need the routing service, which can\'t be reached here; straight-line distances are shown.'
    : `Bike and walking routes follow the streets (OpenStreetMap routing); bike times are at ${bikeKmh()} km/h, set next to the map.`,
  transitDown
    ? 'The public transport planner can\'t be reached here; the Google Maps links give those times.'
    : `Public transport: the quickest journey leaving at 08:00 on a weekday, door to door with the walks, from ${TRANSITOUS}.`].join(' ');
  return `<h2 class="cph">Getting around</h2><div class="scroll"><table class="num trips"><thead><tr><th>Place</th><th>Straight line</th><th>By bike</th><th class="txt">Public transport</th><th>Walking</th><th>Directions in Google Maps</th></tr></thead><tbody>${rows}</tbody></table></div><p class="note">${note}</p>`;
}

$('bikespeed').value = $('bikeslider').value = bikeKmh();
for (const id of ['bikespeed', 'bikeslider']) {
  $(id).addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (!(v >= 8 && v <= 35)) return;
    store.bikeKmh = v; save();
    $(id === 'bikespeed' ? 'bikeslider' : 'bikespeed').value = v;
    renderTable(); renderDetail();
  });
}

function renderPlaces() {
  $('placelist').innerHTML = store.places.map((p) => `<li data-pid="${p.id}"><span class="pl-tag">${placeTag(p)}</span>
    <span class="nm"${guest ? '' : ` title="${esc([p.address, p.loc?.source === 'manual' ? 'placed by hand' : ''].filter(Boolean).join(' · '))}"`}>${esc(p.name)}${p.loc || guest ? '' : '<small>not on the map yet</small>'}</span>
    <label class="pmode"><select data-pmode="${p.id}" aria-label="Main way to get to ${esc(p.name)}" title="The time shown first, sorted and coloured in the table">${PLACE_MODES.map(([v, t]) => `<option value="${v}"${placeMode(p) === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <button type="button" data-pplace="${p.id}">${p.loc ? 'Move' : 'Place'}</button><button type="button" class="x" data-pdel="${p.id}" aria-label="Remove ${esc(p.name)}">×</button></li>`).join('');
}
if (!store.places.length) $('placeadd').open = true;
function placesChanged() {
  save(); renderPlaces(); renderPlaceMarkers(); renderTable(); renderDetail(); refreshRoutes();
}

// Places can be any address or a named place such as a station (OpenStreetMap Nominatim).
async function geocodePlace(q) {
  try {
    const j = await lookupJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=dk&viewbox=12.2,55.95,12.75,55.5&q=${encodeURIComponent(q)}`);
    if (j?.[0]) return { lat: +j[0].lat, lng: +j[0].lon, source: 'address' };
  } catch { /* offline or blocked */ }
  return null;
}

$('placeform').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('placename').value.trim(), address = $('placeaddr').value.trim();
  if (!name) return;
  const p = { id: Math.random().toString(36).slice(2, 10), name, address, loc: null };
  store.places.push(p);
  $('placename').value = ''; $('placeaddr').value = ''; $('placeadd').open = false;
  placesChanged();
  if (address) {
    status(`Looking up ${esc(address)}…`);
    p.loc = await geocodePlace(address);
  }
  if (p.loc) { status(`Added ${esc(name)}.`); placesChanged(); fitAll(); }
  else startPlacingPlace(p, address ? `Couldn't find “${esc(address)}” here. Click the map where ${esc(name)} is.` : null);
});
$('placelist').addEventListener('change', (e) => {
  const sel = e.target.closest('[data-pmode]');
  const p = sel && store.places.find((q) => q.id === sel.dataset.pmode);
  if (!p) return;
  p.mode = sel.value === 'transit' ? 'transit' : 'bike';
  save(); renderTable(); renderDetail();
});
$('placelist').addEventListener('click', (e) => {
  const del = e.target.closest('[data-pdel]');
  if (del) {
    const i = store.places.findIndex((p) => p.id === del.dataset.pdel);
    if (i >= 0) {
      const [p] = store.places.splice(i, 1);
      for (const c of store.cases) if (c.routes) delete c.routes[p.id];
      placesChanged(); status(`Removed ${esc(p.name)}.`);
    }
    return;
  }
  const pl = e.target.closest('[data-pplace]');
  if (pl) { const p = store.places.find((q) => q.id === pl.dataset.pplace); if (p) startPlacingPlace(p); }
});
function startPlacingPlace(p, msg) {
  initMap();
  stopMeasuring(); stopPlacing();
  placingPlace = p.id;
  $('map').classList.add('placing');
  status(`${msg || `Click the map where ${esc(p.name)} is.`} <button id="cancelplace" class="btn small inv" type="button">Cancel</button>`);
}
function setPlaceLoc(id, ll) {
  placingPlace = null; $('map').classList.remove('placing');
  const p = store.places.find((q) => q.id === id);
  if (!p) return;
  p.loc = { lat: ll.lat, lng: ll.lng, source: 'manual' };
  status(`Placed ${esc(p.name)}.`);
  placesChanged();
}
function renderPlaceMarkers() {
  if (!map) return;
  const keep = new Set();
  for (const p of store.places) {
    if (!p.loc) continue;
    keep.add(p.id);
    let m = placeMarkers.get(p.id);
    if (!m) {
      m = L.marker([p.loc.lat, p.loc.lng], { draggable: !guest, keyboard: true, title: p.name, icon: L.divIcon({ className: 'place', html: '', iconSize: [28, 28], iconAnchor: [14, 14] }) }).addTo(map);
      m.on('dragend', () => { const q = store.places.find((x) => x.id === p.id); if (q) setPlaceLoc(q.id, m.getLatLng()); });
      placeMarkers.set(p.id, m);
    }
    m.setLatLng([p.loc.lat, p.loc.lng]);
    m.setIcon(L.divIcon({ className: 'place', html: `<span>${placeTag(p)}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] }));
    m.unbindTooltip().bindTooltip(esc(p.name), { direction: 'top', offset: [0, -14], className: 'maptip' });
  }
  for (const [id, m] of placeMarkers) if (!keep.has(id)) { map.removeLayer(m); placeMarkers.delete(id); }
}
function fitAll() {
  if (!map) return;
  const pts = [...store.cases, ...store.places].filter((x) => x.loc).map((x) => [x.loc.lat, x.loc.lng]);
  if (pts.length === 1) map.setView(pts[0], 14);
  else if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
}

// Bike and walking routes from the FOSSGIS OSRM servers (routing.openstreetmap.de), one at a time.
async function osrm(profile, a, b) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`, { signal: ctl.signal });
    const j = r.ok ? await r.json() : null;
    const rt = j?.routes?.[0];
    if (!rt) throw new Error('no route');
    return { km: rt.distance / 1000, s: rt.duration };
  } finally { clearTimeout(t); }
}
async function refreshRoutes() {
  if (routingDown) { refreshTransit(); return; }
  if (routing) return;
  routing = true;
  try {
    for (const c of store.cases) {
      if (!c.loc) continue;
      for (const p of store.places) {
        if (!p.loc) continue;
        const key = routeKey(c.loc, p.loc);
        if (c.routes?.[p.id]?.key === key) continue;
        try {
          const [bike, foot] = [await osrm('bike', c.loc, p.loc), await osrm('foot', c.loc, p.loc)];
          if (!byId(c.id)) continue;
          c.routes = { ...(c.routes || {}), [p.id]: { key, bike, foot } };
          save(); renderTable(); if (c.id === store.selected) renderDetail();
        } catch {
          routingDown = true; renderDetail();
          break;
        }
      }
      if (routingDown) break;
    }
  } finally { routing = false; }
  refreshTransit();
}

// Public transport from Transitous, one journey at a time, kept with the case. A light, free
// service for non-commercial use: each flat-place pair is asked once (again after 90 days).
async function transitPlan(a, b) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(transitUrl(a, b, weekdayMorning()), { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return parseTransit(await r.json());
  } finally { clearTimeout(t); }
}
async function refreshTransit() {
  if (transitBusy || transitDown) return;
  transitBusy = true;
  try {
    for (const c of store.cases) {
      if (!c.loc) continue;
      for (const p of store.places) {
        if (!p.loc) continue;
        const key = routeKey(c.loc, p.loc), old = c.transit?.[p.id];
        if (old?.key === key && Date.now() - (old.at || 0) < 90 * 864e5) continue;
        let res;
        try { res = await transitPlan(c.loc, p.loc); } catch { transitDown = true; renderDetail(); return; }
        if (!byId(c.id)) continue;
        c.transit = { ...(c.transit || {}), [p.id]: res ? { key, ...res, at: Date.now() } : { key, none: true, at: Date.now() } };
        save(); renderTable(); if (c.id === store.selected) renderDetail();
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  } finally { transitBusy = false; }
}

// Measuring: click points on the map, the running total shows beside it.
$('measure').addEventListener('click', () => (measuring ? stopMeasuring() : startMeasuring()));
function startMeasuring() {
  initMap(); stopPlacing(); placingPlace = null;
  measuring = { pts: [], layer: L.layerGroup().addTo(map) };
  $('measure').setAttribute('aria-pressed', 'true'); $('measure').textContent = 'Stop measuring';
  $('map').classList.add('measuring');
  $('measureout').textContent = 'Click points on the map. Esc or the button stops.';
}
function addMeasurePoint(ll) {
  const m = measuring;
  m.pts.push({ lat: ll.lat, lng: ll.lng });
  m.layer.clearLayers();
  L.polyline(m.pts.map((p) => [p.lat, p.lng]), { className: 'mline', interactive: false }).addTo(m.layer);
  for (const p of m.pts) L.marker([p.lat, p.lng], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'mdot', iconSize: [10, 10] }) }).addTo(m.layer);
  let km = 0;
  for (let i = 1; i < m.pts.length; i++) km += haversine(m.pts[i - 1], m.pts[i]);
  $('measureout').textContent = m.pts.length < 2 ? 'Now click the next point.' : `${fmtKm(km)} in straight lines between ${m.pts.length} points (≈ ${fmtMin(bikeSec(km))} by bike at ${bikeKmh()} km/h, ${fmtMin(km * 750)} on foot as the crow flies).`;
}
function stopMeasuring() {
  if (!measuring) return;
  map.removeLayer(measuring.layer);
  measuring = null;
  $('measure').setAttribute('aria-pressed', 'false'); $('measure').textContent = 'Measure';
  $('map').classList.remove('measuring');
  $('measureout').textContent = '';
}
addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (measuring) stopMeasuring(); if (placingPlace) { placingPlace = null; $('map').classList.remove('placing'); status(''); } } });
$('casestatus').addEventListener('click', (e) => { if (e.target.id === 'cancelplace' && placingPlace) { placingPlace = null; $('map').classList.remove('placing'); status(''); } });


// flats already known to be off the market get the Sold label too
if (guest) setSharedPhotos(guest.photos);
else if (store.cases.map(applySold).some(Boolean)) { save(); }
renderPlaces();
route();
// a visitor sees what the owner's app has looked up
if (!guest) { refreshRoutes(); placeMissing(); setTimeout(() => refreshListings().then(refreshNoise), 4000); }
const syncedPhotos = (id) => { try { return !!JSON.parse(storage.getItem('apartment-analyzer.sync.last') || 'null')?.docs?.['photos:' + id]; } catch { return true; } };
const goneFromAccount = (id) => { try { const s = JSON.parse(storage.getItem('apartment-analyzer.sync.base.cases') || 'null'); return !!s && !s.cases.some((c) => c.id === id); } catch { return false; } };
(async () => {
  const ids = await photosIds().catch(() => []);
  if (!ids.length) return;
  if (guest) {
    // over the network: the open flat first, each shown as it arrives
    const open = store.selected || store.cases[0]?.id;
    for (const id of ids.sort((x, y) => (y === open) - (x === open))) {
      await loadPhotos(id);
      renderTable(); renderMap();
      if (id.replace(/\.v$/, '') === store.selected) whenIdle(refreshKeepingFocus);
    }
    return;
  }
  const deleted = new Set(deletedIds());
  for (const id of ids) {
    const flat = id.replace(/\.v$/, '');
    if (byId(flat)) await loadPhotos(id);
    // a deleted flat's photos. Synced ones only when the flat was deleted here and the account has it no more:
    // photos may arrive before their flat does
    else if (store.cases.length && (!syncedPhotos(id) || (deleted.has(flat) && goneFromAccount(flat)))) photosDelete(id).catch(() => {});
  }
  dirty = true;
  if (isCases()) render();
})();
}
