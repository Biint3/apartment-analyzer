// The price line shared by a flat's page (cases.js) and the model's bids (app.js): every price that
// matters on one line, coloured by where buying still beats renting.
// m0: { asking, valuation, compValue, open, max (the sheet's first bid and most), maxPrice, maxPriceWeak, own }
const plNum = (n) => Math.round(n * 10) / 10;
const plEsc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const plNf = (n) => (n == null || !isFinite(n) ? '–' : Math.round(n).toLocaleString('en-GB'));

export function linePrices(m0, W) {
  const { asking } = m0, b = { open: m0.open, max: m0.max }, f = { valuation: m0.valuation, compValue: m0.compValue }, a = { maxPrice: m0.maxPrice, maxPriceWeak: m0.maxPriceWeak };
  const marks = [];
  const add = (v, name, cls = '') => { if (v > 0) marks.push({ v, name, cls }); };
  add(f.valuation, 'Public valuation', 'ref');
  add(f.compValue, 'Comparable sales', 'ref');
  add(b?.open, 'Sheet: first bid', 'sheet');
  add(b?.max, 'Sheet: most', 'sheet');
  add(asking, 'Asking', 'ask');
  add(a.maxPrice?.price, 'Highest that beats renting', 'max');
  add(a.maxPriceWeak?.price, 'Pessimistic highest', 'max');
  const own = m0.own > 0 ? m0.own : null;
  // one mark per price, its names joined
  const merged = [];
  for (const m of marks.sort((p, q) => p.v - q.v)) {
    const same = merged.find((x) => Math.abs(x.v - m.v) < 1);
    if (same) { same.name += ' = ' + m.name.replace(/^Pessimistic highest$/, 'pessimistic highest'); same.cls ||= m.cls; } else merged.push({ ...m });
  }
  const vals = [...merged.map((m) => m.v), own || asking];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max((hi - lo) * 0.06, asking * 0.03);
  lo -= pad; hi += pad;
  const L = 12, R = 12;
  const x = (v) => L + ((v - lo) / (hi - lo)) * (W - L - R);
  const weak = a.maxPriceWeak?.price ?? (a.maxPriceWeak?.above ? Infinity : -Infinity);
  const max = a.maxPrice?.price ?? (a.maxPrice?.above ? Infinity : -Infinity);
  const cx = (v) => Math.min(Math.max(x(v), L), W - R);
  // labels in rows, each in the lowest row where neither it nor its tick runs into another label
  const rows = [[]], gap = 6, free = (k, p, q) => (rows[k] || []).every(([a, b]) => q + gap < a || p > b + gap);
  // a label goes to the right of its tick, or to the left when it would leave the picture or cover the tick of
  // another label on the left. Placed from the right, then those on the left from the left, no tick meets a label
  const boxes = merged.map((m) => ({ m, w: Math.max(m.name.length * 6.6, 70) + 6, px: x(m.v) }));
  const ends = [];
  for (const b of [...boxes].reverse()) {
    b.end = b.px + b.w > W - R || (b.px - b.w > 0 && ends.some((px) => px < b.px + b.w + gap));
    if (b.end) ends.push(b.px);
  }
  const items = [...boxes.filter((b) => !b.end).reverse(), ...boxes.filter((b) => b.end)].map(({ m, w, px, end }) => {
    const left = end ? px - w : px, right = end ? px : px + w;
    const clear = (row) => free(row, left, right) && [...Array(row).keys()].every((k) => free(k, px - 1, px + 1));
    let row = 0;
    while (row < boxes.length && !clear(row)) row++;
    if (row === boxes.length) for (row = 0; !free(row, left, right);) row++; // no room without crossing a tick
    for (let k = 0; k <= row; k++) rows[k] ||= [];
    rows[row].push([left, right]);
    for (let k = 0; k < row; k++) rows[k].push([px - 1, px + 1]);
    return { ...m, px, end, row };
  });
  const Y = 32 + rows.length * 26, H = Y + 46;
  const zones = [[lo, weak, 'z-ok'], [weak, max, 'z-mid'], [max, hi, 'z-bad']]
    .map(([p, q, cls]) => [Math.max(p, lo), Math.min(q, hi), cls]).filter(([p, q]) => q > p)
    .map(([p, q, cls]) => `<rect x="${plNum(cx(p))}" y="${Y - 7}" width="${plNum(cx(q) - cx(p))}" height="14" class="${cls}"/>`).join('');
  const tick = items.map((m) => {
    const ty = Y - 30 - m.row * 26, tx = m.end ? m.px - 4 : m.px + 4, an = m.end ? 'end' : 'start';
    return `<line x1="${plNum(m.px)}" x2="${plNum(m.px)}" y1="${ty - 12}" y2="${Y + 7}" class="tk ${m.cls}"/><text x="${plNum(tx)}" y="${ty - 1}" text-anchor="${an}" class="nm ${m.cls}">${plEsc(m.name)}</text><text x="${plNum(tx)}" y="${ty + 12}" text-anchor="${an}" class="vl">${plNf(m.v)}</text>`;
  }).join('');
  const bid = own ? `<path d="M${plNum(x(own) - 8)},${Y + 26} L${plNum(x(own) + 8)},${Y + 26} L${plNum(x(own))},${Y + 10}Z" class="own"/><text x="${plNum(Math.min(Math.max(x(own), L + 60), W - R - 60))}" y="${Y + 42}" text-anchor="middle" class="ownt">Your bid ${plNf(own)}</text>` : '';
  const ticks = [];
  const tstep = [25000, 50000, 100000, 250000, 500000].find((s) => (hi - lo) / s <= 14) || 1e6;
  for (let v = Math.ceil(lo / tstep) * tstep; v <= hi; v += tstep) ticks.push(`<text x="${plNum(x(v))}" y="${H - 2}" text-anchor="middle" class="ax">${(v / 1e6).toFixed(tstep % 100000 ? 2 : 1)}m</text>`);
  return `<svg class="pline" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" data-lo="${lo}" data-hi="${hi}" data-l="${L}" data-r="${R}" role="img" aria-label="Prices on one line: ${plEsc(merged.map((m) => `${m.name} ${plNf(m.v)}`).join(', '))}">
    <title>Click the line to bid at that price</title>${zones}${tick}${bid}${ticks.join('')}</svg>`;
}
