// Buy-vs-rent engine for a Danish owner-occupied flat (ejerlejlighed).
// A port of the "RE_DK_Cost_Model_mortgage_vs_rent" workbook:
//   '30 Year Projection'  -> project()        (yearly owner cash flows, loans, tax deduction)
//   sale-year block       -> project().years[].sale, irrForSaleYear()
//   'Rent vs Buy'         -> project().years[].rvb
//   'Sensitivity'         -> sensitivity()
//   monthly outcome block -> project().years[].budget
// Pure functions, no DOM: runs in the browser and in Node (tests).

export const DEFAULTS = Object.freeze({
  // Property
  price: 3100000,
  ejerudgift: 3400, // monthly: fællesudgifter + property taxes
  propertyTaxes: 0, // monthly part of the ejerudgift that is property tax; it follows the property's value
  // What the flat is worth when you buy it, the base for its growth; 0 means the price you pay. A bid below
  // the asking price buys the same flat for less, so its value stays at the asking price.
  marketValue: 0,
  heating: 200, // monthly
  water: 200, // monthly
  repairs: 0, // monthly
  growthEjerudgift: 0.01,
  growthHeating: 0.01,
  growthWater: 0.01,
  growthRepairs: 0.01,
  propertyGrowth: 0.04,
  sellerFees: 50000,
  oneOffDebt: 0, // e.g. share of the association's fælleslån paid upfront

  // Financing
  downPayment: 420000,
  maxLtv: 0.8, // realkredit lends up to 80 %
  fixedShare: 0, // share of the realkredit loan taken as 30-year fixed
  variableType: 'F3', // 'F3' | 'F5' | 'PRIO' (bank prioritetslån, e.g. Danske Bolig Fri, Nordea BoligPuls)
  amortization: 'serial', // 'serial' (as the workbook) | 'annuity' (usual in DK)
  loanYearsFixed: 30,
  loanYearsVariable: 30,
  interestOnlyYears: 0, // afdragsfrihed on the realkredit loans, 0..10 years (workbook C137 "No" = 10)
  rateF3: 0.025,
  rateF5: 0.0349,
  rateFixed: 0.04,
  bidragF3NoRepay: 0.0099,
  bidragF3Repay: 0.0099,
  bidragF5NoRepay: 0.007748,
  bidragF5Repay: 0.0085,
  bidragFixedNoRepay: 0.01063,
  bidragFixedRepay: 0.00738,
  bidragAdjustment: 0, // discount on bidragssats, 0..1
  bondPriceFixedNoRepay: 98.61,
  bondPriceFixedRepay: 100,
  rateShock: 0, // percentage points added to the variable rate after its first reset
  // Prioritetslån: 3-month CIBOR plus the bank's margin, no bidragssats, always at par.
  // Margins run 0.5-2.25 points (Forbrugerrådet Tænk); CIBOR 3M was about 2.1 % in mid-2026.
  ciborRate: 0.021,
  prioMargin: 0.01,
  bankRate: 0,
  bankYears: 10,
  extraRepayment: 0, // extra yearly repayment on the variable realkredit loan

  // Transaction costs
  mortgageFeeFixed: 12660,
  mortgageFormationPct: 0.004,
  lawyerFee: 6750,
  deedFeeFixed: 2500,
  deedFeePct: 0.006,
  pledgeFeeFixed: 0, // tinglysningsafgift på pant, per pantebrev (legal: 1,825)
  pledgeFeePct: 0, // (legal: 1.25 % of the loan)
  // Principal of the seller's registered pantebreve that you can reuse: the 1.25 % is paid only on new
  // loans above it (TAL § 5 a, hovedstolsprincippet). The brochure lists it under
  // "Sælgers pant til brug for tinglysningsafgiftsreduktion".
  pledgeReuse: 0,
  bankFeeFixed: 0,
  bankFeePct: 0,
  movingCosts: 0,
  otherCosts: 0,

  // Tax
  deductionRate1: 0.336,
  deductionRate2: 0.206,
  deductionThreshold: 100000,

  // Renting alternative
  rent: 9000, // monthly
  rentGrowth: 0.025,
  renterUtilities: 500, // monthly
  // The renter's deposit (depositum) and prepaid rent (forudbetalt leje), in months of rent: at most 3
  // each by law, held by the landlord without interest and raised with the rent. Prepaid rent pays the
  // last months; of the deposit the landlord keeps the share below for repairs and repainting at move-out.
  // The workbook left them out (0); REVIEW sets the usual Copenhagen terms.
  rentDeposit: 0,
  rentPrepaid: 0,
  depositKept: 0,
  portfolioReturn: 0.08,
  portfolioTax: 0.42,
  // When owning costs less than renting in a year, who invests the difference: 'renter' (the
  // workbook: the renter takes it from savings) or 'buyer' (the buyer invests it in a portfolio)
  surplusTo: 'renter',
  ownerGainTax: 0,

  // Extra income from owning
  roomRental: 3500, // monthly
  airbnb: 20000, // yearly
  countExtraIncome: false, // the workbook counted it in net profit only

  // Monthly budget (placeholder figures; import your own)
  salary: 30000,
  salaryGrowth: 0.04,
  otherFixed: 1500,
  groceries: 2000,

  // Scenario
  saleYear: 3,
  horizon: 30,
});

