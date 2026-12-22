// Email sign-in and sync of the model, the analysis cases and their photos through the app's Worker
// (worker/sync.js). The engine and the button are shared with the Floor planner (sync-core.js, sync-ui.js).
// Display settings (open tab, explanations) stay per browser. A change that comes in from another
// device is stored, and app.js and cases.js take it in next to what they hold ('aa:stored', 'aa:photos').
import { createSync, syncHash } from './sync-core.js';
import { mountSyncButton } from './sync-ui.js';
import { merge3, sameData } from './merge.js';
import { storeText } from './bus.js';
import { shareToken } from './storage.js';
import { photosGet, photosPut, photosDelete, photosIds, photosKept, blobToDataUrl, dataUrlToBlob } from './photos.js';

{
const DOCS = { model: 'apartment-analyzer.v1', cases: 'apartment-analyzer.cases.v1' };
// a shared page shows somebody else's flats: it never syncs, not even when you are signed in here
const host = shareToken ? null : document.getElementById('synchost');

// What this device and the account last agreed on, kept to tell later what changed on each side. Without room
// for it a merge still keeps every flat, but can't tell a flat deleted on one side from one added on the other.
const baseKey = (k) => `apartment-analyzer.sync.base.${k}`;
const readBase = (k) => { try { return JSON.parse(localStorage.getItem(baseKey(k)) || 'null') ?? undefined; } catch { return undefined; } };
function keepBase(k, text) {
  try { localStorage.setItem(baseKey(k), text); } catch { localStorage.removeItem(baseKey(k)); }
}
// accounts synced before the base was kept: if nothing changed here since the last sync, this is it
if (host) for (const [k, ls] of Object.entries(DOCS)) {
  try {
    const text = localStorage.getItem(ls), last = JSON.parse(localStorage.getItem('apartment-analyzer.sync.last') || 'null')?.docs?.[k];
    if (text && last?.f === syncHash(text) && !localStorage.getItem(baseKey(k))) keepBase(k, text);
  } catch { /* storage unavailable */ }
}

function mergeDocs(k, local, remote, first) {
  try {
    const mine = JSON.parse(local), theirs = JSON.parse(remote);
    if (k.startsWith('photos:')) {
      // photos taken at the viewing on two devices: all of them. A brochure's photos are the same everywhere
      if (k.endsWith('.v')) return JSON.stringify([...theirs, ...mine.filter((p) => !theirs.includes(p))]);
      return first ? remote : local;
    }
    if (!mine || !theirs) return mine ? local : remote;
    const merged = merge3(first ? undefined : readBase(k), mine, theirs, { theirsWin: first });
    return sameData(merged, theirs) ? remote : sameData(merged, mine) ? local : JSON.stringify(merged);
  } catch { return first ? remote : local; }
}

// The photos on this device: size of each, as a fingerprint. Photos that can't be read just now are not gone:
// they must not be deleted from the account.
const photosPrint = async (id) => { const b = await photosGet(id); return b.length ? b.map((x) => x.size).join('.') : undefined; };

if (host && /^https?:$/.test(location.protocol)) {
  let update = () => {};
  let noPhotos = false;
  const unreadable = new Set();
  const sync = createSync({
    prefix: 'apartment-analyzer',
    adapter: {
      async list() {
        const out = {};
        for (const [k, ls] of Object.entries(DOCS)) { const v = localStorage.getItem(ls); if (v) out[k] = syncHash(v); }
        unreadable.clear();
        noPhotos = !(await photosKept());
        const ids = noPhotos ? [] : await photosIds().catch(() => { noPhotos = true; return []; });
        for (const id of ids) {
          try { const f = await photosPrint(id); if (f) out['photos:' + id] = f; } catch { unreadable.add('photos:' + id); }
        }
        return out;
      },
      skip: (k) => k.startsWith('photos:') && (noPhotos || unreadable.has(k)),
      async print(k) {
        if (!DOCS[k]) return photosPrint(k.slice(7));
        const v = localStorage.getItem(DOCS[k]);
        return v ? syncHash(v) : undefined;
      },
      async read(k) {
        if (DOCS[k]) return localStorage.getItem(DOCS[k]) || 'null';
        const blobs = await photosGet(k.slice(7));
        return JSON.stringify(await Promise.all(blobs.map(blobToDataUrl)));
      },
      async write(k, text) {
        if (DOCS[k]) {
          storeText(DOCS[k], text);
          dispatchEvent(new CustomEvent('aa:stored', { detail: DOCS[k] }));
          return syncHash(text);
        }
        const urls = JSON.parse(text);
        const blobs = (await Promise.all((Array.isArray(urls) ? urls : []).map(dataUrlToBlob))).filter(Boolean);
        await photosPut(k.slice(7), blobs);
        dispatchEvent(new CustomEvent('aa:photos', { detail: k.slice(7) }));
        return blobs.map((b) => b.size).join('.') || undefined;
      },
      async remove(k) {
        if (DOCS[k]) localStorage.removeItem(DOCS[k]);
        else { await photosDelete(k.slice(7)); dispatchEvent(new CustomEvent('aa:photos', { detail: k.slice(7) })); }
      },
      merge: mergeDocs,
      synced(k, text) { if (DOCS[k]) keepBase(k, text); },
    },
    onChange: (s) => { update(s); dispatchEvent(new CustomEvent('aa:account', { detail: s.email })); },
  });
  update = mountSyncButton(host, sync, { appName: 'Apartment analyzer', what: 'Your model inputs, analysis cases and photos' });
  addEventListener('aa:saved', () => sync.touch());
  sync.init();
}
}
