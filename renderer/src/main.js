// Leafmark preview renderer.
// Turns Markdown into safe, styled HTML inside the app's web view and talks to
// the native side through `window.webkit.messageHandlers.leafmark`.

import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js';
import DOMPurify from 'dompurify';

import footnotes from './plugins/footnotes.js';
import tasklists from './plugins/tasklists.js';
import alerts from './plugins/alerts.js';
import frontmatter from './plugins/frontmatter.js';
import math, { renderTex } from './plugins/math.js';
import headings from './plugins/headings.js';
import inlineExtras from './plugins/inline-extras.js';

import appCSS from './style.css';
import katexCSS from './generated/katex-inline.css';

// ---------------------------------------------------------------------------
// Markdown pipeline
// ---------------------------------------------------------------------------

const md = new MarkdownIt({
  html: true,
  linkify: true,
  typographer: false,
  breaks: false,
  highlight: (code, lang) => highlight(code, lang),
});

md.use(frontmatter)
  .use(math)
  .use(footnotes)
  .use(alerts)
  .use(tasklists)
  .use(headings)
  .use(inlineExtras);

md.linkify.set({ fuzzyEmail: false });
md.validateLink = (url) => !/^\s*(javascript|vbscript):/i.test(url);

const esc = md.utils.escapeHtml;

function langName(lang) {
  const def = lang && hljs.getLanguage(lang);
  return def ? def.name : lang;
}

// Small least-recently-used cache: a long document re-renders on every edit, but most of it is unchanged.
function lruCache(limit) {
  const map = new Map();
  return {
    get(key) {
      if (!map.has(key)) return undefined;
      const value = map.get(key);
      map.delete(key);
      map.set(key, value);
      return value;
    },
    set(key, value) {
      map.set(key, value);
      if (map.size > limit) map.delete(map.keys().next().value);
    },
    clear() { map.clear(); },
  };
}

const highlightCache = lruCache(2000);

function highlight(code, lang) {
  if (lang && hljs.getLanguage(lang)) {
    const key = lang + '\u0000' + code;
    const hit = highlightCache.get(key);
    if (hit !== undefined) return hit;
    let out = '';
    try { out = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value; } catch (_) { /* plain */ }
    highlightCache.set(key, out);
    return out;
  }
  return '';
}

function codeBlock(content, lang, line) {
  const hl = highlight(content, lang) || esc(content);
  const label = lang ? esc(langName(lang)) : '';
  const cls = lang ? ` language-${esc(lang)}` : '';
  return `<div class="code-block"${line}><div class="code-head"><span class="code-lang">${label}</span>` +
    `<button class="code-copy" type="button">Copy</button></div>` +
    `<pre><code class="hljs${cls}">${hl}</code></pre></div>\n`;
}

const lineAttr = (t) => (t.map ? ` data-line="${t.map[0]}"` : '');

