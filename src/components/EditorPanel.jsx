'use client';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import Editor from '@monaco-editor/react';
import {
  Play, Code, RotateCcw, Terminal, Save, ChevronDown, ChevronUp,
  X, Plus, AlertCircle, CheckCircle, Circle, Bug, Sparkles,
  Package, Loader2, ArrowRight, ArrowLeft, Maximize2, Minimize2,
  Eye, EyeOff, Globe, ExternalLink, RefreshCw, Search, Copy, Check,
  Laptop, Smartphone, Tablet, ChevronRight, FlaskConical, ListFilter, Trash2, Square
} from 'lucide-react';
import { saveProjectFiles } from '../supabaseClient';
import { logProgress } from '../utils/progressLogger';
import InteractiveTerminal from './InteractiveTerminal';
import RunAppControl from './RunAppControl';
import { authFetch, postJson, clientProjectId } from '../utils/clientAuth';

const LANG_MAP = {
  js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  html: 'html', css: 'css', json: 'json', md: 'markdown', py: 'python',
  sql: 'sql', yml: 'yaml', yaml: 'yaml', sh: 'shell', txt: 'plaintext',
  svg: 'xml', xml: 'xml',
  cpp: 'cpp', c: 'c', cc: 'cpp', h: 'cpp', hpp: 'cpp',
  rs: 'rust', go: 'go', java: 'java', env: 'plaintext'
};

function getLang(fileName) {
  const ext = (fileName || '').split('.').pop().toLowerCase();
  return LANG_MAP[ext] || 'plaintext';
}

