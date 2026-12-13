// Checks the engine against the values the workbook computes
// ('30 Year Projection', 'Rent vs Buy', 'Sensitivity'), and pins down the
// places where the engine deliberately differs because the workbook is wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { project, financing, interestRates, irr, saleCashflows, DEFAULTS } from '../js/engine.js';

const close = (a, b, tol = 0.01, msg) =>
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b}, got ${a}`);

// Workbook inputs (DEFAULTS mirror them; the sale year in the workbook is year 3)
const sheet = { ...DEFAULTS, saleYear: 3, countExtraIncome: true };
// The workbook's Rent vs Buy sheet and IRR row leave out the extra income
const sheetNoExtra = { ...sheet, countExtraIncome: false };

test('financing and transaction costs match the workbook', () => {
  const f = financing(sheet);
  close(f.variableLoan, 2480000, 0.01, 'I137');
  close(f.fixedLoan, 0, 0.01, 'I138');
  close(f.bankLoan, 200000, 0.01, 'F135');
  close(f.costs.formation, 22580, 0.01, 'L120');
  close(f.costs.registration, 27850, 0.01, 'L125');
  close(f.transactionCosts, 50430, 0.01, 'L138');
  close(f.upfront, 470430, 0.01, 'I145');
  const r = interestRates(sheet);
  close(r.F3, 0.0349, 1e-9, 'C141');
  close(r.F5, 0.0434, 1e-9, 'C142');
  close(r.fixed, 0.04738, 1e-9, 'C143');
});

test('yearly projection, years 1-3, matches the workbook', () => {
  const { years } = project(sheet);
  const exp = [
    // interest D14, deduction D27, cashOut D55, netCost D31, debt D34, value D42, netProfit D60, lost D30
    [86552, 29081.472, 234818.6666667, 205737.1946667, 2577333.33, 3224000, 90499.4753333, 98270.528],
    [83666.9333333, 28112.0896, 232389.6, 204277.5104, 2474666.67, 3352960, 290548.6249333, 96762.8437333],
    [80781.8666667, 27142.7072, 229965.0933333, 202822.3861333, 2372000, 3487078.4, 499978.8088, 95259.2394667],
  ];
  exp.forEach(([i, d, co, nc, debt, v, np, lost], k) => {
    const y = years[k];
    close(y.interest.total, i, 0.001, `interest y${k + 1}`);
    close(y.deduction, d, 0.001, `deduction y${k + 1}`);
    close(y.cashOut, co, 0.001, `cash out y${k + 1}`);
    close(y.netCost, nc, 0.001, `net cost y${k + 1}`);
    close(y.debt, debt, 0.01, `debt y${k + 1}`);
    close(y.value, v, 0.001, `value y${k + 1}`);
    // the tool also counts the renter's utilities as avoided (the workbook left them out)
    const util = years.slice(0, k + 1).reduce((s, x) => s + x.renterUtil, 0);
    close(y.sale.netProfit - util, np, 0.01, `net profit y${k + 1}`);
    close(y.lostCost, lost, 0.001, `lost cost y${k + 1}`);
  });
  close((years[0].sale.netProfit - years[0].renterUtil) / years[0].sale.invested, 0.1283227882742068, 1e-9, 'D64');
});

test('serial repayment and bank loan schedule match the workbook', () => {
  const { years } = project(sheet);
  close(years[0].principal.variable, 82666.6666667, 0.001, 'D18');
  close(years[0].principal.bank, 20000, 0.001, 'D19');
  close(years[9].principal.bank, 20000, 0.001, 'M19');
  close(years[10].principal.bank, 0, 0.001, 'N19');
  close(years[29].balance.variable, 0, 0.01, 'variable loan repaid after 30 years');
});

test('Rent vs Buy, years 1-2, matches the workbook', () => {
  const { years } = project(sheetNoExtra);
  close(years[0].rvb.invest, 91737.1946667, 0.001, 'D22');
  close(years[0].rvb.contributions, 599801.5946667 - 0.08 * 470430, 0.01, 'contributions');
  close(years[0].rvb.ownerWealth, 596666.67, 0.01, 'D31');
  // The workbook adds the year's saving at year end with no return (D24 = 599,801.59).
  // It is saved month by month, so the tool gives it half a year's return: × √1.08.
  const extra = 91737.1946667 * (Math.sqrt(1.08) - 1);
  close(years[0].rvb.portfolio, 599801.5946667 + extra, 0.001, 'D24 + mid-year return');
  close(years[0].rvb.renterWealth, 583995.1466667 + extra * 0.58, 0.001, 'D26 + mid-year return after tax');
  close(years[0].rvb.advantage, 12671.5233333 - extra * 0.58, 0.01, 'D33 less the mid-year return');
});

test('IRR: workbook timing reproduces 23.07 %, corrected timing differs', () => {
  const { years, financing: f } = project(sheetNoExtra);
  const cf = saleCashflows(years, f, 3);
  // workbook row 62 merges the upfront payment into year 1 and leaves out the renter's utilities
  const u = (i) => years[i].renterUtil;
  const workbookRow = [cf[0] + cf[1] - u(0), cf[2] - u(1), cf[3] - u(2)];
  close(workbookRow[0], -568167.1946667, 0.01, 'D62');
  close(workbookRow[2], 975723.5138667, 0.01, 'F62');
  close(irr(workbookRow), 0.23069923642343704, 1e-6, 'C63');
  const fixed = irr(cf);
  assert.ok(fixed < 0.2307 && fixed > 0.10, `corrected IRR ${fixed}`);
});

test('monthly budget, year 1, matches the workbook (net of salary)', () => {
  const { years } = project(sheet);
  const b = years[0].budget;
  close(b.own.disposable - b.salary, -13478.0995556, 0.001, 'D76 minus salary');
  close(b.rent.disposable - b.salary, -11000, 0.001, 'D88 minus salary');
});

const YEAR5 = 485378.42;
test('BUG FIX: choosing a sale year no longer wipes out later interest', () => {
  // The workbook's interest rows stop after the "Yes" sale year (COUNTIF on row 61)
  // while repayments and ejerudgift continue. Its year-4 interest is therefore 0,
  // and the Rent vs Buy and Sensitivity sheets read these rows.
  const a = project({ ...sheetNoExtra, saleYear: 3 });
  const b = project({ ...sheetNoExtra, saleYear: 10 });
  close(a.years[3].interest.total, 2232000 * 0.0349 + 140000 * 0, 0.01, 'year-4 interest is charged');
  assert.equal(a.years[4].rvb.advantage, b.years[4].rvb.advantage);
  // The workbook reports +600,500 kr at year 5 (C37); with interest charged it is ~496,600 kr
  // (and ~485,400 kr once the renter's monthly saving earns a return in its first year).
  close(a.years[4].rvb.advantage, YEAR5, 1, 'year 5 advantage');
});

test('annuity loans repay fully and front-load interest', () => {
  const { years } = project({ ...sheet, amortization: 'annuity' });
  close(years[29].balance.variable, 0, 0.01);
  const pay = (y) => y.interest.variable + y.principal.variable;
  close(pay(years[0]), pay(years[20]), 0.01, 'level payment');
  assert.ok(years[0].principal.variable < 82666);
});

test('interest-only years delay repayment by 10 years', () => {
  const { years } = project({ ...sheet, interestOnlyYears: 10 });
  assert.equal(years[9].principal.variable, 0);
  close(years[10].principal.variable, 2480000 / 20, 0.01);
});

test('interest-only period of any length, with the interest-only bidragssats', async () => {
  const { interestRates, migrateInputs } = await import('../js/engine.js');
  const res = project({ ...sheet, interestOnlyYears: 5 });
  assert.equal(res.years[4].principal.variable, 0);
  close(res.years[5].principal.variable, 2480000 / 25, 0.01);
  close(res.rates.F3, sheet.rateF3 + sheet.bidragF3NoRepay, 1e-12);
  close(interestRates({ ...sheet, interestOnlyYears: 0 }).F3, sheet.rateF3 + sheet.bidragF3Repay, 1e-12);
  assert.equal(project({ ...sheet, interestOnlyYears: 25 }).years[10].principal.variable > 0, true); // capped at 10
  // inputs saved by the earlier yes/no switch
  assert.deepEqual(migrateInputs({ repayments: false, interestOnlyYears: 10, price: 1 }), { interestOnlyYears: 10, price: 1 });
  assert.deepEqual(migrateInputs({ repayments: true, interestOnlyYears: 10 }), { interestOnlyYears: 0 });
});

test('rate shock applies only after the first F3 reset', () => {
  const { years } = project({ ...sheet, rateShock: 0.02 });
  close(years[2].variableRate, 0.0349, 1e-9);
  close(years[3].variableRate, 0.0549, 1e-9);
});

test('review preset: 2026 fees and Copenhagen deduction rates', async () => {
  const { REVIEW } = await import('../js/engine.js');
  const p = { ...sheet, ...REVIEW };
  const f = financing(p);
  // skøde 1,850 + 0.6 % of 3.1m; pant 2 × 1,825 + 1.25 % of 2.68m
  close(f.costs.registration, 6750 + 1850 + 18600, 0.01, 'registration');
  close(f.costs.pledge, 2 * 1825 + 0.0125 * 2680000, 0.01, 'pledge');
  const y1 = project(p).years[0];
  const interest = 2480000 * 0.0349 + 200000 * 0.075;
  close(y1.deduction, Math.min(interest, 100000) * 0.3219 + Math.max(0, interest - 100000) * 0.2419, 0.01, 'deduction');
});

test('property taxes grow with the property price, the rest of the ejerudgift at its own rate', () => {
  const p = { ...sheet, ejerudgift: 3000, propertyTaxes: 1000, growthEjerudgift: 0.01, propertyGrowth: 0.04 };
  const { years } = project(p);
  close(years[0].costs.ejer, 36000, 1e-6);
  close(years[10].costs.ejer, 24000 * 1.01 ** 10 + 12000 * 1.04 ** 10, 1e-6);
  close(project({ ...p, propertyTaxes: 0 }).years[10].costs.ejer, 36000 * 1.01 ** 10, 1e-6);
});

test('break-even property growth levels buying and renting', async () => {
  const { breakEvenGrowth, REVIEW } = await import('../js/engine.js');
  const p = { ...sheet, ...REVIEW, countExtraIncome: false };
  const g = breakEvenGrowth(p, 10);
  assert.ok(g > 0 && g < p.propertyGrowth);
  close(project({ ...p, propertyGrowth: g }).years[9].rvb.advantage, 0, 1);
});

test('interest-only gain counts the unpaid principal at the investment return', async () => {
  const { interestOnlyGain, DEFAULTS, REVIEW } = await import('../js/engine.js');
  const base = { ...DEFAULTS, ...REVIEW, interestOnlyYears: 10, horizon: 30, saleYear: 20 };
  assert.equal(interestOnlyGain({ ...base, interestOnlyYears: 0 }), null);
  const g = interestOnlyGain(base);
  assert.equal(g.year, 20);
  assert.ok(g.breakEvenReturn > 0 && g.breakEvenReturn < 0.08);
  // above the break-even return it helps buying, below it costs
  assert.ok(interestOnlyGain({ ...base, portfolioReturn: g.breakEvenReturn + 0.02 }).value > 0);
  assert.ok(interestOnlyGain({ ...base, portfolioReturn: g.breakEvenReturn - 0.02 }).value < 0);
});

test('mortgage deed tax is paid only on loans above the seller\'s reused principal', async () => {
  const { financing, DEFAULTS, REVIEW } = await import('../js/engine.js');
  const p = { ...DEFAULTS, ...REVIEW };
  const f0 = financing(p);
  const loans = f0.totalMortgage + f0.bankLoan;
  const f1 = financing({ ...p, pledgeReuse: 1000000 });
  assert.ok(Math.abs(f0.costs.pledge - f1.costs.pledge - 0.0125 * 1000000) < 1e-6);
  assert.ok(Math.abs(f1.pledgeSaved - 12500) < 1e-6);
  const f2 = financing({ ...p, pledgeReuse: loans + 500000 }); // covers everything: only the fixed fees remain
  assert.ok(Math.abs(f2.costs.pledge - 1825 * (f0.bankLoan > 0 ? 2 : 1)) < 1e-6);
});

test('effective loan rate: plain loan without costs equals its rate', async () => {
  const { project, DEFAULTS, REVIEW } = await import('../js/engine.js');
  const zero = { mortgageFeeFixed: 0, mortgageFormationPct: 0, pledgeFeeFixed: 0, pledgeFeePct: 0, bankFeeFixed: 0, bankFeePct: 0, bidragAdjustment: 1 };
  const p = { ...DEFAULTS, ...REVIEW, ...zero, fixedShare: 0, rateShock: 0, maxLtv: 0.8, downPayment: 0.2 * DEFAULTS.price, saleYear: 10, extraRepayment: 0 };
  const r = project(p);
  assert.ok(Math.abs(r.loanRate.beforeTax - r.rates[p.variableType]) < 1e-6);
  assert.ok(r.loanRate.afterTax < r.loanRate.beforeTax);
  // costs raise it, more so when you sell early
  const withFees = project({ ...p, mortgageFeeFixed: 20000 });
  assert.ok(withFees.loanRate.beforeTax > r.loanRate.beforeTax);
  assert.ok(project({ ...p, mortgageFeeFixed: 20000, saleYear: 3 }).loanRate.beforeTax > withFees.loanRate.beforeTax);
});

test('prioritetslån: CIBOR + margin, no bidragssats, follows a rate change from year 2', async () => {
  const { project, interestRates, DEFAULTS, REVIEW } = await import('../js/engine.js');
  const p = { ...DEFAULTS, ...REVIEW, variableType: 'PRIO', ciborRate: 0.02, prioMargin: 0.01, fixedShare: 0 };
  assert.ok(Math.abs(interestRates(p).PRIO - 0.03) < 1e-12);
  const r = project({ ...p, rateShock: 0.01 });
  assert.ok(Math.abs(r.years[0].variableRate - 0.03) < 1e-12);
  assert.ok(Math.abs(r.years[1].variableRate - 0.04) < 1e-12);
  // the interest-only bidragssats doesn't apply
  assert.equal(interestRates({ ...p, interestOnlyYears: 10 }).PRIO, interestRates(p).PRIO);
});

test('current rates: bidragssats averaged over the loan-to-value bands', async () => {
  const { bandAverage, rateInputs, RATES } = await import('../js/rates.js');
  const t = [0.01, 0.02, 0.03];
  assert.equal(bandAverage(t, 0.4), 0.01);
  assert.ok(Math.abs(bandAverage(t, 0.8) - (0.4 * 0.01 + 0.2 * 0.02 + 0.2 * 0.03) / 0.8) < 1e-12);
  const r = rateInputs(0.8);
  assert.equal(r.rateF3, RATES.values.rateF3);
  // interest-only adds the surcharge on the part above 60 %: a quarter of an 80 % loan
  assert.ok(Math.abs(r.bidragF3NoRepay - r.bidragF3Repay - RATES.bidrag.interestOnlyAbove60 / 4) < 1e-6);
  assert.equal(rateInputs(0.5).bidragF3NoRepay, rateInputs(0.5).bidragF3Repay);
});

test('surplus goes to the buyer: buyer invests when owning is cheaper, renter never withdraws', async () => {
  const { project, checks, DEFAULTS, REVIEW } = await import('../js/engine.js');
  // a cheap year for the owner: interest-only plus extra income
  const p = { ...DEFAULTS, ...REVIEW, interestOnlyYears: 10, countExtraIncome: true, rent: 14000, horizon: 30 };
  const r = project({ ...p, surplusTo: 'renter' }), b = project({ ...p, surplusTo: 'buyer' });
  const y1 = r.years[0].rvb, b1 = b.years[0].rvb;
  assert.ok(y1.invest < 0, 'owning is cheaper in year 1');
  assert.equal(b1.renterInvest, 0);
  assert.equal(b1.buyerInvest, -y1.invest);
  assert.ok(b.years.every((y) => y.rvb.renterInvest >= 0));
  // the two ways differ only by tax and timing: close to each other
  const diff = Math.abs(b.years[9].rvb.advantage - r.years[9].rvb.advantage);
  assert.ok(diff < 0.05 * Math.abs(r.years[9].rvb.advantage) + 50000, `diff ${diff}`);
  // savings running out triggers the warning
  const broke = { ...p, surplusTo: 'renter', rent: 40000, downPayment: 0.05 * p.price };
  assert.ok(project(broke).years.some((y) => y.rvb.portfolio < 0));
  assert.ok(checks(broke).some(([lvl, t]) => lvl === 'warning' && /savings run out/.test(t)));
});

test("the renter's deposit: tied up without interest, and the landlord's share lost on moving out", async () => {
  const { project, saleCashflows, DEFAULTS, REVIEW } = await import('../js/engine.js');
  const base = { ...DEFAULTS, ...REVIEW, saleYear: 10, horizon: 10 };
  const none = { ...base, rentDeposit: 0, rentPrepaid: 0, depositKept: 0 };
  const dep = { ...base, rentDeposit: 3, rentPrepaid: 3, depositKept: 0.5 };
  // with no return on investments, only the kept part of the deposit is lost
  const flat = { portfolioReturn: 0, portfolioTax: 0 };
  const a = project({ ...none, ...flat }), b = project({ ...dep, ...flat });
  for (const y of [1, 5, 10]) {
    const lost = 0.5 * 3 * b.years[y - 1].rent / 12;
    assert.ok(Math.abs((b.years[y - 1].rvb.advantage - a.years[y - 1].rvb.advantage) - lost) < 0.01, `year ${y}`);
  }
  // with a return, the money held by the landlord also misses the return: buying gains more
  const c = project(none), d = project(dep);
  const lost10 = 0.5 * 3 * d.years[9].rent / 12;
  assert.ok(d.years[9].rvb.advantage - c.years[9].rvb.advantage > lost10 + 1000);
  // the deposit follows the rent, and the IRR's cash flows count what the buyer avoids
  assert.equal(d.years[0].deposit.start, 6 * dep.rent);
  assert.ok(Math.abs(d.years[9].deposit.held - 6 * d.years[9].rent / 12) < 0.01);
  const cfA = saleCashflows(a.years, a.financing, 10), cfB = saleCashflows(b.years, b.financing, 10);
  const sum = (x) => x.reduce((s, v) => s + v, 0);
  assert.ok(Math.abs((sum(cfB) - sum(cfA)) - 0.5 * 3 * b.years[9].rent / 12) < 0.01);
  assert.ok(d.sale.irr > c.sale.irr);
});
