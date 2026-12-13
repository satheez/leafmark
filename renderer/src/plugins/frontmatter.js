// YAML (---) and TOML (+++) front matter, shown as a collapsible metadata
// panel instead of a broken horizontal rule. Written for Leafmark.
import yaml from 'js-yaml';

const loadYaml = yaml.safeLoad || yaml.load; // js-yaml 3 / 4

function esc(md, s) { return md.utils.escapeHtml(String(s)); }

function valueHtml(md, v) {
  if (v === null || v === undefined) return '<span class="fm-null">—</span>';
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x !== 'object' || x === null)) {
      return v.map((x) => `<span class="fm-tag">${esc(md, x)}</span>`).join(' ');
    }
    return `<code>${esc(md, JSON.stringify(v))}</code>`;
  }
  if (v instanceof Date) return esc(md, v.toISOString().slice(0, 10));
  if (typeof v === 'object') return `<code>${esc(md, JSON.stringify(v))}</code>`;
  return esc(md, v);
}

export default function frontmatter(md) {
  function rule(state, startLine, endLine, silent) {
    if (startLine !== 0 || state.blkIndent !== 0) return false;
    const firstLine = state.src.slice(state.bMarks[0], state.eMarks[0]);
    const fence = firstLine.trimEnd();
    if (fence !== '---' && fence !== '+++') return false;
    let line = 1;
    let found = false;
    while (line < endLine) {
      const t = state.src.slice(state.bMarks[line], state.eMarks[line]).trimEnd();
      if (t === fence || (fence === '---' && t === '...')) { found = true; break; }
      line++;
    }
    if (!found) return false;
    if (silent) return true;
    const body = state.src.slice(state.bMarks[1], state.bMarks[line]).replace(/\n$/, '');
    const token = state.push('front_matter', '', 0);
    token.content = body;
    token.info = fence === '---' ? 'yaml' : 'toml';
    token.map = [0, line + 1];
    token.block = true;
    state.line = line + 1;
    state.env.frontMatter = body;
    return true;
  }

  md.block.ruler.before('table', 'front_matter', rule);

  md.renderer.rules.front_matter = (tokens, idx, options) => {
    const t = tokens[idx];
    let inner = '';
    if (t.info === 'yaml') {
      try {
        const data = loadYaml(t.content);
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          inner = '<table class="fm-table"><tbody>' +
            Object.entries(data).map(([k, v]) => `<tr><th>${esc(md, k)}</th><td>${valueHtml(md, v)}</td></tr>`).join('') +
            '</tbody></table>';
        }
      } catch (_) { /* fall through to raw view */ }
    }
    if (!inner) {
      const hl = options.highlight ? options.highlight(t.content, t.info, '') : '';
      inner = `<pre class="fm-raw"><code class="hljs">${hl || esc(md, t.content)}</code></pre>`;
    }
    return `<details class="front-matter" data-line="0"><summary>Metadata</summary>${inner}</details>\n`;
  };
}
