// Email sign-in and sync with the app's own Worker (worker/sync.js), shared by the Floor planner and the
// Apartment analyzer (the same file is in both repositories: keep them identical). Plain JS, no imports.
//
// The app describes its data as documents through an adapter:
//   list()          -> { key: fingerprint }   every local document and a string that changes when it does
//   read(key)       -> text                    the document as it is uploaded
//   write(key, txt) -> void                    store a document that came from another device; it
//                                              may return the fingerprint of what it was given, so that an edit made
//                                              meanwhile still counts as a change
//   remove(key)     -> void                    delete a document that was deleted on another device
//   merge?(key, local, remote, first) -> text  when both sides changed; `first` on this device's first sync.
//                                              Without merge, the remote copy wins on a first sync, else the local one.
//   print?(key)     -> string | undefined      one document's fingerprint now, to notice an edit made during a download
//   skip?(key)      -> boolean                 true for a document that can't be read just now: it is left alone, not deleted
//   synced?(key, text) -> void                 the text this device and the server now share (the base of a later merge)
// syncTouch() after a local save schedules an upload; the app is told of documents that came in through onApplied.

export function syncHash(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16) + ':' + s.length;
}

export function createSync({ prefix, adapter, onApplied = () => {}, onChange = () => {}, base = 'api', delay = 8000 }) {
  const LAST = prefix + '.sync.last';
  const CALL_TIMEOUT = 5 * 60 * 1000; // a stuck request must not hold up the other tabs for ever
  // one tab at a time: they share the record of what was synced
  const alone = (fn) => (navigator.locks ? navigator.locks.request(prefix + '.sync', fn) : fn());
  const state = { configured: false, email: null, busy: false, error: '', last: 0, checked: false };
  let running = false, again = false, timer = 0;

  const emit = () => { try { onChange({ ...state }); } catch (e) { console.warn(e); } };
  const url = (p) => new URL(base.replace(/\/?$/, '/') + p, location.href).href;
  async function call(p, opts = {}) {
    const r = await fetch(url(p), { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(CALL_TIMEOUT), ...opts });
    if (!r.ok) {
      let msg = r.statusText;
      try { const j = await r.clone().json(); msg = j.error || msg; } catch { /* not JSON */ }
      const e = new Error(msg); e.status = r.status;
      try { e.body = await r.json(); } catch { /* ignore */ }
      throw e;
    }
    return r;
  }
  const post = (p, body) => call(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });

  function loadLast(email) {
    try {
      const v = JSON.parse(localStorage.getItem(LAST) || 'null');
      if (v && v.email === email && v.docs) return v.docs;
    } catch { /* ignore */ }
    return {};
  }
  const saveLast = (email, docs) => { try { localStorage.setItem(LAST, JSON.stringify({ email, docs })); } catch { /* ignore */ } };

  async function init() {
    if (!/^https?:$/.test(location.protocol)) { state.checked = true; emit(); return state; }
    try {
      const r = await (await call('auth/me')).json();
      state.configured = !!r.configured;
      state.email = r.email || null;
    } catch { state.configured = false; }
    state.checked = true;
    emit();
    if (state.email) await sync();
    addEventListener('focus', () => { if (state.email && Date.now() - state.last > 30000) sync(); });
    document.addEventListener('visibilitychange', () => {
      if (!state.email) return;
      if (document.visibilityState === 'hidden') { if (timer) { clearTimeout(timer); timer = 0; sync(); } }
      else if (Date.now() - state.last > 30000) sync();
    });
    setInterval(() => { if (state.email && document.visibilityState === 'visible') sync(); }, 3 * 60 * 1000);
    return state;
  }

  async function start(email) { await post('auth/start', { email }); }
  async function verify(email, code) {
    const r = await (await post('auth/verify', { email, code })).json();
    state.email = r.email;
    state.error = '';
    emit();
    await sync();
  }
  async function logout() {
    try { await post('auth/logout'); } catch { /* signed out locally anyway */ }
    state.email = null; state.error = '';
    emit();
  }

  function touch() {
    if (!state.email) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = 0; sync(); }, delay);
  }

  async function download(k) { return (await call('sync/doc?k=' + encodeURIComponent(k))).text(); }
  async function upload(k, text, baseU) {
    const q = 'sync/doc?k=' + encodeURIComponent(k) + (baseU != null ? '&base=' + baseU : '&new=1');
    return (await (await call(q, { method: 'PUT', headers: { 'content-type': 'text/plain; charset=utf-8' }, body: text })).json()).u;
  }
  async function del(k, baseU) {
    const q = 'sync/doc?k=' + encodeURIComponent(k) + (baseU != null ? '&base=' + baseU : '');
    return (await (await call(q, { method: 'DELETE' })).json()).u;
  }

  async function sync() {
    if (!state.email) return;
    if (running) { again = true; return; }
    running = true; state.busy = true; emit();
    const applied = [];
    try { await alone(() => pass(applied)); } finally { running = false; state.busy = false; emit(); }
    if (applied.length) { try { await onApplied(applied); } catch (e) { console.warn(e); } }
  }

  async function pass(applied) {
    try {
      do {
        again = false;
        const email = state.email;
        const list = await (await call('sync')).json();
        const server = Object.fromEntries(list.docs.map((d) => [d.k, d]));
        const local = await adapter.list();
        const last = loadLast(email);
        const keys = new Set([...Object.keys(server), ...Object.keys(local), ...Object.keys(last)]);
        const fresh = []; // documents written from the server: their new local fingerprint is read afterwards
        const put = async (k, text, u) => {
          const f = await adapter.write(k, text);
          last[k] = { u, f };
          if (f === undefined) fresh.push(k);
          applied.push(k);
        };
        const agreed = (k, text) => { if (adapter.synced) adapter.synced(k, text); };
        for (const k of keys) {
          if (adapter.skip && adapter.skip(k)) continue;
          const L = local[k], S = server[k], P = last[k];
          const localChanged = L !== (P ? P.f : undefined);
          const remoteChanged = !!S && (!P || S.u !== P.u);
          const editedSince = async () => !!adapter.print && (await adapter.print(k)) !== L;
          if (!localChanged && !remoteChanged) continue;
          try {
            if (remoteChanged && (!localChanged || L === undefined)) {
              // take the server's version (or its deletion)
              if (S.del) {
                if (await editedSince()) { again = true; continue; }
                if (L !== undefined) await adapter.remove(k); last[k] = { u: S.u }; applied.push(k);
              }
              else {
                const text = await download(k);
                if (await editedSince()) { again = true; continue; } // look again, and merge
                await put(k, text, S.u);
                agreed(k, text);
              }
            } else if (!remoteChanged || S.del) {
              // send this device's version (or its deletion)
              if (L === undefined) {
                if (await editedSince()) { again = true; continue; }
                if (S && !S.del) last[k] = { u: await del(k, S.u) }; else delete last[k];
              }
              else {
                const text = await adapter.read(k);
                last[k] = { f: L, u: await upload(k, text, S ? S.u : null) };
                agreed(k, text);
              }
            } else {
              // changed on both sides
              const remote = await download(k);
              if (await editedSince()) { again = true; continue; }
              const mine = await adapter.read(k);
              const merged = adapter.merge ? adapter.merge(k, mine, remote, !P) : (P ? mine : remote);
              if (merged === remote) {
                if (mine !== remote) await put(k, remote, S.u); else last[k] = { u: S.u, f: L };
                agreed(k, remote);
              } else {
                let f = L;
                if (merged !== mine) { await put(k, merged, S.u); f = last[k].f; }
                // the server's version is merged in; until the upload is through, ours still counts as changed
                last[k] = { u: S.u };
                agreed(k, remote);
                last[k] = { f, u: await upload(k, merged, S.u) };
                agreed(k, merged);
              }
            }
          } catch (e) {
            if (e.status === 409) { again = true; continue; } // changed on the server meanwhile: look again, and merge
            throw e;
          } finally {
            saveLast(email, last);
          }
        }
        if (fresh.length) {
          const now = await adapter.list();
          for (const k of fresh) if (last[k]) last[k].f = now[k];
          saveLast(email, last);
        }
      } while (again);
      state.error = '';
      state.last = Date.now();
    } catch (e) {
      if (e.status === 401) { state.email = null; state.error = 'Signed out on the server. Sign in again to sync.'; }
      else state.error = e.message || String(e);
    }
  }

  return { state, init, start, verify, logout, sync, touch };
}
