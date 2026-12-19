// The viewing (fremvisning): what you note on your phone while you walk through a flat. Pure functions, no DOM.
// Stored with the case as c.viewing = { date, overall, bid, notes, rooms: { name: { stars, note } },
// general: { key: { ok: true | false, note } }, answers: { questionIndex: text } }.

// Things worth checking at every viewing, whatever the brochure says
export const VIEWING_CHECKS = [
  ['damp', 'Damp or mould: smell, stains in corners, behind furniture, under windows'],
  ['windows', 'Windows: do they open and close tight, any draught, condensation between the panes'],
  ['water', 'Water: pressure and how fast it runs hot in the kitchen and bathroom'],
  ['bath', 'Bathroom: cracks in the tiles, the slope to the drain, the ventilation'],
  ['electric', 'Electrics: a modern fuse board with an RCD (HPFI/HFI relay), enough sockets'],
  ['heating', 'Radiators: thermostats that work, all radiators warm'],
  ['noise', 'Noise: traffic, neighbours, the stairwell (ask to stand in the bedroom with the windows shut)'],
  ['light', 'Light: which rooms get the sun, and when'],
  ['signal', 'Phone signal and internet (fibre?)'],
  ['stairs', 'Stairwell, entrance and facade: their condition tells you about the association'],
  ['bikes', 'Bike parking, waste, laundry room, storage room'],
  ['area', 'The street and the neighbourhood, also in the evening'],
];

const BEDROOMS = ['Soveværelse', 'Værelse', 'Værelse 2', 'Værelse 3', 'Værelse 4'];
// The rooms to rate: the floor design's rooms when there is one, else the usual rooms of a flat this size,
// then the shared parts
export function viewingRooms(c, design) {
  const own = (design?.rooms || []).filter((r) => r.area > 1.5 && !['hall', 'stairs'].includes(r.type)).map((r) => r.name.trim()).filter(Boolean);
  const n = Math.max(1, Math.round(c.f?.rooms || 2));
  const rooms = own.length ? [...new Set(own)] : ['Entré', 'Stue', 'Køkken', 'Badeværelse', ...BEDROOMS.slice(0, Math.max(0, n - 1))];
  return [...rooms, 'Opgang og trappe', 'Gård og omgivelser'];
}

// One number for the table: your overall rating, else the average of the rooms you rated (1–5), or null
export function viewingScore(c) {
  const v = c.viewing;
  if (!v) return null;
  if (v.overall >= 1) return v.overall;
  const stars = Object.values(v.rooms || {}).map((r) => r?.stars).filter((x) => x >= 1);
  return stars.length ? stars.reduce((s, x) => s + x, 0) / stars.length : null;
}

// How much of the viewing is filled in: { rated, rooms, checked, checks }
export function viewingProgress(c, rooms) {
  const v = c.viewing || {};
  return {
    rated: rooms.filter((n) => v.rooms?.[n]?.stars >= 1).length, rooms: rooms.length,
    checked: VIEWING_CHECKS.filter(([k]) => v.general?.[k]?.ok != null).length, checks: VIEWING_CHECKS.length,
  };
}

// The viewing as plain text, to paste into a note or a Claude chat
export function viewingText(c, rooms, questions = []) {
  const v = c.viewing || {};
  const star = (n) => (n >= 1 ? '★'.repeat(n) + '☆'.repeat(5 - n) : '–');
  const lines = [`Viewing: ${c.f?.address || 'flat'}${v.date ? ` (${v.date})` : ''}`];
  if (v.overall) lines.push(`Overall: ${star(v.overall)}`);
  if (v.bid) lines.push(`Would bid: ${{ yes: 'yes', maybe: 'maybe', no: 'no' }[v.bid] || v.bid}`);
  for (const n of rooms) { const r = v.rooms?.[n]; if (r?.stars || r?.note) lines.push(`${n}: ${star(r.stars)}${r.note ? ` – ${r.note}` : ''}`); }
  for (const [k, t] of VIEWING_CHECKS) { const g = v.general?.[k]; if (g?.ok != null || g?.note) lines.push(`${g?.ok === false ? '✕' : g?.ok ? '✓' : '·'} ${t.split(':')[0]}${g?.note ? ` – ${g.note}` : ''}`); }
  questions.forEach((q, i) => { const a = v.answers?.[i]; if (a) lines.push(`Q: ${q}\nA: ${a}`); });
  if (v.notes) lines.push('', v.notes);
  return lines.join('\n');
}
