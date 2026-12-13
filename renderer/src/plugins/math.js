// Math: $inline$, $`inline`$, \(inline\), $$display$$, \[display\],
// and ```math fenced blocks. Rendered with KaTeX. Written for Leafmark.
import katex from 'katex';
import 'katex/contrib/mhchem'; // \ce{} chemistry support

const cache = new Map();

export function renderTex(tex, display) {
  const key = (display ? 'D' : 'I') + tex;
  const hit = cache.get(key);
  if (hit) return hit;
  let html;
  try {
    html = katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'htmlAndMathml',
    });
  } catch (e) {
    html = `<span class="math-error" title="${String(e.message).replace(/"/g, '&quot;')}">${tex.replace(/</g, '&lt;')}</span>`;
  }
  if (cache.size > 2000) cache.clear();
  cache.set(key, html);
  return html;
}

function isWS(c) { return c === 0x20 || c === 0x09 || c === 0x0A; }

export default function math(md) {
  // ---- inline -------------------------------------------------------------
  function mathInline(state, silent) {
    const src = state.src;
    const start = state.pos;
    const max = state.posMax;
    const ch = src.charCodeAt(start);

    // \( ... \)
    if (ch === 0x5C /* \ */ && src.charCodeAt(start + 1) === 0x28 /* ( */) {
      const end = src.indexOf('\\)', start + 2);
      if (end < 0 || end + 2 > max) return false;
      if (!silent) push(state, src.slice(start + 2, end), false);
      state.pos = end + 2;
      return true;
    }
    if (ch !== 0x24 /* $ */) return false;

    // $` ... `$  (GitHub)
    if (src.charCodeAt(start + 1) === 0x60) {
      const end = src.indexOf('`$', start + 2);
      if (end < 0 || end + 2 > max) return false;
      if (!silent) push(state, src.slice(start + 2, end), false);
      state.pos = end + 2;
      return true;
    }

    // $$ ... $$ inside a paragraph -> display
    if (src.charCodeAt(start + 1) === 0x24) {
      const end = src.indexOf('$$', start + 2);
      if (end < 0 || end + 2 > max || end === start + 2) return false;
      if (!silent) push(state, src.slice(start + 2, end), true);
      state.pos = end + 2;
      return true;
    }

    // $ ... $
    if (start > 0 && src.charCodeAt(start - 1) === 0x5C) return false;
    const next = src.charCodeAt(start + 1);
    if (isNaN(next) || isWS(next)) return false;
    let end = start + 1;
    while (true) {
      end = src.indexOf('$', end);
      if (end < 0 || end >= max) return false;
      if (src.charCodeAt(end - 1) === 0x5C) { end++; continue; } // escaped \$
      break;
    }
    if (end === start + 1) return false;
    if (isWS(src.charCodeAt(end - 1))) return false;
    const after = src.charCodeAt(end + 1);
    if (after >= 0x30 && after <= 0x39) return false; // "$5 and $10"
    if (!silent) push(state, src.slice(start + 1, end), false);
    state.pos = end + 1;
    return true;
  }

  function push(state, content, display) {
    const t = state.push(display ? 'math_inline_display' : 'math_inline', 'math', 0);
    t.content = content;
    t.markup = '$';
  }

  md.inline.ruler.before('escape', 'math_inline', mathInline);

  // ---- block --------------------------------------------------------------
  function mathBlock(state, startLine, endLine, silent) {
    let pos = state.bMarks[startLine] + state.tShift[startLine];
    let max = state.eMarks[startLine];
    if (state.sCount[startLine] - state.blkIndent >= 4) return false;
    const line = state.src.slice(pos, max);
    let open, close;
    if (line.startsWith('$$')) { open = '$$'; close = '$$'; }
    else if (line.startsWith('\\[')) { open = '\\['; close = '\\]'; }
    else return false;

    let first = line.slice(2);
    let content;
    let next = startLine;
    const sameLineEnd = first.trimEnd().endsWith(close) && first.trim().length >= close.length;
    if (sameLineEnd) {
      const trimmed = first.trimEnd();
      content = trimmed.slice(0, trimmed.length - close.length);
      // "$$ a $$ text" is inline, not a block
    } else {
      const lines = [first];
      let found = false;
      while (++next < endLine) {
        const s = state.bMarks[next] + state.tShift[next];
        const e = state.eMarks[next];
        const l = state.src.slice(s, e);
        if (s < e && state.sCount[next] < state.blkIndent) break;
        const idx = l.trimEnd().lastIndexOf(close);
        if (idx >= 0 && l.trimEnd().endsWith(close)) {
          lines.push(l.trimEnd().slice(0, idx));
          found = true;
          break;
        }
        lines.push(l);
      }
      if (!found) return false;
      content = lines.join('\n');
    }
    if (silent) return true;
    const t = state.push('math_block', 'math', 0);
    t.block = true;
    t.content = content;
    t.markup = open;
    t.map = [startLine, next + 1];
    state.line = next + 1;
    return true;
  }

  md.block.ruler.after('blockquote', 'math_block', mathBlock, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });

  md.renderer.rules.math_inline = (t, i) => renderTex(t[i].content, false);
  md.renderer.rules.math_inline_display = (t, i) => renderTex(t[i].content, true);
  md.renderer.rules.math_block = (t, i) => {
    const line = t[i].map ? ` data-line="${t[i].map[0]}"` : '';
    return `<div class="math-block"${line}>${renderTex(t[i].content.trim(), true)}</div>\n`;
  };
}
