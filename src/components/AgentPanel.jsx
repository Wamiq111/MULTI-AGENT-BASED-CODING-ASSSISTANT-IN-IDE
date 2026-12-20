'use client';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sparkles, Copy, Check, ChevronRight, ChevronDown, KeyRound, Trash2, Mic, MicOff, ArrowUp, Square,
  CodeXml, Lock, Database, Palette, SquareTerminal, Bug, FlaskConical, Boxes, ScanSearch, Settings,
  BookOpen, GitMerge, FileText, FileCode, Download, ExternalLink, TriangleAlert, Wrench, CircleCheck, CircleAlert, Globe
} from 'lucide-react';
import { runOrchestratedTask } from '../services/langchainService';
import { saveChatMessage, getChatMessages, clearChatMessages } from '../supabaseClient';
import BYOKModal from './BYOKModal';
import { authFetch, clientProjectId } from '../utils/clientAuth';
import { getByokKey, byokStatus, providerOfModel, purgeLegacyGlobalKeys } from '../utils/byokKeys';
import MarkdownMessage from './MarkdownMessage';
import { needsClarification } from '../utils/agentRouter';

const AGENT_PROFILES = {
  orchestrator: { name: 'Orchestrator', icon: GitMerge, color: '#7c6cf6' },
  coding: { name: 'Coding', icon: CodeXml, color: '#3b82f6' },
  auth: { name: 'Auth', icon: Lock, color: '#ec4899' },
  database: { name: 'Database', icon: Database, color: '#10b981' },
  frontend: { name: 'UI & Design', icon: Palette, color: '#a855f7' },
  terminal: { name: 'Terminal', icon: SquareTerminal, color: '#06b6d4' },
  debugging: { name: 'Debugging', icon: Bug, color: '#f43f5e' },
  testing: { name: 'Testing', icon: FlaskConical, color: '#f59e0b' },
  architect: { name: 'Architect', icon: Boxes, color: '#8b5cf6' },
  review: { name: 'Review', icon: ScanSearch, color: '#14b8a6' },
  documentation: { name: 'Docs', icon: BookOpen, color: '#0ea5e9' },
  system: { name: 'System', icon: Settings, color: '#64748b' }
};

// Unknown / legacy role ids (e.g. rows saved by older versions) must never crash rendering
const getProfile = (roleId) => AGENT_PROFILES[roleId] || AGENT_PROFILES.orchestrator;

const AGENT_TILES = [
  { id: 'coding', hint: '@coding' },
  { id: 'debugging', hint: '@debug' },
  { id: 'testing', hint: '@test' },
  { id: 'review', hint: '@review' },
  { id: 'documentation', hint: '@docs' },
  { id: 'terminal', hint: '@terminal' }
];

const SUGGESTIONS = [
  'Build a task manager web app with separate pages and shared styles',
  'Write unit tests for my code and run them',
  'Review my code and improve its quality',
  'Generate project documentation with the full tech stack'
];

const MODELS = [
  { id: 'groq', label: 'Groq · GPT-OSS 120B' },
  { id: 'openai', label: 'OpenAI · GPT-4o' },
  { id: 'claude', label: 'Claude Sonnet · PDF/Word' },
  { id: 'gemini', label: 'Gemini Flash Lite' },
  { id: 'gemini-pro', label: 'Gemini Pro' },
  { id: 'deepseek', label: 'DeepSeek Chat' }
];

const STEP_LABELS = {
  execute_terminal_command: (a) => `Run  ${a.command || ''}`,
  install_package: (a) => `Install  ${a.packages || ''}${a.isDev ? ' (dev)' : ''}`,
  run_and_verify: (a) => `Verify  ${a.command || ''}`,
  run_tests: (a) => `Run tests${a.coverage ? ' + coverage' : ''}${a.command ? `  ${a.command}` : ''}`,
  read_terminal_logs: () => 'Read terminal logs',
  write_file: (a) => `Write  ${a.path || ''}`,
  create_file: (a) => `Create  ${a.path || ''}`,
  edit_file: (a) => `Edit  ${a.path || ''}`,
  read_file: (a) => `Read  ${a.path || ''}`,
  list_files: () => 'List workspace files',
  search_code: (a) => `Search  "${a.pattern || ''}"`,
  analyze_code: (a) => `Static analysis  ${a.paths?.length ? a.paths.join(', ') : '(project)'}`,
  detect_tech_stack: () => 'Detect tech stack',
  compile_and_run_code: (a) => `Compile & run  ${a.filePath || a.language || ''}`,
  generate_pdf_document: (a) => `Generate PDF  ${a.title || ''}`,
  generate_word_document: (a) => `Generate Word doc  ${a.title || ''}`,
  manage_env_secrets: () => 'Manage environment secrets'
};