// Corrections applied by the "Workbook + review fixes" preset.
// Fees and rates checked December 2026:
// - Tinglysningsafgift: deed (skøde) 1,850 kr + 0.6 % of the price; mortgage deed (pant)
//   1,825 kr + 1.25 % of the loan (variable rate cut from 1.45 % on 1 Jan 2026, skat.dk).
// - Interest deduction (negative net capital income) is worth municipal + church tax, plus an
//   8-point nedslag on the first 50,000 kr (100,000 kr for a married couple), PSL § 11.
//   Copenhagen 2026: municipal 23.39 % + church 0.80 % = 24.19 %, and 32.19 % up to the threshold.
//   The workbook's 33.6 % is the national average; its 20.6 % above the threshold has no basis
//   (the national average there is about 25.6 %).
// - Repairs and bank loan rate: the values the workbook's own review notes say were intended.
export const REVIEW = Object.freeze({
  repairs: 1200,
  bankRate: 0.075,
  deedFeeFixed: 1850,
  pledgeFeeFixed: 1825,
  pledgeFeePct: 0.0125,
  deductionRate1: 0.3219,
  deductionRate2: 0.2419,
  rentDeposit: 3,
  rentPrepaid: 3,
  depositKept: 0.5,
});

const sum = (a) => a.reduce((s, x) => s + x, 0);

// Interest-only years on the realkredit loans: whole years, 0 to 10 (the legal maximum).
export const interestOnly = (p) => Math.max(0, Math.min(10, Math.round(p.interestOnlyYears) || 0));

// Inputs saved by earlier versions had repayments: true/false with a fixed 10-year period.
export function migrateInputs(obj) {
  if (!obj || typeof obj !== 'object' || !('repayments' in obj)) return obj;
  const { repayments, ...rest } = obj;
  rest.interestOnlyYears = repayments === false ? (rest.interestOnlyYears ?? 10) : 0;
  return rest;
}

export const loanName = (p) => (p.variableType === 'PRIO' ? 'prioritetslån' : p.variableType);

export function interestRates(p) {
  const adj = 1 - p.bidragAdjustment;
  const repay = interestOnly(p) === 0; // interest-only loans carry the higher "no repayment" bidragssats
  return {
    F3: p.rateF3 + adj * (repay ? p.bidragF3Repay : p.bidragF3NoRepay),
    F5: p.rateF5 + adj * (repay ? p.bidragF5Repay : p.bidragF5NoRepay),
    fixed: p.rateFixed + adj * (repay ? p.bidragFixedRepay : p.bidragFixedNoRepay),
    PRIO: p.ciborRate + p.prioMargin,
  };
}

