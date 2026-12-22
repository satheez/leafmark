// Leafmark for Windows — the interface. Talks to Leafmark.exe through window.chrome.webview,
// and to the preview (../renderer, shared with the Mac app) in the #preview frame.
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const icon = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-' + name);
  svg.appendChild(use);
  return svg;
};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const debounce = (fn, ms) => {
  let t;
  const run = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  run.cancel = () => clearTimeout(t);
  return run;
};
const SCREENSHOTS = location.search.includes('screenshots');

// ---------------------------------------------------------------------------
// Host (Leafmark.exe)
// ---------------------------------------------------------------------------

const host = (() => {
  const view = window.chrome && window.chrome.webview;
  let seq = 0;
  const waiting = new Map();
  const listeners = [];
  if (view) {
    view.addEventListener('message', (e) => {
      const m = e.data;
      if (m && m.reply) {
        const w = waiting.get(m.reply);
        if (!w) return;
        waiting.delete(m.reply);
        if (m.ok) w.resolve(m.result); else w.reject(new Error(m.error || 'Failed'));
      } else if (m && m.event) {
        listeners.forEach((f) => f(m));
      }
    });
  }
  return {
    call(cmd, args = {}) {
      if (!view) return Promise.reject(new Error('Leafmark.exe is not running'));
      const id = ++seq;
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        view.postMessage({ id, cmd, args });
      });
    },
    on(fn) { listeners.push(fn); },
    drop(files) {
      if (view && view.postMessageWithAdditionalObjects) view.postMessageWithAdditionalObjects('drop', files);
    },
  };
})();

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const DEFAULTS = {
  appearance: 'system',     // system | light | dark
  openMode: 'preview',      // preview | split | editor
  openInTabs: true,
  draftsEnabled: true,
  editorFontSize: 14,
  editorWrap: true,
  editorSpellCheck: false,
  previewFontSize: 16,
  previewWidth: 'comfortable',
  previewFont: 'system',
  previewOnLeft: false,
  syncScroll: true,
  splitFraction: 0.5,
  sidebarVisible: true,
  sidebarTab: 'files',
};
const SIZE = { min: 10, max: 28 };
let settings = { ...DEFAULTS };
const saveSettings = debounce(() => {
  if (!SCREENSHOTS) host.call('saveSettings', { settings }).catch(() => {});
}, 300);

function setSetting(key, value) {
  settings[key] = value;
  applySettings();
  saveSettings();
}

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const theme = () => (settings.appearance === 'system' ? (darkQuery.matches ? 'dark' : 'light') : settings.appearance);
darkQuery.addEventListener('change', () => applySettings());

let lastTheme = null;
function applySettings() {
  const root = document.documentElement;
  const t = theme();
  root.dataset.theme = t;
  if (t !== lastTheme) {
    lastTheme = t;
    host.call('theme', { dark: t === 'dark' }).catch(() => {});
  }
  root.style.setProperty('--editor-size', settings.editorFontSize + 'px');
  root.style.setProperty('--split', (settings.splitFraction * 100).toFixed(2) + '%');
  app.classList.toggle('nowrap', !settings.editorWrap);
  app.classList.toggle('preview-left', settings.previewOnLeft);
  app.classList.toggle('no-sidebar', !settings.sidebarVisible);
  $('#btnSidebar').classList.toggle('on', settings.sidebarVisible);
  for (const doc of docs) doc.ta.spellcheck = settings.editorSpellCheck;
  for (const b of $('#sideSwitch').children) b.classList.toggle('on', b.dataset.tab === settings.sidebarTab);
  $('#filesPane').hidden = settings.sidebarTab !== 'files';
  $('#outlinePane').hidden = settings.sidebarTab !== 'outline';
  const pct = Math.round((settings.previewFontSize / DEFAULTS.previewFontSize) * 100);
  $('#btnZoomReset').textContent = pct + '%';
  $('#btnSmaller').disabled = settings.previewFontSize <= SIZE.min;
  $('#btnBigger').disabled = settings.previewFontSize >= SIZE.max;
  if (previewReady) preview().setOptions(previewOptions());
  renderSidebar();
}

// ---------------------------------------------------------------------------
// Documents and tabs
// ---------------------------------------------------------------------------

const app = $('#app');
const workspace = $('#workspace');
const editorPane = $('#editorPane');
const tabbar = $('#tabbar');
let docs = [];
let active = null;
let nextId = 1;
let drafts = [];
let recents = [];
let version = '';
let draftsFolder = '';

const samePath = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

function openDoc(info, { background = false } = {}) {
  const existing = docs.find((d) => samePath(d.path, info.path));
  if (existing) {
    if (!background) activate(existing);
    return existing;
  }
  const empty = !info.text;
  const doc = {
    id: nextId++,
    path: info.path || null,
    name: info.name || 'Untitled',
    isDraft: !!info.isDraft,
    saved: info.text || '',
    mode: empty && settings.openMode === 'preview' ? 'split' : settings.openMode,
    previewLine: 0,
  };
  makeEditor(doc, info.text || '');
  docs.push(doc);
  if (!background || !active) activate(doc);
  else renderTabs();
  saveSession();
  return doc;
}

function activate(doc) {
  if (!doc) return;
  if (active && active !== doc) active.editor.hidden = true;
  active = doc;
  doc.editor.hidden = false;
  $('#emptyState').hidden = true;
  setMode(doc.mode, { focus: true });
  renderTabs();
  updateTitle();
  updateStatus();
  renderPreview(doc, true);
  renderSidebar();
  saveSession();
}

