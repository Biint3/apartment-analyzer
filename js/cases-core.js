// Analysis cases: one per sales brochure (salgsopstilling). Pure functions, no DOM.
import { project, checks } from './engine.js';
import { POSTCODE_AREAS } from './postcodes.js';
import { enText } from './danish.js';
import { listingFlag } from './listing.js';
import { noiseFlag } from './noise.js';

// Centre of a Copenhagen-area postcode (DAGI areas), used to place a pin when the
// address can't be looked up (offline, or the lookup service is blocked).
export function postcodeArea(pc) {
  const n = parseInt(pc, 10);
  return n ? POSTCODE_AREAS.find((a) => n >= a.from && n <= a.to) || null : null;
}
export const postcodeCentre = (pc) => postcodeArea(pc)?.c || null;

// Street + house number, without floor and door ("Prøvevej 12, 3. th." -> "Prøvevej 12").
export const streetPart = (address) => String(address || '').split(',')[0].trim();

// ---------- address lookup (OpenStreetMap Nominatim) ----------
// DAWA, the Danish address service, closed on 1 October 2026. OpenStreetMap holds Denmark's addresses
// down to the house number, and Nominatim searches them without a key (at most one request a second).
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
// "Prøvevej 12, 1. tv." → { street: 'Prøvevej', number: '12' }; "Testgade 3B" → number '3B'
export function splitStreet(address) {
  const m = streetPart(address).match(/^(.*\D)\s+(\d+\s?[A-Za-zÆØÅæøå]?)$/);
  return m ? { street: m[1].trim(), number: m[2].replace(/\s/g, '') } : null;
}
// The lookups to try, most exact first: the structured search, then the address as one line
export function addressSearchUrls(f) {
  const s = splitStreet(f.address);
  if (!s) return [];
  const base = `${NOMINATIM}?format=jsonv2&addressdetails=1&limit=5&countrycodes=dk`;
  return [
    // no city: OpenStreetMap often names the municipality (København) where the brochure has the district
    `${base}&street=${encodeURIComponent(`${s.number} ${s.street}`)}${f.postcode ? `&postalcode=${encodeURIComponent(f.postcode)}` : ''}`,
    `${base}&q=${encodeURIComponent(`${s.street} ${s.number}, ${f.postcode || ''} ${f.city || ''}`.trim())}`,
  ];
}
// compared without case, accents, spaces and punctuation ("Eksempel Alle" = "Eksempel Allé")
const normStreet = (x) => String(x || '').toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
// The result for exactly this address (house number, street and postcode all matching), or null:
// a near miss would put the pin on the wrong building, so the postcode centre is better
export function pickAddress(results, f) {
  const s = splitStreet(f.address);
  if (!s || !Array.isArray(results)) return null;
  for (const r of results) {
    const a = r?.address || {};
    const lat = +r?.lat, lng = +r?.lon;
    if (!isFinite(lat) || !isFinite(lng)) continue;
    if (normStreet(a.house_number) !== normStreet(s.number)) continue;
    if (normStreet(a.road) !== normStreet(s.street)) continue;
    if (f.postcode && String(a.postcode || '').replace(/\s/g, '') !== String(f.postcode)) continue;
    return { lat, lng, source: 'address' };
  }
  return null;
}

let seq = 0;
export const newId = () => Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);

const LAWYER = /advokat|berigtigelse|købers rådgiv/i;
const DEED = /tinglysning.*skøde|skøde.*tinglysning|skødeafgift/i;
const PRICE = /kontantpris|udbetaling|købesum/i;
const TAX = /ejendomsværdiskat|grundskyld|ejendomsskat|boligskat/i;
const LOAN = /lån|ydelse|afdrag|rente|kassekredit/i;
const COMMON = /fællesudgift|fællesbidrag|ejerforening|bidrag til e\/?f|grundejerforening/i;

