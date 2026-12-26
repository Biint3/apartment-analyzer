// How well a flat suits you: your must-haves and nice-to-haves, each with an importance, checked against
// the flat's figures, its features (balcony, lift…) and its trips to your places. Pure functions, no DOM.
//
// A rule: { w: 0 off | 1 nice to have | 2 important | 3 must (a deal-breaker), v: its value }.
// The score is the weighted share of rules met, 0–100; a rule that can't be checked yet counts half.

import { NOISE_STEPS, noiseSummary, noiseWithin } from './noise.js';

export const WEIGHTS = [[0, 'Off'], [1, 'Nice'], [2, 'Important'], [3, 'Must']];

// Features read from the brochure, the information sheet or set by you: true, false or unknown (null)
export const FEATURES = [
  ['balcony', 'Balcony or terrace'],
  ['lift', 'Lift'],
  ['pets', 'Pets allowed'],
  ['storage', 'Storage room (kælderrum or loft)'],
  ['courtyard', 'Shared courtyard or garden'],
  ['washer', 'Has a washing machine'],
  ['dishwasher', 'Has a dishwasher'],
];
export const FEATURE_KEYS = FEATURES.map(([k]) => k);

const ENERGY_ORDER = ['A2020', 'A2015', 'A2010', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];
const energyRank = (e) => { const s = String(e || '').toUpperCase().trim(); const i = ENERGY_ORDER.indexOf(s); return i >= 0 ? (s.startsWith('A') ? 3 : i) : -1; };

// The rules there are. kind: num (at least), max (at most), feat (yes), energy, floor, liftAbove, beats, noise.
// unit is shown next to the value; dflt is the value a new rule starts with.
export const RULES = [
  { id: 'rooms', label: 'Rooms, at least', kind: 'num', unit: 'rooms', dflt: 3, step: 1 },
  { id: 'area', label: 'Area, at least', kind: 'num', unit: 'm²', dflt: 70, step: 5 },
  { id: 'price', label: 'Price, at most', kind: 'max', unit: 'kr', dflt: 4000000, step: 100000 },
  { id: 'cash', label: 'Cash needed, at most', kind: 'max', unit: 'kr', dflt: 600000, step: 25000 },
  { id: 'monthly', label: 'Month 1 after deduction, at most', kind: 'max', unit: 'kr', dflt: 18000, step: 500 },
  { id: 'noise', label: 'Road noise, at most', kind: 'noise', dflt: 64, options: NOISE_STEPS },
  { id: 'beats', label: 'Buying beats renting by the sale year', kind: 'beats' },
  { id: 'energy', label: 'Energy label, at least', kind: 'energy', dflt: 'D' },
  { id: 'floorMin', label: 'Floor, at least (0 = ground floor)', kind: 'floor', unit: 'floor', dflt: 1, step: 1 },
  { id: 'liftAbove', label: 'A lift above floor', kind: 'liftAbove', unit: 'floor', dflt: 3, step: 1 },
  { id: 'sunDec', label: 'Sun in the living room on 21 Dec, at least', kind: 'sun', unit: 'h', dflt: 2, step: 0.5 },
  ...FEATURES.map(([k, label]) => ({ id: 'f-' + k, label, kind: 'feat', feat: k })),
];
// one rule per place: the main way there (bike or public transport) takes at most v minutes
export const placeRule = (p) => ({ id: 'pl-' + p.id, label: `To ${p.name}, at most`, kind: 'trip', unit: 'min', dflt: 30, step: 5, place: p.id });

export const rulesFor = (places = []) => [...RULES.slice(0, 7), ...places.map(placeRule), ...RULES.slice(7)];

