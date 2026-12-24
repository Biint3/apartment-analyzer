import { storage } from './storage.js';
import './guest.js';
import { DEFAULTS, REVIEW, project, financing, compareLoans, irrForSaleYear, sensitivity, checks, migrateInputs, breakEvenGrowth } from './engine.js';
import { RATES, rateInputs, RATE_KEYS } from './rates.js';
import { readWorkbook, inputsFromWorkbook } from './xlsx.js';
import { bus, modelLink, storageTrouble, storeText, whenIdle } from './bus.js';
import { merge3, sameData, assignInto } from './merge.js';
import { bidColumns } from './cases-core.js';
import { linePrices } from './pline.js';
import { STEPS, stepLimits, nudge } from './steps.js';
import { OUTLOOK, SCENARIO_FIELDS, SCENARIO_NAMES, scenarioNote, scenarioInputs, setScenarios, getScenarios, scenariosAreDefault, cleanScenarios, pickOutlook, outlookChanges } from './outlook.js';

{
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const kr = (n) => (n == null || !isFinite(n) ? '–' : Math.round(n).toLocaleString('en-GB') + '\u00a0kr');
const nf = (n) => (n == null || !isFinite(n) ? '–' : Math.round(n).toLocaleString('en-GB'));
const nfs = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + nf(Math.abs(n));
const krs = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + kr(Math.abs(n));
const krk = (n) => {
  const a = Math.abs(n), s = n < 0 ? '−' : n > 0 ? '+' : '';
  return a >= 995000 ? s + (a / 1e6).toFixed(2) + 'm' : a >= 1000 ? s + Math.round(a / 1000) + 'k' : s + Math.round(a);
};
const pct = (x, d = 1) => (x == null || !isFinite(x) ? '–' : (x * 100).toFixed(d) + '\u00a0%');

// ---------- inputs ----------
const PERSONAL = ['salary', 'salaryGrowth', 'otherFixed', 'groceries', 'countExtraIncome', 'roomRental', 'airbnb', 'deductionThreshold', 'surplusTo'];
// Presets leave these alone too: market rates have their own button (Update to current rates),
// and the long-run assumptions are saved as your outlook (outlook.js)
const KEEP = [...PERSONAL, ...RATE_KEYS, ...OUTLOOK];
// Your own starting values where they differ from the workbook (presets keep them, as PERSONAL),
// in the order they were added: saved inputs still on the workbook's value move over once per step
const MY_START_STEPS = [{ countExtraIncome: true, roomRental: 2500 }, { deductionThreshold: 50000 }, { surplusTo: 'buyer' }];
const MY_START = Object.assign({}, ...MY_START_STEPS);
// Inputs that come from a flat when a case is opened in the model; the cases view itself
// always uses the model's own values for these, so one flat's figures never leak into another
const CASE_KEYS = ['price', 'ejerudgift', 'propertyTaxes', 'heating', 'water', 'rent', 'lawyerFee', 'otherCosts', 'oneOffDebt', 'pledgeReuse'];
const FIELDS = [
  ['Property', true, [
    ['price', 'Purchase price', 'kr'],
    ['ejerudgift', 'Ejerudgift per month', 'kr', 'Common charges, property value tax and land tax'],
    ['propertyTaxes', 'of which property taxes', 'kr', 'Ejendomsværdiskat + grundskyld. They follow the public valuation, so this part grows with the property price, the rest at the ejerudgift growth'],
    ['heating', 'Heating per month', 'kr'],
    ['water', 'Water per month', 'kr'],
    ['repairs', 'Repairs per month', 'kr'],
    ['sellerFees', 'Selling costs when you sell', 'kr', 'Estate agent and other seller fees'],
    ['oneOffDebt', 'Association debt paid at purchase', 'kr', 'Your share of a fælleslån or a known special levy'],
  ]],
  ['Loans', true, [
    ['downPayment', 'Down payment', 'kr', 'At least 5 % of the price by law'],
    ['maxLtv', 'Realkredit loan-to-value', 'pct', 'The bank loan covers the gap between your down payment and this'],
    ['variableType', 'Variable-rate loan', 'sel', 'Realkredit flex loans, or a bank prioritetslån at CIBOR plus a margin (Danske Bolig Fri, Nordea BoligPuls, Jyske Frihed)', [['F3', 'F3 realkredit (refixes every 3 years)'], ['F5', 'F5 realkredit (refixes every 5 years)'], ['PRIO', 'Prioritetslån (bank, CIBOR + margin)']]],
    ['fixedShare', 'Share as 30-year fixed', 'pct'],
    ['interestOnlyYears', 'Interest-only period (afdragsfrihed)', 'num', '0 = repay from year 1. Realkredit allows up to 10 years; the workbook\'s “Repayments: No” is 10. Applies to the realkredit loans, with the interest-only bidragssats.', null, 'yrs'],
    ['amortization', 'Repayment profile', 'sel', 'Danish realkredit loans are usually annuities; the workbook used straight-line', [['serial', 'Straight-line (workbook)'], ['annuity', 'Annuity (level payment)']]],
    ['extraRepayment', 'Extra repayment a year', 'kr', 'Paid off the flex loan on top of the schedule'],
    ['bankYears', 'Bank loan term', 'num', '', null, 'yrs'],
    ['loanYearsVariable', 'Flex loan term', 'num', '', null, 'yrs'],
    ['loanYearsFixed', 'Fixed loan term', 'num', '', null, 'yrs'],
  ]],
  ['Long-run assumptions', true, [
    ['propertyGrowth', 'Property price growth a year', 'pct', 'Your guess for the long run; the range under the key assumptions and “How sure is the answer?” show what other values do'],
    ['rent', 'Rent for a similar flat, per month', 'kr', 'What you would pay to rent instead. A case with its own rent uses that'],
    ['rentGrowth', 'Rent increase a year', 'pct'],
    ['portfolioReturn', 'Investment return a year', 'pct', 'The renter invests the upfront cash and any monthly saving'],
    ['rateShock', 'Rate change at first refinancing', 'pct', 'Added to the variable rate from year 4 (F3), 6 (F5) or 2 (prioritetslån)'],
    ['growthEjerudgift', 'Ejerudgift growth a year', 'pct', 'The property taxes in it grow with the price instead'],
    ['growthHeating', 'Heating and renter utilities growth', 'pct'],
    ['growthWater', 'Water growth a year', 'pct'],
    ['growthRepairs', 'Repairs growth a year', 'pct'],
  ]],
  ['Interest rates', true, [
    ['rateF3', 'F3 bond rate', 'pct'],
    ['rateF5', 'F5 bond rate', 'pct'],
    ['rateFixed', '30-year fixed bond rate', 'pct'],
    ['ciborRate', 'CIBOR 3M (prioritetslån)', 'pct', 'The market rate a prioritetslån follows, reset every quarter'],
    ['prioMargin', 'Bank margin on CIBOR (prioritetslån)', 'pct', 'Negotiable: 0.5–2.25 points across banks (Forbrugerrådet Tænk). No bidragssats on top'],
    ['bankRate', 'Bank loan rate', 'pct'],
  ]],
  ['Bidragssats and bond prices', false, [
    ['bidragF3Repay', 'F3 with repayment', 'pct'],
    ['bidragF3NoRepay', 'F3 interest-only', 'pct'],
    ['bidragF5Repay', 'F5 with repayment', 'pct'],
    ['bidragF5NoRepay', 'F5 interest-only', 'pct'],
    ['bidragFixedRepay', 'Fixed with repayment', 'pct'],
    ['bidragFixedNoRepay', 'Fixed interest-only', 'pct'],
    ['bidragAdjustment', 'Bidragssats discount', 'pct'],
    ['bondPriceFixedRepay', 'Fixed bond price, with repayment', 'num'],
    ['bondPriceFixedNoRepay', 'Fixed bond price, interest-only', 'num'],
  ]],
  ['Purchase costs', false, [
    ['mortgageFeeFixed', 'Mortgage loan fee', 'kr', 'Realkredit fees, or the bank\'s fee for a prioritetslån'],
    ['mortgageFormationPct', 'Mortgage loan fee, % of loan', 'pct'],
    ['lawyerFee', 'Lawyer', 'kr'],
    ['deedFeeFixed', 'Deed registration, fixed', 'kr', '1,850 kr (2026)'],
    ['deedFeePct', 'Deed registration, % of price', 'pct', 'By law 0.6 % (2026)'],
    ['pledgeFeeFixed', 'Mortgage deed tax per loan', 'kr', 'Tinglysningsafgift på pant: 1,825 kr per pantebrev'],
    ['pledgeFeePct', 'Mortgage deed tax, % of loans', 'pct', '1.25 % since 1 January 2026 (1.45 % before)'],
    ['pledgeReuse', 'Seller\'s mortgages you can reuse', 'kr', 'The seller\'s registered pantebreve become afgiftspantebreve at the sale, and you pay the 1.25 % only on loans above their principal. The brochure lists them under “Sælgers pant til brug for tinglysningsafgiftsreduktion”'],
    ['bankFeeFixed', 'Bank loan fee', 'kr'],
    ['bankFeePct', 'Bank loan fee, % of loan', 'pct'],
    ['movingCosts', 'Moving', 'kr'],
    ['otherCosts', 'Other one-off costs', 'kr'],
  ]],
  ['Tax', false, [
    ['deductionRate1', 'Interest deduction up to threshold', 'pct', 'Municipal + church tax + 8 points. Copenhagen 2026: 32.19 % (31.39 % outside the church)'],
    ['deductionRate2', 'Interest deduction above threshold', 'pct', 'Municipal + church tax. Copenhagen 2026: 24.19 % (23.39 % outside the church)'],
    ['deductionThreshold', 'Threshold', 'num', 'Married couples can share their thresholds; unmarried partners each deduct their own interest', [['50000', '50,000 kr (one person)'], ['100000', '100,000 kr (married couple)']]],
    ['ownerGainTax', 'Tax on gain when selling your home', 'pct', 'Usually 0 % under the parcelhusregel'],
  ]],
  ['Renting instead', true, [
    ['renterUtilities', 'Renter utilities per month', 'kr'],
    ['rentDeposit', 'Deposit', 'num', 'Depositum: at most 3 months\' rent by law, usually the full 3 in Copenhagen. The landlord holds it without interest and can raise it with the rent', null, 'months'],
    ['rentPrepaid', 'Prepaid rent', 'num', 'Forudbetalt leje: at most 3 months. Also held without interest; it pays your last months when you move out', null, 'months'],
    ['depositKept', 'Share of the deposit kept when you move out', 'pct', 'What the landlord deducts for repairs and repainting (walls, ceilings, floors). There is no survey of the average; rent tribunal cases in Copenhagen show claims of 20,000–60,000 kr, often cut when the landlord\'s move-in report is missing. Counted once, when you would move out (your sale year)'],
    ['surplusTo', 'When owning costs less than renting', 'sel', 'Both households spend the same each year, so whoever pays less invests the difference', [['buyer', 'The buyer invests the difference'], ['renter', 'The renter takes it from savings (workbook)']]],
    ['portfolioTax', 'Tax on investment gains', 'pct', '42 % top share income rate; 17 % in an aktiesparekonto'],
  ]],
  ['Extra income from owning', false, [
    ['countExtraIncome', 'Count it in the results', 'bool', '', [['false', 'No'], ['true', 'Yes']]],
    ['roomRental', 'Room rental per month', 'kr'],
    ['airbnb', 'Airbnb per year', 'kr'],
  ]],
  ['Monthly budget', false, [
    ['salary', 'Net salary per month', 'kr', 'Placeholder until you enter or import yours'],
    ['salaryGrowth', 'Salary growth a year', 'pct'],
    ['otherFixed', 'Other fixed expenses', 'kr'],
    ['groceries', 'Groceries', 'kr'],
  ]],
  ['Time frame', true, [
    ['saleYear', 'Sell at the end of year', 'num', 'The headline, the IRR, net profit and the cases compare buying and renting at this year', null, 'yr'],
    ['horizon', 'Years to project', 'num', '', null, 'yrs'],
  ]],
];
const FIELD = Object.fromEntries(FIELDS.flatMap((g) => g[2]).map((f) => [f[0], f]));
// Sliders for the what-if inputs, in display units (% as percent). Figures that come from
// documents (price, fees, rates, budget) stay typed only. The box stays the exact value;
// a value outside the slider's range is kept and the slider sits at its end.
const r5k = (v) => Math.round(v / 5000) * 5000;
const SLIDERS = {
  downPayment: (p) => ({ min: Math.ceil(0.05 * p.price / 5000) * 5000, max: Math.max(r5k(0.6 * p.price), 5000), step: 5000 }),
  maxLtv: () => ({ min: 0, max: 80, step: 5 }),
  fixedShare: () => ({ min: 0, max: 100, step: 5 }),
  interestOnlyYears: () => ({ min: 0, max: 10, step: 1 }),
  rateShock: () => ({ min: -2, max: 4, step: 0.25 }),
  extraRepayment: () => ({ min: 0, max: 200000, step: 5000 }),
  propertyGrowth: () => ({ min: -3, max: 8, step: 0.25 }),
  // a fixed range (from the saved rent, never the one being dragged, or the handle runs away from the pointer)
  // half to 1.6 times your saved rent: fine enough to aim at a value; the box takes any other
  rent: (p) => { const r = state.outlook?.rent || p.rent || 9000; return { min: Math.floor((r * 0.5) / 500) * 500, max: Math.ceil((r * 1.6) / 500) * 500, step: 100 }; },
  rentGrowth: () => ({ min: 0, max: 6, step: 0.25 }),
  depositKept: () => ({ min: 0, max: 100, step: 5 }),
  portfolioReturn: () => ({ min: 0, max: 12, step: 0.25 }),
  saleYear: (p) => ({ min: 1, max: Math.max(1, Math.round(p.horizon)), step: 1 }),
  horizon: () => ({ min: 1, max: 40, step: 1 }),
};
// What a field comes to with the current inputs, shown under it ("0.6 % of the price = 18,600 kr")
const pp = (x) => +(x * 100).toFixed(3) + '\u00a0%'; // 0.4 %, 1.25 %: as typed, no padding zeros
const LIVE = {
  downPayment: (p, f) => `${pct(p.downPayment / p.price)} of the price. Cash needed at purchase: ${kr(f.upfront)}`,
  maxLtv: (p, f) => `${p.variableType === 'PRIO' ? 'Mortgage loan' : 'Realkredit'} ${kr(f.totalMortgage)}` + (f.bankLoan > 0 ? `; bank loan ${kr(f.bankLoan)} for the gap down to your down payment` : '; no bank loan needed'),
  fixedShare: (p, f) => `${kr(f.variableLoan)} flex` + (f.fixedLoan > 0 ? `, ${kr(f.fixedLoan)} fixed (incl. ${kr(f.bondDiscount)} extra bonds at price ${p.interestOnlyYears ? p.bondPriceFixedNoRepay : p.bondPriceFixedRepay})` : ''),
  extraRepayment: (p) => p.extraRepayment > 0 ? `${kr(p.extraRepayment / 12)} a month` : '',
  propertyGrowth: (p, f, r) => `Flat worth ${kr(r.years[r.saleYear - 1].value)} when you sell after ${r.saleYear} years`,
  mortgageFormationPct: (p, f) => `${pp(p.mortgageFormationPct)} of the ${kr(f.totalMortgage)} mortgage loan = ${kr(p.mortgageFormationPct * f.totalMortgage)}. Loan fees in all: ${kr(f.costs.formation)}`,
  deedFeePct: (p) => `${pp(p.deedFeePct)} of the ${kr(p.price)} price = ${kr(p.deedFeePct * p.price)}. Deed registration in all: ${kr(p.deedFeeFixed + p.deedFeePct * p.price)}`,
  pledgeFeeFixed: (p, f) => { const n = (f.totalMortgage > 0 ? 1 : 0) + (f.bankLoan > 0 ? 1 : 0); return `× ${n} pantebrev${n === 1 ? '' : 'e'} (${f.bankLoan > 0 ? 'realkredit and bank' : 'realkredit'}) = ${kr(p.pledgeFeeFixed * n)}`; },
  pledgeFeePct: (p, f) => `${pp(p.pledgeFeePct)} of ${kr(f.pledgeBase)}${f.pledgeSaved > 0 ? ` (your ${kr(f.totalMortgage + f.bankLoan)} in loans less the seller's mortgages)` : ' in loans'} = ${kr(p.pledgeFeePct * f.pledgeBase)}. Mortgage deed tax in all: ${kr(f.costs.pledge)}`,
  pledgeReuse: (p, f) => p.pledgeReuse > 0 ? `Saves ${kr(f.pledgeSaved)} of mortgage deed tax` + (p.pledgeReuse >= f.totalMortgage + f.bankLoan ? '; it covers all your loans' : '') : '',
  bankFeePct: (p, f) => f.bankLoan > 0 ? `${pp(p.bankFeePct)} of the ${kr(f.bankLoan)} bank loan = ${kr(p.bankFeePct * f.bankLoan)}. Bank fees in all: ${kr(f.costs.bankFees)}` : 'No bank loan, so no bank fees',
  otherCosts: (p, f) => `All purchase costs: ${kr(f.transactionCosts)}, ${pct(f.transactionCosts / p.price)} of the price`,
  deductionThreshold: (p, f, r) => `Year 1: ${kr(r.years[0].interest.total)} interest, ${kr(r.years[0].deduction)} back as deduction (${pct(r.years[0].deduction / Math.max(1, r.years[0].interest.total))})`,
  rentGrowth: (p, f, r) => `Rent ${kr(r.years[r.saleYear - 1].rent / 12)} a month in year ${r.saleYear}`,
  depositKept: (p, f, r) => { const d = r.years[r.saleYear - 1].deposit; return d && d.start > 0 ? `${kr(d.start)} paid when you move in; ${kr(d.held)} held by year ${r.saleYear}, of which the landlord keeps ${kr(d.kept)}` : ''; },
  portfolioReturn: (p, f, r) => { const y = r.years[r.saleYear - 1].rvb; return `After ${r.saleYear} years: the renter's investments ${kr(y.portfolio)}` + (y.buyerPortfolio > 0 ? `, the buyer's ${kr(y.buyerPortfolio)}` : '') + ' before tax'; },
  surplusTo: (p, f, r) => { const y1 = r.years[0].rvb; return y1.invest < 0 ? `Year 1: owning costs ${kr(-y1.invest / 12)} a month less than renting, so ${p.surplusTo === 'buyer' ? 'the buyer invests' : 'the renter takes out'} ${kr(-y1.invest)} that year` : `Year 1: owning costs ${kr(y1.invest / 12)} a month more than renting, so the renter invests ${kr(y1.invest)} that year`; },
  growthEjerudgift: (p, f, r) => `Ejerudgift ${kr(r.years[r.saleYear - 1].costs.ejer / 12)} a month in year ${r.saleYear}`,
};
function renderLive() {
  const p = res.params, f = res.financing;
  for (const [k, fn] of Object.entries(LIVE)) {
    const el = $('lv-' + k);
    if (!el) continue;
    let t = '';
    try { t = fn(p, f, res) || ''; } catch { t = ''; }
    el.textContent = t; el.hidden = !t;
  }
}
function syncSliders() {
  for (const [k, range] of Object.entries(SLIDERS)) {
    const el = $('sl-' + k);
    if (!el) continue;
    if (document.activeElement === el) continue; // being dragged: its range and value stay put
    const { min, max, step } = range(state.inputs);
    el.min = min; el.max = max; el.step = step;
    el.value = fieldValue(FIELD[k], state.inputs[k]);
  }
}

const SAMPLE_COMPS = [
  { date: '2025-03-01', price: 2950000, m2: 72, market: 40000 },
  { date: '2025-09-01', price: 3150000, m2: 74, market: 42500 },
  { date: '2026-05-01', price: 3300000, m2: 75, market: 44500 },
];
const fresh = () => ({
  inputs: { ...DEFAULTS, ...REVIEW, ...MY_START }, base: { ...DEFAULTS, ...MY_START }, reviewDefault: true, myStart: MY_START_STEPS.length, fromCase: null,
  comps: SAMPLE_COMPS.map((c) => ({ ...c })), sampleComps: true,
  subject: { m2: 74, market: 45000 },
  savings: { cash: 400000, monthly: 15000, months: 6, buffer: 50000 },
  sensYear: 10,
});

const KEY = 'apartment-analyzer.v1';
let state = fresh();
let seen = null; // the stored text this page last read or wrote: another tab or a sync may have stored something else since
let fromOldVersion = false, hadSaved = false;
try {
  seen = storage.getItem(KEY);
  const saved = JSON.parse(seen || 'null');
  fromOldVersion = !!(saved && saved.inputs && !saved.reviewDefault);
  hadSaved = !!(saved && saved.inputs);
  if (saved && saved.inputs) state = { ...state, ...saved, inputs: { ...DEFAULTS, ...migrateInputs(saved.inputs) }, base: { ...DEFAULTS, ...migrateInputs(saved.base) } };
  // Saved before the renter's deposit was counted: take the usual terms (REVIEW), unless on the workbook as entered
  if (saved && saved.inputs && !('rentDeposit' in saved.inputs) && saved.reviewDefault) {
    for (const k of ['rentDeposit', 'rentPrepaid', 'depositKept']) state.inputs[k] = REVIEW[k];
  }
} catch { /* storage unavailable */ }
// Earlier versions started on the workbook's values, errors included (0 % bank loan, no pledge
// tax, 0 kr repairs). Inputs still exactly on those values move to the corrected ones, once.
let movedToReview = false;
if (fromOldVersion) {
  state.reviewDefault = true;
  const keys = Object.keys(DEFAULTS).filter((k) => !PERSONAL.includes(k));
  if (keys.every((k) => state.inputs[k] === state.base[k])) { state.inputs = { ...state.inputs, ...REVIEW }; movedToReview = true; }
}
// Saved before a start value existed: move it over once, where still on the workbook's
for (let i = +state.myStart || 0; i < MY_START_STEPS.length; i++) {
  for (const [k, v] of Object.entries(MY_START_STEPS[i])) {
    if (state.inputs[k] === DEFAULTS[k]) state.inputs[k] = v;
    if (state.base[k] === DEFAULTS[k]) state.base[k] = v;
  }
}
state.myStart = MY_START_STEPS.length;
// Your outlook: the long-run assumptions as you last saved them (at first, as they stand)
if (!state.outlook) state.outlook = pickOutlook(state.fromCase ? { ...state.inputs, ...state.fromCase.before } : state.inputs);
// Pessimistic and optimistic outlooks: how far each moves from yours (outlook.js)
state.scenarios = setScenarios(state.scenarios);
// New market rates in rates.js are applied once, automatically (Undo brings the previous ones back)
let ratesUpdated = false, beforeRates = null;
if (state.ratesApplied !== RATES.date) {
  if (hadSaved) { beforeRates = JSON.stringify(state); ratesUpdated = true; }
  state.inputs = { ...state.inputs, ...rateInputs(financing(state.inputs).ltv) };
  state.ratesApplied = RATES.date;
}
const START = JSON.stringify(state);
const readStored = (text) => { try { const s = JSON.parse(text); return s?.inputs ? { ...JSON.parse(START), ...s, inputs: { ...DEFAULTS, ...migrateInputs(s.inputs) }, base: { ...DEFAULTS, ...migrateInputs(s.base) } } : null; } catch { return null; } };
// Take in what another tab or a sync has stored, next to the changes made here (merge.js)
function absorb() {
  const stored = storage.getItem(KEY);
  if (stored === null || stored === seen) return;
  const theirs = readStored(stored);
  if (!theirs) return;
  const mine = JSON.parse(JSON.stringify(state));
  const merged = merge3(readStored(seen) || JSON.parse(START), mine, theirs);
  seen = stored;
  if (sameData(merged, mine)) return;
  assignInto(state, merged);
  state.scenarios = setScenarios(state.scenarios);
  // Undo goes back to a whole earlier state, which would take the other side's changes with it
  history.length = 0; lastCommitted = JSON.stringify(state); $('undo').disabled = true;
  if (redrawing) return;
  redrawing = true;
  whenIdle(() => { redrawing = false; syncInputs(); renderStatic(); update(); });
}
let redrawing = false;
const save = () => {
  try {
    absorb();
    const text = JSON.stringify(state);
    storeText(KEY, text);
    seen = text;
    storageTrouble('the model', false);
    dispatchEvent(new Event('aa:saved'));
  } catch (e) { console.warn(e); storageTrouble('the model', true); }
};
addEventListener('storage', (e) => { if (e.key === KEY) absorb(); });
addEventListener('aa:stored', (e) => { if (e.detail === KEY) absorb(); });

const history = [];
let lastCommitted = JSON.stringify(state);
if (beforeRates) { history.push(beforeRates); $('undo').disabled = false; }
const snapshot = () => {
  const now = JSON.stringify(state);
  if (now !== lastCommitted) { history.push(lastCommitted); if (history.length > 60) history.shift(); lastCommitted = now; $('undo').disabled = false; }
};

const status = (msg) => { $('status').textContent = msg; };

// ---------- input panel ----------
const fieldValue = (f, v) => (f[2] === 'pct' ? +(v * 100).toFixed(4) : f[2] === 'bool' ? String(v) : v);
// What a typed box shows: kroner with thousands separators ("3,100,000"); everything else as fieldValue.
const boxValue = (f, v) => (f[2] === 'kr' && isFinite(v) ? Math.round(v).toLocaleString('en-GB') : fieldValue(f, v));
// Kroner as typed: "3100000", "3,100,000", "3.100.000" or "3 100 000"; a decimal comma or point with one or two digits is kept.
function parseKr(t) {
  let x = String(t).trim().replace(/[\s'\u00a0]/g, '').replace(/kr\.?$/i, '');
  const dec = x.match(/[.,](\d{1,2})$/);
  if (dec) x = x.slice(0, -dec[0].length).replace(/[.,]/g, '') + '.' + dec[1];
  else x = x.replace(/[.,]/g, '');
  return /^-?\d+(\.\d+)?$/.test(x) ? parseFloat(x) : NaN;
}
// The input panel: one tab per group, fields two to a row, explanations on request.
// (Which tab and whether explanations show are display settings, kept apart from the inputs and their undo.)
const UIKEY = 'apartment-analyzer.ui';
const ui = (() => { try { return { tab: 'Property', hints: false, ...JSON.parse(storage.getItem(UIKEY) || '{}') }; } catch { return { tab: 'Property', hints: false }; } })();
const saveUi = () => { try { storage.setItem(UIKEY, JSON.stringify(ui)); } catch { /* ignore */ } };
const TAB_NAMES = { 'Long-run assumptions': 'Long-run', 'Interest rates': 'Rates', 'Bidragssats and bond prices': 'Fees & bonds', 'Renting instead': 'Renting', 'Extra income from owning': 'Extra income', 'Growth of costs': 'Cost growth', 'Monthly budget': 'Budget' };
// The 11 tabs sit in four groups: the flat, its financing, you, and the outlook
const GROUPS = [
  ['The flat', ['Property', 'Purchase costs']],
  ['Financing', ['Loans', 'Interest rates', 'Bidragssats and bond prices']],
  ['You', ['Tax', 'Renting instead', 'Extra income from owning', 'Monthly budget']],
  ['Outlook', ['Long-run assumptions', 'Time frame']],
];
const groupOf = (title) => GROUPS.find((g) => g[1].includes(title)) || GROUPS[0];
let query = '';
function renderInputs() {
  if (!FIELDS.some(([t]) => t === ui.tab)) ui.tab = FIELDS[0][0];
  $('inputs').classList.toggle('hints', !!ui.hints);
  const cur = groupOf(ui.tab);
  $('inputs').innerHTML = `<div class="itop"><label class="vh" for="isearch">Find a field</label><input id="isearch" type="search" placeholder="Find a field, e.g. bidragssats" autocomplete="off" value="${esc(query)}">
    <div class="groups" role="group" aria-label="Input groups">${GROUPS.map(([g, tabs]) => `<button type="button" class="grp" data-group="${esc(g)}" aria-pressed="${g === cur[0]}"><b>${g}</b><small>${tabs.map((t) => TAB_NAMES[t] || t).join(' · ')}</small></button>`).join('')}</div>
    <div class="tabs" role="tablist" aria-label="Input tabs">${FIELDS.map(([title], i) => `<button type="button" role="tab" id="tab-${i}" aria-controls="tp-${i}" aria-selected="${title === ui.tab}" tabindex="${title === ui.tab ? 0 : -1}" data-tab="${title}" ${groupOf(title) === cur ? '' : 'hidden'}>${TAB_NAMES[title] || title}</button>`).join('')}</div></div>
    <div class="panelbar"><label class="hintsw"><input type="checkbox" id="showhints" ${ui.hints ? 'checked' : ''}> Show explanations</label><span class="legend"><span><i class="lsrc" aria-hidden="true"></i> from the loaded flat</span><span><i class="ldot" aria-hidden="true"></i> changed: click the dot to put it back, or <i>make default</i> to keep it</span></span><span class="mydefaults" id="mydefaults" hidden></span></div>
    <p class="nofind note" id="nofind" hidden>No field matches.</p>` +
  FIELDS.map(([title, open, fields], i) => `
    <div class="tpanel" role="tabpanel" id="tp-${i}" aria-labelledby="tab-${i}" ${title === ui.tab ? '' : 'hidden'}><div class="tphead"><h2 class="tptitle">${title}</h2><button type="button" class="btn small tabreset" data-tabdef="${i}" hidden></button><button type="button" class="btn small tabreset" data-tabreset="${i}" hidden></button></div>
    ${title === 'Interest rates' ? ratesBox() : ''}${title === 'Long-run assumptions' ? `<p class="tpnote">Guesses about the years ahead. They apply to every flat in Analysis cases and rarely need changing: save them once as your outlook, and a dot then marks any you are trying out. Presets, workbook imports and loading a flat leave them alone. <span id="outlookstate"></span></p>` : ''}
    <div class="fgrid">
    ${fields.map((f) => {
      const [k, label, type, hint, opts, unit] = f;
      const id = 'in-' + k;
      const v = boxValue(f, state.inputs[k]);
      const control = opts
        ? `<select id="${id}" data-k="${k}">${opts.map(([val, t]) => `<option value="${val}" ${String(v) === val ? 'selected' : ''}>${t}</option>`).join('')}</select>`
        : type === 'kr'
          ? `<div class="unit"><input id="${id}" data-k="${k}" type="text" inputmode="numeric" autocomplete="off" value="${v}" title="↑ ↓ change it by ${stepOf(k).toLocaleString('en-GB')} kr (with Shift, ×10)"><span>kr</span></div>`
          : `<div class="unit${(unit || '').length > 3 ? ' long' : ''}"><input id="${id}" data-k="${k}" type="number" inputmode="decimal" step="${stepOf(k)}"${limAttrs(k)} value="${v}"><span>${type === 'pct' ? '%' : unit || ''}</span></div>`;
      const slider = SLIDERS[k] ? `<input type="range" class="slider" id="sl-${k}" data-k="${k}" aria-label="${label}">` : '';
      const wide = !!opts || type === 'bool';
      return `<div class="field${slider ? ' has-slider' : ''}${wide ? ' wide' : ''}" data-f="${k}" data-s="${esc((label + ' ' + (hint || '') + ' ' + title).toLowerCase())}"><div class="fl"><label for="${id}">${label}</label><button type="button" class="reset" data-reset="${k}" tabindex="-1" aria-label="Put ${label} back"></button><button type="button" class="mkdef" data-mkdef="${k}" hidden>make default</button></div>${control}<div class="fx">${slider}${hint ? `<small>${hint}</small>` : ''}${LIVE[k] ? `<small class="live" id="lv-${k}" aria-live="off" hidden></small>` : ''}</div></div>`;
    }).join('')}
    </div></div>`).join('');
  syncSliders();
  markChanged();
  if (query) applySearch();
}
// Find a field: every tab's matching fields at once, with their tab's title; empty shows the tab again
function applySearch() {
  const q = query.trim().toLowerCase();
  const box = $('inputs');
  box.classList.toggle('searching', !!q);
  let any = false;
  document.querySelectorAll('#inputs .tpanel').forEach((p, i) => {
    if (!q) { p.hidden = FIELDS[i][0] !== ui.tab; p.querySelectorAll('.field').forEach((f) => { f.hidden = false; }); return; }
    let n = 0;
    p.querySelectorAll('.field').forEach((f) => { const on = q.split(/\s+/).every((w) => f.dataset.s.includes(w)); f.hidden = !on; if (on) n++; });
    p.hidden = !n; if (n) any = true;
  });
  $('nofind').hidden = !q || any;
}
function showGroup(g) {
  const grp = GROUPS.find((x) => x[0] === g);
  if (!grp) return;
  showTab(grp[1].includes(ui.tab) ? ui.tab : grp[1][0]);
}
// Arrow steps (steps.js); a box's own arrows use the step attribute, the keyboard goes through nudge()
const stepOf = (k) => STEPS[k] ?? (FIELD[k][2] === 'pct' ? 0.25 : FIELD[k][2] === 'kr' ? 100 : 1);
const limAttrs = (k) => { const [lo, hi] = stepLimits(k); return (isFinite(lo) ? ` min="${lo}"` : '') + (isFinite(hi) ? ` max="${hi}"` : ''); };
let nudgeTimer = 0;
$('inputs').addEventListener('keydown', (e) => {
  const el = e.target, k = el.dataset?.k, f = k && FIELD[k];
  if (!f || el.tagName !== 'INPUT' || el.type === 'range' || !['ArrowUp', 'ArrowDown'].includes(e.key) || !['kr', 'pct', 'num'].includes(f[2])) return;
  e.preventDefault();
  const v = nudge(fieldValue(f, state.inputs[k]), stepOf(k) * (e.shiftKey ? 10 : 1), e.key === 'ArrowUp' ? 1 : -1, stepLimits(k));
  el.value = boxValue(f, f[2] === 'pct' ? v / 100 : v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => { snapshot(); save(); }, 500);
});
// ---------- market rates ----------
const pc = (x, d = 2) => +(x * 100).toFixed(d) + '\u00a0%';
const currentRates = () => rateInputs(financing(state.inputs).ltv);
function ratesBox() {
  const v = RATES.values;
  return `<div class="ratesbox">
    <p><b>Market rates, ${RATES.label}:</b> F3 ${pc(v.rateF3)}, F5 ${pc(v.rateF5)}, 30-year fixed ${pc(v.rateFixed)} at price ${v.bondPriceFixedRepay}, CIBOR 3M ${pc(v.ciborRate)}; Totalkredit's bidragssats averaged for your loan-to-value.</p>
    <p><button id="applyrates" class="btn" type="button">Update to current rates</button> <span id="ratesstate" class="note"></span></p>
    <p class="note">Check today: ${RATES.links.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`).join(' · ')}</p>
  </div>`;
}
function renderRatesState() {
  const el = $('ratesstate'), btn = $('applyrates');
  if (!el) return;
  const cur = currentRates();
  const on = RATE_KEYS.every((k) => Math.abs((state.inputs[k] ?? 0) - cur[k]) < 1e-9);
  el.textContent = on ? 'Your inputs use these rates.' : 'Some of your rates differ from these.';
  btn.disabled = on;
}
function applyRates() {
  state.inputs = { ...state.inputs, ...currentRates() };
  state.ratesApplied = RATES.date;
}
function showTab(title, focus) {
  ui.tab = title; saveUi();
  if (query) { query = ''; const q = $('isearch'); if (q) q.value = ''; applySearch(); }
  const g = groupOf(title);
  document.querySelectorAll('#inputs [data-group]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.group === g[0]));
  document.querySelectorAll('#inputs [role=tab]').forEach((b) => { b.hidden = groupOf(b.dataset.tab) !== g; });
  document.querySelectorAll('#inputs [role=tab]').forEach((b) => { const on = b.dataset.tab === title; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
  document.querySelectorAll('#inputs .tpanel').forEach((p, i) => { p.hidden = FIELDS[i][0] !== title; });
}
$('inputs').addEventListener('keydown', (e) => {
  const t = e.target.closest('[role=tab]');
  if (!t || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const tabs = groupOf(t.dataset.tab)[1], i = tabs.indexOf(t.dataset.tab), n = tabs.length;
  const j = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
  showTab(tabs[j], true);
});
$('inputs').addEventListener('click', (e) => {
  const t = e.target.closest('[role=tab]');
  if (t) { showTab(t.dataset.tab); return; }
  const gb = e.target.closest('[data-group]');
  if (gb) { showGroup(gb.dataset.group); return; }
  const r = e.target.closest('[data-reset]');
  if (r) {
    const k = r.dataset.reset;
    state.inputs = { ...state.inputs, [k]: bases()[k] };
    snapshot(); save(); syncInputs(); update();
    status(`${FIELD[k][1]} is back at ${baseName(k)}. Undo brings your value back.`);
    return;
  }
  const md = e.target.closest('[data-mkdef]');
  if (md) { makeDefault([md.dataset.mkdef]); return; }
  const td = e.target.closest('[data-tabdef]');
  if (td) { const B = bases(); makeDefault(FIELDS[+td.dataset.tabdef][2].map((f) => f[0]).filter((k) => differs(state.inputs[k], B[k]))); return; }
  if (e.target.id === 'cleardefaults') {
    const n = Object.keys(myDefaults()).length;
    state.myDefaults = {};
    snapshot(); save(); markChanged();
    status(`Forgot your ${n} default${n === 1 ? '' : 's'}: those fields compare with the starting values and market rates again, and keep their current values. Undo brings the defaults back.`);
    return;
  }
  const tr = e.target.closest('[data-tabreset]');
  if (tr) {
    const [title, , fields] = FIELDS[+tr.dataset.tabreset], B = bases();
    const ks = fields.map((f) => f[0]).filter((k) => differs(state.inputs[k], B[k]));
    for (const k of ks) state.inputs[k] = B[k];
    snapshot(); save(); syncInputs(); update();
    status(`${ks.length === 1 ? FIELD[ks[0]][1] + ' is' : ks.length + ' fields in ' + (TAB_NAMES[title] || title) + ' are'} back at ${[...new Set(ks.map(baseName))].join(' and ')}. Undo brings your values back.`);
    return;
  }
  const os = e.target.closest('[data-outlook]');
  if (os) { outlookAction(os.dataset.outlook); return; }
  if (e.target.id !== 'applyrates') return;
  applyRates();
  snapshot(); save(); syncInputs(); update();
  status(`Rates updated to ${RATES.label}. Undo brings your previous rates back.`);
});

function syncInputs() {
  for (const [k, f] of Object.entries(FIELD)) {
    const el = $('in-' + k);
    if (el && document.activeElement !== el) el.value = boxValue(f, state.inputs[k]);
  }
  syncSliders();
  markChanged();
}
// What each field goes back to: market rates for the rates, your saved outlook for the long-run
// assumptions, and for the rest the starting point (workbook or defaults, with the review fixes)
const startInputs = () => ({ ...state.base, ...REVIEW });
// Values you made the default for a field (Make default): they stand in for the starting value and the
// market rate. Long-run fields are saved to your outlook instead, and a loaded flat's figures stay its own.
const myDefaults = () => state.myDefaults || {};
function bases(inputs = state.inputs) {
  const cur = rateInputs(financing(inputs).ltv), start = startInputs(), flat = state.fromCase?.values || {}, mine = myDefaults();
  // with a flat loaded, its own figures (price, rent…) are the reference for those fields
  return Object.fromEntries(Object.keys(FIELD).map((k) => [k, k in flat ? flat[k] : k in mine ? mine[k] : k in cur ? cur[k] : OUTLOOK.includes(k) ? state.outlook[k] : start[k]]));
}
// A field's value can become its default unless it is a loaded flat's own figure
const canDefault = (k) => !(state.fromCase?.values && k in state.fromCase.values);
function makeDefault(ks) {
  ks = ks.filter(canDefault);
  if (!ks.length) return;
  const out = ks.filter((k) => OUTLOOK.includes(k)), own = ks.filter((k) => !OUTLOOK.includes(k));
  if (out.length) state.outlook = { ...state.outlook, ...Object.fromEntries(out.map((k) => [k, state.inputs[k]])) };
  if (own.length) state.myDefaults = { ...myDefaults(), ...Object.fromEntries(own.map((k) => [k, state.inputs[k]])) };
  snapshot(); save(); markChanged();
  if (out.length) bus.dispatchEvent(new Event('model'));
  status(`${ks.length === 1 ? FIELD[ks[0]][1] + ' is' : ks.length + ' fields are'} now the default${out.length ? (own.length ? ' (the long-run ones saved to your outlook)' : ', saved to your outlook') : ''}: the dot no longer marks ${ks.length === 1 ? 'it' : 'them'}, and resetting comes back here. Undo takes it back.`);
}
const unitOf = (k) => (FIELD[k][2] === 'pct' ? ' %' : FIELD[k][2] === 'kr' ? ' kr' : '');
const differs = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) > 1e-9 : a !== b);
const baseName = (k) => (state.fromCase?.values && k in state.fromCase.values ? 'the flat\'s value' : k in myDefaults() ? 'your default' : RATE_KEYS.includes(k) ? 'the current market rate' : OUTLOOK.includes(k) ? 'your saved outlook' : 'the starting value');
function markChanged() {
  const B = bases();
  for (const k of Object.keys(FIELD)) {
    const row = document.querySelector(`[data-f="${k}"]`);
    if (!row) continue;
    const ch = differs(state.inputs[k], B[k]);
    row.classList.toggle('changed', ch);
    row.classList.toggle('src', !!(state.fromCase?.values && k in state.fromCase.values));
    const b = row.querySelector('.reset');
    if (b) { b.hidden = !ch; b.title = ch ? `Changed from ${baseName(k)} (${boxValue(FIELD[k], B[k])}${unitOf(k)}). Click to go back to it.` : ''; }
    const d = row.querySelector('.mkdef');
    if (d) { d.hidden = !ch || !canDefault(k); d.title = `Keep ${boxValue(FIELD[k], state.inputs[k])}${unitOf(k)} as this field's default${OUTLOOK.includes(k) ? ' (saved to your outlook)' : ''}, in place of ${baseName(k)} (${boxValue(FIELD[k], B[k])}${unitOf(k)})`; }
  }
  document.querySelectorAll('#inputs [data-tabdef]').forEach((b) => {
    const n = FIELDS[+b.dataset.tabdef][2].filter((f) => differs(state.inputs[f[0]], B[f[0]]) && canDefault(f[0])).length;
    b.hidden = !n;
    b.textContent = n === 1 ? 'Make it default' : `Make all ${n} default`;
  });
  const md = Object.keys(myDefaults()).filter((k) => FIELD[k]), mdb = $('mydefaults');
  if (mdb) { mdb.hidden = !md.length; mdb.innerHTML = md.length ? `Your defaults: ${md.length} field${md.length === 1 ? '' : 's'} <button type="button" class="btn small" id="cleardefaults" title="${esc(md.map((k) => `${FIELD[k][1]}: ${boxValue(FIELD[k], myDefaults()[k])}${unitOf(k)}`).join('; '))}">Forget them</button>` : ''; }
  document.querySelectorAll('#inputs [role=tab]').forEach((t) => {
    const g = FIELDS.find(([x]) => x === t.dataset.tab);
    t.classList.toggle('changed', !!g && g[2].some((f) => differs(state.inputs[f[0]], B[f[0]])));
  });
  document.querySelectorAll('#inputs [data-group]').forEach((b) => {
    const n = FIELDS.filter(([t]) => groupOf(t)[0] === b.dataset.group).flatMap((g) => g[2]).filter((f) => differs(state.inputs[f[0]], B[f[0]])).length;
    b.classList.toggle('changed', n > 0);
    b.title = n ? `${n} field${n === 1 ? '' : 's'} changed` : '';
  });
  document.querySelectorAll('#inputs [data-tabreset]').forEach((b) => {
    const n = FIELDS[+b.dataset.tabreset][2].filter((f) => differs(state.inputs[f[0]], B[f[0]])).length;
    b.hidden = !n;
    b.textContent = `Reset ${n === 1 ? '1 field' : `all ${n}`}`;
    b.title = `Put the changed field${n === 1 ? '' : 's'} in this tab back to ${FIELDS[+b.dataset.tabreset][0] === 'Interest rates' ? 'the current market rates and the starting values' : FIELDS[+b.dataset.tabreset][0] === 'Long-run assumptions' ? 'your saved outlook' : 'the starting values'}`;
  });
  renderOutlookState();
  const same = (o) => Object.keys(FIELD).every((k) => KEEP.includes(k) || state.inputs[k] === o[k]);
  renderRatesState();
  const fc = state.fromCase, sel = $('preset');
  let opt = sel.querySelector('option[value="case"]');
  if (fc && !opt) { opt = document.createElement('option'); opt.value = 'case'; sel.append(opt); }
  if (!fc && opt) { opt.remove(); opt = null; }
  const onCase = fc && Object.entries(fc.values).every(([k, v]) => state.inputs[k] === v);
  if (opt) opt.textContent = 'Flat: ' + fc.label + (onCase ? '' : ' (load again)');
  sel.value = onCase ? 'case' : same(state.base) ? 'asis' : same({ ...state.base, ...REVIEW }) ? 'review' : '';
}
function readField(el) {
  const k = el.dataset.k, f = FIELD[k];
  if (f[2] === 'bool') return el.value === 'true';
  if (f[3] !== undefined && f[4]) return k === 'deductionThreshold' ? +el.value : el.value;
  const n = f[2] === 'kr' ? parseKr(el.value) : parseFloat(el.value);
  if (!isFinite(n)) return undefined;
  if (f[2] === 'pct') return n / 100;
  if (k === 'horizon') return Math.min(40, Math.max(1, Math.round(n)));
  if (k === 'saleYear') return Math.max(1, Math.round(n));
  if (k === 'interestOnlyYears') return Math.max(0, Math.min(10, Math.round(n)));
  return n;
}
$('inputs').addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'isearch') { query = el.value; applySearch(); return; }
  if (!el.dataset.k) return;
  const v = readField(el);
  if (v === undefined) return;
  state.inputs[el.dataset.k] = v;
  // keep the box and the slider showing the same value, and slider ranges that depend on other inputs
  const box = $('in-' + el.dataset.k);
  if (box && box !== el) box.value = boxValue(FIELD[el.dataset.k], v);
  syncSliders();
  update();
});
$('inputs').addEventListener('focusout', (e) => {
  const k = e.target.dataset?.k;
  if (k && FIELD[k]?.[2] === 'kr' && e.target.type === 'text') e.target.value = boxValue(FIELD[k], state.inputs[k]);
});
$('inputs').addEventListener('change', (e) => {
  if (e.target.id === 'showhints') { ui.hints = e.target.checked; saveUi(); $('inputs').classList.toggle('hints', ui.hints); return; }
  snapshot(); save();
});