// A new case from a parsed brochure (or an empty one when d is omitted).
export function caseFromBrochure(d = {}, fileName = '') {
  const upcoming = (d.upcoming || []).reduce((s, u) => s + (u.amount || 0), 0);
  return {
    id: newId(),
    created: new Date().toISOString(),
    file: fileName,
    status: 'new',
    notes: '',
    loc: null, // { lat, lng, source: 'address' | 'postcode' | 'manual' }
    // fields the user can edit; the analysis reads only these
    f: {
      address: d.address || '',
      postcode: d.postcode || '',
      city: d.city || '',
      price: d.price ?? null,
      ejerudgiftYear: d.ejerudgiftTotal ?? (d.ejerudgiftMonthly ? d.ejerudgiftMonthly * 12 : null),
      heatingYear: d.heatingYear ?? null,
      waterYear: d.waterYear ?? null,
      area: d.areaBBR ?? d.areaTinglyst ?? null,
      rooms: d.rooms ?? null,
      built: d.built ?? null,
      energy: d.energy || '',
      valuation: d.propertyValue ?? null,
      debtOutside: d.debtOutside?.total ?? null,
      upfrontExtra: upcoming || 0, // announced levies, paid in cash at or soon after purchase
      pledgeReuse: d.pledgeReuse ?? null, // seller's mortgage principal for the deed-tax reduction; null = not stated
      // the flat's share of a joint loan the association has decided on, repaid through the ejerudgift
      plannedLoan: (d.plannedLoans || []).reduce((s, l) => s + (l.amount || 0), 0) || 0,
      rent: null, // monthly rent for a comparable flat; null = the model's rent
    },
    links: [], // the listing on the agent's site, Boligsiden and so on: [{ url }]
    d, // everything the parser found, kept for reference
  };
}

// ---------- listing links ----------
// A pasted address as a safe http(s) link ("edc.dk/sag/123" becomes https://edc.dk/sag/123), or null
export function normUrl(t) {
  let s = String(t || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || !/\.[a-z]{2,}$/i.test(u.hostname)) return null;
    return u.href;
  } catch { return null; }
}
export const linkLabel = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
// A web search for the flat's listing: the brochures name the agent but not the listing's address
export function listingSearchUrl(c) {
  const q = [c.f.address, c.f.postcode, c.d?.agency, 'til salg'].filter(Boolean).join(' ');
  return 'https://www.google.com/search?q=' + encodeURIComponent(q);
}

// ---------- the highest price that still beats renting ----------
// Advantage after `year` years as a function of the price, everything else the flat's own; found by
// bisection between 30 % and 200 % of the asking price. { price } or, when the advantage keeps its sign
// over the whole range, { above } (buying wins even at twice the price) or { below } (never wins).
export function maxPrice(c, model, year, opts = {}, adjust = (q) => q) {
  const f = c.f;
  if (!(f.price > 0)) return null;
  const adv = (price) => {
    // the same flat, so the same value: only what you pay changes
    const r = project(adjust({ ...caseInputs({ ...c, f: { ...f, price } }, model, opts), marketValue: f.price }));
    return r.years[Math.min(year, r.years.length) - 1].rvb.advantage;
  };
  let lo = f.price * 0.3, hi = f.price * 2;
  const aLo = adv(lo), aHi = adv(hi);
  if (aLo <= 0 && aHi <= 0) return { below: lo };
  if (aLo > 0 && aHi > 0) return { above: hi };
  const up = aHi > aLo; // the advantage can rise with the price when growth beats the cost of the loan
  if (up) return { above: hi }; // then there is no ceiling in this range
  for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (adv(mid) > 0) lo = mid; else hi = mid; }
  return { price: Math.floor(lo / 5000) * 5000 };
}