md.renderer.rules.fence = (tokens, idx) => {
  const t = tokens[idx];
  const info = t.info ? md.utils.unescapeAll(t.info).trim() : '';
  const lang = info.split(/[\s{,]+/)[0].toLowerCase();
  const line = lineAttr(t);
  if (lang === 'mermaid') {
    return `<div class="mermaid-block"${line}><pre class="mermaid-src">${esc(t.content)}</pre></div>\n`;
  }
  if (lang === 'math' || lang === 'katex') {
    return `<div class="math-block"${line}>${renderTex(t.content.trim(), true)}</div>\n`;
  }
  return codeBlock(t.content, lang, line);
};

md.renderer.rules.code_block = (tokens, idx) => codeBlock(tokens[idx].content, '', lineAttr(tokens[idx]));

md.renderer.rules.table_open = (tokens, idx, opts, env, self) =>
  `<div class="table-wrap"${lineAttr(tokens[idx])}>` + self.renderToken(tokens, idx, opts);
md.renderer.rules.table_close = (tokens, idx, opts, env, self) => self.renderToken(tokens, idx, opts) + '</div>\n';

// Map rendered blocks back to source lines (used for scroll sync).
const MAPPED = new Set([
  'paragraph_open', 'heading_open', 'blockquote_open', 'bullet_list_open', 'ordered_list_open',
  'list_item_open', 'hr',
]);
md.core.ruler.push('source_lines', (state) => {
  for (const t of state.tokens) {
    if (t.map && MAPPED.has(t.type) && !t.attrGet('data-line')) t.attrSet('data-line', String(t.map[0]));
  }
});

// ---------------------------------------------------------------------------
// Sanitizing (raw HTML in Markdown is allowed, scripts are not)
// ---------------------------------------------------------------------------

let baseURL = '';
// Where local files are served from: lm-doc://local on the Mac, https://doc.leafmark.example on Windows.
let fileBase = 'lm-doc://local';

function resolveURL(url) {
  if (!url) return url;
  const u = url.trim();
  if (/^file:\/\//i.test(u)) return fileBase + u.replace(/^file:\/\/(localhost)?/i, '');
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('#') || u.startsWith('//')) return u;
  if (!baseURL) return u;
  try { return new URL(u, baseURL).href; } catch (_) { return u; }
}

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.hasAttribute && node.hasAttribute('src') && /^(IMG|VIDEO|AUDIO|SOURCE|TRACK)$/.test(node.tagName)) {
    node.setAttribute('src', resolveURL(node.getAttribute('src')));
  }
  if (node.tagName === 'VIDEO' && node.hasAttribute('poster')) {
    node.setAttribute('poster', resolveURL(node.getAttribute('poster')));
  }
});

const PURIFY = {
  ADD_TAGS: ['details', 'summary'],
  ADD_ATTR: ['open', 'target', 'align', 'data-line', 'data-task-line'],
  FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'meta', 'base', 'link', 'frame', 'frameset'],
  FORBID_ATTR: ['formaction'],
  SANITIZE_DOM: false,
};

// ---------------------------------------------------------------------------
// Diagrams (Mermaid is large, so it is loaded only when a document needs it)
// ---------------------------------------------------------------------------

let mermaidPromise = null;
let mermaidTheme = null;
let diagramSeq = 0;
const diagramCache = new Map(); // theme + source -> svg

function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/mermaid.min.js';
      s.onload = () => resolve(window.mermaid);
      s.onerror = () => reject(new Error('Diagram engine failed to load'));
      document.head.appendChild(s);
    });
  }
  return mermaidPromise;
}

function configureMermaid(mermaid) {
  const theme = state.theme;
  if (mermaidTheme === theme) return;
  mermaidTheme = theme;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: theme === 'dark' ? 'dark' : 'default',
    fontFamily: getComputedStyle(document.body).fontFamily,
    themeVariables: { background: 'transparent' },
    flowchart: { htmlLabels: true, useMaxWidth: true },
    gantt: { fontSize: 13, sectionFontSize: 13, barHeight: 24, barGap: 6, leftPadding: 90 },
  });
}

function fillCachedDiagrams(root) {
  for (const block of root.querySelectorAll('.mermaid-block:not(.rendered)')) {
    const src = block.querySelector('.mermaid-src');
    if (!src) continue;
    block._src = src.textContent;
    const svg = diagramCache.get(state.theme + '\u0000' + block._src);
    if (svg) { block.innerHTML = svg; block.classList.add('rendered'); }
  }
}

