// Photos from sales brochures: pulled out of the PDF with pdf.js, kept in the browser's IndexedDB
// (localStorage is far too small for images). Nothing leaves the browser.

import { shareToken, sharedFetch } from './storage.js';

// Brokers export room photos at about 1024–1280 px, mostly 3:2 (landscape or portrait). The other images
// in a brochure are logos, maps, agent portraits, team photos and floor plans: other shapes or sizes.
export function isPhotoShape(w, h, kind) {
  if (kind === 1) return false; // 1-bit masks
  const long = Math.max(w, h), short = Math.min(w, h), r = long / short;
  if (long < 600 || long > 1600 || short < 400) return false;
  // landscape from 5:4 to 16:9 (some brokers crop the cover photo 5:4); portrait only 2:3,
  // since broker portraits are 3:4
  return w > h ? r >= 1.2 && r <= 1.8 : r >= 1.42 && r <= 1.56;
}

// Marketing brochures (EDC's, for one) carry the room photos at print size, 2000–2800 px, from square to
// 16:9, some portrait. Big images in those shapes count as photos when a brochure has fewer than
// MIN_STRICT of the usual ones; headshots are far smaller, full-page A4 adverts larger (3508 px at
// 300 dpi), and maps and grey portraits are dropped by colour.
export function isPrintPhotoShape(w, h, kind) {
  if (kind === 1) return false;
  const long = Math.max(w, h), short = Math.min(w, h), r = long / short;
  if (long < 1200 || long > 3000 || short < 800) return false;
  return w >= h ? r <= 1.8 : r <= 1.56;
}
const MIN_STRICT = 3;

export const MAX_PHOTOS = 40; // a listing's gallery has 15 to 30
const PHOTO_LONG = 1024; // stored size, long side
const PHOTO_Q = 0.72;

function photoCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// A pdf.js image object -> canvas. pdf.js gives either an ImageBitmap or raw RGB/RGBA pixels.
function imageToCanvas(img) {
  const { width: w, height: h } = img;
  const c = photoCanvas(w, h);
  const x = c.getContext('2d');
  if (img.bitmap) { x.drawImage(img.bitmap, 0, 0); return c; }
  if (!img.data) return null;
  const n = w * h, src = img.data;
  const rgba = new Uint8ClampedArray(n * 4);
  if (img.kind === 2) for (let i = 0, j = 0; i < n; i++, j += 3) { rgba[i * 4] = src[j]; rgba[i * 4 + 1] = src[j + 1]; rgba[i * 4 + 2] = src[j + 2]; rgba[i * 4 + 3] = 255; }
  else if (img.kind === 3) rgba.set(src.subarray(0, n * 4));
  else return null;
  x.putImageData(new ImageData(rgba, w, h), 0, 0);
  return c;
}

// An 8x8 average hash, to drop the same photo used twice (the cover photo often repeats),
// and two numbers to tell photos from the rest: colour saturation and the share of white.
function photoStats(canvas) {
  const s = photoCanvas(32, 32), x = s.getContext('2d');
  x.drawImage(canvas, 0, 0, 32, 32);
  const d = x.getImageData(0, 0, 32, 32).data;
  let sat = 0, white = 0;
  for (let i = 0; i < d.length; i += 4) {
    const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
    sat += mx - mn;
    if (mn > 235) white++;
  }
  const n = d.length / 4;
  const h = photoCanvas(8, 8), hx = h.getContext('2d');
  hx.drawImage(canvas, 0, 0, 8, 8);
  const e = hx.getImageData(0, 0, 8, 8).data, g = [];
  for (let i = 0; i < 64; i++) g.push(e[i * 4] * 0.3 + e[i * 4 + 1] * 0.59 + e[i * 4 + 2] * 0.11);
  const avg = g.reduce((a, b) => a + b, 0) / 64;
  return { hash: g.map((v) => (v > avg ? 1 : 0)).join(''), sat: sat / n, white: white / n };
}

// What an image in the right shape is: a floor plan (mostly white), a black-and-white
// broker portrait (no colour, not white), or a photo.
export function photoKind({ sat, white }) {
  if (white > 0.45) return 'plan';
  if (sat < 10) return 'portrait';
  return 'photo';
}

const objGet = (store, name) => new Promise((resolve) => {
  const t = setTimeout(() => resolve(null), 8000);
  try { store.get(name, (o) => { clearTimeout(t); resolve(o); }); } catch { clearTimeout(t); resolve(null); }
});

