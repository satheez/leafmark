// Footnotes: [^label] references and [^label]: definitions.
// Written for Leafmark.

const DEF_RE = /^\[\^([^\]\s]+)\]:[ \t]?/;

function slug(label) {
  return String(label).toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-');
}

export default function footnotes(md) {
  // ---- Block rule: definitions -------------------------------------------
  function footnoteDef(state, startLine, endLine, silent) {
    const start = state.bMarks[startLine] + state.tShift[startLine];
    const max = state.eMarks[startLine];
    if (state.sCount[startLine] - state.blkIndent >= 4) return false;
    const first = state.src.slice(start, max);
    const m = DEF_RE.exec(first);
    if (!m) return false;
    if (silent) return true;

    const label = m[1];
    const lines = [first.slice(m[0].length)];
    let next = startLine + 1;
    while (next < endLine) {
      const ls = state.bMarks[next] + state.tShift[next];
      const le = state.eMarks[next];
      const empty = ls >= le;
      const indent = state.sCount[next] - state.blkIndent;
      if (empty) {
        // keep blank line only if followed by an indented continuation
        let k = next + 1;
        while (k < endLine && state.bMarks[k] + state.tShift[k] >= state.eMarks[k]) k++;
        if (k < endLine && state.sCount[k] - state.blkIndent >= 4) {
          for (let j = next; j < k; j++) lines.push('');
          next = k;
          continue;
        }
        break;
      }
      if (indent >= 4) {
        lines.push(state.src.slice(state.bMarks[next], le).replace(/^(?: {1,4}|\t)/, ''));
        next++;
        continue;
      }
      // lazy paragraph continuation
      const text = state.src.slice(ls, le);
      if (lines[lines.length - 1] !== '' && !DEF_RE.test(text) && !/^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```|~~~)/.test(text)) {
        lines.push(text);
        next++;
        continue;
      }
      break;
    }

    const env = state.env;
    env.footnotes = env.footnotes || { defs: Object.create(null), order: [], refs: Object.create(null) };
    if (!(label in env.footnotes.defs)) env.footnotes.defs[label] = lines.join('\n');
    state.line = next;
    return true;
  }

  md.block.ruler.before('reference', 'footnote_def', footnoteDef, { alt: ['paragraph', 'reference'] });

  // ---- Inline rule: references -------------------------------------------
  function footnoteRef(state, silent) {
    const src = state.src;
    const pos = state.pos;
    if (src.charCodeAt(pos) !== 0x5B /* [ */ || src.charCodeAt(pos + 1) !== 0x5E /* ^ */) return false;
    const end = src.indexOf(']', pos + 2);
    if (end < 0 || end > state.posMax) return false;
    const label = src.slice(pos + 2, end);
    if (!label || /\s/.test(label)) return false;
    const fn = state.env.footnotes;
    if (!fn || !(label in fn.defs)) return false;
    if (!silent) {
      if (!(label in fn.refs)) {
        fn.order.push(label);
        fn.refs[label] = 0;
      }
      fn.refs[label] += 1;
      const token = state.push('footnote_ref', '', 0);
      token.meta = { label, number: fn.order.indexOf(label) + 1, refIndex: fn.refs[label] };
    }
    state.pos = end + 1;
    return true;
  }

  md.inline.ruler.after('image', 'footnote_ref', footnoteRef);

  md.renderer.rules.footnote_ref = (tokens, idx) => {
    const { label, number, refIndex } = tokens[idx].meta;
    const id = slug(label);
    return `<sup class="fn-ref"><a href="#fn-${id}" id="fnref-${id}-${refIndex}">${number}</a></sup>`;
  };

  // ---- Core rule: append the footnote list -------------------------------
  md.core.ruler.after('inline', 'footnote_tail', (state) => {
    const fn = state.env.footnotes;
    if (!fn || fn.order.length === 0) return;
    let html = '<section class="footnotes"><ol>';
    for (const label of fn.order) {
      const id = slug(label);
      let body = md.render(fn.defs[label], { ...state.env, footnotes: null, headingSlugs: null, nested: true }).trim();
      let backs = '';
      for (let i = 1; i <= fn.refs[label]; i++) {
        backs += ` <a href="#fnref-${id}-${i}" class="fn-back" aria-label="Back to reference">↩${fn.refs[label] > 1 ? `<sup>${i}</sup>` : ''}</a>`;
      }
      if (body.endsWith('</p>')) body = body.slice(0, -4) + backs + '</p>';
      else body += backs;
      html += `<li id="fn-${id}">${body}</li>`;
    }
    html += '</ol></section>';
    const token = new state.Token('html_block', '', 0);
    token.content = html;
    state.tokens.push(token);
  });
}
