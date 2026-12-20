/**
 * Dependency-free Markdown parser shared by the chat renderer (client) and the
 * PDF / DOCX generators (server). Produces a small block AST.
 *
 * Blocks: heading, paragraph, list (nested, ordered/unordered, task items), code,
 * table, quote, hr. Inline: **bold**, *italic*, `code`, [links](url), ~~strike~~.
 */

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const BLOCK_START_RE = /^(#{1,6}\s|```|~~~|\|.*\||>|\s*([-*+]|\d+[.)])\s|(-{3,}|\*{3,}|_{3,})\s*$)/;

export function parseMarkdown(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i++; continue; }

    // Fenced code
    const fence = trimmed.match(/^(```|~~~)\s*([\w+#.-]*)/);
    if (fence) {
      const marker = fence[1];
      const code = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) code.push(lines[i++]);
      i++;
      blocks.push({ type: 'code', lang: fence[2] || '', text: code.join('\n') });
      continue;
    }

    const h = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      blocks.push({ type: 'heading', level: h[1].length, text: h[2].replace(/\s#+$/, '').trim() });
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { blocks.push({ type: 'hr' }); i++; continue; }

    // Tables (require a pipe at both ends OR a separator row next)
    if (/^\|.*\|$/.test(trimmed) || (trimmed.includes('|') && /^\|?\s*:?-+:?\s*\|/.test((lines[i + 1] || '').trim()))) {
      const rows = [];
      let align = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim()) {
        let r = lines[i].trim();
        if (r.startsWith('|')) r = r.slice(1);
        if (r.endsWith('|')) r = r.slice(0, -1);
        const cells = r.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
        if (cells.every(c => /^:?-+:?$/.test(c))) {
          align = cells.map(c => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left'));
        } else {
          rows.push(cells);
        }
        i++;
      }
      if (rows.length) blocks.push({ type: 'table', rows, align });
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const q = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) q.push(lines[i++].trim().replace(/^>\s?/, ''));
      blocks.push({ type: 'quote', text: q.join(' ') });
      continue;
    }

    if (LIST_RE.test(line)) {
      const items = [];
      const baseIndent = line.match(/^\s*/)[0].length;
      while (i < lines.length) {
        const m = lines[i].match(LIST_RE);
        if (m) {
          const indent = Math.max(0, m[1].length - baseIndent);
          const isOrdered = /\d/.test(m[2]);
          // A top-level switch between "-" and "1." starts a new list
          if (items.length && indent < 2 && isOrdered !== items.find(it => it.level === 0)?.ordered) break;
          let text = m[3];
          let checked = null;
          const task = text.match(/^\[( |x|X)\]\s+(.*)$/);
          if (task) { checked = task[1].toLowerCase() === 'x'; text = task[2]; }
          items.push({ level: Math.min(Math.floor(indent / 2), 3), ordered: /\d/.test(m[2]), num: parseInt(m[2], 10) || null, text, checked });
          i++;
        } else if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && items.length) {
          // continuation line of previous item
          items[items.length - 1].text += ' ' + lines[i].trim();
          i++;
        } else {
          break;
        }
      }
      blocks.push({ type: 'list', items });
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() && !BLOCK_START_RE.test(lines[i].trim())) {
      para.push(lines[i++].trim());
    }
    if (para.length) blocks.push({ type: 'paragraph', text: para.join(' ') });
    else i++;
  }
  return blocks;
}

/** Splits inline markdown into styled segments: { text, bold, italic, code, strike, href } */
export function parseInline(text) {
  const segs = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\[[^\]]+\]\([^)\s]+\)|(?<![\w*])\*[^*\s][^*]*\*(?!\w)|(?<!\w)_[^_\s][^_]*_(?!\w))/g;
  let last = 0;
  let m;
  const src = String(text || '');
  while ((m = re.exec(src)) !== null) {
    if (m.index > last) segs.push({ text: src.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith('`')) segs.push({ text: tok.slice(1, -1), code: true });
    else if (tok.startsWith('**') || tok.startsWith('__')) segs.push({ text: tok.slice(2, -2), bold: true });
    else if (tok.startsWith('~~')) segs.push({ text: tok.slice(2, -2), strike: true });
    else if (tok.startsWith('[')) {
      const lm = tok.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      segs.push({ text: lm[1], href: lm[2] });
    } else segs.push({ text: tok.slice(1, -1), italic: true });
    last = m.index + tok.length;
  }
  if (last < src.length) segs.push({ text: src.slice(last) });
  return segs;
}
