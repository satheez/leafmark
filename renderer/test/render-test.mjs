// Renders the showcase file in headless Chromium and saves screenshots.
// Usage: node test/render-test.mjs [out-dir]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, '../dist/index.html');
const doc = fs.readFileSync(path.resolve(here, '../../docs/Syntax-Showcase.md'), 'utf8');
const outDir = process.argv[2] || path.resolve(here, 'out');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
const errors = [];
for (const [theme, width] of [['light', 1100], ['dark', 1100], ['light', 420]]) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(`${theme}/${width}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${theme}/${width} console: ${m.text()}`); });
  await page.goto(pathToFileURL(web).href);
  await page.waitForFunction(() => window.Leafmark);
  const result = await page.evaluate(([src, theme]) => window.Leafmark.render(src, { theme, fontSize: 16 }), [doc, theme]);
  await page.waitForFunction(() => document.querySelectorAll('.mermaid-block:not(.rendered)').length === 0, null, { timeout: 30000 });
  await page.waitForTimeout(300);
  const file = path.join(outDir, `showcase-${theme}-${width}.png`);
  await page.screenshot({ path: file, fullPage: true });
  if (theme === 'light' && width === 1100) {
    const checks = await page.evaluate(() => ({
      headings: document.querySelectorAll('h1,h2,h3,h4,h5,h6').length,
      alerts: document.querySelectorAll('.alert').length,
      tasks: document.querySelectorAll('.task-box').length,
      katex: document.querySelectorAll('.katex').length,
      diagrams: document.querySelectorAll('.mermaid-block svg').length,
      diagramErrors: document.querySelectorAll('.diagram-error').length,
      footnotes: document.querySelectorAll('.footnotes li').length,
      scripts: document.querySelectorAll('#content script').length,
      frontMatter: !!document.querySelector('.fm-table'),
      toc: document.querySelectorAll('.toc a').length,
      codeBlocks: document.querySelectorAll('.code-block').length,
      highlighted: document.querySelectorAll('.hljs-keyword').length,
      wikilink: document.querySelector('a.wikilink')?.getAttribute('href'),
      mark: document.querySelectorAll('mark').length,
      emoji: document.querySelectorAll('.emoji').length,
      dollarsAsText: document.body.innerText.includes('Prices like $5 and $10'),
    }));
    console.log(JSON.stringify(checks, null, 2));
    console.log('headings returned:', result.headings.length);
    fs.writeFileSync(path.join(outDir, 'export.html'), await page.evaluate(() => window.Leafmark.exportHTML('Showcase')));
  }
  await page.close();
}
await browser.close();
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'No page errors');
