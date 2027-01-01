# Analysing brochures into information sheets

How to turn a flat's sales brochure (salgsopstilling), and any reports that come with it, into a full
information sheet in the app. The sheet is written by Claude, in a chat or a Claude Code session on the
owner's subscription; the app itself has no AI and calls none. Follow this every time new or updated
brochures arrive.

## 0. Privacy first: this repository is public

- Put real brochures, reports and sheets in `private/` (ignored by git): `private/pdf/`, `private/sheets/`.
  Never commit PDFs, sheets, addresses, case numbers, prices of real flats, photos or extracted text.
- Tests use made-up data only (Prøvevej 12, 2720 Vanløse; Testgade 3; Eksempelvej 7).
- Before every commit, check that `git status` shows nothing from `private/`, and search the diff for
  the street names of the flats being analysed.
- The owner's cases live in their browser's storage. Nobody can write them from outside: sheets reach
  the app through a `#review=` link or by pasting the JSON.

## 1. Read the documents

For each brochure, read all of its text, not just the first page:

```bash
pdftotext -layout private/pdf/brochure.pdf private/pdf/brochure.txt
```

Note which documents came with it: the brochure, an energy report (energimærkningsrapport), a condition
report, an electrical report, the association's statement (ejerforeningsskema), vedtægter, accounts.
Tell the owner which flats have **no energy report**, only a label stated in the brochure.
An energy report often covers the whole building or a neighbouring number: say which address it is for.

## 2. See what the app's own reader gets

```bash
npm run build
node scripts/parse-brochures.cjs private/pdf/*.pdf
```

This uploads the PDFs into the built app in a headless browser and prints each case's fields. Compare
them with the text. Put a field in the sheet's `fields` only to correct or fill it (for example a field
the reader missed, an energy label the report contradicts, a decided association loan). If the reader
gets something wrong that will recur in other brochures, fix `js/brochure.js` and add a made-up case to
`test/brochure.test.mjs`.

## 3. Write the sheet