export function financing(p) {
  const minEquity = (1 - p.maxLtv) * p.price;
  const mortgageNeeded = p.price - Math.max(minEquity, p.downPayment);
  const fixedNeeded = mortgageNeeded * p.fixedShare;
  const bondPrice = interestOnly(p) === 0 ? p.bondPriceFixedRepay : p.bondPriceFixedNoRepay;
  const fixedLoan = (100 * fixedNeeded) / bondPrice; // more bonds sold when price < 100
  const variableLoan = mortgageNeeded * (1 - p.fixedShare);
  const bankLoan = Math.max(0, minEquity - p.downPayment);
  const totalMortgage = fixedLoan + variableLoan;

  const formation = p.mortgageFeeFixed + p.mortgageFormationPct * totalMortgage;
  const registration = p.lawyerFee + p.deedFeeFixed + p.deedFeePct * p.price;
  const pledgeCount = (totalMortgage > 0 ? 1 : 0) + (bankLoan > 0 ? 1 : 0);
  const pledgeBase = Math.max(0, totalMortgage + bankLoan - Math.max(0, p.pledgeReuse || 0));
  const pledge = p.pledgeFeeFixed * pledgeCount + p.pledgeFeePct * pledgeBase;
  const pledgeSaved = p.pledgeFeePct * (totalMortgage + bankLoan - pledgeBase);
  const bankFees = bankLoan > 0 ? p.bankFeeFixed + p.bankFeePct * bankLoan : 0;
  const transactionCosts = formation + registration + pledge + bankFees + p.movingCosts + p.otherCosts;
  const upfront = p.downPayment + transactionCosts + p.oneOffDebt;

  return {
    pledgeBase, pledgeSaved,
    minEquity, mortgageNeeded, fixedLoan, variableLoan, bankLoan, totalMortgage,
    bondDiscount: fixedLoan - fixedNeeded, bondPrice,
    costs: { formation, registration, pledge, bankFees, moving: p.movingCosts, other: p.otherCosts },
    transactionCosts, upfront,
    ltv: totalMortgage / p.price,
  };
}

function deduction(p, interest) {
  return Math.min(interest, p.deductionThreshold) * p.deductionRate1 +
    Math.max(0, interest - p.deductionThreshold) * p.deductionRate2;
}

// Scheduled principal for one loan in year y.
function principal(p, kind, y, balance, original, rate, years, grace) {
  if (balance <= 0 || y <= grace) return 0;
  if (p.amortization === 'annuity') {
    const n = years - (y - 1); // remaining years incl. this one
    if (n <= 0) return balance;
    if (rate === 0) return Math.min(balance, balance / n);
    const pay = (balance * rate) / (1 - (1 + rate) ** -n);
    return Math.min(balance, pay - balance * rate);
  }
  if (kind === 'bank') return y > years ? 0 : Math.min(balance, original / years);
  return Math.min(balance, original / (years - grace));
}