async function renderDiagrams(root, generation) {
  const pending = [...root.querySelectorAll('.mermaid-block:not(.rendered)')];
  if (!pending.length) return;
  let mermaid;
  try { mermaid = await loadMermaid(); } catch (e) { return; }
  configureMermaid(mermaid);
  for (const block of pending) {
    if (generation !== renderGeneration) return; // a newer render started
    const source = block._src;
    const key = state.theme + '\u0000' + source;
    const id = `lm-diagram-${++diagramSeq}`;
    try {
      const { svg } = await mermaid.render(id, source);
      diagramCache.set(key, svg);
      if (diagramCache.size > 300) diagramCache.delete(diagramCache.keys().next().value);
      if (block.isConnected) { block.innerHTML = svg; block.classList.add('rendered'); }
    } catch (e) {
      const msg = (e && (e.message || e.str)) || String(e);
      if (block.isConnected) {
        block.classList.add('rendered', 'diagram-error');
        block.innerHTML = `<div class="diagram-error-title">Diagram could not be drawn</div>` +
          `<pre class="diagram-error-msg">${esc(msg)}</pre><pre class="mermaid-src">${esc(source)}</pre>`;
      }
    } finally {
      // Mermaid leaves temporary nodes in <body>; keep the one we inserted.
      for (const tmp of [document.getElementById('d' + id), document.getElementById(id)]) {
        if (tmp && !block.contains(tmp)) tmp.remove();
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Public API (called from Swift)
// ---------------------------------------------------------------------------

const state = {
  theme: 'light',
  fontSize: 16,
  width: 'comfortable',
  font: 'system',
};

let renderGeneration = 0;
let lastSource = null;
const root = () => document.getElementById('content');

function applyOptions(opts = {}) {
  const prevTheme = state.theme;
  Object.assign(state, Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined && v !== null)));
  if (opts.baseURL !== undefined) baseURL = opts.baseURL || '';
  if (opts.fileBase) fileBase = opts.fileBase;
  const html = document.documentElement;
  html.dataset.theme = state.theme;
  html.dataset.width = state.width;
  html.dataset.font = state.font;
  html.style.setProperty('--font-size', `${state.fontSize}px`);
  return prevTheme !== state.theme;
}

// ---------------------------------------------------------------------------
// Incremental rendering
//
// The document is rendered as a list of top-level blocks (a paragraph, a list, a
// table, a code block...). After an edit only the blocks whose HTML changed are
// sanitized and replaced in the page; the rest, including drawn diagrams, stay.
// ---------------------------------------------------------------------------

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

// How many HTML elements a raw HTML block leaves open (for example `<details>` before Markdown content).
function htmlDepth(html) {
  let depth = 0;
  const re = /<(\/?)([a-zA-Z][\w-]*)[^>]*?(\/?)>/g;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[2].toLowerCase();
    if (VOID_TAGS.has(tag) || m[3]) continue;
    depth += m[1] ? -1 : 1;
  }
  return depth;
}

// Splits the token stream into top-level blocks. Raw HTML that opens an element
// stays in one block with everything up to where the element closes.
function splitBlocks(tokens) {
  const blocks = [];
  let start = 0;
  let depth = 0; // open Markdown containers (lists, quotes, callouts...)
  let open = 0; // open raw HTML elements
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    depth = Math.max(0, depth + t.nesting);
    if (t.type === 'html_block') open = Math.max(0, open + htmlDepth(t.content));
    if (depth === 0 && open === 0) {
      blocks.push([start, i + 1]);
      start = i + 1;
    }
  }
  if (start < tokens.length) blocks.push([start, tokens.length]);
  return blocks;
}

function firstLineOf(tokens, [from, to]) {
  for (let i = from; i < to; i++) if (tokens[i].map) return tokens[i].map[0];
  return 0;
}

const LINE_ATTRS = / data-(?:task-)?line="\d+"/g;
// Blocks that map to a source line. Footnote text is rendered separately and numbers its own lines.
const LINE_BLOCKS = '[data-line]:not(.footnotes [data-line])';
const SPLIT = '<lm-split></lm-split>';
const PURIFY_BATCH = { ...PURIFY, ADD_TAGS: [...PURIFY.ADD_TAGS, 'lm-split'] };
const sanitizeCache = lruCache(4000);

function sanitize(html) {
  let clean = sanitizeCache.get(html);
  if (clean === undefined) {
    clean = DOMPurify.sanitize(html, PURIFY);
    sanitizeCache.set(html, clean);
  }
  return clean;
}

// What is on the page now: one entry per block, with its nodes.
let shown = []; // { key, line, nodes: Node[] }

function nodesFor(html) {
  const tpl = document.createElement('div');
  tpl.innerHTML = sanitize(html);
  return [...tpl.childNodes];
}

