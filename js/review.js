// The information sheet of a flat: a review of its documents (sales brochure, energy label, the
// association's papers) with a summary, topics (pets, renting out and Airbnb, the association…),
// a checklist and questions for the agent, and corrected fields. Claude writes it in a chat on the
// user's own subscription (the app calls no AI service): "Ask Claude" opens a new chat with a prompt,
// and the answer is pasted back, or opened from a link (#review=…). Pure functions, no DOM.
// Format, version 1: README "Information sheet".

import { BATH_TYPES, BATH_STATES, cleanBath } from './bath.js';
import { FEATURES, FEATURE_KEYS } from './fit.js';
import { listingSummary } from './listing.js';
import { noiseSummary } from './noise.js';

export const REVIEW_VERSION = 1;
export const TOPICS = [
  ['price', 'Price and costs'], ['association', 'Association and its finances'], ['building', 'Building and condition'],
  ['energy', 'Energy'], ['pets', 'Pets'], ['letting', 'Renting out and Airbnb'], ['legal', 'Legal, registrations and soil'],
  ['location', 'Location'],
];
// A topic's verdict, and a checklist item's
export const TOPIC_STATUS = { ok: 'Fine', note: 'Note', warn: 'Check', bad: 'Problem', unknown: 'Not known yet' };
export const CHECK_STATUS = { ask: 'Ask', check: 'Check yourself', ok: 'Fine', bad: 'Problem' };
export const VERDICTS = { promising: 'Promising', check: 'Worth a closer look', caution: 'Go carefully', avoid: 'Better avoided' };
// Case fields a sheet may set: their kind (kr and num are numbers, text a string)
export const REVIEW_FIELDS = {
  address: 'text', postcode: 'text', city: 'text', price: 'kr', ejerudgiftYear: 'kr', heatingYear: 'kr', waterYear: 'kr',
  area: 'num', rooms: 'num', built: 'num', energy: 'text', valuation: 'kr', debtOutside: 'kr', plannedLoan: 'kr',
  upfrontExtra: 'kr', pledgeReuse: 'kr', rent: 'kr', compValue: 'kr', renovation: 'kr',
};
const ENERGY = /^(A2020|A2015|A2010|A|B|C|D|E|F|G)$/;

const str = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
const pick = (v, allowed, dflt) => (typeof v === 'string' && v in allowed ? v : dflt);

// A valid sheet from anything (a pasted answer, a link, storage), or null. Unknown keys are dropped,
// texts are cut to size, and only known fields with values of the right kind are kept.
export function cleanReview(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== REVIEW_VERSION) return null;
  const topicIds = new Set(TOPICS.map(([k]) => k));
  const topics = (Array.isArray(raw.topics) ? raw.topics : []).slice(0, 12)
    .filter((t) => t && typeof t === 'object' && topicIds.has(t.id) && str(t.text, 1500))
    .map((t) => ({ id: t.id, status: pick(t.status, TOPIC_STATUS, 'note'), text: str(t.text, 1500) }));
  const checklist = (Array.isArray(raw.checklist) ? raw.checklist : []).slice(0, 40)
    .filter((t) => t && typeof t === 'object' && str(t.text, 300))
    .map((t) => ({ text: str(t.text, 300), status: pick(t.status, CHECK_STATUS, 'check'), note: str(t.note, 600), done: t.done === true }));
  const questions = (Array.isArray(raw.questions) ? raw.questions : []).map((q) => str(q, 300)).filter(Boolean).slice(0, 25);
  const sources = (Array.isArray(raw.sources) ? raw.sources : []).map((q) => str(q, 160)).filter(Boolean).slice(0, 10);
  const fields = {};
  const rf = raw.fields && typeof raw.fields === 'object' ? raw.fields : {};
  for (const [k, kind] of Object.entries(REVIEW_FIELDS)) {
    const v = rf[k];
    if (kind === 'text') {
      if (typeof v === 'string' && v.trim() && v.length <= 120 && (k !== 'energy' || ENERGY.test(v.trim()))) fields[k] = v.trim();
    } else if (typeof v === 'number' && isFinite(v) && v >= 0 && v < 1e9) fields[k] = v;
  }
  const bid = cleanBid(raw.bid);
  // the flat's features (balcony, lift, pets…): true or false, only the known keys
  const features = {};
  const rfe = raw.features && typeof raw.features === 'object' ? raw.features : {};
  for (const k of FEATURE_KEYS) if (rfe[k] === true || rfe[k] === false) features[k] = rfe[k];
  const bathroom = cleanBath(raw.bathroom);
  const out = {
    v: REVIEW_VERSION,
    match: { address: str(raw.match?.address, 120), caseNo: str(raw.match?.caseNo, 40) },
    by: str(raw.by, 40) || 'Claude',
    date: /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : '',
    sources,
    verdict: pick(raw.verdict, VERDICTS, ''),
    summary: str(raw.summary, 2000),
    topics, checklist, questions, fields,
    ...(bid ? { bid } : {}),
    ...(Object.keys(features).length ? { features } : {}),
    ...(bathroom ? { bathroom } : {}),
  };
  return out.summary || topics.length || checklist.length || Object.keys(fields).length || bid || out.features || bathroom ? out : null;
}

