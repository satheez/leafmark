// Task lists: "- [ ] todo" / "- [x] done". Checkboxes carry the source line
// so the app can toggle them in the file. Written for Leafmark.

const TASK_RE = /^\[([ xX])\](?=\s|$)/;

export default function tasklists(md) {
  md.core.ruler.after('inline', 'task_lists', (state) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i++) {
      const inline = tokens[i];
      if (inline.type !== 'inline') continue;
      if (tokens[i - 1].type !== 'paragraph_open' || tokens[i - 2].type !== 'list_item_open') continue;
      const first = inline.children && inline.children[0];
      if (!first || first.type !== 'text') continue;
      const m = TASK_RE.exec(first.content);
      if (!m) continue;

      const checked = m[1] !== ' ';
      first.content = first.content.slice(m[0].length).replace(/^\s/, '');
      const item = tokens[i - 2];
      const line = item.map ? item.map[0] : -1;
      const box = new state.Token('html_inline', '', 0);
      box.content = `<input type="checkbox" class="task-box" data-task-line="${line}"${checked ? ' checked' : ''}>`;
      inline.children.unshift(box);
      item.attrJoin('class', 'task-item');

      // mark the parent list
      for (let j = i - 3; j >= 0; j--) {
        const t = tokens[j];
        if ((t.type === 'bullet_list_open' || t.type === 'ordered_list_open') && t.level === item.level - 1) {
          if (!(t.attrGet('class') || '').includes('task-list')) t.attrJoin('class', 'task-list');
          break;
        }
      }
    }
  });
}