function shiftLines(nodes, delta) {
  if (!delta) return;
  for (const n of nodes) {
    if (n.nodeType !== 1) continue;
    for (const el of [n, ...n.querySelectorAll('[data-line],[data-task-line]')]) {
      if (el.dataset.line !== undefined) el.dataset.line = String(Number(el.dataset.line) + delta);
      if (el.dataset.taskLine !== undefined) el.dataset.taskLine = String(Number(el.dataset.taskLine) + delta);
    }
  }
}

function update(el, next) {
  // Blocks that are the same at the start and at the end of the document are kept.
  let head = 0;
  while (head < next.length && head < shown.length && next[head].key === shown[head].key) head++;
  let tail = 0;
  while (tail < next.length - head && tail < shown.length - head &&
    next[next.length - 1 - tail].key === shown[shown.length - 1 - tail].key) tail++;

  for (let i = 0; i < head; i++) {
    shiftLines(shown[i].nodes, next[i].line - shown[i].line);
    next[i].nodes = shown[i].nodes;
  }
  for (let k = 0; k < tail; k++) {
    const old = shown[shown.length - 1 - k];
    const nb = next[next.length - 1 - k];
    shiftLines(old.nodes, nb.line - old.line);
    nb.nodes = old.nodes;
  }

  // Remove the changed middle and put the new blocks in its place.
  for (let i = head; i < shown.length - tail; i++) for (const n of shown[i].nodes) n.remove();
  const anchor = tail > 0 ? next[next.length - tail].nodes[0] || null : null;
  let changed = next.slice(head, next.length - tail);
  cancelPending();
  if (changed.length > PROGRESSIVE_AFTER) {
    // A long new document: show the first part now and add the rest in the background.
    const later = changed.slice(PROGRESSIVE_FIRST);
    changed = changed.slice(0, PROGRESSIVE_FIRST);
    for (const b of later) { b.pendingKey = b.key; b.key = null; b.nodes = []; }
    pending = { blocks: later, anchor, timer: setTimeout(addPending, 0) };
  }
  const frag = buildNodes(changed);
  if (anchor && anchor.parentNode === el) el.insertBefore(frag, anchor);
  else el.appendChild(frag);
  for (const b of changed) delete b.html;
  for (let i = 0; i < head; i++) delete next[i].html;
  for (let k = 0; k < tail; k++) delete next[next.length - 1 - k].html;
  shown = next;
}

// Sanitizes blocks and returns their nodes in a fragment; sets each block's `nodes`.
function buildNodes(blocks) {
  const frag = document.createDocumentFragment();
  if (blocks.length > 8) {
    // Many blocks: sanitize them in one pass, then split them up again.
    const tpl = document.createElement('div');
    tpl.innerHTML = DOMPurify.sanitize(
      blocks.map((b) => b.html.replace(/<\/?lm-split\b[^>]*>/gi, '')).join(SPLIT), PURIFY_BATCH);
    const all = [...tpl.childNodes];
    const splits = all.filter((n) => n.nodeName === 'LM-SPLIT').length;
    // Raw HTML that leaves an element open can swallow a marker; then do it block by block.
    if (splits === blocks.length - 1 && tpl.querySelectorAll('lm-split').length === splits) {
      let i = 0;
      for (const b of blocks) b.nodes = [];
      for (const n of all) {
        if (n.nodeName === 'LM-SPLIT') { i++; continue; }
        blocks[i].nodes.push(n);
        frag.appendChild(n);
      }
      return frag;
    }
  }
  for (const b of blocks) {
    b.nodes = nodesFor(b.html);
    for (const n of b.nodes) frag.appendChild(n);
  }
  return frag;
}

const PROGRESSIVE_AFTER = 400; // blocks
const PROGRESSIVE_FIRST = 150;
const PROGRESSIVE_STEP = 400;
let pending = null; // { blocks, anchor, timer }

function cancelPending() {
  if (pending) clearTimeout(pending.timer);
  pending = null;
}

