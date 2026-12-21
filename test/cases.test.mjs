import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, REVIEW, project } from '../js/engine.js';
import { rateInputs } from '../js/rates.js';
import { parseBrochure } from '../js/brochure.js';
import { caseFromBrochure, caseInputs, analyzeCase, ejerudgiftSplit, postcodeCentre, streetPart, validCases, maxPrice, normUrl, listingSearchUrl } from '../js/cases-core.js';
import { brokerChain } from '../js/brochure.js';
import { PAGES } from './fixtures/brochure.mjs';

const model = { ...DEFAULTS };
const c = caseFromBrochure(parseBrochure(PAGES), 'test.pdf');

test('a case takes the editable fields from the brochure', () => {
  assert.equal(c.f.price, 3000000);
  assert.equal(c.f.ejerudgiftYear, 36000);
  assert.equal(c.f.area, 65);
  assert.equal(c.f.debtOutside, 60000);
  assert.equal(c.f.upfrontExtra, 30000); // the announced levy
  assert.equal(c.status, 'new');
  assert.ok(validCases([c]));
});

test('model inputs for a case', () => {
  const q = caseInputs(c, model);
  assert.equal(q.price, 3000000);
  assert.equal(q.ejerudgift, 3000);
  assert.equal(q.heating, 500);
  assert.equal(q.water, model.water); // not in the brochure: the model's value
  assert.equal(q.lawyerFee, 12000); // the brochure's buyer-adviser estimate replaces the model's
  assert.equal(q.otherCosts, model.otherCosts + 2500); // ejerskiftegebyr; deed tax is priced by the model
  assert.equal(q.oneOffDebt, 30000);
  assert.equal(q.downPayment, model.downPayment);
  assert.equal(caseInputs({ ...c, f: { ...c.f, price: 10_000_000 } }, model).downPayment, 500000); // legal 5 %
  assert.equal(caseInputs({ ...c, f: { ...c.f, rent: 12000 } }, model).rent, 12000);
});

test('analysis matches the engine run on the same inputs', () => {
  const a = analyzeCase(c, model, 10);
  const res = project(caseInputs(c, model));
  assert.ok(a.ok);
  assert.equal(a.advantage, res.years[9].rvb.advantage);
  assert.equal(analyzeCase(c, { ...model, horizon: 30, saleYear: 20 }).advantage, project({ ...caseInputs(c, model), horizon: 30 }).years[19].rvb.advantage); // follows "Sell at the end of year"
  assert.equal(analyzeCase(c, { ...model, horizon: 15, saleYear: 20 }).atYear, 15); // capped at "Years to project"
  assert.equal(caseInputs(c, model).propertyTaxes, 13000 / 12); // the brochure's ejendomsværdiskat + grundskyld
  assert.equal(a.cash, res.financing.upfront);
  assert.equal(a.breakEven, res.breakEven);
  assert.ok(Math.abs(a.perM2 - 3000000 / 65) < 1e-9);
  assert.equal(a.priceToValuation, 1.5);
  assert.equal(a.effectivePrice, 3060000);
});

test('flags point at what to check', () => {
  const text = analyzeCase(c, model).flags.map(([, t]) => t).join('\n');
  assert.match(text, /30,000 kr/); // announced levy
  assert.match(text, /Energy label E/);
  assert.match(text, /bevaringsværdi 4/);
  assert.match(text, /restricted/); // renting out needs board approval
  const none = analyzeCase(caseFromBrochure({}), model);
  assert.equal(none.ok, false);
  assert.equal(none.flags[0][0], 'serious');
});

test('ejerudgift split', () => {
  assert.deepEqual(ejerudgiftSplit([
    { label: 'Ejendomsværdiskat 2026', amount: 10 }, { label: 'Grundskyld', amount: 5 },
    { label: 'Fællesudgifter', amount: 20 }, { label: 'Fælleslån altanlån', amount: 7 },
    { label: 'Adm. bidrag fælleslån', amount: 1 }, { label: 'Rottebekæmpelse', amount: 1 },
  ]), { taxes: 15, common: 20, loans: 8, other: 1 });
});

test('addresses and postcodes', () => {
  assert.equal(streetPart('Prøvevej 12A, st. th.'), 'Prøvevej 12A');
  assert.deepEqual(postcodeCentre('2720'), [55.68804, 12.48473]);
  assert.ok(postcodeCentre('1452')); // København K range
  assert.equal(postcodeCentre('8000'), null);
});

