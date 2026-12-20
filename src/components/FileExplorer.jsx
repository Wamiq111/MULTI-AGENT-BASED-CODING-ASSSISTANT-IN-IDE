'use client';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ChevronRight, ChevronDown, File, Folder, FolderOpen,
  FilePlus, FolderPlus, Trash2, Edit2, Copy, RefreshCw, Upload, UploadCloud, Download,
  FileCode, FileJson, FileText, FileTerminal, Image as ImageIcon, KeyRound, Database, Braces
} from 'lucide-react';
import { logProgress } from '../utils/progressLogger';
import JSZip from 'jszip';

// ── File-type icon & color map ─────────────────────────────────────────────
const EXT_META = {
  js: { Icon: FileCode, color: '#e8c547' },
  mjs: { Icon: FileCode, color: '#e8c547' },
  cjs: { Icon: FileCode, color: '#e8c547' },
  jsx: { Icon: FileCode, color: '#61dafb' },
  ts: { Icon: FileCode, color: '#3b8eea' },
  tsx: { Icon: FileCode, color: '#3b8eea' },
  html: { Icon: FileCode, color: '#e9663f' },
  css: { Icon: Braces, color: '#8b7cf8' },
  scss: { Icon: Braces, color: '#c6538c' },
  json: { Icon: FileJson, color: '#d6a73c' },
  md: { Icon: FileText, color: '#8a93a3' },
  txt: { Icon: FileText, color: '#8a93a3' },
  py: { Icon: FileCode, color: '#4b8bbe' },
  sql: { Icon: Database, color: '#e38c00' },
  yml: { Icon: FileText, color: '#cb4b4b' },
  yaml: { Icon: FileText, color: '#cb4b4b' },
  sh: { Icon: FileTerminal, color: '#7bc96f' },
  svg: { Icon: ImageIcon, color: '#f2a93b' },
  png: { Icon: ImageIcon, color: '#a855f7' },
  jpg: { Icon: ImageIcon, color: '#a855f7' },
  cpp: { Icon: FileCode, color: '#f34b7d' },
  c: { Icon: FileCode, color: '#7f9fbf' },
  hpp: { Icon: FileCode, color: '#f34b7d' },
  h: { Icon: FileCode, color: '#7f9fbf' },
  rs: { Icon: FileCode, color: '#dea584' },
  go: { Icon: FileCode, color: '#00add8' },
  java: { Icon: FileCode, color: '#b07219' },
  env: { Icon: KeyRound, color: '#22c55e' },
  local: { Icon: KeyRound, color: '#22c55e' },
};

const LANGUAGES = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  html: 'html', css: 'css', scss: 'scss', json: 'json', md: 'markdown', py: 'python', sql: 'sql', yml: 'yaml', yaml: 'yaml',
  sh: 'shell', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', c: 'c', h: 'c', java: 'java', go: 'go', rs: 'rust', cs: 'csharp',
  php: 'php', rb: 'ruby', kt: 'kotlin', swift: 'swift', r: 'r', lua: 'lua', pl: 'perl', dart: 'dart', scala: 'scala', xml: 'xml', svg: 'xml'
};
function getLang(name) {
  return LANGUAGES[(name.split('.').pop() || '').toLowerCase()] || 'plaintext';
}

function getExtMeta(name) {
  const ext = name.split('.').pop().toLowerCase();
  return EXT_META[ext] || { Icon: File, color: 'var(--text-muted)' };
}

// ── Context Menu ───────────────────────────────────────────────────────────
function ContextMenu({ x, y, items, onClose }) {
  const ref = useRef();

  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  return (
    <div ref={ref} className="ui-menu" style={{ left: Math.min(x, window.innerWidth - 220), top: Math.min(y, window.innerHeight - 260) }} role="menu">
      {items.map((item, i) =>
        item === 'divider' ? (
          <div key={i} className="ui-menu-divider" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            className={`ui-menu-item${item.danger ? ' is-danger' : ''}`}
            onClick={() => { item.action(); onClose(); }}
          >
            {item.icon && <item.icon size={13} />}
            <span>{item.label}</span>
            {item.shortcut && <span className="ui-menu-shortcut">{item.shortcut}</span>}
          </button>
        )
      )}
    </div>
  );
}