// Bidding advice: a first bid and the most to pay, in kr (0 = no advice), and the reasons
function cleanBid(b) {
  if (!b || typeof b !== 'object') return null;
  const n = (v) => (typeof v === 'number' && isFinite(v) && v > 0 && v < 1e9 ? Math.round(v) : 0);
  let open = n(b.open), max = n(b.max);
  if (open && max && open > max) [open, max] = [max, open];
  const text = str(b.text, 1500);
  return open || max || text ? { open, max, text } : null;
}

// The sheet in an answer pasted from a chat: the ```json block, or the outermost {…}.
export function parseReviewText(text) {
  const t = String(text || '');
  const block = t.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i); // an answer cut short has no closing fence
  const body = block ? block[1] : t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
  if (!body.trim()) return { error: 'No sheet found: paste the whole answer, including its ```json block.' };
  let raw;
  try { raw = JSON.parse(body); } catch { return { error: 'The sheet is not valid JSON: it may be cut short. Ask Claude to send the JSON block again.' }; }
  if (raw?.v !== REVIEW_VERSION) return { error: `This sheet is format ${raw?.v ?? 'unknown'}; this app reads format ${REVIEW_VERSION}.` };
  const review = cleanReview(raw);
  return review ? { review } : { error: 'The sheet has nothing this app can use.' };
}

// Addresses compared without case, punctuation and spaces ("1. tv." = "1 tv")
const normAddr = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9æøåäöü]/g, '');
// The flat a sheet is about: by the agent's case number, else by address
export function findCaseFor(cases, review) {
  const no = review.match.caseNo, ad = normAddr(review.match.address);
  return (no && cases.find((c) => c.d?.caseNo === no)) || (ad && cases.find((c) => normAddr(c.f.address) === ad)) || null;
}

// What the sheet would change in the case's fields
export function fieldChanges(c, review) {
  return Object.entries(review.fields)
    .filter(([k, v]) => (REVIEW_FIELDS[k] === 'text' ? String(c.f[k] ?? '') !== v : !(typeof c.f[k] === 'number' && Math.abs(c.f[k] - v) < 0.005)))
    .map(([k, v]) => ({ key: k, from: c.f[k] ?? null, to: v }));
}

// Base64url of UTF-8 text, both ways (links)
export function b64urlEncode(text) {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(s) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}
// The sheet from a "#review=…" link, or null
export function reviewFromHash(hash) {
  const m = /^#review=([A-Za-z0-9_-]{10,60000})$/.exec(hash || '');
  if (!m) return null;
  try { return cleanReview(JSON.parse(b64urlDecode(m[1]))); } catch { return null; }
}
export const reviewLink = (base, review) => `${base}#review=${b64urlEncode(JSON.stringify(review))}`;

export const CLAUDE_NEW = 'https://claude.ai/new';
// A new chat with the prompt filled in when it fits in the address, else an empty one (paste it)
export const claudeUrl = (prompt) => (prompt.length <= 6000 ? `${CLAUDE_NEW}?q=${encodeURIComponent(prompt)}` : CLAUDE_NEW);