// Model inputs for a case: the user's model with the flat's own price and costs.
// opts.rentPerM2: scale the model's rent to each flat's size (a flat's own rent still wins)
export function caseInputs(c, model, opts = {}) {
  const f = c.f, d = c.d || {};
  const q = { ...model };
  if (f.price > 0) q.price = f.price;
  if (f.ejerudgiftYear > 0) {
    q.ejerudgift = f.ejerudgiftYear / 12;
    // the tax part (from the brochure's items) grows with the property price
    const taxes = ejerudgiftSplit(d.ejerudgift).taxes;
    q.propertyTaxes = taxes > 0 ? Math.min(taxes, f.ejerudgiftYear) / 12 : Math.min(model.propertyTaxes || 0, q.ejerudgift);
  }
  // blank (null) uses the model; 0 means paid through the association's fællesudgifter
  if (f.heatingYear >= 0 && f.heatingYear !== null) q.heating = f.heatingYear / 12;
  if (f.waterYear >= 0 && f.waterYear !== null) q.water = f.waterYear / 12;
  if (f.rent > 0) q.rent = f.rent;
  else if (opts.rentPerM2 > 0 && f.area > 0) q.rent = Math.round((opts.rentPerM2 * f.area) / 50) * 50;
  // keep the same cash in, but never below the legal 5 % down payment
  q.downPayment = Math.max(model.downPayment, Math.ceil((0.05 * q.price) / 5000) * 5000);
  // the brochure's "Kontantbehov ved køb" items other than the price, the deed tax and
  // the buyer's lawyer (the model already prices those), e.g. ejerskiftegebyr
  const items = d.kontantbehov || [];
  const lawyer = items.filter((i) => LAWYER.test(i.label)).reduce((s, i) => s + i.amount, 0);
  if (lawyer > 0) q.lawyerFee = lawyer;
  const extra = items.filter((i) => !PRICE.test(i.label) && !DEED.test(i.label) && !LAWYER.test(i.label))
    .reduce((s, i) => s + i.amount, 0);
  q.otherCosts = (model.otherCosts || 0) + extra;
  // renovation after buying, paid in cash: the flat's own figure, else the floor design's budget (its middle)
  const reno = f.renovation != null && f.renovation >= 0 ? f.renovation : opts.renovation > 0 ? opts.renovation : 0;
  q.oneOffDebt = (model.oneOffDebt || 0) + (f.upfrontExtra || 0) + reno;
  q.renovation = reno;
  q.pledgeReuse = f.pledgeReuse > 0 ? f.pledgeReuse : 0; // the seller's, never another flat's
  q.marketValue = opts.marketValue > 0 ? opts.marketValue : 0; // a bid: the flat's value apart from the price paid
  // a decided association loan raises the ejerudgift from the start
  if (f.plannedLoan > 0) q.ejerudgift = (q.ejerudgift || 0) + plannedLoanYear(f.plannedLoan) / 12;
  return q;
}

// An association loan decided on but not yet in the ejerudgift: what the flat pays on its share a year.
// Associations borrow over 20-30 years; 30 years at 4.5 % is a middle guess until the loan offer is known.
export const PLANNED_LOAN = Object.freeze({ rate: 0.045, years: 30 });
export const plannedLoanYear = (amount, { rate, years } = PLANNED_LOAN) =>
  amount > 0 ? (rate === 0 ? amount / years : (amount * rate) / (1 - (1 + rate) ** -years)) : 0;

// Split the first-year ejerudgift into taxes, the association's running costs, its loans and the rest.
export function ejerudgiftSplit(items) {
  const out = { taxes: 0, common: 0, loans: 0, other: 0 };
  for (const i of items || []) {
    const k = TAX.test(i.label) ? 'taxes' : LOAN.test(i.label) ? 'loans' : COMMON.test(i.label) ? 'common' : 'other';
    out[k] += i.amount || 0;
  }
  return out;
}

