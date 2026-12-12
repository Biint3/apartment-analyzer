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

## Analysis cases: one per sales brochure

Open **Analysis cases** at the top and add the PDF of a *salgsopstilling* (the DE standard sales brochure
for an ejerlejlighed, used by home, danbolig, Nybolig, EDC and others). Several PDFs at once, or drag them
onto the page. Each one becomes a case:

- **Read from the brochure:** address, price, ejerudgift and its items, the cash-at-purchase items,
  BBR and tinglyst area, year built, energy label, public valuation, heating cost, the association's debt
  outside the price, announced levies, renting-out and pet rules, preservation value, the broker's
  standard financing.
- **Analysed with your model:** the flat's price, ejerudgift, heating, one-off costs and the brochure's
  own fees run through your loans, tax and rent assumptions: cash needed, the first month after the interest
  deduction, the advantage over renting after 10 years, break-even year, IRR, price per m², price against
  the public valuation, and the ejerudgift split into taxes, common charges and association loans.
- **Points to check:** debt outside the price not yet stated, announced levies, kassekredit, estimated
  figures, preliminary taxes, poor energy label, rental restrictions, preservation value.
- **Map:** every case is pinned, looked up by address in DAWA, the Danish address register. When that
  can't be reached the pin goes to the postcode centre. Drag a pin or use *Place on map* to correct it.
  The street map uses OpenStreetMap/CARTO tiles; without network access it falls back to a coastline outline.
- **Edit:** every field can be corrected and the analysis updates. Status (new, shortlisted, viewing,
  bid, rejected) and notes. Delete with undo. Sort the comparison table by any column. *Open in the model*
  loads a case into the main model for the full projection.

Cases are stored in your browser. *Export cases* and *Import cases* move them between browsers as JSON.
The PDFs are read in your browser; only the street address is sent, to DAWA.

New inputs the workbook didn't have: an interest-only period of 0–10 years (the workbook's Repayments Yes/No switch fixed it at 10), annuity vs straight-line repayment, a rate change at the first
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
5. **Mortgage deed registration tax missing** (tinglysningsafgift på pant: 1,825 kr per deed + 1.25 % of the loan
   since 1 January 2026, ≈37,000 kr here). The deed (skøde) fixed fee is 1,850 kr, not 2,500 kr. Now inputs,
   with the 2026 fees in the review preset.
5b. **Interest deduction rates.** The deduction is worth municipal + church tax, plus an 8-point nedslag on the first
   50,000 kr (100,000 kr for a married couple). The workbook's 33.6 % is the national average and 20.6 % above the
   threshold has no basis (the national figure is ≈25.6 %). Copenhagen 2026: 32.19 % / 24.19 % with church tax,
   31.39 % / 23.39 % without. The review preset uses the Copenhagen rates with church tax.
6. **Effective interest rate** (row 109) divided by year-end instead of opening debt.
7. **Row 108** subtracts principal in year 1 only.
8. **The Audit Findings sheet is stale** (describes a 3.0M flat, year-5 sale, 5.16 % IRR).

Kept as simplifications, now adjustable: straight-line repayment (Danish realkredit loans are usually annuities),
a constant flex rate, one bidragssats regardless of loan-to-value, and the renter's portfolio taxed once at sale.

Tax and fee figures were checked in December 2026 (skat.dk, Den Juridiske Vejledning, Personskatteloven § 11,
Københavns Kommune). The 2027 finance-bill agreement proposes a cap on deductible negative capital income of
150,000 kr (single) / 300,000 kr (married), apparently from 2028; it would not bite at this loan size.

## Code

```
index.html            page
css/app.css           styles (light and dark)
js/engine.js          the model: pure functions, no DOM
js/xlsx.js            minimal .xlsx reader + workbook cell map
js/app.js             model view
js/brochure.js        salgsopstilling reader: pdf.js text -> lines -> fields (no DOM)
js/cases-core.js      analysis of a case with the engine: pure functions
js/cases.js           analysis cases view: upload, table, map, editing
js/basemap.js         Copenhagen coastline (Natural Earth, public domain), the offline map
js/bus.js             link between the two views
vendor/               Leaflet 1.9.4 and pdf.js 3.11.174 (licences alongside)
scripts/build-single.mjs  bundles everything into dist/apartment-analyzer.html
test/engine.test.mjs  checks against the workbook
test/brochure.test.mjs, test/cases.test.mjs  parser and case analysis, on a made-up brochure
```

After changing the source, run `npm test` and `npm run build`.

Not financial advice: the result depends heavily on the property growth and investment return you assume.
The sensitivity tables show by how much.
