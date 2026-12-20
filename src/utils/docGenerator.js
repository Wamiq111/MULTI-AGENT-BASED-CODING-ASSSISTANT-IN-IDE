/**
 * Markdown → PDF (pdf-lib) and Markdown → DOCX (docx) generators for the Documentation Agent.
 * Supports: # headings, paragraphs, **bold**, `inline code`, bullet / numbered lists,
 * fenced code blocks, pipe tables, block quotes and horizontal rules.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell,
  WidthType, AlignmentType, Footer, PageNumber, ShadingType, BorderStyle, PageBreak
} from 'docx';

import { parseMarkdown as parseMarkdownShared, parseInline as parseInlineShared } from './markdown.js';

export function parseMarkdown(md) {
  return parseMarkdownShared(md);
}

/** Inline segments for documents: links rendered as "text (url)". */
export function parseInline(text) {
  return parseInlineShared(text).map(s => (s.href ? { text: `${s.text} (${s.href})` } : s));
}

// ── PDF ────────────────────────────────────────────────────────────────────
const UNICODE_MAP = {
  '—': '-', '–': '-', '‘': "'", '’': "'", '“': '"', '”': '"',
  '•': '-', '…': '...', '→': '->', '←': '<-', '✓': '[x]', '✔': '[x]',
  '✅': '[x]', '❌': '[ ]', '\u00A0': ' ', '≤': '<=', '≥': '>=', '×': 'x'
};

/** Standard PDF fonts only support WinAnsi; strip emoji / unsupported glyphs. */
function sanitize(text) {
  return String(text || '')
    .replace(/[—–‘’“”•…→←✓✔✅❌\u00A0≤≥×]/gu, c => UNICODE_MAP[c])
    .replace(/\t/g, '    ')
    .replace(/[^\x20-\x7E\xA1-\xFF\n]/g, '');
}

