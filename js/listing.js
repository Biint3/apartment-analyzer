// Listing watch: each flat's listing on Boligsiden, asked through the app's Worker (/api/listing) at most once a
// day: asking price, days on the market and price changes. What the app sees is kept with the case
// (c.listing), with its own record of the prices it saw, so a cut stays visible. Pure functions, no DOM.

// The address parts the Worker matches on: "Prøvevej 12B, 3. th." -> street, number, floor, door
export function listingQuery(c) {
  const parts = String(c.f?.address || '').split(',').map((x) => x.trim());
  const m = /^(.*\D)\s+(\d+\s?[A-Za-zÆØÅæøå]?)$/.exec(parts[0] || '');
  if (!m || !/^\d{4}$/.test(String(c.f?.postcode || ''))) return null;
  const rest = parts.slice(1).join(' ').toLowerCase();
  const fl = /(?:^|\s)(st|stuen|kl|kld|\d{1,2})\.?(?=\s|$)/.exec(rest);
  const door = /(?:^|\s)(tv|th|mf|\d{1,3})\.?\s*$/.exec(rest.replace(fl ? fl[0] : '', ' ').trim());
  return { street: m[1].trim(), number: m[2].replace(/\s/g, ''), floor: fl ? (/^st/.test(fl[1]) ? 'st' : /^k/.test(fl[1]) ? 'kl' : fl[1]) : '', door: door ? door[1] : '', postcode: String(c.f.postcode) };
}
export const listingUrl = (q, addressId, city) => `/api/listing?${new URLSearchParams({ ...q, ...(addressId ? { addr: addressId } : city ? { city } : {}) })}`;

const DAY = 864e5;
// Is it time to ask again? Once a day; a flat never found, once a week (one that left the market, daily for
// four months, to see the sale registered or the listing come back); rejected flats never. A listing just missed, or gone without
// confirmation, is asked again after three hours: a single miss is often only a hiccup of the search.
const recentlyGone = (l) => !!l?.gone && Date.now() - Date.parse(l.gone) < 120 * DAY;
const unsure = (l) => !!l?.missed || (!!l?.gone && !l.found && l.offMarket !== true && !l.sale && recentlyGone(l));
export const listingDue = (c, now = Date.now()) => c.status !== 'rejected' && !!listingQuery(c)
  // (a flat never found whose address record hasn't been looked at yet is asked at once)
  && (!c.listing?.checked || (c.listing.found === false && !c.listing.looked && !c.listing.gone) || now - Date.parse(c.listing.checked) > (unsure(c.listing) ? 0.125 : c.listing.found === false && !recentlyGone(c.listing) ? 7 : 0.9) * DAY);

// The case's listing record after an answer from the Worker
export function mergeListing(prev, ans, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const p = prev || {};
  if (!ans || ans.error) return { ...p, checked: now.toISOString(), error: ans?.error || 'No answer' };
  if (!ans.found) {
    // Boligsiden's address record says it is still for sale: a gap in the search, not a sale
    if (ans.onMarket === true && p.found) return { ...p, checked: now.toISOString(), missed: today, error: undefined };
    // a sale registered after the listing started
    const from = p.listed || p.seen?.[0]?.date || p.history?.[0]?.date || p.missed || today;
    const sale = ans.sale && from && ans.sale.date >= from ? ans.sale : p.sale || null;
    // the listing ended as sold (purchase agreement signed): after it was listed, or, for a flat the app never saw
    // listed, within the last 90 days
    const sinceFrom = p.found || p.gone ? from : new Date(now - 90 * 864e5).toISOString().slice(0, 10);
    const soldCase = ans.onMarket !== true && ans.soldCase && ans.soldCase >= sinceFrom ? ans.soldCase : p.soldCase || null;
    const addressId = ans.addressId || p.addressId || null;
    // the first miss of a listed flat is only noted (unless Boligsiden confirms it): it is gone once a later check
    // misses it too, from the first day
    if (p.found && !p.missed && ans.onMarket !== false && !sale && !soldCase) return { ...p, checked: now.toISOString(), missed: today, addressId, error: undefined };
    const gone = p.found ? p.missed || today : p.gone || soldCase || null;
    return { ...p, checked: now.toISOString(), found: false, gone, addressId, looked: true, offMarket: ans.onMarket === false ? true : ans.onMarket === true ? false : p.offMarket ?? null, sale, soldCase, missed: undefined, error: undefined };
  }
  // the prices seen: the portal's history plus the app's own observations, one per change
  const seen = [...(p.seen || [])];
  if (ans.price > 0 && seen[seen.length - 1]?.price !== ans.price) seen.push({ date: today, price: ans.price });
  const history = [...(ans.changes || []), ...seen].filter((x) => x && x.price > 0 && x.date).sort((a, b) => a.date.localeCompare(b.date))
    .filter((x, i, a) => i === 0 || x.price !== a[i - 1].price);
  return {
    checked: now.toISOString(), found: true, source: ans.source, url: ans.url || p.url || null, addressId: ans.addressId || p.addressId || null,
    price: ans.price ?? null, days: ans.days ?? null, totalDays: ans.totalDays ?? null, listed: ans.listed || p.listed || null,
    changePct: ans.changePct ?? null, seen, history, gone: null,
    balcony: typeof ans.balcony === 'boolean' ? ans.balcony : null, lift: typeof ans.lift === 'boolean' ? ans.lift : null,
    openHouse: typeof ans.openHouse === 'string' && !isNaN(Date.parse(ans.openHouse)) ? ans.openHouse : null,
  };
}

