// Link between the model view (app.js) and the analysis cases view (cases.js).
// app.js fills in inputs/apply and fires 'model' on bus whenever the inputs change.
import { storage } from './storage.js';

export const bus = new EventTarget();
export const modelLink = {
  inputs: () => ({}),
  apply: (values, label) => {},
  set: (values) => {},
  outlook: () => ({ changed: [] }),
  outlookAction: (what) => {},
  current: () => null,
  area: () => null,
  caseValues: (id, model) => null, // filled in by cases.js: a flat's figures for the model with these assumptions
  caseNav: (id, dir) => {}, // filled in by cases.js: open the previous or next flat in the model
  caseBids: (id) => [], // filled in by cases.js: a flat's bid and its sheet's advice, [{ price, tag }]
  setCaseBid: (id, v) => {},
  bidMode: () => 'paid', // filled in by cases.js: how the bid tables value the flat: paid, comps or asking
  setBidMode: (v) => {},
  caseCompValue: (id) => 0, // filled in by cases.js: a flat's value from comparable sales // filled in by cases.js: store a new bid on the flat
  rederive: () => {}, // filled in by app.js: work out the loaded flat's figures again
};

// Changes that could not be stored: a red notice stays until saving works again. `what` is kept apart from
// the others: the model may still fit where the photos don't.
const unsaved = new Set();
export function storageTrouble(what, failed) {
  if (failed === unsaved.has(what)) return;
  if (failed) unsaved.add(what); else unsaved.delete(what);
  let el = document.getElementById('unsaved');
  if (!unsaved.size) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'unsaved';
    el.setAttribute('role', 'alert');
    document.body.append(el);
  }
  el.textContent = `Not saved: ${[...unsaved].join(', ')}. This browser's storage is full or blocked, so your latest changes are lost when you close this page. Export your cases to a file to keep them.`;
}

// Store a document. What sync keeps only to merge better (sync.js) makes way when there is no room.
export function storeText(key, text) {
  try { storage.setItem(key, text); } catch (e) {
    const spare = storage.keys().filter((k) => k.startsWith('apartment-analyzer.sync.base.'));
    if (!spare.length) throw e;
    spare.forEach((k) => storage.removeItem(k));
    storage.setItem(key, text);
  }
}

// Redraw for a change from elsewhere once you are not in the middle of something: typing, dragging, or
// text in a box that is not stored anywhere yet.
let lastTyped = 0;
if (typeof document !== 'undefined') for (const ev of ['input', 'keydown', 'pointerdown']) document.addEventListener(ev, () => { lastTyped = Date.now(); }, true);
export function whenIdle(fn) {
  if (Date.now() - lastTyped < 3000 || ['cpastebox', 'clink'].some((id) => document.getElementById(id)?.value)
    || document.querySelector('.dragging') || document.activeElement?.closest?.('#viewing textarea, #viewing input')) setTimeout(() => whenIdle(fn), 1000);
  else fn();
}