export function project(input) {
  const p = { ...DEFAULTS, ...input };
  const N = Math.max(1, Math.round(p.horizon));
  const f = financing(p);
  const r = interestRates(p);
  const resetAfter = p.variableType === 'F5' ? 5 : p.variableType === 'PRIO' ? 1 : 3; // CIBOR moves every quarter
  const grace = interestOnly(p); // realkredit only; the bank loan repays from year 1, as in the workbook
  const g = (base, rate, y) => base * (1 + rate) ** (y - 1);

  let fixedBal = f.fixedLoan, varBal = f.variableLoan, bankBal = f.bankLoan;
  let cumCost = 0, cumSavings = 0, cumLost = 0, cumPrincipal = 0, cumInterest = 0;
  let port = 0, contrib = 0, bPort = 0, bContrib = 0, tiedPrev = 0;
  const years = [];

  for (let y = 1; y <= N; y++) {
    // Ejendomsværdiskat and grundskyld are set from the public valuation, which follows prices;
    // the rest of the ejerudgift (common charges, association loans) grows at its own rate.
    const taxPart = Math.min(Math.max(0, p.propertyTaxes), p.ejerudgift) * 12;
    const ejer = g(p.ejerudgift * 12 - taxPart, p.growthEjerudgift, y) + g(taxPart, p.propertyGrowth, y);
    const heat = g(p.heating * 12, p.growthHeating, y);
    const water = g(p.water * 12, p.growthWater, y);
    const repairs = g(p.repairs * 12, p.growthRepairs, y);

    const startBal = fixedBal + varBal + bankBal;
    const varRate = r[p.variableType] + (y > resetAfter ? p.rateShock : 0);
    const iFixed = fixedBal * r.fixed;
    const iVar = varBal * varRate;
    const iBank = bankBal * p.bankRate;
    const interest = iFixed + iVar + iBank;

    const pFixed = principal(p, 'fixed', y, fixedBal, f.fixedLoan, r.fixed, p.loanYearsFixed, grace);
    const pVar = principal(p, 'var', y, varBal, f.variableLoan, varRate, p.loanYearsVariable, grace);
    const pBank = principal(p, 'bank', y, bankBal, f.bankLoan, p.bankRate, p.bankYears, 0);
    const extra = Math.min(Math.max(0, varBal - pVar), p.extraRepayment);
    fixedBal = Math.max(0, fixedBal - pFixed);
    varBal = Math.max(0, varBal - pVar - extra);
    bankBal = Math.max(0, bankBal - pBank);
    const principalPaid = pFixed + pVar + pBank + extra;
    const debt = Math.max(0, Math.round((fixedBal + varBal + bankBal) * 100) / 100);

    const ded = deduction(p, interest);
    const rentYear = g(p.rent * 12, p.rentGrowth, y);
    const renterUtil = g(p.renterUtilities * 12, p.growthHeating, y);
    const extraIncome = p.countExtraIncome ? p.roomRental * 12 + p.airbnb : 0;

    // Owner yearly cash out (row 55) and the unrecoverable part (row 30)
    const cashOut = interest + principalPaid + ejer + heat + water + repairs;
    const lostCost = interest - ded + ejer; // interest after deduction + ejerudgift
    const netCost = cashOut - ded; // row 31

    const value = (p.marketValue > 0 ? p.marketValue : p.price) * (1 + p.propertyGrowth) ** y;
    // A fixed loan is paid off by buying its bonds back: below par that costs less than the debt.
    // Assumes the bond price is unchanged when you sell (rates as today).
    const redeem = Math.max(0, Math.round((fixedBal * Math.min(1, f.bondPrice / 100) + varBal + bankBal) * 100) / 100);
    const proceeds = value - redeem - p.sellerFees;

    cumCost += cashOut;
    cumSavings += ded + rentYear + renterUtil + extraIncome;
    cumLost += lostCost;
    cumPrincipal += principalPaid;
    cumInterest += interest;
    const netProfit = proceeds + cumSavings - f.upfront - cumCost;
    const invested = f.upfront + cumCost;

    // The renter's deposit and prepaid rent: paid at the start, raised with the rent each year,
    // and on moving out the prepaid rent and the deposit less the part the landlord keeps come back
    const months = Math.max(0, p.rentDeposit || 0) + Math.max(0, p.rentPrepaid || 0);
    const kept = Math.min(1, Math.max(0, p.depositKept || 0));
    const tied = months * rentYear / 12;
    const tiedStart = months * p.rent; // at move-in, before year 1
    const topUp = y === 1 ? tied - tiedStart : tied - tiedPrev;
    tiedPrev = tied;
    const depositBack = tied - kept * Math.max(0, p.rentDeposit || 0) * rentYear / 12;

    // Rent vs buy: renter invests the upfront cash (less the deposit) and every year's difference
    const ownerNet = cashOut - ded - extraIncome;
    const renterCost = rentYear + renterUtil + topUp;
    const invest = ownerNet - renterCost; // what owning costs more than renting this year
    // Both households spend the same: whoever pays less invests the difference. With surplusTo
    // 'renter' the renter also takes it out of savings in years when owning costs less.
    const toBuyer = p.surplusTo === 'buyer';
    const renterInvest = toBuyer ? Math.max(0, invest) : invest;
    const buyerInvest = toBuyer ? Math.max(0, -invest) : 0;
    // saved month by month, so on average it earns half a year's return
    const mid = Math.sqrt(1 + p.portfolioReturn);
    port = (y === 1 ? f.upfront - tiedStart : port) * (1 + p.portfolioReturn) + renterInvest * mid;
    contrib = (y === 1 ? f.upfront - tiedStart : contrib) + renterInvest;
    bPort = bPort * (1 + p.portfolioReturn) + buyerInvest * mid;
    bContrib += buyerInvest;
    const renterWealth = port - p.portfolioTax * Math.max(0, port - contrib) + depositBack;
    const buyerPortfolio = bPort - p.portfolioTax * Math.max(0, bPort - bContrib);
    const ownerWealth = proceeds - p.ownerGainTax * Math.max(0, value - p.price) + buyerPortfolio;

    // Monthly budget
    const sal = g(p.salary, p.salaryGrowth, y);
    const ownDisposable = sal + ded / 12 + (p.countExtraIncome ? p.roomRental + p.airbnb / 12 : 0) -
      (interest + ejer) / 12 - principalPaid / 12 - (heat + water + repairs) / 12 - p.otherFixed;
    const rentDisposable = sal - rentYear / 12 - renterUtil / 12 - p.otherFixed;

    years.push({
      year: y,
      costs: { ejer, heat, water, repairs },
      interest: { fixed: iFixed, variable: iVar, bank: iBank, total: interest },
      principal: { fixed: pFixed, variable: pVar, bank: pBank, extra, total: principalPaid },
      balance: { fixed: fixedBal, variable: varBal, bank: bankBal },
      variableRate: varRate,
      deduction: ded,
      cashOut, netCost, lostCost, rent: rentYear, renterUtil, extraIncome,
      deposit: { start: tiedStart, held: tied, topUp, back: depositBack, kept: tied - depositBack },
      debt, redeem, value, proceeds, equityGain: value - p.price,
      // interest after deduction / debt at the start of the year (the workbook divided by the year-end debt)
      effectiveRate: startBal >= 1 ? (interest - ded) / startBal : 0,
      cum: { cost: cumCost, savings: cumSavings, lost: cumLost, principal: cumPrincipal, interest: cumInterest },
      sale: { netProfit, invested, roi: netProfit / invested, roiPerYear: netProfit / invested / y },
      rvb: { ownerNet, renterCost, invest, renterInvest, buyerInvest, portfolio: port, contributions: contrib, buyerPortfolio: bPort, buyerPortfolioAfterTax: buyerPortfolio, renterWealth, ownerWealth, advantage: ownerWealth - renterWealth },
      budget: {
        salary: sal,
        own: { disposable: ownDisposable, available: ownDisposable - p.groceries },
        rent: { disposable: rentDisposable, available: rentDisposable - p.groceries },
        delta: ownDisposable - rentDisposable,
      },
    });
  }

  const breakEven = years.find((y) => y.rvb.advantage > 0)?.year ?? null;
  const S = Math.min(Math.max(1, Math.round(p.saleYear)), N);
  return {
    params: p, financing: f, rates: r, years, breakEven,
    saleYear: S,
    sale: { ...years[S - 1].sale, irr: irrForSaleYear(years, f, S), cashflows: saleCashflows(years, f, S) },
    loanRate: loanRate(years, f, S),
    totals: {
      interest: years[N - 1].cum.interest,
      interestAndFees: years[N - 1].cum.interest + f.transactionCosts + p.sellerFees,
    },
  };
}