export function caseFlags(c, a) {
  const f = c.f, d = c.d || {};
  const out = [];
  const kr = (n) => Math.round(n).toLocaleString('en-GB') + ' kr';
  if (!(f.price > 0)) out.push(['serious', 'No cash price: enter it to analyse this flat.']);
  if (d.debtOutside?.pending) out.push(['serious', 'The association\'s debt outside the purchase price is not stated yet (awaiting the administrator). Ask for it before bidding.']);
  if (f.pledgeReuse > 0 && a?.res) out.push(['info', `The seller's mortgages (${kr(f.pledgeReuse)} principal) become afgiftspantebreve at the sale and cut your mortgage deed tax by ${kr(a.res.financing.pledgeSaved)}. Included in the costs.`]);
  else if (f.pledgeReuse == null) out.push(['info', 'The seller\'s mortgages for the deed-tax reduction aren\'t stated. If the seller has loans on the flat, you pay the 1.25 % mortgage deed tax only on loans above their principal: check the tingbog and enter it under “Seller\'s mortgages you can reuse”.']);
  if (f.plannedLoan > 0) out.push([f.plannedLoan > 0.04 * (f.price || Infinity) ? 'serious' : 'warning', `The association has decided on a joint loan; this flat's share is ${kr(f.plannedLoan)}. It is not in the ejerudgift yet: at ${PLANNED_LOAN.years} years and ${(PLANNED_LOAN.rate * 100).toFixed(1)} % it adds about ${kr(plannedLoanYear(f.plannedLoan) / 12)} a month, which the analysis includes. Ask for the loan's terms, and whether you can pay your share in cash instead.`]);
  if (d.debtOutside?.paidBySeller > 0) out.push(['info', `The seller pays off the flat's share of the association's loans (${kr(d.debtOutside.paidBySeller)}) at the sale, so it is not added to the price. Make sure the purchase agreement says so.`]);
  if (f.debtOutside > 0) out.push([f.debtOutside > 0.04 * (f.price || Infinity) ? 'warning' : 'info', `The flat's share of the association's loans is ${kr(f.debtOutside)} on top of the price. It is paid through the ejerudgift; the effective price is ${kr((f.price || 0) + f.debtOutside)}.`]);
  for (const u of d.upcoming || []) out.push(['warning', `Announced cost: ${enText(u.text)}`]);
  if (d.kassekredit) out.push(['info', 'The association has a kassekredit (overdraft). Ask how much is drawn and what it finances.']);
  for (const p of d.pending || []) out.push(['warning', `Not yet answered in the brochure: “${enText(p)}”.`]);
  if (d.ejerudgiftEstimated) out.push(['warning', 'Some ejerudgift items are estimates (anslået).']);
  if (d.heatingEstimated) out.push(['info', 'The heating cost is an estimate, not the seller\'s actual consumption.']);
  if (f.heatingYear === 0 && d.heatingIncluded) out.push(['info', 'Heating is paid through the association\'s fællesudgifter, so it is counted in the ejerudgift and set to 0 here.']);
  else if (f.heatingYear == null) out.push(['info', `The brochure gives no heating cost; using the model's${a ? ' ' + kr(a.inputs.heating * 12) : ''} a year. Enter it under “Heating a year”.`]);
  if (f.waterYear === 0 && d.water === 'included') out.push(['info', 'Water is paid through the association\'s fællesudgifter, so it is counted in the ejerudgift and set to 0 here.']);
  else if (f.waterYear === 0 && d.water === 'not stated') out.push(['info', 'The brochure gives no water cost and no meter of its own, which in a block of flats usually means water is in the fællesudgifter. Set to 0; ask the broker, and enter the amount under “Water a year” if the flat pays it separately.']);
  else if (f.waterYear == null) out.push(['info', `The brochure gives no water cost; using the model's${a ? ' ' + kr(a.inputs.water * 12) : ''} a year. Enter it under “Water a year”, or 0 if it is in the fællesudgifter.`]);
  if (d.preliminaryTaxes) out.push(['info', 'Property taxes are based on preliminary valuations and may be adjusted later.']);
  if (/^[E-G]/i.test(f.energy || '')) out.push(['warning', `Energy label ${f.energy}: expect higher heating costs and possible upgrade levies.`]);
  if (d.stdNotAttainable) out.push(['info', 'The broker notes the standard financing may not be attainable.']);
  if (d.rental && /godkend|tilladelse|ikke tilladt|forbudt|ikke[^.]{0,30}udlej/i.test(d.rental)) {
    const room = a?.inputs?.countExtraIncome && a.inputs.roomRental > 0 && /værelse/i.test(d.rental);
    out.push([room ? 'warning' : 'info', `Renting out is restricted: ${enText(d.rental)}${room ? ` Your model counts ${kr(a.inputs.roomRental)} a month from renting a room; check it is allowed here.` : ''}`]);
  }
  if (d.preservation && d.preservation <= 4) out.push(['info', `Listed as worth preserving (bevaringsværdi ${d.preservation}): facade, windows and roof changes may need approval.`]);
  if (a && f.valuation > 0 && f.price / f.valuation > 1.6) out.push(['info', `The price is ${(f.price / f.valuation).toFixed(2)}× the public property valuation.`]);
  const lf = listingFlag(c);
  if (lf) out.push(lf);
  const nf = noiseFlag(c);
  if (nf) out.push(nf);
  if (a && a.advantage < 0) out.push(['warning', `On your model assumptions, renting comes out ${kr(-a.advantage)} ahead after ${a.atYear} years.`]);
  if (a) {
    // the model's own warnings, for this flat's numbers (e.g. a 0 % bank loan covering the gap above your down payment)
    for (const [lvl, t] of checks(a.inputs)) if (lvl !== 'info' || /buying beats renting only if/.test(t)) out.push([lvl, 'Model: ' + t]);
  }
  return out;
}