export default function EditorPanel({
  user, isDemoMode,
  fileSystem, setFileSystem,
  openTabs, setOpenTabs,
  activeTab, setActiveTab,
  onCursorChange, onMarkersChange, currentProject,
}) {
  // Log record behind the Log Inspector. Entries not produced by the shell are echoed into the terminal.
  const [terminalOutput, setTerminalOutput] = useState([]);
  const [terminalOpen, setTerminalOpen] = useState(true);
  const [terminalExpanded, setTerminalExpanded] = useState(false);
  const [termHeight, setTermHeight] = useState(250);
  const isDraggingTerm = useRef(false);
  const termDragStartY = useRef(0);
  const termHeightAtStart = useRef(250);
  const terminalRef = useRef(null);
  const [termStatus, setTermStatus] = useState({ state: 'connecting', mode: null, runtime: null, busy: false });
  const [lastError, setLastError] = useState(null); // { command, exitCode, output }
  const isTerminalRunning = termStatus.busy;
  const workspaceId = clientProjectId(currentProject, user);
  const [saveStatus, setSaveStatus] = useState('');

  // IDE Editor states
  const [, setCursorPos] = useState({ line: 1, column: 1 });
  const [selectionCount, setSelectionCount] = useState(0);
  const [minimapEnabled, setMinimapEnabled] = useState(false);
  const [wordWrap, setWordWrap] = useState('on');

  // Live Browser Preview state
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0);
  const [previewPath, setPreviewPath] = useState('/index.html');
  const [previewInputPath, setPreviewInputPath] = useState('/index.html');
  const [previewDevice, setPreviewDevice] = useState('desktop'); // 'desktop' | 'tablet' | 'mobile'
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const iframeRef = useRef(null);

  // Terminal Log Inspector Modal state
  const [showLogInspector, setShowLogInspector] = useState(false);
  const [logFilter, setLogFilter] = useState('all'); // 'all' | 'cmd' | 'error' | 'agent'
  const [logSearch, setLogSearch] = useState('');
  const [copiedLogs, setCopiedLogs] = useState(false);

  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const echoedRef = useRef(new WeakSet());
  const fileSystemRef = useRef(fileSystem);
  fileSystemRef.current = fileSystem;

  // Automatically sync previewPath if user selects an HTML tab
  useEffect(() => {
    if (activeTab && (activeTab.endsWith('.html') || activeTab.endsWith('.htm'))) {
      const norm = activeTab.startsWith('/') ? activeTab : `/${activeTab}`;
      setPreviewPath(norm);
      setPreviewInputPath(norm);
    }
  }, [activeTab]);

  // Terminal drag to resize handler
  const handleTermDragMouseDown = (e) => {
    e.preventDefault();
    isDraggingTerm.current = true;
    termDragStartY.current = e.clientY;
    termHeightAtStart.current = termHeight;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  };

  useEffect(() => {
    const onMove = (e) => {
      if (isDraggingTerm.current) {
        const delta = termDragStartY.current - e.clientY;
        const newHeight = Math.max(130, Math.min(650, termHeightAtStart.current + delta));
        setTermHeight(newHeight);
        setTerminalOpen(true);
      }
    };
    const onUp = () => {
      if (isDraggingTerm.current) {
        isDraggingTerm.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  // Track unsaved changes per tab: { [path]: boolean }
  const [unsaved, setUnsaved] = useState({});
  const [editorTheme, setEditorTheme] = useState('ide-dark');

  const activeNode = fileSystem[activeTab];
  const language = activeNode ? (activeNode.language || getLang(activeNode.name)) : 'plaintext';
  const editorContent = activeNode?.content ?? '';

  // Debounced auto-sync to disk workspace so edits immediately reflect in live preview
  const diskSyncTimer = useRef(null);
  useEffect(() => {
    if (diskSyncTimer.current) clearTimeout(diskSyncTimer.current);
    diskSyncTimer.current = setTimeout(() => {
      const payload = {};
      for (const [k, v] of Object.entries(fileSystem)) {
        if (v && v.type === 'file' && typeof v.content === 'string') {
          payload[k] = v.content;
        }
      }
      if (Object.keys(payload).length > 0) {
        authFetch('/api/terminal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_files',
            projectId: workspaceId,
            files: payload
          })
        }).then(() => {
          setPreviewRefreshKey(k => k + 1);
        }).catch(() => {});
      }
    }, 450);

    return () => {
      if (diskSyncTimer.current) clearTimeout(diskSyncTimer.current);
    };
  }, [fileSystem, workspaceId]);

  // Echo agent / browser-console / IDE messages into the terminal
  useEffect(() => {
    const COLOR = { error: '31', warning: '33', info: '36', 'agent-cmd': '38;5;141', cmd: '32', stdout: '0' };
    for (const entry of terminalOutput) {
      if (entry.fromShell || echoedRef.current.has(entry)) continue;
      echoedRef.current.add(entry);
      const text = String(entry.text || '').slice(-4000).replace(/\r?\n/g, '\r\n');
      terminalRef.current?.writeNotice(text, COLOR[entry.type] || '0');
    }
  }, [terminalOutput]);

  // Listen to iframe console & navigation messages
  useEffect(() => {
    const handleIframeMessage = (e) => {
      if (!e.data) return;
      if (e.data.type === 'iframe_console') {
        setTerminalOutput(prev => [
          ...prev,
          {
            id: `frame_${Date.now()}_${Math.random()}`,
            type: e.data.level === 'error' ? 'error' : e.data.level === 'warn' ? 'warning' : 'stdout',
            text: `[Browser Console]: ${e.data.text}`,
            hasFixButton: e.data.level === 'error',
            command: 'Browser Console'
          }
        ]);
      } else if (e.data.type === 'preview_navigated') {
        if (e.data.path) {
          const norm = e.data.path.startsWith('/') ? e.data.path : `/${e.data.path}`;
          setPreviewPath(norm);
          setPreviewInputPath(norm);
        }
      }
    };
    window.addEventListener('message', handleIframeMessage);
    return () => window.removeEventListener('message', handleIframeMessage);
  }, []);

  // Instantly refresh preview whenever AI agents create or update files
  useEffect(() => {
    const handleFilesUpdated = () => {
      setPreviewRefreshKey(k => k + 1);
    };
    window.addEventListener('workspace_files_updated', handleFilesUpdated);
    return () => window.removeEventListener('workspace_files_updated', handleFilesUpdated);
  }, []);

  // Listen to terminal execution events emitted by AI agents
  useEffect(() => {
    const handleAgentTerminalEvent = (e) => {
      const { terminalSteps = [], agentRole = 'agent' } = e.detail || {};
      if (terminalSteps.length === 0) return;

      setTerminalOpen(true);
      const newLogs = [];

      for (const step of terminalSteps) {
        logProgress('run', `Agent ran ${step.command || step.packages} (exit ${step.exitCode})`, null, 'ai', currentProject?.id);
        newLogs.push({
          id: `agent-cmd-${Date.now()}-${Math.random()}`,
          type: 'agent-cmd',
          text: `🤖 [${agentRole.toUpperCase()} AGENT] $ ${step.command || step.packages || 'command'}`,
          time: new Date().toLocaleTimeString()
        });

        if (step.output) {
          const isError = step.exitCode !== 0;
          newLogs.push({
            id: `agent-out-${Date.now()}-${Math.random()}`,
            type: isError ? 'error' : 'stdout',
            text: step.output,
            exitCode: step.exitCode,
            hasFixButton: isError,
            command: step.command
          });
        }
      }

      setTerminalOutput(prev => [...prev, ...newLogs]);
    };

    window.addEventListener('agent_terminal_event', handleAgentTerminalEvent);
    return () => window.removeEventListener('agent_terminal_event', handleAgentTerminalEvent);
  }, [currentProject?.id]);

  // Expose global function for AI agents to insert code
  useEffect(() => {
    window.applyCodeToIDE = (code) => {
      if (!activeTab || !editorRef.current) return;
      editorRef.current.setValue(code);
      setFileSystem(prev => ({
        ...prev,
        [activeTab]: { ...prev[activeTab], content: code }
      }));
      setUnsaved(prev => ({ ...prev, [activeTab]: true }));
      logProgress('ai_task', `AI inserted code into ${activeTab.split('/').pop()}`, activeTab, 'ai', currentProject?.id);
      setTerminalOutput(prev => [
        ...prev,
        { id: `agent-${Date.now()}`, type: 'info', text: `Agent: Code applied to ${activeTab.split('/').pop()}` }
      ]);
    };
  }, [activeTab, setFileSystem, currentProject?.id]);

  useEffect(() => {
    // Read initial theme
    const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'ide-light' : 'ide-dark';
    setEditorTheme(theme);

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.attributeName === 'data-theme') {
          const newTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'ide-light' : 'ide-dark';
          setEditorTheme(newTheme);
        }
      });
    });
    observer.observe(document.documentElement, { attributes: true });
    return () => observer.disconnect();
  }, []);

  const handleEditorDidMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Track cursor position
    editor.onDidChangeCursorPosition(e => {
      setCursorPos({ line: e.position.lineNumber, column: e.position.column });
      onCursorChange?.({ line: e.position.lineNumber, column: e.position.column });
    });

    // Track selection
    editor.onDidChangeCursorSelection(e => {
      const model = editor.getModel();
      if (model && !e.selection.isEmpty()) {
        const text = model.getValueInRange(e.selection);
        setSelectionCount(text.length);
      } else {
        setSelectionCount(0);
      }
    });

    // Track markers (errors/warnings)
    monaco.editor.onDidChangeMarkers(() => {
      const markers = monaco.editor.getModelMarkers({});
      const errors = markers.filter(m => m.severity === monaco.MarkerSeverity.Error).length;
      const warnings = markers.filter(m => m.severity === monaco.MarkerSeverity.Warning).length;
      onMarkersChange?.({ errors, warnings });
    });

    editor.updateOptions({ contextmenu: true });
  };

  const editLogTimeoutRef = useRef(null);

  // The editor owns the text while the user types. Values it produced are remembered per file, so when React
  // renders an older one back (state updates are asynchronous) it is recognised as an echo and never written
  // over newer keystrokes. Only genuinely external changes (agent edits, inserted code) are applied to Monaco.
  const emittedRef = useRef(new Map());
  const applyingExternalRef = useRef(false);

  const handleEditorChange = useCallback((value) => {
    if (!activeTab || applyingExternalRef.current) return;
    const echoes = emittedRef.current.get(activeTab) || [];
    echoes.push(value ?? '');
    if (echoes.length > 60) echoes.shift();
    emittedRef.current.set(activeTab, echoes);
    setFileSystem(prev => ({
      ...prev,
      [activeTab]: { ...prev[activeTab], content: value ?? '' }
    }));
    setUnsaved(prev => ({ ...prev, [activeTab]: true }));

    if (editLogTimeoutRef.current) clearTimeout(editLogTimeoutRef.current);
    editLogTimeoutRef.current = setTimeout(() => {
      const fileName = activeTab.split('/').pop();
      logProgress('edit', `User manually edited ${fileName}`, activeTab, 'user', currentProject?.id);
    }, 1500);
  }, [activeTab, setFileSystem, currentProject?.id]);

  // ── Tab management ────────────────────────────────────────────────────────
  const handleCloseTab = (e, path) => {
    e.stopPropagation();
    const idx = openTabs.indexOf(path);
    const newTabs = openTabs.filter(t => t !== path);
    setOpenTabs(newTabs);
    if (activeTab === path) {
      if (newTabs.length > 0) {
        setActiveTab(newTabs[Math.max(0, idx - 1)]);
      } else {
        setActiveTab(null);
      }
    }
    setUnsaved(prev => { const n = { ...prev }; delete n[path]; return n; });
  };

  const handleNewUntitled = () => {
    let n = 1;
    while (fileSystem[`/untitled-${n}.js`]) n++;
    const path = `/untitled-${n}.js`;
    setFileSystem(prev => ({
      ...prev,
      '/': { ...prev['/'], children: [...(prev['/']?.children || []), path] },
      [path]: { type: 'file', name: `untitled-${n}.js`, parent: '/', content: '', language: 'javascript' },
    }));
    setOpenTabs(prev => [...prev, path]);
    setActiveTab(path);
    logProgress('create', `Created file untitled-${n}.js`, path, 'user', currentProject?.id);
  };

  // ── Save ─────────────────────────────────────────────────────────────────
  const handleSave = useCallback(async (opts = {}) => {
    if (!activeTab || !activeNode) return;
    const auto = opts?.auto === true;
    setSaveStatus('saving');
    try {
      if (!isDemoMode && currentProject?.id) {
        await saveProjectFiles(currentProject.id, fileSystem);
      }
      setUnsaved(prev => ({ ...prev, [activeTab]: false }));
      setSaveStatus('saved');
      if (!auto) logProgress('edit', `Saved changes to ${activeNode.name}`, activeTab, 'user', currentProject?.id);
    } catch {
      setSaveStatus('error');
    }
    setTimeout(() => setSaveStatus(''), 1800);
  }, [activeTab, activeNode, isDemoMode, currentProject, fileSystem]);

  // Apply changes that did not come from typing (agent edits, "insert code", file switches) to the editor
  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel?.();
    if (!model || !activeTab) return;
    const current = activeNode?.content ?? '';
    if (model.getValue() === current) return;
    if ((emittedRef.current.get(activeTab) || []).includes(current)) return; // echo of the user's own typing
    applyingExternalRef.current = true;
    try {
      editor.executeEdits('external-update', [{ range: model.getFullModelRange(), text: current, forceMoveMarkers: true }]);
      editor.pushUndoStop();
    } finally {
      applyingExternalRef.current = false;
    }
  }, [activeTab, activeNode?.content]);

  // Auto-save: 2 seconds after the last keystroke the open file is saved and the "Saved" indicator is shown
  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;
  useEffect(() => {
    if (!activeTab || !unsaved[activeTab]) return undefined;
    const timer = setTimeout(() => handleSaveRef.current({ auto: true }), 2000);
    return () => clearTimeout(timer);
  }, [fileSystem, unsaved, activeTab]);

  const handleFormat = () => editorRef.current?.getAction('editor.action.formatDocument')?.run();

  const handleReset = () => {
    if (!window.confirm('Reset file content?')) return;
    handleEditorChange('');
    editorRef.current?.setValue('');
  };

  const getFilePayload = () => {
    const payload = {};
    for (const [k, v] of Object.entries(fileSystem)) {
      if (v?.type === 'file' && typeof v.content === 'string') {
        payload[k] = v.content;
      }
    }
    return payload;
  };

  /** Apply files created/changed by terminal commands (compiler output files, npm init, …). */
  const syncModifiedFiles = (diskFiles) => {
    if (!diskFiles || typeof diskFiles !== 'object') return;
    const now = new Date().toISOString();
    const current = fileSystemRef.current;
    const changes = Object.entries(diskFiles).filter(([p, content]) => current[p]?.content !== content);
    if (!changes.length) return;
    for (const [p] of changes) {
      logProgress(current[p] ? 'edit' : 'create', `Terminal ${current[p] ? 'updated' : 'created'} ${p.replace(/^\//, '')}`, p, 'user', currentProject?.id);
    }
    setFileSystem(prev => {
      const next = { ...prev };
      for (const [p, content] of changes) {
        const parts = p.split('/').filter(Boolean);
        let parent = '/';
        // make sure every parent folder exists
        for (let i = 0; i < parts.length - 1; i++) {
          const dir = `/${parts.slice(0, i + 1).join('/')}`;
          if (!next[dir]) next[dir] = { type: 'folder', name: parts[i], parent, children: [], expanded: true };
          if (next[parent] && !next[parent].children?.includes(dir)) {
            next[parent] = { ...next[parent], children: [...(next[parent].children || []), dir] };
          }
          parent = dir;
        }
        const name = parts[parts.length - 1];
        next[p] = {
          type: 'file', name, parent, content, language: getLang(name),
          createdAt: prev[p]?.createdAt || now, updatedAt: now, updatedBy: 'user'
        };
        if (next[parent] && !next[parent].children?.includes(p)) {
          next[parent] = { ...next[parent], children: [...(next[parent].children || []), p] };
        }
      }
      return next;
    });
  };

  // ── Interactive terminal ──────────────────────────────────────────────────
  const executeTerminalCommand = (cmd) => {
    if (!cmd) return;
    setTerminalOpen(true);
    setLastError(null);
    terminalRef.current?.run(cmd);
  };

  const handleCommandDone = ({ command, exitCode, output }) => {
    const stamp = Date.now();
    const failed = exitCode !== 0 && exitCode !== 130; // 130 = stopped with Ctrl+C
    setTerminalOutput(prev => [
      ...prev.slice(-300),
      { id: `cmd_${stamp}`, type: 'cmd', text: `$ ${command}`, command, time: new Date().toLocaleTimeString(), fromShell: true },
      { id: `out_${stamp}`, type: failed ? 'error' : 'stdout', text: output || `Process exited with code ${exitCode}`, command, exitCode, hasFixButton: failed, fromShell: true }
    ]);
    setLastError(failed ? { command, exitCode, output } : null);
    logProgress('run', `Ran ${command.length > 80 ? `${command.slice(0, 80)}…` : command} (exit ${exitCode})`, null, 'user', currentProject?.id);
  };

  // ── Run Active File (or Open Live Preview if HTML) ─────────────────────────
  const handleRunCode = async () => {
    if (!activeTab) return;
    const name = activeNode?.name || activeTab.split('/').pop();
    const isHtml = activeTab.endsWith('.html') || activeNode?.language === 'html';

    if (isHtml) {
      setShowLivePreview(true);
      setTerminalOpen(false); // give the preview the full height
      return;
    }

    setTerminalOpen(true);
    setLastError(null);
    try {
      const res = await postJson('/api/terminal', {
        action: 'run_command', filePath: activeTab, files: getFilePayload(),
        mode: termStatus.mode, projectId: workspaceId
      });
      if (res.command) {
        terminalRef.current?.run(res.command, `run ${name}`);
      }
    } catch (err) {
      terminalRef.current?.writeNotice(`Cannot run ${name}: ${err.message}`, '31');
    }
  };

  // Professional IDE Keybindings (placed after handleSave, handleRunCode, handleFormat)
  const runCodeRef = useRef(handleRunCode);
  runCodeRef.current = handleRunCode;
  useEffect(() => {
    const handler = (e) => {
      // Ctrl+S / Cmd+S -> Save File
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.shiftKey) {
        e.preventDefault();
        handleSave();
      }
      // Ctrl+Enter / Cmd+Enter -> Run Active File / Preview Web
      else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        runCodeRef.current();
      }
      // Ctrl+Shift+F -> Format Document
      else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        handleFormat();
      }
      // Ctrl+\ -> Toggle Live Web Preview
      else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        setShowLivePreview(p => !p);
      }
      // Ctrl+` -> Toggle Terminal
      else if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        setTerminalOpen(o => !o);
      }
      // Escape -> Exit Fullscreen Preview
      else if (e.key === 'Escape') {
        setPreviewFullscreen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleSave]);

  const handleFixWithAgent = (errorLog, command) => {
    const errorDetails = typeof errorLog === 'string' ? errorLog : JSON.stringify(errorLog);
    window.dispatchEvent(new CustomEvent('terminal_debug_request', {
      detail: {
        command: command || activeTab,
        errorLog: errorDetails,
        activeFile: activeTab
      }
    }));

    setTerminalOutput(prev => [
      ...prev,
      {
        id: `fix_req_${Date.now()}`,
        type: 'info',
        text: `🐞 Handed terminal error to Autonomous Debugging Agent. Inspecting code, diagnosing stack trace, and repairing...`
      }
    ]);
  };

  const currentProjectId = workspaceId;
  const cleanPreviewPath = previewPath.startsWith('/') ? previewPath : `/${previewPath}`;
  const previewHttpUrl = `/api/preview/${currentProjectId}${cleanPreviewPath}?v=${previewRefreshKey}`;

  const filteredLogs = terminalOutput.filter(log => {
    if (logFilter === 'cmd' && log.type !== 'cmd') return false;
    if (logFilter === 'error' && log.type !== 'error') return false;
    if (logFilter === 'agent' && log.type !== 'agent-cmd' && !log.id?.startsWith('agent-')) return false;
    if (logSearch.trim()) {
      const q = logSearch.toLowerCase();
      return (log.text || '').toLowerCase().includes(q) || (log.command || '').toLowerCase().includes(q);
    }
    return true;
  });

  const handleCopyAllLogs = () => {
    const text = terminalOutput.map(l => `[${l.type?.toUpperCase()}] ${l.text}`).join('\n\n');
    navigator.clipboard.writeText(text);
    setCopiedLogs(true);
    setTimeout(() => setCopiedLogs(false), 2000);
  };

  const terminalHeight = !terminalOpen ? 34 : terminalExpanded ? 500 : termHeight;
  const isHtmlActive = activeTab?.endsWith('.html') || activeNode?.language === 'html';
  const isPkgFile = activeNode?.name === 'package.json' || activeNode?.name === 'package-lock.json' || activeTab?.endsWith('package.json') || activeTab?.endsWith('package-lock.json');
  const pathParts = (activeTab || '').split('/').filter(Boolean);

  const LOG_TONE = {
    error: { color: 'var(--error)', bar: 'var(--error)', label: 'Error' },
    'agent-cmd': { color: 'var(--color-primary-light)', bar: 'var(--color-primary)', label: 'Agent' },
    cmd: { color: 'var(--success)', bar: 'var(--success)', label: 'Command' },
    warning: { color: 'var(--warning)', bar: 'var(--warning)', label: 'Warning' },
    info: { color: 'var(--info)', bar: 'transparent', label: 'Info' },
    stdout: { color: 'var(--text-primary)', bar: 'transparent', label: 'Output' }
  };
  const tone = (t) => LOG_TONE[t] || LOG_TONE.stdout;

  return (
    <div style={s.container}>
      {/* ── Tab Bar ─────────────────────────────────────────────────── */}
      <div style={s.tabBar}>
        <div style={s.tabs} role="tablist">
          {openTabs.map(path => {
            const node = fileSystem[path];
            const name = node?.name || path.split('/').pop();
            const isActive = activeTab === path;
            const isUnsaved = unsaved[path];
            return (
              <div
                key={path}
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(path)}
                style={{ ...s.tab, ...(isActive ? s.activeTab : {}) }}
                title={path}
              >
                <span style={{ ...s.tabDot, background: FILE_DOT[(name.split('.').pop() || '').toLowerCase()] || 'var(--text-muted)' }} />
                <span style={s.tabName}>{name}</span>
                {isUnsaved ? (
                  <Circle size={7} fill="var(--text-secondary)" color="var(--text-secondary)" style={{ margin: '0 4px' }} />
                ) : (
                  <button type="button" onClick={e => handleCloseTab(e, path)} className="ui-icon-btn" style={s.closeBtn} title="Close" aria-label={`Close ${name}`}>
                    <X size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <button type="button" onClick={handleNewUntitled} className="ui-icon-btn ui-icon-btn--sm" style={{ margin: '0 6px' }} title="New file" aria-label="New file">
          <Plus size={14} />
        </button>
      </div>

      {!activeTab ? (
        <div className="ui-empty" style={{ flex: 1, minHeight: 0 }}>
          <div className="ui-empty-icon"><Code size={18} /></div>
          <div className="ui-empty-title">No file open</div>
          <p>Open a file from the Explorer, create a new one, or ask the agents to build something.</p>
          <button type="button" onClick={handleNewUntitled} className="ui-btn ui-btn--primary" style={{ marginTop: 8 }}>
            <Plus size={14} /> New file
          </button>
        </div>
      ) : (
      <>
      {/* ── Action Bar ──────────────────────────────────────────────── */}
      <div className="ide-toolbar">
        <div style={s.breadcrumb} title={activeTab}>
          {pathParts.map((p, i) => (
            <React.Fragment key={i}>
              {i > 0 && <ChevronRight size={12} style={{ color: 'var(--text-disabled)', flexShrink: 0 }} />}
              <span style={{ color: i === pathParts.length - 1 ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: i === pathParts.length - 1 ? 500 : 400, whiteSpace: 'nowrap' }}>{p}</span>
            </React.Fragment>
          ))}
        </div>
        <div className="ide-toolbar-spacer" />

        <button
          type="button"
          onClick={() => setShowLivePreview(p => !p)}
          className={`ui-btn ui-btn--sm${showLivePreview && !previewFullscreen ? ' ui-icon-btn--active' : ' ui-btn--ghost'}`}
          title="Toggle live preview (Ctrl+\)"
        >
          {showLivePreview ? <EyeOff size={13} /> : <Eye size={13} />}
          {showLivePreview ? 'Hide preview' : 'Preview'}
        </button>
        <button
          type="button"
          onClick={() => { setShowLivePreview(true); setPreviewFullscreen(f => !f); setTerminalOpen(false); }}
          className="ui-icon-btn ui-icon-btn--sm"
          title={showLivePreview && previewFullscreen ? 'Exit full-screen preview (Esc)' : 'Full-screen preview'}
          aria-label="Full-screen preview"
        >
          {(showLivePreview && previewFullscreen) ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
        </button>
        <span className="ui-divider-v" />
        <button type="button" onClick={handleFormat} className="ui-icon-btn ui-icon-btn--sm" title="Format document (Shift+Alt+F)" aria-label="Format">
          <Code size={13} />
        </button>
        <button type="button" onClick={handleReset} className="ui-icon-btn ui-icon-btn--sm" title="Revert file" aria-label="Revert">
          <RotateCcw size={13} />
        </button>
        <button
          type="button"
          onClick={handleSave}
          className={`ui-btn ui-btn--sm ${saveStatus === 'saved' ? 'ui-btn--success' : 'ui-btn--ghost'}`}
          title="Save (Ctrl+S)"
        >
          {saveStatus === 'saved' ? <Check size={13} /> : <Save size={13} />}
          {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? 'Saved' : 'Save'}
        </button>
        <button
          type="button"
          onClick={handleRunCode}
          className="ui-btn ui-btn--sm ui-btn--primary"
          title={isHtmlActive ? 'Open in live preview (Ctrl+Enter)' : isPkgFile ? 'Run the project start script (Ctrl+Enter)' : `Run ${activeNode?.name || 'file'} (Ctrl+Enter)`}
        >
          {isHtmlActive ? <Globe size={13} /> : <Play size={12} fill="currentColor" />}
          {isHtmlActive ? 'Preview' : isPkgFile ? 'Run project' : 'Run'}
        </button>
      </div>

      {/* ── Monaco Editor + Live Browser Preview Split Container ─────── */}
      <div style={s.editorWrapper}>
        <div style={{ display: 'flex', width: '100%', height: '100%', overflow: 'hidden' }}>
          <div style={{
            flex: showLivePreview ? '1 1 50%' : '1 1 100%',
            width: showLivePreview ? '50%' : '100%',
            minWidth: 0,
            maxWidth: showLivePreview ? '50%' : '100%',
            height: '100%',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}>
            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              <Editor
                height="100%"
                path={activeTab || undefined}
                language={language}
                defaultValue={editorContent}
                theme={editorTheme}
                beforeMount={defineEditorThemes}
                onChange={handleEditorChange}
                onMount={handleEditorDidMount}
                options={{
                  fontSize: 13,
                  lineHeight: 20,
                  fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
                  fontLigatures: true,
                  minimap: { enabled: minimapEnabled },
                  automaticLayout: true,
                  cursorBlinking: 'smooth',
                  cursorSmoothCaretAnimation: 'on',
                  renderLineHighlight: 'line',
                  wordWrap: wordWrap,
                  padding: { top: 10 },
                  bracketPairColorization: { enabled: true },
                  guides: { bracketPairs: true, indentation: true },
                  suggest: { showKeywords: true, showSnippets: true },
                  quickSuggestions: { other: true, comments: true, strings: true },
                  formatOnPaste: true,
                  formatOnType: true,
                  tabCompletion: 'on',
                  scrollBeyondLastLine: false,
                  renderWhitespace: 'selection',
                  smoothScrolling: true,
                  mouseWheelZoom: true,
                  multiCursorModifier: 'ctrlCmd',
                  scrollbar: { vertical: 'auto', horizontal: 'auto', useShadows: false, verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
                  contextmenu: true,
                }}
                loading={
                  <div style={s.loadingEditor}>
                    <span className="ui-spinner" />
                    <span style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-xs)' }}>Loading editor…</span>
                  </div>
                }
              />
            </div>

            {/* Editor footer */}
            <div style={s.statusBar}>
              <div style={s.statusLeft}>
                <span style={s.statusItem}>{editorContent ? editorContent.split('\n').length : 0} lines</span>
                <span style={s.statusItem}>{editorContent ? editorContent.length : 0} chars</span>
                {selectionCount > 0 && <span style={{ ...s.statusItem, color: 'var(--color-primary-light)' }}>{selectionCount} selected</span>}
                <span style={{ ...s.statusItem, color: unsaved[activeTab] ? 'var(--warning)' : 'var(--text-muted)' }} title={unsaved[activeTab] ? 'Unsaved changes (Ctrl+S)' : 'All changes saved'}>
                  {unsaved[activeTab] ? '● Unsaved' : 'Saved'}
                </span>
              </div>
              <div style={s.statusRight}>
                <button type="button" onClick={() => setMinimapEnabled(m => !m)} style={{ ...s.statusBtn, color: minimapEnabled ? 'var(--color-primary-light)' : undefined }} title="Toggle minimap">
                  Minimap
                </button>
                <button type="button" onClick={() => setWordWrap(w => w === 'on' ? 'off' : 'on')} style={{ ...s.statusBtn, color: wordWrap === 'on' ? 'var(--color-primary-light)' : undefined }} title="Toggle word wrap">
                  Wrap
                </button>
              </div>
            </div>
          </div>

          {/* Live Web Browser Preview Pane */}
          {showLivePreview && (
            <div style={{
              ...s.previewContainer,
              flex: '1 1 50%',
              width: '50%',
              minWidth: 0,
              maxWidth: '50%',
              height: '100%',
              overflow: 'hidden',
              ...(previewFullscreen ? {
                position: 'fixed', inset: 0, zIndex: 99999, width: '100vw', height: '100vh',
                maxWidth: '100vw', maxHeight: '100vh', borderLeft: 'none'
              } : {})
            }}>
              <div style={s.previewHeader}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button type="button" onClick={() => { try { iframeRef.current?.contentWindow?.history.back(); } catch {} }} className="ui-icon-btn ui-icon-btn--sm" title="Back" aria-label="Back"><ArrowLeft size={13} /></button>
                  <button type="button" onClick={() => { try { iframeRef.current?.contentWindow?.history.forward(); } catch {} }} className="ui-icon-btn ui-icon-btn--sm" title="Forward" aria-label="Forward"><ArrowRight size={13} /></button>
                  <button type="button" onClick={() => setPreviewRefreshKey(k => k + 1)} className="ui-icon-btn ui-icon-btn--sm" title="Reload" aria-label="Reload"><RefreshCw size={13} /></button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    let p = (previewInputPath || '').trim();
                    if (!p) p = '/index.html';
                    if (!p.startsWith('/')) p = `/${p}`;
                    setPreviewPath(p);
                    setPreviewRefreshKey(k => k + 1);
                  }}
                  style={s.previewUrlBarForm}
                  title="Edit the path and press Enter to navigate"
                >
                  <Globe size={12} color="var(--text-muted)" />
                  <input value={previewInputPath} onChange={e => setPreviewInputPath(e.target.value)} style={s.previewUrlInput} placeholder="/index.html" aria-label="Preview path" />
                </form>

                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <div style={s.deviceButtonGroup}>
                    {[['desktop', Laptop, 'Desktop'], ['tablet', Tablet, 'Tablet (768px)'], ['mobile', Smartphone, 'Mobile (375px)']].map(([id, Icon, label]) => (
                      <button key={id} type="button" onClick={() => setPreviewDevice(id)} className={`ui-icon-btn ui-icon-btn--sm${previewDevice === id ? ' ui-icon-btn--active' : ''}`} style={{ width: 24, height: 22 }} title={label} aria-label={label}>
                        <Icon size={12} />
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={() => setPreviewFullscreen(f => !f)} className="ui-icon-btn ui-icon-btn--sm" title={previewFullscreen ? 'Exit full screen (Esc)' : 'Full screen'} aria-label="Full screen">
                    {previewFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  </button>
                  <button type="button" onClick={() => window.open(previewHttpUrl, '_blank')} className="ui-icon-btn ui-icon-btn--sm" title="Open in a new tab" aria-label="Open in new tab"><ExternalLink size={13} /></button>
                  <button type="button" onClick={() => { setPreviewFullscreen(false); setShowLivePreview(false); }} className="ui-icon-btn ui-icon-btn--sm" title="Close preview" aria-label="Close preview"><X size={13} /></button>
                </div>
              </div>

              <div style={s.previewCanvas}>
                <iframe
                  ref={iframeRef}
                  key={`${previewRefreshKey}-${cleanPreviewPath}`}
                  title="Live preview"
                  src={previewHttpUrl}
                  sandbox="allow-scripts allow-modals allow-forms allow-same-origin allow-popups"
                  style={{
                    ...s.previewIframe,
                    width: previewDevice === 'mobile' ? '375px' : previewDevice === 'tablet' ? '768px' : '100%',
                    height: '100%',
                    boxShadow: previewDevice !== 'desktop' ? 'var(--shadow-lg)' : 'none',
                    borderRadius: previewDevice !== 'desktop' ? 'var(--radius-md)' : '0'
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      </>
      )}

      {/* ── Terminal ─────────────────────────────────────────────────── */}
      <div style={{ ...s.terminal, height: terminalHeight }}>
        <div onMouseDown={handleTermDragMouseDown} style={s.termDragHandle} title="Drag to resize" />

        <div style={s.terminalHeader}>
          <button
            type="button"
            onClick={() => { setTerminalOpen(true); if (termHeight < 240) setTermHeight(280); }}
            style={s.terminalTitle}
            title="Show terminal"
          >
            <Terminal size={13} />
            <span>Terminal</span>
            {termStatus.state === 'connecting'
              ? <span className="ui-badge"><Loader2 size={10} className="spin" /> Starting</span>
              : termStatus.state === 'closed'
                ? <span className="ui-badge ui-badge--warning">Disconnected</span>
                : isTerminalRunning
                  ? <span className="ui-badge ui-badge--accent"><Loader2 size={10} className="spin" /> Running</span>
                  : <span className="ui-badge ui-badge--success" title={termStatus.mode === 'pty' ? 'Interactive Linux shell in the cloud sandbox' : 'Local shell in your project workspace'}>{termStatus.mode === 'pty' ? 'Linux cloud' : 'Local'}</span>}
          </button>

          <div style={s.termActions}>
            {isTerminalRunning && (
              <button type="button" onClick={() => terminalRef.current?.interrupt()} className="ui-btn ui-btn--sm ui-btn--danger" title="Stop the running program (Ctrl+C)">
                <Square size={10} fill="currentColor" /> Stop
              </button>
            )}
            <RunAppControl
              projectId={workspaceId}
              getFiles={getFilePayload}
              onNotice={(text, color) => { setTerminalOpen(true); terminalRef.current?.writeNotice(text, color); }}
            />
            <span className="ui-divider-v" style={{ margin: '0 2px' }} />
            <button type="button" onClick={() => executeTerminalCommand('npm test')} className="ui-btn ui-btn--ghost ui-btn--sm" title="Run npm test">
              <FlaskConical size={12} /> Test
            </button>
            <button
              type="button"
              onClick={() => { const pkg = window.prompt('npm package(s) to install (e.g. express cors):'); if (pkg) executeTerminalCommand(`npm install ${pkg}`); }}
              className="ui-btn ui-btn--ghost ui-btn--sm"
              title="Install an npm package"
            >
              <Package size={12} /> npm i
            </button>
            <button
              type="button"
              onClick={() => { const pkg = window.prompt('Python package(s) to install (e.g. flask pytest):'); if (pkg) executeTerminalCommand(`pip install ${pkg}`); }}
              className="ui-btn ui-btn--ghost ui-btn--sm"
              title="Install a Python package"
            >
              <Package size={12} /> pip
            </button>
            <span className="ui-divider-v" style={{ margin: '0 2px' }} />
            <button type="button" onClick={() => setShowLogInspector(true)} className="ui-icon-btn ui-icon-btn--sm" title={`Open log inspector (${terminalOutput.length} entries)`} aria-label="Log inspector">
              <ListFilter size={13} />
            </button>
            <button type="button" onClick={() => { terminalRef.current?.clear(); setLastError(null); }} className="ui-icon-btn ui-icon-btn--sm" title="Clear terminal" aria-label="Clear terminal">
              <Trash2 size={13} />
            </button>
            <button type="button" onClick={() => { setTerminalOpen(true); setLastError(null); terminalRef.current?.restart(); }} className="ui-icon-btn ui-icon-btn--sm" title="Restart terminal" aria-label="Restart terminal">
              <RefreshCw size={13} />
            </button>
            <button type="button" onClick={() => setTerminalExpanded(e => !e)} className="ui-icon-btn ui-icon-btn--sm" title={terminalExpanded ? 'Restore height' : 'Maximize'} aria-label="Maximize terminal">
              {terminalExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
            <button type="button" onClick={() => setTerminalOpen(o => !o)} className="ui-icon-btn ui-icon-btn--sm" title={terminalOpen ? 'Collapse' : 'Expand'} aria-label="Toggle terminal">
              {terminalOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
          </div>
        </div>

        <div style={{ ...s.terminalBody, display: terminalOpen ? 'block' : 'none' }}>
          <InteractiveTerminal
            ref={terminalRef}
            projectId={workspaceId}
            getFiles={getFilePayload}
            onFilesChanged={syncModifiedFiles}
            onCommandDone={handleCommandDone}
            onStatus={setTermStatus}
          />
        </div>

        {terminalOpen && lastError && (
          <div style={s.errorBar}>
            <AlertCircle size={13} color="var(--error)" />
            <span style={s.errorText}>Command failed with exit code {lastError.exitCode}</span>
            <button type="button" className="ui-btn ui-btn--sm" onClick={() => { handleFixWithAgent(lastError.output, lastError.command); setLastError(null); }}>
              <Bug size={12} color="var(--error)" /> Fix with Debugging agent
            </button>
            <button type="button" className="ui-icon-btn ui-icon-btn--sm" onClick={() => setLastError(null)} aria-label="Dismiss"><X size={12} /></button>
          </div>
        )}
      </div>

      {/* ── Log Inspector ─────────────────────────────────────────────── */}
      {showLogInspector && (
        <div className="ui-modal-overlay" onClick={() => setShowLogInspector(false)}>
          <div className="ui-modal" style={{ maxWidth: 920, height: '80vh' }} onClick={e => e.stopPropagation()} role="dialog" aria-label="Terminal logs">
            <div className="ui-modal-header">
              <div>
                <div className="ui-modal-title"><Terminal size={16} /> Terminal logs</div>
                <div className="ui-modal-sub">{currentProject?.name || 'Local workspace'} · {terminalOutput.length} entries</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button type="button" onClick={handleCopyAllLogs} className="ui-btn ui-btn--sm">
                  {copiedLogs ? <Check size={12} color="var(--success)" /> : <Copy size={12} />} {copiedLogs ? 'Copied' : 'Copy all'}
                </button>
                <button type="button" onClick={() => setTerminalOutput([{ id: 'clr', type: 'info', text: 'Logs cleared.' }])} className="ui-btn ui-btn--sm">
                  <Trash2 size={12} /> Clear
                </button>
                <button type="button" onClick={() => setShowLogInspector(false)} className="ui-icon-btn" title="Close" aria-label="Close"><X size={16} /></button>
              </div>
            </div>

            <div style={s.modalToolbar}>
              <div style={s.filterTabs}>
                {[
                  ['all', 'All', terminalOutput.length],
                  ['cmd', 'Commands', terminalOutput.filter(l => l.type === 'cmd').length],
                  ['error', 'Errors', terminalOutput.filter(l => l.type === 'error').length],
                  ['agent', 'Agent', terminalOutput.filter(l => l.type === 'agent-cmd' || l.id?.startsWith('agent-')).length]
                ].map(([id, label, count]) => (
                  <button key={id} type="button" onClick={() => setLogFilter(id)} style={logFilter === id ? s.filterTabActive : s.filterTab}>
                    {label} <span style={{ opacity: 0.6 }}>{count}</span>
                  </button>
                ))}
              </div>
              <div style={{ position: 'relative', width: 260, maxWidth: '100%' }}>
                <Search size={13} color="var(--text-muted)" style={{ position: 'absolute', left: 9, top: 9 }} />
                <input value={logSearch} onChange={e => setLogSearch(e.target.value)} placeholder="Filter logs…" className="ui-input" style={{ width: '100%', paddingLeft: 28 }} aria-label="Filter logs" />
              </div>
            </div>

            <div style={s.modalLogsBody}>
              {filteredLogs.length === 0 ? (
                <div className="ui-empty"><div className="ui-empty-icon"><Terminal size={18} /></div>No log entries match this filter.</div>
              ) : (
                filteredLogs.map((log, idx) => {
                  const t = tone(log.type);
                  return (
                    <div key={log.id || idx} style={{ ...s.modalLogItem, borderColor: `var(--border-color) var(--border-color) var(--border-color) ${t.bar === 'transparent' ? 'var(--border-color)' : t.bar}` }}>
                      <div style={s.modalLogHeader}>
                        <span className={`ui-badge${log.type === 'error' ? ' ui-badge--error' : log.type === 'cmd' ? ' ui-badge--success' : log.type === 'agent-cmd' ? ' ui-badge--accent' : ''}`}>{t.label}</span>
                        {log.time && <span style={s.modalLogTime}>{log.time}</span>}
                        {log.command && <span style={s.modalLogCommand}>$ {log.command}</span>}
                      </div>
                      <pre style={{ ...s.modalLogText, color: t.color }}>{log.text}</pre>
                      {log.hasFixButton && (
                        <button type="button" onClick={() => { setShowLogInspector(false); handleFixWithAgent(log.text, log.command); }} className="ui-btn ui-btn--sm" style={{ alignSelf: 'flex-start' }}>
                          <Bug size={12} color="var(--error)" /> Fix with Debugging agent
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const FILE_DOT = {
  js: '#f7df1e', jsx: '#61dafb', ts: '#3178c6', tsx: '#3178c6', html: '#e34c26', css: '#563d7c', scss: '#c6538c',
  json: '#a8b1c2', md: '#8a93a3', py: '#3572a5', cpp: '#f34b7d', c: '#a8b9cc', go: '#00add8', rs: '#dea584',
  java: '#b07219', sql: '#e38c00', sh: '#89e051', env: '#ecd53f'
};

/** Monaco themes that match the app's design tokens. */
function defineEditorThemes(monaco) {
  monaco.editor.defineTheme('ide-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6c7484', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'b4a9ff' },
      { token: 'string', foreground: '8fd6a8' },
      { token: 'number', foreground: 'f2b36b' },
      { token: 'type', foreground: '7dcfff' }
    ],
    colors: {
      'editor.background': '#0b0d12',
      'editor.foreground': '#e7e9ee',
      'editorLineNumber.foreground': '#3e4452',
      'editorLineNumber.activeForeground': '#a1a8b6',
      'editor.lineHighlightBackground': '#14171d',
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': '#7c6cf640',
      'editor.inactiveSelectionBackground': '#7c6cf625',
      'editorCursor.foreground': '#a89dff',
      'editorIndentGuide.background1': '#1d222b',
      'editorIndentGuide.activeBackground1': '#2f3542',
      'editorWidget.background': '#14171d',
      'editorWidget.border': '#222731',
      'editorSuggestWidget.background': '#14171d',
      'editorSuggestWidget.border': '#222731',
      'editorSuggestWidget.selectedBackground': '#232936',
      'scrollbarSlider.background': '#2f354255',
      'scrollbarSlider.hoverBackground': '#3a415088',
      'minimap.background': '#0b0d12'
    }
  });
  monaco.editor.defineTheme('ide-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '8a93a3', fontStyle: 'italic' },
      { token: 'keyword', foreground: '5b4ae0' },
      { token: 'string', foreground: '1a7f4b' },
      { token: 'number', foreground: 'b45309' }
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#161a22',
      'editorLineNumber.foreground': '#c3c8d1',
      'editorLineNumber.activeForeground': '#4d5565',
      'editor.lineHighlightBackground': '#f6f7f9',
      'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': '#5b4ae030',
      'editorCursor.foreground': '#5b4ae0',
      'editorWidget.background': '#ffffff',
      'editorWidget.border': '#e2e5ea'
    }
  });
}

const s = {
  container: { display: 'flex', flexDirection: 'column', height: '100%', backgroundColor: 'var(--bg-primary)', minWidth: 0 },
  tabBar: { display: 'flex', alignItems: 'stretch', height: 36, backgroundColor: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', flexShrink: 0 },
  tabs: { display: 'flex', flex: 1, overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none' },
  tab: {
    display: 'flex', alignItems: 'center', gap: 7, padding: '0 6px 0 12px', minWidth: 0, maxWidth: 200, cursor: 'pointer',
    fontSize: 'var(--fs-xs)', color: 'var(--text-muted)', borderRight: '1px solid var(--border-color)',
    // Longhands only: mixing `borderTop` with `borderTopColor` makes React warn on re-render
    borderTopWidth: 2, borderTopStyle: 'solid', borderTopColor: 'transparent',
    userSelect: 'none', flexShrink: 0, transition: 'color 0.15s, background 0.15s'
  },
  activeTab: { color: 'var(--text-primary)', backgroundColor: 'var(--bg-primary)', borderTopColor: 'var(--color-primary)' },
  tabDot: { width: 7, height: 7, borderRadius: 2, flexShrink: 0 },
  tabName: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  closeBtn: { width: 20, height: 20 },
  breadcrumb: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 'var(--fs-xs)', minWidth: 0, overflow: 'hidden', fontFamily: 'var(--font-mono)' },
  editorWrapper: { flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' },
  loadingEditor: { height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: 'var(--bg-primary)' },
  statusBar: {
    height: 24, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 10px', flexShrink: 0,
    borderTop: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary)', fontSize: 'var(--fs-2xs)', color: 'var(--text-muted)'
  },
  statusLeft: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, overflow: 'hidden' },
  statusRight: { display: 'flex', alignItems: 'center', gap: 4 },
  statusItem: { whiteSpace: 'nowrap' },
  statusBtn: { background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 'var(--fs-2xs)', padding: '2px 6px', borderRadius: 4, whiteSpace: 'nowrap' },
  previewContainer: { display: 'flex', flexDirection: 'column', borderLeft: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary)' },
  previewHeader: { display: 'flex', alignItems: 'center', gap: 8, height: 38, padding: '0 6px', borderBottom: '1px solid var(--border-color)', flexShrink: 0, minWidth: 0 },
  previewUrlBarForm: {
    flex: 1, minWidth: 60, display: 'flex', alignItems: 'center', gap: 6, height: 26, padding: '0 10px',
    backgroundColor: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: 999
  },
  previewUrlInput: { flex: 1, minWidth: 0, background: 'none', border: 'none', outline: 'none', color: 'var(--text-primary)', fontSize: 'var(--fs-2xs)', fontFamily: 'var(--font-mono)' },
  deviceButtonGroup: { display: 'flex', alignItems: 'center', gap: 1, padding: 1, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)', marginRight: 2 },
  previewCanvas: { flex: 1, minHeight: 0, display: 'flex', justifyContent: 'center', alignItems: 'stretch', backgroundColor: 'var(--bg-primary)', overflow: 'auto' },
  previewIframe: { border: 'none', backgroundColor: '#ffffff', transition: 'width 0.2s ease' },
  terminal: { display: 'flex', flexDirection: 'column', borderTop: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary)', flexShrink: 0, position: 'relative', minHeight: 34 },
  termDragHandle: { position: 'absolute', top: -3, left: 0, right: 0, height: 6, cursor: 'row-resize', zIndex: 5 },
  terminalHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, height: 34, padding: '0 6px 0 4px', flexShrink: 0, minWidth: 0 },
  terminalTitle: {
    display: 'flex', alignItems: 'center', gap: 7, height: 26, padding: '0 8px', border: 'none', background: 'none', borderRadius: 'var(--radius-sm)',
    fontSize: 'var(--fs-2xs)', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-secondary)', whiteSpace: 'nowrap'
  },
  termActions: { display: 'flex', alignItems: 'center', gap: 2, overflowX: 'auto', scrollbarWidth: 'none', minWidth: 0 },
  terminalBody: { flex: 1, minHeight: 0, overflow: 'hidden', padding: '6px 4px 4px 12px', backgroundColor: 'var(--bg-primary)', borderTop: '1px solid var(--border-color)' },
  errorBar: { display: 'flex', alignItems: 'center', gap: 8, height: 34, padding: '0 8px 0 12px', flexShrink: 0, borderTop: '1px solid var(--border-color)', background: 'var(--error-glow)' },
  errorText: { flex: 1, minWidth: 0, fontSize: 'var(--fs-xs)', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  modalToolbar: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '10px 16px', borderBottom: '1px solid var(--border-color)' },
  filterTabs: { display: 'flex', gap: 2, padding: 2, borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-tertiary)', border: '1px solid var(--border-color)' },
  filterTab: { height: 26, padding: '0 10px', border: 'none', borderRadius: 'var(--radius-sm)', background: 'none', color: 'var(--text-secondary)', fontSize: 'var(--fs-2xs)', fontWeight: 500, whiteSpace: 'nowrap' },
  filterTabActive: { height: 26, padding: '0 10px', border: 'none', borderRadius: 'var(--radius-sm)', background: 'var(--bg-active)', color: 'var(--text-primary)', fontSize: 'var(--fs-2xs)', fontWeight: 600, whiteSpace: 'nowrap', boxShadow: 'var(--shadow-sm)' },
  modalLogsBody: { flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 6, backgroundColor: 'var(--bg-primary)' },
  modalLogItem: { display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--bg-secondary)', borderStyle: 'solid', borderColor: 'var(--border-color)', borderWidth: '1px 1px 1px 2px' },
  modalLogHeader: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
  modalLogTime: { fontSize: 'var(--fs-2xs)', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' },
  modalLogCommand: { fontSize: 'var(--fs-2xs)', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  modalLogText: { margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'var(--font-mono)', fontSize: 12, lineHeight: 1.55, maxHeight: 320, overflowY: 'auto' }
};
