// Reads a Danish "Salgsopstilling" for an ejerlejlighed (the DE standard form used by
// home, danbolig, Nybolig, EDC and others) into structured data.
//
// pdfLines(pdf)        pdf.js document -> pages of positioned text lines
// parseBrochure(pages) lines -> case data (every field optional; parse notes in .notes)
// No DOM: runs in the browser and in Node.

// ---------- text reconstruction ----------
export async function pdfLines(pdf) {
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items
      .filter((i) => i.str && i.str.trim())
      .map((i) => ({ x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || i.height || 8, s: i.str }));
    pages.push(groupLines(items, vp.width));
  }
  return pages;
}

// Estaldo's PDFs carry these signs as private-use characters
const SIGNS = { '\uE081': '(', '\uE082': ')', '\uE088': '-', '\uE092': ':' };
const signs = (t) => t.replace(/[\uE081\uE082\uE088\uE092]/g, (c) => SIGNS[c]);

// items: {x, y (baseline, up is larger), w, h, s}; returns { lines: [{ segs: [{x (0..1), text}] }] }
export function groupLines(items, width) {
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const it of items) {
    let row = null;
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 4; i--) {
      if (Math.abs(rows[i].y - it.y) <= Math.max(1.5, it.h * 0.3)) { row = rows[i]; break; }
    }
    if (!row) { row = { y: it.y, items: [] }; rows.push(row); }
    row.items.push(it);
  }
  const lines = rows.map((row) => {
    row.items.sort((a, b) => a.x - b.x);
    const segs = [];
    for (const it of row.items) {
      const last = segs[segs.length - 1];
      const gap = last ? it.x - last.end : Infinity;
      if (last && gap < Math.max(3, it.h * 0.9)) {
        last.text += (gap > it.h * 0.12 && !/\s$/.test(last.text) && !/^\s/.test(it.s) ? ' ' : '') + it.s;
        last.end = Math.max(last.end, it.x + it.w);
      } else segs.push({ x: it.x, end: it.x + it.w, text: it.s });
    }
    return { segs: segs.map((s) => ({ x: s.x / width, text: signs(s.text).replace(/\s+/g, ' ').trim() })).filter((s) => s.text) };
  }).filter((l) => l.segs.length);
  return { lines };
}

// ---------- helpers ----------
// Danish numbers: 3.295.000 / 9.902,16 / 1.950.000,00
export const dkNum = (s) => {
  if (s == null) return null;
  const t = String(s).trim().replace(/\s/g, '');
  if (!/^-?[\d.]+(,\d+)?$/.test(t)) return null;
  const n = parseFloat(t.replace(/\./g, '').replace(',', '.'));
  return isFinite(n) ? n : null;
};
const AMT = '(-?\\d{1,3}(?:\\.\\d{3})*(?:,\\d{1,2})?|-?\\d+(?:,\\d{1,2})?)';
const SEP = '\\s*\\|?\\s*'; // segment separator inserted between columns
const lineText = (l) => l.segs.map((s) => s.text).join(' | ');
const FOOTER = /COPYRIGHT DE|Formularen er autoriseret|^version \d|^Side \d+$/i;
const HEADER = /^(Adresse:|Kontantpris:\s*kr)/;

function grab(text, re, f = (m) => m[1].trim()) {
  const m = text.match(re);
  return m ? f(m) : null;
}
// the sentence containing text[idx..endIdx]; "kr. 12.345,50." does not end a sentence at "kr."
const sentenceAround = (text, idx, endIdx = idx) => {
  let start = idx;
  while (start > 0 && !(/[.!?]\s/.test(text.slice(start - 2, start)) && !/kr\.\s$/i.test(text.slice(start - 4, start)))) start--;
  let end = text.slice(endIdx).search(/[.!?](\s|$)/);
  end = end < 0 ? text.length : endIdx + end + 1;
  return text.slice(start, end).replace(/\s*\n\s*/g, ' ').trim();
};

