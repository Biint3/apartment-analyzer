# Apartment analyzer: buy or rent a flat in Copenhagen

A browser tool that answers one question: **is buying this flat better than renting and investing the money?**
It is a port of the Excel workbook `RE_DK_Cost_Model_mortgage_vs_rent_v2.xlsx`, with that workbook's
calculation errors fixed (listed below and inside the app).

## Use it

- **No install:** open `dist/apartment-analyzer.html` in a browser (double-click works).
- **Online:** <https://apartments.kontoro.app>, a Cloudflare Worker serving `dist/` as static files
  (`wrangler.jsonc`), plus email sign-in and sync (`worker/`). Connected to this repository, it redeploys on every push; run `npm run build` and commit
  `dist/` with source changes.
- **From source:** `npm start`, then open <http://localhost:8000>. (ES modules need a server; opening
  `index.html` straight from disk won't work.)
- **Your own numbers:** click **Import .xlsx** and pick your copy of the workbook. All 58 inputs, the
  comparable sales (Sheet3) and the savings tracker (Sheet2) are read **in your browser**; nothing is uploaded.
  Inputs are remembered in the browser's local storage.

The repository holds no personal figures: the salary and savings shown before import are placeholders,
and `.xlsx` files are git-ignored.

## Sync with your email

Online, **Sign in to sync** (top right) emails you a 6-digit code, no password. Once signed in, the model's
inputs, the analysis cases and their photos are saved to your account and kept the same on every device where
you sign in with that email. Changes go up a few seconds after you make them; when another device's changes come
in, they show as soon as you are not typing. Edits made in two places are put together field by field (also from two
tabs of one browser); only where both changed the very same field does the device that syncs last win, and notes
are kept from both. On a device's first sign-in its cases are merged with the account's, so none are lost. If the
browser's storage is full, a red notice says what is not saved. Display settings stay per browser. The single-file `dist/apartment-analyzer.html` opened from
disk has no sync.

### Setting up sync (once)

