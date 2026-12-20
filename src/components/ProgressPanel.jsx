'use client';
import React, { useState, useEffect, useMemo } from 'react';
import {
  Activity, FilePlus, FileEdit, Trash2, Bot, User, Download, Upload, Search, X, FileCode,
  RotateCcw, Play, PencilLine, ArrowDownUp, Files as FilesIcon
} from 'lucide-react';
import { getProgressLogs, clearProgressLogs, formatDateTime, formatRelative } from '../utils/progressLogger';

const ACTION_META = {
  create: { icon: FilePlus, color: 'var(--success)', label: 'Created' },
  edit: { icon: FileEdit, color: 'var(--warning)', label: 'Edited' },
  delete: { icon: Trash2, color: 'var(--error)', label: 'Deleted' },
  rename: { icon: PencilLine, color: 'var(--info)', label: 'Renamed' },
  upload: { icon: Upload, color: 'var(--info)', label: 'Uploaded' },
  download: { icon: Download, color: 'var(--color-accent)', label: 'Exported' },
  run: { icon: Play, color: 'var(--color-primary-light)', label: 'Ran' },
  ai_task: { icon: Bot, color: 'var(--color-primary-light)', label: 'Agent' }
};

const formatSize = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

const dayLabel = (iso) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
};

export default function ProgressPanel({ currentProject, fileSystem = {}, onOpenFile }) {
  const [tab, setTab] = useState('files'); // 'files' | 'activity'
  const [logs, setLogs] = useState([]);
  const [filter, setFilter] = useState('all'); // all | ai | user
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('updated'); // updated | created | name | size
  const [, setTick] = useState(0);

  useEffect(() => {
    const fetchLogs = () => setLogs([...getProgressLogs(currentProject?.id)].reverse());
    fetchLogs();
    window.addEventListener('ide_progress_updated', fetchLogs);
    return () => window.removeEventListener('ide_progress_updated', fetchLogs);
  }, [currentProject?.id]);

  // Keep relative times ("3m ago") fresh
  useEffect(() => {
    const t = setInterval(() => setTick(x => x + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const files = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = Object.entries(fileSystem)
      .filter(([, n]) => n?.type === 'file')
      .map(([path, n]) => ({
        path,
        name: n.name || path.split('/').pop(),
        size: new Blob([n.content || '']).size,
        lines: (n.content || '').split('\n').length,
        createdAt: n.createdAt,
        updatedAt: n.updatedAt || n.createdAt,
        updatedBy: n.updatedBy || 'user'
      }))
      .filter(f => !q || f.path.toLowerCase().includes(q))
      .filter(f => filter === 'all' || (filter === 'ai' ? f.updatedBy === 'ai' : f.updatedBy !== 'ai'));
    const cmp = {
      updated: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''),
      created: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
      name: (a, b) => a.path.localeCompare(b.path),
      size: (a, b) => b.size - a.size
    }[sort];
    return list.sort(cmp);
  }, [fileSystem, query, filter, sort]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter(log => {
      const isAI = log.author === 'ai' || log.action === 'ai_task';
      if (filter === 'ai' && !isAI) return false;
      if (filter === 'user' && isAI) return false;
      if (q && !`${log.message} ${log.details || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, filter, query]);

  const grouped = useMemo(() => {
    const groups = [];
    for (const log of filteredLogs) {
      const label = dayLabel(log.lastTimestamp || log.timestamp);
      if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, items: [] });
      groups[groups.length - 1].items.push(log);
    }
    return groups;
  }, [filteredLogs]);

  const totalFiles = Object.values(fileSystem).filter(n => n?.type === 'file').length;
  const aiCount = logs.filter(l => l.author === 'ai' || l.action === 'ai_task').length;

  const handleClear = () => {
    if (!window.confirm('Clear the activity history for this project? File timestamps are kept.')) return;
    clearProgressLogs(currentProject?.id);
  };

  const openable = (p) => typeof p === 'string' && p.startsWith('/') && fileSystem[p]?.type === 'file';

  return (
    <div className="side-panel">
      <div className="ui-panel-header">
        <span className="ui-panel-title">Progress</span>
        {tab === 'activity' && logs.length > 0 && (
          <button type="button" onClick={handleClear} className="ui-icon-btn ui-icon-btn--sm" title="Clear activity history" aria-label="Clear activity history">
            <RotateCcw size={13} />
          </button>
        )}
      </div>

      <div style={st.toolbar}>
        <div style={st.segment} role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'files'} onClick={() => setTab('files')} style={tab === 'files' ? st.segActive : st.seg}>
            <FilesIcon size={12} /> Files <span style={st.count}>{totalFiles}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'activity'} onClick={() => setTab('activity')} style={tab === 'activity' ? st.segActive : st.seg}>
            <Activity size={12} /> Activity <span style={st.count}>{logs.length}</span>
          </button>
        </div>

        <div style={{ position: 'relative' }}>
          <Search size={12} style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }} />
          <input
            className="ui-input"
            style={{ width: '100%', paddingLeft: 26, paddingRight: query ? 26 : 10 }}
            placeholder={tab === 'files' ? 'Filter files…' : 'Filter activity…'}
            value={query}
            onChange={e => setQuery(e.target.value)}
            aria-label="Filter"
          />
          {query && (
            <button type="button" className="ui-icon-btn ui-icon-btn--sm" style={{ position: 'absolute', right: 2, top: 2 }} onClick={() => setQuery('')} aria-label="Clear filter"><X size={12} /></button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
          {[['all', 'All'], ['ai', 'Agents'], ['user', 'You']].map(([id, label]) => (
            <button key={id} type="button" onClick={() => setFilter(id)} className={`ui-badge${filter === id ? ' ui-badge--accent' : ''}`} style={{ cursor: 'pointer' }}>
              {id === 'ai' && <Bot size={10} />}{id === 'user' && <User size={10} />}{label}
              {id === 'ai' && tab === 'activity' ? ` ${aiCount}` : ''}
            </button>
          ))}
          {tab === 'files' && (
            <label style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 4, fontSize: 'var(--fs-2xs)', color: 'var(--text-muted)' }}>
              <ArrowDownUp size={11} />
              <select className="ui-select" style={{ height: 22, fontSize: 'var(--fs-2xs)', paddingRight: 22 }} value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort files">
                <option value="updated">Last modified</option>
                <option value="created">Created</option>
                <option value="name">Name</option>
                <option value="size">Size</option>
              </select>
            </label>
          )}
        </div>
      </div>

      <div className="side-panel-body" style={{ gap: 4, padding: '6px 8px 12px' }}>
        {tab === 'files' && (
          files.length === 0 ? (
            <div className="ui-empty">
              <div className="ui-empty-icon"><FileCode size={18} /></div>
              <div className="ui-empty-title">{totalFiles ? 'No files match' : 'No files yet'}</div>
              <p>Files you or the agents create appear here with their created and modified times.</p>
            </div>
          ) : files.map(f => (
            <button key={f.path} type="button" onClick={() => onOpenFile?.(f.path)} style={st.fileRow} title={`Open ${f.path}`}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <FileCode size={13} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                <span style={st.filePath}>{f.path.replace(/^\//, '')}</span>
                <span className={`ui-badge${f.updatedBy === 'ai' ? ' ui-badge--accent' : ''}`} style={{ marginLeft: 'auto', height: 18 }}>
                  {f.updatedBy === 'ai' ? <Bot size={10} /> : <User size={10} />}{f.updatedBy === 'ai' ? 'Agent' : 'You'}
                </span>
              </div>
              <div style={st.fileMeta}>
                <span title={f.updatedAt}>Modified {formatDateTime(f.updatedAt)}</span>
                <span style={{ color: 'var(--text-disabled)' }}>·</span>
                <span>{formatRelative(f.updatedAt)}</span>
              </div>
              <div style={st.fileMeta}>
                <span title={f.createdAt}>Created {formatDateTime(f.createdAt)}</span>
                <span style={{ marginLeft: 'auto' }}>{f.lines} lines · {formatSize(f.size)}</span>
              </div>
            </button>
          ))
        )}

        {tab === 'activity' && (
          grouped.length === 0 ? (
            <div className="ui-empty">
              <div className="ui-empty-icon"><Activity size={18} /></div>
              <div className="ui-empty-title">No activity yet</div>
              <p>Every file you or the agents create, edit, upload, export or delete is recorded here with its date and time.</p>
            </div>
          ) : grouped.map(group => (
            <div key={group.label}>
              <div style={st.dayLabel}>{group.label}</div>
              {group.items.map(log => {
                const isAI = log.author === 'ai' || log.action === 'ai_task';
                const meta = ACTION_META[log.action] || ACTION_META.edit;
                const Icon = meta.icon;
                const ts = log.lastTimestamp || log.timestamp;
                return (
                  <div key={log.id} style={st.logRow}>
                    <div style={{ ...st.logIcon, color: meta.color }}><Icon size={13} /></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={st.logMessage}>
                        {log.message}
                        {log.count > 1 && <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}> ×{log.count}</span>}
                      </div>
                      <div style={st.logMeta}>
                        <span title={ts}>{new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                        <span style={{ color: 'var(--text-disabled)' }}>·</span>
                        <span style={{ color: isAI ? 'var(--color-primary-light)' : 'var(--text-secondary)' }}>{isAI ? 'Agent' : 'You'}</span>
                        {log.details && (
                          openable(log.details)
                            ? <button type="button" onClick={() => onOpenFile?.(log.details)} style={st.linkBtn} title="Open file">{log.details}</button>
                            : <span style={st.detailText}>{log.details}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const st = {
  toolbar: { display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 10px', borderBottom: '1px solid var(--border-color)', flexShrink: 0 },
  segment: { display: 'flex', padding: 2, gap: 2, borderRadius: 'var(--radius-md)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)' },
  seg: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, height: 24, border: 'none', borderRadius: 'var(--radius-sm)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 'var(--fs-2xs)', fontWeight: 500 },
  segActive: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, height: 24, border: 'none', borderRadius: 'var(--radius-sm)', background: 'var(--bg-active)', color: 'var(--text-primary)', fontSize: 'var(--fs-2xs)', fontWeight: 600, boxShadow: 'var(--shadow-sm)' },
  count: { color: 'var(--text-muted)', fontWeight: 500 },
  fileRow: {
    display: 'flex', flexDirection: 'column', gap: 3, width: '100%', padding: '7px 8px', borderRadius: 'var(--radius-sm)',
    background: 'transparent', border: 'none', textAlign: 'left', color: 'var(--text-primary)', cursor: 'pointer'
  },
  filePath: { fontSize: 'var(--fs-xs)', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  fileMeta: { display: 'flex', flexWrap: 'wrap', columnGap: 5, fontSize: 'var(--fs-2xs)', color: 'var(--text-muted)', paddingLeft: 19 },
  dayLabel: { position: 'sticky', top: -6, zIndex: 1, padding: '8px 4px 4px', fontSize: 'var(--fs-2xs)', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-muted)', background: 'var(--bg-secondary)' },
  logRow: { display: 'flex', gap: 8, padding: '6px 4px', borderRadius: 'var(--radius-sm)' },
  logIcon: { width: 24, height: 24, borderRadius: 'var(--radius-sm)', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-tertiary)', flexShrink: 0 },
  logMessage: { fontSize: 'var(--fs-xs)', color: 'var(--text-primary)', fontWeight: 500, lineHeight: 1.4, wordBreak: 'break-word' },
  logMeta: { display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', marginTop: 2, fontSize: 'var(--fs-2xs)', color: 'var(--text-muted)' },
  linkBtn: { background: 'none', border: 'none', padding: 0, color: 'var(--color-primary-light)', fontSize: 'var(--fs-2xs)', fontFamily: 'var(--font-mono)', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 2, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  detailText: { fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }
};