test('distances between places', async () => {
  const { haversine, routeKey, directionsUrl } = await import('../js/cases-core.js');
  const norreport = { lat: 55.6833, lng: 12.5713 }, vanlose = { lat: 55.6874, lng: 12.4914 };
  const d = haversine(norreport, vanlose);
  assert.ok(d > 4.9 && d < 5.2, `about 5 km, got ${d}`);
  assert.equal(haversine(norreport, norreport), 0);
  assert.equal(routeKey(norreport, vanlose), '55.68330,12.57130,55.68740,12.49140');
  assert.match(directionsUrl(norreport, vanlose, 'bicycling'), /origin=55\.683300,12\.571300&destination=55\.687400,12\.491400&travelmode=bicycling$/);
});

test('0 kr heating or water means paid through the association, blank uses the model', async () => {
  const { caseFromBrochure, caseInputs } = await import('../js/cases-core.js');
  const { DEFAULTS } = await import('../js/engine.js');
  const c = caseFromBrochure({ price: 3000000, water: 'not stated', waterYear: 0 });
  assert.equal(caseInputs(c, DEFAULTS).water, 0);
  assert.equal(caseInputs(c, DEFAULTS).heating, DEFAULTS.heating);
  c.f.waterYear = null;
  assert.equal(caseInputs(c, DEFAULTS).water, DEFAULTS.water);
});

test('public transport: weekday morning time and the quickest journey', async () => {
  const { weekdayMorning, parseTransit, transitUrl } = await import('../js/cases-core.js');
  assert.equal(weekdayMorning(new Date('2026-12-11T10:00:00Z')), '2026-12-14T08:00:00+01:00'); // Friday -> Monday, winter time
  assert.equal(weekdayMorning(new Date('2026-06-09T10:00:00Z')), '2026-06-10T08:00:00+02:00'); // summer time
  assert.match(transitUrl({ lat: 55.7, lng: 12.5 }, { lat: 55.6, lng: 12.6 }, '2026-12-14T08:00:00+01:00'), /api\/v5\/plan\?fromPlace=55\.700000,12\.500000&toPlace=55\.600000,12\.600000&time=2026-12-14T08%3A00%3A00%2B01%3A00/);
  const r = parseTransit({ itineraries: [
    { duration: 1900, transfers: 1, legs: [{ mode: 'WALK', duration: 300 }, { mode: 'BUS', routeShortName: '6A' }, { mode: 'SUBWAY', routeShortName: 'M3' }, { mode: 'WALK', duration: 200 }] },
    { duration: 1500, transfers: 0, legs: [{ mode: 'WALK', duration: 400 }, { mode: 'BUS', routeShortName: '9A' }, { mode: 'WALK', duration: 100 }] },
    { duration: 1200, legs: [{ mode: 'WALK', duration: 1200 }] }, // walking only: not public transport
  ] });
  assert.deepEqual(r, { s: 1500, transfers: 0, lines: ['9A'], walk: 500 });
  assert.equal(parseTransit({ itineraries: [] }), null);
});

test('rent scaled to a flat\'s size, unless the flat has its own', () => {
  const c = { id: 'r', f: { price: 3000000, area: 60 }, d: {} };
  assert.equal(caseInputs(c, model).rent, model.rent);
  assert.equal(caseInputs(c, model, { rentPerM2: 150 }).rent, 9000);
  assert.equal(caseInputs({ ...c, f: { ...c.f, rent: 7000 } }, model, { rentPerM2: 150 }).rent, 7000);
  assert.equal(caseInputs({ ...c, f: { price: 3000000 } }, model, { rentPerM2: 150 }).rent, model.rent); // no area
});

test('listing links: only http(s) web addresses', () => {
  assert.equal(normUrl('edc.dk/sag/2720-123'), 'https://edc.dk/sag/2720-123');
  assert.equal(normUrl(' https://www.example.dk/bolig?id=1 '), 'https://www.example.dk/bolig?id=1');
  assert.equal(normUrl('javascript:alert(1)'), null);
  assert.equal(normUrl('ftp://example.dk/x'), null);
  assert.equal(normUrl('not a link'), null);
  assert.equal(normUrl(''), null);
  assert.ok(validCases([{ id: 'x', f: {}, links: [{ url: 'https://a.dk' }] }]));
  assert.ok(!validCases([{ id: 'x', f: {}, links: 'https://a.dk' }]));
  const u = listingSearchUrl({ f: { address: 'Prøvevej 12', postcode: '2720' }, d: { agency: 'EDC' } });
  assert.match(decodeURIComponent(u), /q=Prøvevej 12 2720 EDC til salg$/);
});