// lines of the column starting at the segment matching `re`, from that line until `stop`
function column(pages, re, stop, { fromPage = 0, onlyRight = true } = {}) {
  for (let p = fromPage; p < pages.length; p++) {
    const lines = pages[p].lines;
    for (let i = 0; i < lines.length; i++) {
      const seg = lines[i].segs.find((s) => re.test(s.text));
      if (!seg) continue;
      const x0 = seg.x - 0.02;
      const out = [];
      const first = seg.text.replace(re, '').trim();
      if (first) out.push(first);
      for (let j = i + 1; j < lines.length; j++) {
        const segs = lines[j].segs.filter((s) => (onlyRight ? s.x >= x0 : true));
        const t = segs.map((s) => s.text).join(' ');
        if (!t) continue;
        if (stop && stop.test(t)) break;
        if (FOOTER.test(t)) break;
        out.push(t);
      }
      return { page: p, lines: out };
    }
  }
  return null;
}

const lastAmount = (t) => { const m = [...t.matchAll(new RegExp(AMT, 'g'))].pop(); return m && dkNum(m[1]) > 0 ? dkNum(m[1]) : null; };

// a two-column table block (ejerudgift | kontantbehov)
function tableBlock(pages) {
  for (let p = 0; p < pages.length; p++) {
    const lines = pages[p].lines;
    const i = lines.findIndex((l) => l.segs.some((s) => /^Ejerudgift 1\. år/.test(s.text)));
    if (i < 0) continue;
    const kb = lines[i].segs.find((s) => /Kontantbehov ved køb/.test(s.text));
    const split = kb ? kb.x - 0.02 : 0.5;
    const left = [], right = [];
    let leftTotal = null, rightTotal = null;
    for (let j = i + 1; j < lines.length && j < i + 40; j++) {
      const L = lines[j].segs.filter((s) => s.x < split).map((s) => s.text).join(' ');
      const R = lines[j].segs.filter((s) => s.x >= split).map((s) => s.text).join(' ');
      if (/^Beregning af brutto/.test(L) || FOOTER.test(L)) break;
      const item = (t) => {
        const m = t.match(new RegExp('^(.*?)\\s*kr\\.?\\s*' + AMT + '\\s*$'));
        return m && m[1] ? { label: m[1].replace(/[:\s]+$/, ''), amount: dkNum(m[2]) } : null;
      };
      if (L) {
        if (/^Ejerudgift i alt/.test(L)) leftTotal = item(L)?.amount ?? lastAmount(L) ?? leftTotal;
        else if (leftTotal == null) { const it = item(L); if (it) left.push(it); }
      }
      if (R) {
        if (/^I alt\b/.test(R)) rightTotal = item(R)?.amount ?? lastAmount(R) ?? rightTotal;
        else if (rightTotal == null) { const it = item(R); if (it) right.push(it); }
      }
    }
    return { ejerudgift: left, ejerudgiftTotal: leftTotal, kontantbehov: right, kontantbehovTotal: rightTotal };
  }
  return null;
}

