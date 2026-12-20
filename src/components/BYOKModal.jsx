'use client';
import React, { useState, useEffect } from 'react';
import { KeyRound, TriangleAlert, Check, ExternalLink, X, Eye, EyeOff, Trash2, ArrowRight } from 'lucide-react';
import { getByokKey, setByokKey, removeByokKey, providerOfModel } from '../utils/byokKeys';

const MODEL_INFO = [
  { id: 'groq', name: 'Groq', detail: 'GPT-OSS 120B · fast inference', placeholder: 'gsk_…', docsUrl: 'https://console.groq.com/keys', color: '#f97316' },
  { id: 'openai', name: 'OpenAI', detail: 'GPT-4o', placeholder: 'sk-proj-…', docsUrl: 'https://platform.openai.com/api-keys', color: '#10a37f' },
  { id: 'claude', name: 'Anthropic Claude', detail: 'Sonnet · enables PDF/Word docs', placeholder: 'sk-ant-…', docsUrl: 'https://console.anthropic.com/settings/keys', color: '#d97706' },
  { id: 'gemini', name: 'Google Gemini', detail: '2.5 Flash & 2.5 Pro', placeholder: 'AIza…', docsUrl: 'https://aistudio.google.com/app/apikey', color: '#4285f4' },
  { id: 'deepseek', name: 'DeepSeek', detail: 'DeepSeek Chat', placeholder: 'sk-…', docsUrl: 'https://platform.deepseek.com/api_keys', color: '#3b82f6' }
];

const providerOf = providerOfModel;

