// Callouts / alerts:
//   > [!NOTE]                 (GitHub style)
//   > [!tip] Custom title     (Obsidian style, optional title)
//   > [!warning]- Folded      (collapsible, "-" closed, "+" open)
// Written for Leafmark. Icons are original simple shapes.

const KIND = {
  note: 'note', info: 'note', abstract: 'note', summary: 'note', tldr: 'note', todo: 'note',
  tip: 'tip', hint: 'tip', success: 'tip', check: 'tip', done: 'tip',
  important: 'important', question: 'important', help: 'important', faq: 'important', example: 'important',
  warning: 'warning', attention: 'warning',
  caution: 'caution', danger: 'caution', error: 'caution', failure: 'caution', fail: 'caution', missing: 'caution', bug: 'caution',
  quote: 'quote', cite: 'quote',
};

const ICON = {
  note: '<circle cx="8" cy="8" r="6.25"/><path d="M8 7.25v4"/><circle cx="8" cy="4.9" r=".6" class="dot"/>',
  tip: '<path d="M5.5 10.5c-1-1-1.75-2-1.75-3.6a4.25 4.25 0 0 1 8.5 0c0 1.6-.75 2.6-1.75 3.6"/><path d="M6 12.75h4M6.75 14.75h2.5"/>',
  important: '<path d="M2.25 3.75a1.5 1.5 0 0 1 1.5-1.5h8.5a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5H7l-3 2.5v-2.5h-.25a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M8 4.75v3"/><circle cx="8" cy="9.6" r=".6" class="dot"/>',
  warning: '<path d="M7.13 2.5a1 1 0 0 1 1.74 0l5.4 9.5a1 1 0 0 1-.87 1.5H2.6a1 1 0 0 1-.87-1.5z"/><path d="M8 6.25v3"/><circle cx="8" cy="11.1" r=".6" class="dot"/>',
  caution: '<path d="M5.4 1.75h5.2l3.65 3.65v5.2l-3.65 3.65H5.4L1.75 10.6V5.4z"/><path d="M8 4.75v3.75"/><circle cx="8" cy="10.9" r=".6" class="dot"/>',
  quote: '<path d="M3 5.5h3.5v3.5H4.5c0 1.5.5 2.25 2 2.75M9.5 5.5H13v3.5h-2c0 1.5.5 2.25 2 2.75"/>',
};

const HEAD_RE = /^\[!([A-Za-z]+)\]([+-]?)[ \t]*(.*)$/;

function icon(kind) {
  return `<svg class="alert-icon" viewBox="0 0 16 16" aria-hidden="true">${ICON[kind]}</svg>`;
}

export default function alerts(md) {
  md.core.ruler.after('block', 'alerts', (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== 'blockquote_open') continue;
      const p = tokens[i + 1];
      const inline = tokens[i + 2];
      if (!p || p.type !== 'paragraph_open' || !inline || inline.type !== 'inline') continue;

      const nl = inline.content.indexOf('\n');
      const firstLine = nl < 0 ? inline.content : inline.content.slice(0, nl);
      const m = HEAD_RE.exec(firstLine.trim());
      if (!m) continue;
      const type = m[1].toLowerCase();
      const kind = KIND[type];
      if (!kind) continue;

      const fold = m[2];
      const title = m[3] || (type.charAt(0).toUpperCase() + type.slice(1));
      const rest = nl < 0 ? '' : inline.content.slice(nl + 1);

      // find matching close
      let depth = 0, close = -1;
      for (let j = i; j < tokens.length; j++) {
        if (tokens[j].type === 'blockquote_open') depth++;
        else if (tokens[j].type === 'blockquote_close' && --depth === 0) { close = j; break; }
      }
      if (close < 0) continue;

      const open = tokens[i];
      const tag = fold ? 'details' : 'div';
      open.tag = tag;
      tokens[close].tag = tag;
      open.attrJoin('class', `alert alert-${kind}`);
      if (fold === '+') open.attrSet('open', '');

      const head = new state.Token('html_block', '', 0);
      const t = md.renderInline(title, state.env);
      head.content = fold
        ? `<summary class="alert-title">${icon(kind)}<span>${t}</span></summary>\n`
        : `<p class="alert-title">${icon(kind)}<span>${t}</span></p>\n`;

      if (rest.trim()) {
        inline.content = rest;
        tokens.splice(i + 1, 0, head);
      } else {
        // drop the now-empty paragraph
        tokens.splice(i + 1, 3, head);
      }
    }
  });
}
