// Small inline extensions: ==highlight==, [[wiki links]], ![[embeds]],
// and :emoji: shortcodes. Written for Leafmark.
import { EMOJI } from './emoji-data.js';

function mark(state, silent) {
  const src = state.src;
  const start = state.pos;
  const max = state.posMax;
  if (src.charCodeAt(start) !== 0x3D || src.charCodeAt(start + 1) !== 0x3D) return false;
  const first = src.charCodeAt(start + 2);
  if (isNaN(first) || first === 0x20 || first === 0x3D || first === 0x0A) return false;
  const end = src.indexOf('==', start + 2);
  if (end < 0 || end >= max) return false;
  const last = src.charCodeAt(end - 1);
  if (last === 0x20 || last === 0x0A) return false;
  if (silent) { state.pos = end + 2; return true; }
  state.push('mark_open', 'mark', 1);
  const oldMax = state.posMax;
  state.pos = start + 2;
  state.posMax = end;
  state.md.inline.tokenize(state);
  state.posMax = oldMax;
  state.push('mark_close', 'mark', -1);
  state.pos = end + 2;
  return true;
}

const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp|tiff?|heic)$/i;

function wikilink(state, silent) {
  const src = state.src;
  let start = state.pos;
  let embed = false;
  if (src.charCodeAt(start) === 0x21 /* ! */ && src.startsWith('[[', start + 1)) { embed = true; start++; }
  else if (!src.startsWith('[[', start)) return false;
  const end = src.indexOf(']]', start + 2);
  if (end < 0 || end > state.posMax) return false;
  const inner = src.slice(start + 2, end);
  if (!inner || inner.includes('\n') || inner.includes('[')) return false;
  if (!silent) {
    const [target, alias] = inner.split('|');
    const [page, heading] = target.split('#');
    if (embed && IMG_EXT.test(page.trim())) {
      const t = state.push('wiki_embed', 'img', 0);
      t.meta = { src: page.trim(), alt: (alias || page).trim() };
    } else {
      const t = state.push('wiki_link', 'a', 0);
      t.meta = { page: page.trim(), heading: (heading || '').trim(), label: (alias || target).trim() };
    }
  }
  state.pos = end + 2;
  return true;
}

function emoji(state, silent) {
  const src = state.src;
  const start = state.pos;
  if (src.charCodeAt(start) !== 0x3A /* : */) return false;
  const m = /^:([a-z0-9_+-]{1,40}):/.exec(src.slice(start, Math.min(state.posMax, start + 44)));
  if (!m) return false;
  const ch = EMOJI[m[1]];
  if (!ch) return false;
  // avoid matching inside words like "a:b:c"
  const prev = start > 0 ? src.charCodeAt(start - 1) : 0x20;
  if ((prev >= 0x30 && prev <= 0x39) || (prev >= 0x41 && prev <= 0x5A) || (prev >= 0x61 && prev <= 0x7A)) return false;
  if (!silent) {
    const t = state.push('emoji', '', 0);
    t.content = ch;
    t.markup = m[1];
  }
  state.pos = start + m[0].length;
  return true;
}

export default function inlineExtras(md) {
  md.inline.ruler.before('emphasis', 'mark', mark);
  md.inline.ruler.before('link', 'wikilink', wikilink);
  md.inline.ruler.after('emphasis', 'emoji', emoji);

  md.renderer.rules.emoji = (t, i) => `<span class="emoji" title=":${t[i].markup}:">${t[i].content}</span>`;
  md.renderer.rules.wiki_link = (t, i) => {
    const { page, heading, label } = t[i].meta;
    const esc = md.utils.escapeHtml;
    let href = page ? (/\.[a-z0-9]+$/i.test(page) ? page : `${page}.md`) : '';
    href = encodeURI(href);
    if (heading) href += '#' + encodeURIComponent(heading.toLowerCase().replace(/\s+/g, '-'));
    return `<a class="wikilink" href="${esc(href)}">${esc(label)}</a>`;
  };
  md.renderer.rules.wiki_embed = (t, i, opts, env, self) => {
    const { src, alt } = t[i].meta;
    const esc = md.utils.escapeHtml;
    const url = env.resolveURL ? env.resolveURL(encodeURI(src)) : encodeURI(src);
    return `<img src="${esc(url)}" alt="${esc(alt)}">`;
  };
}
