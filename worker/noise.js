// /api/noise: how loud the road traffic is at a flat, from the Danish environment agency's (Miljøstyrelsen) noise
// map of 2022, as published for the EU (INSPIRE, haleconnect.com). The map has 5 dB bands of the yearly average
// level, for the whole day (Lden: evenings and nights count extra) and for the night (Lnight). It starts at 55 dB for
// the day and 50 dB for the night: below that there is no band.
//   GET /api/noise?addr=<Boligsiden address id>   or   ?lat=…&lng=…
// Only answers the app's own pages (or a signed-in script).

import { API, getJson } from './listing.js';
import { bandOf } from '../js/noise.js';

const SERVICE = 'https://haleconnect.com/ows/services/org.223.';
// every road in and around Copenhagen, Aarhus, Odense and Aalborg; the state's big roads in the rest of the country
export const MAPS = {
  city: { day: 'e7df8b1d-678e-41db-992e-d470e063e648', night: '2262a918-aa2b-4e6c-9b93-e77f5f388a08' },
  major: { day: 'd858fa85-509e-4000-99cf-c1d635fad150', night: 'a75380f9-cac1-4451-9513-3fce637340b2' },
};
const LAYER = 'envHealthDeterminantMeasure';
const NEAR = 2; // metres a pixel: the service answers for about 5 pixels around the point, so 10 m: the flat's facades
const WIDE = 200; // the same for about a kilometre: is the place on this map at all?
const TTL = 30 * 86400;
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });

export function noiseUrl(id, at, mPerPixel, count = 50) {
  const dy = (50.5 * mPerPixel) / 111320, dx = dy / Math.cos((at.lat * Math.PI) / 180);
  return `${SERVICE}${id}_wms?${new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetFeatureInfo', LAYERS: LAYER, QUERY_LAYERS: LAYER, STYLES: '', CRS: 'EPSG:4326',
    BBOX: [at.lat - dy, at.lng - dx, at.lat + dy, at.lng + dx].map((x) => x.toFixed(7)).join(','),
    WIDTH: '101', HEIGHT: '101', FORMAT: 'image/png', INFO_FORMAT: 'application/geo+json', I: '50', J: '50', FEATURE_COUNT: String(count),
  })}`;
}

// The bands ([from, to] in dB, to null for the open top one) in the map's answer
export function bandsIn(answer) {
  if (answer?.type !== 'FeatureCollection') throw new Error('The noise map sent no list of areas');
  const names = JSON.stringify(answer.features || []).match(/NoiseIndicatorRangeValue\/\w+/g) || [];
  return names.map((n) => bandOf(n.split('/')[1])).filter(Boolean);
}
const loudest = (bands) => bands.reduce((a, b) => (!a || b[0] > a[0] ? b : a), null);

// The level at a place: { map: 'city' | 'major', day, night } (a band, or null: below the map's lowest band), or
// { map: null } where the maps can't tell
export async function noiseAt(at, get = getMap) {
  const near = async (id) => loudest(bandsIn(await get(noiseUrl(id, at, NEAR))));
  const [day, night] = await Promise.all([near(MAPS.city.day), near(MAPS.city.night)]);
  if (day || night || bandsIn(await get(noiseUrl(MAPS.city.day, at, WIDE, 1))).length) return { map: 'city', day, night };
  // outside the cities only the big roads are mapped: no band there says nothing about the other roads
  const [d, n] = await Promise.all([near(MAPS.major.day), near(MAPS.major.night)]);
  return d || n ? { map: 'major', day: d, night: n } : { map: null, day: null, night: null };
}

async function getMap(url) {
  const r = await fetch(url, { headers: { accept: 'application/geo+json', 'user-agent': 'apartment-analyzer (personal use)' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`The noise map answered ${r.status}`);
  return r.json();
}

/** @param {Request} request @param {any} _env @param {{ signedIn?: (r: Request) => Promise<boolean> }} [opts] */
export async function handleNoise(request, _env, opts = {}) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/noise') return null;
  if (request.method !== 'GET') return json({ error: 'GET only' }, 405);
  const site = request.headers.get('sec-fetch-site'), origin = request.headers.get('origin');
  const own = site === 'same-origin' || (origin && origin === url.origin);
  if (!own && !(opts.signedIn && (await opts.signedIn(request)))) return json({ error: 'Only for the app itself' }, 403);
  const addr = url.searchParams.get('addr') || '';
  let at = { lat: parseFloat(url.searchParams.get('lat') || ''), lng: parseFloat(url.searchParams.get('lng') || '') };
  if (addr ? !/^[0-9a-f-]{36}$/i.test(addr) : !(at.lat > 54 && at.lat < 58 && at.lng > 7 && at.lng < 16)) return json({ error: 'An address id, or a place in Denmark, is needed' }, 400);

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(`${url.origin}/api/noise?${addr ? `addr=${addr.toLowerCase()}` : `lat=${at.lat.toFixed(5)}&lng=${at.lng.toFixed(5)}`}`);
  const hit = cache && (await cache.match(key));
  if (hit) return hit;
  try {
    if (addr) {
      const c = (await getJson(`${API}/addresses/${addr}`))?.coordinates;
      if (!Number.isFinite(c?.lat) || !Number.isFinite(c?.lon)) throw new Error('Boligsiden has no position for this address');
      at = { lat: c.lat, lng: c.lon };
    }
    const res = json({ ...(await noiseAt(at)), year: 2022 }, 200, { 'cache-control': `public, max-age=${TTL}` });
    if (cache) await cache.put(key, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    return json({ error: String(e?.message || e) }, 502);
  }
}