test('the agent chain is the name the brochure repeats', () => {
  assert.equal(brokerChain('danbolig Vanløse … danbolig … kontakt danbolig. Dansk Ejendomsmæglerforening'), 'danbolig');
  assert.equal(brokerChain('EDC Poul Erik Bech · EDC · EDC'), 'EDC');
  assert.equal(brokerChain('the home of a home'), null); // mentioned twice: not enough
});

test('highest price that beats renting', () => {
  const m = { ...model, ...REVIEW, ...rateInputs(0.8), propertyGrowth: 0.02, saleYear: 5, horizon: 10 };
  const c = { id: 'm', f: { price: 3000000, area: 70, ejerudgiftYear: 36000 }, d: {} };
  const r = maxPrice(c, m, 5);
  assert.ok(r && r.price > 0, JSON.stringify(r));
  // the same flat at another price: its value stays at the asking price
  const adv = (price) => analyzeCase({ ...c, f: { ...c.f, price } }, m, 5, { marketValue: c.f.price }).advantage;
  assert.ok(adv(r.price) > 0 && adv(r.price + 10000) < 0);
  // a lower growth outlook gives a lower ceiling
  const low = maxPrice(c, { ...m, propertyGrowth: 0.01 }, 5);
  assert.ok(low.price < r.price || low.below);
  // paying more for the same flat always costs: stronger growth raises the ceiling but doesn't remove it
  const high = maxPrice(c, { ...m, propertyGrowth: 0.05 }, 5);
  assert.ok(high.price > r.price || high.above > 0, JSON.stringify(high));
  assert.equal(maxPrice({ id: 'n', f: {} }, m, 5), null);
});

test('a planned association loan: read from the brochure, added to the ejerudgift, not cash at purchase', async () => {
  const { plannedLoanYear, PLANNED_LOAN } = await import('../js/cases-core.js');
  const pages = structuredClone(PAGES);
  const p = pages[1].lines, i = p.findIndex((l) => l.segs.some((s) => /Husdyr/.test(s.text)));
  p.splice(i + 1, 0, { segs: [{ x: 0.6, text: 'Planlagt istandsættelse: Projektet finansieres ved fælleslån. Nærværende' } ] },
    { segs: [{ x: 0.6, text: 'lejlighed skal forvente et fælleslån på kr. 120.000,50.' }] });
  const d = parseBrochure(pages);
  assert.deepEqual(d.plannedLoans.map((l) => l.amount), [120000.5]);
  assert.equal(d.upcoming.length, 1); // the levy paid in cash stays where it was
  const k = caseFromBrochure(d, 'x.pdf');
  assert.equal(k.f.plannedLoan, 120000.5);
  // 30-year annuity at 4.5 %: 120.000,50 × 0,045 / (1 − 1,045^−30)
  const yearly = (120000.5 * 0.045) / (1 - 1.045 ** -30);
  assert.ok(Math.abs(plannedLoanYear(120000.5) - yearly) < 1e-6);
  assert.equal(PLANNED_LOAN.years, 30);
  const m = { ...DEFAULTS, ...REVIEW };
  assert.ok(Math.abs(caseInputs(k, m).ejerudgift - (caseInputs(c, m).ejerudgift + yearly / 12)) < 1e-6);
  const a = analyzeCase(k, m, 5);
  assert.equal(a.effectivePrice, 3000000 + 60000 + 120000.5);
  assert.ok(a.flags.some(([lvl, t]) => lvl === 'serious' && /joint loan/.test(t))); // over 4 % of the price
  // a fælleslån already taken (no future wording) is not a planned one
  const pages2 = structuredClone(PAGES);
  pages2[1].lines.splice(i + 1, 0, { segs: [{ x: 0.6, text: 'Foreningen har et fælleslån med restgæld kr. 500.000,00.' }] });
  assert.deepEqual(parseBrochure(pages2).plannedLoans, []);
});

