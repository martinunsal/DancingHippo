// Packs the whole app, models and pictures included, into one HTML file that opens with a double click. Usage: npm run single
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const OUT = 'dist-single';
const { output } = await build({ logLevel: 'error', build: { write: false } });
let page = output.find((f) => f.fileName === 'index.html').source;
const code = output.filter((f) => f.type === 'chunk'), css = output.find((f) => f.fileName.endsWith('.css')).source;
if (code.length !== 1) throw new Error(`Expected one script, found ${code.map((c) => c.fileName).join(', ')}`);
const box = (path, text) => `<script type="text/plain" id="file:${path}">${text}</script>`;
const files = [
  ...readdirSync('public/models').filter((f) => f.endsWith('.glb')).map((f) => box(`models/${f}`, gzipSync(readFileSync(`public/models/${f}`), { level: 9 }).toString('base64'))),
  ...(existsSync('public/frames') ? readdirSync('public/frames').filter((f) => f.endsWith('.jpg')).map((f) => box(`frames/${f}`, `data:image/jpeg;base64,${readFileSync(`public/frames/${f}`, 'base64')}`)) : []),
];
page = page.replace(/<script type="module"[^>]*><\/script>/, '').replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`);
page = page.replace('</body>', () => `${files.join('\n')}\n<script type="module">${code[0].code.replace(/<\/script/gi, '<\\/script')}</script>\n</body>`);
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/dancing-hippo.html`, page);
console.log(`${OUT}/dancing-hippo.html, ${(Buffer.byteLength(page) / 1e6).toFixed(1)} MB`);