// Equity cash flows when selling at the end of year S (workbook row 62).
// t=0 pays the upfront cash; each year t pays the owner cash out and "receives" the
// rent avoided + interest deduction (+ extra income); year S adds the net proceeds.
// The workbook put the upfront cash and year 1 in the same period, which makes
// Excel's IRR treat year 1 as undiscounted; here the upfront cash sits at t=0.
export function saleCashflows(years, f, S) {
  // the renter's deposit and prepaid rent avoided, and what the renter would have had back on moving out
  const dep = (i) => years[i].deposit || { start: 0, topUp: 0, back: 0 };
  const cf = [-f.upfront + dep(0).start];
  for (let i = 0; i < S; i++) {
    const y = years[i];
    let c = -y.cashOut + y.deduction + y.rent + y.renterUtil + y.extraIncome + dep(i).topUp; // rent and the renter's utilities avoided
    if (i === S - 1) c += y.proceeds - dep(i).back;
    cf.push(c);
  }
  return cf;
}

// All-in yearly cost of the loans as one rate, until you sell: the cash the loans give you
// (after the bond price, realkredit and bank fees and the mortgage deed tax) against every
// payment of interest, bidragssats and principal, and the debt repaid when you sell.
// afterTax nets the interest deduction from each year's payment.
export function loanRate(years, f, S) {
  const cash = f.mortgageNeeded + f.bankLoan - f.costs.formation - f.costs.pledge - f.costs.bankFees;
  if (!(f.mortgageNeeded + f.bankLoan > 0) || !(cash > 0)) return null;
  const flows = (tax) => [cash, ...years.slice(0, S).map((y, i) =>
    -(y.interest.total - (tax ? y.deduction : 0)) - y.principal.total - (i === S - 1 ? y.redeem : 0))];
  return { afterTax: irr(flows(true)), beforeTax: irr(flows(false)), years: S };
}

