'use client';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import Navbar from './Navbar';
import ActivityBar from './ActivityBar';
import FileExplorer from './FileExplorer';
import EditorPanel from './EditorPanel';
import AgentPanel from './AgentPanel';
import StatusBar from './StatusBar';
import dynamic from 'next/dynamic';
import { logProgress } from '../utils/progressLogger';

// Sidebar panels load on first use, keeping the first paint of the IDE light
const PanelLoading = () => <div style={{ display: 'grid', placeItems: 'center', height: '100%', minHeight: 120 }}><span className="ui-spinner" /></div>;
const lazyPanel = (loader) => dynamic(loader, { ssr: false, loading: PanelLoading });
const SearchPanel = lazyPanel(() => import('./SearchPanel'));
const ProgressPanel = lazyPanel(() => import('./ProgressPanel'));
const ProjectManager = lazyPanel(() => import('./ProjectManager'));
const DatabasePanel = lazyPanel(() => import('./DatabasePanel'));
import { saveProjectFiles, loadProjectFiles } from '../supabaseClient';

// ── Initial Virtual Filesystem (Clean, empty workspace) ──────────────────────
const INITIAL_FILESYSTEM = {
  '/': {
    type: 'folder', name: 'root',
    children: [], expanded: true
  }
};

const FS_STORAGE_KEY = 'ai_filesystem_v2';

function GitPlaceholder() {
  return (
    <div style={ph.wrap}>
      <span style={ph.icon}>⎇</span>
      <p style={ph.title}>Source Control</p>
      <p style={ph.sub}>Git integration is planned for a future milestone.</p>
    </div>
  );
}

function ExtPlaceholder() {
  return (
    <div style={ph.wrap}>
      <span style={ph.icon}>📦</span>
      <p style={ph.title}>Extensions</p>
      <p style={ph.sub}>Extension marketplace coming soon!</p>
    </div>
  );
}