function renderTabs() {
  tabbar.textContent = '';
  for (const doc of docs) {
    const tab = el('div', 'tab' + (doc === active ? ' active' : ''));
    tab.title = doc.path || doc.name;
    tab.append(el('span', 'tab-label', doc.name));
    if (!doc.path && doc.ta.value) tab.append(el('span', 'dot'));
    const close = el('button', 'icon-btn tab-close');
    close.title = 'Close (Ctrl+W)';
    close.append(icon('close'));
    close.addEventListener('click', (e) => { e.stopPropagation(); closeDoc(doc); });
    tab.append(close);
    tab.addEventListener('mousedown', (e) => { if (e.button === 0) activate(doc); });
    tab.addEventListener('auxclick', (e) => { if (e.button === 1) closeDoc(doc); });
    tabbar.append(tab);
  }
  const add = el('button', 'icon-btn tab-new');
  add.title = 'New draft (Ctrl+N)';
  add.append(icon('plus'));
  add.addEventListener('click', newDocument);
  tabbar.append(add);
  tabbar.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function updateTitle() {
  const name = active ? active.name : 'Leafmark';
  $('#docTitle').textContent = name;
  $('#docSubtitle').textContent = active ? (active.isDraft ? 'Draft' : active.path ? shortFolder(active.path) : 'Not saved') : '';
  host.call('setTitle', { title: active ? `${name} – Leafmark` : 'Leafmark' }).catch(() => {});
}

function shortFolder(path) {
  const parts = path.split(/[\\/]/);
  parts.pop();
  return parts.slice(-2).join('\\');
}

async function newDocument() {
  if (settings.draftsEnabled) {
    try {
      openDoc(await host.call('newDraft'));
      refreshDrafts();
      return;
    } catch (_) { /* fall back to an untitled document */ }
  }
  openDoc({ path: null, name: 'Untitled', text: '' });
}

async function openDialog() {
  try {
    const list = await host.call('openDialog');
    list.forEach((d, i) => openDoc(d, { background: i < list.length - 1 }));
    refreshRecents();
  } catch (e) { toast(e.message); }
}

async function openPath(path) {
  const existing = docs.find((d) => samePath(d.path, path));
  if (existing) return activate(existing);
  try {
    openDoc(await host.call('read', { path }));
    refreshRecents();
  } catch (_) { toast('That file could not be opened.'); }
}

async function closeDoc(doc) {
  if (!doc.path && doc.ta.value.trim()) {
    const answer = await confirmDialog(`Save changes to “${doc.name}”?`, 'Your changes will be lost if you don’t save them.',
      [{ label: 'Save…', value: 'save', primary: true }, { label: 'Don’t save', value: 'discard' }, { label: 'Cancel', value: 'cancel' }]);
    if (answer === 'cancel' || !answer) return false;
    if (answer === 'save' && !(await saveAs(doc))) return false;
  }
  await save(doc);
  if (doc.isDraft && !doc.ta.value.trim()) host.call('discardIfEmpty', { path: doc.path }).catch(() => {});
  removeTab(doc);
  refreshDrafts();
  return true;
}

/** Takes a document out of the window without saving or asking. */
function removeTab(doc) {
  doc.saveSoon.cancel();
  doc.nameSoon.cancel();
  doc.renderSoon.cancel();
  const index = docs.indexOf(doc);
  if (index < 0) return;
  docs.splice(index, 1);
  doc.editor.remove();
  if (active === doc) {
    active = null;
    const next = docs[Math.min(index, docs.length - 1)];
    if (next) activate(next);
    else showEmpty();
  } else {
    renderTabs();
  }
  saveSession();
}

function showEmpty() {
  active = null;
  $('#emptyState').hidden = false;
  findbar.hidden = true;
  updatePlaceholder();
  renderTabs();
  updateTitle();
  updateStatus();
  renderSidebar();
}

const saveSession = debounce(() => {
  if (SCREENSHOTS) return;
  const paths = docs.filter((d) => d.path).map((d) => d.path);
  const activeIndex = Math.max(0, docs.filter((d) => d.path).indexOf(active));
  host.call('saveSession', { paths, active: activeIndex }).catch(() => {});
}, 400);

// ---------------------------------------------------------------------------
// Saving: every document saves itself shortly after typing stops.
// ---------------------------------------------------------------------------

async function save(doc) {
  if (!doc.path) return;
  const text = doc.ta.value;
  if (text === doc.saved) return;
  doc.saving = true;
  updateStatus();
  try {
    await host.call('save', { path: doc.path, text });
    doc.saved = text;
    doc.failed = false;
  } catch (_) {
    doc.failed = true;
  }
  doc.saving = false;
  updateStatus();
  if (doc.isDraft) refreshDrafts();
}

async function saveAs(doc = active) {
  if (!doc) return false;
  try {
    const info = await host.call('saveAs', { path: doc.path || '', name: doc.name, text: doc.ta.value });
    if (!info) return false;
    doc.path = info.path;
    doc.name = info.name;
    doc.isDraft = info.isDraft;
    doc.saved = doc.ta.value;
    renderTabs();
    updateTitle();
    updateStatus();
    refreshDrafts();
    refreshRecents();
    saveSession();
    renderPreview(doc);
    return true;
  } catch (e) {
    toast(e.message);
    return false;
  }
}

async function autoName(doc) {
  if (!doc.isDraft || !doc.path) return;
  await save(doc);
  try {
    const renamed = await host.call('autoName', { path: doc.path, text: doc.ta.value });
    if (!renamed) return;
    doc.path = renamed.path;
    doc.name = renamed.name;
    renderTabs();
    updateTitle();
    refreshDrafts();
    saveSession();
  } catch (_) { /* keep the old name */ }
}

// ---------------------------------------------------------------------------
// Editor: a plain text area over a coloured copy of the text, line by line.
// ---------------------------------------------------------------------------

function makeEditor(doc, text) {
  const wrap = el('div', 'editor');
  const hl = el('div', 'ed-hl');
  hl.setAttribute('aria-hidden', 'true');
  const ta = el('textarea', 'ed-input');
  ta.spellcheck = settings.editorSpellCheck;
  ta.setAttribute('autocapitalize', 'off');
  ta.setAttribute('autocomplete', 'off');
  ta.setAttribute('aria-label', 'Markdown text');
  ta.value = text;
  wrap.append(hl, ta);
  wrap.hidden = true;
  editorPane.append(wrap);
  Object.assign(doc, { editor: wrap, ta, hl });

  ta.addEventListener('input', () => onInput(doc));
  ta.addEventListener('scroll', () => onEditorScroll(doc));
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      document.execCommand('insertText', false, '\t');
    }
  });
  ta.addEventListener('focus', () => { lastFocus = 'editor'; });
  highlight(doc);

  doc.renderSoon = debounce(() => { if (doc === active) renderPreview(doc); }, 70);
  doc.saveSoon = debounce(() => save(doc), 600);
  doc.nameSoon = debounce(() => autoName(doc), 1500);
}

function onInput(doc) {
  doc.findMark = null;
  scheduleHighlight(doc);
  doc.renderSoon();
  if (doc.path) doc.saveSoon();
  if (doc.isDraft) doc.nameSoon();
  statusSoon();
  outlineSoon();
  updatePlaceholder();
  if (!doc.path) renderTabs();
}

let highlightQueued = new Set();
function scheduleHighlight(doc) {
  if (!highlightQueued.size) requestAnimationFrame(() => {
    for (const d of highlightQueued) highlight(d);
    highlightQueued = new Set();
  });
  highlightQueued.add(doc);
}

function highlight(doc) {
  doc.hl.innerHTML = highlightHTML(doc.ta.value, doc.findMark);
  doc.hl.scrollTop = doc.ta.scrollTop;
  doc.hl.scrollLeft = doc.ta.scrollLeft;
}

