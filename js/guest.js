// A page opened from a share link (/s/<token>, made with Share the list): somebody else's flats to look through.
// The flats come from the owner's account through the Worker (worker/share.js), already without the owner's private
// figures, and live in memory only (storage.js). The one thing a visitor can store is a mark per flat, ♥ or not for
// me, and a note; those are kept apart from the owner's cases and the owner sees them on each flat.
import { storage, shareToken, sharedFetch } from './storage.js';

/** null in the normal app; on a shared page { name, marks, photos }. Loaded before the app starts. */
export const guest = shareToken ? await openShared() : null;

async function openShared() {
  document.documentElement.classList.add('guest');
  document.title = 'Flats to look through';
  try {
    const s = await (await sharedFetch('')).json();
    storage.setItem('apartment-analyzer.cases.v1', JSON.stringify(s.cases));
    if (s.model) storage.setItem('apartment-analyzer.v1', JSON.stringify(s.model));
    if (!/^#(case|flat)/.test(location.hash)) history.replaceState(null, '', '#cases');
    return { name: s.name, marks: s.marks || {}, photos: s.photos || {} };
  } catch (e) {
    const gone = e.status === 404;
    const box = document.createElement('main');
    box.className = 'wrap sharegone';
    box.innerHTML = gone
      ? '<h1>This link doesn’t work any more</h1><p>It was turned off, or part of it is missing. Ask the person who sent it for a new one.</p>'
      : '<h1>The flats could not be loaded</h1><p>Check your connection and try again.</p><p><button type="button" class="btn solid">Try again</button></p>';
    box.querySelector('button')?.addEventListener('click', () => location.reload());
    document.body.replaceChildren(box);
    return new Promise(() => {}); // the app does not start
  }
}

// ---------- the visitor's marks: shown at once, sent a moment later, and sent again until they are stored ----------
const pending = new Map(); // flat id -> the fields not stored yet
let sending = false, timer = 0, trouble = false;
export const markOf = (id) => guest?.marks[id] || {};
export const markState = () => (trouble ? 'Not saved yet: trying again…' : pending.size || sending ? 'Saving…' : 'Saved');
const tell = () => dispatchEvent(new Event('aa:markstate'));

export function setMark(id, patch) {
  guest.marks[id] = { ...markOf(id), ...patch };
  pending.set(id, { ...(pending.get(id) || {}), ...patch });
  clearTimeout(timer);
  timer = setTimeout(sendMarks, 'note' in patch ? 800 : 0);
  tell();
}
async function sendMarks() {
  if (sending) return;
  sending = true;
  while (pending.size) {
    const [id, patch] = pending.entries().next().value;
    pending.delete(id);
    try {
      await sharedFetch('/mark', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ...patch }), keepalive: true });
      trouble = false;
    } catch (e) {
      console.warn(e);
      pending.set(id, { ...patch, ...(pending.get(id) || {}) }); // what was typed meanwhile is newer
      trouble = true;
      clearTimeout(timer);
      timer = setTimeout(sendMarks, 5000);
      break;
    }
  }
  sending = false;
  tell();
}
if (guest) {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && pending.size) { clearTimeout(timer); sendMarks(); } });
  addEventListener('beforeunload', (e) => { if (pending.size || sending) e.preventDefault(); });
  // a tab left open for long shows the list as it is now
  const opened = Date.now();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - opened > 30 * 60000 && !pending.size && !sending) location.reload(); });
}