// Adds the next part of a long document; with `all`, adds everything that is left.
function addPending(all = false) {
  if (!pending) return;
  const el = root();
  const part = all ? pending.blocks : pending.blocks.slice(0, PROGRESSIVE_STEP);
  pending.blocks = pending.blocks.slice(part.length);
  const frag = buildNodes(part);
  for (const b of part) { b.key = b.pendingKey; delete b.pendingKey; delete b.html; }
  const anchor = pending.anchor;
  if (anchor && anchor.parentNode === el) el.insertBefore(frag, anchor);
  else el.appendChild(frag);
  fillCachedDiagrams(el);
  renderDiagrams(el, renderGeneration);
  if (pending.blocks.length) pending.timer = setTimeout(addPending, 0);
  else pending = null;
}

function flushPending() {
  if (!pending) return;
  clearTimeout(pending.timer);
  addPending(true);
}

function resetShown() {
  cancelPending();
  shown = [];
  root().textContent = '';
}

function render(source, opts) {
  if (applyOptions(opts) || opts?.baseURL !== undefined && opts.baseURL !== lastBaseURL) {
    // Links and images are resolved during sanitizing, so a new base address means a fresh page.
    lastBaseURL = opts?.baseURL;
    sanitizeCache.clear();
    resetShown();
  }
  const generation = ++renderGeneration;
  lastSource = source;
  const env = {};
  const el = root();
  let next;
  try {
    const tokens = md.parse(source, env);
    next = splitBlocks(tokens).map((range) => {
      const html = md.renderer.render(tokens.slice(range[0], range[1]), md.options, env);
      return { key: html.replace(LINE_ATTRS, ''), line: firstLineOf(tokens, range), html };
    });
  } catch (e) {
    const html = `<pre class="render-error">${esc(String(e && e.stack || e))}</pre>`;
    next = [{ key: html, line: 0, html }];
  }
  if (el.childNodes.length && !shown.length) el.textContent = '';
  update(el, next);
  fillCachedDiagrams(el);
  renderDiagrams(el, generation);
  document.body.classList.toggle('empty', !source.trim());
  return { headings: env.headings || [] };
}

let lastBaseURL;

// Returns a promise that settles once themed diagrams are redrawn (used before printing).
function setOptions(opts) {
  flushPending();
  const themeChanged = applyOptions(opts);
  if (!themeChanged || lastSource === null) return Promise.resolve();
  const el = root();
  for (const block of el.querySelectorAll('.mermaid-block')) {
    if (!block._src) continue;
    block.classList.remove('rendered', 'diagram-error');
    const svg = diagramCache.get(state.theme + '\u0000' + block._src);
    if (svg) { block.innerHTML = svg; block.classList.add('rendered'); }
  }
  return renderDiagrams(el, renderGeneration);
}

