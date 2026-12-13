// Runs the app's own brochure reader on sales brochures (salgsopstillinger) and prints what it read,
// so an information sheet only corrects what the reader got wrong.
//
//   npm run build && node scripts/parse-brochures.cjs private/pdf/*.pdf
//
// Serves dist/ on a local port, uploads the PDFs in a headless Chromium (Playwright must be
// installed), and prints each case's fields and points to check as JSON lines. Outside services
// (maps, address lookup, routing) are blocked, so nothing about the flats leaves the machine.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const files = process.argv.slice(2).map((f) => path.resolve(f));
if (!files.length) { console.error('usage: node scripts/parse-brochures.cjs brochure.pdf [...]'); process.exit(2); }
const dist = path.join(__dirname, '..', 'dist');
const KEY = 'apartment-analyzer.cases.v1';

const server = http.createServer((req, res) => {
  const p = path.join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = p.endsWith(path.sep) ? path.join(p, 'index.html') : p;
  if (!file.startsWith(dist) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

server.listen(0, async () => {
  const port = server.address().port;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route((url) => !url.href.startsWith(`http://localhost:${port}`), (r) => r.abort());
    await page.goto(`http://localhost:${port}/#cases`);
    await page.setInputFiles('#pdffile', files);
    await page.waitForFunction((n) => {
      const s = JSON.parse(localStorage.getItem('apartment-analyzer.cases.v1') || '{"cases":[]}');
      return s.cases.length >= n;
    }, files.length, { timeout: 60000 * files.length });
    await page.waitForTimeout(800);
    const cases = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).cases, KEY);
    const flags = await page.evaluate(async () => {
      const out = [];
      for (const row of document.querySelectorAll('#casetable tbody tr')) out.push(row.innerText.replace(/\s+/g, ' ').slice(0, 200));
      return out;
    });
    for (const c of cases) {
      const f = { ...c.f }; delete f.notes; delete f.link;
      console.log(JSON.stringify({ caseNo: c.d && c.d.caseNo, fields: f }));
    }
    console.log('\nTable rows:\n' + flags.join('\n'));
  } finally {
    await browser.close();
    server.close();
  }
});
