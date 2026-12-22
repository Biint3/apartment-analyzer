// Where the page keeps its data: the browser's local storage, or, on a page opened from a share link (/s/<token>),
// memory only. A visitor may have an account or cases of their own in this browser, so a shared page must never read
// or write what is stored there: every module uses `storage`, not localStorage.

export const shareToken = typeof location !== 'undefined' && /^https?:$/.test(location.protocol || '')
  ? (/^\/s\/([0-9a-f]{32})\/?$/.exec(location.pathname || '') || [])[1] || null
  : null;

const memory = new Map();
export const storage = shareToken ? {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
  keys: () => [...memory.keys()],
} : { // looked up on each call: reading localStorage itself throws where it is blocked
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => localStorage.removeItem(k),
  keys: () => Object.keys(localStorage),
};

/** A request from a shared page. The token goes in a header, so it is not in the address of every request. */
export async function sharedFetch(path, opts = {}) {
  const r = await fetch('/api/shared' + path, { ...opts, headers: { 'x-share': shareToken, ...(opts.headers || {}) } });
  if (!r.ok) {
    const e = new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return r;
}