export default function BYOKModal({ isOpen, onClose, quotaModel = null, onKeySavedAndRetry = null, userId = null, keyStatus = null }) {
  const [keys, setKeys] = useState({ groq: '', openai: '', claude: '', gemini: '', deepseek: '' });
  const [stored, setStored] = useState({});
  const [showKey, setShowKey] = useState({});
  const [savedStatus, setSavedStatus] = useState({});

  useEffect(() => {
    if (!isOpen) return;
    const next = Object.fromEntries(MODEL_INFO.map(m => [m.id, getByokKey(userId, m.id)]));
    setKeys(next);
    setStored(Object.fromEntries(Object.entries(next).map(([k, v]) => [k, Boolean(v)])));
  }, [isOpen, userId]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const target = providerOf(quotaModel);

  const handleSaveKey = (modelId, shouldRetry = false) => {
    const trimmed = (keys[modelId] || '').trim();
    setByokKey(userId, modelId, trimmed); // stored for this user only
    setKeys(prev => ({ ...prev, [modelId]: trimmed }));
    setStored(prev => ({ ...prev, [modelId]: Boolean(trimmed) }));
    setSavedStatus(prev => ({ ...prev, [modelId]: true }));
    setTimeout(() => setSavedStatus(prev => ({ ...prev, [modelId]: false })), 1800);
    if (shouldRetry && onKeySavedAndRetry) onKeySavedAndRetry(quotaModel || modelId, trimmed);
  };

  const handleRemoveKey = (modelId) => {
    removeByokKey(userId, modelId);
    setKeys(prev => ({ ...prev, [modelId]: '' }));
    setStored(prev => ({ ...prev, [modelId]: false }));
  };

  // Show the provider that needs attention first
  const ordered = target ? [...MODEL_INFO].sort((a, b) => (a.id === target ? -1 : b.id === target ? 1 : 0)) : MODEL_INFO;

  return (
    <div className="ui-modal-overlay" onClick={onClose}>
      <div className="ui-modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="API keys">
        <div className="ui-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="ui-empty-icon" style={{ width: 32, height: 32, margin: 0 }}><KeyRound size={15} /></div>
            <div>
              <div className="ui-modal-title">API keys</div>
              <div className="ui-modal-sub">
                {keyStatus?.quota
                  ? <>Shared quota: <strong>{keyStatus.quota.remaining}</strong> of {keyStatus.quota.limit} requests left today. Your own keys have no shared limit.</>
                  : 'Use your own provider keys instead of the shared quota.'}
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} className="ui-icon-btn" title="Close" aria-label="Close"><X size={16} /></button>
        </div>

        <div className="ui-modal-body" style={{ gap: 10 }}>
          {quotaModel && (
            <div style={st.banner}>
              <TriangleAlert size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <strong>A key is needed for {MODEL_INFO.find(m => m.id === target)?.name || quotaModel}.</strong>{' '}
                Add it below and choose <em>Save &amp; continue</em> to resume your task.
              </div>
            </div>
          )}

          {ordered.map(model => {
            const isTargeted = target === model.id;
            const dirty = (keys[model.id] || '').trim() !== '' || stored[model.id];
            return (
              <div key={model.id} style={{ ...st.row, ...(isTargeted ? st.rowTarget : {}) }}>
                <div style={st.rowHead}>
                  <span style={{ ...st.dot, background: model.color }} />
                  <span style={st.name}>{model.name}</span>
                  <span style={st.detail}>{model.detail}</span>
                  <span style={{ flex: 1 }} />
                  {stored[model.id]
                    ? <span className="ui-badge ui-badge--success"><Check size={10} /> Your key</span>
                    : keyStatus?.providers?.[model.id]?.shared
                      ? <span className="ui-badge" title="Uses the platform's shared key, limited per user per day">Shared key</span>
                      : <span className="ui-badge ui-badge--warning" title="No shared key on this server — add your own to use this model">Key required</span>}
                  <a href={model.docsUrl} target="_blank" rel="noreferrer" className="ui-icon-btn ui-icon-btn--sm" title={`Get a ${model.name} key`} aria-label={`Get a ${model.name} key`}>
                    <ExternalLink size={12} />
                  </a>
                </div>
                <div style={st.inputRow}>
                  <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                    <input
                      type={showKey[model.id] ? 'text' : 'password'}
                      placeholder={model.placeholder}
                      value={keys[model.id]}
                      onChange={e => setKeys(prev => ({ ...prev, [model.id]: e.target.value }))}
                      onKeyDown={e => { if (e.key === 'Enter') handleSaveKey(model.id, isTargeted && !!onKeySavedAndRetry); }}
                      className="ui-input"
                      style={{ width: '100%', paddingRight: 32, fontFamily: 'var(--font-mono)' }}
                      aria-label={`${model.name} API key`}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey(prev => ({ ...prev, [model.id]: !prev[model.id] }))}
                      className="ui-icon-btn ui-icon-btn--sm"
                      style={{ position: 'absolute', right: 2, top: 2 }}
                      title={showKey[model.id] ? 'Hide key' : 'Show key'}
                      aria-label={showKey[model.id] ? 'Hide key' : 'Show key'}
                    >
                      {showKey[model.id] ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>
                  {stored[model.id] && (
                    <button type="button" onClick={() => handleRemoveKey(model.id)} className="ui-icon-btn ui-icon-btn--danger ui-icon-btn--outline" title="Remove key (use shared quota)" aria-label="Remove key">
                      <Trash2 size={13} />
                    </button>
                  )}
                  {isTargeted && onKeySavedAndRetry ? (
                    <button type="button" onClick={() => handleSaveKey(model.id, true)} className="ui-btn ui-btn--primary" disabled={!keys[model.id]?.trim()}>
                      Save &amp; continue <ArrowRight size={13} />
                    </button>
                  ) : (
                    <button type="button" onClick={() => handleSaveKey(model.id, false)} className={`ui-btn${savedStatus[model.id] ? ' ui-btn--success' : ''}`} disabled={!dirty}>
                      {savedStatus[model.id] ? <><Check size={13} /> Saved</> : 'Save'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="ui-modal-footer" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="ui-help" style={{ maxWidth: 380 }}>
            Your keys are stored in this browser for your account only, used only for your requests, and sent to the provider through this app&apos;s server. They are never shared with other users.
          </span>
          <button type="button" onClick={onClose} className="ui-btn">Done</button>
        </div>
      </div>
    </div>
  );
}

const st = {
  banner: {
    display: 'flex', gap: 8, padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'var(--warning-glow)',
    color: 'var(--text-primary)', fontSize: 'var(--fs-xs)', lineHeight: 1.5
  },
  row: { display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px', borderRadius: 'var(--radius-md)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--border-color)', background: 'var(--bg-secondary)', boxShadow: 'none' },
  rowTarget: { borderColor: 'var(--color-primary)', boxShadow: '0 0 0 3px var(--color-primary-glow)' },
  rowHead: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
  dot: { width: 8, height: 8, borderRadius: '50%', flexShrink: 0 },
  name: { fontSize: 'var(--fs-sm)', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap' },
  detail: { fontSize: 'var(--fs-2xs)', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  inputRow: { display: 'flex', gap: 6, alignItems: 'center' }
};
