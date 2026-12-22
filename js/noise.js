// Road noise: the level at each flat from the environment agency's 2022 noise map, asked through the app's Worker
// (/api/noise) and kept with the case as c.roadNoise. The map is worked out, not measured. Pure functions, no DOM.

// Denmark's guideline limit for road noise at homes; from 10 dB above it a home counts as heavily exposed
export const NOISE_LIMIT = 58;

// The levels to choose from in the must-haves: the top of each of the map's bands, in words
export const NOISE_STEPS = [[54, 'quiet (under 55 dB)'], [59, 'around the limit (59 dB)'], [64, 'above the limit (64 dB)'], [69, 'noisy (69 dB)'], [74, 'very noisy (74 dB)']];

// The map's band names: Lden5559 -> [55, 59], LdenGreaterThan75 -> [75, null]
export function bandOf(name) {
  const m = /^L(?:den|night)(?:(\d\d)(\d\d)|GreaterThan(\d\d))$/.exec(String(name || ''));
  return !m ? null : m[3] ? [+m[3], null] : [+m[1], +m[2]];
}
const isBand = (b) => Array.isArray(b) && Number.isFinite(b[0]) && (b[1] === null || Number.isFinite(b[1]));

// Where to ask for a flat: its address on Boligsiden, else its pin on the map (a postcode's centre is no use)
export function noiseQuery(c) {
  if (c.listing?.addressId) return { key: `addr:${c.listing.addressId}`, params: { addr: c.listing.addressId } };
  const l = c.loc;
  if (!l || l.source === 'postcode' || !Number.isFinite(l.lat) || !Number.isFinite(l.lng)) return null;
  const lat = l.lat.toFixed(5), lng = l.lng.toFixed(5);
  return { key: `at:${lat},${lng}`, params: { lat, lng } };
}
export const noiseUrl = (q) => `/api/noise?${new URLSearchParams(q.params)}`;

// Is it time to ask? When there is no level yet or the flat's place changed; a failed look-up again after a day, and
// a level after half a year (the map is redone every five years)
export function noiseDue(c, now = Date.now()) {
  const q = noiseQuery(c), n = c.roadNoise;
  if (!q || c.status === 'rejected') return false;
  if (!n || n.key !== q.key) return true;
  return !(now - Date.parse(n.checked) < (n.error ? 1 : 180) * 864e5);
}

// The case's noise record after an answer; a failed look-up keeps the level known for the same place
export function mergeNoise(prev, q, ans, now = new Date()) {
  const checked = now.toISOString();
  if (!ans || ans.error || !('day' in ans)) return { ...(prev?.key === q.key ? prev : {}), key: q.key, checked, error: String(ans?.error || 'No answer') };
  return { key: q.key, checked, map: ans.map || null, day: isBand(ans.day) ? ans.day : null, night: isBand(ans.night) ? ans.night : null, year: ans.year || null };
}

const bandText = (b) => (b[1] === null ? `${b[0]} dB or more` : `${b[0]}–${b[1]} dB`);
// What the record says: { level: sorts from quiet to loud, day, night: as text, word, tone: 'ok' | 'mid' | 'bad' }, or null
export function noiseSummary(c) {
  const n = c?.roadNoise;
  if (!n?.map) return null;
  const from = isBand(n.day) ? n.day[0] : null;
  const [word, tone] = from === null ? ['quiet', 'ok'] : from < 60 ? ['around the limit', 'ok'] : from < 65 ? ['above the limit', 'mid'] : from < 70 ? ['noisy', 'bad'] : ['very noisy', 'bad'];
  return { level: from ?? 50, day: from === null ? 'under 55 dB' : bandText(n.day), night: isBand(n.night) ? bandText(n.night) : 'under 50 dB', word, tone, atPin: n.key.startsWith('at:') && c.loc?.source === 'manual' };
}
// Whether the level is at most `max` dB: true, false, or null when not known
export function noiseWithin(c, max) {
  const s = noiseSummary(c);
  if (!s) return null;
  if (!isBand(c.roadNoise.day)) return max >= 54 ? true : null; // under 55 dB, the lowest on the map
  const [from, to] = c.roadNoise.day;
  return to !== null && to <= max ? true : from > max ? false : null;
}

export const NOISE_NOTE = `The yearly average from road traffic outside the building, at its loudest side, from Miljøstyrelsen's noise map of 2022. Worked out from the traffic, not measured, and rooms facing away from the road are quieter. The guideline limit for homes is ${NOISE_LIMIT} dB; 10 dB more sounds about twice as loud.`;

// A point for the case page, or null
export function noiseFlag(c) {
  const s = noiseSummary(c);
  if (!s || s.level < 60) return null;
  return [s.level >= 70 ? 'serious' : 'warning', `Road noise: ${s.day} outside the building's loudest side (${s.night} at night), above the guideline limit of ${NOISE_LIMIT} dB${s.level >= 70 ? ', in the range the environment agency calls heavily exposed' : ''}. Check which rooms face the road and how old the windows are, and listen in the bedroom at rush hour.`];
}