// Everything the case views show. model = the current model inputs. The comparison is at the
// model's "Sell at the end of year" (capped at "Years to project") unless `year` is given.
export function analyzeCase(c, model, year, opts = {}) {
  const f = c.f;
  if (!(f.price > 0)) return { ok: false, flags: caseFlags(c, null) };
  const q = caseInputs(c, model, opts);
  const res = project(q);
  const H = Math.min(year ?? res.saleYear, res.years.length);
  const y1 = res.years[0];
  const a = {
    ok: true,
    inputs: q,
    res,
    atYear: H,
    cash: res.financing.upfront,
    transaction: res.financing.transactionCosts,
    loans: res.financing.totalMortgage + res.financing.bankLoan,
    monthlyGross: y1.cashOut / 12,
    monthlyNet: (y1.cashOut - y1.deduction) / 12,
    monthlyLost: y1.lostCost / 12, // interest after deduction + ejerudgift: the part that isn't saving
    perM2: f.area > 0 ? f.price / f.area : null,
    effectivePrice: f.price + (f.debtOutside || 0) + (f.plannedLoan || 0),
    plannedLoanMonthly: plannedLoanYear(f.plannedLoan) / 12,
    priceToValuation: f.valuation > 0 ? f.price / f.valuation : null,
    ejerudgiftMonthly: (f.ejerudgiftYear || 0) / 12, // as in the brochure, without a planned loan
    split: ejerudgiftSplit(c.d?.ejerudgift),
    advantage: res.years[H - 1].rvb.advantage,
    breakEven: res.breakEven,
    irr: res.sale.irr,
    saleYear: res.saleYear,
  };
  a.flags = caseFlags(c, a);
  return a;
}

// ---------- bids below the asking price ----------
// Bids to compare: the asking price and 2.5, 5, 7.5 and 10 % below it, in whole 5,000s (bids are
// usually round), plus your own bid if it isn't one of them. Sorted from the asking price down.
export const BID_STEPS = [0, 0.025, 0.05, 0.075, 0.1];
export function bidPrices(asking, own) {
  if (!(asking > 0)) return [];
  const r5 = (x) => Math.round(x / 5000) * 5000;
  const list = BID_STEPS.map((d, i) => (i === 0 ? asking : r5(asking * (1 - d))));
  if (own > 0 && !list.includes(own)) list.push(own);
  return [...new Set(list)].sort((a, b) => b - a);
}
// The bid table's columns: the asking price and the steps below it, plus named prices (your bid, the
// information sheet's first bid and its most), each price once with all its names, highest first.
// A named price above 1.2× the asking price is left out as a typing slip.
export function bidColumns(asking, named = []) {
  const cols = bidPrices(asking).map((price) => ({ price, tags: [] }));
  for (const { price, tag } of named) {
    if (!(price > 0) || price > asking * 1.2) continue;
    const p = Math.round(price);
    let col = cols.find((x) => x.price === p);
    if (!col) cols.push((col = { price: p, tags: [] }));
    col.tags.push(tag);
  }
  return cols.sort((a, b) => b.price - a.price);
}
// What the flat is worth when you buy it, apart from the price you pay (0: the price paid).
// valueAt: 'paid' (default) the market agrees with your price, so a bid changes only the costs;
// 'comps' the value from comparable sales (the case's compValue; 0 when it has none);
// 'asking' the asking price, so a bid accepted lower is a gain on day one (optimistic)
export const BID_VALUES = ['paid', 'comps', 'asking'];
export const bidWorth = (c, valueAt) => (valueAt === 'asking' ? c.f.price : valueAt === 'comps' && c.f.compValue > 0 ? c.f.compValue : 0);
// The flat analysed at another price: the same flat, cash and outlook, only the price changed
export const analyzeBid = (c, model, year, price, opts = {}, valueAt = 'paid') =>
  analyzeCase({ ...c, f: { ...c.f, price } }, model, year, { ...opts, marketValue: bidWorth(c, valueAt) });

