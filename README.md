# Apartment analyzer: buy or rent a flat in Copenhagen

A browser tool that answers one question: **is buying this flat better than renting and investing the money?**
It is a port of the Excel workbook `RE_DK_Cost_Model_mortgage_vs_rent_v2.xlsx`, with that workbook's
calculation errors fixed (listed below and inside the app).

## Use it

- **No install:** open `dist/apartment-analyzer.html` in a browser (double-click works).
- **From source:** `npm start`, then open <http://localhost:8000>. (ES modules need a server; opening
  `index.html` straight from disk won't work.)
- **Your own numbers:** click **Import .xlsx** and pick your copy of the workbook. All 58 inputs, the
  comparable sales (Sheet3) and the savings tracker (Sheet2) are read **in your browser**; nothing is uploaded.
  Inputs are remembered in the browser's local storage.

The repository holds no personal figures: the salary and savings shown before import are placeholders,
and `.xlsx` files are git-ignored.

## What it shows

| Section | From the workbook | What it answers |
|---|---|---|
| Headline + net wealth chart | Rent vs Buy | When buying pulls ahead of renting and investing, and by how much |
| Key figures | 30 Year Projection | Cash needed up front, monthly outlay, money gone each month vs rent, loans |
| Checks | Audit Findings | Inputs that look wrong (0 % bank loan, 0 kr repairs, missing deed tax…) |
| Monthly | Monthly outcome rows 67–93 | Where each month's money goes; budget left over, buying vs renting |
| Selling year | Rows 42–65 | Net proceeds, net profit, return and IRR for every possible sale year |
| Sensitivity | Sensitivity | Advantage by price growth × year, growth × investment return, rate shock × year |
| Projection | 30 Year Projection | Year-by-year table, copyable as CSV |
| Comparables | Sheet3 | Values the flat from comparable sales indexed to today's market kr/m² |
| Savings plan | Sheet2 | Whether your savings cover the purchase plus a buffer |

New inputs the workbook didn't have: annuity vs straight-line repayment, a rate change at the first
refinancing, association debt paid at purchase, and mortgage deed registration tax.

## Errors found in the workbook

Each formula was rebuilt in `js/engine.js` and checked against the workbook's cached values in
`test/engine.test.mjs` (`npm test`). Years 1–3 reproduce the workbook to the øre; these points differ on purpose:

1. **Choosing a sale year wiped out interest in every later year.** Interest rows 13–15 drop to 0 after the year
   marked "Yes" in row 61, while repayments and ejerudgift continue. Rent vs Buy, Sensitivity and the year-5/10
   results read those rows, so with year 3 selected the year-5 advantage showed 600,500 kr instead of ≈496,600 kr
   and year 10 showed 1,544,531 kr instead of ≈1,168,400 kr. The engine projects the holding path once and
   derives every sale year from it.
2. **Extra income (room rental + Airbnb, 62,000 kr/yr) was in net profit but not in the IRR or Rent vs Buy.**
   One switch now applies it everywhere; it is off by default.
3. **IRR timing.** Row 62 put the purchase and year 1 in the same period, so Excel's `IRR` didn't discount
   year 1 (23.1 %). With the purchase at day 0 the same inputs give 16.1 %.
4. **Review changes noted but not applied.** Notes say repairs 0 → 1,200 kr/month and bank loan 2.5 % → 7.5 %,
   but the cells hold 0 and 0 %. The "Workbook + review fixes" preset applies them.
5. **Mortgage deed registration tax missing** (tinglysningsafgift på pant: 1,825 kr per deed + 1.25 % of the loan,
   ≈37,000 kr here). Now an input, included in the review preset.
6. **Effective interest rate** (row 109) divided by year-end instead of opening debt.
7. **Row 108** subtracts principal in year 1 only.
8. **The Audit Findings sheet is stale** (describes a 3.0M flat, year-5 sale, 5.16 % IRR).

Kept as simplifications, now adjustable: straight-line repayment (Danish realkredit loans are usually annuities),
a constant flex rate, one bidragssats regardless of loan-to-value, the renter's portfolio taxed once at sale, and
the interest-deduction rates (33.6 % / 20.6 % above a 100,000 kr threshold, which is the couple's threshold;
check your own forskudsopgørelse).

## Code

```
index.html            page
css/app.css           styles (light and dark)
js/engine.js          the model: pure functions, no DOM
js/xlsx.js            minimal .xlsx reader + workbook cell map
js/app.js             UI
scripts/build-single.mjs  bundles everything into dist/apartment-analyzer.html
test/engine.test.mjs  checks against the workbook
```

After changing the source, run `npm test` and `npm run build`.

Not financial advice: the result depends heavily on the property growth and investment return you assume.
The sensitivity tables show by how much.