One JSON file per flat in `private/sheets/`, in the format of `js/review.js` (version 1; the prompt in
`reviewPrompt()` describes it). Match the flat with `match.caseNo` (the brochure's sagsnr.) and
`match.address` exactly as the reader prints them, so the link updates the existing case.

Check and write up every one of these, citing the brochure's own figures:

- **Price:** kr/m² on the BBR area *and* on the registered (tinglyst) area, and the ratio to the public
  valuation. Recompute ejendomsværdiskat (0.51 % of its base up to the threshold) and grundskyld (the
  municipality's rate per mille of its base) and say whether they check out. Cash at purchase, the
  seller's mortgage deeds that can be reused (about 1.25 % of their principal saved), costs outside the
  ejerudgift (heating, water, antenna, internet).
- **Association:** size (from the share, e.g. 381/10000 means about 25–30 flats), the administrator,
  the reserves, debt outside the price, loans decided or coming (`plannedLoan`, the flat's share),
  security to the association and any raise, commercial units, new or changed vedtægter, anything
  still awaited from the administrator.
- **Building and condition:** age (check BBR against the registered documents), renovations and their
  documentation, whether a condition or electrical report exists (without both there is no
  ejerskifteforsikring), area differences, oil tanks, wood stoves, gas, bevaringsværdi.
- **Energy:** the label, from the report if there is one; what the report says about roof, walls,
  windows; the heating type (electric heating is the most expensive) and whether the cost is estimated.
- **Pets:** the exact rule, quoted (no pets / no dogs / with the board's consent / not stated), and what
  to get in writing.
- **Letting and Airbnb:** the association's rule and fees, and the law (see below).
- **Legal:** soil contamination (area classification vs registered V1 or V2), easements with
  obligations, local plans, private roads, anything left blank or template text left in the brochure.
- **Location:** road noise, transport, floor, orientation. The app looks the road noise up by itself (the
  national noise map, `/api/noise`): quote its level, say which rooms face the road (from the floor plan) and
  what the papers say about the windows. The limit for homes is 58 dB; from 68 dB a home counts as heavily exposed.
  Every flat must have a level: `add-to-account.cjs` prints it, and the case page shows it as *Road noise*.

Then a **verdict** (promising, check, caution, avoid), a **summary** with the monthly cost from the
brochure's standard financing (net) plus ejerudgift, heating and other running costs, a **checklist**
(ask, check yourself, problem, fine) and **questions for the agent**.

Last, the **bid** (`bid`: `open`, `max` in kr, `text`): a first bid and the most to pay, and why. Base it
on what can be shown: time on the market and price cuts (the listing, Boligsiden's history) where you
can see them, kr/m² against comparable sales and the public valuation, the costs and repairs found
above, and the app's *highest price that beats renting* for the flat (the comparison table, or the
prompt's "My model's highest price"). Keep `max` at or below that price unless there is a reason, and say
it. Use 0 for an amount there is no basis for. If sold prices of comparable flats give a value, put it in
`fields.compValue`: the bid table can then judge every bid against it. The app shows both as columns in the flat's bid table
and works out the monthly cost and the gain on renting at each.

Also give the flat's **features** (`features`, each `true` or `false`, left out when the papers don't say):
`balcony`, `lift`, `pets` (a dog or a cat allowed), `storage` (kælderrum or loft), `courtyard` (shared
courtyard or garden), `washer` (a washing machine is in the flat and comes with it: check *Tilbehør* and the
photos; a shared laundry, or only room for one, is `false`), `dishwasher` (an *opvaskemaskine* in the kitchen: check
*Tilbehør*, the broker's text, the kitchen photos and the plan, where it is *OPV* or a glass symbol; `false` only when
the papers or the photos show there is none, left out when an integrated one could hide behind a cupboard front;
if it is seen but not on the list of what stays, say so in the checklist). The cases
table's fit score checks them against the owner's must-haves.

Every flat also gets its **bathroom** (`bathroom`: `type`, `state`, `m2`, `note`), shown in the *Bathroom* column.
Look at the bathroom photo and measure it on the plan; the photo wins over the brochure's words ("separat
bruseplads" is often a curtain). Leave out what the material doesn't show.

- `type`: `tiny` (tiny wet room, under about 2.5 m², open shower or only a curtain), `wet` (wet room with room to
  move), `shower` (separate shower behind glass or a wall), `tub` (bathtub).
- `state`: `dated` (old tiles, visible pipes), `good` (older but well kept), `renovated` (redone, no year or
  papers), `new` (redone in the last five years or so, as the papers say).
- `note`: one sentence on what was seen and where, and what to check at the viewing.

In the floor design, set **north** (the plan's compass; the Claude-chat import reads it as `north_deg`),
so the planner works out each room's sun and the case page shows it.

### Short-term letting rules (as of December 2026; check for changes)

- Only your own home; up to 70 days a year when the platform reports income to Skat (Airbnb does),
  30 days otherwise. Municipalities may raise the limit to 100 days; Copenhagen has not.
- Tax: a standard deduction of 35,100 kr a year through a reporting platform (13,800 otherwise), and
  40 % of the rest is tax-free.
- A 2026 political agreement brings stricter checks and higher fines.
- Under the current standard vedtægter an association can restrict short-term letting with a 2/3
  majority, but owners keep the right to up to 4 lettings and 30 days a year.

Sources: [70-day rule](https://nordichosts.dk/guides/70-dages-reglen-korttidsudlejning/),
[Copenhagen](https://www.copenhagenquarters.dk/udlejer-ordbog/korttidsudlejning),
[2026 agreement](https://wtc-law.dk/ny-aftale-om-korttidsudlejning-2026-skaerpet-tilsyn-og-markant-hoejere-boeder/),
[standard vedtægter](https://www.azets.com/da-dk/indsigt/blog/ny-normalvedtagt-for-ejerforeninger),
[court case](https://www.boligexperten.dk/post/forbud-med-korttidsudlejning-i-ejerforening-underkendt-af-landsretten),
[Skat](https://skat.dk/borger/bolig-og-ejendomme/udlejning-af-bolig/du-udlejer-et-vaerelse-eller-en-bolig-du-selv-bor-i),
[Bolius](https://www.bolius.dk/airbnb-her-er-reglerne-for-at-udleje-din-bolig-35638).
Search again if these are more than a few months old, and update this section.

## 4. Check the sheets and make the links

```bash
node scripts/sheet-links.mjs private/sheets/*.json
```

Every sheet must show ✓: nothing cut, dropped or invalid. It writes
`private/sheets/open-in-app.html` with one link per flat to the live app
(`--base` for another address, e.g. `http://localhost:8123/` to test against `dist/`).

A flat that is not in the app yet is added by its link, with the sheet's fields. Uploading its
brochure afterwards fills that same case (matched by case number or address): the blank fields, the
brochure's details behind the points to check, and the photos. It does not create a second case.

## 5. Test in the browser

Serve `dist/`, upload the brochures, open each link, check the preview lists only the intended field
changes, apply, and look at the rendered sheet (verdict pill, topic cards, checklist, questions).
Also open one link in an empty browser to see it create the case.

## 6. Deliver

If the owner's account can be written (`SYNC_TOKEN`, see the README), add the flat with
`node scripts/add-to-account.cjs --sheet <sheet> <salgsopstilling.pdf> [<marketing.pdf>]`. Otherwise make a
cases file with the same command plus `--out private/<flat>.json`: it carries the brochure's fields, the
sheet and the photos, and the owner drops it on Analysis cases. A sheet link alone gives no photos.
Always pass the marketing brochure too when there is one: EDC's salgsopstilling has no room photos.

**Photos:** every flat gets every photo there is, with the broker's floor plan last, and no duplicates or pictures
that don't show the flat (broker portraits, shop fronts, adverts, stock photos). The script takes them from the
broker's own page (Nybolig, Estate, home, EDC) and says how many. Run it with `--out private/<flat>.json` first and look at them all: EDC's
galleries can end with stock photos of the area, which `--drop 21,22` leaves out. If it says *from the brochure only*,
find the listing's gallery yourself and remove what doesn't belong. The bathroom is judged from its photo.

Send the owner the cases file (or the HTML page of links) and the JSON files (for *Paste Claude's answer* if a link
doesn't open). In the reply: which flats have no energy report, the main concerns per flat, the pet
and Airbnb rules, the fields corrected, and any reader fix made. If code changed: `npm test`,
`npm run build`, then commit and push (pushing redeploys the site).

## Without Claude Code

In the app, open a case and use **Ask Claude ↗** (or *Copy the prompt*), attach the brochure and
reports in the claude.ai chat, and paste the answer back with *Paste Claude's answer*. The prompt holds
the case's figures and the sheet format; for the depth above, also paste this file's step 3 into the chat.