// ── Recursive Tree Node ────────────────────────────────────────────────────
function TreeNode({
  path, depth, fileSystem, openTabs, activeTab,
  onOpenFile, onToggleFolder, onStartCreate, onStartRename,
  onDelete, editingPath, editingValue, setEditingValue,
  onRenameSubmit, creatingIn, creatingType, creatingValue,
  setCreatingValue, onCreateSubmit, onContextMenu,
}) {
  const node = fileSystem[path];
  if (!node) return null;

  const isFolder = node.type === 'folder';
  const isActive = activeTab === path;
  const isOpen = openTabs.includes(path);
  const isEditing = editingPath === path;
  const meta = isFolder ? null : getExtMeta(node.name);

  const indentPx = depth * 12 + 6;

  const handleClick = (e) => {
    e.stopPropagation();
    if (isFolder) onToggleFolder(path);
    else onOpenFile(path);
  };

  const handleRightClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onContextMenu(e, path, isFolder);
  };

  const handleRenameKey = (e) => {
    if (e.key === 'Enter') onRenameSubmit(path);
    if (e.key === 'Escape') onRenameSubmit(null);
  };

  const handleCreateKey = (e) => {
    if (e.key === 'Enter') onCreateSubmit();
    if (e.key === 'Escape') onCreateSubmit(null);
  };

  return (
    <>
      <div
        onClick={handleClick}
        onContextMenu={handleRightClick}
        style={{ ...treeStyles.row, paddingLeft: indentPx }}
        className={`tree-row${isActive ? ' is-active' : ''}`}
        title={path}
      >
        {/* Expand arrow */}
        <span style={treeStyles.arrow}>
          {isFolder
            ? node.expanded
              ? <ChevronDown size={14} />
              : <ChevronRight size={14} />
            : <span style={{ width: 14 }} />}
        </span>

        {/* Icon */}
        {isFolder ? (
          <span style={{ ...treeStyles.icon, color: 'var(--text-muted)' }}>
            {node.expanded ? <FolderOpen size={15} /> : <Folder size={15} />}
          </span>
        ) : (
          <span style={{ ...treeStyles.icon, color: meta.color }}>
            <meta.Icon size={14} />
          </span>
        )}

        {/* Label (or inline rename input) */}
        {isEditing ? (
          <input
            autoFocus
            value={editingValue}
            onChange={e => setEditingValue(e.target.value)}
            onKeyDown={handleRenameKey}
            onBlur={() => onRenameSubmit(path)}
            style={treeStyles.inlineInput}
            onClick={e => e.stopPropagation()}
          />
        ) : (
          <span style={treeStyles.label}>
            {node.name}
          </span>
        )}

        {/* Open-in-tab dot */}
        {!isFolder && isOpen && !isActive && (
          <span style={treeStyles.openDot} />
        )}
      </div>

      {/* Inline "create" input shown as a child of this folder */}
      {isFolder && node.expanded && creatingIn === path && (
        <div style={{ ...treeStyles.row, paddingLeft: indentPx + 14 }}>
          <span style={{ ...treeStyles.icon, color: 'var(--text-muted)' }}>
            {creatingType === 'folder' ? <Folder size={15} /> : <File size={14} />}
          </span>
          <input
            autoFocus
            placeholder={creatingType === 'folder' ? 'folder name' : 'file.js'}
            value={creatingValue}
            onChange={e => setCreatingValue(e.target.value)}
            onKeyDown={handleCreateKey}
            onBlur={() => onCreateSubmit()}
            style={treeStyles.inlineInput}
            onClick={e => e.stopPropagation()}
          />
        </div>
      )}

      {/* Children */}
      {isFolder && node.expanded &&
        (node.children || []).map(childPath => (
          <TreeNode
            key={childPath}
            path={childPath}
            depth={depth + 1}
            fileSystem={fileSystem}
            openTabs={openTabs}
            activeTab={activeTab}
            onOpenFile={onOpenFile}
            onToggleFolder={onToggleFolder}
            onStartCreate={onStartCreate}
            onStartRename={onStartRename}
            onDelete={onDelete}
            editingPath={editingPath}
            editingValue={editingValue}
            setEditingValue={setEditingValue}
            onRenameSubmit={onRenameSubmit}
            creatingIn={creatingIn}
            creatingType={creatingType}
            creatingValue={creatingValue}
            setCreatingValue={setCreatingValue}
            onCreateSubmit={onCreateSubmit}
            onContextMenu={onContextMenu}
          />
        ))}
    </>
  );
}