const ph = {
  wrap: { height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10, backgroundColor: 'var(--bg-secondary)' },
  icon: { fontSize: '2.5rem' },
  title: { fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-secondary)', margin: 0 },
  sub: { fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', margin: 0, lineHeight: 1.5 },
};

// ── Main Workspace ────────────────────────────────────────────────────────
export default function Workspace({ user, profile, isDemoMode, onLogout, currentProject, onProjectSwitch, onProjectCreate }) {
  const [fileSystem, setFileSystem] = useState(() => {
    try {
      const saved = localStorage.getItem(FS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : INITIAL_FILESYSTEM;
    } catch {
      return INITIAL_FILESYSTEM;
    }
  });

  const [openTabs, setOpenTabs] = useState(['/src/main.js']);
  const [activeTab, setActiveTab] = useState('/src/main.js');
  const [sidebarView, setSidebarView] = useState('explorer');
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [agentWidth, setAgentWidth] = useState(400);
  const [cursorPos, setCursorPos] = useState({ line: 1, column: 1 });
  const [markerCounts, setMarkerCounts] = useState({ errors: 0, warnings: 0 });
  const [ideZoom, setIdeZoom] = useState(1);
  const [fsLoading, setFsLoading] = useState(false);

  // Latest file tree for callbacks that outlive a render (agent progress arrives while a request is running)
  const fileSystemRef = useRef(fileSystem);
  fileSystemRef.current = fileSystem;
  const dragging = useRef(false);
  const draggingAgent = useRef(false);
  const dragStartX = useRef(0);
  const widthAtDragStart = useRef(0);
  const saveTimer = useRef(null);

  // ── Load filesystem when project changes ─────────────────────────────
  useEffect(() => {
    if (!currentProject?.id || isDemoMode) {
      const saved = localStorage.getItem(FS_STORAGE_KEY);
      setFileSystem(saved ? JSON.parse(saved) : INITIAL_FILESYSTEM);
      return;
    }

    const loadFS = async () => {
      setFsLoading(true);
      const { data } = await loadProjectFiles(currentProject.id);
      if (data && Object.keys(data).length > 0) {
        setFileSystem(data);
      } else {
        // Clean, empty starter workspace
        const projectStarterFS = {
          '/': {
            type: 'folder', name: 'root',
            children: [], expanded: true
          }
        };

        setFileSystem(projectStarterFS);
        await saveProjectFiles(currentProject.id, projectStarterFS);
      }

      const fileKeys = Object.keys(data || {}).filter(k => (data || {})[k]?.type === 'file');
      if (fileKeys.length > 0) {
        setOpenTabs([fileKeys[0]]);
        setActiveTab(fileKeys[0]);
      } else {
        setOpenTabs([]);
        setActiveTab(null);
      }
      // Automatically switch to explorer view so user sees project folder & files
      setSidebarView('explorer');
      setFsLoading(false);
    };
    loadFS();
  }, [currentProject?.id, isDemoMode]);

  // ── Persist filesystem on every change (debounced) ───────────────────
  useEffect(() => {
    try { localStorage.setItem(FS_STORAGE_KEY, JSON.stringify(fileSystem)); } catch { }

    // Debounce DB save
    if (currentProject?.id && !isDemoMode) {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        saveProjectFiles(currentProject.id, fileSystem).catch(() => {});
      }, 2000);
    }

    const zoom = parseFloat(localStorage.getItem('ide_zoom')) || 1;
    setIdeZoom(zoom);
    const handleZoomUpdate = () => setIdeZoom(parseFloat(localStorage.getItem('ide_zoom')) || 1);
    window.addEventListener('ide_zoom_updated', handleZoomUpdate);
    return () => window.removeEventListener('ide_zoom_updated', handleZoomUpdate);
  }, [fileSystem, currentProject?.id, isDemoMode]);

  // ── File timestamps: stamp createdAt / updatedAt for changes from any source ──
  // (typing, uploads, terminal output, renames). Agent writes stamp themselves as 'ai'.
  // Debounced so typing does not cause an extra render per keystroke.
  const stampSnapshotRef = useRef(null);
  useEffect(() => { stampSnapshotRef.current = null; }, [currentProject?.id]);
  useEffect(() => {
    const t = setTimeout(() => {
      setFileSystem(prev => {
        const snap = stampSnapshotRef.current;
        const now = new Date().toISOString();
        let changed = false;
        const next = { ...prev };
        for (const [p, node] of Object.entries(prev)) {
          if (node?.type !== 'file') continue;
          const before = snap?.[p];
          if (!node.createdAt) {
            next[p] = { ...node, createdAt: before?.createdAt || now, updatedAt: node.updatedAt || now, updatedBy: node.updatedBy || 'user' };
            changed = true;
          } else if (before && before.content !== node.content && before.updatedAt === node.updatedAt) {
            next[p] = { ...node, updatedAt: now, updatedBy: 'user' };
            changed = true;
          }
        }
        const result = changed ? next : prev;
        stampSnapshotRef.current = result;
        return result;
      });
    }, 700);
    return () => clearTimeout(t);
  }, [fileSystem]);

  useEffect(() => {
    const handleOpenDb = () => setSidebarView('database');
    const handleSetSidebar = (e) => e.detail?.view && setSidebarView(e.detail.view);
    window.addEventListener('open_database_view', handleOpenDb);
    window.addEventListener('ide_set_sidebar', handleSetSidebar);
    return () => {
      window.removeEventListener('open_database_view', handleOpenDb);
      window.removeEventListener('ide_set_sidebar', handleSetSidebar);
    };
  }, []);

  const handleOpenFile = useCallback((path) => {
    if (!fileSystem[path] || fileSystem[path].type !== 'file') return;
    setOpenTabs(prev => prev.includes(path) ? prev : [...prev, path]);
    setActiveTab(path);
  }, [fileSystem]);

  // Agent panel file chips → open the file in the editor
  useEffect(() => {
    const onOpen = (e) => {
      const raw = e.detail?.path;
      if (!raw) return;
      handleOpenFile(raw.startsWith('/') ? raw : `/${raw}`);
    };
    window.addEventListener('ide_open_file', onOpen);
    return () => window.removeEventListener('ide_open_file', onOpen);
  }, [handleOpenFile]);

  const handleReplaceInFile = useCallback((path, newContent) => {
    setFileSystem(prev => ({ ...prev, [path]: { ...prev[path], content: newContent } }));
  }, []);

  // ── Drag Resize ───────────────────────────────────────────────────────
  const handleDragMouseDown = (e) => {
    e.preventDefault(); dragging.current = true;
    dragStartX.current = e.clientX; widthAtDragStart.current = sidebarWidth;
    document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
  };

  const handleAgentDragMouseDown = (e) => {
    e.preventDefault(); draggingAgent.current = true;
    dragStartX.current = e.clientX; widthAtDragStart.current = agentWidth;
    document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
  };

  useEffect(() => {
    const onMove = (e) => {
      if (dragging.current) {
        setSidebarWidth(Math.max(160, Math.min(500, widthAtDragStart.current + (e.clientX - dragStartX.current) / ideZoom)));
      } else if (draggingAgent.current) {
        setAgentWidth(Math.max(300, Math.min(800, widthAtDragStart.current + (dragStartX.current - e.clientX) / ideZoom)));
      }
    };
    const onUp = () => {
      dragging.current = false; draggingAgent.current = false;
      document.body.style.cursor = ''; document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, [ideZoom]);

  // ── Workspace API for Agents ──────────────────────────────────────────
  const LANG_MAP = {
    js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
    html: 'html', css: 'css', json: 'json', md: 'markdown', py: 'python',
    sql: 'sql', yml: 'yaml', yaml: 'yaml', sh: 'shell', txt: 'plaintext',
    svg: 'xml', xml: 'xml'
  };

  const ensureDirectoryHierarchy = (fsObj, dirPath) => {
    if (!dirPath || dirPath === '/' || dirPath === '.') return;
    const parts = dirPath.split('/').filter(Boolean);
    let currentPath = '';
    for (let i = 0; i < parts.length; i++) {
      const parentPath = currentPath === '' ? '/' : currentPath;
      currentPath = `${parentPath === '/' ? '' : parentPath}/${parts[i]}`;
      if (!fsObj[currentPath]) {
        fsObj[currentPath] = {
          type: 'folder',
          name: parts[i],
          parent: parentPath,
          expanded: true,
          children: []
        };
        if (fsObj[parentPath]) {
          if (!fsObj[parentPath].children) fsObj[parentPath].children = [];
          if (!fsObj[parentPath].children.includes(currentPath)) {
            fsObj[parentPath].children.push(currentPath);
          }
        }
      }
    }
  };

  const workspaceAPI = {
    listFiles: () => Object.keys(fileSystem),
    readFile: (path) => {
      const norm = path.startsWith('/') ? path : `/${path}`;
      return fileSystem[norm]?.content ?? fileSystem[path]?.content ?? null;
    },
    createFile: (pathArg, content) => {
      const norm = pathArg.startsWith('/') ? pathArg : `/${pathArg}`;
      const name = norm.split('/').pop();
      const parentDir = norm.split('/').slice(0, -1).join('/') || '/';
      const ext = name.split('.').pop().toLowerCase();

      setFileSystem(prev => {
        const next = { ...prev };
        ensureDirectoryHierarchy(next, parentDir);
        const now = new Date().toISOString();
        next[norm] = {
          type: 'file',
          name,
          parent: parentDir,
          content,
          language: LANG_MAP[ext] || 'plaintext',
          createdAt: now,
          updatedAt: now,
          updatedBy: 'ai'
        };
        if (next[parentDir]) {
          if (!next[parentDir].children) next[parentDir].children = [];
          if (!next[parentDir].children.includes(norm)) {
            next[parentDir].children.push(norm);
          }
        }
        return next;
      });
      logProgress('create', `AI created file: ${name}`, norm, 'ai', currentProject?.id);
      return true;
    },
    updateFile: (pathArg, content) => {
      const norm = pathArg.startsWith('/') ? pathArg : `/${pathArg}`;
      const name = norm.split('/').pop();
      const parentDir = norm.split('/').slice(0, -1).join('/') || '/';
      const ext = name.split('.').pop().toLowerCase();

      setFileSystem(prev => {
        const next = { ...prev };
        ensureDirectoryHierarchy(next, parentDir);
        next[norm] = {
          type: 'file',
          name,
          parent: parentDir,
          content,
          language: LANG_MAP[ext] || 'plaintext',
          ...(next[norm] || {})
        };
        next[norm].content = content;
        next[norm].createdAt = next[norm].createdAt || new Date().toISOString();
        next[norm].updatedAt = new Date().toISOString();
        next[norm].updatedBy = 'ai';
        if (next[parentDir]) {
          if (!next[parentDir].children) next[parentDir].children = [];
          if (!next[parentDir].children.includes(norm)) {
            next[parentDir].children.push(norm);
          }
        }
        return next;
      });
      logProgress('edit', `AI updated file: ${name}`, norm, 'ai', currentProject?.id);
      return true;
    },
    syncModifiedFiles: (filesMap = {}) => {
      if (!filesMap || Object.keys(filesMap).length === 0) return;
      const now = new Date().toISOString();
      const entries = Object.entries(filesMap).map(([rawPath, content]) => [
        rawPath.startsWith('/') ? rawPath : `/${rawPath}`,
        typeof content === 'string' ? content : String(content ?? '')
      ]);
      // Computed up-front: values assigned inside a state updater are not available synchronously
      const firstHtml = entries.map(([p]) => p).find(p => p.endsWith('.html')) || null;

      // One activity entry per file, so the timeline shows exactly what the agent touched
      for (const [norm, content] of entries) {
        const existing = fileSystemRef.current[norm];
        if (!existing) logProgress('create', `Agent created ${norm.replace(/^\//, '')}`, norm, 'ai', currentProject?.id);
        else if (existing.content !== content) logProgress('edit', `Agent updated ${norm.replace(/^\//, '')}`, norm, 'ai', currentProject?.id);
      }

      setFileSystem(prev => {
        const next = { ...prev };
        if (!next['/']) {
          next['/'] = { type: 'folder', name: 'root', children: [], expanded: true };
        }

        for (const [norm, content] of entries) {
          const name = norm.split('/').pop();
          const parentDir = norm.split('/').slice(0, -1).join('/') || '/';
          const ext = name.split('.').pop().toLowerCase();
          const before = prev[norm];

          ensureDirectoryHierarchy(next, parentDir);

          next[norm] = {
            type: 'file',
            name,
            parent: parentDir,
            content,
            language: LANG_MAP[ext] || 'plaintext',
            createdAt: before?.createdAt || now,
            updatedAt: before && before.content === content ? before.updatedAt || now : now,
            updatedBy: before && before.content === content ? before.updatedBy || 'ai' : 'ai'
          };

          if (next[parentDir]) {
            if (!next[parentDir].children) next[parentDir].children = [];
            if (!next[parentDir].children.includes(norm)) {
              next[parentDir].children = [...next[parentDir].children, norm];
            }
          }
        }
        return next;
      });

      // If index.html was created/updated, switch to it or the first html file
      const preferredTab = filesMap['/index.html'] !== undefined ? '/index.html'
        : filesMap['index.html'] !== undefined ? '/index.html'
        : firstHtml;

      if (preferredTab) {
        setOpenTabs(tabs => tabs.includes(preferredTab) ? tabs : [...tabs, preferredTab]);
        // Only jump to the page when it is new, so repeated live updates never steal the user's focus
        if (!fileSystemRef.current[preferredTab]) setActiveTab(preferredTab);
      }
    }
  };

  const activeNode = fileSystem[activeTab];
  const language = activeNode?.language || 'plaintext';
  const editorContent = activeNode?.content || '';

  return (
    <div style={{ ...s.root, zoom: ideZoom, width: `${100 / ideZoom}vw`, height: `${100 / ideZoom}vh` }}>
      <Navbar
        user={user}
        profile={profile}
        isDemoMode={isDemoMode}
        onLogout={onLogout}
        currentProject={currentProject}
        fileSystem={fileSystem}
      />

      <div style={s.body}>
        <ActivityBar activeView={sidebarView} setActiveView={setSidebarView} />

        {sidebarView && (
          <>
            <div style={{ ...s.sidebar, width: sidebarWidth }}>
              {sidebarView === 'explorer' && (
                <FileExplorer
                  fileSystem={fileSystem}
                  setFileSystem={setFileSystem}
                  openTabs={openTabs}
                  activeTab={activeTab}
                  onOpenFile={handleOpenFile}
                  currentProject={currentProject}
                />
              )}
              {sidebarView === 'search' && (
                <SearchPanel
                  fileSystem={fileSystem}
                  onOpenFile={handleOpenFile}
                  onReplaceInFile={handleReplaceInFile}
                />
              )}
              {sidebarView === 'progress' && (
                <ProgressPanel
                  currentProject={currentProject}
                  fileSystem={fileSystem}
                  onOpenFile={handleOpenFile}
                />
              )}
              {sidebarView === 'projects' && (
                <ProjectManager
                  user={user}
                  currentProject={currentProject}
                  onProjectSwitch={onProjectSwitch}
                  onProjectCreate={onProjectCreate}
                />
              )}
              {sidebarView === 'database' && (
                <DatabasePanel
                  user={user}
                  currentProject={currentProject}
                  onOpenFile={handleOpenFile}
                />
              )}
            </div>
            <div onMouseDown={handleDragMouseDown} className="ide-resizer" role="separator" aria-orientation="vertical" title="Drag to resize" />
          </>
        )}

        <div style={s.editorArea}>
          {fsLoading ? (
            <div style={s.fsLoader}>
              <div style={s.fsSpinner} />
              <span>Loading project files...</span>
            </div>
          ) : (
            <EditorPanel
              user={user}
              isDemoMode={isDemoMode}
              fileSystem={fileSystem}
              setFileSystem={setFileSystem}
              openTabs={openTabs}
              setOpenTabs={setOpenTabs}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              onCursorChange={setCursorPos}
              onMarkersChange={setMarkerCounts}
              currentProject={currentProject}
            />
          )}
        </div>

        <div onMouseDown={handleAgentDragMouseDown} className="ide-resizer" role="separator" aria-orientation="vertical" title="Drag to resize agent panel" />

        <div style={{ ...s.agentArea, width: agentWidth }}>
          <AgentPanel
            editorContent={editorContent}
            activeFile={activeTab}
            workspaceAPI={workspaceAPI}
            user={user}
            currentProject={currentProject}
          />
        </div>
      </div>

      <StatusBar
        cursorPos={cursorPos}
        language={language}
        errorCount={markerCounts.errors}
        warningCount={markerCounts.warnings}
        isDemoMode={isDemoMode}
        activeFile={activeTab}
        currentProject={currentProject}
      />
    </div>
  );
}

const s = {
  root: { display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', overflow: 'hidden', backgroundColor: 'var(--bg-primary)' },
  body: { display: 'flex', flex: 1, overflow: 'hidden', minHeight: 0 },
  sidebar: { flexShrink: 0, height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column', minWidth: 160, backgroundColor: 'var(--bg-secondary)' },
  editorArea: { flex: 1, height: '100%', overflow: 'hidden', minWidth: 0, position: 'relative', backgroundColor: 'var(--bg-primary)' },
  agentArea: { flexShrink: 0, width: 410, height: '100%', overflow: 'hidden' },
  fsLoader: { height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '12px', color: 'var(--text-muted)', fontSize: '0.85rem' },
  fsSpinner: { width: '24px', height: '24px', border: '2px solid var(--border-color)', borderTopColor: 'var(--color-primary)', borderRadius: '50%', animation: 'rotate3d 0.7s linear infinite' },
};
