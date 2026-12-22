// Measures how long the preview takes on a large document, and checks that an edit
// re-renders quickly and keeps already-drawn diagrams.
// Usage: node test/perf-test.mjs [target-megabytes]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '../dist/index.html');
const targetMB = Number(process.argv[2] || 5);

// A long technical document: prose, lists, tables, code, maths and some diagrams.
function section(i) {
  const s = [];
  s.push(`## Section ${i}: notes on part ${i}\n`);
  for (let p = 0; p < 6; p++) {
    s.push(`Paragraph ${p} of section ${i}. This line has **bold**, *italic*, \`inline code\`, a [link](https://example.com/${i}/${p}), ` +
      `==highlight== and a footnote[^f${i}]. Inline maths $a_${p} + b^2 = c_{${i}}$ sits next to prices like $5 and $10. ` +
      'The rest is filler text so that the document reaches a realistic size for a long specification or a book chapter. '.repeat(3) + '\n');
  }
  s.push(`- [ ] Task ${i}.1\n- [x] Task ${i}.2\n  - Nested item with \`code\`\n`);
  s.push(`| Column A | Column B | Column C |\n|---|:---:|---:|\n` + Array.from({ length: 8 }, (_, r) => `| a${r} | b${r} | ${r * i} |`).join('\n') + '\n');
  s.push('```js\n' + Array.from({ length: 25 }, (_, r) => `function f${i}_${r}(x) { return x * ${r} + "${i}"; } // comment ${r}`).join('\n') + '\n```\n');
  s.push(`$$\n\\sum_{k=1}^{${i}} k^2 = \\frac{${i}(${i}+1)(2\\cdot ${i}+1)}{6}\n$$\n`);
  s.push(`> [!NOTE]\n> Callout in section ${i}.\n`);
  if (i % 20 === 0) s.push('```mermaid\nflowchart LR\n' + `  A${i}[Start ${i}] --> B${i}{Check} -->|yes| C${i}[Done]\n  B${i} -->|no| D${i}[Retry] --> A${i}\n` + '```\n');
  s.push(`[^f${i}]: Footnote for section ${i}.\n`);
  return s.join('\n');
}

let doc = `---\ntitle: Large document\n---\n\n# Large document\n\n[[toc]]\n\n`;
let i = 1;
while (doc.length < targetMB * 1024 * 1024) doc += section(i++) + '\n';
const sections = i - 1;
const diagrams = Math.floor(sections / 20);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(pathToFileURL(web).href);
await page.waitForFunction(() => window.Leafmark);

const timeRender = (src) => page.evaluate((s) => {
  const t0 = performance.now();
  window.Leafmark.render(s, { theme: 'light' });
  const t1 = performance.now();
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(() => resolve({ js: t1 - t0, painted: performance.now() - t0 }), 0)));
}, src);

const first = await timeRender(doc);
const t0 = Date.now();
await page.evaluate(() => window.Leafmark.flush());
await page.waitForFunction(() => document.querySelectorAll('.mermaid-block:not(.rendered)').length === 0, null, { timeout: 300000 });
const diagramsMs = Date.now() - t0 + first.painted;

// Mark the drawn diagrams, then type one character in the middle of the document.
await page.evaluate(() => document.querySelectorAll('.mermaid-block svg').forEach((s) => { s.dataset.kept = '1'; }));
const mid = doc.indexOf('Paragraph 3 of section ' + Math.floor(sections / 2));
const edited = doc.slice(0, mid) + 'X' + doc.slice(mid);
const edits = [];
for (let n = 0; n < 5; n++) edits.push(await timeRender(n % 2 ? doc : edited));
const kept = await page.evaluate(() => document.querySelectorAll('.mermaid-block svg[data-kept]').length);
const heap = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));

const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const result = {
  sizeMB: +(doc.length / 1048576).toFixed(2),
  sections, diagrams,
  firstRenderMs: Math.round(first.painted),
  allDiagramsMs: diagramsMs,
  editRenderJsMs: Math.round(median(edits.map((e) => e.js))),
  editPaintedMs: Math.round(median(edits.map((e) => e.painted))),
  diagramsKeptAfterEdit: `${kept}/${diagrams}`,
  heapMB: heap,
  errors,
};
console.log(JSON.stringify(result, null, 2));
await browser.close();
