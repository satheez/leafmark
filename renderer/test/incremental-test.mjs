// Checks that updating the preview after an edit gives exactly the same page as
// rendering the edited document from scratch.
// Usage: node test/incremental-test.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const web = pathToFileURL(path.resolve(here, '../dist/index.html')).href;
const showcase = fs.readFileSync(path.resolve(here, '../../docs/Syntax-Showcase.md'), 'utf8');

// Each edit turns the previous text into the next one.
const at = (s, find, fn) => { const i = s.indexOf(find); if (i < 0) throw new Error('not found: ' + find); return fn(i); };
const edits = [
  ['type a letter in a paragraph', (s) => at(s, 'Inline math like', (i) => s.slice(0, i) + 'X' + s.slice(i))],
  ['add a line near the top (shifts every line below)', (s) => at(s, '\n## ', (i) => s.slice(0, i) + '\n\nA new paragraph.\n' + s.slice(i))],
  ['delete a heading', (s) => at(s, '## Tables', (i) => s.slice(0, i) + s.slice(s.indexOf('\n', i) + 1))],
  ['tick a task', (s) => s.replace('- [ ]', '- [x]')],
  ['edit inside a callout', (s) => at(s, '> [!', (i) => { const e = s.indexOf('\n', s.indexOf('\n', i) + 1); return s.slice(0, e) + ' edited' + s.slice(e); })],
  ['edit inside raw HTML details', (s) => s.replace('</summary>', '</summary>\n\nAdded **inside** details.\n')],
  ['open a details element without closing it', (s) => s + '\n\n<details>\n<summary>Open</summary>\n\nStill open\n'],
  ['close it again', (s) => s + '\n</details>\n\nAfter.\n'],
  ['duplicate a heading (changes later ids)', (s) => at(s, '## ', (i) => s.slice(0, i) + '## Code\n\n' + s.slice(i))],
  ['edit a diagram', (s) => s.replace('flowchart LR', 'flowchart TD')],
  ['add a footnote reference', (s) => at(s, 'Inline math like', (i) => s.slice(0, i) + 'Note[^extra]. ' + s.slice(i)) + '\n\n[^extra]: An extra footnote.\n'],
  ['start a code fence that swallows the rest', (s) => at(s, '## ', (i) => s.slice(0, i) + '```\n' + s.slice(i))],
  ['close the fence', (s) => s.replace('```\n## ', '```\n\n```\n## ')],
  ['delete everything', () => ''],
  ['paste the document back', () => showcase],
];

// A long document, to exercise loading in parts.
// Copies after the first leave out the diagrams, to keep the test quick.
const body = showcase.replace(/^---[\s\S]*?---\n/, '').replace(/```mermaid[\s\S]*?```\n/g, '');
let long = showcase;
while (long.length < 150_000) long += '\n\n' + body;

const browser = await chromium.launch();
const inc = await browser.newPage();
const fresh = await browser.newPage();
const errors = [];
for (const p of [inc, fresh]) {
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(web);
  await p.waitForFunction(() => window.Leafmark);
}

// The page as HTML, with drawn diagrams left out (they are drawn later, in the background).
const snapshot = (page, src, scratch) => page.evaluate(([s, scratch]) => {
  if (scratch) window.Leafmark.render('', { theme: 'light', baseURL: 'file:///reset/' + Math.random() + '/' });
  window.Leafmark.render(s, { theme: 'light', baseURL: 'file:///Users/me/Docs/' });
  window.Leafmark.flush();
  let out = '';
  for (const n of document.getElementById('content').childNodes) {
    if (n.nodeType !== 1) out += n.textContent.trim() ? n.textContent : ''; // spacing between blocks does not matter
    else if (n.classList.contains('mermaid-block')) out += `<diagram line="${n.dataset.line}">${n._src ?? n.textContent}</diagram>`;
    else out += n.outerHTML;
  }
  return out;
}, [src, scratch]);

let failures = 0;
for (const [label, start] of [['showcase', showcase], ['long document', long]]) {
  let text = start;
  await snapshot(inc, text, true);
  for (const [name, edit] of edits) {
    text = edit(text);
    const a = await snapshot(inc, text, false);
    const b = await snapshot(fresh, text, true);
    if (a !== b) {
      failures++;
      let i = 0; while (i < a.length && a[i] === b[i]) i++;
      console.log(`✗ ${label}: ${name}\n  updated: …${a.slice(Math.max(0, i - 80), i + 120)}…\n  fresh:   …${b.slice(Math.max(0, i - 80), i + 120)}…`);
    } else {
      console.log(`✓ ${label}: ${name}`);
    }
  }
}
await browser.close();
if (errors.length) console.log('Page errors:\n' + errors.join('\n'));
console.log(failures || errors.length ? `${failures} failed` : 'All updates match a fresh render');
process.exit(failures || errors.length ? 1 : 0);