// ---------- toolbar ----------
$('preset').addEventListener('change', (e) => {
  const personal = Object.fromEntries(KEEP.map((k) => [k, state.inputs[k]]));
  if (e.target.value === 'case' && state.fromCase) {
    state.inputs = { ...state.inputs, ...state.fromCase.values };
    snapshot(); save(); syncInputs(); update();
    status(`Loaded ${state.fromCase.label} again.`);
    return;
  }
  if (e.target.value === 'asis') state.inputs = { ...state.base, ...personal };
  else if (e.target.value === 'review') state.inputs = { ...state.base, ...REVIEW, ...personal };
  else return;
  state.fromCase = null;
  snapshot(); save(); syncInputs(); update();
  status(e.target.value === 'review' ? 'Applied: repairs 1,200 kr/month, bank loan 7.5 %, 2026 registration fees, Copenhagen 2026 interest deduction rates.' : 'Back to the workbook values.');
});
$('undo').addEventListener('click', () => {
  const prev = history.pop();
  if (!prev) return;
  state = JSON.parse(prev);
  state.scenarios = setScenarios(state.scenarios);
  lastCommitted = prev;
  $('undo').disabled = !history.length;
  save(); syncInputs(); renderStatic(); update();
  status('Undone.');
});
$('reset').addEventListener('click', () => {
  const keepBase = state.base;
  history.push(JSON.stringify(state)); $('undo').disabled = false;
  const x = { ...startInputs(), ...state.outlook };
  state.inputs = { ...x, ...rateInputs(financing(x).ltv) };
  state.fromCase = null;
  lastCommitted = JSON.stringify(state);
  save(); syncInputs(); update();
  status('Inputs reset to ' + (JSON.stringify(keepBase) === JSON.stringify({ ...DEFAULTS, ...MY_START }) ? 'the defaults' : 'your imported workbook') + ' with the review fixes, current market rates and your saved long-run assumptions. Undo brings your changes back.');
});
$('copy').addEventListener('click', async () => {
  const text = JSON.stringify(state.inputs, null, 1);
  try { await navigator.clipboard.writeText(text); status('Inputs copied as JSON.'); }
  catch { $('pastebox').hidden = false; $('pastearea').value = text; $('pastearea').select(); status('Copying is blocked here; the inputs are selected below for you to copy.'); }
});
$('paste').addEventListener('click', () => { $('pastebox').hidden = false; $('pastearea').value = ''; $('pastearea').focus(); });
$('pastecancel').addEventListener('click', () => { $('pastebox').hidden = true; });
$('pasteok').addEventListener('click', () => {
  try {
    let obj = JSON.parse($('pastearea').value);
    const clean = {};
    obj = migrateInputs(obj);
    for (const k of Object.keys(DEFAULTS)) if (k in obj && typeof obj[k] === typeof DEFAULTS[k]) clean[k] = obj[k];
    if (!Object.keys(clean).length) throw new Error('no known inputs');
    state.inputs = { ...state.inputs, ...clean };
    snapshot(); save(); syncInputs(); update();
    $('pastebox').hidden = true;
    status(`Applied ${Object.keys(clean).length} inputs.`);
  } catch (err) { status('Could not read that: ' + err.message); }
});
$('file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  status('Reading ' + file.name + '…');
  try {
    const sheets = await readWorkbook(await file.arrayBuffer());
    const { inputs, comps, savings } = inputsFromWorkbook(sheets);
    history.push(JSON.stringify(state)); $('undo').disabled = false;
    state.base = { ...DEFAULTS, ...inputs };
    state.inputs = { ...state.base, ...REVIEW, ...state.outlook }; // the workbook's errors corrected ("Workbook as entered" shows them); your long-run assumptions kept
    state.fromCase = null;
    if (comps.length) {
      state.comps = comps; state.sampleComps = false;
      const last = comps[comps.length - 1];
      state.subject = { m2: last.m2, market: last.market || state.subject.market };
    }
    if (savings) state.savings = { ...state.savings, ...savings };
    lastCommitted = JSON.stringify(state);
    save(); renderInputs(); renderStatic(); update();
    status(`Imported ${Object.keys(inputs).length} inputs${comps.length ? `, ${comps.length} comparable sales` : ''}${savings ? ' and your savings' : ''} from ${file.name}, with the workbook's errors corrected (choose “Workbook as entered” in Preset to see its own values), keeping your long-run assumptions. Nothing leaves your browser.`);
  } catch (err) { status('Import failed: ' + err.message); }
});

