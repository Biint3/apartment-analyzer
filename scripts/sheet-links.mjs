// Checks information sheets (JSON, format v1 in js/review.js) and writes one HTML page with a
// #review= link per sheet. Clicking a link opens the app, finds the flat by case number or address
// (or adds it), previews the field changes and applies the sheet.
//
//   node scripts/sheet-links.mjs private/sheets/*.json [--base https://apartments.kontoro.app/] [--out private/sheets/open-in-app.html]
//
// Prints, per sheet, what the app would keep and anything it would cut or drop, so a sheet is
// fixed before it reaches the app. Exits with 1 if any sheet is invalid or loses text.
import { readFileSync, writeFileSync } from 'node:fs';
import { cleanReview, reviewLink, VERDICTS } from '../js/review.js';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const base = opt('--base', 'https://apartments.kontoro.app/');
const out = opt('--out', 'private/sheets/open-in-app.html');
if (!args.length) { console.error('usage: node scripts/sheet-links.mjs sheet.json [...] [--base URL] [--out file.html]'); process.exit(2); }

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let bad = false;
const items = [];
for (const file of args) {
  let raw;
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.log(`✗ ${file}: not valid JSON (${e.message})`); bad = true; continue; }
  const r = cleanReview(raw);
  if (!r) { console.log(`✗ ${file}: not a sheet the app accepts`); bad = true; continue; }
  const lost = [];
  if ((raw.summary || '').length > r.summary.length) lost.push('summary cut');
  (raw.topics || []).forEach((t, i) => { const k = r.topics.find((x) => x.id === t.id); if (!k) lost.push(`topic ${t.id} dropped`); else if (k.text.length < (t.text || '').length) lost.push(`topic ${t.id} cut (${t.text.length} chars)`); });
  if ((raw.checklist || []).length > r.checklist.length) lost.push(`${raw.checklist.length - r.checklist.length} checklist items dropped`);
  if ((raw.questions || []).length > r.questions.length) lost.push(`${raw.questions.length - r.questions.length} questions dropped`);
  const droppedFields = Object.keys(raw.fields || {}).filter((k) => !(k in r.fields));
  if (droppedFields.length) lost.push(`fields dropped: ${droppedFields.join(', ')}`);
  if (lost.length) bad = true;
  const link = reviewLink(base, r);
  const name = r.match.address || (r.fields && r.fields.address) || file;
  console.log(`${lost.length ? '✗' : '✓'} ${name}: ${VERDICTS[r.verdict] || 'no verdict'}, ${r.topics.length} topics, ${r.checklist.length} checks, ${r.questions.length} questions, ${Object.keys(r.fields).length} fields, link ${link.length} chars${lost.length ? ' — ' + lost.join('; ') : ''}`);
  items.push(`<li><a href="${esc(link)}" target="_blank" rel="noopener">${esc(name)}</a> — ${esc(VERDICTS[r.verdict] || '')}</li>`);
}
writeFileSync(out, `<!DOCTYPE html><meta charset="utf-8"><title>Information sheets</title>
<style>body{font:16px system-ui;max-width:720px;margin:40px auto;padding:0 16px}li{margin:10px 0}</style>
<h1>Information sheets for the apartment analyzer</h1>
<p>Click each link in turn. Each opens the app, finds the flat (or adds it), shows the fields it would change, and adds the sheet when you press Apply.
If a link doesn't open the flat, open it in the app, choose <i>Paste Claude's answer</i> and paste the sheet's JSON.</p>
<ol>${items.join('')}</ol>\n`);
console.log(`\nwrote ${out}`);
process.exit(bad ? 1 : 0);
