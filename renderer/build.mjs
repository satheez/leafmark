// Builds the preview renderer into ./dist, which both apps bundle (offline).
// Usage: npm install && npm run build
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const out = path.resolve(here, 'dist');
const gen = path.join(here, 'src/generated');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'vendor'), { recursive: true });
fs.mkdirSync(gen, { recursive: true });

// KaTeX stylesheet with its fonts embedded (woff2), so math also works in exported HTML.
const katexDir = path.dirname(require.resolve('katex/package.json'));
let katexCSS = fs.readFileSync(path.join(katexDir, 'dist/katex.min.css'), 'utf8');
katexCSS = katexCSS.replace(/src:url\(fonts\/([\w-]+\.woff2)\) format\("woff2"\)[^;}]*/g, (_, file) => {
  const data = fs.readFileSync(path.join(katexDir, 'dist/fonts', file)).toString('base64');
  return `src:url(data:font/woff2;base64,${data}) format("woff2")`;
});
fs.writeFileSync(path.join(gen, 'katex-inline.css'), katexCSS);

await build({
  entryPoints: [path.join(here, 'src/main.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['safari16'],
  loader: { '.css': 'text' },
  legalComments: 'eof',
  outfile: path.join(out, 'leafmark.js'),
  logLevel: 'info',
});

const mermaidDir = path.dirname(require.resolve('mermaid/package.json'));
fs.copyFileSync(path.join(mermaidDir, 'dist/mermaid.min.js'), path.join(out, 'vendor/mermaid.min.js'));
fs.copyFileSync(path.join(here, 'src/index.html'), path.join(out, 'index.html'));

const size = (f) => (fs.statSync(path.join(out, f)).size / 1024).toFixed(0) + ' KB';
console.log(`leafmark.js ${size('leafmark.js')}, mermaid ${size('vendor/mermaid.min.js')}`);