const treeStyles = {
  row: {
    display: 'flex',
    alignItems: 'center',
    height: 24,
    margin: '0 6px',
    paddingRight: 8,
    borderRadius: 'var(--radius-sm)',
    cursor: 'pointer',
    fontSize: 'var(--fs-sm)',
    color: 'var(--text-secondary)',
    userSelect: 'none',
  },
  arrow: { width: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', flexShrink: 0, marginRight: 2 },
  icon: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 16, marginRight: 6, flexShrink: 0 },
  label: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  openDot: { width: 5, height: 5, borderRadius: '50%', backgroundColor: 'var(--text-muted)', marginLeft: 6, flexShrink: 0 },
  inlineInput: {
    flex: 1, minWidth: 0, height: 20, background: 'var(--bg-tertiary)', border: '1px solid var(--color-primary)',
    borderRadius: 'var(--radius-xs)', padding: '0 6px', color: 'var(--text-primary)', fontSize: 'var(--fs-xs)', outline: 'none'
  },
};

// ── Main FileExplorer component ─────────────────────────────────────────────
export default function FileExplorer({
  fileSystem, setFileSystem,
  openTabs, activeTab,
  onOpenFile,
  currentProject,
}) {
  const [contextMenu, setContextMenu] = useState(null); // { x, y, path, isFolder }
  const [editingPath, setEditingPath] = useState(null);
  const [editingValue, setEditingValue] = useState('');
  const [creatingIn, setCreatingIn] = useState(null);   // parent folder path
  const [creatingType, setCreatingType] = useState('file');
  const [creatingValue, setCreatingValue] = useState('');

  const closeCtx = useCallback(() => setContextMenu(null), []);

  // ── Toggle folder expand/collapse
  const handleToggleFolder = useCallback((path) => {
    setFileSystem(prev => ({
      ...prev,
      [path]: { ...prev[path], expanded: !prev[path].expanded },
    }));
  }, [setFileSystem]);

  // ── Start inline rename
  const handleStartRename = useCallback((path) => {
    setEditingPath(path);
    setEditingValue(fileSystem[path].name);
  }, [fileSystem]);

  // ── Commit rename
  const handleRenameSubmit = useCallback((path) => {
    if (!path || !editingValue.trim()) { setEditingPath(null); return; }
    const newName = editingValue.trim();
    const node = fileSystem[path];
    if (!node || newName === node.name) { setEditingPath(null); return; }

    if (/[\\/]/.test(newName)) { setEditingPath(null); return; }
    const parentPath = node.parent || '/';
    const newPath = parentPath === '/' ? `/${newName}` : `${parentPath}/${newName}`;
    if (fileSystem[newPath]) { alert(`"${newName}" already exists here.`); setEditingPath(null); return; }

    setFileSystem(prev => {
      const next = { ...prev };
      // Move the node and (for folders) its whole subtree to the new prefix
      const remap = (p) => (p === path ? newPath : p.startsWith(`${path}/`) ? newPath + p.slice(path.length) : p);
      for (const key of Object.keys(prev)) {
        if (key !== path && !key.startsWith(`${path}/`)) continue;
        const n = prev[key];
        delete next[key];
        next[remap(key)] = {
          ...n,
          ...(key === path ? { name: newName } : {}),
          parent: key === path ? n.parent : remap(n.parent),
          ...(n.children ? { children: n.children.map(remap) } : {}),
          ...(n.type === 'file' && key === path ? { language: getLang(newName), updatedAt: new Date().toISOString(), updatedBy: 'user' } : {})
        };
      }
      if (next[parentPath]) {
        next[parentPath] = {
          ...next[parentPath],
          children: (next[parentPath].children || []).map(c => (c === path ? newPath : c)),
        };
      }
      return next;
    });
    logProgress('rename', `Renamed ${node.name} → ${newName}`, newPath, 'user', currentProject?.id);
    setEditingPath(null);
  }, [editingValue, fileSystem, setFileSystem, currentProject?.id]);

  // ── Start inline create
  const handleStartCreate = useCallback((parentPath, type) => {
    // Expand parent
    setFileSystem(prev => ({
      ...prev,
      [parentPath]: { ...prev[parentPath], expanded: true },
    }));
    setCreatingIn(parentPath);
    setCreatingType(type);
    setCreatingValue('');
  }, [setFileSystem]);

  // ── Commit create
  const handleCreateSubmit = useCallback(() => {
    if (!creatingIn || !creatingValue.trim()) {
      setCreatingIn(null); setCreatingValue(''); return;
    }
    const name = creatingValue.trim();
    const newPath = creatingIn === '/' ? `/${name}` : `${creatingIn}/${name}`;

    if (fileSystem[newPath]) { setCreatingIn(null); setCreatingValue(''); return; }


    setFileSystem(prev => {
      const next = { ...prev };
      next[newPath] = creatingType === 'folder'
        ? { type: 'folder', name, parent: creatingIn, children: [], expanded: true }
        : { type: 'file', name, parent: creatingIn, content: '', language: getLang(name) };
      // Add to parent children
      next[creatingIn] = {
        ...next[creatingIn],
        children: [...(next[creatingIn].children || []), newPath],
      };
      return next;
    });

    if (creatingType === 'file') {
      logProgress('create', `Created file manually: ${name}`, newPath, 'user', currentProject?.id);
      setTimeout(() => onOpenFile(newPath), 50);
    } else {
      logProgress('create', `Created folder manually: ${name}`, newPath, 'user', currentProject?.id);
    }
    setCreatingIn(null); setCreatingValue('');
  }, [creatingIn, creatingType, creatingValue, fileSystem, onOpenFile, setFileSystem, currentProject?.id]);

  // ── File/Folder Upload Handlers ──────────────────────────────────────────
  const processFiles = useCallback(async (files) => {
    const newFiles = {};
    for (const file of files) {
      // For webkitdirectory, file.webkitRelativePath contains the full path
      // For normal files, it's just the file.name
      const pathPart = file.webkitRelativePath || file.name;
      // Add leading slash
      const fullPath = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
      const name = fullPath.split('/').pop();
      const parentDir = fullPath.split('/').slice(0, -1).join('/') || '/';


      const content = await file.text();
      newFiles[fullPath] = {
        type: 'file',
        name,
        parent: parentDir,
        content,
        language: getLang(name)
      };

      // Ensure parents exist
      let currentParent = parentDir;
      while (currentParent && currentParent !== '/') {
        if (!newFiles[currentParent] && !fileSystem[currentParent]) {
          const parentName = currentParent.split('/').pop();
          const grandParent = currentParent.split('/').slice(0, -1).join('/') || '/';
          newFiles[currentParent] = { type: 'folder', name: parentName, parent: grandParent, children: [], expanded: true };
        }
        currentParent = currentParent.split('/').slice(0, -1).join('/') || '/';
      }
    }

    setFileSystem(prev => {
      const next = { ...prev };
      // Combine files
      for (const [p, node] of Object.entries(newFiles)) {
        next[p] = node;
      }
      // Rebuild children references
      Object.keys(next).forEach(p => {
        if (next[p].type === 'folder') {
          next[p].children = Object.keys(next).filter(childPath => next[childPath].parent === p);
        }
      });
      return next;
    });
    for (const p of Object.keys(newFiles).filter(k => newFiles[k].type === 'file')) {
      logProgress('upload', `Uploaded ${p.replace(/^\//, '')}`, p, 'user', currentProject?.id);
    }
  }, [fileSystem, setFileSystem, currentProject?.id]);

  const handleFileUpload = (e) => {
    if (e.target.files) processFiles(Array.from(e.target.files));
    e.target.value = '';
  };

  const handleFolderUpload = (e) => {
    if (e.target.files) processFiles(Array.from(e.target.files));
    e.target.value = '';
  };

  // ── Download File ────────────────────────────────────────────────────────
  const handleDownloadFile = useCallback((path) => {
    const node = fileSystem[path];
    if (!node || node.type !== 'file') return;
    const blob = new Blob([node.content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = node.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    logProgress('download', `Downloaded ${node.name}`, path, 'user', currentProject?.id);
  }, [fileSystem, currentProject?.id]);

  // ── Download Zip ────────────────────────────────────────────────────────
  const handleDownloadZip = useCallback(async () => {
    const zip = new JSZip();
    Object.values(fileSystem).forEach(node => {
      if (node.type === 'file') {
        const fullPath = node.parent === '/' ? String(node.name) : String(node.parent + '/' + node.name).slice(1);
        zip.file(fullPath, node.content || '');
      }
    });
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'workspace.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    logProgress('download', 'Exported Workspace as ZIP', null, 'user', currentProject?.id);
  }, [fileSystem, currentProject?.id]);

  // ── Delete a node
  const handleDelete = useCallback((path) => {
    const nodeName = fileSystem[path]?.name || path;
    if (!window.confirm(`Delete "${nodeName}"? This cannot be undone.`)) return;
    setFileSystem(prev => {
      const next = { ...prev };
      const toDelete = [path];

      const collect = (p) => {
        if (next[p]?.children) {
          next[p].children.forEach(c => { toDelete.push(c); collect(c); });
        }
      };
      collect(path);

      const parentPath = next[path]?.parent;
      if (parentPath && next[parentPath]) {
        next[parentPath] = {
          ...next[parentPath],
          children: next[parentPath].children.filter(c => c !== path)
        };
      }

      toDelete.forEach(p => delete next[p]);
      return next;
    });
    logProgress('delete', `Deleted item: ${nodeName}`, path, 'user', currentProject?.id);
  }, [fileSystem, setFileSystem, currentProject?.id]);

  // ── Right-click context menu
  const handleContextMenu = useCallback((e, path, isFolder) => {
    e.preventDefault();
    const menuItems = isFolder ? [
      { label: 'New File', icon: FilePlus, action: () => handleStartCreate(path, 'file') },
      { label: 'New Folder', icon: FolderPlus, action: () => handleStartCreate(path, 'folder') },
      'divider',
      { label: 'Rename', icon: Edit2, action: () => handleStartRename(path) },
      { label: 'Delete', icon: Trash2, danger: true, action: () => handleDelete(path) },
      'divider',
      { label: 'Copy Path', icon: Copy, action: () => navigator.clipboard.writeText(path) },
    ] : [
      { label: 'Open File', icon: File, action: () => onOpenFile(path) },
      { label: 'Download', icon: Download, action: () => handleDownloadFile(path) },
      'divider',
      { label: 'Rename', icon: Edit2, action: () => handleStartRename(path) },
      { label: 'Delete', icon: Trash2, danger: true, action: () => handleDelete(path) },
      'divider',
      { label: 'Copy Path', icon: Copy, action: () => navigator.clipboard.writeText(path) },
    ];
    setContextMenu({ x: e.clientX, y: e.clientY, items: menuItems });
  }, [handleStartCreate, handleStartRename, handleDelete, handleDownloadFile, onOpenFile]);

  // Right-click on blank area
  const handleBlankRightClick = (e) => {
    e.preventDefault();
    setContextMenu({
      x: e.clientX, y: e.clientY,
      items: [
        { label: 'New File', icon: FilePlus, action: () => handleStartCreate('/', 'file') },
        { label: 'New Folder', icon: FolderPlus, action: () => handleStartCreate('/', 'folder') },
        'divider',
        { label: 'Refresh', icon: RefreshCw, action: () => { } },
      ],
    });
  };

  const rootChildren = fileSystem['/']?.children || [];

  return (
    <div style={explorerStyles.panel} onContextMenu={handleBlankRightClick}>
      {/* Header */}
      <div className="ui-panel-header">
        <span className="ui-panel-title">Explorer</span>
        <div style={{ display: 'flex', gap: 1 }}>
          <button type="button" className="ui-icon-btn ui-icon-btn--sm" title="New file" aria-label="New file" onClick={() => handleStartCreate('/', 'file')}>
            <FilePlus size={14} />
          </button>
          <button type="button" className="ui-icon-btn ui-icon-btn--sm" title="New folder" aria-label="New folder" onClick={() => handleStartCreate('/', 'folder')}>
            <FolderPlus size={14} />
          </button>
          <label className="ui-icon-btn ui-icon-btn--sm" title="Upload files" style={{ cursor: 'pointer' }}>
            <Upload size={14} />
            <input type="file" multiple style={{ display: 'none' }} onChange={handleFileUpload} />
          </label>
          <label className="ui-icon-btn ui-icon-btn--sm" title="Upload folder" style={{ cursor: 'pointer' }}>
            <UploadCloud size={14} />
            <input type="file" webkitdirectory="" directory="" style={{ display: 'none' }} onChange={handleFolderUpload} />
          </label>
          <button type="button" className="ui-icon-btn ui-icon-btn--sm" title="Download workspace (.zip)" aria-label="Download workspace" onClick={handleDownloadZip}>
            <Download size={14} />
          </button>
        </div>
      </div>

      {/* Tree */}
      <div style={explorerStyles.tree}>
        {/* Project root section label */}
        <div style={explorerStyles.rootRow} title={currentProject ? `Project root: ${currentProject.name}` : 'Workspace root'}>
          <ChevronDown size={14} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
            {currentProject?.name || 'Workspace'}
          </span>
          <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>{rootChildren.length}</span>
        </div>

        {rootChildren.length === 0 && creatingIn !== '/' && (
          <div className="ui-empty" style={{ padding: '24px 16px' }}>
            <div className="ui-empty-title">No files yet</div>
            <p>Create a file, upload a folder, or ask the agents to build something.</p>
            <button type="button" className="ui-btn ui-btn--sm" style={{ marginTop: 6 }} onClick={() => handleStartCreate('/', 'file')}>
              <FilePlus size={12} /> New file
            </button>
          </div>
        )}

        {/* Root inline create (when creatingIn is '/') */}
        {creatingIn === '/' && (
          <div style={{ ...treeStyles.row, paddingLeft: 22 }}>
            <span style={{ ...treeStyles.icon, color: 'var(--text-muted)' }}>
              {creatingType === 'folder' ? <Folder size={15} /> : <File size={14} />}
            </span>
            <input
              autoFocus
              placeholder={creatingType === 'folder' ? 'folder name' : 'file.js'}
              value={creatingValue}
              onChange={e => setCreatingValue(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleCreateSubmit();
                if (e.key === 'Escape') { setCreatingIn(null); setCreatingValue(''); }
              }}
              onBlur={handleCreateSubmit}
              style={{ ...treeStyles.inlineInput, flex: 1 }}
            />
          </div>
        )}

        {rootChildren.map(childPath => (
          <TreeNode
            key={childPath}
            path={childPath}
            depth={0}
            fileSystem={fileSystem}
            openTabs={openTabs}
            activeTab={activeTab}
            onOpenFile={onOpenFile}
            onToggleFolder={handleToggleFolder}
            onStartCreate={handleStartCreate}
            onStartRename={handleStartRename}
            onDelete={handleDelete}
            editingPath={editingPath}
            editingValue={editingValue}
            setEditingValue={setEditingValue}
            onRenameSubmit={handleRenameSubmit}
            creatingIn={creatingIn}
            creatingType={creatingType}
            creatingValue={creatingValue}
            setCreatingValue={setCreatingValue}
            onCreateSubmit={handleCreateSubmit}
            onContextMenu={handleContextMenu}
          />
        ))}
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={closeCtx}
        />
      )}
    </div>
  );
}

const explorerStyles = {
  panel: { height: '100%', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-secondary)', overflow: 'hidden', userSelect: 'none' },
  tree: { flex: 1, overflowY: 'auto', padding: '4px 0 12px' },
  rootRow: {
    display: 'flex', alignItems: 'center', gap: 4, height: 24, padding: '0 12px 0 8px', marginBottom: 2,
    fontSize: 'var(--fs-2xs)', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-secondary)'
  },
};