// "Prøvevej 12, 3. th." -> 3; "st." / "stuen" -> 0; "kl." -> -1; none -> null
export function addressFloor(address) {
  const parts = String(address || '').split(',').slice(1).join(',').toLowerCase();
  const m = /(?:^|[\s,])(st|stuen|kl|kld|kælder|\d{1,2})\.?(?=\s|,|$|\.)/.exec(parts);
  if (!m) return null;
  return /^\d/.test(m[1]) ? +m[1] : /^st/.test(m[1]) ? 0 : -1;
}
export const flatFloor = (c) => (Number.isFinite(c.d?.floor) ? c.d.floor : addressFloor(c.f?.address));

// ---------- features guessed from the brochure and the floor design ----------
const NEG = /\b(ingen|ikke|uden|forbudt|ej)\b/;
// The sentences of a text that mention a word
const sentencesWith = (text, re) => String(text || '').split(/(?<=[.!?\n])\s+/).filter((s) => re.test(s.toLowerCase()));
function guessYesNo(text, re) {
  const ss = sentencesWith(text, re);
  if (!ss.length) return null;
  return ss.some((s) => !NEG.test(s.toLowerCase())) ? true : false;
}
// The text without the sentences on a shared machine, or on only room or pipes for one
const ownMachines = (text) => text.split(/(?<=[.!?\n])\s+/).filter((s) => !/plads til|mulighed for|tilslutning|forberedt|fælles|vaskeri|vaskekælder/i.test(s)).join('\n');
// What the brochure's texts and the design say about the features. { key: true | false } (unknown left out)
export function guessFeatures(c, design) {
  const d = c.d || {};
  const text = [d.otherText, d.description, d.rental].filter(Boolean).join('\n');
  const out = {};
  // Boligsiden's own flags come first; the brochure's text and the design can correct them below
  if (c.listing?.balcony === true || c.listing?.balcony === false) out.balcony = c.listing.balcony;
  if (c.listing?.lift === true || c.listing?.lift === false) out.lift = c.listing.lift;
  const bal = guessYesNo(text, /altan|balkon|terrasse|fransk altan/);
  if (bal != null) out.balcony = bal;
  if (design?.rooms?.some((r) => r.type === 'deck')) out.balcony = true;
  const lift = guessYesNo(text, /elevator/);
  if (lift != null) out.lift = lift;
  const storage = guessYesNo(text, /kælderrum|pulterrum|depotrum|loftsrum|kælderdepot/);
  if (storage != null) out.storage = storage;
  if (design?.rooms?.some((r) => r.type === 'storage' && /kælder|depot|pulter|loft/i.test(r.name))) out.storage = true;
  const yard = guessYesNo(text, /gårdhave|fælleshave|baggård|gårdanlæg|have\b/);
  if (yard != null) out.courtyard = yard;
  // machines in the flat: a dishwasher (opvaskemaskine) is not a washing machine (vaskemaskine)
  const machines = ownMachines(text);
  const washer = guessYesNo(machines, /(^|[^a-zæøå])(vaskemaskine|vaskesøjle)/);
  if (washer != null) out.washer = washer;
  const dishwasher = guessYesNo(machines, /opvaskemaskine/);
  if (dishwasher != null) out.dishwasher = dishwasher;
  // pets: "Husdyr er tilladt" / "Hund og kat er ikke tilladt"; dogs or cats allowed counts as yes
  if (d.pets) {
    const t = d.pets.toLowerCase();
    const allowed = sentencesWith(t, /tilladt|må holdes|må gerne/).some((s) => !NEG.test(s));
    const banned = sentencesWith(t, /tilladt|holdes|husdyr|hund|kat/).some((s) => /ikke tilladt|forbudt|må ikke|ikke holdes/.test(s));
    if (allowed) out.pets = true; else if (banned) out.pets = false;
  }
  return out;
}
// A feature's value and where it came from: 'you' (set on the case page), 'sheet', 'brochure' or null
export function featureOf(c, k, guessed) {
  const own = c.feat?.[k];
  if (own === true || own === false) return { v: own, from: 'you' };
  const sh = c.review?.features?.[k];
  if (sh === true || sh === false) return { v: sh, from: 'sheet' };
  if (guessed && (guessed[k] === true || guessed[k] === false)) return { v: guessed[k], from: 'brochure' };
  return { v: null, from: null };
}

