'use client';
import React, { useState, useMemo } from 'react';
import { Search, Replace, ChevronDown, ChevronRight, CaseSensitive, WholeWord, Regex, X, Check } from 'lucide-react';

export default function SearchPanel({ fileSystem, onOpenFile, onReplaceInFile }) {
  const [query, setQuery] = useState('');
  const [replaceValue, setReplaceValue] = useState('');
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [expandedFiles, setExpandedFiles] = useState({});
  const [replacing, setReplacing] = useState(null);

  // ── Build search results
  const results = useMemo(() => {
    if (!query.trim()) return [];
    const files = Object.entries(fileSystem).filter(([, n]) => n.type === 'file');
    const out = [];

    for (const [path, node] of files) {
      const lines = (node.content || '').split('\n');
      const matches = [];

      lines.forEach((line, idx) => {
        let hit = false;
        try {
          if (useRegex) {
            const flags = caseSensitive ? 'g' : 'gi';
            hit = new RegExp(query, flags).test(line);
          } else {
            const haystack = caseSensitive ? line : line.toLowerCase();
            const needle   = caseSensitive ? query : query.toLowerCase();
            if (wholeWord) {
              hit = new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, caseSensitive ? 'g' : 'gi').test(line);
            } else {
              hit = haystack.includes(needle);
            }
          }
        } catch (_) {}
        if (hit) matches.push({ lineNo: idx + 1, text: line.trimStart() });
      });

      if (matches.length) out.push({ path, name: node.name, matches });
    }
    return out;
  }, [query, fileSystem, caseSensitive, wholeWord, useRegex]);

  const totalMatches = results.reduce((a, r) => a + r.matches.length, 0);

  const toggleFile = (path) =>
    setExpandedFiles(p => ({ ...p, [path]: !p[path] }));

  const handleReplaceAll = () => {
    if (!query.trim()) return;
    results.forEach(({ path }) => {
      const node = fileSystem[path];
      if (!node) return;
      let newContent;
      try {
        if (useRegex) {
          const flags = caseSensitive ? 'g' : 'gi';
          newContent = node.content.replace(new RegExp(query, flags), replaceValue);
        } else {
          const flags = caseSensitive ? 'g' : 'gi';
          const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
          newContent = node.content.replace(new RegExp(pattern, flags), replaceValue);
        }
      } catch (_) { return; }
      onReplaceInFile(path, newContent);
    });
    setReplacing('done');
    setTimeout(() => setReplacing(null), 1500);
  };

  const highlightMatch = (text) => {
    if (!query) return text;
    try {
      const flags = caseSensitive ? 'g' : 'gi';
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const parts = text.split(new RegExp(`(${useRegex ? query : escaped})`, flags));
      return parts.map((p, i) => {
        const isMatch = useRegex
          ? new RegExp(query, caseSensitive ? '' : 'i').test(p)
          : caseSensitive ? p === query : p.toLowerCase() === query.toLowerCase();
        return isMatch
          ? <mark key={i} style={s.mark}>{p}</mark>
          : <span key={i}>{p}</span>;
      });
    } catch (_) { return text; }
  };

  return (
    <div style={s.panel}>
      {/* Header */}
      <div style={s.header}>
        <span style={s.headerTitle}>SEARCH</span>
      </div>

      {/* Search Input Row */}
      <div style={s.inputSection}>
        <div style={s.inputRow}>
          <button style={s.toggleBtn} onClick={() => setReplaceOpen(o => !o)} title="Toggle Replace">
            {replaceOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          <div style={s.inputBox}>
            <Search size={13} style={s.inputIcon} />
            <input
              placeholder="Search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              style={s.input}
              spellCheck={false}
            />
            {query && (
              <button onClick={() => setQuery('')} style={s.clearBtn} title="Clear" aria-label="Clear search"><X size={12} /></button>
            )}
          <div style={s.toggleGroup}>
            <button
              style={{ ...s.optBtn, ...(caseSensitive ? s.optActive : {}) }}
              onClick={() => setCaseSensitive(v => !v)} title="Case Sensitive"
            >Aa</button>
            <button
              style={{ ...s.optBtn, ...(wholeWord ? s.optActive : {}) }}
              onClick={() => setWholeWord(v => !v)} title="Whole Word"
            >W</button>
            <button
              style={{ ...s.optBtn, ...(useRegex ? s.optActive : {}) }}
              onClick={() => setUseRegex(v => !v)} title="Use Regex"
            >.*</button>
          </div>
          </div>
        </div>

        {replaceOpen && (
          <div style={{ ...s.inputRow, marginTop: 6 }}>
            <div style={{ width: 22 }} />
            <div style={s.inputBox}>
              <Replace size={13} style={s.inputIcon} />
              <input
                placeholder="Replace"
                value={replaceValue}
                onChange={e => setReplaceValue(e.target.value)}
                style={s.input}
                spellCheck={false}
              />
            </div>
            <button
              onClick={handleReplaceAll}
              style={{ ...s.replaceAllBtn, ...(replacing === 'done' ? s.replaceAllDone : {}) }}
              title="Replace All"
            >
              {replacing === 'done' ? <Check size={13} /> : 'All'}
            </button>
          </div>
        )}

        {query && (
          <div style={s.matchCount}>
            {totalMatches === 0 ? 'No results' : `${totalMatches} result${totalMatches !== 1 ? 's' : ''} in ${results.length} file${results.length !== 1 ? 's' : ''}`}
          </div>
        )}
      </div>

      {/* Results */}
      <div style={s.results}>
        {results.map(({ path, name, matches }) => (
          <div key={path}>
            {/* File header */}
            <button style={s.fileRow} onClick={() => { toggleFile(path); onOpenFile(path); }}>
              <span style={s.fileIcon}>
                {expandedFiles[path] !== false ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </span>
              <span style={s.fileName}>{name}</span>
              <span style={s.fileDir}>{path.split('/').slice(0, -1).join('/') || '/'}</span>
              <span style={s.matchBadge}>{matches.length}</span>
            </button>

            {/* Match lines */}
            {expandedFiles[path] !== false && matches.map((m, i) => (
              <button
                key={i}
                style={s.matchRow}
                onClick={() => onOpenFile(path)}
              >
                <span style={s.lineNo}>{m.lineNo}</span>
                <span style={s.matchText}>{highlightMatch(m.text)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const s = {
  panel: {
    height: '100%', display: 'flex', flexDirection: 'column',
    backgroundColor: 'var(--bg-secondary)', overflow: 'hidden',
  },
  header: {
    height: 'var(--header-h)', display: 'flex', alignItems: 'center', padding: '0 14px',
    borderBottom: '1px solid var(--border-color)', flexShrink: 0,
  },
  headerTitle: {
    fontSize: 'var(--fs-2xs)', fontWeight: 600, color: 'var(--text-secondary)',
    letterSpacing: '0.06em', textTransform: 'uppercase',
  },
  inputSection: {
    padding: '10px 8px 6px', borderBottom: '1px solid var(--border-color)', flexShrink: 0,
  },
  inputRow: { display: 'flex', alignItems: 'center', gap: 4 },
  toggleBtn: {
    background: 'none', border: 'none', color: 'var(--text-muted)',
    cursor: 'pointer', padding: 2, display: 'flex', alignItems: 'center', flexShrink: 0,
  },
  inputBox: {
    flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', height: 'var(--control-h)',
    backgroundColor: 'var(--bg-tertiary)', border: '1px solid var(--border-color)',
    borderRadius: 'var(--radius-sm)', padding: '0 3px 0 8px', gap: 6,
  },
  inputIcon: { color: 'var(--text-muted)', flexShrink: 0 },
  input: {
    flex: 1, minWidth: 0, width: '100%', background: 'none', border: 'none', color: 'var(--text-primary)',
    fontFamily: 'inherit', fontSize: 'var(--fs-xs)', padding: 0, outline: 'none',
  },
  clearBtn: {
    background: 'none', border: 'none', color: 'var(--text-muted)',
    cursor: 'pointer', display: 'flex', padding: 2,
  },
  toggleGroup: { display: 'flex', gap: 2, flexShrink: 0 },
  optBtn: {
    width: 22, height: 22, borderRadius: 4, border: 'none', background: 'none',
    color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700,
    display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'monospace',
  },
  optActive: { backgroundColor: 'var(--color-primary-glow)', color: 'var(--color-primary)', border: '1px solid var(--border-glow)' },
  replaceAllBtn: {
    background: 'var(--bg-tertiary)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--border-color)',
    color: 'var(--text-secondary)', borderRadius: 4, padding: '3px 8px',
    fontSize: '0.75rem', cursor: 'pointer', fontWeight: 600, fontFamily: 'inherit',
    display: 'flex', alignItems: 'center',
  },
  replaceAllDone: { backgroundColor: 'var(--success-glow)', color: 'var(--success)', borderColor: 'var(--success)' },
  matchCount: { fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 6, padding: '0 4px' },
  results: { flex: 1, overflowY: 'auto' },
  fileRow: {
    width: '100%', display: 'flex', alignItems: 'center', gap: 6,
    padding: '5px 8px', background: 'none', border: 'none',
    color: 'var(--text-primary)', cursor: 'pointer', textAlign: 'left',
    fontSize: '0.82rem', fontWeight: 600,
    borderTop: '1px solid var(--border-color)',
  },
  fileIcon: { color: 'var(--text-muted)', display: 'flex' },
  fileName: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  fileDir: { fontSize: '0.72rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' },
  matchBadge: {
    minWidth: 18, height: 18, borderRadius: 10, backgroundColor: 'var(--color-primary-glow)',
    color: 'var(--color-primary)', fontSize: '0.7rem', display: 'flex', alignItems: 'center',
    justifyContent: 'center', fontWeight: 700, padding: '0 4px',
  },
  matchRow: {
    width: '100%', display: 'flex', alignItems: 'center', gap: 8,
    padding: '3px 8px 3px 26px', background: 'none', border: 'none',
    cursor: 'pointer', textAlign: 'left', color: 'var(--text-secondary)',
  },
  lineNo: { fontSize: '0.72rem', color: 'var(--text-muted)', flexShrink: 0, width: 28, textAlign: 'right' },
  matchText: { fontSize: 'var(--fs-2xs)', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  mark: { backgroundColor: 'var(--warning-glow)', color: 'var(--warning)', borderRadius: 2, boxShadow: '0 0 0 1px var(--warning-glow)' },
};
