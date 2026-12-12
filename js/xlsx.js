// Minimal .xlsx reader (zip + sheet XML) using the platform's DecompressionStream.
// Reads cached cell values only; enough to pull inputs out of the workbook.
// Works in browsers and in Node 18+.

const td = new TextDecoder();

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not an .xlsx file (zip directory not found)');
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const method = dv.getUint16(off + 10, true);
    const csize = dv.getUint32(off + 20, true);
    const nlen = dv.getUint16(off + 28, true);
    const xlen = dv.getUint16(off + 30, true);
    const clen = dv.getUint16(off + 32, true);
    const local = dv.getUint32(off + 42, true);
    const name = td.decode(u8.subarray(off + 46, off + 46 + nlen));
    const lnlen = dv.getUint16(local + 26, true);
    const lxlen = dv.getUint16(local + 28, true);
    const start = local + 30 + lnlen + lxlen;
    const data = u8.subarray(start, start + csize);
    files[name] = { method, data };
    off += 46 + nlen + xlen + clen;
  }
  return {
    async text(name) {
      const f = files[name];
      if (!f) return null;
      return td.decode(f.method === 8 ? await inflateRaw(f.data) : f.data);
    },
  };
}

const ent = (s) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e) =>
  ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e] ??
  String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));

const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => ent(m[1])).join('');

// Returns { sheetName: { A1: value, ... } } with numbers, strings and booleans.
export async function readWorkbook(buf) {
  const zip = await unzip(buf);
  const wb = await zip.text('xl/workbook.xml');
  const rels = await zip.text('xl/_rels/workbook.xml.rels');
  if (!wb || !rels) throw new Error('Not an Excel workbook');
  const target = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/Id="([^"]+)"/)?.[1];
    const t = m[0].match(/Target="([^"]+)"/)?.[1];
    if (id && t) target[id] = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
  }
  const ssXml = await zip.text('xl/sharedStrings.xml');
  const shared = ssXml ? [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1])) : [];
  const out = {};
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = ent(m[0].match(/name="([^"]+)"/)?.[1] ?? '');
    const rid = m[0].match(/r:id="([^"]+)"/)?.[1];
    const xml = rid && target[rid] ? await zip.text(target[rid]) : null;
    if (!xml) continue;
    const cells = {};
    for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1].match(/\br="([A-Z]+\d+)"/)?.[1];
      if (!ref || !c[2]) continue;
      const t = c[1].match(/\bt="([^"]+)"/)?.[1];
      const v = c[2].match(/<v>([\s\S]*?)<\/v>/)?.[1];
      if (t === 'inlineStr') cells[ref] = texts(c[2]);
      else if (v == null) continue;
      else if (t === 's') cells[ref] = shared[+v];
      else if (t === 'str' || t === 'e') cells[ref] = ent(v);
      else if (t === 'b') cells[ref] = v === '1';
      else cells[ref] = Number(v);
    }
    out[name] = cells;
  }
  return out;
}

const COLS = 'D E F G H I J K L M N O P Q R S T U V W X Y Z AA AB AC AD AE AF AG'.split(' ');

// Map the "RE_DK_Cost_Model" layout onto engine inputs.
export function inputsFromWorkbook(sheets) {
  const P = sheets['30 Year Projection'];
  if (!P) throw new Error("Sheet '30 Year Projection' not found: this does not look like the cost model workbook");
  const R = sheets['Rent vs Buy'] || {};
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : undefined);
  const map = {
    price: P.C118, ejerudgift: P.C119, heating: P.C120, water: P.C121, repairs: P.C122,
    growthEjerudgift: P.I121, growthHeating: P.I122, growthWater: P.I123, growthRepairs: P.I124,
    propertyGrowth: P.F113, sellerFees: P.L141, downPayment: P.C127,
    fixedShare: P.C134, loanYearsFixed: P.C129, loanYearsVariable: P.C131,
    rateF3: P.F118, rateF5: P.F119, rateFixed: P.F120,
    bidragF3NoRepay: P.F124, bidragF3Repay: P.F125, bidragF5NoRepay: P.F126, bidragF5Repay: P.F127,
    bidragFixedNoRepay: P.F128, bidragFixedRepay: P.F129, bidragAdjustment: P.F131,
    bondPriceFixedNoRepay: P.I131, bondPriceFixedRepay: P.I132,
    bankRate: P.F136, bankYears: P.F137,
    mortgageFeeFixed: P.L118, mortgageFormationPct: P.L119, lawyerFee: P.L122, deedFeeFixed: P.L123,
    bankFeeFixed: P.L129, bankFeePct: P.L130, movingCosts: P.L135, otherCosts: P.L136,
    deductionRate1: P.C145, deductionRate2: P.C146, deductionThreshold: P.C147,
    rent: P.I116, rentGrowth: P.I125, renterUtilities: P.D86,
    roomRental: P.D70, airbnb: P.C71, salary: P.D68, salaryGrowth: P.I120,
    otherFixed: P.D75, groceries: P.D77, extraRepayment: P.D22,
    portfolioReturn: R.C5, portfolioTax: R.C6, ownerGainTax: R.C7,
  };
  const out = {};
  for (const [k, v] of Object.entries(map)) if (num(v) !== undefined) out[k] = v;
  if (num(P.C118) && num(P.L124)) out.deedFeePct = P.L124 / P.C118;
  if (num(P.C118) && num(P.C126)) out.maxLtv = 1 - P.C126 / P.C118;
  if (P.C136 === 'F3' || P.C136 === 'F5') out.variableType = P.C136;
  // C137 "Repayments: No" gives the grace periods in C130 (fixed) and C132 (variable): 10 years
  if (typeof P.C137 === 'string') out.interestOnlyYears = P.C137.trim().toLowerCase() === 'no' ? (num(P.C132) && P.C132 > 0 ? P.C132 : 10) : 0;
  const sale = COLS.findIndex((c) => String(P[c + '61'] ?? '').trim().toLowerCase() === 'yes');
  if (sale >= 0) out.saleYear = sale + 1;

  // Comparable sales (Sheet3): date, price, m2, -, market kr/m2
  const comps = [];
  const S3 = sheets.Sheet3;
  if (S3) {
    for (let r = 2; r < 200; r++) {
      const price = num(S3['B' + r]), m2 = num(S3['C' + r]);
      if (!price || !m2) continue;
      const d = num(S3['A' + r]);
      comps.push({ date: d ? excelDate(d) : '', price, m2: Math.round(m2 * 10) / 10, market: num(S3['E' + r]) ?? 0 });
    }
  }
  // Savings tracker (Sheet2): opening balance and monthly additions
  let savings = null;
  const S2 = sheets.Sheet2;
  if (S2 && num(S2.C4)) {
    const adds = [];
    for (let r = 4; r < 100; r++) if (num(S2['E' + r]) !== undefined) adds.push(S2['E' + r]);
    savings = { cash: Math.round(S2.C4), monthly: adds.length ? Math.round(adds[adds.length - 1]) : 0 };
  }
  return { inputs: out, comps, savings };
}

function excelDate(serial) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000);
  return d.toISOString().slice(0, 10);
}