// ---------- the score ----------
// ctx: { a: the case's analysis, guessed: guessFeatures(), trip: (placeId) => seconds | null,
//   sun: the floor design's main room's sunlight { name, facing, dec } (floorplan.js mainSun) }
// -> { score 0–100 | null (no rules on), broken: [labels], open: [labels], rows: [{ id, label, w, ok: true | false | null, text }] }
export function fitScore(c, rules, ctx = {}) {
  const a = ctx.a || {};
  const rows = [];
  for (const [id, rule] of Object.entries(rules || {})) {
    const w = +rule?.w || 0;
    if (!w) continue;
    const def = id.startsWith('pl-') ? { id, kind: 'trip', label: rule.label || 'Trip', place: id.slice(3), unit: 'min' } : RULES.find((r) => r.id === id);
    if (!def) continue;
    const v = rule.v ?? def.dflt;
    let ok = null, text = '';
    switch (def.kind) {
      case 'num': {
        const x = id === 'rooms' ? c.f.rooms : c.f.area;
        if (x > 0) { ok = x >= v; text = `${x} ${def.unit}`; }
        break;
      }
      case 'max': {
        const x = id === 'price' ? c.f.price : id === 'cash' ? a.cash : a.monthlyNet;
        if (x > 0) { ok = x <= v; text = `${Math.round(x).toLocaleString('en-GB')} kr`; }
        break;
      }
      case 'beats': if (a.ok) { ok = a.advantage > 0; text = ok ? 'yes' : 'no'; } break;
      case 'energy': {
        const r = energyRank(c.f.energy), want = energyRank(v);
        if (r >= 0 && want >= 0) { ok = r <= want; text = c.f.energy; }
        break;
      }
      case 'floor': { const f = flatFloor(c); if (f != null) { ok = f >= v; text = floorName(f); } break; }
      case 'liftAbove': {
        const f = flatFloor(c), lift = featureOf(c, 'lift', ctx.guessed).v;
        if (f != null && f <= v) { ok = true; text = `${floorName(f)}, no lift needed`; }
        else if (lift != null) { ok = lift; text = `${f != null ? floorName(f) + ', ' : ''}${lift ? 'lift' : 'no lift'}`; }
        break;
      }
      case 'sun': { const s = ctx.sun; if (s) { ok = s.dec >= v; text = `${s.dec} h (${s.name}, faces ${s.facing})`; } break; }
      case 'noise': { ok = noiseWithin(c, v); text = noiseSummary(c)?.day || ''; break; }
      case 'feat': { const fv = featureOf(c, def.feat, ctx.guessed); if (fv.v != null) { ok = fv.v; text = fv.v ? 'yes' : 'no'; } break; }
      case 'trip': {
        const s = ctx.trip ? ctx.trip(def.place) : null;
        if (s != null && isFinite(s)) { ok = s / 60 <= v; text = `${Math.max(1, Math.round(s / 60))} min`; }
        break;
      }
    }
    rows.push({ id, label: def.label, w, v, ok, text });
  }
  if (!rows.length) return { score: null, broken: [], open: [], rows };
  const total = rows.reduce((s, r) => s + r.w, 0);
  const got = rows.reduce((s, r) => s + r.w * (r.ok === true ? 1 : r.ok == null ? 0.5 : 0), 0);
  return {
    score: Math.round((got / total) * 100),
    broken: rows.filter((r) => r.w === 3 && r.ok === false).map((r) => r.label),
    open: rows.filter((r) => r.ok == null).map((r) => r.label),
    rows,
  };
}
export const floorName = (f) => (f === 0 ? 'ground floor' : f < 0 ? 'basement' : `${f}${['th', 'st', 'nd', 'rd'][f % 10 > 3 || Math.floor(f / 10) === 1 ? 0 : f % 10] || 'th'} floor`);
