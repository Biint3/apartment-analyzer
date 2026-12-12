// Current market rates. The app applies them automatically when this file has a newer date than the
// rates you last applied (Undo brings yours back), and "Update to current rates" applies them again.
// To refresh: change the figures and the date, then rebuild.
export const RATES = {
  date: '2026-12-09',
  label: '9 December 2026',
  values: {
    rateF3: 0.0324, // Nykredit market rate, 4 Dec 2026
    rateF5: 0.0335, // Nykredit market rate, 4 Dec 2026
    rateFixed: 0.04, // open 30-year series: 4 % coupon
    bondPriceFixedRepay: 95.7, // 4 % 2059 series, Jyske Bank 9 Dec 2026 (≈ 4.5 % effective)
    bondPriceFixedNoRepay: 95.7, // same series; interest-only series often trade slightly lower
    ciborRate: 0.0258, // CIBOR 3M fixed 14 Sep 2026, valid to 16 Dec 2026 (Jyske Bank)
  },
  // Totalkredit bidragssats for owner-occupied homes with repayment, by loan-to-value band
  // (0-40 %, 40-60 %, 60-80 %), checked 23 Sep 2026; interest-only adds 0.65 % above 60 %.
  bidrag: {
    F3: [0.007, 0.0125, 0.0165],
    F5: [0.005, 0.0105, 0.0145],
    fixed: [0.0045, 0.0085, 0.012],
    interestOnlyAbove60: 0.0065,
  },
  links: [
    ['Realkredit rates and bond prices today', 'https://www.boligklarhed.dk/realkreditrenter'],
    ['Totalkredit rate outlook', 'https://www.totalkredit.dk/boliglan/renteudsigt/'],
    ['Nykredit rate forecast', 'https://www.nykredit.dk/dit-liv/bolig/kurser/renteprognose/'],
    ['CIBOR 3M (Jyske Bank reference rates)', 'https://www.jyskebank.dk/bolig/boliglaan/referencerenter'],
    ['Bidragssatser by lender', 'https://raadtilbolig.dk/dokumentation/bidragssatser/'],
  ],
};

// Bidragssats is charged by band, so the average depends on how much of the price you borrow.
const BANDS = [[0, 0.4], [0.4, 0.6], [0.6, 0.8]];
export function bandAverage(tiers, ltv) {
  const top = Math.min(0.8, Math.max(0, ltv));
  if (top <= 0) return tiers[0];
  return BANDS.reduce((s, [lo, hi], i) => s + Math.max(0, Math.min(hi, top) - lo) * tiers[i], 0) / top;
}

// The model inputs for the current rates, with bidragssats averaged for a realkredit loan-to-value of `ltv`.
export function rateInputs(ltv) {
  const b = RATES.bidrag;
  const io = (b.interestOnlyAbove60 * Math.max(0, Math.min(0.8, ltv) - 0.6)) / Math.max(ltv, 1e-9);
  const out = { ...RATES.values };
  for (const [k, t] of [['F3', b.F3], ['F5', b.F5], ['Fixed', b.fixed]]) {
    const repay = bandAverage(t, ltv);
    out['bidrag' + k + 'Repay'] = +repay.toFixed(6);
    out['bidrag' + k + 'NoRepay'] = +(repay + io).toFixed(6);
  }
  return out;
}
export const RATE_KEYS = Object.keys(rateInputs(0.8));
