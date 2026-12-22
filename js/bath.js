// The bathroom: what kind it is and what state it is in, judged from the brochure's photos, plan and text.
// Kept with the case as c.bath, or in the information sheet as `bathroom`: { type, state, m2, note }. Pure functions, no DOM.

// From the least to the most comfortable; the short name is for the table
export const BATH_TYPES = [
  ['tiny', 'Tiny wet room', 'under about 2.5 m², the shower wets the whole floor or has only a curtain'],
  ['wet', 'Wet room', 'room to move, but an open shower in the same floor'],
  ['shower', 'Separate shower', 'behind glass or a wall'],
  ['tub', 'Bathtub', 'with a bathtub'],
];
export const BATH_STATES = [
  ['dated', 'Dated', 'old tiles, visible pipes: expect to renovate'],
  ['good', 'Good', 'older but well kept'],
  ['renovated', 'Renovated', 'redone, with no year or papers seen'],
  ['new', 'New', 'redone in the last five years or so, as the papers say'],
];
const known = (list, k) => list.some(([x]) => x === k);

// A valid record from anything (a pasted sheet, storage), or null when it says nothing
export function cleanBath(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  if (known(BATH_TYPES, raw.type)) out.type = raw.type;
  if (known(BATH_STATES, raw.state)) out.state = raw.state;
  if (typeof raw.m2 === 'number' && raw.m2 > 0 && raw.m2 < 50) out.m2 = Math.round(raw.m2 * 10) / 10;
  if (typeof raw.note === 'string' && raw.note.trim()) out.note = raw.note.trim().slice(0, 300);
  return Object.keys(out).length ? out : null;
}

// The flat's bathroom: as you set it, else the information sheet's, else as filled in without a sheet
export function bathOf(c) {
  const own = cleanBath(c?.bath);
  return own && c.bath.by === 'you' ? own : cleanBath(c?.review?.bathroom) || own;
}

// { type, state: names, m2, text, note, level: sorts from tiny and dated to roomy and new }, or null
export function bathSummary(c) {
  const b = bathOf(c);
  if (!b) return null;
  const t = BATH_TYPES.findIndex(([k]) => k === b.type), s = BATH_STATES.findIndex(([k]) => k === b.state);
  const type = BATH_TYPES[t]?.[1] || '', state = BATH_STATES[s]?.[1] || '';
  const m2 = b.m2 ? `${b.m2} m²` : '';
  return { type, state, m2, text: [type, state && (type ? state.toLowerCase() : state), m2].filter(Boolean).join(', '), note: b.note || '',
    level: t < 0 && s < 0 ? null : (t + 1) * 10 + s + 1 };
}