1. **Resend:** make a free account at [resend.com](https://resend.com) (100 emails a day, 3,000 a month), add the domain `kontoro.app` under *Domains* and add the DNS records it shows in Cloudflare (*DNS → Records*) until Resend says *Verified*.
2. **API key:** in Resend, *API Keys → Create* with *Sending access*. In Cloudflare, open this Worker → *Settings → Variables and Secrets → Add*, type **Secret**, name `RESEND_API_KEY`, and paste the key. The codes come from `MAIL_FROM` in `wrangler.jsonc` (`login@kontoro.app`).
3. **Optional:** a secret `ALLOWED_EMAILS` (comma-separated) lets only those emails sign in. Without it anyone can sign in; each account can store up to 200 MB, and an address or a network can ask for at most 5 and 10 codes an hour.

The D1 database (`SYNC_DB`) is created by the first deploy and its tables on first use. Until steps 1–2 are done the app works as before; asking for a code shows why it could not be sent.

The Worker (`worker/sync.js`, the same file as in the Floor planner) handles the sign-in codes, an HttpOnly
session cookie (180 days) and per-email documents in D1. `npx wrangler dev` runs it locally with a local
database and prints the codes instead of emailing them.

### Sharing the list

*Share* (Analysis cases, signed in) makes a link per person, `/s/<token>`, that opens without signing in. The
visitor sees every flat (photos, map, floor design, information sheet, status, your places by name, the money figures)
and can mark each one ♥ or *Not for me* and write notes. You see those under the flat's address and on its case page. A
link can be turned off and on, or deleted with its marks. Your notes, bids and viewings are only in it when you tick
that; the budget, savings, places' addresses and the sheet's bidding advice never are.

`worker/share.js` picks what a visitor gets field by field (a new case field is private until it is added there) and
keeps the links and marks in tables of their own, so a visitor never writes to your cases. The page (`js/guest.js`)
lives in memory (`js/storage.js`): it neither syncs nor touches what the visitor's browser has stored, so modules use
`storage` instead of `localStorage`. Floor designs are read from the Floor planner's database (binding `FP_DB`) and handed
to its frame (`#embed-shared`).

### Adding flats from a script

`npm run build && node scripts/add-to-account.cjs --sheet sheet.json brochure.pdf [marketing.pdf]` reads the brochure with the app itself in a local headless browser, applies the information sheet, and uploads the case and its photos into one account. A flat that is already there (same case number or address) is updated, and its status, notes and map pin are kept. The flat's map pin comes from its Boligsiden listing; without one, the app looks the address up the next time it is open. It authenticates with two Worker secrets: `IMPORT_TOKEN` (a long random string, at least 32 characters) and `IMPORT_EMAIL` (the account it writes to). The script sends `Authorization: Bearer <IMPORT_TOKEN>`, from the `SYNC_TOKEN` variable or added by a proxy. Without these secrets the token route is off. With `--out flat.json` it writes the flat and its photos to a cases file instead, to drop on Analysis cases; that needs no token.

## What it shows

| Section | From the workbook | What it answers |
|---|---|---|
| Headline + net wealth chart | Rent vs Buy | When buying pulls ahead of renting and investing, and by how much when you sell (*Sell at the end of year*; the cases table compares at the same year) |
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
  BBR and tinglyst area, year built, energy label, public valuation, heating and water costs, the association's debt
  outside the price, announced levies, renting-out and pet rules, preservation value, the broker's
  standard financing. Heating is read in both layouts brokers use ("Årligt varmeforbrug … Udgift kr." and
  "Årlig udgift til varme kr:"). Water comes one of three ways: an amount, "included in the fællesudgifter",
  or no amount at all (only "Vand: Alment vandforsyningsanlæg"), which in a block of flats means water is
  paid through the association. The last two set water to 0 so it isn't counted twice; a note says
  which. In the case fields a blank heating or water cost uses the model's, 0 means it is in the fællesudgifter.
- **Photos:** the room photos are taken from the PDF and shown as a gallery (click for full size), a
  thumbnail in the table and on the map. Only 3:2 colour photos at about 1024 px are kept, with up to two
  floor plans after them; logos, maps and broker portraits are left out. A brochure with fewer than three
  of those (EDC's marketing brochure prints its photos at 2000–2800 px) also gives its big photos.
  A PDF that is not a salgsopstilling only adds its photos: to the flat with its case number, the flat
  added with it, or the flat that is open. They are stored in the browser
  (IndexedDB), up to 12 a flat, about 0.1 MB each. Uploading a brochure that is already a case adds its photos
  and fills blank fields, leaving the ones you edited alone.
- **Analysed with your model:** the flat's price, ejerudgift, heating, one-off costs and the brochure's
  own fees run through your loans, tax and rent assumptions: cash needed, the first month after the interest
  deduction, the advantage over renting after 10 years, break-even year, IRR, price per m², price against
  the public valuation, and the ejerudgift split into taxes, common charges and association loans.
- **The case page, top to bottom:** photos (the first one large) beside the floor plan; the address, the
  sheet's verdict, a row of short facts and the summary; the sheet's topics as one coloured strip (click one
  for its text); **Money**: the four main figures, with the pessimistic-to-optimistic range as a bar, a chart of
  how far buying is ahead of renting for every year you could sell (your outlook, the band between the other
  two, and the year the pessimistic outlook turns to renting), and where month 1's money goes against the rent;
  **Bidding**: the asking price, the sheet's first bid and most, the public valuation, the comparable sales and
  the model's highest prices on one line, coloured by where buying still beats renting (click it to bid there),
  above a short bid table; **Before you bid**: the sheet's checklist by kind (problems, check yourself, ask the
  agent with the questions to send) beside the analysis's own points; getting around; and, folded until
  opened, the flat's figures to edit, the brochure's facts, the information sheet's tools and the listing
  pages. A bar at the top jumps to each part and counts the open checklist items.
- **Points to check:** debt outside the price not yet stated, announced levies, kassekredit, a decided
  association loan, estimated figures, preliminary taxes, poor energy label, rental restrictions, preservation value.
- **Association loan coming:** a joint loan (fælleslån) the association has decided on but not yet put in the
  ejerudgift, e.g. for a new roof. The flat's share is read from the brochure where it says so, and the
  analysis adds its payments to the ejerudgift (an annuity over 30 years at 4.5 %, an assumption: ask for
  the real terms) and counts the share in the effective price.
- **Information sheet, written by Claude in your own chat:** the app has no AI and calls none. *Ask Claude*
  opens a new chat on claude.ai (your own subscription) with a prompt that holds the case's figures and asks
  for a sheet in a fixed JSON format (version 1): a verdict, a summary, a card per topic (price and costs,
  association and its finances, building, energy, pets, renting out and Airbnb, legal and soil, location),
  a checklist before bidding, questions for the agent and bidding advice. Attach the brochure and any reports in that chat.
  If the prompt is too long for the link, *Copy the prompt* and paste it. Bring the answer back with *Paste
  Claude's answer*, or with a `#review=` link: the app finds the case by case number or address (or makes a
  new one, which its brochure fills when you upload it later), shows which fields the sheet would change, and applies only the ones you tick. Checklist items
  can be ticked off; the sheet is stored with the case.