test('address lookup: OpenStreetMap results are taken only for exactly this address', async () => {
  const { splitStreet, addressSearchUrls, pickAddress } = await import('../js/cases-core.js');
  assert.deepEqual(splitStreet('Prøvevej 12, 1. tv.'), { street: 'Prøvevej', number: '12' });
  assert.deepEqual(splitStreet('Testgade 3 B'), { street: 'Testgade', number: '3B' });
  assert.equal(splitStreet('Eksempelvej'), null);
  const f = { address: 'Eksempel Alle 7, st. th.', postcode: '2720', city: 'Vanløse' };
  const urls = addressSearchUrls(f);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /street=7%20Eksempel%20Alle&postalcode=2720$/);
  assert.match(urls[1], /&q=Eksempel%20Alle%207%2C%202720%20Vanl%C3%B8se$/);
  const hit = (n, road, pc, lat = 55.68) => ({ lat: String(lat), lon: '12.49', address: { house_number: n, road, postcode: pc } });
  // a neighbouring number, another postcode or another street is not this flat
  assert.equal(pickAddress([hit('9', 'Eksempel Allé', '2720'), hit('7', 'Eksempel Allé', '2700'), hit('7', 'Eksempelgade', '2720')], f), null);
  // accents and spacing don't matter
  assert.deepEqual(pickAddress([hit('9', 'Eksempel Allé', '2720', 1), hit('7', 'Eksempel Allé', '2720', 55.69)], f), { lat: 55.69, lng: 12.49, source: 'address' });
  assert.equal(pickAddress(null, f), null);
  assert.ok(pickAddress([hit('3b', 'Testgade', '2720')], { address: 'Testgade 3B', postcode: '2720' }));
});

test('bids: the asking price and round bids below it, and what a lower price changes', async () => {
  const { bidPrices, analyzeBid, analyzeCase } = await import('../js/cases-core.js');
  const { DEFAULTS, REVIEW } = await import('../js/engine.js');
  assert.deepEqual(bidPrices(3195000), [3195000, 3115000, 3035000, 2955000, 2875000]);
  assert.deepEqual(bidPrices(3195000, 3000000), [3195000, 3115000, 3035000, 3000000, 2955000, 2875000]);
  assert.deepEqual(bidPrices(3195000, 3035000).length, 5); // already a column
  assert.deepEqual(bidPrices(0), []);
  const model = { ...DEFAULTS, ...REVIEW, saleYear: 5, horizon: 30 };
  const c = { id: 'x', f: { address: 'Prøvevej 12', postcode: '2720', price: 3000000, ejerudgiftYear: 36000, heatingYear: 9000, waterYear: 0, area: 60 }, d: {} };
  const ask = analyzeCase(c, model, 5), bid = analyzeBid(c, model, 5, 2850000);
  assert.equal(bid.inputs.price, 2850000);
  assert.equal(bid.inputs.downPayment, ask.inputs.downPayment); // the same cash in
  assert.ok(bid.loans < ask.loans && bid.cash < ask.cash && bid.monthlyNet < ask.monthlyNet);
  // valued at what you pay (the default), a lower price changes only the costs: the gain on renting barely moves
  assert.ok(Math.abs(bid.advantage - ask.advantage) < 20000, String(bid.advantage - ask.advantage));
  // valued at the asking price, the discount is a gain on day one
  const opt = analyzeBid(c, model, 5, 2850000, {}, 'asking');
  assert.ok(opt.advantage - ask.advantage > 150000);
  // valued from comparable sales: paying the asking price for a flat worth less is a loss
  const cv = { ...c, f: { ...c.f, compValue: 2900000 } };
  assert.ok(analyzeBid(cv, model, 5, 3000000, {}, 'comps').advantage < ask.advantage - 80000);
  assert.equal(analyzeBid(c, model, 5, 2850000, {}, 'comps').advantage, bid.advantage); // no value yet: what you pay
  assert.equal(bid.inputs.ejerudgift, ask.inputs.ejerudgift); // follows the valuation, not the price
  assert.equal(c.f.price, 3000000); // the flat itself is unchanged
});

test('bid columns: named prices join the steps, each price once', async () => {
  const { bidColumns } = await import('../js/cases-core.js');
  const cols = bidColumns(3195000, [{ price: 3000000, tag: 'Your bid' }, { price: 3035000, tag: 'Sheet: first bid' }, { price: 3100000, tag: 'Sheet: most' }, { price: 9e6, tag: 'slip' }]);
  assert.deepEqual(cols.map((x) => x.price), [3195000, 3115000, 3100000, 3035000, 3000000, 2955000, 2875000]);
  assert.deepEqual(cols.find((x) => x.price === 3035000).tags, ['Sheet: first bid']); // a step that is also named
  assert.deepEqual(cols[0].tags, []);
});