const INLINE = /(`+)[^`]*?\1|\*\*(?=\S)[^*]+?\*\*|__(?=\S)[^_]+?__|(?<![\w*])\*(?=\S)[^*]+?(?<=\S)\*(?![\w*])|(?<![\w_])_(?=\S)[^_]+?(?<=\S)_(?![\w_])|~~(?=\S)[^~]+?~~|==(?=\S)[^=]+?==|!?\[[^\]\n]*\]\([^)\n]*\)|\[\[[^\]\n]+\]\]|<\/?[A-Za-z][^<>]*>|\$(?=\S)[^$]+?(?<=\S)\$|\[\^[^\]\s]+\]|https?:\/\/[^\s<>()]+/g;

function inlineHTML(s) {
  let out = '';
  let last = 0;
  INLINE.lastIndex = 0;
  let m;
  while ((m = INLINE.exec(s))) {
    out += esc(s.slice(last, m.index));
    const t = m[0];
    let cls;
    if (t[0] === '`' || t[0] === '$') cls = 'code';
    else if (t.startsWith('**') || t.startsWith('__')) cls = 'b';
    else if (t[0] === '*' || t[0] === '_') cls = 'i';
    else if (t.startsWith('~~')) cls = 's';
    else if (t.startsWith('==')) cls = 'mark';
    else if (t.startsWith('[^')) cls = 'mk';
    else if (t[0] === '<') cls = 'tag';
    else if (t.startsWith('http')) cls = 'lk';
    else if (t.startsWith('[[')) cls = 'lk';
    if (cls) {
      out += `<span class="${cls}">${esc(t)}</span>`;
    } else {
      const link = /^(!?\[)([^\]]*)(\]\()([^)]*)(\))$/.exec(t);
      out += link
        ? `<span class="lk">${esc(link[1] + link[2] + link[3])}</span><span class="url">${esc(link[4])}</span><span class="lk">)</span>`
        : esc(t);
    }
    last = m.index + t.length;
  }
  return out + esc(s.slice(last));
}

function lineHTML(line) {
  let m;
  if ((m = /^( {0,3})(#{1,6})([ \t].*|)$/.exec(line))) {
    return `<span class="h">${esc(m[1])}<span class="mk">${m[2]}</span>${inlineHTML(m[3])}</span>`;
  }
  if (/^ {0,3}(=+|-+|\*{3,}|_{3,})[ \t]*$/.test(line)) return `<span class="rule">${esc(line)}</span>`;
  if ((m = /^( {0,3}(?:>[ \t]?)+)(.*)$/.exec(line))) {
    return `<span class="q"><span class="mk">${esc(m[1])}</span>${inlineHTML(m[2])}</span>`;
  }
  if ((m = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t])?(.*)$/.exec(line))) {
    return `${esc(m[1])}<span class="mk">${esc(m[2])}</span>${m[3]}${m[4] ? `<span class="mk">${esc(m[4])}</span>` : ''}${inlineHTML(m[5])}`;
  }
  return inlineHTML(line);
}