const formatStep = (s) => {
  const tool = s.action?.tool;
  const fn = STEP_LABELS[tool];
  return fn ? fn(s.action?.args || {}).trim() : `Tool  ${tool}`;
};

const WELCOME_MSG = { sender: 'agent', roleId: 'orchestrator', text: '', isWelcome: true };

const formatElapsed = (ms) => {
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};

export default function AgentPanel({ activeFile, workspaceAPI, user, currentProject }) {
  const [conversations, setConversations] = useState([WELCOME_MSG]);
  const [inputValue, setInputValue] = useState('');
  const [isRouting, setIsRouting] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [delegatedAgent, setDelegatedAgent] = useState(null);
  const [selectedModel, setSelectedModel] = useState('groq');
  const [chatLoading, setChatLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [showBYOKModal, setShowBYOKModal] = useState(false);
  const [byokQuotaModel, setByokQuotaModel] = useState(null);
  const [pendingRetryPrompt, setPendingRetryPrompt] = useState(null);
  const [startedAt, setStartedAt] = useState(null);
  const [liveSteps, setLiveSteps] = useState([]); // [{ id, label, status: 'run' | 'ok' | 'fail' }] streamed from the server
  const [now, setNow] = useState(Date.now());
  const [customKeysActive, setCustomKeysActive] = useState({ groq: false, openai: false, claude: false, gemini: false, deepseek: false });
  // Server-side status: which providers have a shared (.env) key + this user's remaining shared quota
  const [keyStatus, setKeyStatus] = useState({ loaded: false, providers: {}, quota: null });
  const recognitionRef = useRef(null);
  const chatEndRef = useRef(null);
  const lastMsgRef = useRef(null);
  const textareaRef = useRef(null);
  const handleSendRef = useRef(null);

  const busy = isRouting || isExecuting;

  // ── Track this user's own BYOK keys (strictly per user) ──────────────
  useEffect(() => {
    purgeLegacyGlobalKeys();
    const updateKeysState = () => setCustomKeysActive(byokStatus(user?.id));
    updateKeysState();
    window.addEventListener('byok_keys_changed', updateKeysState);
    return () => window.removeEventListener('byok_keys_changed', updateKeysState);
  }, [user?.id]);

  const refreshKeyStatus = useCallback(async () => {
    try {
      const res = await authFetch('/api/agent');
      if (!res.ok) return;
      const data = await res.json();
      setKeyStatus({ loaded: true, providers: data.providers || {}, quota: data.quota || null });
    } catch { /* offline: keep previous status */ }
  }, []);

  useEffect(() => { refreshKeyStatus(); }, [refreshKeyStatus, user?.id]);

  // Settings → "Manage API keys"
  useEffect(() => {
    const open = () => { setByokQuotaModel(null); setShowBYOKModal(true); };
    window.addEventListener('open_byok', open);
    return () => window.removeEventListener('open_byok', open);
  }, []);

  // ── Load chat history from DB when project changes ──────────────────
  useEffect(() => {
    if (!currentProject?.id) {
      setConversations([WELCOME_MSG]);
      return;
    }
    const loadHistory = async () => {
      setChatLoading(true);
      try {
        const { data } = await getChatMessages(currentProject.id);
        if (data && data.length > 0) {
          setConversations(data.map(row => ({ sender: row.sender, roleId: row.role_id || 'orchestrator', text: row.text })));
        } else {
          setConversations([WELCOME_MSG]);
        }
      } catch (err) {
        console.warn('Error loading chat history:', err);
        setConversations([WELCOME_MSG]);
      } finally {
        setChatLoading(false);
      }
    };
    loadHistory();
  }, [currentProject?.id]);

  // Elapsed timer while an agent is running
  useEffect(() => {
    if (!busy) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [busy]);

  // New agent reply → show it from its top (long answers stay readable); otherwise stick to the bottom
  useEffect(() => {
    const last = conversations[conversations.length - 1];
    if (!busy && last?.sender === 'agent' && !last.isWelcome) {
      lastMsgRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [conversations, busy]);

  // Auto-grow composer
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [inputValue]);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  // Only the user's own key is ever read in the browser; shared keys stay on the server.
  const getApiKeyForModel = (model) => getByokKey(user?.id, providerOfModel(model));
  const keyKind = providerOfModel(selectedModel);
  const hasByok = Boolean(customKeysActive[keyKind]);
  const hasShared = Boolean(keyStatus.providers?.[keyKind]?.shared);
  const quota = keyStatus.quota;
  const sharedExhausted = hasShared && quota && quota.remaining <= 0;
  const hasKey = hasByok || (hasShared && !sharedExhausted) || !keyStatus.loaded;

  // ── Voice Input (Web Speech Recognition) ──────────────────────────
  const handleToggleVoiceRecording = () => {
    const SpeechRecognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
    if (!SpeechRecognition) {
      alert('Speech recognition is not supported in this browser. Please use Chrome, Edge, or Safari.');
      return;
    }
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';
      const initialPrompt = inputValue ? inputValue.trim() + ' ' : '';
      recognition.onstart = () => setIsListening(true);
      recognition.onresult = (event) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i++) transcript += event.results[i][0].transcript;
        setInputValue(initialPrompt + transcript);
      };
      recognition.onerror = (event) => { if (event.error !== 'no-speech') setIsListening(false); };
      recognition.onend = () => setIsListening(false);
      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.error('Error starting speech recognition:', err);
      setIsListening(false);
    }
  };

  const handleInsertCode = (code) => {
    if (window.applyCodeToIDE) window.applyCodeToIDE(code);
    else alert('Open a file in the editor first.');
  };

  const openFile = (path) => window.dispatchEvent(new CustomEvent('ide_open_file', { detail: { path } }));

  const isQuotaExceededError = (error) => {
    const msg = (error?.message || '').toLowerCase();
    const status = error?.status || error?.statusCode;
    return status === 429 || /429|rate limit|quota|resource_exhausted|insufficient_quota|credit balance|tokens per minute|requests per day|rate_limit_exceeded|insufficient balance/.test(msg);
  };

  const pushSystem = (text) => setConversations(prev => [...prev, { sender: 'agent', roleId: 'system', text, isError: true }]);

  const handleKeySavedAndRetry = (modelId, newKey) => {
    setShowBYOKModal(false);
    setByokQuotaModel(null);
    if (modelId) setSelectedModel(modelId);
    if (pendingRetryPrompt) {
      const taskToRetry = pendingRetryPrompt;
      setPendingRetryPrompt(null);
      setTimeout(() => handleSendMessage(taskToRetry, newKey, modelId), 300);
    }
  };

  const handleSendMessage = async (textToSend, overrideKey = null, overrideModel = null) => {
    const prompt = (textToSend || inputValue || '').trim();
    if (!prompt || busy) return;

    // Vague request ("fix it"): ask the clarifying question straight away instead of guessing an agent
    const clarifying = needsClarification(prompt, { activeFile, hasFiles: (workspaceAPI?.listFiles?.() || []).length > 0 });
    if (clarifying) {
      setConversations(prev => [...prev.filter(m => !m.isWelcome), { sender: 'user', text: prompt }, { sender: 'agent', roleId: 'orchestrator', text: clarifying }]);
      setInputValue('');
      return;
    }

    const modelToUse = overrideModel || selectedModel;
    const provider = providerOfModel(modelToUse);
    // BYOK key if the user has one, otherwise '' → the server uses the shared key + quota
    const currentApiKey = (overrideKey || getApiKeyForModel(modelToUse) || '').trim();
    const sharedAvailable = !keyStatus.loaded || (keyStatus.providers?.[provider]?.shared && !(keyStatus.quota && keyStatus.quota.remaining <= 0));
    if (!currentApiKey && !sharedAvailable) {
      setPendingRetryPrompt(prompt);
      setByokQuotaModel(modelToUse);
      setShowBYOKModal(true);
      return;
    }

    setConversations(prev => [...prev.filter(m => !m.isWelcome), { sender: 'user', text: prompt }]);
    setInputValue('');
    setIsRouting(true);
    setDelegatedAgent(null);
    setLiveSteps([]);
    const t0 = Date.now();
    setStartedAt(t0);
    setNow(t0);

    if (currentProject?.id && user?.id) {
      saveChatMessage(currentProject.id, user.id, 'user', null, prompt).catch(() => {});
    }

    try {
      const history = conversations
        .filter(msg => !msg.isWelcome && !msg.isError)
        .slice(-6)
        .map(msg => `${msg.sender === 'user' ? 'Human' : `${msg.roleId || 'Agent'} Agent`}: ${(msg.text || '').slice(0, 1500)}`)
        .join('\n');

      const result = await runOrchestratedTask({
        modelProvider: modelToUse,
        apiKey: currentApiKey,
        workspaceAPI,
        prompt,
        history,
        activeFile,
        projectId: clientProjectId(currentProject, user),
        onProgress: (ev) => {
          if (ev.type === 'step') setLiveSteps(prev => [...prev, { id: ev.id, label: ev.label, status: 'run' }].slice(-40));
          else if (ev.type === 'step_done') setLiveSteps(prev => prev.map(s => (s.id === ev.id ? { ...s, status: ev.ok ? 'ok' : 'fail' } : s)));
        },
        onRoutingComplete: (selectedAgent) => {
          setIsRouting(false);
          setDelegatedAgent(selectedAgent);
          setIsExecuting(true);
        }
      });

      if (result.quota) setKeyStatus(s => ({ ...s, quota: result.quota }));
      const agentMsg = {
        sender: 'agent',
        roleId: result.agentRole,
        text: result.response,
        modifiedFiles: result.modifiedFiles || [],
        documents: result.documents || [],
        devServers: (result.devServers || []).filter(s => s.status === 'running'),
        testSummary: result.testSummary || null,
        steps: (result.intermediateSteps || []).map(formatStep),
        durationMs: Date.now() - t0
      };
      setConversations(prev => [...prev, agentMsg]);
      if (result.devServers?.length) window.dispatchEvent(new CustomEvent('ide:devserver-changed'));

      if (currentProject?.id && user?.id) {
        const docLinks = (result.documents || []).map(d => `\n\n[${d.name}](${d.url})`).join('');
        saveChatMessage(currentProject.id, user.id, 'agent', result.agentRole, result.response + docLinks).catch(() => {});
      }
    } catch (error) {
      const errorMsg = error?.message || '';
      const code = error?.code;
      const providerName = MODELS.find(m => m.id === modelToUse)?.label || modelToUse;
      if (error?.quota) setKeyStatus(s => ({ ...s, quota: error.quota }));
      const needsOwnKey = code === 'SHARED_QUOTA_EXCEEDED' || code === 'NO_SHARED_KEY' ||
        (error?.keySource === 'shared' && (code === 'PROVIDER_KEY' || code === 'PROVIDER_RATE_LIMIT'));
      const isKeyInvalid = code === 'PROVIDER_KEY' || (!code && /invalid api key|invalid_api_key/i.test(errorMsg));

      if (code === 'AUTH') {
        pushSystem(`**Please sign in again.** ${errorMsg}`);
      } else if (needsOwnKey) {
        setPendingRetryPrompt(prompt);
        setByokQuotaModel(modelToUse);
        setShowBYOKModal(true);
        pushSystem(`**${code === 'SHARED_QUOTA_EXCEEDED' ? 'Daily shared quota used up' : code === 'NO_SHARED_KEY' ? 'No shared key for this model' : 'Shared key unavailable'}.** ${errorMsg}`);
      } else if (isKeyInvalid) {
        setPendingRetryPrompt(prompt);
        setByokQuotaModel(modelToUse);
        setShowBYOKModal(true);
        pushSystem(`**Invalid API key for ${providerName}.** The provider rejected the key — check it in your provider console and update it in **API Keys**.`);
      } else if (isQuotaExceededError(error)) {
        if (customKeysActive[providerOfModel(modelToUse)]) {
          pushSystem(`**Rate limit reached for ${providerName}.** Wait ~20 seconds and resend, or switch to another model.`);
        } else {
          setPendingRetryPrompt(prompt);
          setByokQuotaModel(modelToUse);
          setShowBYOKModal(true);
          pushSystem(`**Shared quota reached for ${providerName}.** Add your own API key to continue.`);
        }
      } else if (error?.name === 'AbortError' || errorMsg.includes('aborted')) {
        pushSystem('**Connection interrupted.** The request was cancelled or timed out — please send it again.');
      } else {
        pushSystem(`**Something went wrong.** ${errorMsg}`);
      }
    } finally {
      setIsRouting(false);
      setIsExecuting(false);
      setStartedAt(null);
      setLiveSteps([]);
    }
  };

  handleSendRef.current = handleSendMessage;

  useEffect(() => {
    const handleDebugRequest = (e) => {
      const { command, errorLog, activeFile: file } = e.detail || {};
      const debugPrompt = `Debug: "${command || file}" failed.\n\n\`\`\`\n${errorLog || 'Check terminal logs'}\n\`\`\`\n\nFind the root cause in ${file || 'the code'}, fix it, and re-run to verify.`;
      handleSendRef.current?.(debugPrompt);
    };
    window.addEventListener('terminal_debug_request', handleDebugRequest);
    return () => window.removeEventListener('terminal_debug_request', handleDebugRequest);
  }, []);

  const handleClearChat = async () => {
    if (!confirm('Clear the chat history for this project?')) return;
    if (currentProject?.id) await clearChatMessages(currentProject.id);
    setConversations([WELCOME_MSG]);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const activeProfile = getProfile(isRouting ? 'orchestrator' : delegatedAgent);
  const ActiveIcon = activeProfile.icon;
  const onlyWelcome = conversations.length === 1 && conversations[0].isWelcome;

  return (
    <div className="chat">
      {/* ── Header ── */}
      <div className="chat-header">
        <div className="chat-title">
          <div className="chat-title-mark"><Sparkles size={13} /></div>
          <span className="chat-title-text">Agents</span>
        </div>
        <select
          className="ui-select chat-model-select"
          value={selectedModel}
          onChange={(e) => setSelectedModel(e.target.value)}
          aria-label="Model"
          title="Model used by the agents"
        >
          {MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <button
          type="button"
          className={`ui-badge${hasByok ? ' ui-badge--success' : sharedExhausted ? ' ui-badge--error' : ''}`}
          style={{ cursor: 'pointer', height: 24 }}
          onClick={() => { setByokQuotaModel(null); setShowBYOKModal(true); }}
          title={hasByok
            ? 'Using your own API key for this model (no shared limit). Click to manage keys.'
            : hasShared && quota
              ? `Using the shared key: ${quota.remaining} of ${quota.limit} requests left today. Click to add your own key.`
              : 'Add your own API key'}
          aria-label="API keys"
        >
          <KeyRound size={11} />
          {hasByok ? 'Your key' : hasShared && quota ? `${quota.remaining}/${quota.limit}` : 'Keys'}
        </button>
        <button
          type="button"
          className="ui-icon-btn ui-icon-btn--sm ui-icon-btn--danger"
          onClick={handleClearChat}
          title="Clear chat"
          aria-label="Clear chat"
          disabled={busy}
        >
          <Trash2 size={14} />
        </button>
      </div>

      {!hasKey && (
        <button type="button" className="chat-banner" onClick={() => { setByokQuotaModel(selectedModel); setShowBYOKModal(true); }}>
          <TriangleAlert size={14} />
          <span>
            {sharedExhausted
              ? `You've used today's ${quota.limit} shared requests. Add your own key to continue.`
              : 'This model has no shared key on this server. Add your own key to use it.'}
          </span>
        </button>
      )}

      {/* ── Conversation ── */}
      <div className="chat-feed">
        {chatLoading && (
          <div className="ui-empty"><span className="ui-spinner" /> Loading conversation…</div>
        )}

        {!chatLoading && onlyWelcome && (
          <div className="welcome">
            <div>
              <div className="welcome-title">What should we build?</div>
              <p className="welcome-sub">
                I am the Master Orchestrator. Describe a task and I route it to the right specialist: Coding, Debugging, Testing, Review, Documentation, Terminal and more. Start a message with an
                agent mention (e.g. <code className="ui-kbd" style={{ height: 'auto' }}>@review</code>) to pick one yourself.
              </p>
            </div>
            <div>
              <div className="welcome-label" style={{ marginBottom: 8 }}>Specialists</div>
              <div className="agent-grid">
                {AGENT_TILES.map(t => {
                  const p = getProfile(t.id);
                  const Icon = p.icon;
                  return (
                    <button key={t.id} type="button" className="agent-tile" onClick={() => { setInputValue(`${t.hint} `); textareaRef.current?.focus(); }} title={`Mention ${t.hint}`}>
                      <Icon size={14} color={p.color} />
                      <span>{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="welcome-label" style={{ marginBottom: 8 }}>Try</div>
              <div className="suggestion-list">
                {SUGGESTIONS.map(s => (
                  <button key={s} type="button" className="suggestion" onClick={() => handleSendMessage(s)} disabled={busy}>
                    <Sparkles size={13} />
                    <span>{s}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {!chatLoading && conversations.filter(m => !m.isWelcome).map((msg, index, arr) => {
          const ref = index === arr.length - 1 ? lastMsgRef : undefined;
          return msg.sender === 'user'
            ? (
              <div key={index} ref={ref} className="msg msg-user">
                <div className="msg-bubble">{msg.text}</div>
              </div>
            )
            : <AgentMessage key={index} ref={ref} msg={msg} onInsertCode={handleInsertCode} onOpenFile={openFile} />;
        })}

        {busy && (
          <div className="msg">
            <div className="msg-head">
              <div className="msg-avatar" style={{ background: activeProfile.color }}><ActiveIcon size={13} /></div>
              <span className="msg-name">{isRouting ? 'Orchestrator' : `${activeProfile.name} Agent`}</span>
            </div>
            <div className="run-card">
              <span className="ui-spinner" />
              <span style={{ flex: 1, minWidth: 0 }}>
                {isRouting ? 'Routing your request…' : <><strong>{activeProfile.name}</strong> agent is working on it</>}
              </span>
              {startedAt && <span className="msg-meta">{formatElapsed(now - startedAt)}</span>}
              {liveSteps.length > 0 && (
                <ul className="run-steps" aria-live="polite">
                  {liveSteps.length > 5 && <li className="run-step-more">{liveSteps.length - 5} earlier steps done</li>}
                  {liveSteps.slice(-5).map(st => (
                    <li key={st.id} className={`run-step${st.status === 'run' ? ' is-active' : st.status === 'fail' ? ' is-failed' : ''}`}>
                      <span className="run-step-icon">
                        {st.status === 'run' ? <span className="ui-spinner" style={{ width: 10, height: 10 }} />
                          : st.status === 'fail' ? <CircleAlert size={12} /> : <CircleCheck size={12} color="var(--success)" />}
                      </span>
                      <span title={st.label}>{st.label}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* ── Composer ── */}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); handleSendMessage(); }}>
        <div className={`composer-box${isListening ? ' is-listening' : ''}`}>
          <textarea
            ref={textareaRef}
            className="composer-textarea"
            rows={1}
            placeholder={isListening ? 'Listening… speak now' : busy ? 'Agent is working…' : 'Ask the agents to build, fix, test, review or document…'}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={busy}
            aria-label="Message"
          />
          <div className="composer-actions">
            <span className="composer-hint">
              {activeFile ? <><FileCode size={11} style={{ verticalAlign: '-1px', marginRight: 4 }} />{activeFile.split('/').pop()}</> : 'Enter to send · Shift+Enter for new line'}
            </span>
            <button
              type="button"
              className={`ui-icon-btn ui-icon-btn--sm${isListening ? ' ui-icon-btn--active' : ''}`}
              onClick={handleToggleVoiceRecording}
              title={isListening ? 'Stop voice input' : 'Voice input'}
              aria-label="Voice input"
              disabled={busy}
              style={isListening ? { color: 'var(--error)', background: 'var(--error-glow)' } : undefined}
            >
              {isListening ? <MicOff size={14} /> : <Mic size={14} />}
            </button>
            <button type="submit" className="composer-send" disabled={busy || !inputValue.trim()} title="Send (Enter)" aria-label="Send">
              {busy ? <Square size={12} fill="currentColor" /> : <ArrowUp size={16} />}
            </button>
          </div>
        </div>
      </form>

      <BYOKModal
        isOpen={showBYOKModal}
        userId={user?.id}
        onClose={() => { setShowBYOKModal(false); setByokQuotaModel(null); }}
        quotaModel={byokQuotaModel}
        onKeySavedAndRetry={handleKeySavedAndRetry}
        keyStatus={keyStatus}
      />
    </div>
  );
}

const AgentMessage = React.forwardRef(function AgentMessage({ msg, onInsertCode, onOpenFile }, ref) {
  const [showSteps, setShowSteps] = useState(false);
  const [copied, setCopied] = useState(false);
  const profile = getProfile(msg.roleId);
  const Icon = profile.icon;
  const files = msg.modifiedFiles || [];
  const steps = msg.steps || [];
  const ts = msg.testSummary;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(msg.text || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* ignore */ }
  };

  return (
    <div ref={ref} className={`msg${msg.isError ? ' msg-system' : ''}`} style={{ scrollMarginTop: 12 }}>
      <div className="msg-head">
        <div className="msg-avatar" style={{ background: msg.isError ? 'var(--error)' : profile.color }}>
          {msg.isError ? <CircleAlert size={13} /> : <Icon size={13} />}
        </div>
        <span className="msg-name">{msg.isError ? 'System' : `${profile.name} Agent`}</span>
        {msg.durationMs > 0 && <span className="msg-meta">· {formatElapsed(msg.durationMs)}</span>}
        {!msg.isError && (
          <div className="msg-actions">
            <button type="button" className="ui-icon-btn ui-icon-btn--sm" onClick={copy} title="Copy response" aria-label="Copy response">
              {copied ? <Check size={13} color="var(--success)" /> : <Copy size={13} />}
            </button>
          </div>
        )}
      </div>

      <div className="msg-body">
        <MarkdownMessage text={msg.text || ''} onInsertCode={onInsertCode} />
      </div>

      {ts?.detected && (
        <div className="msg-section">
          <div className="test-summary">
            {ts.failed === 0 && ts.exitCode === 0
              ? <CircleCheck size={14} color="var(--success)" />
              : <CircleAlert size={14} color="var(--error)" />}
            <span className="ui-badge ui-badge--success">{ts.passed} passed</span>
            {ts.failed > 0 && <span className="ui-badge ui-badge--error">{ts.failed} failed</span>}
            {ts.skipped > 0 && <span className="ui-badge">{ts.skipped} skipped</span>}
            {ts.coverage && <span className="ui-badge ui-badge--info">coverage {ts.coverage}</span>}
            {ts.framework && <span style={{ marginLeft: 'auto' }}>{ts.framework}</span>}
          </div>
        </div>
      )}

      {msg.devServers?.length > 0 && (
        <div className="msg-section">
          {msg.devServers.map(srv => (
            <div key={`${srv.name}-${srv.startedAt}`} className="doc-card">
              <div className="doc-card-icon"><Globe size={16} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="doc-card-name">{srv.framework || 'Web app'} · {srv.name}</div>
                <div className="doc-card-meta">{srv.url}</div>
              </div>
              <a className="ui-btn ui-btn--sm ui-btn--primary" href={srv.url} target="_blank" rel="noopener noreferrer" title="Open the running app in a new tab"><ExternalLink size={12} /> Open app</a>
            </div>
          ))}
        </div>
      )}

      {msg.documents?.length > 0 && (
        <div className="msg-section">
          {msg.documents.map(doc => (
            <div key={doc.url} className="doc-card">
              <div className={`doc-card-icon${doc.format === 'docx' ? ' is-docx' : ''}`}><FileText size={16} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="doc-card-name">{doc.name}</div>
                <div className="doc-card-meta">{doc.format.toUpperCase()} · {doc.sizeKb} KB</div>
              </div>
              {doc.format === 'pdf' && (
                <a className="ui-icon-btn ui-icon-btn--sm ui-icon-btn--outline" href={doc.url} target="_blank" rel="noopener noreferrer" title="Open in a new tab" aria-label="Open"><ExternalLink size={12} /></a>
              )}
              <a className="ui-btn ui-btn--sm ui-btn--primary" href={`${doc.url}?download=1`} title="Download"><Download size={12} /> Download</a>
            </div>
          ))}
        </div>
      )}

      {(files.length > 0 || steps.length > 0) && (
        <div className="msg-section">
          {files.length > 0 && (
            <div className="file-chips">
              {files.slice(0, 12).map(f => (
                <button key={f} type="button" className="file-chip" onClick={() => onOpenFile(f)} title={`Open ${f}`}>
                  <FileCode size={11} /><span>{f.replace(/^\//, '')}</span>
                </button>
              ))}
              {files.length > 12 && <span className="file-chip">+{files.length - 12} more</span>}
            </div>
          )}
          {steps.length > 0 && (
            <>
              <button type="button" className="msg-disclosure" onClick={() => setShowSteps(v => !v)} aria-expanded={showSteps}>
                {showSteps ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <Wrench size={11} /> {steps.length} step{steps.length > 1 ? 's' : ''}
              </button>
              {showSteps && (
                <div className="msg-steps">
                  {steps.map((s, i) => (
                    <div key={i} className="msg-step"><ChevronRight size={10} /><span title={s}>{s}</span></div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
});