// Light structural check on imported JSON.
export function validCases(list) {
  return Array.isArray(list) && list.every((c) => c && typeof c.id === 'string' && c.f && typeof c.f === 'object'
    && (c.links === undefined || (Array.isArray(c.links) && c.links.every((l) => l && typeof l.url === 'string'))));
}

// ---------- places and distances ----------
// Straight-line distance in km between two { lat, lng }.
export function haversine(a, b) {
  const R = 6371.0088, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
// Identifies a pair of positions, so a stored route is redone when either end moves.
export const routeKey = (a, b) => [a.lat, a.lng, b.lat, b.lng].map((x) => x.toFixed(5)).join(',');
// Google Maps directions; mode: transit | bicycling | walking | driving
export const directionsUrl = (a, b, mode = 'transit') =>
  `https://www.google.com/maps/dir/?api=1&origin=${a.lat.toFixed(6)},${a.lng.toFixed(6)}&destination=${b.lat.toFixed(6)},${b.lng.toFixed(6)}&travelmode=${mode}`;

// ---------- public transport (Transitous, the open MOTIS journey planner) ----------
// A weekday morning commute: the next Monday–Friday after today at 08:00 Copenhagen time.
export function weekdayMorning(now = new Date(), hour = 8) {
  const d = new Date(now.getTime() + 864e5);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  const ymd = d.toISOString().slice(0, 10);
  let off = '+01:00';
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Copenhagen', timeZoneName: 'shortOffset' })
      .formatToParts(new Date(ymd + 'T12:00:00Z')).find((x) => x.type === 'timeZoneName').value;
    const m = name.match(/GMT([+-])(\d+)/);
    if (m) off = `${m[1]}${m[2].padStart(2, '0')}:00`;
  } catch { /* keep winter time */ }
  return `${ymd}T${String(hour).padStart(2, '0')}:00:00${off}`;
}
export const transitUrl = (a, b, time) =>
  `https://api.transitous.org/api/v5/plan?fromPlace=${a.lat.toFixed(6)},${a.lng.toFixed(6)}&toPlace=${b.lat.toFixed(6)},${b.lng.toFixed(6)}&time=${encodeURIComponent(time)}&arriveBy=false&numItineraries=5`;
// The quickest public transport journey in a plan response: door-to-door seconds, changes, lines.
export function parseTransit(j) {
  const its = (j?.itineraries || []).filter((it) => it && isFinite(it.duration) && (it.legs || []).some((l) => l.mode && l.mode !== 'WALK' && l.mode !== 'BIKE'));
  if (!its.length) return null;
  const it = its.reduce((a, b) => (b.duration < a.duration ? b : a));
  const ride = it.legs.filter((l) => l.mode && !['WALK', 'BIKE', 'CAR'].includes(l.mode));
  const lines = ride.map((l) => String(l.routeShortName || l.displayName || l.mode).trim()).filter(Boolean);
  const walk = it.legs.filter((l) => l.mode === 'WALK').reduce((s, l) => s + (l.duration || 0), 0);
  return { s: it.duration, transfers: Number.isFinite(it.transfers) ? it.transfers : Math.max(0, ride.length - 1), lines, walk };
}