function highlightHTML(text, mark) {
  const lines = text.split('\n');
  const parts = new Array(lines.length);
  let fence = null;
  let frontMatter = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    let cls = '';
    let inner;
    if (i === 0 && t === '---') { frontMatter = true; cls = ' fm'; inner = esc(line); }
    else if (frontMatter) { cls = ' fm'; inner = esc(line); if (t === '---' || t === '...') frontMatter = false; }
    else if (fence) {
      cls = ' code';
      inner = esc(line);
      const run = t.length - t.replace(new RegExp('^\\' + fence.ch + '+'), '').length;
      if (run >= fence.n && run === t.length) fence = null;
    } else if (/^(`{3,}|~{3,})/.test(t)) {
      const ch = t[0];
      fence = { ch, n: t.length - t.replace(new RegExp('^\\' + ch + '+'), '').length };
      cls = ' code';
      inner = esc(line);
    } else if (t === '$$') { fence = { ch: '$', n: 2 }; cls = ' code'; inner = esc(line); }
    else inner = lineHTML(line);
    if (mark && mark.line === i) {
      // The current find match (plain colours on this one line).
      inner = esc(line.slice(0, mark.col)) + `<span class="found">${esc(line.slice(mark.col, mark.col + mark.len))}</span>` + esc(line.slice(mark.col + mark.len));
    }
    parts[i] = `<div class="l${cls}">${inner || '<br>'}</div>`;
  }
  return parts.join('');
}

/** 0-based source line at the top of the editor. */
function editorTopLine(doc) {
  const lines = doc.hl.children;
  const top = doc.ta.scrollTop + 4;
  let lo = 0;
  let hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid].offsetTop <= top) lo = mid; else hi = mid - 1;
  }
  return lo;
}

function revealLine(doc, line) {
  const lines = doc.hl.children;
  const target = lines[Math.min(line, lines.length - 1)];
  if (!target) return;
  doc.ta.scrollTop = Math.max(0, target.offsetTop - 18);
  const index = doc.ta.value.split('\n').slice(0, line).reduce((n, l) => n + l.length + 1, 0);
  doc.ta.setSelectionRange(index, index);
}

let lastSyncedLine = -1;
function onEditorScroll(doc) {
  doc.hl.scrollTop = doc.ta.scrollTop;
  doc.hl.scrollLeft = doc.ta.scrollLeft;
  if (doc !== active) return;
  const line = editorTopLine(doc);
  if (line === lastSyncedLine) return;
  lastSyncedLine = line;
  if (doc.mode === 'split' && settings.syncScroll && previewReady) preview().scrollToLine(line);
  if (doc.mode === 'editor') setOutlineLine(line);
}

function updatePlaceholder() {
  $('#placeholder').hidden = !active || !!active.ta.value || active.mode === 'preview';
}

// ---------------------------------------------------------------------------
// Preview (the shared renderer in a frame)
// ---------------------------------------------------------------------------

const frame = $('#preview');
let previewReady = false;
const preview = () => frame.contentWindow.Leafmark;

function docBase(path) {
  const dir = path.replace(/\\/g, '/').replace(/\/[^/]*$/, '');
  return 'https://doc.leafmark.example/' + dir.split('/').map(encodeURIComponent).join('/') + '/';
}

function previewOptions(doc = active) {
  return {
    theme: theme(),
    fontSize: settings.previewFontSize,
    width: settings.previewWidth,
    font: settings.previewFont,
    baseURL: doc && doc.path ? docBase(doc.path) : '',
    fileBase: 'https://doc.leafmark.example',
  };
}

function renderPreview(doc = active, restoreScroll = false) {
  if (!previewReady || !doc || doc !== active) return;
  preview().render(doc.ta.value, previewOptions(doc));
  if (restoreScroll) preview().scrollToLine(doc.previewLine || 0);
}

frame.addEventListener('load', () => {
  if (!previewReady && frame.contentWindow.Leafmark) window.postMessage({ leafmarkPreview: true, type: 'ready', self: true }, '*');
});

window.addEventListener('message', (e) => {
  if (e.data && e.data.self && e.data.leafmarkPreview && e.source === window) {
    if (!previewReady) { previewReady = true; hookFrame(); preview().setOptions(previewOptions()); renderPreview(active, true); }
    return;
  }
  if (e.source !== frame.contentWindow || !e.data || !e.data.leafmarkPreview) return;
  const m = e.data;
  switch (m.type) {
    case 'ready':
      if (previewReady) { hookFrame(); break; }
      previewReady = true;
      hookFrame();
      preview().setOptions(previewOptions());
      renderPreview(active, true);
      break;
    case 'scrolled':
      if (active) {
        active.previewLine = m.line;
        if (active.mode !== 'editor') setOutlineLine(m.line);
      }
      break;
    case 'openLink':
      followLink(m.href);
      break;
    case 'copy':
      host.call('copy', { text: m.text }).catch(() => navigator.clipboard?.writeText(m.text));
      break;
    case 'toggleTask':
      toggleTask(m.line, m.checked);
      break;
  }
});

async function followLink(href) {
  try {
    const r = await host.call('link', { href, from: active && active.path ? active.path : '' });
    if (r.kind === 'doc') { openDoc(r.doc); refreshRecents(); }
    else if (r.kind === 'missing') toast('That file couldn’t be found.');
  } catch (_) { /* ignore */ }
}

/** Ticks "- [ ]" in the text when its checkbox is clicked in the preview (undoable when the editor is visible). */
function toggleTask(line, checked) {
  const doc = active;
  if (!doc) return;
  const lines = doc.ta.value.split('\n');
  const m = /^([\s>]*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/.exec(lines[line] || '');
  if (!m) return;
  const index = lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0) + m[1].length;
  const mark = checked ? 'x' : ' ';
  if (doc.mode !== 'preview') {
    const { selectionStart, selectionEnd } = doc.ta;
    doc.ta.focus({ preventScroll: true });
    doc.ta.setSelectionRange(index, index + 1);
    document.execCommand('insertText', false, mark);
    doc.ta.setSelectionRange(selectionStart, selectionEnd);
  } else {
    doc.ta.setRangeText(mark, index, index + 1, 'preserve');
    onInput(doc);
  }
}

/** Keys and dropped files inside the preview frame behave as in the rest of the window. */
function hookFrame() {
  const d = frame.contentDocument;
  if (!d || d.leafmarkHooked) return;
  d.leafmarkHooked = true;
  d.addEventListener('keydown', onKey, true);
  d.addEventListener('mousedown', () => { lastFocus = 'preview'; closePopovers(); }, true);
  d.addEventListener('dragenter', onDragEnter, true);
  d.addEventListener('dragover', onDragOver, true);
  d.addEventListener('drop', onDrop, true);
}

// ---------------------------------------------------------------------------
// Modes and layout
// ---------------------------------------------------------------------------

function setMode(mode, { focus = false } = {}) {
  if (!active) return;
  const previous = active.mode;
  active.mode = mode;
  workspace.classList.remove('mode-preview', 'mode-split', 'mode-editor');
  workspace.classList.add('mode-' + mode);
  for (const b of $('#modeGroup').children) b.classList.toggle('on', b.dataset.mode === mode);
  $('#btnSwap').hidden = mode !== 'split';
  updatePlaceholder();
  if (previous === 'editor' && mode !== 'editor') renderPreview(active);
  if (focus) {
    if (mode === 'preview') frame.focus();
    else active.ta.focus({ preventScroll: true });
  }
}

$('#modeGroup').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mode]');
  if (b) setMode(b.dataset.mode, { focus: true });
});
$('#btnSwap').addEventListener('click', () => setSetting('previewOnLeft', !settings.previewOnLeft));
$('#btnSidebar').addEventListener('click', () => setSetting('sidebarVisible', !settings.sidebarVisible));
$('#btnSmaller').addEventListener('click', () => zoom(-1));
$('#btnBigger').addEventListener('click', () => zoom(1));
$('#btnZoomReset').addEventListener('click', () => zoom(0));

function zoom(step) {
  if (step === 0) {
    settings.previewFontSize = DEFAULTS.previewFontSize;
    settings.editorFontSize = DEFAULTS.editorFontSize;
  } else {
    const clamp = (v) => Math.min(SIZE.max, Math.max(SIZE.min, v));
    settings.previewFontSize = clamp(settings.previewFontSize + step);
    settings.editorFontSize = clamp(settings.editorFontSize + step);
  }
  applySettings();
  saveSettings();
}

// Divider between editor and preview
const divider = $('#divider');
divider.addEventListener('pointerdown', (e) => {
  divider.setPointerCapture(e.pointerId);
  divider.classList.add('dragging');
  workspace.classList.add('dragging');
});
divider.addEventListener('pointermove', (e) => {
  if (!divider.hasPointerCapture(e.pointerId)) return;
  const r = workspace.getBoundingClientRect();
  const editorWidth = settings.previewOnLeft ? r.right - e.clientX : e.clientX - r.left;
  settings.splitFraction = Math.min(0.85, Math.max(0.15, editorWidth / r.width));
  document.documentElement.style.setProperty('--split', (settings.splitFraction * 100).toFixed(2) + '%');
});
divider.addEventListener('pointerup', (e) => {
  divider.releasePointerCapture(e.pointerId);
  divider.classList.remove('dragging');
  workspace.classList.remove('dragging');
  saveSettings();
});
divider.addEventListener('dblclick', () => setSetting('splitFraction', 0.5));

// ---------------------------------------------------------------------------
// Sidebar: Files (drafts and recent) and Outline
// ---------------------------------------------------------------------------

$('#sideSwitch').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (b) setSetting('sidebarTab', b.dataset.tab);
});

const refreshDrafts = debounce(async () => {
  try { drafts = await host.call('drafts'); } catch (_) { return; }
  renderSidebar();
}, 250);

async function refreshRecents() {
  try { recents = await host.call('recents'); } catch (_) { return; }
  renderSidebar();
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function ago(date) {
  const s = (new Date(date) - Date.now()) / 1000;
  const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, size] of units) if (Math.abs(s) >= size) return relative.format(Math.round(s / size), unit);
  return 'just now';
}

function renderSidebar() {
  if (!settings.sidebarVisible) return;
  if (settings.sidebarTab === 'files') renderFiles();
  else renderOutline();
}

function renderFiles() {
  const pane = $('#filesPane');
  pane.textContent = '';
  const head = el('div', 'side-head', 'Drafts');
  const add = el('button', 'icon-btn');
  add.title = 'New draft (Ctrl+N)';
  add.append(icon('plus'));
  add.addEventListener('click', newDocument);
  head.append(add);
  pane.append(head);

  const current = active && active.path;
  const visible = drafts.filter((d) => !d.isEmpty || samePath(d.path, current));
  if (!visible.length) pane.append(el('div', 'side-empty', 'No drafts yet. Press Ctrl+N to start one.'));
  for (const d of visible) {
    const isCurrent = samePath(d.path, current);
    const row = el('div', 'row' + (isCurrent ? ' current' : ''));
    row.append(icon(d.isEmpty ? 'doc' : 'doctext'));
    const text = el('div', 'row-text');
    const title = el('div', 'row-title' + (d.isEmpty ? ' empty' : ''), d.title);
    const meta = el('div', 'row-meta', ago(d.modified) + (d.snippet ? ' · ' + d.snippet : ''));
    text.append(title, meta);
    const del = el('button', 'icon-btn row-del');
    del.title = 'Delete draft';
    del.append(icon('trash'));
    del.addEventListener('click', (e) => { e.stopPropagation(); deleteDraft(d); });
    row.append(text, del);
    row.title = d.title;
    row.addEventListener('click', () => openPath(d.path));
    pane.append(row);
  }

  if (recents.length) {
    const rh = el('div', 'side-head', 'Recent');
    pane.append(rh);
    for (const path of recents.slice(0, 10)) {
      const row = el('div', 'row' + (samePath(path, current) ? ' current' : ''));
      row.append(icon('doctext'));
      const parts = path.split(/[\\/]/);
      const text = el('div', 'row-text');
      text.append(el('div', 'row-title', parts[parts.length - 1].replace(/\.[^.]+$/, '')), el('div', 'row-meta', parts.slice(-3, -1).join('\\')));
      row.append(text);
      row.title = path;
      row.addEventListener('click', () => openPath(path));
      pane.append(row);
    }
  }
}

async function deleteDraft(d) {
  const answer = await confirmDialog(`Delete “${d.title}”?`, 'The draft will be moved to the Recycle Bin.',
    [{ label: 'Move to Recycle Bin', value: 'delete', danger: true }, { label: 'Cancel', value: 'cancel' }]);
  if (answer !== 'delete') return;
  const open = docs.find((doc) => samePath(doc.path, d.path));
  if (open) removeTab(open);
  try { await host.call('deleteDraft', { path: d.path }); } catch (e) { toast(e.message); }
  refreshDrafts();
}

// Outline: headings of the current document
function parseOutline(text) {
  const items = [];
  let fence = null;
  let frontMatter = false;
  let previous = null;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    const indent = raw.length - raw.trimStart().length;
    if (i === 0 && t === '---') { frontMatter = true; continue; }
    if (frontMatter) { if (t === '---' || t === '...') frontMatter = false; continue; }
    if (fence) {
      const run = t.length - t.replace(new RegExp('^\\' + fence.ch + '+'), '').length;
      if (run >= fence.n && run === t.length) fence = null;
      continue;
    }
    if (/^(`{3,}|~{3,})/.test(t)) {
      fence = { ch: t[0], n: t.length - t.replace(new RegExp('^\\' + t[0] + '+'), '').length };
      previous = null;
      continue;
    }
    if (indent >= 4) { previous = null; continue; }
    const atx = /^(#{1,6})(?:[ \t]+(.*?))?[ \t#]*$/.exec(t);
    if (atx) {
      const title = cleanTitle(atx[2] || '');
      if (title) items.push({ line: i, level: atx[1].length, title });
      previous = null;
      continue;
    }
    if (previous && t && (/^=+$/.test(t) || /^-+$/.test(t))) {
      const title = cleanTitle(previous.text);
      if (title) items.push({ line: previous.line, level: t[0] === '=' ? 1 : 2, title });
      previous = null;
      continue;
    }
    const listOrQuote = /^(>|[-*+] |\d+[.)] )/.test(t);
    previous = !t || listOrQuote ? null : { line: i, text: t };
  }
  return items;
}