- **Floor plan:** the case page shows the flat's design from the [Floor planner](https://floor-planner.kontoro.app)
  (`Biint3/Floor-planner`) in a frame: the plan, 3D, Interior and Exterior views, with the rooms and their areas under it,
  *Full screen* and *Edit in Floor planner ↗*. A design belongs to a flat when its name is the flat's address (the
  planner's brochure import names it so; accents, punctuation, the postcode and "st." or "stuen" don't matter), or when
  you choose it under *Design*. A flat without one offers *Make a floor design ↗*, which opens the planner's import
  with the address as the design's name; the design appears here as soon as it is saved, also from another tab. Flats
  with a design get a *plan* tag in the table. A flat can have several designs in the planner, its *variants* (same
  address as name, each with its own label): *Design* lists them first and the case shows the one you pick, or the last
  edited. The planner links back to the case with `#flat=<address>`, which opens the flat's case. One flat has one case:
  a brochure for an address that already has a case fills that case instead of adding a second one. The frame is the planner itself in a view-only mode: it only shows
  designs, sees the ones saved in this browser or synced to your account (both apps are on kontoro.app), and tells
  this page their names, areas and rooms. Scrolling over it scrolls the page; pinch or Ctrl + scroll zooms. Code:
  `js/floorplan.js`; the planner's side is described in its README.