// ---------- tooltip ----------
const tip = $('tip');
const showTip = (ev, html) => {
  tip.innerHTML = html; tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = ev.clientX + 14, y = ev.clientY + 14;
  if (x + w > innerWidth - 8) x = ev.clientX - w - 14;
  if (y + h > innerHeight - 8) y = ev.clientY - h - 14;
  tip.style.left = Math.max(8, x) + 'px'; tip.style.top = Math.max(8, y) + 'px';
};
const hideTip = () => { tip.hidden = true; };

// ---------- charts ----------
const NS = 'http://www.w3.org/2000/svg';
function ticks(min, max, n = 5) {
  const span = max - min || 1;
  const step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const out = [];
  const a = Math.floor(min / step + 1e-9), b = Math.ceil(max / step - 1e-9);
  for (let i = a; i <= b; i++) out.push(i === 0 ? 0 : i * step);
  return out;
}
let res = null;

function wealthNote() {
  $('wealthnote').textContent = res.params.surplusTo === 'buyer'
    ? 'Buying: sale price − remaining debt − selling costs, plus the buyer\'s investments in years when owning costs less than renting (dashed line, already included in Buy). Renting: the upfront cash plus each year owning costs more, invested. Investments at the portfolio return, after tax.'
    : 'Buying: sale price − remaining debt − selling costs. Renting: the upfront cash plus each year\'s cost difference, invested at the portfolio return (taken out in years when owning costs less), after tax.';
}
function drawWealth() {
  wealthNote();
  const svg = $('wealth');
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !res) return;
  const ys = res.years;
  const buy = ys.map((y) => y.rvb.ownerWealth), rent = ys.map((y) => y.rvb.renterWealth);
  // the buyer's own investments (after tax), already part of Buy; shown when there are any
  const inv = ys.map((y) => y.rvb.buyerPortfolioAfterTax || 0);
  const showInv = inv.some((v) => v > 0);
  const lo = Math.min(0, ...buy, ...rent), hi = Math.max(...buy, ...rent) * 1.05;
  const tk = ticks(lo, hi, 5);
  const m = { l: 52, r: W < 480 ? 64 : showInv ? 150 : 104, t: 12, b: 28 };
  const x = (i) => m.l + (ys.length === 1 ? 0 : (i / (ys.length - 1)) * (W - m.l - m.r));
  const y = (v) => m.t + (1 - (v - tk[0]) / (tk[tk.length - 1] - tk[0] || 1)) * (H - m.t - m.b);
  const path = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const xt = ys.filter((d) => d.year === 1 || d.year % (ys.length > 20 ? 5 : ys.length > 10 ? 2 : 1) === 0);
  const be = res.breakEven;
  // end labels, pushed at least 17 px apart
  const ends = [{ k: 'b', v: y(buy.at(-1)) }, { k: 'r', v: y(rent.at(-1)) }, ...(showInv ? [{ k: 'i', v: y(inv.at(-1)) }] : [])].sort((a, c) => a.v - c.v);
  for (let i = 1; i < ends.length; i++) ends[i].v = Math.max(ends[i].v, ends[i - 1].v + 17);
  const over = ends.at(-1).v - (H - m.b);
  if (over > 0) ends.forEach((e) => { e.v -= over; });
  const yl = Object.fromEntries(ends.map((e) => [e.k, e.v]));
  const yb = yl.b, yr = yl.r;
  svg.innerHTML = `
    ${tk.map((t) => `<line class="${t === 0 ? 'zero' : 'grid'}" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${krk(t).replace('+', '')}</text>`).join('')}
    ${xt.map((d) => `<text x="${x(d.year - 1)}" y="${H - 6}" text-anchor="middle">${d.year}</text>`).join('')}
    ${be && be > 1 ? `<line x1="${x(be - 1)}" x2="${x(be - 1)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--muted)" stroke-dasharray="3 4"/><text x="${x(be - 1) + 6}" y="${m.t + 12}">break-even</text>` : ''}
    <path d="${path(rent)}" fill="none" stroke="var(--rent)" stroke-width="2" stroke-linejoin="round"/>
    ${showInv ? `<path d="${path(inv)}" fill="none" stroke="var(--buy)" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/>` : ''}
    <path d="${path(buy)}" fill="none" stroke="var(--buy)" stroke-width="2" stroke-linejoin="round"/>
    <text class="lbl" x="${W - m.r + 8}" y="${yb + 4}" style="fill:var(--ink)">Buy</text>
    ${showInv ? `<text class="lbl" x="${W - m.r + 8}" y="${yl.i + 4}" style="fill:var(--ink)">${W < 480 ? 'Investm.' : 'Buyer\'s investments'}</text><circle cx="${x(ys.length - 1)}" cy="${y(inv.at(-1))}" r="4" fill="var(--bg)" stroke="var(--buy)" stroke-width="2"/>` : ''}
    <text class="lbl" x="${W - m.r + 8}" y="${yr + 4}" style="fill:var(--ink)">${W < 480 ? 'Rent' : 'Rent + invest'}</text>
    <circle cx="${x(ys.length - 1)}" cy="${y(buy.at(-1))}" r="4" fill="var(--buy)" stroke="var(--bg)" stroke-width="2"/>
    <circle cx="${x(ys.length - 1)}" cy="${y(rent.at(-1))}" r="4" fill="var(--rent)" stroke="var(--bg)" stroke-width="2"/>
    <g id="hover" style="display:none"><line id="hx" y1="${m.t}" y2="${H - m.b}" stroke="var(--muted)"/><circle id="hb" r="5" fill="var(--buy)" stroke="var(--bg)" stroke-width="2"/><circle id="hr" r="5" fill="var(--rent)" stroke="var(--bg)" stroke-width="2"/>${showInv ? '<circle id="hi" r="5" fill="var(--bg)" stroke="var(--buy)" stroke-width="2"/>' : ''}</g>
    <rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" id="hit"/>`;
  const hit = svg.querySelector('#hit'), g = svg.querySelector('#hover');
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(ys.length - 1, Math.round(((ev.clientX - r.left - m.l) / (W - m.l - m.r)) * (ys.length - 1))));
    g.style.display = '';
    svg.querySelector('#hx').setAttribute('x1', x(i)); svg.querySelector('#hx').setAttribute('x2', x(i));
    svg.querySelector('#hb').setAttribute('cx', x(i)); svg.querySelector('#hb').setAttribute('cy', y(buy[i]));
    svg.querySelector('#hr').setAttribute('cx', x(i)); svg.querySelector('#hr').setAttribute('cy', y(rent[i]));
    if (showInv) { svg.querySelector('#hi').setAttribute('cx', x(i)); svg.querySelector('#hi').setAttribute('cy', y(inv[i])); }
    showTip(ev, `<b>End of year ${i + 1}</b><br><span class="sw buy"></span> Buy ${kr(buy[i])}${showInv ? `<br><span class="sw inv"></span> of which the buyer's investments ${kr(inv[i])}` : ''}<br><span class="sw rent"></span> Rent + invest ${kr(rent[i])}<br>Buying ${buy[i] >= rent[i] ? 'ahead by' : 'behind by'} ${kr(Math.abs(buy[i] - rent[i]))}`);
  };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerleave', () => { g.style.display = 'none'; hideTip(); });
}