// The prompt for a new chat: what the app knows about the flat, what to look at, and the format to answer in.
// ctx: the app's own figures for the flat, given to Claude for the bidding advice:
// { atYear, highest, highestWeak } (the highest price that beats renting, base and pessimistic)
export function reviewPrompt(c, today = new Date().toISOString().slice(0, 10), ctx = {}) {
  const d = c.d || {};
  const known = Object.fromEntries(Object.keys(REVIEW_FIELDS).filter((k) => c.f[k] != null && c.f[k] !== '').map((k) => [k, c.f[k]]));
  const noise = noiseSummary(c);
  const facts = {
    caseNo: d.caseNo, brochureDate: d.date, agency: d.agency, share: d.share, securityToAssociation: d.security,
    ejerudgift: d.ejerudgift, cashAtPurchase: d.kontantbehov, heating: d.heatingType, rental: d.rental, pets: d.pets,
    plannedLoans: d.plannedLoans, announcedCosts: d.upcoming, stillAwaited: d.pending,
    listingOnBoligsiden: c.listing?.found ? { ...listingSummary(c.listing), priceHistory: c.listing.history } : undefined,
    roadNoiseOutside: noise ? `${noise.day} over the day (Lden), ${noise.night} at night, at the loudest side; Miljøstyrelsen's map of 2022` : undefined,
  };
  const clean = Object.fromEntries(Object.entries(facts).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));
  const example = {
    v: 1, match: { address: c.f.address || '', caseNo: d.caseNo || '' }, by: 'Claude', date: today,
    sources: ['Salgsopstilling dd.mm.yyyy'], verdict: 'check', summary: '…',
    topics: TOPICS.map(([id]) => ({ id, status: 'note', text: '…' })).slice(0, 2),
    checklist: [{ text: '…', status: 'ask', note: '…' }], questions: ['…'], fields: { energy: 'C' },
    bid: { open: 0, max: 0, text: '…' },
    features: { balcony: true, lift: false },
    bathroom: { type: 'shower', state: 'good', m2: 3.5, note: '…' },
  };
  const model = ctx.highest > 0 ? `\nMy model's highest price at which buying still beats renting after ${ctx.atYear} years: ${Math.round(ctx.highest)} kr${ctx.highestWeak > 0 ? ` (${Math.round(ctx.highestWeak)} kr under a pessimistic outlook)` : ''}.` : '';
  return `I'm considering buying this Danish ejerlejlighed (owner-occupied flat). I'll attach its sales brochure (salgsopstilling) and any other papers I have (energy label, the association's vedtægter, husorden, accounts, budget, minutes). Please review them as a careful buyer's adviser and fill in my apartment analyzer's information sheet.

What my app already read from the brochure:
${JSON.stringify({ fields: known, brochure: clean })}${model}

Please:
1. Check those fields against the documents and correct any that are wrong. "ejerudgiftYear" is the first year's total; "plannedLoan" is this flat's share of a joint loan the association has decided on but not yet added to the ejerudgift; "energy" is the label letter; "compValue" is what recent sales of comparable flats nearby say this one is worth, if you can tell. Leave out fields you can't confirm.
2. Write a short summary, and for each topic (${TOPICS.map(([id, n]) => `${id}: ${n}`).join('; ')}) what the documents say and what it means for me. Cover in particular: whether pets are allowed (which ones, whose permission); whether I could rent it out short-term (Airbnb: the 30/70-day rules in Copenhagen, the association's own rules and fees, tax) or long-term; and any concerns about the association (loans, planned works, reserves, security, missing papers).
3. Give a checklist of things to ask or check before bidding (status "ask", "check", "ok" or "bad", each with a short note), and the questions to send the agent.
4. Advise on the bid ("bid"): a first bid ("open") and the most I should pay ("max"), in kr, and why ("text"): time on the market and price cuts if you can see them, price per m² against the area and the public valuation, the condition and coming costs you found${model ? ', and my model\'s highest price' : ''}. Use 0 for an amount you have no basis for.
5. Say which of these the flat has ("features", true or false; leave out what the documents don't say): ${FEATURES.map(([k, n]) => `${k}: ${n.toLowerCase()}`).join('; ')}. "pets" is true when a dog or a cat is allowed; "washer" when a washing machine is in the flat and comes with it (a shared laundry, or only room for one, is false); "dishwasher" when the kitchen has one: look at the list of appliances, the kitchen photos and the plan (OPV or a glass symbol).
6. Describe the bathroom ("bathroom") from the photos, the floor plan and the text: "type" (${BATH_TYPES.map(([k, n, d]) => `${k}: ${n.toLowerCase()}, ${d}`).join('; ')}), "state" (${BATH_STATES.map(([k, , d]) => `${k}: ${d}`).join('; ')}), "m2" from the plan, and a short "note" on what you saw. Leave out what you can't see.
Say where something isn't in the documents rather than guessing. Topic statuses: ok, note, warn, bad, unknown. Verdict: promising, check, caution or avoid.

Answer briefly in words, then give the sheet as ONE \`\`\`json block in exactly this format (format version 1), which I'll paste into the app:
${JSON.stringify(example, null, 1)}`;
}