test('a flat is marked Sold only when Boligsiden confirms it; a search gap undoes an automatic Sold', async () => {
  const { applySold, mergeListing } = await import('../js/listing.js');
  const listed = mergeListing(null, { found: true, source: 'boligsiden', price: 3000000, addressId: '0a3f50a0-0000-0000-0000-000000000001', changes: [] }, new Date('2026-11-01T08:00:00Z'));
  assert.equal(listed.addressId, '0a3f50a0-0000-0000-0000-000000000001');
  // out of the search but still on the market: a gap, not a sale
  const gap = mergeListing(listed, { found: false, onMarket: true }, new Date('2026-11-02T08:00:00Z'));
  assert.equal(gap.found, true);
  assert.equal(gap.gone, null);
  // out of the search, address record unknown: gone but not confirmed, so no Sold
  // one miss is only noted (and asked again in three hours); a second miss makes it gone, from the first day
  const once = mergeListing(listed, { found: false }, new Date('2026-11-02T08:00:00Z'));
  assert.deepEqual([once.found, once.gone, once.missed], [true, null, '2026-11-02']);
  const { listingDue } = await import('../js/listing.js');
  const q = { status: 'new', f: { address: 'Prøvevej 12, 3. th', postcode: '2700' } };
  assert.equal(listingDue({ ...q, listing: { ...once, checked: new Date(Date.now() - 4 * 3600e3).toISOString() } }), true);
  assert.equal(listingDue({ ...q, listing: { ...listed, checked: new Date(Date.now() - 4 * 3600e3).toISOString() } }), false);
  assert.equal(mergeListing(once, { found: true, source: 'boligsiden', price: 3000000, changes: [] }, new Date('2026-11-02T12:00:00Z')).missed, undefined);
  const unsure = mergeListing(once, { found: false }, new Date('2026-11-02T12:00:00Z'));
  assert.deepEqual([unsure.found, unsure.gone, unsure.offMarket], [false, '2026-11-02', null]);
  const c = { status: 'shortlist', listing: unsure };
  assert.equal(applySold(c), false);
  // confirmed off the market: Sold, once; a status changed by hand stays
  c.listing = mergeListing(listed, { found: false, onMarket: false }, new Date('2026-11-02T08:00:00Z'));
  assert.equal(applySold(c), true);
  assert.equal(c.status, 'sold');
  c.status = 'viewing';
  assert.equal(applySold(c), false);
  // a registered sale after the listing started confirms it too; an older one does not
  const sold = mergeListing(listed, { found: false, onMarket: null, sale: { price: 2950000, date: '2026-11-20' } }, new Date('2026-11-21T08:00:00Z'));
  assert.deepEqual(sold.sale, { price: 2950000, date: '2026-11-20' });
  assert.equal(mergeListing(listed, { found: false, sale: { price: 1, date: '2019-01-01' } }, new Date('2026-11-21T08:00:00Z')).sale ?? null, null);
  // an automatic Sold set without confirmation (the old rule) is undone
  const old = { status: 'sold', soldAuto: { gone: '2026-11-02', was: 'new' }, listing: unsure };
  assert.equal(applySold(old), true);
  assert.equal(old.status, 'new');
  const r = { status: 'rejected', listing: c.listing };
  assert.equal(applySold(r), false);
  const manual = { status: 'sold', listing: { found: true } }; // marked by hand: kept
  assert.equal(applySold(manual), false);
});

test('a flat never seen for sale whose listing ended as sold recently is marked Sold', async () => {
  const { applySold, mergeListing, listingDue } = await import('../js/listing.js');
  const never = { found: false, checked: new Date().toISOString() };
  const q = { status: 'new', f: { address: 'Prøvevej 12, st. tv', postcode: '2700' } };
  assert.equal(listingDue({ ...q, listing: never }), true); // its address record hasn't been looked at yet
  const l = mergeListing(never, { found: false, onMarket: false, soldCase: '2026-11-05', addressId: 'a' }, new Date('2026-11-20T08:00:00Z'));
  assert.deepEqual([l.gone, l.soldCase, l.addressId, l.looked], ['2026-11-05', '2026-11-05', 'a', true]);
  const c = { ...q, listing: l };
  assert.equal(applySold(c), true);
  assert.equal(c.status, 'sold');
  // a sold listing long ago is someone else's sale
  assert.equal(mergeListing(never, { found: false, onMarket: false, soldCase: '2025-01-01' }, new Date('2026-11-20T08:00:00Z')).gone, null);
});