function cleanTitle(s) {
  return s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`|~~|==/g, '').trim();
}

let outlineLine = 0;
function setOutlineLine(line) {
  outlineLine = line;
  if (settings.sidebarVisible && settings.sidebarTab === 'outline') markActiveHeading();
}

function renderOutline() {
  const pane = $('#outlinePane');
  pane.textContent = '';
  const items = active ? parseOutline(active.ta.value) : [];
  if (!items.length) {
    const empty = el('div', 'outline-empty');
    empty.append(icon('outline'), el('div', '', 'No headings yet'), el('small', '', 'Lines starting with # appear here.'));
    pane.append(empty);
    return;
  }
  const min = Math.min(...items.map((i) => i.level));
  for (const item of items) {
    const row = el('div', 'outline-item' + (item.level === min ? ' top' : '') + (item.level > min + 1 ? ' deep' : ''));
    row.style.paddingLeft = 8 + (item.level - min) * 12 + 'px';
    row.dataset.line = item.line;
    row.title = item.title;
    row.append(el('i', 'bar'), el('span', '', item.title));
    row.addEventListener('click', () => jumpTo(item.line));
    pane.append(row);
  }
  markActiveHeading();
}

function markActiveHeading() {
  const rows = [...$('#outlinePane').querySelectorAll('.outline-item')];
  let current = rows[0];
  for (const r of rows) if (Number(r.dataset.line) <= outlineLine) current = r;
  for (const r of rows) r.classList.toggle('active', r === current);
  current?.scrollIntoView({ block: 'nearest' });
}

const outlineSoon = debounce(() => { if (settings.sidebarTab === 'outline') renderOutline(); }, 250);

function jumpTo(line) {
  if (!active) return;
  setOutlineLine(line);
  revealLine(active, line);
  if (previewReady) preview().scrollToLine(line);
  lastSyncedLine = line;
}

// ---------------------------------------------------------------------------
// Status bar
// ---------------------------------------------------------------------------

function countWords(text) {
  const m = text.match(/\S+/g);
  return m ? m.length : 0;
}

function updateStatus() {
  const save = $('#stSave');
  save.textContent = '';
  save.className = 'save-state';
  if (!active) {
    $('#stWords').textContent = '';
    $('#stRead').textContent = '';
    return;
  }
  const words = countWords(active.ta.value);
  $('#stWords').textContent = `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`;
  $('#stRead').textContent = `${Math.max(1, Math.ceil(words / 230))} min read`;
  if (active.failed) save.textContent = 'Couldn’t save';
  else if (active.isDraft) {
    save.classList.add('draft');
    save.append(icon('check'), document.createTextNode('Draft · Saved automatically'));
  } else if (!active.path) save.textContent = 'Not saved · Ctrl+Shift+S to save';
  else save.textContent = active.saving ? 'Saving…' : 'Saved';
}
const statusSoon = debounce(updateStatus, 150);

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------

const MENU = [
  ['New draft', 'Ctrl+N', () => newDocument()],
  ['Open…', 'Ctrl+O', () => openDialog()],
  ['Save As…', 'Ctrl+Shift+S', () => saveAs()],
  null,
  ['Export as HTML…', 'Ctrl+Shift+E', () => exportHTML()],
  ['Export as PDF…', '', () => exportPDF()],
  ['Print…', 'Ctrl+P', () => printDoc()],
  null,
  ['Settings', 'Ctrl+,', () => openSettings()],
  null,
  ['Markdown syntax showcase', '', () => openHelp('Syntax-Showcase.md')],
  ['Open-source licences', '', () => openHelp('THIRD_PARTY_NOTICES.md')],
  ['About Leafmark', '', () => openAbout()],
];
const EXPORT_MENU = [
  ['Export as HTML…', 'Ctrl+Shift+E', () => exportHTML()],
  ['Export as PDF…', '', () => exportPDF()],
  null,
  ['Print…', 'Ctrl+P', () => printDoc()],
];

function showMenu(popover, items, anchor, alignRight) {
  const open = !popover.hidden;
  closePopovers();
  if (open) return;
  popover.textContent = '';
  for (const item of items) {
    if (!item) { popover.append(el('div', 'menu-sep')); continue; }
    const [label, keys, action] = item;
    const b = el('button', 'menu-item');
    b.append(el('span', '', label));
    if (keys) b.append(el('kbd', '', keys));
    b.addEventListener('click', () => { closePopovers(); action(); });
    popover.append(b);
  }
  popover.hidden = false;
  const r = anchor.getBoundingClientRect();
  popover.style.top = r.bottom + 4 + 'px';
  if (alignRight) { popover.style.left = ''; popover.style.right = Math.max(8, innerWidth - r.right) + 'px'; }
  else { popover.style.right = ''; popover.style.left = r.left + 'px'; }
}

function closePopovers() {
  $('#menu').hidden = true;
  $('#exportMenu').hidden = true;
}

$('#btnMenu').addEventListener('click', (e) => { e.stopPropagation(); showMenu($('#menu'), MENU, $('#btnMenu'), false); });
$('#btnExport').addEventListener('click', (e) => { e.stopPropagation(); showMenu($('#exportMenu'), EXPORT_MENU, $('#btnExport'), true); });
document.addEventListener('mousedown', (e) => { if (!e.target.closest('.popover, #btnMenu, #btnExport')) closePopovers(); });
$('#emptyState').addEventListener('click', (e) => {
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (action === 'new') newDocument();
  if (action === 'open') openDialog();
});

async function openHelp(name) {
  try {
    const doc = await host.call('help', { name });
    if (doc) openDoc(doc);
  } catch (e) { toast(e.message); }
}

// ---------------------------------------------------------------------------
// Export and print (light theme on paper)
// ---------------------------------------------------------------------------

async function withLightTheme(fn) {
  const t = theme();
  preview().flush?.(); // a long document is added to the page in parts
  if (t !== 'light') await preview().setOptions({ theme: 'light' });
  try { return await fn(); }
  finally { if (t !== 'light') preview().setOptions({ theme: t }); }
}

async function exportHTML() {
  if (!active || !previewReady) return;
  renderPreview(active);
  const html = await preview().exportHTML(active.name);
  try {
    if (await host.call('exportHtml', { html, name: active.name })) toast('Exported as HTML');
  } catch (e) { toast(e.message); }
}

async function exportPDF() {
  if (!active || !previewReady) return;
  renderPreview(active);
  const html = await withLightTheme(() => preview().exportHTML(active.name));
  try {
    if (await host.call('exportPdf', { html, name: active.name })) toast('Exported as PDF');
  } catch (e) { toast(e.message); }
}

async function printDoc() {
  if (!active || !previewReady) return;
  renderPreview(active);
  workspace.classList.add('printing');
  const t = theme();
  preview().flush?.(); // a long document is added to the page in parts
  if (t !== 'light') await preview().setOptions({ theme: 'light' });
  const done = () => {
    workspace.classList.remove('printing');
    if (t !== 'light') preview().setOptions({ theme: t });
  };
  frame.contentWindow.addEventListener('afterprint', done, { once: true });
  frame.contentWindow.print();
}

// ---------------------------------------------------------------------------
// Find (Ctrl+F): in the preview, or in the editor when it has the focus
// ---------------------------------------------------------------------------

let lastFocus = 'editor';
const findbar = $('#findbar');
const findInput = $('#findInput');

function openFind() {
  findbar.hidden = false;
  const sel = lastFocus === 'editor' && active ? active.ta.value.slice(active.ta.selectionStart, active.ta.selectionEnd) : '';
  if (sel && !sel.includes('\n')) findInput.value = sel;
  findInput.focus();
  findInput.select();
}

function closeFind() {
  findbar.hidden = true;
  $('#findStatus').textContent = '';
  if (active && active.findMark) { active.findMark = null; highlight(active); }
  if (active) (lastFocus === 'editor' && active.mode !== 'preview' ? active.ta : frame).focus();
}

function find(backwards = false) {
  const q = findInput.value;
  if (!q || !active) return;
  const inEditor = active.mode === 'editor' || (active.mode === 'split' && lastFocus === 'editor');
  let found;
  if (inEditor) {
    const ta = active.ta;
    const hay = ta.value.toLowerCase();
    const needle = q.toLowerCase();
    let i = backwards ? hay.lastIndexOf(needle, Math.max(0, ta.selectionStart - 1)) : hay.indexOf(needle, ta.selectionEnd);
    if (i < 0) i = backwards ? hay.lastIndexOf(needle) : hay.indexOf(needle);
    found = i >= 0;
    if (found) {
      ta.setSelectionRange(i, i + q.length);
      const before = ta.value.slice(0, i);
      const line = before.split('\n').length - 1;
      active.findMark = { line, col: i - (before.lastIndexOf('\n') + 1), len: q.length };
      highlight(active);
      const target = active.hl.children[line];
      if (target) ta.scrollTop = Math.max(0, target.offsetTop - ta.clientHeight / 3);
    } else if (active.findMark) {
      active.findMark = null;
      highlight(active);
    }
  } else if (previewReady) {
    try { frame.contentWindow.Leafmark?.flush?.(); } catch (_) { /* preview not ready */ }
    found = frame.contentWindow.find(q, false, backwards, true, false, false, false);
  }
  $('#findStatus').textContent = found ? '' : 'No matches';
}

findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); find(e.shiftKey); }
  if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
});
findInput.addEventListener('input', () => {
  if (active && (active.mode === 'editor' || lastFocus === 'editor')) active.ta.setSelectionRange(active.ta.selectionStart, active.ta.selectionStart);
  find();
});
$('#findNext').addEventListener('click', () => find(false));
$('#findPrev').addEventListener('click', () => find(true));
$('#findClose').addEventListener('click', closeFind);
frame.addEventListener('focus', () => { lastFocus = 'preview'; });

// ---------------------------------------------------------------------------
// Keyboard
// ---------------------------------------------------------------------------

function onKey(e) {
  const ctrl = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  let handled = true;
  if (key === 'Escape') {
    if (!$('#modal').hidden) closeModal();
    else if (!$('#menu').hidden || !$('#exportMenu').hidden) closePopovers();
    else if (!findbar.hidden) closeFind();
    else handled = false;
  } else if (key === 'F3') find(e.shiftKey);
  else if (!ctrl) handled = false;
  else if (key === 'n' && !e.shiftKey) newDocument();
  else if (key === 'o') openDialog();
  else if (key === 's' && e.shiftKey) saveAs();
  else if (key === 's') { if (active) { if (active.path) { save(active); toast('Saved'); } else saveAs(); } }
  else if (key === 'w') { if (active) closeDoc(active); }
  else if (key === 'Tab') {
    if (docs.length > 1 && active) activate(docs[(docs.indexOf(active) + (e.shiftKey ? docs.length - 1 : 1)) % docs.length]);
  }
  else if (key === '1') setMode('preview', { focus: true });
  else if (key === '2') setMode('split', { focus: true });
  else if (key === '3') setMode('editor', { focus: true });
  else if (key === '=' || key === '+') zoom(1);
  else if (key === '-') zoom(-1);
  else if (key === '0') zoom(0);
  else if (key === 'f') openFind();
  else if (key === 'p') printDoc();
  else if (key === 'e' && e.shiftKey) exportHTML();
  else if (key === ',') openSettings();
  else if (key === '\\') setSetting('sidebarVisible', !settings.sidebarVisible);
  else handled = false;
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}
document.addEventListener('keydown', onKey, true);

// ---------------------------------------------------------------------------
// Dropping files on the window
// ---------------------------------------------------------------------------

const dropOverlay = $('#dropOverlay');
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
function onDragEnter(e) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dropOverlay.hidden = false;
}
function onDragOver(e) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  dropOverlay.hidden = false;
}
function onDrop(e) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.stopPropagation();
  dropOverlay.hidden = true;
  host.drop(e.dataTransfer.files);
}
document.addEventListener('dragenter', onDragEnter, true);
document.addEventListener('dragover', onDragOver, true);
document.addEventListener('drop', onDrop, true);
dropOverlay.addEventListener('dragleave', (e) => { if (e.target === dropOverlay) dropOverlay.hidden = true; });

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

const modal = $('#modal');
const modalBody = $('#modalBody');
let modalResolve = null;

function showModal(content, cls = '') {
  modalBody.className = 'modal ' + cls;
  modalBody.textContent = '';
  modalBody.append(content);
  modal.hidden = false;
  closePopovers();
}

function closeModal(value) {
  modal.hidden = true;
  modalBody.textContent = '';
  if (modalResolve) { const r = modalResolve; modalResolve = null; r(value); }
}
modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeModal(); });

function modalHead(title) {
  const head = el('div', 'modal-head', title);
  const x = el('button', 'icon-btn small');
  x.title = 'Close';
  x.append(icon('close'));
  x.addEventListener('click', () => closeModal());
  head.append(x);
  return head;
}

function confirmDialog(title, text, buttons) {
  return new Promise((resolve) => {
    const box = el('div');
    box.append(modalHead(title), el('div', 'modal-text', text));
    const actions = el('div', 'modal-actions');
    for (const b of buttons) {
      const btn = el('button', 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''), b.label);
      btn.addEventListener('click', () => closeModal(b.value));
      actions.append(btn);
    }
    box.append(actions);
    showModal(box, 'small');
    modalResolve = resolve;
    actions.querySelector('.primary, .danger')?.focus();
  });
}

function openAbout() {
  const box = el('div');
  box.append(modalHead(''));
  const about = el('div', 'about');
  const img = el('img');
  img.src = 'icon.png';
  img.width = 72;
  img.height = 72;
  img.alt = '';
  about.append(img, el('h3', '', 'Leafmark'), el('p', '', 'Version ' + version),
    el('p', '', 'A clean Markdown viewer and editor that renders everything: diagrams, math, callouts and more.'));
  const link = el('button', 'link', 'github.com/satheez/leafmark');
  link.addEventListener('click', () => host.call('openExternal', { url: 'https://github.com/satheez/leafmark' }));
  about.append(link, el('p', '', 'Free and open source under the MIT licence.'));
  box.append(about, el('div', 'modal-actions'));
  showModal(box, 'small');
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

let settingsTab = 'general';

function openSettings(tab) {
  if (tab) settingsTab = tab;
  const box = el('div');
  box.append(modalHead('Settings'));
  const wrap = el('div', 'settings');
  const nav = el('nav');
  const section = el('section');
  const tabs = [['general', 'General', 'gear'], ['editor', 'Editor', 'pen'], ['preview', 'Preview', 'eye']];
  for (const [id, label, ic] of tabs) {
    const b = el('button', settingsTab === id ? 'on' : '');
    b.append(icon(ic), document.createTextNode(label));
    b.addEventListener('click', () => { settingsTab = id; openSettings(); });
    nav.append(b);
  }
  wrap.append(nav, section);
  box.append(wrap);

  const group = (title) => {
    section.append(el('div', 'group-title', title));
    const g = el('div', 'group');
    section.append(g);
    return g;
  };
  const row = (g, label, hint, control) => {
    const r = el('div', 'setting');
    const l = el('div', 'setting-label', label);
    if (hint) l.append(el('small', '', hint));
    r.append(l, control);
    g.append(r);
  };
  const segmented = (key, options) => {
    const s = el('div', 'segmented small');
    for (const [value, label] of options) {
      const b = el('button', settings[key] === value ? 'on' : '', label);
      b.addEventListener('click', () => { setSetting(key, value); openSettings(); });
      s.append(b);
    }
    s.style.minWidth = options.length * 70 + 'px';
    return s;
  };
  const toggle = (key) => {
    const label = el('label', 'switch');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = !!settings[key];
    input.addEventListener('change', () => setSetting(key, input.checked));
    label.append(input, el('span'));
    return label;
  };
  const stepper = (key) => {
    const s = el('div', 'stepper');
    const minus = el('button', '', '−');
    const value = el('span', '', settings[key] + ' pt');
    const plus = el('button', '', '+');
    const change = (d) => {
      const v = Math.min(SIZE.max, Math.max(SIZE.min, settings[key] + d));
      setSetting(key, v);
      value.textContent = v + ' pt';
    };
    minus.addEventListener('click', () => change(-1));
    plus.addEventListener('click', () => change(1));
    s.append(minus, value, plus);
    return s;
  };
  const button = (label, action) => {
    const b = el('button', 'btn', label);
    b.addEventListener('click', action);
    return b;
  };

  if (settingsTab === 'general') {
    let g = group('Look');
    row(g, 'Appearance', '', segmented('appearance', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]));
    const select = el('select');
    for (const [v, l] of [['preview', 'Preview'], ['split', 'Editor and preview'], ['editor', 'Editor']]) {
      const o = el('option', '', l);
      o.value = v;
      o.selected = settings.openMode === v;
      select.append(o);
    }
    select.addEventListener('change', () => setSetting('openMode', select.value));
    row(g, 'Open files in', '', select);
    g = group('Drafts');
    row(g, 'Keep new documents as drafts', 'They save as you type and appear in the sidebar. Empty drafts are removed.', toggle('draftsEnabled'));
    row(g, 'Drafts folder', '', button('Show in Explorer', () => host.call('revealDrafts')));
    g = group('Default app');
    row(g, 'Open Markdown files with Leafmark', 'Adds Leafmark to “Open with”, then opens Windows’ Default apps page so you can choose it.',
      button('Set up…', async () => { try { await host.call('registerOpenWith'); toast('Leafmark was added to “Open with”'); } catch (e) { toast(e.message); } }));
  } else if (settingsTab === 'editor') {
    const g = group('Text');
    row(g, 'Font size', '', stepper('editorFontSize'));
    row(g, 'Wrap long lines', '', toggle('editorWrap'));
    row(g, 'Check spelling while typing', '', toggle('editorSpellCheck'));
  } else {
    let g = group('Text');
    row(g, 'Text size', '', stepper('previewFontSize'));
    row(g, 'Typeface', '', segmented('previewFont', [['system', 'Sans serif'], ['serif', 'Serif']]));
    row(g, 'Page width', '', segmented('previewWidth', [['narrow', 'Narrow'], ['comfortable', 'Medium'], ['full', 'Full']]));
    g = group('Split view');
    row(g, 'Preview side', '', segmented('previewOnLeft', [[true, 'Left'], [false, 'Right']]));
    row(g, 'Scroll preview with the editor', '', toggle('syncScroll'));
  }
  showModal(box);
}

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

// ---------------------------------------------------------------------------
// Messages from Leafmark.exe
// ---------------------------------------------------------------------------

host.on(async (m) => {
  if (m.event === 'open') {
    m.docs.forEach((d, i) => openDoc(d, { background: i < m.docs.length - 1 }));
    refreshRecents();
  } else if (m.event === 'closeRequested') {
    await prepareToClose();
  }
});

/** Saves everything before the window closes; asks about documents that were never saved. */
async function prepareToClose() {
  for (const doc of docs) { doc.saveSoon.cancel(); await save(doc); }
  const unsaved = docs.filter((d) => !d.path && d.ta.value.trim());
  for (const doc of unsaved) {
    activate(doc);
    const answer = await confirmDialog(`Save changes to “${doc.name}”?`, 'Your changes will be lost if you don’t save them.',
      [{ label: 'Save…', value: 'save', primary: true }, { label: 'Don’t save', value: 'discard' }, { label: 'Cancel', value: 'cancel' }]);
    if (!answer || answer === 'cancel' || (answer === 'save' && !(await saveAs(doc)))) {
      host.call('cancelClose').catch(() => {});
      return;
    }
  }
  for (const doc of docs) if (doc.isDraft && !doc.ta.value.trim()) await host.call('discardIfEmpty', { path: doc.path }).catch(() => {});
  saveSession.cancel();
  if (!SCREENSHOTS) {
    const paths = docs.filter((d) => d.path && !(d.isDraft && !d.ta.value.trim())).map((d) => d.path);
    await host.call('saveSession', { paths, active: Math.max(0, paths.indexOf(active && active.path)) }).catch(() => {});
  }
  host.call('closeReady').catch(() => {});
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function start() {
  applySettings();
  let init;
  try { init = await host.call('ready'); }
  catch (_) { init = { settings: null, docs: [], drafts: [], recents: [], version: '' }; }
  settings = { ...DEFAULTS, ...(init.settings || {}) };
  drafts = init.drafts || [];
  recents = init.recents || [];
  version = init.version || '';
  draftsFolder = init.draftsFolder || '';
  applySettings();

  (init.docs || []).forEach((d) => openDoc(d, { background: true }));
  if (docs.length) activate(docs[Math.min(Math.max(0, init.active || 0), docs.length - 1)]);
  else if (!SCREENSHOTS && settings.draftsEnabled) {
    const reuse = drafts.find((d) => d.isEmpty);
    if (reuse) await openPath(reuse.path); else await newDocument();
  } else if (!SCREENSHOTS) {
    openDoc({ path: null, name: 'Untitled', text: '' });
  }
  if (!docs.length) showEmpty();
}

// For README pictures and the CI smoke test (Leafmark.exe --screenshots).
window.leafmarkDemo = async (step) => {
  closeModal();
  closePopovers();
  if (!docs.some((d) => d.name === 'Syntax-Showcase')) await openHelp('Syntax-Showcase.md');
  const doc = docs.find((d) => d.name === 'Syntax-Showcase');
  activate(doc);
  const dark = step.includes('dark');
  settings.appearance = dark ? 'dark' : 'light';
  settings.sidebarVisible = true;
  settings.sidebarTab = step.startsWith('outline') || step.startsWith('preview') ? 'outline' : 'files';
  applySettings();
  if (step.startsWith('split')) { setMode('split'); doc.ta.scrollTop = 0; frame.contentWindow.scrollTo(0, 0); }
  if (step.startsWith('preview')) { setMode('preview'); jumpTo(parseOutline(doc.ta.value).find((i) => i.title === 'Diagrams')?.line ?? 0); }
  if (step.startsWith('outline')) { setMode('preview'); jumpTo(parseOutline(doc.ta.value).find((i) => i.title === 'Callouts')?.line ?? 0); }
  if (step.startsWith('settings')) { setMode('split'); doc.ta.scrollTop = 0; frame.contentWindow.scrollTo(0, 0); openSettings('general'); }
  return true;
};

start();