// Estaldo's own layout (not the DE form): label | value | value rows, amounts written "3.000.000 kr.",
// and a footer table "ADRESSE | SAGSNR | KONTANTPRIS | DATO" on every page.
const ESTALDO = /^ADRESSE \| SAGSNR \| KONTANTPRIS \| DATO\n(.+?),\s*(\d{4})\s+([^|\n]+?) \| ([A-Z0-9-]+) \| ([\d.]+) kr\. \| (\d{1,2}\.\d{1,2}\.\d{4})/m;
function parseEstaldo(pages, all) {
  const m = ESTALDO.exec(all);
  if (!m) return null;
  const amt = (re) => dkNum(grab(all, re)), KR = '([\\d.]+(?:,\\d+)?) kr\\.';
  const row = (label, v) => new RegExp(`(?:^|\\| )${label} \\| ${v}`, 'm');
  const d = {
    address: m[1].trim(), postcode: m[2], city: m[3].trim(), price: dkNum(m[5]), date: m[6], agency: 'Estaldo',
    caseNo: m[4],
    ejerudgiftMonthly: amt(row('Månedlig ejerudgift:', KR)),
    areaBBR: amt(row('Samlet boligareal', '(\\d+) m')) ?? amt(row('Størrelse:', '(\\d+) m')),
    areaTinglyst: amt(row('Tinglyst areal i alt', '(\\d+) m')),
    rooms: amt(row('Antal rum:', '(\\d+)')),
    built: amt(row('Byggeår:', '(\\d{4})')),
    energy: grab(all, row('Energimærke:?', '([A-G](?:\\d{4})?)\\b')),
    kommune: grab(all, row('Kommune', '([^|\\n]+)')),
    matrikel: grab(all, /^Matrikkel-nr\. \| ([^|\n]+?)(?:, ejerlejlighed)?(?: \||$)/m),
    bfe: grab(all, row('BFE-nr', '(\\d+)')),
    ejlNr: grab(all, /ejerlejlighed\s*\n?\s*nr\. (\d+)/),
    valuationYear: amt(row('Offentlig vurdering pr\\. år', '(\\d{4})')),
    propertyValue: amt(row('Offentlig ejendomsværdi', KR)),
    landValue: amt(row('Heraf grundværdi', KR)),
    heatingType: grab(all, row('Varmeinstallation', '([^|\\n]+)')),
  };
  const used = amt(/^Varmeudgift[^|\n]*\| ([\d.]+(?:,\d+)?) kr\./m), onAccount = amt(/^- Varme \| ([\d.]+(?:,\d+)?) kr\. pr\. md/m);
  if (used || onAccount) {
    d.heatingYear = used || onAccount * 12;
    d.heatingEstimated = !used;
    d.heatingSource = used ? 'Sælgers oplyste forbrug' : 'A conto';
  }
  const water = amt(/^- Vand \| ([\d.]+(?:,\d+)?) kr\. pr\. md/m);
  if (water) { d.water = 'stated'; d.waterYear = water * 12; }
  // "Grundskyld | 500 kr. | 6.000 kr." on the left, "Skøde, … | 1.850 kr." on the right of the same line
  const left = [], right = [], clean = (t) => t.replace(/\s+,/g, ',').trim();
  const at = pages.findIndex((pg) => pg.lines.some((l) => /^Ejerudgifter 1\. år/.test(l.segs[0]?.text || '')));
  for (const l of at < 0 ? [] : pages[at].lines) {
    let t = lineText(l);
    const a = t.match(/^([^|]+?) \| (?:-?[\d.]+(?:,\d+)?) kr\. \| (-?[\d.]+(?:,\d+)?) kr\.(?: \| |$)/);
    if (a) {
      if (/^Ejerudgifter i alt/.test(a[1])) d.ejerudgiftTotal = dkNum(a[2]);
      else if (d.ejerudgiftTotal == null) left.push({ label: clean(a[1]), amount: dkNum(a[2]) });
      t = t.slice(a[0].length);
    }
    const b = t.match(/^([^|]+?) \| (-?[\d.]+(?:,\d+)?) kr\.$/);
    if (!b || d.kontantbehovTotal != null) continue;
    if (/^Kontantbehov i alt/.test(b[1])) d.kontantbehovTotal = dkNum(b[2]);
    else if (!/^Købesum/.test(b[1])) right.push({ label: clean(b[1]), amount: dkNum(b[2]) });
  }
  d.ejerudgift = left; d.kontantbehov = right;
  d.ejerudgiftTotal ??= d.ejerudgiftMonthly ? d.ejerudgiftMonthly * 12 : null;
  d.ejerudgiftEstimated = left.some((i) => /anslået|skønnet|estimeret/i.test(i.label));
  const fl = d.address.match(/,\s*(st|kl|kld|\d+)\.?/i);
  if (fl) d.floor = /^\d+$/.test(fl[1]) ? +fl[1] : /^k/i.test(fl[1]) ? -1 : 0;
  // what the seller says is wrong with the flat, up to the page's footer
  d.otherText = grab(all, /^(Fejl og mangler:\n[\s\S]*?)\nADRESSE \|/m) || '';
  // it has no place for the association's loans, so their absence says nothing
  d.notes = ['This broker\'s brochure does not say whether the flat owes part of an association loan: ask'];
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v != null && v !== ''));
}