// Room photos of an open pdf.js document, as JPEG blobs in page order, then up to two floor plans.
export async function extractPhotos(doc, OPS) {
  const found = [], plans = [], seenNames = new Set(), seenHash = new Set();
  const strictCount = () => found.filter((p) => p.strict).length;
  for (let pg = 1; pg <= doc.numPages && strictCount() < MAX_PHOTOS; pg++) {
    const page = await doc.getPage(pg);
    const ops = await page.getOperatorList();
    for (let i = 0; i < ops.fnArray.length && strictCount() < MAX_PHOTOS; i++) {
      if (ops.fnArray[i] !== OPS.paintImageXObject) continue;
      const name = ops.argsArray[i][0];
      if (seenNames.has(name)) continue;
      seenNames.add(name);
      const img = await objGet(name.startsWith('g_') ? page.commonObjs : page.objs, name);
      if (!img) continue;
      const strict = isPhotoShape(img.width, img.height, img.kind);
      if (!strict && !(isPrintPhotoShape(img.width, img.height, img.kind) && found.length < 2 * MAX_PHOTOS)) continue;
      const full = imageToCanvas(img);
      if (!full) continue;
      const st = photoStats(full), kind = photoKind(st);
      if (kind === 'portrait' || seenHash.has(st.hash) || (kind === 'plan' && plans.length >= 2)) continue;
      seenHash.add(st.hash);
      const k = Math.min(1, PHOTO_LONG / Math.max(full.width, full.height));
      const small = k < 1 ? photoCanvas(Math.round(full.width * k), Math.round(full.height * k)) : full;
      if (small !== full) small.getContext('2d').drawImage(full, 0, 0, small.width, small.height);
      const blob = await new Promise((r) => small.toBlob(r, kind === 'plan' ? 'image/png' : 'image/jpeg', PHOTO_Q));
      if (blob) (kind === 'plan' ? plans : found).push({ blob, strict });
    }
    page.cleanup();
  }
  const photos = strictCount() >= MIN_STRICT ? found.filter((p) => p.strict) : found;
  return [...photos.slice(0, MAX_PHOTOS), ...plans].map((p) => p.blob);
}

// ---------- storage: one record per case id, an array of JPEG blobs ----------
// Where IndexedDB is blocked (some sandboxed viewers) photos live in memory for the visit only.
let photoDbPromise = null;
const photoMem = new Map();
function photoDb() {
  if (shareToken) return Promise.resolve(null);
  if (!photoDbPromise) photoDbPromise = new Promise((resolve) => {
    try {
      const r = indexedDB.open('apartment-analyzer-photos', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return photoDbPromise;
}
async function photoReq(mode, fn) {
  const db = await photoDb();
  if (!db) return undefined;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', mode);
    const req = fn(tx.objectStore('photos'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
// On a shared page the photos come from the owner's account, each flat's once, and nothing is stored.
let sharedPhotos = {}; // case id -> its version
const photoGets = new Map();
export function setSharedPhotos(list) { sharedPhotos = list; }
function sharedPhoto(id) {
  if (!(id in sharedPhotos)) return [];
  if (!photoGets.has(id)) {
    photoGets.set(id, sharedFetch(`/photos?id=${encodeURIComponent(id)}&u=${sharedPhotos[id]}`).then((r) => r.json())
      .then(async (urls) => (await Promise.all(urls.map(dataUrlToBlob))).filter(Boolean))
      .catch((e) => { photoGets.delete(id); throw e; }));
  }
  return photoGets.get(id);
}
export async function photosKept() { return !!(await photoDb()); }
export async function photosGet(id) {
  if (shareToken) return sharedPhoto(id);
  if (!(await photoDb())) return photoMem.get(id) || [];
  return (await photoReq('readonly', (s) => s.get(id))) || [];
}
export async function photosPut(id, blobs) {
  if (shareToken) return;
  if (!(await photoDb())) { photoMem.set(id, blobs); return; }
  await photoReq('readwrite', (s) => s.put(blobs, id));
  dispatchEvent(new Event('aa:saved'));
}
export async function photosDelete(id) {
  if (shareToken) return;
  if (!(await photoDb())) { photoMem.delete(id); return; }
  await photoReq('readwrite', (s) => s.delete(id));
  dispatchEvent(new Event('aa:saved'));
}
export async function photosIds() {
  if (shareToken) return Object.keys(sharedPhotos);
  if (!(await photoDb())) return [...photoMem.keys()];
  return (await photoReq('readonly', (s) => s.getAllKeys())) || [];
}

export const blobToDataUrl = (b) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(b);
});
export async function dataUrlToBlob(u) {
  if (typeof u !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(u)) return null;
  return (await fetch(u)).blob();
}
