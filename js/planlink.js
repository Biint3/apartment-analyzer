// A flat as a home in the future-money plan (plan.kontoro.app): its "#home=" link.
// Format (version 1): base64url of UTF-8 JSON { v, from, rent, home }, where home holds future-money's
// Home fields in its units (DKK, today's money, rates as decimals, ISO dates). The plan's reader keeps
// only fields it knows and checks each one (future-money docs/HOME_LINK.md).
import { financing, interestOnly } from './engine.js';

export const PLAN_URL = 'https://plan.kontoro.app/';
const EVS = /ejendomsværdiskat|boligskat/i;
const GRUND = /grundskyld|ejendomsskat/i;
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const iso = (y, m) => `${y}-${String(m).padStart(2, '0')}-01`;

// The model's loan as one realkredit loan of the plan: the larger part decides fixed or variable.
function loanOf(q) {
  const adj = 1 - (q.bidragAdjustment || 0), repay = interestOnly(q) === 0;
  if (q.fixedShare >= 0.5) {
    return { rateType: 'fixed', mortgageRate: q.rateFixed, bidrag: r4(adj * (repay ? q.bidragFixedRepay : q.bidragFixedNoRepay)), mortgageTerm: q.loanYearsFixed };
  }
  const shock = q.rateShock || 0;
  if (q.variableType === 'PRIO') {
    const rate = q.ciborRate + q.prioMargin; // a bank prioritetslån: resets quarterly, no bidragssats
    return { rateType: 'variable', resetYears: 1, mortgageRate: r4(rate), rateLater: r4(rate + shock), bidrag: 0, mortgageTerm: q.loanYearsVariable };
  }
  const five = q.variableType === 'F5', rate = five ? q.rateF5 : q.rateF3;
  const bidrag = five ? (repay ? q.bidragF5Repay : q.bidragF5NoRepay) : (repay ? q.bidragF3Repay : q.bidragF3NoRepay);
  return { rateType: 'variable', resetYears: five ? 5 : 3, mortgageRate: r4(rate), rateLater: r4(rate + shock), bidrag: r4(adj * bidrag), mortgageTerm: q.loanYearsVariable };
}

// q: the flat's model inputs (caseInputs), c: the case, years: when the model sells, today: a Date.
export function planHome(c, q, years, today = new Date()) {
  const f = financing(q), price = q.price;
  // take over on the first of the month three months ahead, sell after the years the model looks at
  const m0 = today.getFullYear() * 12 + today.getMonth() + 3;
  const by = Math.floor(m0 / 12), bm = (m0 % 12) + 1;
  const items = c.d?.ejerudgift || [];
  const sum = (re) => items.filter((i) => re.test(i.label)).reduce((s, i) => s + (i.amount || 0), 0);
  let evsYear = sum(EVS), grundYear = sum(GRUND);
  const taxesYear = (q.propertyTaxes || 0) * 12;
  const taxes = {};
  if (evsYear > 0 || grundYear > 0) Object.assign(taxes, { evsYear: Math.round(evsYear), grundYear: Math.round(grundYear) });
  // the taxes as one amount: all as ejendomsværdiskat, and no land tax worked out on top
  else if (taxesYear > 0) Object.assign(taxes, { evsYear: Math.round(taxesYear), grundYear: 0, landShare: 0 });
  // the plan adds the deed and mortgage registration taxes itself; everything else bought is here
  const reuse = Math.min(Math.max(0, q.pledgeReuse || 0), f.totalMortgage + f.bankLoan) * 0.0125;
  const other = f.costs.formation + q.lawyerFee + f.costs.bankFees + f.costs.moving + f.costs.other + (q.oneOffDebt || 0) - reuse;
  const home = {
    name: String(c.f.address || 'Flat').replace(/\.$/, '').slice(0, 40),
    country: 'dk', use: 'home', ownedNow: false,
    buyDate: iso(by, bm), sell: true, sellDate: iso(by + years, bm),
    price: Math.round(price),
    downPct: r4(q.downPayment / price),
    mortgagePct: r4(f.mortgageNeeded / price),
    ...loanOf(q),
    ioYears: interestOnly(q),
    ...(q.bankRate > 0 ? { bankRate: r4(q.bankRate) } : {}),
    bankTerm: Math.max(1, Math.round(q.bankYears || 10)),
    appreciation: r4(q.propertyGrowth),
    ownerCosts: Math.round(Math.max(0, q.ejerudgift - (q.propertyTaxes || 0))),
    utilities: Math.round((q.heating || 0) + (q.water || 0)),
    maintenance: r4(((q.repairs || 0) * 12) / price),
    ...taxes,
    otherClosing: Math.round(Math.max(0, other)),
    sellCostPct: r4((q.sellerFees || 0) / price),
  };
  return { v: 1, from: 'apartment-analyzer', rent: Math.round(q.rent || 0), home };
}

const b64url = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const planUrl = (payload) => `${PLAN_URL}#home=${b64url(JSON.stringify(payload))}`;
