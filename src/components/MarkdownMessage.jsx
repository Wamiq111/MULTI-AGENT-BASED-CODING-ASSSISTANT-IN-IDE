'use client';
import React, { useMemo, useState } from 'react';
import { Copy, Check, ArrowLeftRight } from 'lucide-react';
import { parseMarkdown, parseInline } from '../utils/markdown';

/**
 * Renders agent markdown as real, safe React elements (no innerHTML):
 * headings, paragraphs, nested/ordered/task lists, tables, block quotes,
 * fenced code blocks with Copy / Insert actions, and inline formatting.
 */
export default function MarkdownMessage({ text, onInsertCode }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="md">
      {blocks.map((b, i) => <Block key={i} block={b} onInsertCode={onInsertCode} />)}
    </div>
  );
}

function Inline({ text }) {
  const segs = parseInline(text);
  return segs.map((s, i) => {
    let node = s.text;
    if (s.code) return <code key={i}>{s.text}</code>;
    if (s.href) {
      const safe = /^(https?:|mailto:|\/|#)/i.test(s.href) ? s.href : '#';
      return <a key={i} href={safe} target={safe.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">{s.text}</a>;
    }
    if (s.bold) node = <strong>{node}</strong>;
    if (s.italic) node = <em>{node}</em>;
    if (s.strike) node = <del>{node}</del>;
    return <React.Fragment key={i}>{node}</React.Fragment>;
  });
}

function Block({ block: b, onInsertCode }) {
  switch (b.type) {
    case 'heading': {
      const Tag = `h${Math.min(b.level, 6)}`;
      return <Tag><Inline text={b.text} /></Tag>;
    }
    case 'paragraph':
      return <p><Inline text={b.text} /></p>;
    case 'quote':
      return <blockquote><Inline text={b.text} /></blockquote>;
    case 'hr':
      return <hr />;
    case 'list':
      return <List items={b.items} />;
    case 'table':
      return (
        <div className="md-table-wrap">
          <table>
            <thead>
              <tr>{b.rows[0].map((c, i) => <th key={i} style={{ textAlign: b.align?.[i] || 'left' }}><Inline text={c} /></th>)}</tr>
            </thead>
            <tbody>
              {b.rows.slice(1).map((row, ri) => (
                <tr key={ri}>
                  {b.rows[0].map((_, ci) => <td key={ci} style={{ textAlign: b.align?.[ci] || 'left' }}><Inline text={row[ci] || ''} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'code':
      return <CodeBlock lang={b.lang} code={b.text} onInsertCode={onInsertCode} />;
    default:
      return null;
  }
}

/** Turns the flat item list (with indent levels) into nested <ul>/<ol>. */
function List({ items }) {
  const root = { children: [] };
  const stack = [{ level: -1, node: root }];
  for (const item of items) {
    const node = { ...item, children: [] };
    while (stack[stack.length - 1].level >= item.level) stack.pop();
    stack[stack.length - 1].node.children.push(node);
    stack.push({ level: item.level, node });
  }
  return <ListGroup nodes={root.children} />;
}

function ListGroup({ nodes }) {
  if (!nodes.length) return null;
  const ordered = nodes[0].ordered;
  const Tag = ordered ? 'ol' : 'ul';
  const start = ordered && nodes[0].num > 1 ? nodes[0].num : undefined;
  return (
    <Tag start={start}>
      {nodes.map((n, i) => {
        const nested = n.children.length ? <ListGroup nodes={n.children} /> : null;
        if (n.checked !== null && n.checked !== undefined) {
          return (
            <li key={i} className="is-task">
              <input type="checkbox" checked={n.checked} readOnly aria-label={n.checked ? 'done' : 'not done'} />
              <div><Inline text={n.text} />{nested}</div>
            </li>
          );
        }
        return <li key={i}><Inline text={n.text} />{nested}</li>;
      })}
    </Tag>
  );
}

function CodeBlock({ lang, code, onInsertCode }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch { /* clipboard unavailable */ }
  };
  return (
    <div className="md-code">
      <div className="md-code-head">
        <span className="md-code-lang">{lang || 'code'}</span>
        <div style={{ display: 'flex', gap: 2 }}>
          <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={copy} title="Copy code">
            {copied ? <Check size={12} color="var(--success)" /> : <Copy size={12} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          {onInsertCode && (
            <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => onInsertCode(code)} title="Insert into the active editor">
              <ArrowLeftRight size={12} /> Insert
            </button>
          )}
        </div>
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}