// Every loan type through the same inputs: effective rate after tax until you sell, the same if
// variable rates rise `stress` at their first reset, payments in year 1 and the buying advantage.
export const LOAN_OPTIONS = [
  { key: 'fixed', name: '30-year fixed', set: { fixedShare: 1 } },
  { key: 'mix', name: 'Half fixed, half F5', set: { fixedShare: 0.5, variableType: 'F5' } },
  { key: 'F5', name: 'F5', set: { fixedShare: 0, variableType: 'F5' } },
  { key: 'F3', name: 'F3', set: { fixedShare: 0, variableType: 'F3' } },
  { key: 'PRIO', name: 'Prioritetslån (bank)', set: { fixedShare: 0, variableType: 'PRIO' } },
];
export function compareLoans(input, stress = 0.02) {
  const p = { ...DEFAULTS, ...input };
  const out = [];
  for (const o of LOAN_OPTIONS) {
    for (const io of [0, 10]) {
      const q = { ...p, ...o.set, interestOnlyYears: io };
      const r = project(q), s = project({ ...q, rateShock: p.rateShock + stress });
      const S = r.saleYear, y1 = r.years[0];
      out.push({
        key: o.key, io, name: o.name + (io ? ', 10 years interest-only' : ''), set: { ...o.set, interestOnlyYears: io },
        rate: r.loanRate?.afterTax ?? null, rateBefore: r.loanRate?.beforeTax ?? null, stressed: s.loanRate?.afterTax ?? null,
        monthly: (y1.cashOut - y1.deduction) / 12, interestMonthly: (y1.interest.total - y1.deduction) / 12,
        advantage: r.years[S - 1].rvb.advantage, year: S,
        current: (q.fixedShare === p.fixedShare) && (q.fixedShare === 1 || q.variableType === p.variableType) && interestOnly(q) === interestOnly(p),
      });
    }
  }
  return out;
}

export function irrForSaleYear(years, f, S) {
  return irr(saleCashflows(years, f, S));
}

// Excel IRR: first flow at t=0. Newton with a bisection fallback.
export function irr(cf) {
  const npv = (r) => cf.reduce((s, c, t) => s + c / (1 + r) ** t, 0);
  if (!cf.some((c) => c > 0) || !cf.some((c) => c < 0)) return null;
  let r = 0.1;
  for (let i = 0; i < 100; i++) {
    const v = npv(r);
    const d = cf.reduce((s, c, t) => s - (t * c) / (1 + r) ** (t + 1), 0);
    if (!d) break;
    const next = r - v / d;
    if (!isFinite(next) || next <= -0.999) break;
    if (Math.abs(next - r) < 1e-12) return next;
    r = next;
  }
  let lo = -0.99, hi = 10;
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

// Advantage of buying (DKK) on a grid. rows/cols name parameter keys.
export function sensitivity(input, rowKey, rowValues, colKey, colValues, pick) {
  return rowValues.map((rv) => colValues.map((cv) => {
    const q = { ...input, [rowKey]: rv };
    if (colKey !== 'year') q[colKey] = cv;
    const res = project(q);
    return pick(res, colKey === 'year' ? cv : null);
  }));
}

// Plain-language checks on the inputs (things the workbook's own audit flagged).
// Yearly property price growth at which buying and renting end level after `year` years (null if outside -10..+20 %).
export function breakEvenGrowth(input, year) {
  const p = { ...DEFAULTS, ...input };
  const Y = Math.min(Math.max(1, Math.round(year)), Math.max(1, Math.round(p.horizon)));
  const adv = (g) => project({ ...p, propertyGrowth: g }).years[Y - 1].rvb.advantage;
  let lo = -0.1, hi = 0.2;
  if (adv(lo) > 0 || adv(hi) < 0) return null;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (adv(m) > 0) hi = m; else lo = m; }
  return (lo + hi) / 2;
}

