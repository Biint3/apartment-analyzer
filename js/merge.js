// Three-way merge of the stored data (sync.js, and two tabs of the same browser in app.js and cases.js):
// what changed here and what changed elsewhere since both last agreed (the base) are put together, so an edit
// is only up against another edit of the very same field. Pure functions on plain JSON data.

const isPlain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
// what tells the entries of a list apart: flats and places by id, links by address
const entryKey = (x) => (typeof x?.id === 'string' ? x.id : typeof x?.url === 'string' ? x.url : null);
const isKeyed = (a) => Array.isArray(a) && a.every((x) => entryKey(x) != null) && new Set(a.map(entryKey)).size === a.length;

// Taken whole: half of one position or route and half of another makes no sense
const WHOLE = new Set(['loc', 'listing', 'roadNoise', 'floorPlan', 'soldAuto', 'fromCase']);
const WHOLE_INSIDE = new Set(['routes', 'transit']);
// Filled in by the app itself: a change here is no reason to keep a flat that was deleted elsewhere
const AUTOMATIC = new Set(['loc', 'locTried', 'listing', 'roadNoise', 'routes', 'transit', 'soldAuto']);

export function sameData(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameData(x, b[i]));
  if (!isPlain(a) || !isPlain(b)) return false;
  const ks = Object.keys(a);
  return ks.length === Object.keys(b).length && ks.every((k) => k in b && sameData(a[k], b[k]));
}

const byHand = (x) => (isPlain(x) ? Object.fromEntries(Object.entries(x).filter(([k]) => !AUTOMATIC.has(k))) : x);

// base: what both sides last agreed on (undefined when that isn't known: then nothing counts as deleted).
// Where both sides changed the same field, ours stays, or theirs with { theirsWin: true }.
export function merge3(base, mine, theirs, opts = {}, key = '') {
  if (sameData(mine, theirs)) return mine;
  if (base !== undefined && sameData(mine, base)) return theirs;
  if (base !== undefined && sameData(theirs, base)) return mine;
  if (WHOLE.has(key)) {
    // the listing and the road noise as last looked up
    if ((key === 'listing' || key === 'roadNoise') && mine && theirs) return String(theirs.checked || '') > String(mine.checked || '') ? theirs : mine;
  } else if (isPlain(mine) && isPlain(theirs)) {
    const b = isPlain(base) ? base : undefined, out = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      if (k === '__proto__') continue;
      const inMine = Object.hasOwn(mine, k), inTheirs = Object.hasOwn(theirs, k);
      if (inMine && inTheirs) out[k] = WHOLE_INSIDE.has(key) ? pickEntry(b?.[k], mine[k], theirs[k], opts) : merge3(b?.[k], mine[k], theirs[k], opts, k);
      // on one side only: new there, or deleted on the other; an entry changed since is kept
      else if (!b || !Object.hasOwn(b, k) || !sameData(inMine ? mine[k] : theirs[k], b[k])) out[k] = inMine ? mine[k] : theirs[k];
    }
    return out;
  } else if (isKeyed(mine) && isKeyed(theirs) && (mine.length || theirs.length)) {
    return mergeLists(isKeyed(base) ? base : undefined, mine, theirs, opts);
  } else if (Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs) && base.length === mine.length && base.length === theirs.length
    && [base, mine, theirs].every((l) => l.every(isPlain))) {
    // the same rows on both sides, such as a sheet's checklist: row by row
    return mine.map((x, i) => merge3(base[i], x, theirs[i], opts));
  } else if ((key === 'notes' || key === 'note') && typeof mine === 'string' && typeof theirs === 'string') {
    // notes written in two places: both are kept
    if (mine.includes(theirs)) return mine;
    if (theirs.includes(mine)) return theirs;
    return opts.theirsWin ? `${theirs}\n\n${mine}` : `${mine}\n\n${theirs}`;
  }
  return opts.theirsWin ? theirs : mine;
}

function pickEntry(base, mine, theirs, opts) {
  if (base !== undefined && sameData(mine, base)) return theirs;
  if (base !== undefined && sameData(theirs, base)) return mine;
  return opts.theirsWin ? theirs : mine;
}

function mergeLists(base, mine, theirs, opts) {
  const index = (l) => new Map((l || []).map((x) => [entryKey(x), x]));
  const b = index(base), m = index(mine), t = index(theirs);
  const merged = new Map();
  for (const k of new Set([...m.keys(), ...t.keys()])) {
    const inM = m.has(k), inT = t.has(k);
    if (inM && inT) { merged.set(k, merge3(b.get(k), m.get(k), t.get(k), opts)); continue; }
    const x = inM ? m.get(k) : t.get(k);
    if (!b.has(k) || !sameData(byHand(x), byHand(b.get(k)))) merged.set(k, x);
  }
  // the order of the side that moved entries; what only the other side has comes after
  const order = (l) => l.map(entryKey).filter((k) => m.has(k) && t.has(k)).join('\n');
  const [first, second] = !base || order(mine) !== order(base) ? [m, t] : [t, m];
  return [...new Set([...first.keys(), ...second.keys()])].filter((k) => merged.has(k)).map((k) => merged.get(k));
}

// Make target the same as source without replacing the objects in it: work under way (a listing look-up, a
// route) may hold on to a flat, and what it writes there must not be lost.
export function assignInto(target, source) {
  if (target === source) return;
  for (const k of Object.keys(target)) if (!Object.hasOwn(source, k)) delete target[k];
  for (const [k, v] of Object.entries(source)) {
    const old = target[k];
    if (old === v) continue;
    if (isPlain(old) && isPlain(v)) assignInto(old, v);
    else if (isKeyed(old) && isKeyed(v)) {
      const had = new Map(old.map((x) => [entryKey(x), x]));
      const list = v.map((x) => { const o = had.get(entryKey(x)); if (!o) return x; assignInto(o, x); return o; });
      old.splice(0, old.length, ...list);
    } else target[k] = v;
  }
}
