// Email sign-in and sync of the model, the analysis cases and their photos through the app's Worker
// (worker/sync.js). The engine and the button are shared with the Floor planner (sync-core.js, sync-ui.js).
// Display settings (open tab, explanations) stay per browser. A change that comes in from another
// device reloads the page, since app.js and cases.js read their state once at start.
import { createSync, syncHash } from './sync-core.js';
import { mountSyncButton } from './sync-ui.js';
import { photosGet, photosPut, photosDelete, photosIds, blobToDataUrl, dataUrlToBlob } from './photos.js';

{
const DOCS = { model: 'apartment-analyzer.v1', cases: 'apartment-analyzer.cases.v1' };
const host = document.getElementById('synchost');

// a case list from another device: every flat on either side, this side's copy where both have it
function mergeCases(local, remote, first) {
  try {
    const a = JSON.parse(local), b = JSON.parse(remote);
    const [base, other] = first ? [b, a] : [a, b];
    const ids = new Set((base.cases || []).map((c) => c.id));
    return JSON.stringify({ ...base, cases: [...(base.cases || []), ...(other.cases || []).filter((c) => !ids.has(c.id))] });
  } catch { return first ? remote : local; }
}

if (host && /^https?:$/.test(location.protocol)) {
  let update = () => {};
  let reloading = false;
  const sync = createSync({
    prefix: 'apartment-analyzer',
    adapter: {
      async list() {
        const out = {};
        for (const [k, ls] of Object.entries(DOCS)) { const v = localStorage.getItem(ls); if (v) out[k] = syncHash(v); }
        for (const id of await photosIds().catch(() => [])) {
          const blobs = await photosGet(id).catch(() => []);
          if (blobs.length) out['photos:' + id] = blobs.map((b) => b.size).join('.');
        }
        return out;
      },
      async read(k) {
        if (DOCS[k]) return localStorage.getItem(DOCS[k]) || 'null';
        const blobs = await photosGet(k.slice(7)).catch(() => []);
        return JSON.stringify(await Promise.all(blobs.map(blobToDataUrl)));
      },
      async write(k, text) {
        if (DOCS[k]) { localStorage.setItem(DOCS[k], text); return; }
        const urls = JSON.parse(text);
        const blobs = (await Promise.all((Array.isArray(urls) ? urls : []).map(dataUrlToBlob))).filter(Boolean);
        await photosPut(k.slice(7), blobs);
      },
      async remove(k) {
        if (DOCS[k]) localStorage.removeItem(DOCS[k]);
        else await photosDelete(k.slice(7));
      },
      merge: (k, local, remote, first) => (k === 'cases' ? mergeCases(local, remote, first) : first ? remote : local),
    },
    onApplied() {
      if (reloading) return;
      reloading = true;
      const s = document.getElementById('status');
      if (s) s.textContent = 'Updated from your other device. Reloading…';
      setTimeout(() => location.reload(), 300);
    },
    onChange: (s) => update(s),
  });
  update = mountSyncButton(host, sync, { appName: 'Apartment analyzer', what: 'Your model inputs, analysis cases and photos' });
  addEventListener('aa:saved', () => { if (!reloading) sync.touch(); });
  sync.init();
}
}