// What the interest-only period is worth against repaying from year 1, when you sell,
// and the investment return at which it stops paying (null if outside 0..20 %).
// The year results are compared at: "Sell at the end of year", capped at "Years to project".
export const sellYear = (p) => Math.min(Math.max(1, Math.round(p.saleYear)), Math.max(1, Math.round(p.horizon)));

export function interestOnlyGain(input) {
  const p = { ...DEFAULTS, ...input };
  if (!interestOnly(p)) return null;
  const year = sellYear(p);
  const diff = (q) => {
    const a = project(q).years, b = project({ ...q, interestOnlyYears: 0 }).years;
    return a[year - 1].rvb.advantage - b[year - 1].rvb.advantage;
  };
  const value = diff(p);
  let lo = 0, hi = 0.2, breakEvenReturn = null;
  const dLo = diff({ ...p, portfolioReturn: lo }), dHi = diff({ ...p, portfolioReturn: hi });
  if (Math.sign(dLo) !== Math.sign(dHi)) {
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (Math.sign(diff({ ...p, portfolioReturn: mid })) === Math.sign(dLo)) lo = mid; else hi = mid;
    }
    breakEvenReturn = (lo + hi) / 2;
  }
  return { year, value, breakEvenReturn };
}

export function checks(input) {
  const p = { ...DEFAULTS, ...input };
  const f = financing(p);
  const out = [];
  if (p.downPayment < 0.05 * p.price) out.push(['serious', `Down payment is below the legal 5 % minimum (${Math.round(0.05 * p.price).toLocaleString('en-GB')} kr).`]);
  if (f.bankLoan > 0 && p.bankRate === 0) out.push(['warning', 'The bank loan (boliglån) is priced at 0 %. Banks typically charge several points above the realkredit rate.']);
  if (p.repairs === 0) out.push(['warning', 'Repairs are set to 0 kr. Interior upkeep is rarely zero over 30 years.']);
  if (p.pledgeFeePct === 0) out.push(['warning', `Mortgage deed registration tax (tinglysningsafgift på pant, 1,825 kr + 1.25 % of the loan) is not included: about ${Math.round(1825 * (f.bankLoan > 0 ? 2 : 1) + 0.0125 * (f.totalMortgage + f.bankLoan)).toLocaleString('en-GB')} kr.`]);
  if (p.deductionRate1 - p.deductionRate2 > 0.085) out.push(['warning', `The interest deduction above the threshold (${(p.deductionRate2 * 100).toFixed(1)} %) should be 8 points below the rate up to it (${(p.deductionRate1 * 100).toFixed(1)} %): municipal plus church tax. Copenhagen 2026: 32.19 % up to the threshold, 24.19 % above (31.39 % / 23.39 % outside the church).`]);
  if (p.deedFeeFixed !== 1850) out.push(['info', `The fixed fee for registering the deed (skøde) is 1,850 kr, not ${p.deedFeeFixed.toLocaleString('en-GB')} kr.`]);
  if (p.deductionThreshold >= 100000) out.push(['info', 'The 100,000 kr interest-deduction threshold is for a married couple (spouses can share it). A single person, or an unmarried couple each deducting their own interest, gets 50,000 kr each.']);
  const io = interestOnly(p);
  if (io > 0) {
    const ys = project(p).years;
    if (ys.length > io) {
      const jump = (ys[io].interest.total + ys[io].principal.total - ys[io - 1].interest.total - ys[io - 1].principal.total) / 12;
      out.push(['info', `Interest-only for ${io} year${io > 1 ? 's' : ''}: the realkredit debt isn't reduced meanwhile, and loan payments rise by about ${Math.round(jump).toLocaleString('en-GB')} kr a month in year ${io + 1}. Interest-only loans also carry a higher bidragssats.`]);
    }
    const gain = interestOnlyGain(p);
    if (gain) {
      const kr = (v) => Math.round(Math.abs(v) / 1000) * 1000;
      out.push(['info', `What interest-only assumes: the principal you don't repay stays with you, and the comparison counts it as invested at the investment return (${(p.portfolioReturn * 100).toFixed(1)} %, gains taxed ${(p.portfolioTax * 100).toFixed(0)} %) while it keeps costing you loan interest. After ${gain.year} years that ${gain.value >= 0 ? 'adds' : 'takes'} ${kr(gain.value).toLocaleString('en-GB')} kr ${gain.value >= 0 ? 'to' : 'from'} buying compared with repaying from year 1.${gain.breakEvenReturn != null ? ` It pays off only if you actually invest the money you don't repay and the return stays above about ${(gain.breakEvenReturn * 100).toFixed(1)} % a year.` : ''}`]);
    }
  }
  const all = project(p).years;
  const neg = all.find((y) => y.rvb.portfolio < 0);
  if (neg) out.push(['warning', `The renter's savings run out in year ${neg.year} (${Math.round(neg.rvb.portfolio).toLocaleString('en-GB')} kr): owning costs so much less than renting that the renter can't match it from savings, and from then on the comparison assumes the renter borrows at the investment return. Choose “The buyer invests the difference” under Renting instead.`]);
  if (p.rateShock === 0 && p.horizon > 3) out.push(['info', `The ${loanName(p)} rate is held constant for ${p.horizon} years. Try a rate change to see the risk.`]);
  if (p.variableType === 'PRIO') out.push(['info', `Prioritetslån: CIBOR ${(p.ciborRate * 100).toFixed(2)} % + ${(p.prioMargin * 100).toFixed(2)} % bank margin, reset every quarter, no bidragssats and no bond price, and extra repayments cost nothing. Unlike realkredit, the bank can call the loan, and it can raise its margin. Choosing interest-only usually adds to the margin.`]);
  const H = sellYear(p);
  const be = breakEvenGrowth(p, H);
  if (be != null) out.push([p.propertyGrowth - be < 0.01 ? 'warning' : 'info', `The result rests on the flat's price: after ${H} years buying beats renting only if prices rise more than ${(be * 100).toFixed(1)} % a year. You assume ${(p.propertyGrowth * 100).toFixed(1)} %; with about ${Math.round(p.price / Math.max(1, f.upfront))}× leverage on your cash, each point of growth moves the result a lot.`]);
  if (p.propertyGrowth > p.rentGrowth + 0.005 && p.horizon >= 10) {
    const N = Math.round(p.horizon);
    const now = p.price / (p.rent * 12), then = (p.price * (1 + p.propertyGrowth) ** N) / (p.rent * 12 * (1 + p.rentGrowth) ** (N - 1));
    out.push(['info', `Prices grow faster than rents for all ${N} years: the flat would cost ${then.toFixed(0)} years of rent at the end against ${now.toFixed(0)} today. Over long periods prices and rents tend to move together.`]);
  }
  if (p.pledgeReuse === 0 && p.pledgeFeePct > 0) out.push(['info', `If the seller has mortgages on the flat, you pay the ${(p.pledgeFeePct * 100).toFixed(2).replace(/0$/, '')} % mortgage deed tax only on loans above their principal (up to ${Math.round(p.pledgeFeePct * (f.totalMortgage + f.bankLoan)).toLocaleString('en-GB')} kr saved). The brochure lists them under “Sælgers pant til brug for tinglysningsafgiftsreduktion”; enter the total under Purchase costs.`]);
  if (p.propertyTaxes === 0) out.push(['info', 'Property taxes (ejendomsværdiskat and grundskyld) follow the public valuation, so they rise with prices. Enter the tax part of the ejerudgift under Property to let it grow with the flat\'s value; brochure cases fill it in.']);
  return out;
}
