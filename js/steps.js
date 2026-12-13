// How far one press of an arrow (the box's own arrows or the keyboard's ↑ ↓) moves each input, in the
// units the box shows (kr, % or years); Shift moves ten steps. Chosen per field to land on values that
// occur in practice: prices in 25,000s, monthly costs in 50s or 100s, growth and returns in quarter
// points, bond rates in 0.05 points, coupons in half points, realkredit terms in 5 years.
export const STEPS = {
  // Property
  price: 25000, ejerudgift: 100, propertyTaxes: 50, heating: 50, water: 25, repairs: 100,
  sellerFees: 5000, oneOffDebt: 5000,
  // Loans
  downPayment: 10000, maxLtv: 5, fixedShare: 10, interestOnlyYears: 1, extraRepayment: 5000,
  bankYears: 1, loanYearsVariable: 5, loanYearsFixed: 5,
  // Long-run assumptions
  propertyGrowth: 0.25, rent: 250, rentGrowth: 0.25, portfolioReturn: 0.25, rateShock: 0.25,
  growthEjerudgift: 0.25, growthHeating: 0.25, growthWater: 0.25, growthRepairs: 0.25,
  // Rates: bond yields and CIBOR move in hundredths, a fixed loan's coupon in half points
  rateF3: 0.05, rateF5: 0.05, rateFixed: 0.5, ciborRate: 0.05, prioMargin: 0.05, bankRate: 0.25,
  // Bidragssats (a few tenths of a point) and bond prices (around 100)
  bidragF3Repay: 0.05, bidragF3NoRepay: 0.05, bidragF5Repay: 0.05, bidragF5NoRepay: 0.05,
  bidragFixedRepay: 0.05, bidragFixedNoRepay: 0.05, bidragAdjustment: 5,
  bondPriceFixedRepay: 0.1, bondPriceFixedNoRepay: 0.1,
  // Purchase costs
  mortgageFeeFixed: 500, mortgageFormationPct: 0.05, lawyerFee: 500, deedFeeFixed: 50, deedFeePct: 0.05,
  pledgeFeeFixed: 25, pledgeFeePct: 0.05, pledgeReuse: 10000, bankFeeFixed: 500, bankFeePct: 0.05,
  movingCosts: 1000, otherCosts: 1000,
  // Tax: deduction rates are set by the municipality to the hundredth; gains tax in whole points
  deductionRate1: 0.1, deductionRate2: 0.1, ownerGainTax: 1, portfolioTax: 1,
  // Renting, extra income, budget
  renterUtilities: 50, roomRental: 250, airbnb: 1000, rentDeposit: 1, rentPrepaid: 1, depositKept: 5,
  salary: 500, salaryGrowth: 0.25, otherFixed: 100, groceries: 100,
  // Time frame
  saleYear: 1, horizon: 1,
};

// Where the arrows stop (display units). Everything not listed stops at 0, except the inputs that
// can be negative (a fall in prices, a cut in rates). Each lower limit is a multiple of the step, so the
// box's own arrows, which count from it, land on round values too.
export const STEP_LIMITS = {
  maxLtv: [0, 80], fixedShare: [0, 100], interestOnlyYears: [0, 10], bidragAdjustment: [0, 100],
  bankYears: [1, 30], loanYearsVariable: [5, 30], loanYearsFixed: [5, 30],
  bondPriceFixedRepay: [50, 110], bondPriceFixedNoRepay: [50, 110],
  deductionRate1: [0, 60], deductionRate2: [0, 60], ownerGainTax: [0, 100], portfolioTax: [0, 100],
  saleYear: [1, 40], horizon: [1, 40], rentDeposit: [0, 3], rentPrepaid: [0, 3], depositKept: [0, 100],
};
const NEGATIVE = new Set(['propertyGrowth', 'rentGrowth', 'portfolioReturn', 'rateShock', 'salaryGrowth',
  'growthEjerudgift', 'growthHeating', 'growthWater', 'growthRepairs']);
export const stepLimits = (k) => STEP_LIMITS[k] || (NEGATIVE.has(k) ? [-100, Infinity] : [0, Infinity]);

// One step up or down from v, landing on a multiple of the step (3.24 % up by 0.05 gives 3.25, not 3.29)
export function nudge(v, step, dir, [lo, hi] = [-Infinity, Infinity]) {
  const n = (Number(v) || 0) / step;
  const r = dir > 0 ? Math.floor(n + 1e-9) + 1 : Math.ceil(n - 1e-9) - 1;
  return Math.min(hi, Math.max(lo, +(r * step).toFixed(6)));
}