- **Fit score: your must-haves.** *Your must-haves* above the table sets what you want and how much it matters
  (Off, Nice 1, Important 2, Must 3): rooms and area at least, price, cash and month 1 at most, buying beats renting,
  road noise at most, energy label, floor, a lift above a floor, the living room's sun on 21 December (from the floor design), a time
  to each of your places, and features: balcony, lift, pets allowed, storage room, courtyard, a washing machine
  that comes with the flat, a dishwasher. The two machines also have a column each in the table.
  Each flat gets a score from 0 to 100 (the weighted share it meets; what isn't known counts half) in a *Fit*
  column, ✕ when it fails a Must. Features are read from the brochure's text, the information sheet (`features`)
  and the floor design (a balcony room); click one on the case page to say yes, no or don't
  know. Code: `js/fit.js`.
- **Bathroom.** A *Bathroom* column says what kind each flat has (tiny wet room, wet room, separate shower,
  bathtub), its state (dated, good, renovated, new) and size, from the information sheet (`bathroom`) or as set on the
  case page. Code: `js/bath.js`.
- **Viewing mode.** *Viewing mode* on a case page (`#viewing-<id>`) is a page for your phone at the viewing:
  stars for the flat and each room (the floor design's rooms, or the usual ones), a note per room, twelve
  things to check at any viewing (damp, windows, water pressure, the fuse board…) with ✓ / ✕ and a note,
  the sheet's checklist, the questions for the agent with a box for each answer, notes, and *Take photos*
  (the camera; kept at 1280 px with the case, synced like the brochure photos). It all saves as you go; the
  case page shows a summary and the table a *Viewing* column. *Copy as text* gives it all as plain text.
  Code: `js/viewing.js`.
- **Listing watch.** Once a day the app looks each flat up on Boligsiden through the Worker
  (`worker/listing.js`, `/api/listing`; Boligsiden's public API, no key): asking price, days on the market and
  the price history. It keeps the prices it has seen itself, so a cut stays visible. The table's *On the
  market* column shows the days and any cut, the case page a chip and its points a line (a long time on the
  market or a cut means room to bid lower; a gone listing means sold or withdrawn), and Claude's prompt gets the
  history for the bidding advice. *Check Boligsiden now* is under Listing pages. Not in the file opened from
  disk. Code: `js/listing.js`.
- **Road noise.** Every flat gets the road noise outside its building by itself: the app asks the Worker
  (`worker/noise.js`, `/api/noise`), which reads Miljøstyrelsen's noise map of 2022 as published for the EU
  (haleconnect.com, no key). The level is a 5 dB band (day average, Lden, and night) at the loudest spot within
  about 10 m of the address, worked out from the traffic, not measured; under 55 dB there is no band. It shows as a
  chip on the case page, a *Road noise* column, a point from 60 dB (serious from 70), a rule for the fit score, and
  in Claude's prompt. The position is the address record's on Boligsiden, or the pin. Outside the big cities only the
  state's big roads are mapped; with none near, the page says it is not mapped. Code: `js/noise.js`.
- **Sold-flat emails.** Every morning at 06:00 UTC (the Worker's cron trigger in `wrangler.jsonc`) the Worker
  looks up every signed-in account's flats on Boligsiden and emails the account (through Resend, like the
  sign-in codes) when a flat it saw for sale is no longer listed: "sold for X kr" when the sale is already in
  the public register, otherwise "off the market", with a second email once the sale is registered. Discarded
  flats are skipped; what was seen is kept in the D1 table `watch`. A flat that only drops out of Boligsiden's search is not news: the
  listing must be confirmed off the market by Boligsiden's address record (`isOnMarket: false`) or a sale registered
  after it was listed. In the app, such a confirmed flat gets the status **Sold** by itself (once; a status set by
  hand afterwards stays, and an automatic Sold that is no longer confirmed is undone). Sold flats are hidden from
  the table and the map; a bar under the table names them and *Show sold flats* brings them back. `GET /api/watch` with the import token shows
  today's run without writing or sending (`?run=1` runs it for real). The same run emails changes of a followed flat's asking price
  (cuts and rises, in the same email). News waits in the D1 table `watch_outbox` until its email has gone out, so a
  failed email is sent the next morning. Code: `worker/watch.js`.
- **Renovation and sunlight from the floor design.** The Floor planner's renovation budget (jobs ticked there,
  walls marked to come down) shows under the floor plan, and its middle is counted as cash at purchase unless
  the flat's own *Renovation after buying* field says otherwise (0 leaves it out). With north set in the
  design, each room's hours of direct sun on 21 December, 20 March and 21 June show under the plan and as a chip.
- **Map:** every case is pinned at its address, looked up in OpenStreetMap (Nominatim, no key, one request a
  second; DAWA, the Danish address service used before, closed on 1 October 2026). Only a result with the same
  street, house number and postcode is taken; otherwise, or when the lookup can't be reached, the pin goes to the
  postcode centre, and such flats are looked up again on a later visit (at most weekly). Drag a pin or use *Place on map* to correct it.
  The street map uses standard OpenStreetMap tiles (no API key). Where they can't load (offline, or inside the Claude
  artifact viewer, which blocks outside map tiles and the address lookup) the map shows Copenhagen's
  postcode areas and pins start at their postcode's centre.
- **Places that matter and distances:** add work, family, a station (address or place name). Every flat shows
  the straight-line distance and, where the routing service can be reached, bike and walking routes along the
  streets (OpenStreetMap routing, routing.openstreetmap.de), and public transport: the quickest journey
  leaving at 08:00 on the next weekday, door to door, with the number of changes and the lines, from
  [Transitous](https://transitous.org/sources/), the free open-data journey planner (MOTIS). Each
  flat-to-place pair is asked once and kept with the case (refreshed after 90 days), so the app stays well
  inside Transitous's light-use policy. The comparison table has a column for each of the first three places. Each place has a
  main way to get there, bike or public transport (an airport starts on public transport): the column shows that
  time first, sorts and colours by it, and gives the other below. Google Maps links stay as a fallback. A measuring tool adds up distances clicked on the map.
- **Edit:** every field can be corrected and the analysis updates. Status (new, shortlisted, viewing,
  bid, discarded) and notes. Delete with undo. The status can also be picked in the comparison table itself; a flat that then drops out of the list shown gets an *Undo* under the table. The comparison table has one slim row per flat, with its photo (hover it for a bigger one). Column sets (Overview, The flat, Money, Getting around, All, and Yours once you have ticked columns yourself) and a Columns menu choose what it shows; sort by any column, or drag a row by its handle (or use the arrow keys on it) to put the flats in your own order, which the numbers on the map follow. Each column marks its best ▲ and worst ▼ across the flats not rejected (or a colour scale, or nothing): lower is better for costs, times and points, higher for area, gains, IRR and the price headroom (the highest price that beats renting, against the asking price). Tick two or more flats and *Compare side by side* lists every figure for them in columns, with the differences against the first. *Open in the model* (in a flat's details)
  loads a case into the main model for the full projection; Preset then shows the flat, and choosing it
  again reloads its figures. The cases table always uses the model's own price, costs and rent
  assumptions, never those of a flat loaded into the model.

Cases are stored in your browser. *Export cases* and *Import cases* (under ⋯) move them between browsers as JSON,
photos included; a cases file can also be dropped on the page. A flat in the file that is already here (same
case number or address) gets the photos it lacks, its blank fields and the information sheet if it has none.
Flats without a place on the map (added from a sheet link, a file or a script) are looked up when the page opens. The PDFs are read in your browser; only the street address is sent, to OpenStreetMap's address search, and the
coordinates of flats and places to the routing and public transport services.

New inputs the workbook didn't have: an interest-only period of 0–10 years (the workbook's Repayments Yes/No switch fixed it at 10), annuity vs straight-line repayment, a rate change at the first
refinancing, association debt paid at purchase, and mortgage deed registration tax.

**Layout.** A bar stays at the top: the loaded flat (with the previous and next flat), the sections
(Answer, Drivers & risk, Loans, Month, Selling & bids, More, the one in view marked), Undo, Reset and a ⋯ menu
with Preset, Import .xlsx and Copy / Paste inputs. The page then reads top to bottom: the answer in a sentence
with four main figures (the pessimistic-to-optimistic range as a bar, the savings plan under the cash needed)
and four smaller ones, the checks as one line of short chips (*Details* opens their full text), the flat and your choices as chips, and one chart of how far buying
is ahead of renting for every year you could sell (your outlook, the band between the other two, where the
pessimistic outlook turns to renting and where your lead peaks; 15 years or all, or the two net-wealth lines
instead). Drag its dashed line or click a year to change the sale year. **Drivers & risk**: what moves the
answer (each input one step either way, largest first; click one to open its field) beside the long-run
sliders, the three outlooks side by side, what each outlook assumes (folded) and the three sensitivity tables
one at a time. **Loans**: each loan's effective rate as a dot with a tail to where it goes if rates rise 2 pp
(click one to use it), month 1 by loan, and the full table folded. Selling year shows the key years (all on
request), bids start with the case page's price line (click it to bid) over 4 key rows (all 10 on request),
and **More** folds the projection, comparable sales, savings plan and workbook audit (*Open all* opens them).
Nothing from the earlier page was dropped; the detail is one click away.

The inputs sit in four groups (The flat, Financing, You, Outlook) of tabs (Property, Purchase costs; Loans,
Rates, Fees & bonds; Tax, Renting, Extra income, Budget; Long-run, Time frame), two fields to a row, with
choice lists and switches across the full width; *Find a field* searches every tab, a loaded flat's own
figures are tinted, and your last tab is remembered.
*Show explanations* adds the help text under each field. Amounts in kr show thousands separators and
accept 3.500.000, 3 500 000 or 3,500,000.

The arrows (a box's own, or ↑ ↓ on the keyboard; with Shift, ten steps) move each field by an amount
that suits it and land on round values (js/steps.js): the price in 25,000s, monthly costs in 50s or 100s,
growth and returns in quarter points, bond rates and bidragssats in 0.05 points, the fixed loan's coupon
in half points, bond prices in 0.1, realkredit terms in 5 years. They stop at sensible limits (80 %
loan-to-value, 10 interest-only years, no negative costs).

An orange dot marks a field that differs from what it goes back to, and a tab holding one; clicking the
dot puts that field back, and *Reset* in the tab's heading puts back the whole tab. What a field goes back
to depends on its kind: the current market rates for the rates and bidragssatser, your saved outlook for
the long-run assumptions, the loaded flat's own figure for its price, ejerudgift, rent and costs, and the
starting values (workbook or defaults, with the review fixes) for the rest. *Reset* in the toolbar does
the same for every field.

*make default*, next to a field's dot, keeps its new value as that field's default instead (and *Make
all default* in the tab's heading does it for every changed field in the tab): the dot goes, and resetting
comes back to it. A long-run field is saved to your outlook; any other field, a rate included, keeps
your default ahead of the starting value and the market rate. A loaded flat's own figures can't be made
defaults. *Forget them*, at the top of the inputs, drops your defaults (the values stay).

**Key assumptions.** Above the key figures a bar sums up what drives the result: the flat (your own, or
one loaded from the cases view, with buttons for the previous and next flat and to go back to your own),
your choices (down payment, loan, interest-only years, sale year, extra income), and sliders for the
long-run assumptions. Each chip opens its field in the input panel. Under the sliders the result is
also shown for a pessimistic and an optimistic outlook (see *Scenarios* below).

**Long-run assumptions.** Price growth, the rent of a similar flat and its increase, the investment
return, the rate change at refinancing and the growth of costs are guesses about the years ahead that
rarely change, so they are kept apart: they have their own tab, apply to every flat in the cases view,
and are saved as *your outlook*. Presets, workbook imports and loading a flat leave them alone. Dragging
a slider tries another value; *Save as my outlook* keeps it, *Go back to it* returns to the saved one.

**Scenarios: pessimistic, your outlook, optimistic.** Every guess about the years ahead has a pessimistic
and an optimistic value: price growth, rent growth, the investment return, the variable rate after its
first reset, and the growth of the ejerudgift, heating, water and repairs. Pessimistic moves all of them
against buying at once (prices and rents grow slower, the renter's investments earn more, rates and costs
rise faster); optimistic moves each the other way. Each is set as points a year from your outlook, so it
follows when you change yours. The defaults:

| Guess | Pessimistic | Optimistic | Why |
|---|---|---|---|
| Price growth | −2 pp | +2 pp | the gap between a flat decade in real terms and one like 2012–2021 |
| Rent growth | −0.5 pp | +0.5 pp | rents follow the net price index, so they move less |
| Investment return | +1 pp | −1 pp | the renter invests the difference |
| Variable rate after its first reset | +1 pp | −1 pp | a one-point move in a few years is common |
| Ejerudgift, heating, water, repairs growth | +1 pp | −0.5 pp | costs overshoot more easily than they undershoot |

The *Scenarios* section of the model shows the result, break-even year, return, the flat's value, the rent
and the variable rate under all three, with a chart of buying vs renting by year, and the table to change
the offsets (*Back to the defaults* resets them; Undo works). The same offsets give the range under each
flat in the cases view and the pessimistic highest price. All going wrong together is unlikely: read
the two as a wide range, not as forecasts.

The key figures are cards under the bar, each with a short line and a folded *How it's calculated*.
In the cases view the long-run assumptions and your choices can be changed right above the comparison
table; they are the model's own, so the model follows. The rent can be the same for every flat or
scaled to each flat's size (the model's rent is taken to be for a flat of the m² you give; a flat with
its own rent keeps it). Each flat's result shows the pessimistic-to-optimistic range under it, and the flat
open in the model is marked; *open in the model* loads any other. The table's number and address columns
stay in place while it scrolls sideways.

**Highest price.** For each flat the table and the case page show the highest price at which it still
beats renting after your sale year, with everything else as it is (ejerudgift, costs, your down payment,
loans sized to the price), under your outlook and under the pessimistic one. It is the same flat bought
for more, so its value stays at the asking price (the model's *marketValue*); before this, the value rose
with the price paid, which hid the ceiling (it showed "over twice the asking price" for almost every flat).

**Bids below the asking price.** The case page compares the asking price with bids 2.5, 5, 7.5 and 10 %
lower (in round 5,000s) and your own bid (typed or dragged, kept with the flat): price per m², price against
the public valuation, cash needed, loans, month 1 after the deduction and the part of it that is interest
and ejerudgift, the gain on renting (also pessimistic), IRR, break-even and the loan rate, each with its
change from the asking price. Your down payment stays the same cash, so a lower price means smaller loans
and less deed tax; the ejerudgift and property taxes follow the public valuation and don't change.
*The flat is worth* sets what the flat's value grows from, apart from the price paid (one setting for the
case pages and the model): **what you pay** (the default: the market agrees with your price, so a bid
changes only the costs and the gain on renting barely moves); **the comparable sales** (the case's *Value
from comparable sales*, which a sheet can fill, or in the model the Comparables section's valuation: paying
less than it is a gain and more a loss, in every column including the asking price); or **the asking
price** (the optimistic view: a bid accepted lower counts as a gain on day one, which on a small cash
stake lifts the IRR steeply). The model has the same table (*Bids*,
under the results) for the price in its inputs; with a flat loaded, its bid is the flat's and the
information sheet's advice shows too.

**Bidding advice.** An information sheet can carry a first bid and the most to pay, with the reasons
(`bid: { open, max, text }`, optional). The sheet shows each with its monthly cost and gain on renting
next to the model's highest price, and both become named columns in the bid tables. The prompt gives
Claude the model's highest price for the flat to weigh.

**Listing pages.** A case can link to its listing on the agent's site, Boligsiden or anywhere else:
paste the address on the case page. The first link shows next to the address in the table. Brochures
name the agent (home, danbolig, Nybolig, EDC and others are recognised) but not the listing's web
address, so the case page also offers a web search for the address and the agent.

**Add to my plan.** A case page's *Add to my plan ↗* opens the future-money plan (plan.kontoro.app,
`Biint3/future-money`) with the flat as a new home, to see it next to salary, pension and savings: the
price and down payment, the loan you chose here as one realkredit loan (the larger of the fixed and
variable parts; a prioritetslån as a yearly variable loan without bidragssats) plus the bank loan, the
ejerudgift less its property taxes, heating and water, repairs, the prospectus's ejendomsværdiskat and
grundskyld, lawyer, loan fees and other cash costs, the selling costs, your long-run price growth, and a
sale after your sale year. The flat travels in the link's `#` part only, which browsers never send to a
server. The plan keeps its own rent, inflation and investment return, so its comparison with renting can
differ from this one. Format: `js/planlink.js` and future-money's `docs/HOME_LINK.md`.

The what-if inputs (down payment, loan-to-value, fixed share, interest-only years, rate change,
extra repayment, price growth, rent and rent growth, investment return, sale year, horizon) have
sliders next to the typed box; the long-run ones are also in the key assumptions bar.

**Seller's mortgages and the deed tax.** When the seller has loans on the flat, their registered
pantebreve become afgiftspantebreve at the sale, and you pay the 1.25 % mortgage deed tax only on
new loans above their total principal (tinglysningsafgiftsloven § 5 a, the hovedstol principle; the
fixed 1,825 kr per pantebrev is still paid). Brochures list them under "Sælgers pant til brug for
tinglysningsafgiftsreduktion"; cases read the total from there, and the model has a field for it
under Purchase costs. On a 2.7M loan with 1.8M of seller's principal this saves about 22,000 kr.

**Prioritetslån.** Besides F3 and F5 realkredit, the variable-rate loan can be a bank prioritetslån
(Danske Bolig Fri, Nordea BoligPuls, Jyske Frihed): 3-month CIBOR plus the bank's margin, reset
every quarter, no bidragssats and no bond price. It still needs a pantebrev, so the deed tax is the
same. Put the bank's own fee in *Mortgage loan fee*. The bank can call the loan, unlike realkredit.

**Who invests the difference.** Both households spend the same each year. In years when owning costs
more, the renter invests the difference; when owning costs less, either the buyer invests it
(*The buyer invests the difference*) or the renter takes it from savings (the workbook's way). The
gap between buying and renting is the same either way, since gains are taxed proportionally; they
differ only if the renter's savings would run out, which the model warns about.

**Best loan.** The model runs every loan type through your inputs: 30-year fixed, half fixed / half
F5, F5, F3 and a prioritetslån, each with repayment and with 10 years interest-only. It ranks them by
the effective rate after tax until you sell, with the same rate if variable rates rise 2 points at
their first reset. *Use* switches the model to that loan. A fixed loan is paid off by buying its
bonds back, so below par it costs less than its nominal debt (assuming today's bond price).

**Market rates.** `js/rates.js` holds the current F3, F5 and 30-year fixed rates, the fixed bond price,
CIBOR 3M and Totalkredit's bidragssatser by loan-to-value band, with their date. When its date is
newer than the rates you last applied, the app applies them once (Undo brings yours back); the Loans
panel has *Update to current rates* and links to check today's figures. Bidragssats is averaged over
the 0–40 / 40–60 / 60–80 % bands for your realkredit loan-to-value. To refresh, edit the figures
and the date in `js/rates.js`; pushing redeploys the site.

**Effective loan rate.** One yearly rate for all the loans until you sell: the cash they give you
after the bond price, fees and deed tax, against every payment of interest, bidragssats and
principal and the debt repaid at the sale, shown before and after the interest deduction.

**What the interest-only period assumes.** The comparison only looks at the difference between
buying and renting: each year the renter invests whatever buying costs more than renting. When you
pay only interest, buying costs less, so the renter invests less. That is the same as saying the
principal you don't repay is invested at the investment return (gains taxed like the renter's),
while it keeps costing loan interest after the deduction. With an 8 % return that beats the loan,
so interest-only makes buying look better; the model's note gives the amount and the return below
which it stops paying. It only holds if you really invest the money you don't repay.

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
9. **The renter's savings earned nothing in the year they were saved.** Rent vs Buy row 24 adds each year's
   difference at year end. It is saved month by month, so the tool gives it half a year's return (≈ −20,000 kr on
   the buy advantage at year 5).
10. **The IRR and net profit left out the renter's utilities** (row 62 counts the owner's heating and water but
    not the 500 kr/month a renter pays). Now counted as avoided, as Rent vs Buy already did.
11. **Property taxes grew at the ejerudgift rate (1 %) while the flat gains 4 % a year.** Ejendomsværdiskat and
    grundskyld follow the public valuation. A new input, *of which property taxes*, lets that part grow with the
    price; brochure cases fill it from the brochure.
12. **The renter's deposit and prepaid rent were left out.** In Copenhagen a landlord usually asks for the legal
    maximum: 3 months' rent as deposit (depositum) and 3 as prepaid rent (forudbetalt leje), held without
    interest. The corrected model has the renter pay them at the start and raise them with the rent, so that
    money misses the investment return, and on moving out (the sale year) get back the prepaid rent and the
    deposit less the share the landlord keeps for repairs and repainting, 50 % by default. No survey gives an
    average; rent tribunal cases in Copenhagen show claims of 20,000–60,000 kr for a flat, often reduced when the
    landlord's move-in report is missing. With a rent around 15,000 kr this is roughly 90,000 kr tied up and
    22,500 kr lost; the inputs are under *Renting instead*.

### Why buying looks so strong: the assumptions, not the arithmetic

Year 1 of the corrected model checks by hand to the krone, and the comparison is fair in structure: owner and
renter spend the same cash each year, the renter invests the upfront cash and every year's difference, the
owner's gain is tax-free (parcelhusreglen) and the renter's portfolio pays 42 % on gains. What makes buying win is:

- **Leverage on property growth.** About 420,000 kr of your own money controls a 3.1M flat (≈ 7×). At 4 % a
  year the flat gains ≈ 124,000 kr in year 1 alone. Buying beats renting after 10 years only if prices rise
  more than **≈ 2.0 % a year**; at 2 % it is level, at 0 % renting is ahead by ≈ 690,000 kr. The app shows this
  break-even growth in the headline and in Checks.
- **Prices outgrowing rents for ever.** 4 % on prices against 2.5 % on rent takes the flat from 29 to 45 years
  of rent over 30 years. With prices and rents both at 2.5 %, buying and renting are level after 10 years.
- **The workbook's own errors** (0 % bank loan, no pledge tax, no repairs) add ≈ 350,000 kr at year 10. The app
  now starts from the corrected values; *Workbook as entered* shows the original.

Corrected case (review fixes, as entered otherwise), advantage of buying after 10 years: **≈ +800,000 kr**;
with an annuity loan, +1.5 pp at the first refinancing, property taxes growing with prices and costs growing like
rent: ≈ +600,000 kr; and with price growth equal to rent growth (2.5 %): ≈ 0.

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
js/postcodes.js       Copenhagen-area postcode areas (DAGI, SDFI), generated by scripts/make-postcodes.mjs
js/bus.js             link between the two views
js/outlook.js         long-run assumptions, and the pessimistic and optimistic outlooks
js/planlink.js        a flat as a home of the future-money plan (its #home= link)
js/review.js          the information sheet: format, checks, the prompt for Claude, #review= links
js/floorplan.js       the flat's design from the Floor planner, in a frame on the case page
js/fit.js             the fit score: your must-haves against each flat
js/viewing.js         the viewing: rooms, checks and the summary
js/listing.js         listing watch: the Boligsiden record kept with each case
js/noise.js           road noise: the level kept with each case, its words and points
js/sync-core.js       email sign-in and sync engine (shared with the Floor planner)
js/sync-ui.js         the sign-in button and dialog (shared with the Floor planner)
js/merge.js           puts the changes of two devices or tabs together
js/sync.js            what is synced: model, cases, photos
worker/               Cloudflare Worker: static app + /api/auth, /api/sync (D1, Resend), /api/listing (Boligsiden), /api/noise (road noise map), daily sold-flat emails (watch.js)
vendor/               Leaflet 1.9.4 and pdf.js 3.11.174 (licences alongside)
scripts/build-single.mjs  bundles everything into dist/apartment-analyzer.html
scripts/parse-brochures.cjs  runs the app's brochure reader on PDFs and prints the fields
scripts/sheet-links.mjs   checks information sheets and writes #review= links
scripts/add-to-account.cjs  adds a flat (brochure + sheet) straight to a synced account
scripts/listing-photos.mjs  every photo and the floor plan from the broker's listing page (used by add-to-account)
docs/brochure-analysis.md how to analyse brochures into information sheets
test/engine.test.mjs  checks against the workbook
test/brochure.test.mjs, test/cases.test.mjs  parser and case analysis, on a made-up brochure
test/review.test.mjs  the information sheet format, on made-up data
test/floorplan.test.mjs  matching a design to a flat by address, on made-up addresses
```

After changing the source, run `npm test` and `npm run build`.

Not financial advice: the result depends heavily on the property growth and investment return you assume.
The sensitivity tables show by how much.
