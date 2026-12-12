// Bundles index.html + css + js into one self-contained HTML file
// (dist/apartment-analyzer.html) that opens straight from disk, no server needed.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = (p) => readFile(new URL(p, root), 'utf8');
const strip = (src) => src.replace(/^import .*$/gm, '').replace(/^export (?=(const|function|async function) )/gm, '');

const html = await read('index.html');
const css = await read('css/app.css');
const js = [strip(await read('js/engine.js')), strip(await read('js/xlsx.js')), strip(await read('js/app.js'))].join('\n');
if (/^\s*(import|export)\b/m.test(js)) throw new Error('unbundled import/export left in output');

const out = html
  .replace('<link rel="stylesheet" href="css/app.css">', () => `<style>\n${css}</style>`)
  .replace('<script type="module" src="js/app.js"></script>', () => `<script type="module">\n${js.replaceAll('</script', '<\\/script')}</script>`);
await mkdir(new URL('dist/', root), { recursive: true });
await writeFile(new URL('dist/apartment-analyzer.html', root), out);
console.log('wrote dist/apartment-analyzer.html', out.length, 'bytes');