// Is the flat really sold? Its listing has gone from Boligsiden AND Boligsiden's address record confirms it: off the
// market, or a sale registered after the listing. A listing that only drops out of the search proves nothing.
export const soldConfirmed = (l) => !!l?.gone && !l.found && (l.offMarket === true || !!l.sale || !!l.soldCase);

// A confirmed sold flat is marked Sold, once each time it goes (a status changed by hand afterwards stays); an
// automatic Sold that is no longer confirmed (the listing came back, or it was set before confirmation existed)
// is undone. Rejected flats are left alone. Changes the case; true when its status changed.
export function applySold(c) {
  const gone = c.listing?.gone || null;
  if (soldConfirmed(c.listing) && c.status !== 'sold' && c.status !== 'rejected' && c.soldAuto?.gone !== gone) {
    c.soldAuto = { gone, was: c.status || 'new' };
    c.status = 'sold';
    return true;
  }
  if (c.status === 'sold' && c.soldAuto && !soldConfirmed(c.listing)) {
    c.status = c.soldAuto.was || 'new';
    delete c.soldAuto;
    return true;
  }
  return false;
}

// The listing in a few numbers: { days, first, now, cutPct, cuts } (cutPct negative for a cut)
export function listingSummary(l) {
  if (!l?.found && !l?.gone) return null;
  const h = l.history || [];
  const first = h[0]?.price || l.price || null, now = l.price || h[h.length - 1]?.price || null;
  const cuts = h.filter((x, i) => i > 0 && x.price < h[i - 1].price).length;
  const cutPct = typeof l.changePct === 'number' && l.changePct !== 0 ? l.changePct / 100 : first && now ? now / first - 1 : 0;
  return { days: l.days, totalDays: l.totalDays, first, now, cutPct, cuts, gone: l.gone || null };
}

// A point for the case page and the bidding advice, or null
export function listingFlag(c) {
  const s = listingSummary(c.listing);
  if (!s) return null;
  const kr = (n) => Math.round(n).toLocaleString('en-GB') + ' kr';
  const l = c.listing;
  if (s.gone && l.sale) return ['warning', `Sold: the sale of ${kr(l.sale.price)} was registered on ${l.sale.date} (the listing left Boligsiden on ${s.gone}).`];
  if (s.gone && l.soldCase) return ['warning', `Sold: the purchase agreement was signed on ${l.soldCase} (Boligsiden); the sale shows in the public register a few weeks later.`];
  if (s.gone && l.offMarket) return ['warning', `Off the market since ${s.gone}: Boligsiden no longer has it for sale, so it is most likely sold (the sale shows in the public register a few weeks later).`];
  if (s.gone) return ['warning', `The listing has not been in Boligsiden's search since ${s.gone}, but that is not confirmed as sold yet: check the agent's page.`];
  const bits = [];
  if (s.days != null) bits.push(`on the market for ${s.days} days${s.totalDays > s.days ? ` (${s.totalDays} in all, counting an earlier listing)` : ''}`);
  if (s.cutPct > 0.001) bits.push(`the asking price has been raised by ${(s.cutPct * 100).toFixed(1)} %${s.first && s.now ? ` (${kr(s.first)} → ${kr(s.now)})` : ''}`);
  if (s.cutPct < -0.001) bits.push(`the price has been cut ${s.cuts > 1 ? s.cuts + ' times ' : ''}by ${Math.abs(s.cutPct * 100).toFixed(1)} %${s.first && s.now ? ` (${kr(s.first)} → ${kr(s.now)})` : ''}`);
  if (!bits.length) return null;
  const leverage = (s.days ?? 0) >= 90 || s.cutPct <= -0.03;
  const mismatch = s.now && c.f?.price > 0 && Math.abs(s.now - c.f.price) >= 1000 ? ` Boligsiden asks ${kr(s.now)}, the case has ${kr(c.f.price)}: update the price if it changed.` : '';
  return [leverage ? 'info' : 'info', `Listing: ${bits.join('; ')}.${leverage ? ' A long time on the market or a cut usually means room to bid lower.' : ''}${mismatch}`];
}