export async function generatePdfFromMarkdown({ title, subtitle, markdown, author = 'Documentation Agent' }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitize(title));
  pdf.setAuthor(author);
  pdf.setCreator('Multi Agent Based Coding Assistant in IDE — Documentation Agent');
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
    mono: await pdf.embedFont(StandardFonts.Courier)
  };
  const W = 595.28, H = 841.89, M = 56;
  const contentW = W - M * 2;
  const C = { text: rgb(0.13, 0.15, 0.2), muted: rgb(0.42, 0.45, 0.52), accent: rgb(0.31, 0.27, 0.9), codeBg: rgb(0.95, 0.96, 0.98), border: rgb(0.85, 0.87, 0.9) };

  // Cover page
  let page = pdf.addPage([W, H]);
  page.drawRectangle({ x: 0, y: H - 260, width: W, height: 260, color: C.accent });
  const titleLines = wrapPlain(sanitize(title), fonts.bold, 30, contentW);
  let cy = H - 120;
  titleLines.forEach(l => { page.drawText(l, { x: M, y: cy, size: 30, font: fonts.bold, color: rgb(1, 1, 1) }); cy -= 38; });
  if (subtitle) {
    wrapPlain(sanitize(subtitle), fonts.regular, 13, contentW).forEach(l => { page.drawText(l, { x: M, y: cy, size: 13, font: fonts.regular, color: rgb(0.9, 0.9, 1) }); cy -= 18; });
  }
  page.drawText(`Generated ${new Date().toISOString().slice(0, 10)}  |  ${author}`, { x: M, y: 60, size: 9, font: fonts.regular, color: C.muted });

  // Table of contents from headings (level 1-2)
  const blocks = parseMarkdown(sanitize(markdown));
  const toc = blocks.filter(b => b.type === 'heading' && b.level <= 2);
  let y = H - 310;
  if (toc.length) {
    page.drawText('Contents', { x: M, y, size: 15, font: fonts.bold, color: C.text });
    y -= 22;
    for (const t of toc.slice(0, 26)) {
      page.drawText(`${t.level === 2 ? '    ' : ''}${t.text}`.slice(0, 90), { x: M, y, size: 10.5, font: t.level === 1 ? fonts.bold : fonts.regular, color: C.text });
      y -= 15;
      if (y < 90) break;
    }
  }

  // Body
  page = pdf.addPage([W, H]);
  y = H - M;
  const newPage = () => { page = pdf.addPage([W, H]); y = H - M; };
  const ensure = (h) => { if (y - h < M + 20) newPage(); };

  const drawRich = (segments, { size = 10.5, x = M, width = contentW, lineGap = 4.5, color = C.text, baseFont = 'regular' } = {}) => {
    const words = [];
    segments.forEach(s => {
      const font = s.code ? fonts.mono : s.bold ? fonts.bold : fonts[baseFont];
      s.text.split(/(\s+)/).forEach(w => { if (w) words.push({ w, font, code: s.code }); });
    });
    let lineWords = [];
    let lineW = 0;
    const flush = () => {
      ensure(size + lineGap);
      let cx = x;
      // trim trailing space
      while (lineWords.length && !lineWords[lineWords.length - 1].w.trim()) lineWords.pop();
      lineWords.forEach(({ w, font, code }) => {
        const ww = font.widthOfTextAtSize(w, size);
        if (code && w.trim()) page.drawRectangle({ x: cx - 1, y: y - size + 1, width: ww + 2, height: size + 2, color: C.codeBg });
        page.drawText(w, { x: cx, y: y - size + 3, size, font, color: code ? C.accent : color });
        cx += ww;
      });
      y -= size + lineGap;
      lineWords = [];
      lineW = 0;
    };
    for (const word of words) {
      const ww = word.font.widthOfTextAtSize(word.w, size);
      if (lineW + ww > width && lineWords.length) {
        flush();
        if (!word.w.trim()) continue;
      }
      if (ww > width) { // hard-break very long tokens
        let chunk = '';
        for (const ch of word.w) {
          if (word.font.widthOfTextAtSize(chunk + ch, size) > width) { lineWords.push({ ...word, w: chunk }); flush(); chunk = ''; }
          chunk += ch;
        }
        lineWords.push({ ...word, w: chunk });
        lineW = word.font.widthOfTextAtSize(chunk, size);
        continue;
      }
      lineWords.push(word);
      lineW += ww;
    }
    if (lineWords.length) flush();
  };

  for (const b of blocks) {
    if (b.type === 'heading') {
      const size = [0, 20, 16, 13.5, 12, 11, 11][b.level];
      ensure(size + 30);
      y -= b.level === 1 ? 14 : 10;
      drawRich(parseInline(b.text), { size, baseFont: 'bold', color: b.level <= 2 ? C.accent : C.text });
      if (b.level <= 2) {
        page.drawLine({ start: { x: M, y: y + 1 }, end: { x: W - M, y: y + 1 }, thickness: b.level === 1 ? 1.2 : 0.6, color: C.border });
        y -= 6;
      }
    } else if (b.type === 'paragraph') {
      drawRich(parseInline(b.text));
      y -= 6;
    } else if (b.type === 'quote') {
      const startY = y;
      drawRich(parseInline(b.text), { x: M + 14, width: contentW - 14, baseFont: 'italic', color: C.muted });
      page.drawRectangle({ x: M, y: y + 4, width: 3, height: Math.max(12, startY - y - 4), color: C.accent });
      y -= 6;
    } else if (b.type === 'list') {
      b.items.forEach((it, idx) => {
        const indent = 14 + it.level * 16;
        ensure(16);
        const marker = it.ordered ? `${idx + 1}.` : '-';
        page.drawText(marker, { x: M + indent - 12, y: y - 10.5 + 3, size: 10.5, font: fonts.bold, color: C.accent });
        drawRich(parseInline(it.text), { x: M + indent, width: contentW - indent, lineGap: 3.5 });
      });
      y -= 6;
    } else if (b.type === 'code') {
      const size = 8.5;
      const codeLines = [];
      b.text.split('\n').forEach(l => {
        let rest = l || ' ';
        const maxChars = Math.floor((contentW - 16) / fonts.mono.widthOfTextAtSize('M', size));
        while (rest.length > maxChars) { codeLines.push(rest.slice(0, maxChars)); rest = rest.slice(maxChars); }
        codeLines.push(rest);
      });
      y -= 2;
      let idx = 0;
      while (idx < codeLines.length) {
        ensure(size + 14);
        const avail = Math.floor((y - M - 20 - 10) / (size + 3));
        const chunk = codeLines.slice(idx, idx + Math.max(1, avail));
        const boxH = chunk.length * (size + 3) + 12;
        page.drawRectangle({ x: M, y: y - boxH, width: contentW, height: boxH, color: C.codeBg, borderColor: C.border, borderWidth: 0.5 });
        let ly = y - 6 - size;
        chunk.forEach(cl => { page.drawText(cl, { x: M + 8, y: ly + 1, size, font: fonts.mono, color: C.text }); ly -= size + 3; });
        y -= boxH;
        idx += chunk.length;
        if (idx < codeLines.length) newPage();
      }
      y -= 10;
    } else if (b.type === 'table') {
      const cols = Math.max(...b.rows.map(r => r.length));
      const colW = contentW / cols;
      const size = 9;
      b.rows.forEach((row, ri) => {
        const cellLines = Array.from({ length: cols }, (_, ci) => wrapPlain((row[ci] || '').replace(/\*\*|`/g, ''), ri === 0 ? fonts.bold : fonts.regular, size, colW - 10));
        const rowH = Math.max(...cellLines.map(c => c.length)) * (size + 3) + 8;
        ensure(rowH);
        page.drawRectangle({ x: M, y: y - rowH, width: contentW, height: rowH, color: ri === 0 ? rgb(0.92, 0.92, 0.99) : (ri % 2 ? rgb(1, 1, 1) : rgb(0.98, 0.98, 0.99)), borderColor: C.border, borderWidth: 0.5 });
        cellLines.forEach((lines, ci) => {
          let ty = y - 5 - size;
          lines.forEach(l => { page.drawText(l, { x: M + ci * colW + 5, y: ty + 1, size, font: ri === 0 ? fonts.bold : fonts.regular, color: C.text }); ty -= size + 3; });
        });
        y -= rowH;
      });
      y -= 10;
    } else if (b.type === 'hr') {
      ensure(14);
      page.drawLine({ start: { x: M, y: y - 6 }, end: { x: W - M, y: y - 6 }, thickness: 0.6, color: C.border });
      y -= 14;
    }
  }

  // Footer page numbers (skip cover)
  const pages = pdf.getPages();
  pages.forEach((p, idx) => {
    if (idx === 0) return;
    const label = `${sanitize(title).slice(0, 60)}  |  Page ${idx} of ${pages.length - 1}`;
    p.drawText(label, { x: M, y: 28, size: 8, font: fonts.regular, color: C.muted });
  });

  return Buffer.from(await pdf.save());
}

function wrapPlain(text, font, size, width) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width && cur) { lines.push(cur); cur = w; }
    else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

// ── DOCX ───────────────────────────────────────────────────────────────────
const runsFrom = (text, extra = {}) => parseInline(text).map(s => new TextRun({
  text: s.text,
  bold: s.bold || extra.bold,
  italics: extra.italics,
  font: s.code ? 'Consolas' : undefined,
  color: s.code ? '4F46E5' : extra.color,
  size: extra.size
}));

export async function generateDocxFromMarkdown({ title, subtitle, markdown, author = 'Documentation Agent' }) {
  const blocks = parseMarkdown(markdown);
  const HEADINGS = [null, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
  const children = [
    new Paragraph({ spacing: { before: 2400, after: 200 }, children: [new TextRun({ text: title, bold: true, size: 56, color: '4F46E5' })] }),
    ...(subtitle ? [new Paragraph({ spacing: { after: 300 }, children: [new TextRun({ text: subtitle, size: 28, color: '64748B' })] })] : []),
    new Paragraph({ children: [new TextRun({ text: `Generated ${new Date().toISOString().slice(0, 10)} | ${author}`, size: 18, color: '94A3B8' })] }),
    new Paragraph({ children: [new PageBreak()] })
  ];

  for (const b of blocks) {
    if (b.type === 'heading') {
      children.push(new Paragraph({ heading: HEADINGS[b.level], spacing: { before: 240, after: 120 }, children: runsFrom(b.text) }));
    } else if (b.type === 'paragraph') {
      children.push(new Paragraph({ spacing: { after: 140 }, children: runsFrom(b.text) }));
    } else if (b.type === 'quote') {
      children.push(new Paragraph({
        indent: { left: 400 },
        border: { left: { style: BorderStyle.SINGLE, size: 12, color: '4F46E5', space: 8 } },
        children: runsFrom(b.text, { italics: true, color: '64748B' })
      }));
    } else if (b.type === 'list') {
      let n = 0;
      b.items.forEach(it => {
        if (it.ordered) {
          n++;
          children.push(new Paragraph({ indent: { left: 360 + it.level * 360, hanging: 260 }, children: [new TextRun({ text: `${n}. `, bold: true }), ...runsFrom(it.text)] }));
        } else {
          children.push(new Paragraph({ bullet: { level: it.level }, children: runsFrom(it.text) }));
        }
      });
    } else if (b.type === 'code') {
      b.text.split('\n').forEach(l => children.push(new Paragraph({
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
        spacing: { after: 0 },
        children: [new TextRun({ text: l || ' ', font: 'Consolas', size: 18 })]
      })));
      children.push(new Paragraph({ text: '' }));
    } else if (b.type === 'table') {
      const cols = Math.max(...b.rows.map(r => r.length));
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: b.rows.map((row, ri) => new TableRow({
          tableHeader: ri === 0,
          children: Array.from({ length: cols }, (_, ci) => new TableCell({
            shading: ri === 0 ? { type: ShadingType.CLEAR, color: 'auto', fill: 'E0E7FF' } : undefined,
            children: [new Paragraph({ children: runsFrom(row[ci] || '', { bold: ri === 0 }) })]
          }))
        }))
      }));
      children.push(new Paragraph({ text: '' }));
    } else if (b.type === 'hr') {
      children.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1', space: 1 } }, children: [] }));
    }
  }

  const doc = new Document({
    creator: author,
    title,
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ children: [`${title} | Page `, PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 16, color: '94A3B8' })]
          })]
        })
      },
      children
    }]
  });
  return Packer.toBuffer(doc);
}
