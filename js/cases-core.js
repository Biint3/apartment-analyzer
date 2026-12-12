// Analysis cases: one per sales brochure (salgsopstilling). Pure functions, no DOM.
import { project } from './engine.js';

// Approximate centres of Copenhagen-area postcodes, [lat, lng]. Used to place a pin
// when the address can't be looked up (offline, or the lookup service is blocked).
export const POSTCODES = {
  1000: [55.6786, 12.5714], 1500: [55.6697, 12.5470], 1800: [55.6790, 12.5340], 2000: [55.6800, 12.5200],
  2100: [55.7090, 12.5770], 2150: [55.7170, 12.5960], 2200: [55.6960, 12.5480], 2300: [55.6560, 12.6000],
  2400: [55.7090, 12.5250], 2450: [55.6480, 12.5350], 2500: [55.6600, 12.5050], 2600: [55.6660, 12.4000],
  2605: [55.6480, 12.4200], 2610: [55.6810, 12.4530], 2620: [55.6570, 12.3530], 2625: [55.6380, 12.3650],
  2630: [55.6640, 12.3000], 2635: [55.6470, 12.3370], 2640: [55.6260, 12.3510], 2650: [55.6420, 12.4740],
  2660: [55.6230, 12.4200], 2665: [55.6020, 12.3600], 2670: [55.5960, 12.2900], 2680: [55.5710, 12.2350],
  2690: [55.5550, 12.2800], 2700: [55.7050, 12.4950], 2720: [55.6870, 12.4900], 2730: [55.7240, 12.4400],
  2740: [55.7230, 12.4030], 2750: [55.7310, 12.3630], 2760: [55.7470, 12.3200], 2765: [55.7480, 12.2600],
  2770: [55.6300, 12.6400], 2791: [55.5930, 12.6720], 2800: [55.7700, 12.5040], 2820: [55.7500, 12.5500],
  2830: [55.7950, 12.5100], 2840: [55.8300, 12.5000], 2850: [55.8150, 12.4650], 2860: [55.7340, 12.5100],
  2870: [55.7340, 12.5320], 2880: [55.7610, 12.4560], 2900: [55.7310, 12.5700], 2920: [55.7520, 12.5800],
  2930: [55.7700, 12.5900], 2942: [55.8170, 12.5800], 2950: [55.8540, 12.5640], 2960: [55.8840, 12.5450],
  2970: [55.8810, 12.5000], 2980: [55.9300, 12.4900], 2990: [55.9300, 12.5100],
};

export function postcodeCentre(pc) {
  const n = parseInt(pc, 10);
  if (!n) return null;
  if (POSTCODES[n]) return POSTCODES[n];
  if (n >= 1000 && n < 1500) return POSTCODES[1000]; // København K
  if (n >= 1500 && n < 1800) return POSTCODES[1500]; // København V
  if (n >= 1800 && n < 2000) return POSTCODES[1800]; // Frederiksberg C
  return null;
}

// Street + house number, without floor and door ("Prøvevej 12, 3. th." -> "Prøvevej 12").
export const streetPart = (address) => String(address || '').split(',')[0].trim();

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
      rent: null, // monthly rent for a comparable flat; null = the model's rent
    },
    d, // everything the parser found, kept for reference
  };
}

// Model inputs for a case: the user's model with the flat's own price and costs.
export function caseInputs(c, model) {
  const f = c.f, d = c.d || {};
  const q = { ...model };
  if (f.price > 0) q.price = f.price;
  if (f.ejerudgiftYear > 0) q.ejerudgift = f.ejerudgiftYear / 12;
  if (f.heatingYear > 0) q.heating = f.heatingYear / 12;
  if (f.waterYear > 0) q.water = f.waterYear / 12;
  if (f.rent > 0) q.rent = f.rent;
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
  q.oneOffDebt = (model.oneOffDebt || 0) + (f.upfrontExtra || 0);
  return q;
}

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
  if (f.debtOutside > 0) out.push([f.debtOutside > 0.04 * (f.price || Infinity) ? 'warning' : 'info', `The flat's share of the association's loans is ${kr(f.debtOutside)} on top of the price. It is paid through the ejerudgift; the effective price is ${kr((f.price || 0) + f.debtOutside)}.`]);
  for (const u of d.upcoming || []) out.push(['warning', `Announced cost: ${u.text}`]);
  if (d.kassekredit) out.push(['info', 'The association has a kassekredit (overdraft). Ask how much is drawn and what it finances.']);
  for (const p of d.pending || []) out.push(['warning', `Not yet answered in the brochure: “${p}”.`]);
  if (d.ejerudgiftEstimated) out.push(['warning', 'Some ejerudgift items are estimates (anslået).']);
  if (d.heatingEstimated) out.push(['info', 'The heating cost is an estimate, not the seller\'s actual consumption.']);
  if (d.preliminaryTaxes) out.push(['info', 'Property taxes are based on preliminary valuations and may be adjusted later.']);
  if (/^[E-G]/i.test(f.energy || '')) out.push(['warning', `Energy label ${f.energy}: expect higher heating costs and possible upgrade levies.`]);
  if (d.stdNotAttainable) out.push(['info', 'The broker notes the standard financing may not be attainable.']);
  if (d.rental && /godkend|tilladelse|ikke tilladt|forbudt|ikke udlej/i.test(d.rental)) out.push(['info', `Renting out is restricted: ${d.rental}`]);
  if (d.preservation && d.preservation <= 4) out.push(['info', `Listed as worth preserving (bevaringsværdi ${d.preservation}): facade, windows and roof changes may need approval.`]);
  if (a && f.valuation > 0 && f.price / f.valuation > 1.6) out.push(['info', `The price is ${(f.price / f.valuation).toFixed(2)}× the public property valuation.`]);
  if (a && a.advantage10 < 0) out.push(['warning', `On your model assumptions, renting comes out ${kr(-a.advantage10)} ahead after ${a.horizon} years.`]);
  return out;
}

// Everything the case views show. model = the current model inputs.
export function analyzeCase(c, model, horizon = 10) {
  const f = c.f;
  if (!(f.price > 0)) return { ok: false, flags: caseFlags(c, null) };
  const q = caseInputs(c, model);
  const res = project(q);
  const H = Math.min(horizon, res.years.length);
  const y1 = res.years[0];
  const a = {
    ok: true,
    inputs: q,
    res,
    horizon: H,
    cash: res.financing.upfront,
    transaction: res.financing.transactionCosts,
    loans: res.financing.totalMortgage + res.financing.bankLoan,
    monthlyGross: y1.cashOut / 12,
    monthlyNet: (y1.cashOut - y1.deduction) / 12,
    monthlyLost: y1.lostCost / 12, // interest after deduction + ejerudgift: the part that isn't saving
    perM2: f.area > 0 ? f.price / f.area : null,
    effectivePrice: f.price + (f.debtOutside || 0),
    priceToValuation: f.valuation > 0 ? f.price / f.valuation : null,
    ejerudgiftMonthly: (f.ejerudgiftYear || 0) / 12,
    split: ejerudgiftSplit(c.d?.ejerudgift),
    advantage10: res.years[H - 1].rvb.advantage,
    breakEven: res.breakEven,
    irr: res.sale.irr,
    saleYear: res.saleYear,
  };
  a.flags = caseFlags(c, a);
  return a;
}

// Light structural check on imported JSON.
export function validCases(list) {
  return Array.isArray(list) && list.every((c) => c && typeof c.id === 'string' && c.f && typeof c.f === 'object');
}
