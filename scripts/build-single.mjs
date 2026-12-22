// Bundles index.html + css + js + vendor libraries into one self-contained HTML file
// (dist/apartment-analyzer.html) that opens straight from disk, no server needed.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');
const strip = (src) => src.replace(/^import [\s\S]*?;$/gm, '').replace(/^export (?=(const|function|async function) )/gm, '');
const safe = (src) => src.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');

// Module order matters: each file may only use names defined above it.
// Files whose body is wrapped in { } (app.js, cases.js) keep their names private.
const MODULES = ['storage', 'guest', 'engine', 'rates', 'xlsx', 'bus', 'merge', 'outlook', 'steps', 'brochure', 'danish', 'basemap', 'postcodes', 'listing', 'noise', 'bath', 'fit', 'viewing', 'cases-core', 'planlink', 'review', 'photos', 'floorplan', 'share', 'pline', 'app', 'cases', 'sync-core', 'sync-ui', 'sync'];
const parts = [];
const seen = new Map();
for (const m of MODULES) {
  const src = strip(await read(`js/${m}.js`));
  if (!/^\{$/m.test(src)) {
    for (const [, name] of src.matchAll(/^(?:const|let|function|async function|class) ([A-Za-z_$][\w$]*)/gm)) {
      if (seen.has(name)) throw new Error(`top-level name "${name}" in ${m}.js is already defined in ${seen.get(name)}.js`);
      seen.set(name, m);
    }
  }
  parts.push(`// ---- ${m}.js\n${src}`);
}
const js = parts.join('\n');
if (/^\s*(import|export)\b/m.test(js)) throw new Error('unbundled import/export left in output');

const css = (await read('vendor/leaflet.css')) + '\n' + (await read('css/app.css'));
const [leaflet, pdfjs, worker] = await Promise.all(['vendor/leaflet.js', 'vendor/pdf.min.js', 'vendor/pdf.worker.min.js'].map(read));

const swaps = [
  ['<link rel="stylesheet" href="vendor/leaflet.css">\n', ''],
  ['<link rel="stylesheet" href="css/app.css">', `<style>\n${css}</style>`],
  ['<script src="vendor/leaflet.js"></script>', `<script>\n${safe(leaflet)}\n</script>`],
  // the worker travels as text and is started from a blob URL (see pdfjs() in cases.js)
  ['<script src="vendor/pdf.min.js"></script>', `<script>\n${safe(pdfjs)}\n</script>\n<script type="text/plain" id="pdfworker">\n${safe(worker)}\n</script>`],
  ['<script type="module" src="js/app.js"></script>\n<script type="module" src="js/cases.js"></script>\n<script type="module" src="js/sync.js"></script>', `<script type="module">\n${safe(js)}</script>`],
];
let out = await read('index.html');
for (const [from, to] of swaps) {
  if (!out.includes(from)) throw new Error('index.html changed; not found: ' + from.trim());
  out = out.replace(from, () => to);
}

await mkdir(new URL('dist/', root), { recursive: true });
await writeFile(new URL('dist/apartment-analyzer.html', root), out);
await writeFile(new URL('dist/index.html', root), out); // served by the Cloudflare Worker (wrangler.jsonc)
console.log('wrote dist/apartment-analyzer.html', out.length, 'bytes');
