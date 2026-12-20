'use client';
import React, { useState, useEffect } from 'react';
import { Settings as SettingsIcon, X, Moon, Sun, Trash2, KeyRound, Database, RotateCcw } from 'lucide-react';
import { clearProgressLogs } from '../utils/progressLogger';

/**
 * IDE preferences. LLM API keys are managed per user in the "API keys" dialog (BYOK);
 * shared platform keys live only on the server (.env.local) and are never shown here.
 */
export default function SettingsModal({ onClose, currentProject }) {
  const [dbUrl, setDbUrl] = useState('');
  const [dbKey, setDbKey] = useState('');
  const [theme, setTheme] = useState('dark');
  const [zoom, setZoom] = useState(1);
  const [hadDbOverride, setHadDbOverride] = useState(false);

  useEffect(() => {
    setDbUrl(localStorage.getItem('supabase_url') || '');
    setDbKey(localStorage.getItem('supabase_anon_key') || '');
    setHadDbOverride(Boolean(localStorage.getItem('supabase_url') || localStorage.getItem('supabase_anon_key')));
    setTheme(localStorage.getItem('ide_theme') || 'dark');
    setZoom(parseFloat(localStorage.getItem('ide_zoom')) || 1);
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSave = (e) => {
    e.preventDefault();
    if (dbUrl.trim() && dbKey.trim()) {
      localStorage.setItem('supabase_url', dbUrl.trim());
      localStorage.setItem('supabase_anon_key', dbKey.trim());
    } else {
      localStorage.removeItem('supabase_url');
      localStorage.removeItem('supabase_anon_key');
    }
    localStorage.setItem('ide_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('ide_zoom', String(zoom));
    window.dispatchEvent(new Event('ide_zoom_updated'));
    onClose();
  };

  const resetConnection = () => {
    localStorage.removeItem('supabase_url');
    localStorage.removeItem('supabase_anon_key');
    setDbUrl('');
    setDbKey('');
    setHadDbOverride(false);
  };

  const clearHistory = () => {
    if (window.confirm('Clear the activity history for this project? File timestamps are kept.')) {
      clearProgressLogs(currentProject?.id);
    }
  };

  const openKeys = () => {
    onClose();
    setTimeout(() => window.dispatchEvent(new Event('open_byok')), 50);
  };

  return (
    <div className="ui-modal-overlay" onClick={onClose}>
      <form className="ui-modal" style={{ maxWidth: 520 }} onClick={e => e.stopPropagation()} onSubmit={handleSave} role="dialog" aria-modal="true" aria-label="Settings">
        <div className="ui-modal-header">
          <div className="ui-modal-title"><SettingsIcon size={16} /> Settings</div>
          <button type="button" onClick={onClose} className="ui-icon-btn" aria-label="Close"><X size={16} /></button>
        </div>

        <div className="ui-modal-body">
          <section style={st.section}>
            <div style={st.sectionTitle}>Appearance</div>
            <div className="ui-field">
              <span className="ui-label">Theme</span>
              <div style={st.segment}>
                {[['dark', Moon, 'Dark'], ['light', Sun, 'Light']].map(([id, Icon, label]) => (
                  <button key={id} type="button" onClick={() => setTheme(id)} style={theme === id ? st.segActive : st.seg} aria-pressed={theme === id}>
                    <Icon size={14} /> {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="ui-field">
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="ui-label">Interface scale</span>
                <span className="ui-help">{Math.round(zoom * 100)}%</span>
              </div>
              <input type="range" min="0.7" max="1.5" step="0.05" value={zoom} onChange={e => setZoom(parseFloat(e.target.value))} style={{ accentColor: 'var(--color-primary)' }} aria-label="Interface scale" />
            </div>
          </section>

          <section style={st.section}>
            <div style={st.sectionTitle}>AI model keys</div>
            <p className="ui-help">
              Everyone gets a daily allowance on the platform&apos;s shared keys. Add your own keys to use any model without that limit —
              they are stored for your account only and used only for your requests.
            </p>
            <button type="button" className="ui-btn" style={{ alignSelf: 'flex-start' }} onClick={openKeys}>
              <KeyRound size={13} /> Manage API keys
            </button>
          </section>

          <section style={st.section}>
            <div style={st.sectionTitle}><Database size={13} /> Database connection (optional)</div>
            <p className="ui-help">Override the Supabase project used by the IDE in this browser. Leave empty to use the server configuration.</p>
            <div className="ui-field">
              <label className="ui-label" htmlFor="db-url">Supabase project URL</label>
              <input id="db-url" type="url" placeholder="https://xyz.supabase.co" value={dbUrl} onChange={e => setDbUrl(e.target.value)} className="ui-input" />
            </div>
            <div className="ui-field">
              <label className="ui-label" htmlFor="db-key">Supabase anon key</label>
              <input id="db-key" type="password" placeholder="eyJhbGciOi…" value={dbKey} onChange={e => setDbKey(e.target.value)} className="ui-input" autoComplete="off" />
            </div>
            {hadDbOverride && (
              <button type="button" className="ui-btn ui-btn--sm ui-btn--danger" style={{ alignSelf: 'flex-start' }} onClick={resetConnection}>
                <RotateCcw size={12} /> Remove override
              </button>
            )}
          </section>

          <section style={st.section}>
            <div style={st.sectionTitle}>Data</div>
            <button type="button" className="ui-btn ui-btn--danger" style={{ alignSelf: 'flex-start' }} onClick={clearHistory}>
              <Trash2 size={13} /> Clear activity history
            </button>
          </section>
        </div>

        <div className="ui-modal-footer">
          <button type="button" className="ui-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="ui-btn ui-btn--primary">Save</button>
        </div>
      </form>
    </div>
  );
}

const st = {
  section: { display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 14, borderBottom: '1px solid var(--border-color)' },
  sectionTitle: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--fs-sm)', fontWeight: 600, color: 'var(--text-primary)' },
  segment: { display: 'flex', padding: 2, gap: 2, borderRadius: 'var(--radius-md)', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)' },
  seg: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 30, border: 'none', borderRadius: 'var(--radius-sm)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 'var(--fs-xs)', fontWeight: 500 },
  segActive: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 30, border: 'none', borderRadius: 'var(--radius-sm)', background: 'var(--bg-active)', color: 'var(--text-primary)', fontSize: 'var(--fs-xs)', fontWeight: 600, boxShadow: 'var(--shadow-sm)' }
};
