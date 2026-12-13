// Runs the Windows interface in Chromium (the engine inside WebView2) with a stand-in for
// Leafmark.exe that keeps files in memory, checks the main flows, and can save screenshots.
//
//   node windows/test/ui-test.mjs [screenshot-folder]
//
// Needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium).
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const ui = path.join(repo, 'windows/Leafmark/ui');
const renderer = path.join(repo, 'renderer/dist');
const showcase = fs.readFileSync(path.join(repo, 'docs/Syntax-Showcase.md'), 'utf8');
const shots = process.argv[2];

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = url.startsWith('/preview/') ? path.join(renderer, url.slice(9)) : path.join(ui, url === '/' ? 'index.html' : url.slice(1));
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---- The stand-in for Leafmark.exe
function mockHost(seed) {
  const DRAFTS = 'C:\\Users\\Alex\\AppData\\Roaming\\Leafmark\\Drafts';
  const files = new Map(Object.entries(seed.files));
  const log = [];
  let recents = seed.recents.slice();
  const name = (p) => p.split('\\').pop().replace(/\.[^.]+$/, '');
  const isDraft = (p) => p.toLowerCase().startsWith(DRAFTS.toLowerCase() + '\\');
  const info = (p) => ({ path: p, name: name(p), text: files.get(p) ?? '', isDraft: isDraft(p) });
  const summary = (t) => {
    const lines = t.split('\n').map((l) => l.replace(/^[#>*+\- \t]+/, '').trim()).filter(Boolean);
    return { title: lines[0] || 'New draft', snippet: lines[1] || '' };
  };
  const drafts = () => [...files.keys()].filter(isDraft).map((p, i) => ({
    path: p, ...summary(files.get(p)), modified: new Date(Date.now() - i * 3600e3 - 60e3).toISOString(), isEmpty: !files.get(p).trim(),
  }));
  const handlers = {
    ready: () => ({ settings: seed.settings, docs: seed.open.map(info), active: 0, drafts: drafts(), recents, version: '1.0.0', draftsFolder: DRAFTS }),
    read: (a) => info(a.path),
    openDialog: () => [info('C:\\Users\\Alex\\Documents\\notes\\roadmap.md')],
    save: (a) => { files.set(a.path, a.text); return true; },
    saveAs: (a) => { const p = 'C:\\Users\\Alex\\Documents\\' + a.name + '.md'; files.set(p, a.text); return info(p); },
    newDraft: () => { let n = 1; let p; do { p = `${DRAFTS}\\Untitled${n === 1 ? '' : ' ' + n}.md`; n++; } while (files.has(p)); files.set(p, ''); return info(p); },
    drafts,
    autoName: (a) => {
      const t = summary(a.text).title;
      if (t === 'New draft' || !/\\Untitled( \d+)?\.md$/.test(a.path)) return null;
      const p = `${DRAFTS}\\${t.replace(/[\\/:*?"<>|]/g, '-').slice(0, 60)}.md`;
      files.set(p, files.get(a.path) ?? a.text);
      files.delete(a.path);
      return { path: p, name: name(p) };
    },
    deleteDraft: (a) => { files.delete(a.path); return true; },
    discardIfEmpty: (a) => { if (!(files.get(a.path) || '').trim()) files.delete(a.path); return true; },
    recents: () => recents,
    clearRecents: () => { recents = []; return true; },
    link: (a) => (a.href.endsWith('.md') ? { kind: 'doc', doc: info('C:\\Users\\Alex\\Documents\\notes\\' + a.href.replace(/\//g, '\\')) } : { kind: 'external' }),
    help: (a) => { const p = 'C:\\Users\\Alex\\AppData\\Local\\Temp\\Leafmark Help\\' + a.name; files.set(p, seed.showcase); return info(p); },
  };
  const listeners = [];
  window.__host = { files, log };
  window.chrome = {
    webview: {
      addEventListener: (type, fn) => listeners.push(fn),
      postMessage(msg) {
        log.push(msg.cmd);
        const h = handlers[msg.cmd];
        let result = null;
        try { result = h ? h(msg.args || {}) : true; } catch (e) { result = null; }
        setTimeout(() => listeners.forEach((fn) => fn({ data: { reply: msg.id, ok: true, result } })), 5);
      },
      postMessageWithAdditionalObjects(msg, objects) { log.push('drop:' + objects.length); },
    },
  };
}

const seed = {
  showcase,
  settings: null,
  recents: ['C:\\Users\\Alex\\Documents\\notes\\roadmap.md', 'C:\\Users\\Alex\\Projects\\api\\README.md'],
  open: ['C:\\Users\\Alex\\Documents\\notes\\roadmap.md'],
  files: {
    'C:\\Users\\Alex\\Documents\\notes\\roadmap.md': '# Roadmap\n\n## Next release\n\n- [x] Outline in the sidebar\n- [ ] Folder view\n\n## Later\n\nSee [ideas](ideas.md).\n',
    'C:\\Users\\Alex\\Documents\\notes\\ideas.md': '# Ideas\n\nA list of ideas.\n',
    'C:\\Users\\Alex\\Projects\\api\\README.md': '# API\n',
    'C:\\Users\\Alex\\AppData\\Roaming\\Leafmark\\Drafts\\Meeting notes.md': '# Meeting notes\nAgreed to ship the Windows version.\n',
    'C:\\Users\\Alex\\AppData\\Roaming\\Leafmark\\Drafts\\Release checklist.md': '# Release checklist\n- Build both apps\n',
  },
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 880 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push(m.text()); });
await page.addInitScript(mockHost, seed);
await page.goto(base + '/index.html');
await page.waitForFunction(() => document.querySelector('.tab.active'));
await page.waitForFunction(() => document.getElementById('preview').contentWindow.Leafmark && document.getElementById('preview').contentDocument.querySelector('h1'));

const check = async (label, fn) => {
  try { const r = await fn(); console.log((r ? '✓ ' : '✗ ') + label); if (!r) process.exitCode = 1; }
  catch (e) { console.log('✗ ' + label + ': ' + e.message); process.exitCode = 1; }
};
const frame = () => page.frame({ url: /preview/ });

await check('opens the session file and renders it', async () =>
  (await frame().textContent('h1')).includes('Roadmap') && (await page.textContent('.tab.active .tab-label')) === 'roadmap');
await check('sidebar lists drafts and recent files', async () =>
  (await page.locator('#filesPane .row').count()) >= 4);

// Typing saves automatically (files open in Preview, so switch to Split first)
await page.keyboard.press('Control+2');
await page.locator('.editor:not([hidden]) textarea').click();
await page.keyboard.press('Control+End');
await page.keyboard.type('\nNew line from the test.');
await page.waitForTimeout(900);
await check('typing saves the file', async () => (await page.evaluate(() => window.__host.files.get('C:\\Users\\Alex\\Documents\\notes\\roadmap.md'))).includes('New line from the test.'));
await check('preview follows the text', async () => (await frame().textContent('#content')).includes('New line from the test.'));
await check('editor colours the text', async () => (await page.locator('.editor:not([hidden]) .ed-hl .mk').count()) > 0);

// Task checkbox in the preview updates the text
await frame().locator('.task-box').nth(1).click();
await page.waitForTimeout(900);
await check('ticking a task in the preview edits the file', async () => (await page.evaluate(() => window.__host.files.get('C:\\Users\\Alex\\Documents\\notes\\roadmap.md'))).includes('- [x] Folder view'));

// New draft gets its name from the first line
await page.keyboard.press('Control+n');
await page.waitForFunction(() => document.querySelectorAll('.tab').length === 2);
await page.keyboard.type('# Trip to Kandy\nPack light.');
await page.waitForTimeout(2600);
await check('new draft is named after its first line', async () => (await page.textContent('.tab.active .tab-label')) === 'Trip to Kandy');
await check('draft appears in the sidebar', async () => (await page.textContent('#filesPane')).includes('Trip to Kandy'));

// Links to other Markdown files open as tabs
await page.locator('.tab').first().click();
await page.keyboard.press('Control+1');
await frame().locator('a[href="ideas.md"]').click();
await page.waitForTimeout(300);
await check('a link to another .md opens it in a tab', async () => (await page.textContent('.tab.active .tab-label')) === 'ideas');

// Modes, outline, settings, theme
await page.locator('.tab').first().click();
await page.keyboard.press('Control+2');
await check('split view shows editor and preview', async () => (await page.locator('#workspace.mode-split').count()) === 1);
await page.click('#sideSwitch button[data-tab="outline"]');
await check('outline lists headings', async () => (await page.locator('.outline-item').count()) === 3);
await page.keyboard.press('Control+,');
await check('settings open', async () => (await page.locator('.settings').count()) === 1);
await page.click('.settings .segmented button:has-text("Dark")');
await check('dark mode applies to window and preview', async () =>
  (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark' &&
  (await frame().evaluate(() => document.documentElement.dataset.theme)) === 'dark');
await page.keyboard.press('Escape');
await page.click('#btnBigger');
await check('text size buttons change the size', async () => (await page.textContent('#btnZoomReset')) === '106%');
await page.click('#btnZoomReset');

// Find
await page.keyboard.press('Control+f');
await page.keyboard.type('release');
await check('find opens and searches', async () => !(await page.locator('#findbar').isHidden()));
await page.keyboard.press('Escape');

// Closing an empty draft removes it
await page.keyboard.press('Control+n');
await page.waitForTimeout(200);
await page.keyboard.press('Control+w');
await page.waitForTimeout(300);
await check('closing an empty draft discards it', async () => (await page.evaluate(() => window.__host.log)).includes('discardIfEmpty'));

if (shots) {
  fs.mkdirSync(shots, { recursive: true });
  for (const step of ['split-light', 'preview-dark', 'outline-light', 'settings-light']) {
    await page.evaluate((s) => window.leafmarkDemo(s), step);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(shots, `windows-${step}.png`) });
  }
  console.log('Saved screenshots to ' + shots);
}

console.log(errors.length ? 'Page errors:\n' + errors.join('\n') : 'No page errors');
if (errors.length) process.exitCode = 1;
await browser.close();
server.close();
