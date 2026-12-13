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

function highlight(code, lang) {
  if (lang && hljs.getLanguage(lang)) {
    try { return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value; } catch (_) { /* plain */ }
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
  for (const block of root.querySelectorAll('.mermaid-block')) {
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

function render(source, opts) {
  applyOptions(opts);
  const generation = ++renderGeneration;
  lastSource = source;
  const env = {};
  let html;
  try {
    html = md.render(source, env);
  } catch (e) {
    html = `<pre class="render-error">${esc(String(e && e.stack || e))}</pre>`;
  }
  const clean = DOMPurify.sanitize(html, PURIFY);
  const el = root();
  el.innerHTML = clean;
  fillCachedDiagrams(el);
  renderDiagrams(el, generation);
  document.body.classList.toggle('empty', !source.trim());
  return { headings: env.headings || [] };
}

// Returns a promise that settles once themed diagrams are redrawn (used before printing).
function setOptions(opts) {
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
  const blocks = [...root().querySelectorAll('[data-line]')];
  if (!blocks.length) return;
  let before = null, after = null;
  for (const b of blocks) {
    const l = Number(b.dataset.line);
    if (l <= line) before = { el: b, line: l };
    else { after = { el: b, line: l }; break; }
  }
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

window.Leafmark = { render, setOptions, scrollToLine, exportHTML };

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
  let line = 0;
  for (const b of root().querySelectorAll('[data-line]')) {
    if (b.getBoundingClientRect().top > 60) break;
    line = Number(b.dataset.line);
  }
  return line;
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