let irrs = [];
function drawIrr() {
  const svg = $('irrchart');
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !res) return;
  const vals = irrs.map((v) => (v == null ? 0 : v));
  const lo = Math.min(0, ...vals), hi = Math.max(0.01, ...vals) * 1.1;
  const tk = ticks(lo, hi, 4);
  const m = { l: 44, r: 8, t: 10, b: 26 };
  const n = vals.length, bw = (W - m.l - m.r) / n;
  const y = (v) => m.t + (1 - (v - tk[0]) / (tk.at(-1) - tk[0] || 1)) * (H - m.t - m.b);
  const S = res.saleYear;
  svg.innerHTML = `
    ${tk.map((t) => `<line class="${t === 0 ? 'zero' : 'grid'}" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text x="${m.l - 6}" y="${y(t) + 4}" text-anchor="end">${Math.round(t * 100)}%</text>`).join('')}
    ${vals.map((v, i) => {
      const x0 = m.l + i * bw + Math.min(2, bw * 0.15), w = Math.max(1, bw - Math.min(4, bw * 0.3));
      const top = y(Math.max(0, v)), h = Math.max(1, Math.abs(y(v) - y(0)));
      const fill = i + 1 === S ? 'var(--buy)' : 'color-mix(in srgb,var(--buy) 45%,var(--bg))';
      return `<rect x="${x0}" y="${top}" width="${w}" height="${h}" rx="${Math.min(3, w / 2)}" fill="${fill}"/>`;
    }).join('')}
    ${vals.map((_, i) => ((i + 1) === 1 || (i + 1) % (n > 20 ? 5 : n > 10 ? 2 : 1) === 0 ? `<text x="${m.l + (i + 0.5) * bw}" y="${H - 6}" text-anchor="middle">${i + 1}</text>` : '')).join('')}
    ${vals.map((_, i) => `<rect data-i="${i}" x="${m.l + i * bw}" y="0" width="${bw}" height="${H}" fill="transparent" style="cursor:pointer"/>`).join('')}`;
  svg.querySelectorAll('[data-i]').forEach((r) => {
    const i = +r.dataset.i;
    r.addEventListener('pointermove', (ev) => showTip(ev, `<b>Sell after year ${i + 1}</b><br>IRR ${pct(irrs[i])}<br>Net profit ${kr(res.years[i].sale.netProfit)}<br>Click to choose this year`));
    r.addEventListener('pointerleave', hideTip);
    r.addEventListener('click', () => { state.inputs.saleYear = i + 1; snapshot(); save(); syncInputs(); update(); });
  });
}
const roW = new ResizeObserver(() => drawWealth()); roW.observe($('wealth'));
const roI = new ResizeObserver(() => drawIrr()); roI.observe($('irrchart'));
const roS = new ResizeObserver(() => drawScenarios()); roS.observe($('advchart'));

