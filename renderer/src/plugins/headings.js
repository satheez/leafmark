// Heading ids (GitHub-compatible slugs), hover anchors, and a table of
// contents placeholder: a line containing only [[toc]], [toc] or [[_TOC_]].
// Written for Leafmark.

export function slugify(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

function inlineText(token) {
  if (!token.children) return token.content;
  return token.children
    .filter((c) => c.type === 'text' || c.type === 'code_inline' || c.type === 'math_inline' || c.type === 'emoji')
    .map((c) => c.content)
    .join('');
}

const TOC_RE = /^\s*\[\[?(?:toc|_toc_)\]\]?\s*$/i;

export default function headings(md) {
  md.core.ruler.after('inline', 'heading_ids', (state) => {
    if (state.env.nested) return;
    const used = Object.create(null);
    const list = [];
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type !== 'heading_open') continue;
      const text = inlineText(tokens[i + 1]);
      const base = slugify(text) || 'section';
      let id = base;
      if (base in used) {
        let n = used[base];
        while ((id = `${base}-${n}`) in used) n++;
        used[base] = n + 1;
        used[id] = 1;
      } else {
        used[base] = 1;
      }
      t.attrSet('id', id);
      list.push({ level: Number(t.tag.slice(1)), text, id });

      const anchor = new state.Token('html_inline', '', 0);
      anchor.content = `<a class="heading-anchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a>`;
      tokens[i + 1].children.unshift(anchor);
    }
    state.env.headings = list;
  });

  function tocRule(state, startLine, endLine, silent) {
    const s = state.bMarks[startLine] + state.tShift[startLine];
    const e = state.eMarks[startLine];
    if (!TOC_RE.test(state.src.slice(s, e))) return false;
    if (silent) return true;
    const t = state.push('toc', '', 0);
    t.block = true;
    t.map = [startLine, startLine + 1];
    state.line = startLine + 1;
    return true;
  }
  md.block.ruler.before('paragraph', 'toc', tocRule);

  md.renderer.rules.toc = (tokens, idx, _opts, env) => {
    const hs = (env.headings || []).filter((h) => h.level <= 4);
    if (!hs.length) return '';
    const min = Math.min(...hs.map((h) => h.level));
    let html = '<nav class="toc"><p class="toc-title">Contents</p><ul>';
    let depth = min;
    let first = true;
    for (const h of hs) {
      if (h.level > depth) { html += '<ul>'.repeat(h.level - depth); depth = h.level; }
      else if (h.level < depth) { html += '</li></ul>'.repeat(depth - h.level) + '</li>'; depth = h.level; }
      else if (!first) html += '</li>';
      html += `<li><a href="#${h.id}">${md.utils.escapeHtml(h.text)}</a>`;
      first = false;
    }
    html += '</li>' + '</ul></li>'.repeat(Math.max(0, depth - min)) + '</ul></nav>\n';
    return html;
  };
}