// Scroll so that source line `line` is at the top of the view.
function scrollToLine(line) {
  flushPending();
  const blocks = root().querySelectorAll(LINE_BLOCKS);
  if (!blocks.length) return;
  // Nested blocks can repeat a line number, but numbers never go down in page order.
  let lo = 0, hi = blocks.length - 1, idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (Number(blocks[mid].dataset.line) <= line) { idx = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const before = idx >= 0 ? { el: blocks[idx], line: Number(blocks[idx].dataset.line) } : null;
  const after = idx + 1 < blocks.length ? { el: blocks[idx + 1], line: Number(blocks[idx + 1].dataset.line) } : null;
  const top = (el) => el.getBoundingClientRect().top + window.scrollY;
  let y;
  if (!before) y = 0;
  else if (!after) y = top(before.el);
  else {
    const t0 = top(before.el), t1 = top(after.el);
    y = t0 + (t1 - t0) * ((line - before.line) / Math.max(1, after.line - before.line));
  }
  window.scrollTo({ top: Math.max(0, y - 12), behavior: 'auto' });
}

// Local images become data URLs so the exported page still shows them anywhere.
async function inlineLocalImages(scope) {
  const local = [...scope.querySelectorAll('img[src], video[poster]')].filter((el) => {
    const src = el.getAttribute(el.tagName === 'IMG' ? 'src' : 'poster') || '';
    return src.startsWith(fileBase) || src.startsWith('lm-doc:');
  });
  await Promise.all(local.map(async (el) => {
    const attr = el.tagName === 'IMG' ? 'src' : 'poster';
    try {
      const res = await fetch(el.getAttribute(attr));
      if (!res.ok) return;
      const blob = await res.blob();
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      el.setAttribute(attr, data);
    } catch (_) { /* keep the original address */ }
  }));
}

async function exportHTML(title) {
  flushPending();
  const clone = root().cloneNode(true);
  clone.querySelectorAll('.code-copy, .heading-anchor').forEach((n) => n.remove());
  clone.querySelectorAll('.task-box').forEach((n) => n.setAttribute('disabled', ''));
  await inlineLocalImages(clone);
  const needsMath = !!clone.querySelector('.katex');
  return '<!DOCTYPE html>\n' +
    `<html lang="en" data-theme="${state.theme}" data-width="${state.width}" data-font="${state.font}">\n<head>\n` +
    '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    `<meta name="generator" content="Leafmark">\n<title>${esc(title || 'Document')}</title>\n` +
    `<style>\n${appCSS}\n:root{--font-size:${state.fontSize}px}\n${needsMath ? katexCSS : ''}\n</style>\n</head>\n` +
    `<body class="exported"><main id="content" class="markdown-body">\n${clone.innerHTML}\n</main></body>\n</html>\n`;
}

window.Leafmark = { render, setOptions, scrollToLine, exportHTML, flush: flushPending };

// ---------------------------------------------------------------------------
// Events -> native
// ---------------------------------------------------------------------------

function post(message) {
  try {
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.leafmark) {
      window.webkit.messageHandlers.leafmark.postMessage(message); // Mac app
    } else if (window.parent !== window) {
      window.parent.postMessage({ leafmarkPreview: true, ...message }, '*'); // Windows app (preview in a frame)
    }
  } catch (_) { /* running outside the app (tests / exported page) */ }
}

document.addEventListener('click', (e) => {
  const copy = e.target.closest('.code-copy');
  if (copy) {
    const code = copy.closest('.code-block').querySelector('code');
    post({ type: 'copy', text: code.textContent });
    copy.textContent = 'Copied';
    copy.classList.add('done');
    setTimeout(() => { copy.textContent = 'Copy'; copy.classList.remove('done'); }, 1400);
    return;
  }
  const a = e.target.closest('a[href]');
  if (!a) return;
  const href = a.getAttribute('href');
  e.preventDefault();
  if (href.startsWith('#')) {
    const id = decodeURIComponent(href.slice(1));
    const target = document.getElementById(id) || document.getElementById(id.toLowerCase());
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      target.classList.add('flash');
      setTimeout(() => target.classList.remove('flash'), 1200);
    }
    return;
  }
  post({ type: 'openLink', href });
});

// Report the source line at the top of the view (drives the outline highlight).
let scrollReport = null;
function topSourceLine() {
  // Blocks are in page order, so a binary search finds the last one above the top edge.
  const blocks = root().querySelectorAll(LINE_BLOCKS);
  let lo = 0, hi = blocks.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (blocks[mid].getBoundingClientRect().top <= 60) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found < 0 ? 0 : Number(blocks[found].dataset.line);
}
window.addEventListener('scroll', () => {
  if (scrollReport) return;
  scrollReport = setTimeout(() => {
    scrollReport = null;
    post({ type: 'scrolled', line: window.scrollY < 4 ? 0 : topSourceLine() });
  }, 120);
}, { passive: true });

document.addEventListener('change', (e) => {
  const box = e.target.closest('.task-box');
  if (!box) return;
  post({ type: 'toggleTask', line: Number(box.dataset.taskLine), checked: box.checked });
});

// Styles live in the bundle so exported HTML can reuse them.
function injectStyles() {
  for (const css of [appCSS, katexCSS]) {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { injectStyles(); post({ type: 'ready' }); });
} else {
  injectStyles();
  post({ type: 'ready' });
}