// ---------- sections ----------
function renderHeadline() {
  const p = res.params, ys = res.years, N = ys.length;
  const at = res.saleYear, adv = ys[at - 1].rvb.advantage, be = res.breakEven; // "Sell at the end of year"
  const when = `when you sell after ${at} year${at > 1 ? 's' : ''}`;
  $('finding').textContent = adv >= 0
    ? (be === 1 ? `Buying is ahead from the first year, by ${kr(adv)} ${when}` : `Buying pulls ahead in year ${be} and leads by ${kr(adv)} ${when}`)
    : `Renting and investing is ahead by ${kr(-adv)} ${when}` +
      (be != null && be > at ? `; buying would pull ahead in year ${be}` : be == null ? ` (and for all ${N} years projected)` : '');
  const beg = breakEvenGrowth(p, at);
  $('subfinding').textContent = `Assumes ${pct(p.propertyGrowth)} a year on the flat's price and ${pct(p.portfolioReturn)} on investments.` +
    (beg != null ? ` Buying comes out ahead after ${at} years only if prices rise more than ${pct(beg)} a year.` : '') +
    ` Selling then returns ${pct(res.sale.irr)} a year on your own cash.`;
  // the pessimistic outlook's turn to renting after the sale year, said in the answer
  const pes = scenRuns?.[0]?.years.map((y) => y.rvb.advantage) || [];
  let turn = null;
  for (let i = Math.max(1, at - 1); i < pes.length; i++) if (pes[i] < 0 && pes[i - 1] >= 0) { turn = i + 1; break; }
  if (adv >= 0 && pes[at - 1] < 0) $('subfinding').textContent += ` In the pessimistic outlook renting is ahead at year ${at}.`;
  else if (adv >= 0 && turn) $('subfinding').textContent += ` In the pessimistic outlook renting wins from year ${turn}.`;
}
// the answer's chart: how far buying is ahead (default) or each side's net wealth
const UI_CHART = () => (ui.chart === 'wealth' ? 'wealth' : 'adv');
function showChart() {
  const c = UI_CHART();
  $('advbox').hidden = c !== 'adv'; $('wealthbox').hidden = c !== 'wealth'; $('spanseg').hidden = c !== 'adv';
  $('charttitle').textContent = c === 'adv' ? 'Ahead of renting, by the year you sell' : 'Net wealth if you sell or cash out at the end of each year';
  document.querySelectorAll('[data-chart]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.chart === c));
  if (c === 'adv') drawScenarios(); else drawWealth();
}
document.querySelector('#chart .h2row').addEventListener('click', (e) => {
  const sp = e.target.closest('[data-span]');
  if (sp) { ui.span = sp.dataset.span; saveUi(); drawScenarios(); return; }
  const b = e.target.closest('[data-chart]');
  if (!b) return;
  ui.chart = b.dataset.chart; saveUi(); showChart();
});

const openFigs = new Set();
$('figures').addEventListener('toggle', (e) => { const i = +e.target.dataset.i; if (e.target.open) openFigs.add(i); else openFigs.delete(i); }, true);
function renderFigures() {
  const ys = res.years, f = res.financing, y1 = ys[0], at = res.saleYear;
  const adv = ys[at - 1].rvb.advantage;
  const goneOwn = (y1.interest.total - y1.deduction + y1.costs.ejer + y1.costs.heat + y1.costs.water + y1.costs.repairs) / 12;
  const goneRent = (y1.rent + y1.renterUtil) / 12;
  const d1 = y1.rvb.invest / 12, ds = ys[at - 1].rvb.invest / 12, extra = y1.extraIncome / 12;
  // [title, value, class, one short line, the longer explanation (folded)]
  const rows = [
    [`Buying vs renting after ${at} years`, krs(adv), adv >= 0 ? 'big' : 'big neg', res.breakEven ? `Break-even in year ${res.breakEven}` : 'No break-even',
      `Your net wealth if you buy and sell after ${at} years, minus your wealth if you rent and invest the difference at ${pct(res.params.portfolioReturn)} after tax. Both sides spend the same each year; the chart shows every year.${res.years[0].deposit?.start > 0 ? ` The renter pays ${kr(res.years[0].deposit.start)} of deposit and prepaid rent at the start, which earns nothing while the landlord holds it, and gets it back on moving out less the ${kr(res.years[at - 1].deposit.kept)} the landlord keeps.` : ''}`],
    ['Cash needed at purchase', kr(f.upfront), '', `${kr(res.params.downPayment)} down + ${kr(f.transactionCosts + res.params.oneOffDebt)} costs`, ''],
    ['Paid out per month, year 1', kr(y1.cashOut / 12), '', `${kr(y1.principal.total / 12)} principal · ${kr(y1.deduction / 12)} back in tax`,
      'Interest, bidragssats, principal, ejerudgift, heating, water and repairs. The principal comes back to you as equity; the tax deduction comes back through your tax.'],
    ['Money gone per month, year 1', kr(goneOwn), '', `Renting: ${kr(goneRent)}`,
      'What owning costs you for good: interest after the deduction, ejerudgift, heating, water and repairs. The principal is left out, since it stays yours. Renting: rent and utilities.'],
    ['Owning vs renting, net per month', krs(d1), '', `Owning ${d1 >= 0 ? 'more' : 'less'} by ${kr(Math.abs(d1))} · year ${at}: ${krs(ds)}`,
      `Year 1: owning ${kr(y1.rvb.ownerNet / 12)} net (paid out ${kr(y1.cashOut / 12)} − ${kr(y1.deduction / 12)} deduction${extra ? ` − ${kr(extra)} extra income` : ''}; ${kr(y1.principal.total / 12)} of it is principal) against renting ${kr(y1.rvb.renterCost / 12)}. The difference is what one side invests each month.`],
    [`Return if you sell after ${res.saleYear} years`, pct(res.sale.irr), res.sale.irr < 0 ? 'neg' : '', `Net profit ${kr(res.sale.netProfit)} · vs ${pct(res.params.portfolioReturn)} invested`,
      'The IRR: yearly return on all the money you put in, the cash at purchase and every payment (interest, principal, ejerudgift, utilities, repairs), less the rent, deduction and extra income they save. The net profit is before what that money could have earned invested.'],
    ['Effective loan rate after tax', res.loanRate ? pct(res.loanRate.afterTax, 2) : '–', '', res.loanRate ? `${pct(res.loanRate.beforeTax, 2)} before the deduction` : 'No loans',
      res.loanRate ? `All loans over the ${at} years until you sell, as one yearly rate: interest, bidragssats, bond price, fees and mortgage deed tax, and the debt repaid at the sale.` : ''],
    ['Loans', kr(f.totalMortgage + f.bankLoan), '', `${res.params.variableType === 'PRIO' ? (f.fixedLoan > 0 ? 'Prioritetslån + fixed' : 'Prioritetslån') : 'Realkredit'} ${pct(res.rates[res.params.variableType], 2)}${f.bankLoan ? ` · bank ${pct(res.params.bankRate, 2)}` : ''}`,
      `${kr(f.totalMortgage)} ${res.params.variableType === 'PRIO' ? 'prioritetslån and realkredit' : 'realkredit'}${f.bankLoan ? `, ${kr(f.bankLoan)} bank loan` : ''}.`],
  ];
  // the outlook's range under the lead figure, and the savings plan under the cash needed
  if (scenRuns) {
    const lo = scenRuns[0].years[at - 1].rvb.advantage, hi = scenRuns[2].years[at - 1].rvb.advantage;
    const span = hi - lo || 1, pos = Math.max(0, Math.min(100, ((adv - lo) / span) * 100)), z = Math.max(0, Math.min(100, ((0 - lo) / span) * 100));
    rows[0].push(`<span class="range" title="Pessimistic ${krs(lo)} · your outlook ${krs(adv)} · optimistic ${krs(hi)}" style="--z:${z.toFixed(1)}%"><i style="left:${pos.toFixed(1)}%"></i></span><span class="rl"><span class="${lo < 0 ? 'neg' : ''}">pessimistic ${krk(lo)}</span><span>optimistic ${krk(hi)}</span></span>`);
  } else rows[0].push('');
  const sv = state.savings, have = sv.cash + sv.monthly * sv.months, gap = f.upfront - have;
  rows[1].push(`<small class="savline">Savings plan: ${kr(have)} by then · ${gap > 0 ? `<b class="neg">${kr(gap)} short</b>` : `${kr(-gap)} left${-gap < sv.buffer ? `, <b class="neg">${kr(sv.buffer + gap)} under your buffer</b>` : ''}`} <a href="#savings" data-open="savings">plan</a></small>`);
  $('figures').innerHTML = rows.map(([t, v, c, sh, long, extra], i) => `<div class="fig${i === 0 ? ' lead' : ''}"><dt>${t}</dt><dd class="${c}">${v}${i === 0 && extra ? extra : ''}<small>${sh}</small>${i === 1 && extra ? extra : ''}${long ? `<details data-i="${i}" ${openFigs.has(i) ? 'open' : ''}><summary>How it's calculated</summary><p>${long}</p></details>` : ''}</dd></div>`).join('');
}

// The checks fold into one line of short chips (problems first); the full text opens below it
const checkTitle = (msg) => { const t = String(msg).split(/[:.;](\s|$)/)[0].replace(/\s*\(.*$/, ''); return t.length > 48 ? t.slice(0, 46).replace(/\s+\S*$/, '') + '…' : t; };
function renderChecks() {
  const rank = { serious: 0, warning: 1 };
  const list = checks(state.inputs).sort((a, b) => (rank[a[0]] ?? 2) - (rank[b[0]] ?? 2));
  $('checklist').innerHTML = list.length
    ? list.map(([lvl, msg]) => `<li class="${lvl}"><b>${lvl === 'serious' ? 'Problem' : lvl === 'warning' ? 'Check' : 'Note'}</b>${esc(msg)}</li>`).join('')
    : '<li class="ok">No issues found in the inputs.</li>';
  $('ckchips').innerHTML = list.length
    ? list.map(([lvl, msg]) => `<span class="ckchip ${lvl}" title="${esc(msg)}">${esc(checkTitle(msg))}</span>`).join('')
    : '<span class="ckchip ok">No issues found</span>';
  $('checksbox').classList.toggle('none', !list.length);
}
$('checksbox').addEventListener('toggle', (e) => { ui.checksOpen = e.target.open; saveUi(); });
if (ui.checksOpen) $('checksbox').open = true;

function renderMonthly() {
  const y = res.years[0];
  const own = [
    ['c1', 'Interest after deduction', (y.interest.total - y.deduction) / 12],
    ['c2', 'Ejerudgift', y.costs.ejer / 12],
    ['c3', 'Utilities and repairs', (y.costs.heat + y.costs.water + y.costs.repairs) / 12],
    ['c4', 'Principal (kept as equity)', y.principal.total / 12],
  ];
  const rent = [['r1', 'Rent', y.rent / 12], ['r2', 'Utilities', y.renterUtil / 12]];
  const tot = (a) => a.reduce((s, x) => s + Math.max(0, x[2]), 0);
  const max = Math.max(tot(own), tot(rent));
  const bar = (name, segs) => `<div class="hrow"><div class="name">${name}<br><span style="font-weight:400">${kr(tot(segs))}</span></div><div class="track">${segs.map(([c, l, v]) => `<div class="seg ${c}" style="width:${(Math.max(0, v) / max) * 100}%" data-t="${esc(l)}: ${kr(v)}"></div>`).join('')}</div></div>`;
  const legend = (segs) => `<div class="hlegend">${segs.map(([c, l, v]) => `<span><i class="seg ${c}"></i>${l} ${kr(v)}</span>`).join('')}</div>`;
  $('monthbars').innerHTML = bar('Buy', own) + legend(own) + bar('Rent', rent) + legend(rent);
  const cols = [1, 3, 5, 10, 20].filter((n) => n <= res.years.length);
  const b = (n) => res.years[n - 1].budget;
  $('budget').innerHTML = `<thead><tr><th>Per month, kr</th>${cols.map((n) => `<th>Year ${n}</th>`).join('')}</tr></thead><tbody>
    <tr><td>Net salary</td>${cols.map((n) => `<td>${nf(b(n).salary)}</td>`).join('')}</tr>
    <tr><td>Left over when buying</td>${cols.map((n) => `<td>${nf(b(n).own.available)}</td>`).join('')}</tr>
    <tr><td>Left over when renting</td>${cols.map((n) => `<td>${nf(b(n).rent.available)}</td>`).join('')}</tr>
    <tr class="hl"><td>Buying vs renting</td>${cols.map((n) => `<td>${nfs(b(n).delta)}</td>`).join('')}</tr></tbody>`;
}
$('monthbars').addEventListener('pointermove', (e) => { const t = e.target.dataset?.t; t ? showTip(e, esc(t)) : hideTip(); });
$('monthbars').addEventListener('pointerleave', hideTip);

// ---------- bids below the price ----------
// The model at its price, a few lower bids and your own, side by side. With a flat loaded from the
// cases, the bid is that flat's (shared with its page) and its information sheet's advice is added.
function bidNamed() {
  const id = state.fromCase?.id;
  if (id) return modelLink.caseBids(id);
  return state.bid > 0 ? [{ price: state.bid, tag: 'Your bid' }] : [];
}
let bidAll = false;
function renderBids() {
  const p = state.inputs, asking = p.price, at = res.saleYear;
  if (!(asking > 0)) { $('bidwrap').innerHTML = '<p class="note">Enter a price to compare bids.</p>'; return; }
  const mode = modelLink.bidMode();
  // the value from comparable sales: the loaded flat's own, else the Comparables section's
  const fc = state.fromCase && modelLink.caseCompValue(state.fromCase.id);
  const comps = fc > 0 ? { val: fc, from: 'the flat\'s comparable sales' } : compValue() && { val: compValue().val, from: state.sampleComps ? 'the Comparables section, still with its sample sales' : 'the Comparables section' };
  const worth = mode === 'asking' ? asking : mode === 'comps' && comps ? comps.val : 0;
  const named = bidNamed(), own = named.find((x) => x.tag === 'Your bid')?.price ?? null;
  const fig = (r) => {
    const y1 = r.years[0], f = r.financing;
    return { r, cash: f.upfront, loans: f.totalMortgage + f.bankLoan, net: (y1.cashOut - y1.deduction) / 12, lost: y1.lostCost / 12,
      adv: r.years[at - 1].rvb.advantage, irr: r.sale.irr, be: r.breakEven, rate: r.loanRate?.afterTax };
  };
  const cols = bidColumns(asking, named).map(({ price, tags }) => {
    const same = price === asking && (!worth || worth === asking);
    const q = same ? p : { ...p, price, marketValue: worth };
    const b = fig(same ? res : project(q));
    return { price, tags, b, weak: project(scenarioInputs(q, 'pessimistic')).years[at - 1].rvb.advantage };
  });
  const base = cols.find((x) => x.price === asking);
  const diff = (v, ref, better, fmt = nf, eps = 0.5) => (v == null || ref == null || Math.abs(v - ref) < eps ? '' : `<small class="${(v - ref) * better > 0 ? 'up' : 'down'}">${v > ref ? '+' : '−'}${fmt(Math.abs(v - ref))}</small>`);
  const pp = (x) => (x * 100).toFixed(1) + ' pt';
  const B = base.b;
  const rows = [
    ['Below the price', (x) => (x.price === asking ? 'the price' : (x.price > asking ? `${kr(x.price - asking)} above <small>${pct((x.price - asking) / asking)}</small>` : `${kr(asking - x.price)} <small>${pct((asking - x.price) / asking)}</small>`))],
    ['Cash needed at purchase', (x) => nf(x.b.cash) + diff(x.b.cash, B.cash, -1), 'The down payment stays the same cash; the deed tax and loan fees fall with the price'],
    ['Loans', (x) => nf(x.b.loans) + diff(x.b.loans, B.loans, -1)],
    ['Month 1 after the interest deduction', (x) => nf(x.b.net) + diff(x.b.net, B.net, -1), 'Interest, bidragssats, principal, ejerudgift, heating, water and repairs, less the deduction. The ejerudgift and property taxes don\'t depend on the price'],
    ['of which interest and ejerudgift', (x) => nf(x.b.lost) + diff(x.b.lost, B.lost, -1)],
    [`Buying vs renting after ${at} years`, (x) => nfs(x.b.adv) + diff(x.b.adv, B.adv, 1)],
    ['  under the pessimistic outlook', (x) => nfs(x.weak) + diff(x.weak, base.weak, 1)],
    ['IRR', (x) => pct(x.b.irr) + diff(x.b.irr, B.irr, 1, pp, 0.0005)],
    ['Break-even year', (x) => (x.b.be ?? `>${x.b.r.years.length}`)],
    ['Effective loan rate after tax', (x) => (x.b.rate != null ? pct(x.b.rate, 2) : '–')],
  ];
  const lo = Math.floor((asking * 0.8) / 5000) * 5000;
  $('bidwrap').innerHTML = `<div class="bidset"><label for="mbid">Your bid</label><div class="unit"><input id="mbid" type="number" inputmode="decimal" step="5000" min="0" value="${own ?? ''}" placeholder="${nf(asking)}"><span>kr</span></div>
      <input id="mbidslider" class="slider" type="range" min="${lo}" max="${asking}" step="5000" value="${own && own <= asking ? own : asking}" aria-label="Your bid">
      <span class="note">${own ? `${kr(asking - own)} (${pct((asking - own) / asking)}) ${own <= asking ? 'below' : 'above'} the price` : 'Type or drag a bid to add it as a column'}${state.fromCase ? ' · kept with the flat' : ''}</span>
      <label class="sel">The flat is worth <select id="mbidvalue">${[['paid', 'what you pay'], ['comps', 'the comparable sales'], ['asking', 'the price']].map(([k, n]) => `<option value="${k}"${mode === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <p class="note">${mode === 'asking'
      ? 'The flat is worth the price in the inputs whatever you pay, so a bid accepted lower counts as a gain on day one. This is the optimistic view: a seller who accepts less is a sign the flat is worth less.'
      : mode === 'comps' && comps
        ? `The flat is worth ${kr(comps.val)} from ${comps.from} (${pct(Math.abs(asking - comps.val) / asking)} ${comps.val <= asking ? 'below' : 'above'} the price) whatever you pay, and grows from there. Paying less than that is a gain, paying more a loss, in every column.`
        : `${mode === 'comps' ? '<b>No value from comparable sales yet</b>: fill in the Comparables section below, or the flat\'s Value from comparable sales. Until then, ' : ''}The flat is worth what you pay: it grows from your price, so a lower bid changes only the costs.`}</p>
    <div class="scroll"><table class="num bidtable"><thead><tr><th></th>${cols.map((x) => `<th class="${x.tags.length ? 'own' : ''}">${x.tags.map((t) => esc(t) + '<br>').join('')}${nf(x.price)}</th>`).join('')}</tr></thead>
    <tbody>${rows.filter(([n], i) => bidAll || [0, 3, 5, 6].includes(i)).map(([n, fn, t]) => `<tr><th${t ? ` title="${esc(t)}"` : ''} class="${n.startsWith('  ') ? 'sub' : ''}">${n.trim()}</th>${cols.map((x) => `<td class="${x.tags.length ? 'own' : ''}">${fn(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p><button type="button" class="btn small flush" id="bidall" aria-expanded="${bidAll}">${bidAll ? 'Show 4 key rows' : `Show all ${rows.length} rows`}</button></p>`;
}
// The highest price at which buying still beats renting after the sale year: the same flat (its value
// stays the asking price), only what you pay changes. { price }, or { above } / { below } outside 30–200 %.
function modelMaxPrice(adjust = (q) => q) {
  const p = state.inputs, asking = p.price, at = res.saleYear;
  if (!(asking > 0)) return null;
  const adv = (price) => project(adjust({ ...p, price, marketValue: asking })).years[at - 1].rvb.advantage;
  let lo = asking * 0.3, hi = asking * 2;
  const aLo = adv(lo), aHi = adv(hi);
  if (aLo <= 0 && aHi <= 0) return { below: lo };
  if (aLo > 0 && aHi > 0) return { above: hi };
  if (aHi > aLo) return { above: hi };
  for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (adv(mid) > 0) lo = mid; else hi = mid; }
  return { price: Math.floor(lo / 5000) * 5000 };
}
function renderPriceLine() {
  const box = $('mpline'), W = Math.floor(box.clientWidth);
  const asking = state.inputs.price;
  if (!W || !(asking > 0)) { box.innerHTML = ''; return; }
  const fc = state.fromCase, marks = (fc && modelLink.caseMarks?.(fc.id)) || {};
  const own = bidNamed().find((x) => x.tag === 'Your bid')?.price;
  const cv = marks.compValue > 0 ? marks.compValue : compValue()?.val;
  box.innerHTML = linePrices({ asking, valuation: marks.valuation, compValue: cv, open: marks.open, max: marks.max, own,
    maxPrice: modelMaxPrice(), maxPriceWeak: modelMaxPrice((q) => scenarioInputs(q, 'pessimistic')) }, Math.max(280, W));
}
$('mpline').addEventListener('click', (e) => {
  const line = e.target.closest('svg.pline');
  if (!line) return;
  const rc = line.getBoundingClientRect(), { lo, hi, l, r } = Object.fromEntries(Object.entries(line.dataset).map(([k, v]) => [k, +v]));
  const v = Math.round((lo + ((e.clientX - rc.left - l) / (rc.width - l - r)) * (hi - lo)) / 5000) * 5000;
  if (v > 0) { setBid(v >= state.inputs.price ? 0 : v); renderBids(); renderPriceLine(); }
});
let bidResize = 0;
new ResizeObserver(() => { clearTimeout(bidResize); bidResize = setTimeout(() => res && renderPriceLine(), 120); }).observe($('mpline'));
// a bid changed on the flat's own page shows when you come back to the model
addEventListener('hashchange', () => { if (res && !location.hash.startsWith('#case')) { renderBids(); renderPriceLine(); } });
function setBid(v) {
  const id = state.fromCase?.id;
  if (id) modelLink.setCaseBid(id, v); else { state.bid = v > 0 ? Math.round(v) : null; save(); }
}
$('bids').addEventListener('input', (e) => {
  if (e.target.id === 'mbidslider') { const v = +e.target.value; setBid(v >= state.inputs.price ? 0 : v); renderBids(); renderPriceLine(); $('mbidslider')?.focus(); }
});
$('bids').addEventListener('click', (e) => { if (e.target.id === 'bidall') { bidAll = !bidAll; renderBids(); } });
$('bids').addEventListener('change', (e) => {
  if (e.target.id === 'mbid') { setBid(+e.target.value || 0); renderBids(); renderPriceLine(); }
  if (e.target.id === 'mbidvalue') { modelLink.setBidMode(e.target.value); renderBids(); }
});

let saleAll = false;
$('saleall').addEventListener('click', () => { saleAll = !saleAll; renderSelling(); });
function renderSelling() {
  irrs = res.years.map((_, i) => irrForSaleYear(res.years, res.financing, i + 1));
  drawIrr();
  const S = res.saleYear, N = res.years.length;
  // the years that tell the story: the first few, round ones, yours and the best IRR; the rest on request
  let best = 0; irrs.forEach((v, i) => { if ((v ?? -9) > (irrs[best] ?? -9)) best = i; });
  const keyYears = new Set([1, 2, 3, 5, 10, 15, 20, 30, N, S, best + 1].filter((y) => y <= N));
  $('saleall').hidden = keyYears.size >= N;
  $('saleall').textContent = saleAll ? `Show ${keyYears.size} key years` : `Show all ${N} years`;
  $('saleall').setAttribute('aria-expanded', saleAll);
  $('saletable').innerHTML = `<thead><tr><th>Sell after</th><th>Sale price, kr</th><th>Debt</th><th>Net proceeds</th><th>Paid so far</th><th>Net profit</th><th>Return a year</th><th>IRR</th></tr></thead><tbody>${
    res.years.filter((y) => saleAll || keyYears.has(y.year)).map((y) => [y, y.year - 1]).map(([y, i]) => `<tr class="${y.year === S ? 'hl' : ''}"><td>Year ${y.year}</td><td>${nf(y.value)}</td><td>${nf(y.debt)}</td><td>${nf(y.proceeds)}</td><td>${nf(res.financing.upfront + y.cum.cost)}</td><td>${nf(y.sale.netProfit)}</td><td>${pct(y.sale.roiPerYear)}</td><td>${pct(irrs[i])}</td></tr>`).join('')}</tbody>`;
}

const GROWTH = [-0.02, -0.01, 0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06];
const RETURNS = [0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.1];
const SHOCKS = [-0.01, 0, 0.01, 0.02, 0.03, 0.04];
function heat(id, rows, cols, grid, rowFmt, colFmt, curRow, curCol, label) {
  const max = Math.max(1, ...grid.flat().map(Math.abs));
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  $(id).innerHTML = `<thead><tr><th>${label}</th>${cols.map((c) => `<th>${colFmt(c)}</th>`).join('')}</tr></thead><tbody>${
    rows.map((r, i) => `<tr><th>${rowFmt(r)}</th>${cols.map((c, j) => {
      const v = grid[i][j], t = Math.sqrt(Math.abs(v) / max), mix = Math.round(12 + t * 88);
      const col = v >= 0 ? 'var(--buy)' : 'var(--rent)';
      return `<td class="${near(r, curRow) && near(c, curCol) ? 'cur' : ''} ${mix > 55 ? 'dark' : ''}" style="background:color-mix(in srgb,${col} ${mix}%,var(--mid))" data-t="${rowFmt(r)}, ${colFmt(c)}: buying ${v >= 0 ? 'ahead by' : 'behind by'} ${kr(Math.abs(v))}">${krk(v)}</td>`;
    }).join('')}</tr>`).join('')}</tbody>`;
}
// ---------- best loan ----------
let loanRows = [];
function renderLoans() {
  loanRows = compareLoans(state.inputs).sort((a, b) => (a.rate ?? 9) - (b.rate ?? 9));
  if (!loanRows.length || loanRows[0].rate == null) { $('loanfinding').textContent = 'No loans to compare.'; $('loantable').innerHTML = ''; $('loanmonth').innerHTML = ''; drawLoans(); return; }
  const best = loanRows[0], safe = [...loanRows].sort((a, b) => (a.stressed ?? 9) - (b.stressed ?? 9))[0];
  const S = best.year, cur = loanRows.find((r) => r.current);
  const pct2 = (x) => pct(x, 2);
  $('loanfinding').textContent = `With today's rates the cheapest is ${best.name}: ${pct2(best.rate)} a year after tax over the ${S} years until you sell` +
    (best.key === 'PRIO' ? `, with a ${pct2(state.inputs.prioMargin)} bank margin on CIBOR (ask your bank for theirs).` : '.') +
    (safe.key !== best.key || safe.io !== best.io ? ` If variable rates rise 2 points at their first reset, ${safe.name} is cheapest (${pct2(safe.stressed)}).` : ' It stays cheapest if variable rates rise 2 points.') +
    (cur && cur !== best ? ` Your loan (${cur.name}) costs ${(Math.round((cur.rate - best.rate) * 10000) / 100).toFixed(2)} points more.` : cur ? ' That is the loan you have chosen.' : '');
  $('loantable').innerHTML = `<thead><tr><th>Loan</th><th>Effective rate after tax</th><th>Before deduction</th><th>If rates rise 2 pp</th><th>Paid per month, year 1, after deduction</th><th>Buying ahead after ${S} yrs, kr</th><th></th></tr></thead><tbody>${
    loanRows.map((r, i) => `<tr class="${r.current ? 'hl' : ''}"><td class="txt">${esc(r.name)}${i === 0 ? ' <span class="tag">cheapest</span>' : ''}${r.current ? ' <span class="tag cur">yours</span>' : ''}</td><td>${pct2(r.rate)}</td><td>${pct2(r.rateBefore)}</td><td>${pct2(r.stressed)}</td><td>${nf(r.monthly)}</td><td>${nfs(r.advantage)}</td><td>${r.current ? '' : `<button class="btn small" type="button" data-loan="${i}">Use</button>`}</td></tr>`).join('')}</tbody>`;
  drawLoans();
}
// Loans as dots: today's effective rate, and a tail to where it goes if variable rates rise 2 pp
function drawLoans() {
  const svg = $('loanchart');
  const W = svg.clientWidth;
  if (!W || !loanRows.length || loanRows[0].rate == null) { if (svg) svg.innerHTML = ''; return; }
  const lio = ui.lio === '10' || ui.lio === 'all' ? ui.lio : '0';
  const rows = loanRows.map((r, i) => ({ ...r, i })).filter((r) => lio === 'all' || String(r.io) === lio);
  const rh = 30, L = Math.min(250, W * 0.42), R = 14;
  const vals = rows.flatMap((r) => [r.rate, r.stressed]).filter((v) => v != null);
  const tk = ticks(Math.min(...vals) - 0.001, Math.max(...vals) + 0.001, 4);
  const x = (v) => L + ((v - tk[0]) / (tk.at(-1) - tk[0] || 1)) * (W - L - R);
  const H = rows.length * rh + 26;
  svg.style.height = H + 'px';
  const best = loanRows[0];
  svg.innerHTML = tk.map((t) => `<line class="grid" x1="${x(t)}" x2="${x(t)}" y1="0" y2="${rows.length * rh}"/><text x="${x(t)}" y="${H - 6}" text-anchor="middle">${(t * 100).toFixed(t * 1000 % 5 ? 2 : 1)} %</text>`).join('') +
    rows.map((r, j) => {
      const yy = j * rh + rh / 2, cur = r.current;
      const stress = r.stressed != null && r.stressed - r.rate > 0.00005;
      return `<g class="lrow${cur ? ' cur' : ''}" data-loan="${r.i}" data-t="${esc(`${r.name}: ${pct(r.rate, 2)} after tax${stress ? `, ${pct(r.stressed, 2)} if variable rates rise 2 pp` : ''}. Month 1: ${kr(r.monthly)}.${cur ? ' Your loan.' : ' Click to use it.'}`)}">
        <rect x="0" y="${yy - rh / 2 + 2}" width="${W}" height="${rh - 4}" rx="4" class="lbg"/>
        <text x="8" y="${yy + 4}" class="lname">${esc(r.name.replace('Prioritetslån (bank)', 'Prioritetslån'))}${cur ? ' · yours' : ''}${r === best ? ' · cheapest' : ''}</text>
        ${stress ? `<line x1="${x(r.rate)}" x2="${x(r.stressed)}" y1="${yy}" y2="${yy}" class="ltail"/><circle cx="${x(r.stressed)}" cy="${yy}" r="5" class="lstress"/>` : ''}
        <circle cx="${x(r.rate)}" cy="${yy}" r="6" class="${r === best ? 'lbest' : 'ldot'}"/>
        <text x="${x(r.rate) - 10}" y="${yy + 4}" text-anchor="end" class="lval">${pct(r.rate, 2)}</text></g>`;
    }).join('');
  document.querySelectorAll('[data-lio]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lio === lio));
  // month 1 by loan type: repaying and interest-only side by side
  const types = [...new Set(loanRows.filter((r) => r.io === 0).map((r) => r.key))];
  const get = (k, io) => loanRows.find((r) => r.key === k && r.io === io);
  $('loanmonth').innerHTML = `<thead><tr><th>Loan</th><th>Repaying</th><th>10 yrs interest-only</th></tr></thead><tbody>${types.map((k) => {
    const a = get(k, 0), b = get(k, 10);
    return `<tr class="${a?.current || b?.current ? 'hl' : ''}"><td>${esc(a.name.replace(' (bank)', ''))}</td><td class="${a?.current ? 'mine' : ''}">${nf(a?.monthly)}</td><td class="${b?.current ? 'mine' : ''}">${nf(b?.monthly)}</td></tr>`;
  }).join('')}</tbody>`;
}
const roL = new ResizeObserver(() => drawLoans()); roL.observe($('loanchart'));
$('loanchart').addEventListener('pointermove', (e) => { const t = e.target.closest('[data-t]')?.dataset.t; t ? showTip(e, esc(t)) : hideTip(); });
$('loanchart').addEventListener('pointerleave', hideTip);
$('loanchart').addEventListener('click', (e) => { const g = e.target.closest('[data-loan]'); if (g) useLoan(+g.dataset.loan); });
document.querySelector('#loans .seg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-lio]');
  if (!b) return;
  ui.lio = b.dataset.lio; saveUi(); drawLoans();
});
function useLoan(i) {
  const r = loanRows[i];
  if (!r || r.current) return;
  state.inputs = { ...state.inputs, ...r.set };
  snapshot(); save(); syncInputs(); update();
  status(`Switched to ${r.name}. Undo brings your previous loan back.`);
}
$('loantable').addEventListener('click', (e) => {
  const i = e.target.dataset?.loan;
  if (i == null) return;
  useLoan(+i);
});

// ---------- pessimistic, your outlook, optimistic ----------
// The whole model under each outlook: every guess about the years ahead moved at once (outlook.js).
const RESET = { F3: 3, F5: 5, PRIO: 1 }; // years before the variable rate first resets (engine.js)
const SCEN = [['pessimistic', 'Pessimistic'], ['base', 'Your outlook'], ['optimistic', 'Optimistic']];
let scenRuns = null;
function renderScenarios() {
  const p = state.inputs, at = res.saleYear;
  const yr = (r) => r.years[at - 1];
  const rows = [
    [`Buying vs renting after ${at} years`, (r) => krs(yr(r).rvb.advantage), (r) => (yr(r).rvb.advantage < 0 ? 'neg' : 'pos')],
    ['Buying pulls ahead', (r) => (r.breakEven ? `year ${r.breakEven}` : 'never'), () => ''],
    [`Return if you sell after ${at} years`, (r) => pct(r.sale.irr), (r) => (r.sale.irr < 0 ? 'neg' : '')],
    [`Flat's value in year ${at}`, (r) => kr(yr(r).value), () => ''],
    [`Rent of a similar flat in year ${at}, a month`, (r) => kr(yr(r).rent / 12), () => ''],
    [`Variable rate after its first reset (year ${Math.min(res.years.length, RESET[p.variableType] + 1)})`, (r) => pct(r.years[Math.min(r.years.length, RESET[p.variableType] + 1) - 1].variableRate, 2), () => ''],
  ];
  $('scenres').innerHTML = `<thead><tr><th></th>${SCEN.map(([k, n]) => `<th class="${k === 'base' ? 'cur' : ''}">${n}</th>`).join('')}</tr></thead><tbody>${rows.map(([n, f, c]) => `<tr><th>${n}</th>${scenRuns.map((r, i) => `<td class="${c(r)}${i === 1 ? ' cur' : ''}">${f(r)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  const o = getScenarios();
  const val = (k, v) => (k === 'rateShock' ? (v > 0 ? '+' : v < 0 ? '−' : '±') + pp(Math.abs(v)) : pp(v));
  const box = (name, k) => `<label class="soff"><span class="vh">${SCENARIO_NAMES[name]}: ${SCENARIO_FIELDS.find((f) => f[0] === k)[1]}, points from your outlook</span><input type="number" step="0.25" min="-10" max="10" inputmode="decimal" data-scen="${name}" data-k="${k}" value="${+(o[name][k] * 100).toFixed(3)}"><span>pp</span></label><small>${val(k, (p[k] || 0) + o[name][k])}</small>`;
  $('scenset').innerHTML = `<thead><tr><th>Guess about the years ahead</th><th>Pessimistic</th><th class="cur">Your outlook</th><th>Optimistic</th></tr></thead><tbody>${SCENARIO_FIELDS.map(([k, n, eff]) => `<tr><th>${n}<small>${eff > 0 ? 'higher helps buying' : 'higher helps renting'}</small></th><td>${box('pessimistic', k)}</td><td class="cur"><button type="button" class="linkish" data-goto="${k}">${val(k, p[k] || 0)}</button></td><td>${box('optimistic', k)}</td></tr>`).join('')}</tbody>`;
  $('scenreset').hidden = scenariosAreDefault();
  drawScenarios();
}
// One chart for the answer: how far buying is ahead of renting for every year you could sell, under
// your outlook, with the pessimistic-to-optimistic band. Drag (or click) to choose the sale year.
function drawScenarios() {
  const svg = $('advchart');
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !scenRuns || $('advbox').hidden) return;
  // the first 15 years by default (where the decision is), or every year projected
  const N = scenRuns[1].years.length, nShow = ui.span === 'all' ? N : Math.min(N, Math.max(15, res.saleYear + 3));
  const ser = scenRuns.map((r) => r.years.slice(0, nShow).map((y) => y.rvb.advantage)), n = ser[1].length;
  $('spanall').textContent = `All ${N} years`; $('spanall').hidden = N <= 15;
  document.querySelectorAll('[data-span]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.span === 'all') === (ui.span === 'all')));
  const all = ser.flat(), tk = ticks(Math.min(0, ...all), Math.max(0, ...all), 6);
  const m = { l: 60, r: W < 480 ? 84 : 110, t: 22, b: 28 };
  const x = (i) => m.l + (n === 1 ? 0 : (i / (n - 1)) * (W - m.l - m.r));
  const y = (v) => m.t + (1 - (v - tk[0]) / (tk[tk.length - 1] - tk[0] || 1)) * (H - m.t - m.b);
  const path = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const band = `${path(ser[2])}${ser[0].map((v, i) => `L${x(n - 1 - i).toFixed(1)},${y(ser[0][n - 1 - i]).toFixed(1)}`).join('')}Z`;
  const xt = ser[1].map((_, i) => i + 1).filter((yr) => yr === 1 || yr % (n > 20 ? 5 : n > 10 ? 2 : 1) === 0);
  const ends = [0, 1, 2].map((i) => ({ i, v: y(ser[i].at(-1)) })).sort((a, b) => a.v - b.v);
  for (let i = 1; i < ends.length; i++) ends[i].v = Math.max(ends[i].v, ends[i - 1].v + 17);
  const over = ends.at(-1).v - (H - m.b); if (over > 0) ends.forEach((e) => { e.v -= over; });
  const ly = Object.fromEntries(ends.map((e) => [e.i, e.v]));
  const at = res.saleYear, s = at - 1, sx = x(s);
  // where the pessimistic outlook turns to renting after the sale year, and where your outlook's lead peaks
  let turn = null;
  for (let i = Math.max(1, s); i < n; i++) if (ser[0][i] < 0 && ser[0][i - 1] >= 0) { turn = i; break; }
  let peak = 0; ser[1].forEach((v, i) => { if (v > ser[1][peak]) peak = i; });
  const showPeak = peak < n - 1 && ser[1][peak] > 0;
  const zeroY = y(0);
  const right = sx > W * 0.62;
  svg.innerHTML = `
    <rect x="${m.l}" y="${zeroY}" width="${W - m.l - m.r}" height="${Math.max(0, H - m.b - zeroY)}" class="rentzone"/>
    ${tk.map((t) => `<line class="${t === 0 ? 'zero' : 'grid'}" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${krk(t)}</text>`).join('')}
    ${xt.map((yr) => `<text x="${x(yr - 1)}" y="${H - 6}" text-anchor="middle">${yr}</text>`).join('')}
    ${H - m.b - zeroY > 18 ? `<text x="${m.l + 6}" y="${H - m.b - 6}" class="rlab">renting ahead</text>` : ''}
    <path d="${band}" class="scenband"/>
    <path d="${path(ser[2])}" class="optl"/>
    <path d="${path(ser[0])}" class="pesl"/>
    <path d="${path(ser[1])}" class="basel"/>
    ${[0, 1, 2].map((i) => `<circle cx="${x(n - 1)}" cy="${y(ser[i].at(-1))}" r="4" class="end e${i}"/><text class="lbl l${i}" x="${W - m.r + 8}" y="${ly[i] + 4}">${SCEN[i][1]}</text>`).join('')}
    ${turn != null ? `<circle cx="${x(turn)}" cy="${y(ser[0][turn])}" r="4" class="pdot"/><text x="${Math.min(x(turn), W - m.r - 4)}" y="${y(ser[0][turn]) + 18}" text-anchor="${x(turn) > W * 0.6 ? 'end' : 'middle'}" class="plab">Pessimistic: renting wins from year ${turn + 1}</text>` : ''}
    ${showPeak ? `<circle cx="${x(peak)}" cy="${y(ser[1][peak])}" r="3.5" class="pkdot"/><text x="${x(peak)}" y="${y(ser[1][peak]) - 9}" text-anchor="${x(peak) > W * 0.7 ? 'end' : 'middle'}" class="pklab">Lead peaks in year ${peak + 1}: ${krk(ser[1][peak])}</text>` : ''}
    <g class="saleg"><line x1="${sx}" x2="${sx}" y1="${m.t - 14}" y2="${H - m.b}" class="sale"/><rect x="${sx - 13}" y="${m.t - 22}" width="26" height="16" rx="8" class="handle"/><text x="${sx}" y="${m.t - 10}" text-anchor="middle" class="htxt">↔</text>
    <circle cx="${sx}" cy="${y(ser[1][s])}" r="6" class="dot"/></g>
    <text x="${sx + (right ? -10 : 10)}" y="${m.t + 4}" text-anchor="${right ? 'end' : 'start'}" class="slab">Sell after year ${at}: ${krs(ser[1][s])}</text>
    <text x="${sx + (right ? -10 : 10)}" y="${m.t + 20}" text-anchor="${right ? 'end' : 'start'}" class="slab2">pessimistic ${krk(ser[0][s])} · optimistic ${krk(ser[2][s])}</text>
    <g id="shover" style="display:none"><line id="shx" y1="${m.t}" y2="${H - m.b}" class="hx"/></g>
    <rect x="${m.l - 10}" y="0" width="${W - m.l - m.r + 20}" height="${H}" fill="transparent" id="shit" style="cursor:ew-resize"/>`;
  const hit = svg.querySelector('#shit'), g = svg.querySelector('#shover'), hx = svg.querySelector('#shx');
  const yearAt = (ev) => { const r = svg.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - r.left - m.l) / (W - m.l - m.r)) * (n - 1)))); };
  hit.addEventListener('pointermove', (ev) => {
    const i = yearAt(ev);
    if (dragSale) { setSaleYear(i + 1, false); return; }
    g.style.display = ''; hx.setAttribute('x1', x(i)); hx.setAttribute('x2', x(i));
    showTip(ev, `<b>Sell after year ${i + 1}</b><br>Buying vs renting<br>${SCEN.map(([, nm], j) => `${nm} ${krs(ser[j][i])}`).reverse().join('<br>')}<br><i>Click to sell then</i>`);
  });
  hit.addEventListener('pointerleave', () => { g.style.display = 'none'; hideTip(); });
  hit.addEventListener('pointerdown', (ev) => { dragSale = true; hit.setPointerCapture?.(ev.pointerId); hideTip(); setSaleYear(yearAt(ev) + 1, false); });
}
let dragSale = false;
addEventListener('pointerup', () => { if (dragSale) { dragSale = false; snapshot(); save(); } });
function setSaleYear(yr, commit = true) {
  if (yr === state.inputs.saleYear) return;
  state.inputs.saleYear = yr;
  if (commit) { snapshot(); save(); }
  syncInputs(); update();
}
$('risk').addEventListener('change', (e) => {
  const el = e.target.closest('[data-scen]');
  if (!el) return;
  const v = parseFloat(String(el.value).replace(',', '.'));
  if (!isFinite(v)) { renderScenarios(); return; }
  const o = getScenarios();
  state.scenarios = setScenarios({ ...o, [el.dataset.scen]: { ...o[el.dataset.scen], [el.dataset.k]: v / 100 } });
  snapshot(); save(); update();
  status(`${SCENARIO_NAMES[el.dataset.scen]} outlook changed. Undo brings the previous one back.`);
});
$('risk').addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (g) { goto(g.dataset.goto); return; }
  if (e.target.id === 'scenreset') {
    state.scenarios = setScenarios(cleanScenarios(null));
    snapshot(); save(); update();
    status('Pessimistic and optimistic outlooks back to the defaults. Undo brings yours back.');
  }
});

// ---------- what moves the answer ----------
// Each input moved one step either way, everything else held: the change in buying vs renting,
// largest first. Shows which guesses the answer hangs on.
const TORNADO = [
  ['propertyGrowth', 'Price growth', 0.01, '±1 pp'],
  ['rent', 'Rent of a similar flat', 1000, '±1,000 kr'],
  ['portfolioReturn', 'Investment return', 0.01, '±1 pp'],
  ['rateShock', 'Rates at refinancing', 0.01, '±1 pp'],
  ['rentGrowth', 'Rent increase', 0.01, '±1 pp'],
  ['ejerudgift', 'Ejerudgift', 500, '±500 kr a month'],
  ['repairs', 'Repairs', 500, '±500 kr a month'],
  ['price', 'Purchase price', 100000, '±100,000 kr'],
  ['downPayment', 'Down payment', 100000, '±100,000 kr'],
  ['growthEjerudgift', 'Ejerudgift growth', 0.01, '±1 pp'],
  ['portfolioTax', 'Tax on investment gains', 0.05, '±5 pp'],
];
let tornRows = [];
function renderTornado() {
  const p = state.inputs, N = res.years.length;
  const Y = ui.tyear === '10' ? Math.min(10, N) : res.saleYear;
  const at = (q) => project(q).years[Y - 1].rvb.advantage, base = res.years[Y - 1].rvb.advantage;
  tornRows = TORNADO.map(([k, name, d, step]) => {
    const dn = { ...p, [k]: Math.max(k === 'price' || k === 'downPayment' ? 1 : -Infinity, p[k] - d) }, up = { ...p, [k]: p[k] + d };
    return { k, name, step, lo: at(dn) - base, hi: at(up) - base };
  }).filter((r) => Math.abs(r.lo) + Math.abs(r.hi) >= 1)
    .sort((a, b) => Math.max(Math.abs(b.lo), Math.abs(b.hi)) - Math.max(Math.abs(a.lo), Math.abs(a.hi)));
  $('tyearsale').textContent = `Sell after year ${res.saleYear}`;
  document.querySelectorAll('[data-tyear]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.tyear === '10') === (ui.tyear === '10')));
  tornBase = { Y, base };
  drawTornado();
}
let tornBase = null;
function drawTornado() {
  const svg = $('tornado');
  const W = svg.clientWidth;
  if (!W || !tornBase) return;
  const rows = tornRows, rh = 30, L = Math.min(210, W * 0.38), R = 8, top = 4;
  const H = rows.length * rh + 34;
  svg.style.height = H + 'px';
  const max = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.lo), Math.abs(r.hi)]));
  const cx = L + (W - L - R) / 2, sc = ((W - L - R) / 2 - 44) / max;
  svg.innerHTML = rows.map((r, i) => {
    const yy = top + i * rh;
    const bar = (v, dir) => {
      const w = Math.max(1, Math.abs(v) * sc), x0 = v < 0 ? cx - w : cx;
      return `<rect x="${x0}" y="${yy + 5}" width="${w}" height="${rh - 12}" rx="3" class="${v < 0 ? 'tlo' : 'thi'}"/><text x="${v < 0 ? x0 - 5 : x0 + w + 5}" y="${yy + rh / 2 + 3}" text-anchor="${v < 0 ? 'end' : 'start'}">${krk(v)}</text>`;
    };
    return `<g class="trow" data-goto="${r.k}" data-t="${esc(`${r.name} ${r.step}: buying vs renting ${krs(r.lo)} (lower) / ${krs(r.hi)} (higher), from ${krs(tornBase.base)} after ${tornBase.Y} years`)}"><rect x="0" y="${yy}" width="${W}" height="${rh}" fill="transparent"/><text x="0" y="${yy + rh / 2 + 4}" class="tname">${esc(r.name)} <tspan class="tstep">${r.step}</tspan></text>${bar(r.lo)}${bar(r.hi)}</g>`;
  }).join('') +
    `<line x1="${cx}" x2="${cx}" y1="0" y2="${rows.length * rh + 6}" class="zero"/><text x="${cx}" y="${H - 6}" text-anchor="middle">${krs(tornBase.base)} after ${tornBase.Y} years</text>`;
}
const roT = new ResizeObserver(() => drawTornado()); roT.observe($('tornado'));
$('tornado').addEventListener('pointermove', (e) => { const t = e.target.closest('[data-t]')?.dataset.t; t ? showTip(e, esc(t)) : hideTip(); });
$('tornado').addEventListener('pointerleave', hideTip);
document.querySelector('#sensitivity .seg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tyear]');
  if (!b) return;
  ui.tyear = b.dataset.tyear; saveUi(); renderTornado();
});
// the three sensitivity tables, one at a time
function showHeat() {
  const h = ['1', '2', '3'].includes(ui.heat) ? ui.heat : '1';
  document.querySelectorAll('[data-heat]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.heat === h));
  document.querySelectorAll('.heatp').forEach((p) => { p.hidden = p.dataset.hp !== h; });
}
document.querySelector('.heatbox .seg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-heat]');
  if (!b) return;
  ui.heat = b.dataset.heat; saveUi(); showHeat();
});

function renderSensitivity() {
  const p = state.inputs, N = res.years.length;
  const YEARS = [1, 3, 5, 10, 15, 20, 30].filter((y) => y <= N);
  const pickYear = (r, y) => r.years[y - 1].rvb.advantage;
  heat('sens1', GROWTH, YEARS, sensitivity(p, 'propertyGrowth', GROWTH, 'year', YEARS, pickYear),
    (g) => pct(g, 0) + ' growth', (y) => 'Year ' + y, p.propertyGrowth, YEARS.includes(10) ? 10 : YEARS.at(-1), 'Price growth');
  const sy = Math.min(state.sensYear || 10, N);
  $('sensyear').innerHTML = YEARS.map((y) => `<option value="${y}" ${y === sy ? 'selected' : ''}>${y}</option>`).join('');
  heat('sens2', GROWTH, RETURNS, sensitivity(p, 'propertyGrowth', GROWTH, 'portfolioReturn', RETURNS, (r) => r.years[sy - 1].rvb.advantage),
    (g) => pct(g, 0) + ' growth', (x) => pct(x, 0) + ' return', p.propertyGrowth, p.portfolioReturn, 'Growth \\ return');
  heat('sens3', SHOCKS, YEARS, sensitivity(p, 'rateShock', SHOCKS, 'year', YEARS, pickYear),
    (s) => (s > 0 ? '+' : s < 0 ? '−' : '±') + Math.abs(s * 100).toFixed(0) + ' pp', (y) => 'Year ' + y, p.rateShock, YEARS.includes(10) ? 10 : YEARS.at(-1), 'Rate change');
}
$('sensyear').addEventListener('change', (e) => { state.sensYear = +e.target.value; save(); renderSensitivity(); });
document.querySelector('.heatbox').addEventListener('pointermove', (e) => { const t = e.target.dataset?.t; t ? showTip(e, esc(t)) : hideTip(); });
document.querySelector('.heatbox').addEventListener('pointerleave', hideTip);

const PROJ = [
  ['Year', (y) => y.year],
  ['Interest', (y) => y.interest.total],
  ['Tax deduction', (y) => y.deduction],
  ['Principal', (y) => y.principal.total],
  ['Ejerudgift, utilities, repairs', (y) => y.costs.ejer + y.costs.heat + y.costs.water + y.costs.repairs],
  ['Cash out', (y) => y.cashOut],
  ['Flex rate', (y) => y.variableRate],
  ['Debt at year end', (y) => y.debt],
  ['Flat value', (y) => y.value],
  ['Buy: net wealth', (y) => y.rvb.ownerWealth],
  ['Rent: rent, utilities, deposit raise', (y) => y.rvb.renterCost],
  ['Rent: deposit + prepaid held', (y) => y.deposit?.held ?? 0],
  ['Buy: invested this year', (y) => y.rvb.buyerInvest],
  ['Rent: invested this year', (y) => y.rvb.renterInvest],
  ['Rent: net wealth', (y) => y.rvb.renterWealth],
  ['Buying ahead by', (y) => y.rvb.advantage],
];
function renderTable() {
  $('proj').innerHTML = `<thead><tr>${PROJ.map((c, i) => `<th>${c[0]}${i > 0 && c[0] !== 'Flex rate' ? ', kr' : ''}</th>`).join('')}</tr></thead><tbody>${
    res.years.map((y) => `<tr>${PROJ.map(([n, fn], i) => `<td>${i === 0 ? fn(y) : n === 'Flex rate' ? pct(fn(y), 2) : nf(fn(y))}</td>`).join('')}</tr>`).join('')}</tbody>`;
}
$('copycsv').addEventListener('click', async () => {
  const csv = [PROJ.map((c) => `"${c[0]}"`).join(','), ...res.years.map((y) => PROJ.map(([, fn]) => { const v = fn(y); return Number.isInteger(v) ? v : v.toFixed(4); }).join(','))].join('\n');
  try { await navigator.clipboard.writeText(csv); status('Projection copied as CSV.'); }
  catch { $('pastebox').hidden = false; $('pastearea').value = csv; $('pastearea').select(); status('Copying is blocked here; the CSV is selected below for you to copy.'); }
});

// ---------- comparables ----------
function renderComps() {
  $('subjm2').value = state.subject.m2; $('subjmkt').value = state.subject.market;
  $('comptable').innerHTML = `<thead><tr><th>Sold</th><th>Price, kr</th><th>m²</th><th>Market then, kr/m²</th><th>kr/m²</th><th>Premium</th><th></th></tr></thead><tbody>${
    state.comps.map((c, i) => `<tr data-i="${i}">
      <td><input data-c="date" type="date" value="${esc(c.date)}" aria-label="Sale date"></td>
      <td><input data-c="price" type="number" step="1000" value="${+c.price || ''}" aria-label="Price"></td>
      <td><input data-c="m2" type="number" step="0.1" value="${+c.m2 || ''}" aria-label="Square metres"></td>
      <td><input data-c="market" type="number" step="100" value="${+c.market || ''}" aria-label="Market price per m2 at the time"></td>
      <td data-o="ppm"></td><td data-o="prem"></td>
      <td><button class="x" type="button" data-del="${i}" aria-label="Remove this sale">×</button></td></tr>`).join('')}</tbody>`;
  compOutputs();
}
// The flat's value from the comparable sales: the subject's m² at today's market price per m², with
// the sales' average premium; null without enough data
function compValue() {
  const prem = state.comps.map((c) => (c.m2 && c.market ? c.price / c.m2 / c.market - 1 : NaN)).filter(isFinite);
  const s = state.subject;
  if (!prem.length || !s.m2 || !s.market) return null;
  const avg = prem.reduce((a, b) => a + b, 0) / prem.length;
  return { avg, val: s.m2 * s.market * (1 + avg) };
}
function compOutputs() {
  const rows = $('comptable').querySelectorAll('tbody tr');
  if (rows.length !== state.comps.length) return renderComps();
  state.comps.forEach((c, i) => {
    const ppm = c.m2 ? c.price / c.m2 : NaN, pr = c.market ? ppm / c.market - 1 : NaN;
    rows[i].querySelector('[data-o=ppm]').textContent = isFinite(ppm) ? Math.round(ppm).toLocaleString('en-GB') : '–';
    rows[i].querySelector('[data-o=prem]').textContent = isFinite(pr) ? (pr >= 0 ? '+' : '−') + Math.abs(pr * 100).toFixed(1) + ' %' : '–';
  });
  const s = state.subject, price = state.inputs.price;
  if (res && modelLink.bidMode() === 'comps') renderBids(); // the bids follow the comparables' value
  const fm = state.fromCase && modelLink.caseMarks?.(state.fromCase.id);
  if (!compValue()) { $('compresult').textContent = 'Add sales with a price, area and market price per m² to value your flat.'; $('compsum').textContent = 'values the flat from recent sales'; return; }
  { const cv = compValue(); $('compsum').textContent = `${state.sampleComps ? 'sample sales: ' : ''}${s.m2} m² worth about ${kr(cv.val)}, the price ${pct(Math.abs(price / cv.val - 1))} ${price <= cv.val ? 'below' : 'above'}${fm?.compValue > 0 ? ` · the flat's own comparables: ${kr(fm.compValue)}` : ''}`; }
  const { avg, val } = compValue(), diff = price / val - 1;
  $('compresult').innerHTML = `${state.sampleComps ? 'With the sample sales (replace them or import yours): average' : 'Average'} premium ${(avg >= 0 ? '+' : '−') + Math.abs(avg * 100).toFixed(1)} %, so ${esc(s.m2)} m² at ${Math.round(s.market).toLocaleString('en-GB')} kr/m² is worth about <b>${kr(val)}</b>. Your price of ${kr(price)} is <b class="${diff > 0 ? 'neg' : ''}">${Math.abs(diff * 100).toFixed(1)} % ${diff > 0 ? 'above' : 'below'}</b> that.`;
}
$('comptable').addEventListener('input', (e) => {
  const k = e.target.dataset.c; if (!k) return;
  const i = +e.target.closest('tr').dataset.i;
  state.comps[i][k] = k === 'date' ? e.target.value : parseFloat(e.target.value) || 0;
  state.sampleComps = false;
  compOutputs();
});
$('comptable').addEventListener('change', () => { snapshot(); save(); });
$('comptable').addEventListener('click', (e) => {
  const d = e.target.dataset.del; if (d === undefined) return;
  state.comps.splice(+d, 1); snapshot(); save(); renderComps();
});
$('addcomp').addEventListener('click', () => {
  const now = new Date(), pad = (n) => String(n).padStart(2, '0');
  state.comps.push({ date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, price: 0, m2: 0, market: state.subject.market });
  snapshot(); save(); renderComps();
  $('comptable').querySelector('tbody tr:last-child [data-c=price]').focus();
});
for (const [id, k] of [['subjm2', 'm2'], ['subjmkt', 'market']]) {
  $(id).addEventListener('input', (e) => { state.subject[k] = parseFloat(e.target.value) || 0; compOutputs(); });
  $(id).addEventListener('change', () => { snapshot(); save(); });
}

// ---------- savings ----------
function renderSavingsInputs() {
  const s = state.savings;
  $('savcash').value = s.cash; $('savmonthly').value = s.monthly; $('savmonths').value = s.months; $('savbuffer').value = s.buffer;
}
function renderSavings() {
  const s = state.savings, need = res.financing.upfront;
  const have = s.cash + s.monthly * s.months, left = have - need;
  const max = Math.max(have, need + s.buffer, 1);
  $('savbars').innerHTML = `
    <div class="hrow"><div class="name">You'll have<br><span style="font-weight:400">${kr(have)}</span></div><div class="track"><div class="seg s1" style="width:${(s.cash / max) * 100}%" data-t="Saved today: ${kr(s.cash)}"></div><div class="seg s2" style="width:${((s.monthly * s.months) / max) * 100}%" data-t="Saved by then: ${kr(s.monthly * s.months)}"></div></div></div>
    <div class="hrow"><div class="name">You need<br><span style="font-weight:400">${kr(need + s.buffer)}</span></div><div class="track"><div class="seg s3" style="width:${(need / max) * 100}%" data-t="Down payment and costs: ${kr(need)}"></div><div class="seg r2" style="width:${(s.buffer / max) * 100}%" data-t="Buffer: ${kr(s.buffer)}"></div></div></div>
    <div class="hlegend"><span><i class="seg s1"></i>Saved today</span><span><i class="seg s2"></i>Saved by then</span><span><i class="seg s3"></i>Down payment and costs</span><span><i class="seg r2"></i>Buffer</span></div>`;
  const gap = need + s.buffer - have;
  $('savsum').textContent = gap <= 0 ? `${kr(have)} by then covers it with your buffer` : `${kr(gap)} short of the purchase plus buffer`;
  $('savresult').innerHTML = gap <= 0
    ? `After paying ${kr(need)} at purchase you keep <b>${kr(left)}</b>, which covers your buffer.`
    : `You are <b class="neg">${kr(gap)}</b> short of the purchase plus buffer${s.monthly > 0 ? `; at ${kr(s.monthly)} a month that takes about ${Math.ceil(gap / s.monthly)} more months` : ''}.`;
}
for (const [id, k] of [['savcash', 'cash'], ['savmonthly', 'monthly'], ['savmonths', 'months'], ['savbuffer', 'buffer']]) {
  $(id).addEventListener('input', (e) => { state.savings[k] = parseFloat(e.target.value) || 0; renderSavings(); });
  $(id).addEventListener('change', () => { snapshot(); save(); });
}
$('savbars').addEventListener('pointermove', (e) => { const t = e.target.dataset?.t; t ? showTip(e, esc(t)) : hideTip(); });
$('savbars').addEventListener('pointerleave', hideTip);

// ---------- main loop ----------
let pending = 0;
// ---------- key assumptions, above the figures ----------
// What drives the result at a glance: the flat, your choices, and the long-run assumptions with sliders.
// A chip opens its field in the input panel.
const KSL = [
  ['propertyGrowth', 'Price growth', 'pct'],
  ['rent', 'Rent', 'kr'],
  ['rentGrowth', 'Rent increase', 'pct'],
  ['portfolioReturn', 'Investment return', 'pct'],
  ['rateShock', 'Rates at refinancing', 'pct'],
];
const chip = (k, name, val) => `<button type="button" class="chip" data-goto="${k}">${name} <b>${val}</b></button>`;
const keyLoan = (p, f) => {
  const v = { F3: 'F3', F5: 'F5', PRIO: 'Prioritetslån' }[p.variableType] || p.variableType;
  const main = p.fixedShare >= 1 ? '30-year fixed' : p.fixedShare > 0 ? `${Math.round((1 - p.fixedShare) * 100)} % ${v}, ${Math.round(p.fixedShare * 100)} % fixed` : v;
  return main + (f.bankLoan > 0 ? ` + bank loan ${krk(f.bankLoan).replace('+', '')}` : '');
};
function renderKeybar() {
  const p = res.params, f = res.financing, fc = state.fromCase;
  const flatName = fc ? `<b class="kname">${esc(fc.label)}</b> <span class="tag">from Analysis cases</span>` : '<b class="kname">Your own flat</b>';
  const oneOff = (p.oneOffDebt || 0) + (p.otherCosts || 0);
  $('kflat').innerHTML = `<span class="klabel">Flat</span>${flatName}` +
    chip('price', 'Price', kr(p.price)) + chip('ejerudgift', 'Ejerudgift', kr(p.ejerudgift) + '/md') +
    chip('heating', 'Heating + water', kr(p.heating + p.water) + '/md') + chip('repairs', 'Repairs', kr(p.repairs) + '/md') +
    (oneOff > 0 ? chip(p.oneOffDebt > 0 ? 'oneOffDebt' : 'otherCosts', 'One-off extra', kr(oneOff)) : '') +
    (fc ? `<span class="knav"><a class="btn small" href="#case-${esc(fc.id)}">The case</a><button type="button" class="btn small" data-case="0">Back to your own flat</button></span>` : '');
  // the flat in the bar that stays at the top, with the previous and next flat
  $('topflat').innerHTML = fc
    ? `<span class="tfname" title="${esc(fc.label)}">${esc(fc.label)}</span><small>${kr(p.price)}</small><button type="button" class="tfnav" data-case="-1" aria-label="Previous flat">‹</button><button type="button" class="tfnav" data-case="1" aria-label="Next flat">›</button>`
    : `<span class="tfname">Your own flat</span><small>${kr(p.price)}</small>`;
  $('kchoice').innerHTML = '<span class="klabel">Your choices</span>' +
    chip('downPayment', 'Down payment', `${kr(p.downPayment)} (${Math.round((p.downPayment / p.price) * 100)} %)`) +
    chip('variableType', 'Loan', keyLoan(p, f)) +
    chip('interestOnlyYears', 'Interest-only', p.interestOnlyYears ? `${p.interestOnlyYears} yrs` : 'none') +
    chip('saleYear', 'Sell after', `year ${res.saleYear}`) +
    chip('countExtraIncome', 'Extra income', p.countExtraIncome ? `${kr(p.roomRental + p.airbnb / 12)}/md counted` : 'not counted');
  const box = $('ksliders');
  if (!box.firstChild) {
    box.innerHTML = KSL.map(([k, name]) => `<label class="ks" for="ks-${k}"><span>${name} <output id="ko-${k}"></output></span><input type="range" class="slider" id="ks-${k}" data-ks="${k}"></label>`).join('');
  }
  // the model's own values: with a flat loaded, its rent may be its own or scaled to its size
  const g = general();
  for (const [k, , type] of KSL) {
    const el = $('ks-' + k), r = SLIDERS[k](g);
    if (document.activeElement !== el) { el.min = r.min; el.max = r.max; el.step = r.step; el.value = fieldValue(FIELD[k], g[k]); }
    $('ko-' + k).textContent = type === 'pct' ? (k === 'rateShock' && g[k] > 0 ? '+' : '') + pp(g[k]) : kr(g[k]) + (differs(p[k], g[k]) ? ` · this flat ${kr(p[k])}` : '');
  }
  // the outlook's uncertainty as a range
  const at = res.saleYear, adv = (q) => project(q).years[at - 1].rvb.advantage;
  const lo = adv(scenarioInputs(state.inputs, 'pessimistic')), hi = adv(scenarioInputs(state.inputs, 'optimistic'));
  const cls = (v) => (v >= 0 ? 'pos' : 'neg');
  $('kscen').innerHTML = `Buying vs renting after ${at} year${at > 1 ? 's' : ''}: <span class="${cls(lo)}">${krs(lo)}</span> pessimistic · <b class="${cls(res.years[at - 1].rvb.advantage)}">${krs(res.years[at - 1].rvb.advantage)}</b> your outlook · <span class="${cls(hi)}">${krs(hi)}</span> optimistic <a href="#scenarios" class="qmark" aria-label="What pessimistic and optimistic assume" title="${esc(scenarioNote())}">?</a>`;
  renderOutlookState();
}
// Is the outlook as saved? Shown in the key assumptions and the Long-run tab.
function renderOutlookState() {
  const ch = outlookChanges(general(), state.outlook);
  const html = ch.length
    ? `<span class="ochanged">${ch.length === 1 ? FIELD[ch[0]][1] + ' differs' : ch.length + ' differ'} from your saved outlook.</span> <button type="button" class="btn small" data-outlook="save">Save as my outlook</button> <button type="button" class="btn small" data-outlook="revert">Go back to it</button>`
    : '<span class="osaved">As saved in your outlook</span>';
  for (const id of ['kostate', 'outlookstate']) { const el = $(id); if (el) el.innerHTML = html; }
}
function outlookAction(what) {
  const ch = outlookChanges(general(), state.outlook);
  if (!ch.length) return;
  if (what === 'save') {
    state.outlook = pickOutlook(general());
    snapshot(); save(); markChanged(); renderOutlookState(); bus.dispatchEvent(new Event('model'));
    status('Saved as your outlook. Undo brings the previous one back.');
  } else {
    setShared(Object.fromEntries(ch.map((k) => [k, state.outlook[k]])));
    status('Back to your saved outlook. Undo brings your values back.');
  }
}
function goto(k) {
  const i = FIELDS.findIndex((g) => g[2].some((f) => f[0] === k));
  if (i < 0) return;
  showTab(FIELDS[i][0]);
  const row = document.querySelector(`[data-f="${k}"]`), el = $('in-' + k);
  if (!row) return;
  row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash');
  el?.focus({ preventScroll: true });
}
const keyClick = (e) => {
  const g = e.target.closest('[data-goto]');
  if (g) { goto(g.dataset.goto); return; }
  const c = e.target.closest('[data-case]');
  if (c) { const d = +c.dataset.case; if (d) modelLink.caseNav(state.fromCase?.id, d); else unloadCase(); return; }
  const os = e.target.closest('[data-outlook]');
  if (os) outlookAction(os.dataset.outlook);
};
for (const id of ['keybar', 'klong', 'topflat']) $(id).addEventListener('click', keyClick);
$('klong').addEventListener('input', (e) => {
  const k = e.target.dataset.ks;
  if (!k) return;
  const n = parseFloat(e.target.value);
  if (isFinite(n)) setShared({ [k]: FIELD[k][2] === 'pct' ? n / 100 : n }, false);
});
$('klong').addEventListener('change', (e) => { if (e.target.dataset.ks) { snapshot(); save(); } });
function unloadCase() {
  const fc = state.fromCase;
  if (!fc) return;
  state.inputs = { ...state.inputs, ...fc.before };
  state.fromCase = null;
  snapshot(); save(); syncInputs(); update();
  status(`Back to your own flat. Undo loads ${fc.label} again.`);
}

function update() {
  res = project(state.inputs);
  scenRuns = SCEN.map(([k]) => (k === 'base' ? res : project(scenarioInputs(state.inputs, k))));
  renderHeadline(); renderKeybar(); renderFigures(); renderLive(); drawWealth(); renderChecks(); renderMonthly(); renderSelling(); renderBids(); renderScenarios(); renderTable(); renderSavings(); compOutputs();
  markChanged();
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => { renderSensitivity(); renderLoans(); renderTornado(); renderPriceLine(); }); // heavier: ~200 projections
  bus.dispatchEvent(new Event('model'));
}
function renderStatic() { renderComps(); renderSavingsInputs(); }

// ---------- link to the analysis cases view ----------
// The model's own assumptions, without the flat that may be loaded from the cases view
const general = () => (state.fromCase ? { ...state.inputs, ...state.fromCase.before } : state.inputs);
modelLink.inputs = general;
modelLink.apply = (id, values, label) => {
  const name = label.replace(/\.$/, '');
  const before = Object.fromEntries(CASE_KEYS.map((k) => [k, general()[k]]));
  state.inputs = { ...state.inputs, ...before, ...values };
  state.fromCase = { id, label: name, values, before };
  snapshot(); save(); syncInputs(); update();
  status(`Loaded ${name} into the model. Undo brings your previous inputs back.`);
};
// Change the model's own assumptions (from the cases view or the key assumptions). With a flat loaded,
// its keys (price, rent…) keep the flat's own value and the change goes to the assumptions it restores;
function setShared(values, commit = true) {
  const fc = state.fromCase;
  for (const [k, v] of Object.entries(values)) {
    if (fc && CASE_KEYS.includes(k)) fc.before = { ...fc.before, [k]: v };
    else state.inputs = { ...state.inputs, [k]: v };
  }
  // the loaded flat's own figures that follow the model (a rent scaled to its size, the 5 % minimum
  // down payment) are worked out again; any you typed over in the model stay as typed
  const nv = fc && modelLink.caseValues(fc.id, general());
  if (nv) {
    for (const [k, v] of Object.entries(nv)) if (!differs(state.inputs[k], fc.values[k])) state.inputs[k] = v;
    fc.values = nv;
  }
  if (commit) { snapshot(); save(); }
  syncInputs(); update();
}
modelLink.set = (values) => setShared(values);
modelLink.rederive = () => { if (state.fromCase) setShared({}); };
modelLink.outlook = () => ({ changed: outlookChanges(general(), state.outlook) });
modelLink.outlookAction = outlookAction;
modelLink.current = () => state.fromCase?.id ?? null;
modelLink.area = () => state.subject?.m2 || null;

// ---------- the bar at the top: where you are, and folded parts opened by a link ----------
const TABS = [...document.querySelectorAll('.mtabs a')];
const secOf = (a) => $(a.getAttribute('href').slice(1));
const markTab = () => {
  const y = ($('mbar').getBoundingClientRect().bottom || 0) + 40;
  let cur = TABS[0];
  for (const a of TABS) { const el = secOf(a); if (el && el.getBoundingClientRect().top <= y) cur = a; }
  TABS.forEach((a) => a.classList.toggle('on', a === cur));
};
addEventListener('scroll', () => requestAnimationFrame(markTab), { passive: true });
// a link to a folded part (Savings plan, the audit…) opens it
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || $('modelview').hidden) return;
  const el = $(a.getAttribute('href').slice(1));
  const d = el?.closest('details') || (el?.tagName === 'DETAILS' ? el : null);
  if (d && !d.open) d.open = true;
  if (el && a.closest('.mtabs, .figures')) { e.preventDefault(); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); window.history.replaceState(null, '', a.getAttribute('href')); }
});
$('openall').addEventListener('click', () => {
  const ds = [...document.querySelectorAll('#modelview details.more')], open = !ds.every((d) => d.open);
  ds.forEach((d) => { d.open = open; });
  $('openall').textContent = open ? 'Fold all' : 'Open all';
});
document.addEventListener('click', (e) => { for (const m of document.querySelectorAll('details.menu[open]')) if (!m.contains(e.target)) m.open = false; });

renderInputs();
renderStatic();
update();
showChart(); showHeat();
if (ratesUpdated && !movedToReview) { save(); status(`Market rates updated to ${RATES.label}: F3 ${pc(RATES.values.rateF3)}, F5 ${pc(RATES.values.rateF5)}, fixed ${pc(RATES.values.rateFixed)} at ${RATES.values.bondPriceFixedRepay}, CIBOR ${pc(RATES.values.ciborRate)}, current bidragssatser. Undo brings your previous rates back.`); }
if (movedToReview) { save(); status('The model now starts from the workbook with its errors corrected: bank loan 7.5 %, pledge tax, repairs, 2026 fees and Copenhagen deduction rates. Choose “Workbook as entered” in Preset for the original values.'); }
}