// ---------- parser ----------
export function parseBrochure(pages) {
  const notes = [];
  const all = pages.map((pg) => pg.lines.map(lineText).join('\n')).join('\n');
  const flat = all.replace(/\s*\|\s*/g, ' ');
  // the right-hand column read on its own, so sentences that wrap beside the left column stay whole
  const rightCol = pages.map((pg) => pg.lines.map((l) => l.segs.filter((sg) => sg.x >= 0.55).map((sg) => sg.text).join(' ')).filter(Boolean).join('\n')).join('\n');
  const num = (re) => dkNum(grab(all, re));

  const d = { source: 'salgsopstilling' };

  // Address line on every page: "Adresse: Prøvevej 12, 3. th., 2720 Vanløse | Sagsnr.: ... | Dato: ..."
  // (some brokers' layouts put the value in its own column: "Adresse: | Prøvevej 12, st. tv, 2720 Vanløse")
  const addr = all.match(/Adresse:\s*\|?\s*([^|\n]+?),\s*(\d{4})\s+([^|\n]+?)\s*(?=\||\n|Sagsnr|$)/);
  if (addr) { d.address = addr[1].trim(); d.postcode = addr[2]; d.city = addr[3].trim(); }
  else notes.push('Address not found');
  d.caseNo = grab(all, /Sagsnr\.?:\s*\|?\s*([A-Z0-9-]+)/);
  d.date = grab(all, /Dato:\s*\|?\s*(\d{1,2}[.-]\d{1,2}[.-]\d{4})/)?.replace(/-/g, '.') ?? null;
  d.price = num(new RegExp('Kontantpris:' + SEP + 'kr\\.?' + SEP + AMT));
  d.ejerudgiftMonthly = num(new RegExp('Ejerudgift/md\\.:' + SEP + 'kr\\.?' + SEP + AMT));
  if (!d.price) notes.push('Price not found');

  const fl = d.address?.match(/,\s*(st|kl|kld|\d+)\.?/i);
  if (fl) d.floor = /^\d+$/.test(fl[1]) ? +fl[1] : /^k/i.test(fl[1]) ? -1 : 0;

  // Standard financing
  d.stdDownPayment = num(new RegExp('Udbetaling:' + SEP + AMT));
  // "Brutto ekskl. ejerudgift: 16.000 md." or "Brutto ex. ejerudgift: 20.000 md."
  d.stdGross = num(new RegExp('Brutto (?:ekskl|eks|ex)\\.? ejerudgift:' + SEP + AMT + '\\s*md'));
  d.stdNet = num(new RegExp('Netto (?:ekskl|eks|ex)\\.? ejerudgift:' + SEP + AMT + '\\s*md'));
  d.stdNotAttainable = /kan ikke opnås|forbehold for om standardfinansieringen kan opnås/i.test(flat);

  // Property data
  d.areaBBR = num(new RegExp('BBR-boligareal:' + SEP + '(\\d+)\\s*m', 'i'));
  d.areaTinglyst = num(new RegExp('heraf tinglyst boligareal:' + SEP + '(\\d+)\\s*m')) ?? num(new RegExp('Tinglyst areal i alt:' + SEP + '(\\d+)\\s*m'));
  d.built = num(new RegExp('Opført/ombygget år:' + SEP + '(\\d{4})'));
  d.energy = grab(all, new RegExp('Energimærkning:' + SEP + '([A-G](?:\\d{4})?)\\b'));
  d.kommune = grab(all, new RegExp('Kommune:' + SEP + '([^|\\n]+)'));
  d.matrikel = grab(all, new RegExp('Matr\\.nr\\.:' + SEP + '([^|\\n]+)'));
  d.bfe = grab(all, new RegExp('BFE-nr\\.:' + SEP + '(\\d+)'));
  d.ejlNr = grab(all, /Ejl\.nr\.?\s*(\d+)/);
  const rooms = all.match(/Stue\s*\/\s*vær(?:else|\.)?r?\.?\s*\|?\s*(\d+)\s*\/\s*(\d+)/i);
  if (rooms) d.rooms = +rooms[1] + +rooms[2];
  else { const rv = all.match(/Rum\s*\/\s*vær\.?\s*\|?\s*(\d+)\s*\/\s*\d+/i); if (rv) d.rooms = +rv[1]; } // rooms / of which bedrooms
  if (!d.areaBBR) notes.push('BBR area not found');

  d.valuationYear = num(new RegExp('Offentlig vurdering pr\\.:' + SEP + '(\\d{4})'));
  d.propertyValue = num(new RegExp('Ejendomsværdi:' + SEP + AMT));
  d.landValue = num(new RegExp('Grundværdi:' + SEP + AMT));
  d.taxBasisProperty = num(new RegExp('Grundlag for ejd\\. værdiskat:' + SEP + AMT));
  d.taxBasisLand = num(new RegExp('Grundlag for grundskyld:' + SEP + AMT));
  d.preliminaryTaxes = /foreløbige? (?:værdier|ejendomsskatter|boligbeskatning)|estimeret \d{4}-vurdering|estimerede beskatningsgrundlag/i.test(flat);

  // Ejerudgift and cash needed
  const tb = tableBlock(pages);
  if (tb) Object.assign(d, tb);
  else notes.push('Ejerudgift table not found');
  if (d.ejerudgiftTotal == null && d.ejerudgiftMonthly) d.ejerudgiftTotal = d.ejerudgiftMonthly * 12;
  d.ejerudgiftEstimated = (d.ejerudgift || []).some((i) => /anslået|skønnet|estimeret/i.test(i.label));

  // Utilities
  // Agents word the yearly heating cost differently:
  //   "Årligt varmeforbrug: … Udgift kr.: 5.000"   (most layouts)
  //   "Årlig udgift til varme kr: 9.600,00"
  //   "Årlige varmeudgifter: kr. 9.600" / "Varmeudgift pr. år: kr. 9.600"
  const KR = '\\s*:?' + SEP + '(?:kr\\.?\\s*:?\\s*)?';
  const heatRes = [
    new RegExp('Årligt varmeforbrug:[\\s\\S]{0,300}?Udgift kr\\.:\\s*' + AMT),
    new RegExp('Årlig(?:e)? udgift(?:er)? til (?:varme|opvarmning)' + KR + AMT, 'i'),
    new RegExp('Årlig(?:e)? varmeudgift(?:er)?' + KR + AMT, 'i'),
    new RegExp('Varmeudgift(?:er)? (?:pr\\.?|om|per) år' + KR + AMT, 'i'),
  ];
  for (const re of heatRes) {
    const m = flat.match(re);
    if (m && dkNum(m[1]) > 0) { d.heatingYear = dkNum(m[1]); break; }
  }
  const kind = grab(all, new RegExp('(?:primære varmekilde|Varmeinstallation og primære varmekilde):' + SEP + '([^|\\n]+)'));
  if (kind) d.heatingType = kind.split(/\s+-\s+/)[0].trim();
  const src = grab(all, new RegExp('Oplysningerne stammer fra:' + SEP + '([^|\\n]+)'));
  const heatNote = flat.match(/Udgiften til varme[^.]{0,160}/i)?.[0] || '';
  d.heatingEstimated = /anslå|anslået|a-?conto|skøn/i.test((src || '') + ' ' + heatNote);
  d.heatingSource = src;
  // Heating paid through the association instead of by the flat
  const IN_COMMON = '(?:er |bliver |betales |afregnes )?(?:indeholdt|inkluderet|inkl\\.?|indregnet|medregnet|en del af|indgår)[^.]{0,40}?(?:fællesudgift|ejerudgift|boligafgift|ejerforening)';
  if (d.heatingYear == null && new RegExp('(?:varme(?:udgift(?:en|er)?|forbrug(?:et)?)?|opvarmning)\\s+' + IN_COMMON, 'i').test(flat)) d.heatingIncluded = true;
  if (d.heatingYear == null && /fællesudgift(?:er)?(?:ne)?\s+(?:inkl\.?|inklusiv[e]?|incl\.?)\s+(?:vand og )?varme/i.test(flat)) d.heatingIncluded = true;

  // Water. Brochures give it one of three ways:
  //   an amount ("Lejlighedens årlige vandudgift udgør kr. 1.793,43", "Årlig udgift til vand kr: 2.400",
  //     "Vandforbrug: … Udgift kr.: 2.400", "Vand: aconto kr. 200 pr. md.")
  //   included in the association's common costs ("Vandforbruget er indeholdt i fællesudgifterne")
  //   nothing beyond "Vand: Alment vandforsyningsanlæg", which in a block of flats almost
  //   always means no meter of its own and water paid through the fællesudgifter
  const waterRes = [
    [new RegExp('vandudgift(?:en|er)?[^.]{0,80}?kr\\.?\\s*:?\\s*' + AMT, 'i'), 1],
    [new RegExp('Årlig(?:e)? udgift(?:er)? til vand' + KR + AMT, 'i'), 1],
    [new RegExp('Udgift(?:en|er)? til vand[^.]{0,80}?kr\\.?\\s*:?\\s*' + AMT, 'i'), 1],
    [new RegExp('Vandforbrug:[\\s\\S]{0,200}?Udgift kr\\.?:\\s*' + AMT, 'i'), 1],
    [new RegExp('Vand(?:forbrug)?:?\\s*(?:a-?conto\\s*)?kr\\.?\\s*:?\\s*' + AMT + '(\\s*(?:pr\\.?|om|per|/)\\s*(?:md|måned))?', 'i'), 1],
  ];
  for (const [re] of waterRes) {
    const m = flat.match(re);
    if (m && dkNum(m[1]) > 0) {
      // "… med kr. 100,00 pr. måned, årligt kr. 1.200,00": a monthly amount, whichever pattern found it
      const monthly = m[2] || /^\s*(?:pr\.?|om|per|\/)\s*(?:md|måned)/i.test(flat.slice(m.index + m[0].length));
      d.waterYear = dkNum(m[1]) * (monthly ? 12 : 1);
      d.water = 'stated';
      break;
    }
  }
  if (!d.water) {
    if (new RegExp('vand(?:udgift(?:en|er)?|forbrug(?:et)?)?\\s+' + IN_COMMON, 'i').test(flat)
      || /fællesudgift(?:er)?(?:ne)?\s+(?:inkl\.?|inklusiv[e]?|incl\.?)\s+(?:varme og )?vand/i.test(flat)
      || /ikke (?:etableret )?(?:separate|individuelle|egne?) (?:vand)?målere?[^.]{0,40}vand/i.test(flat)) d.water = 'included';
    else if (/Vand:\s*\S/.test(flat)) d.water = 'not stated';
  }
  if (d.water === 'included' || d.water === 'not stated') d.waterYear = 0;
  if (d.heatingIncluded) d.heatingYear = 0;

  // Association
  d.security = num(new RegExp('Sikkerhed til e/f:' + SEP + 'Ja,?\\s*med kr\\.?\\s*' + AMT));
  d.share = grab(all, new RegExp('Tinglyst(?: fordelingstal)?:' + SEP + '(\\d+\\s*/\\s*\\d+)'));
  d.kassekredit = /kassekredit/i.test(flat);

  // The seller's registered mortgages, turned into afgiftspantebreve at the sale: the buyer pays the
  // 1.25 % mortgage deed tax only on new loans above their total principal (TAL § 5 a, hovedstolsprincippet).
  // "Sælgers pant til brug for tinglysningsafgiftsreduktion: Nr. 23: hovedstol kr. 1.107.000 ..."
  // (some brokers leave out the colon: "Nr. 19 Hovedstol kr. 2.483.000")
  const tr = all.search(/Sælgers pant til brug for tinglysningsafgiftsreduktion/i);
  if (tr >= 0) {
    const end = all.slice(tr).search(/Gæld udenfor købesummen|Foreningsforhold/);
    const sec = all.slice(tr, end > 0 ? tr + end : tr + 1500);
    const amounts = [...sec.matchAll(/Nr\.\s*\d+[\s|:]*hovedstol[\s|]*kr\.?[\s|]*([\d.]+(?:,\d+)?)/gi)].map((m) => dkNum(m[1])).filter((v) => v > 0);
    if (amounts.length) { d.pledgeReuse = amounts.reduce((x, y) => x + y, 0); d.pledgeReuseItems = amounts; }
    else if (/ikke tinglyst pant/i.test(sec)) d.pledgeReuse = 0;
  }

  // Debt outside the purchase price
  const debt = column(pages, /^Gæld udenfor købesummen:?/, /^Foreningsforhold/, { onlyRight: false });
  if (debt) {
    const text = debt.lines.join('\n');
    const items = [];
    for (const line of debt.lines) {
      if (/kassekredit/i.test(line)) continue;
      let m = line.match(new RegExp('andel[^\\d\\n]*?kr\\.?\\s*' + AMT, 'i')) || line.match(new RegExp('restgæld:?\\s*(?:kr\\.?\\s*)?' + AMT, 'i'));
      if (!m) continue;
      const label = line.replace(/^[-–•\s]+/, '').split(/:|,\s*(?:sælgers|lejlighedens|lejligh\.)|,?\s+restgæld/i)[0].replace(/[,\s]+$/, '').trim();
      items.push({ label, amount: dkNum(m[1]) });
    }
    // "… udgør kr. 150.000,00 pr. 01.01.2026. Indfries af sælger i forbindelse med salg.": the seller
    // pays the share off at the sale, so the buyer takes over no debt.
    const paidBySeller = /indfri(?:es|s)\s+af\s+sælger|sælger\s+indfrier/i.test(text.replace(/\s+/g, ' '));
    const sum = items.reduce((s, i) => s + (i.amount || 0), 0);
    d.debtOutside = {
      text,
      items,
      total: paidBySeller ? 0 : sum,
      paidBySeller: paidBySeller ? sum : 0,
      pending: /afventer/i.test(text),
      none: /^(nej|ingen)\b/i.test(text.trim()),
    };
  } else notes.push('"Gæld udenfor købesummen" not found');

  // Other matters ("Andre forhold af væsentlig betydning"), page 3 right column + continuation
  const other = [];
  const o1 = column(pages, /^Andre forhold af væsentlig betydning:?$/, /Fortsættes på side/);
  if (o1) other.push(...o1.lines);
  for (const pg of pages) {
    const idx = pg.lines.findIndex((l) => /Andre forhold af væsentlig betydning\s*-\s*Fortsat/i.test(lineText(l)));
    if (idx < 0) continue;
    for (const l of pg.lines.slice(idx + 1)) {
      const t = l.segs.map((s) => s.text).join(' ');
      if (FOOTER.test(t)) break;
      if (!HEADER.test(t)) other.push(t);
    }
  }
  d.otherText = other.join('\n').replace(/\.\.\.\s*$/, '').trim();

  // a paragraph ends where a line ends with a full stop and the next starts with a capital
  const para = (t) => t && t.split(/(?<=\.)\n(?=[A-ZÆØÅ])/)[0].replace(/\s*\n\s*/g, ' ');
  d.rental = para(grab(d.otherText, /Udlejning:\s*([\s\S]+?)(?=\n?Husdyr:|\n[A-ZÆØÅ][^\n]{0,60}\n|$)/));
  d.pets = para(grab(d.otherText, /Husdyr:\s*([\s\S]+?)(?=\n[A-ZÆØÅ][^.\n]{0,60}(?:\n|$)|$)/));
  // layouts without the "Udlejning:" / "Husdyr:" labels: the first sentence that says it
  const sentence = (re) => rightCol.replace(/\s*\n\s*/g, ' ').match(re)?.[0].trim() || flat.match(re)?.[0].trim() || null;
  if (!d.rental) {
    // the rule and its conditions, up to the next heading ("Notering af udlejning", "Vand:", "Husdyr")
    const rc = rightCol.replace(/\s*\n\s*/g, ' ');
    const at = rc.search(/(?<=^|[.\s])(?=[A-ZÆØÅ])[^.]*?\b[Uu]dlej(?:ning|e)\b[^.]*?(?:tilladt|godkend|ikke)/);
    if (at >= 0) {
      const tail = rc.slice(at).split(/\s(?=Notering af udlejning|Vand:|Husdyr\b|Kloak:)/)[0].slice(0, 500);
      d.rental = tail.slice(0, tail.lastIndexOf('.') + 1).trim() || null;
    }
  }
  if (!d.pets) {
    // the rule and the sentences next to it about pets: "Hund er ikke tilladt. Besøgsdyr og øvrige husdyr må ikke …"
    const PET = /\b(?:husdyr|besøgsdyr|hunde?|katte?)\b/i;
    const rule = /[^.|]*\b(?:husdyr|hunde?|katte?)\b[^.|]*(?:tilladt|ikke|må)[^.|]*\./gi;
    for (const src of [rightCol.replace(/\s*\n\s*/g, ' '), flat]) {
      const m = rule.exec(src); rule.lastIndex = 0;
      if (!m) continue;
      const out = [m[0].trim()];
      let rest = src.slice(m.index + m[0].length);
      for (let k = 0; k < 3; k++) {
        const n = rest.match(/^\s*([A-ZÆØÅ][^.|]*\.)/);
        if (!n || !PET.test(n[1])) break;
        out.push(n[1].trim()); rest = rest.slice(n[0].length);
      }
      d.pets = out.join(' ').replace(/^Husdyr:?\s+(?=[A-ZÆØÅ])/, '');
      break;
    }
    d.pets ??= null;
  }
  // "Bevaringsværdi 3", "bevaringsværdig med værdi(en) 5", "bevaringsværdig på niveau 5"
  const pres = (d.otherText + '\n' + rightCol.replace(/\n/g, ' ') + '\n' + flat).match(/bevaringsværdi(?:g)?\s+(?:(?:med|på)\s+)?(?:værdien|værdi|niveau)?\s*([1-9])\b/i);
  if (pres) d.preservation = +pres[1];

  // Known upcoming costs not in the ejerudgift ("forventes at udgøre kr. 12.345,50")
  d.upcoming = [];
  const ot = d.otherText.replace(/\s*\n\s*/g, ' ');
  const upRe = new RegExp('(?:forventes|worst[- ]case|anslås|estimeres|ekstraordinær|opkræv)[^.]{0,160}?kr\\.?\\s*' + AMT, 'gi');
  for (const m of ot.matchAll(upRe)) d.upcoming.push({ text: sentenceAround(ot, m.index, m.index + m[0].length), amount: dkNum(m[1]) });
  // A joint loan the association has decided on but not yet taken: the flat's share, repaid through the
  // ejerudgift ("Nærværende lejlighed skal forvente et fælleslån på kr. 210.490,11"). Not cash at purchase.
  d.plannedLoans = [];
  for (const m of ot.matchAll(new RegExp('fælleslån[^.]{0,80}?kr\\.?\\s*' + AMT, 'gi'))) {
    const text = sentenceAround(ot, m.index, m.index + m[0].length);
    if (/forvent|vedtag|planlag|kommende|optages|skal optage/i.test(text)) d.plannedLoans.push({ text, amount: dkNum(m[1]) });
  }
  d.upcoming = d.upcoming.filter((u) => !d.plannedLoans.some((l) => l.text === u.text));

  // Information the agent is still waiting for
  // ("Afventer" alone in a table cell, e.g. a road's status, isn't a question to the seller)
  d.pending = [...new Set([...all.matchAll(/afventer\s+[a-zæøå][^.\n|]{2,60}/gi)].map((m) => m[0].trim()))];

  d.agency = brokerChain(all);
  d.notes = notes;
  return { ...d, ...parseEstaldo(pages, all) };
}

// The estate agent chain, by how often its name appears (the agent's own pages repeat it)
const CHAINS = [['home', /\bhome\b/gi], ['danbolig', /\bdanbolig\b/gi], ['Nybolig', /\bnybolig\b/gi], ['EDC', /\bEDC\b/g],
  ['Estate', /\bEstate\b/g], ['RealMæglerne', /realmæglerne/gi], ['LokalBolig', /lokalbolig/gi]];
export function brokerChain(text) {
  let best = null, n = 2; // at least 3 mentions
  for (const [name, re] of CHAINS) { const k = (text.match(re) || []).length; if (k > n) { best = name; n = k; } }
  return best;
}

// Text form of the parsed lines (for debugging and the "show extracted text" view)
export const pagesToText = (pages) => pages.map((pg, i) => `--- page ${i + 1}\n` + pg.lines.map(lineText).join('\n')).join('\n');
