// The owner's side of sharing: the Share the list dialog (a link per person, which can be turned off) and the
// marks and notes those people left, for the table and the case pages. The Worker keeps both (worker/share.js).
import { shareToken } from './storage.js';

let shares = [], account = null, dlg = null, note = '';
const escS = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

/** What the people you shared with said about a flat: [{ name, vote: 'yes' | 'no' | '', note, at }]. */
export const marksFor = (id, list = shares) => list.map((s) => ({ name: s.name, ...(s.marks?.[id] || {}) })).filter((m) => m.vote || m.note?.trim());

async function shareApi(method, body, query = '') {
  const r = await fetch('/api/shares' + query, { method, cache: 'no-store', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
let readAt = 0;
async function readShares() {
  if (!account) return;
  readAt = Date.now();
  const was = JSON.stringify(shares);
  shares = (await shareApi('GET')).shares || [];
  if (JSON.stringify(shares) !== was) dispatchEvent(new Event('aa:marks'));
}

const linkOf = (s) => `${location.origin}/s/${s.token}`;
const dayOf = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
function shareRow(s) {
  const said = Object.values(s.marks || {}), yes = said.filter((m) => m.vote === 'yes').length, notes = said.filter((m) => m.note?.trim()).length;
  const facts = [s.off ? 'Turned off' : s.seen ? `last opened ${dayOf(s.seen)}` : 'not opened yet', yes && `♥ ${yes}`, notes && `${notes} note${notes > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
  return `<li data-share="${s.id}" class="${s.off ? 'off' : ''}"><div class="shhead"><b>${escS(s.name)}</b> <small>${facts}</small></div>
    ${s.off ? '' : `<div class="shlink"><input readonly value="${escS(linkOf(s))}" aria-label="Link for ${escS(s.name)}"><button type="button" class="btn solid" data-shdo="${navigator.share ? 'send' : 'copy'}">${navigator.share ? 'Send' : 'Copy'}</button></div>
    <label class="shopt"><input type="checkbox" data-shnotes${s.notes ? ' checked' : ''}> Also show my notes, bids and viewing notes</label>`}
    <div class="shacts"><button type="button" class="lnk" data-shdo="${s.off ? 'on' : 'off'}">${s.off ? 'Turn on again' : 'Turn off'}</button>${s.off ? '<button type="button" class="lnk" data-shdo="delete">Delete, with what they wrote</button>' : ''}</div></li>`;
}
function drawShare() {
  if (!dlg) return;
  const typed = dlg.querySelector('#shname')?.value || '';
  dlg.innerHTML = `<button type="button" class="shclose" data-shdo="close" aria-label="Close">×</button><h2>Share the list</h2>
    ${!account ? '<p>Sign in first (top right), so the list is in your account. The link shows it from there.</p>' : `
    <p>Make a link for a person. They open it without signing in, and can mark each flat with ♥ and write notes. You see those on each flat. They can’t change your list.</p>
    <form id="shform" class="shlink"><input id="shname" maxlength="40" placeholder="Who is it for?" aria-label="Who is it for?" autocomplete="off" value="${escS(typed)}"><button class="btn solid" type="submit">Make a link</button></form>
    <p class="shmsg" role="status">${escS(note)}</p>
    <ul class="shares">${shares.map(shareRow).join('')}</ul>
    <details><summary>What a link shows</summary><p>Every flat with its status, photos, map, floor design and information sheet, your places by name and your must-haves. Also the money figures, such as cash needed and monthly cost, which are worked out from your down payment and loan. Not your salary, budget or savings, and not the bidding advice. Anyone who has the link can open it until you turn it off.</p></details>`}`;
}
async function shareDo(fn, ok = '') {
  try { await fn(); note = ok; await readShares(); } catch (e) { note = e.message; }
  drawShare();
}
export function openShare() {
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'sharebox';
    document.body.append(dlg);
    dlg.addEventListener('submit', (e) => {
      e.preventDefault();
      const el = dlg.querySelector('#shname'), name = el.value.trim();
      if (!name) { el.focus(); return; }
      shareDo(async () => { await shareApi('POST', { name }); el.value = ''; }, `The link for ${name} is ready.`);
    });
    dlg.addEventListener('change', (e) => {
      const id = e.target.closest('[data-share]')?.dataset.share;
      if (id && e.target.matches('[data-shnotes]')) shareDo(() => shareApi('PATCH', { id, notes: e.target.checked }), e.target.checked ? 'This link now shows your notes and bids too.' : 'This link no longer shows your notes and bids.');
    });
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) { dlg.close(); return; }
      const what = e.target.closest('[data-shdo]')?.dataset.shdo;
      if (!what) return;
      if (what === 'close') { dlg.close(); return; }
      const s = shares.find((x) => x.id === e.target.closest('[data-share]')?.dataset.share);
      if (!s) return;
      if (what === 'copy') {
        const field = dlg.querySelector(`[data-share="${s.id}"] input`);
        field.select();
        navigator.clipboard.writeText(linkOf(s)).then(() => { e.target.textContent = 'Copied'; }, () => { e.target.textContent = 'Copy it from the box'; });
      } else if (what === 'send') navigator.share({ title: 'Flats to look through', url: linkOf(s) }).catch(() => {});
      else if (what === 'delete') shareDo(() => shareApi('DELETE', null, '?id=' + s.id), `Deleted the link for ${s.name}.`);
      else shareDo(() => shareApi('PATCH', { id: s.id, off: what === 'off' }), what === 'off' ? `The link for ${s.name} is off.` : `The link for ${s.name} works again.`);
    });
  }
  note = '';
  drawShare();
  dlg.showModal();
  readShares().then(drawShare, () => {});
}

if (typeof document !== 'undefined' && !shareToken) {
  addEventListener('aa:account', (e) => {
    if (e.detail === account) return;
    account = e.detail;
    if (account) readShares().catch(() => {});
    else if (shares.length) { shares = []; dispatchEvent(new Event('aa:marks')); }
    drawShare();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - readAt > 30000) readShares().catch(() => {}); });
}
