'use client';
import React, { useState, useEffect } from 'react';
import { supabase, saveTheme } from '../supabaseClient';
import { Cpu, LogOut, Settings, Database, FolderOpen, Shield, Moon, Sun, ChevronRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { BRAND } from '../utils/brand';

const SettingsModal = dynamic(() => import('./SettingsModal'), { ssr: false });
const GitHubModal = dynamic(() => import('./GitHubModal'), { ssr: false });

const GitHubIcon = ({ size = 14 }) => (
  <svg height={size} width={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
  </svg>
);

export default function Navbar({ user, profile, isDemoMode, onLogout, currentProject, fileSystem }) {
  const [showSettings, setShowSettings] = useState(false);
  const [showGitHubModal, setShowGitHubModal] = useState(false);
  const [theme, setTheme] = useState('dark');

  useEffect(() => {
    setTheme(localStorage.getItem('ide_theme') || 'dark');
  }, []);

  useEffect(() => {
    const handleOpenSettings = () => setShowSettings(true);
    window.addEventListener('open_settings', handleOpenSettings);
    return () => window.removeEventListener('open_settings', handleOpenSettings);
  }, []);

  const handleToggleTheme = async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('ide_theme', next);
    if (user?.id) localStorage.setItem(`ide_theme_${user.id}`, next);
    document.documentElement.setAttribute('data-theme', next);
    if (user?.id && !isDemoMode) await saveTheme(user.id, next);
  };

  const handleLogout = async () => {
    try { await supabase.auth.signOut(); } catch (error) { console.error('Logout error:', error); }
    onLogout();
  };

  const displayName = user?.user_metadata?.display_name || profile?.display_name || 'Developer';

  return (
    <>
      <nav className="ide-navbar">
        <div className="ide-brand">
          <div className="ide-brand-mark"><Cpu size={15} /></div>
          <span className="ide-brand-name" title={BRAND.name}>{BRAND.name}</span>
          <div className="ide-breadcrumb">
            <ChevronRight size={14} className="ide-breadcrumb-sep" />
            <button
              type="button"
              className="ide-breadcrumb-item"
              onClick={() => window.dispatchEvent(new CustomEvent('ide_set_sidebar', { detail: { view: 'projects' } }))}
              title="Switch project"
            >
              <FolderOpen size={13} color="var(--text-muted)" />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{currentProject?.name || 'Local workspace'}</span>
            </button>
          </div>
        </div>

        <div className="ide-nav-actions">
          <button
            type="button"
            className={`ui-badge ${isDemoMode ? 'ui-badge--warning' : 'ui-badge--success'}`}
            onClick={() => window.dispatchEvent(new Event('open_database_view'))}
            title={isDemoMode ? 'Demo mode — data is stored locally. Click to open the database panel.' : 'Connected to Supabase. Click to open the database panel.'}
            style={{ cursor: 'pointer', marginRight: 6 }}
          >
            <span className="ui-badge-dot" />
            {isDemoMode ? 'Demo mode' : 'Live DB'}
          </button>

          {profile?.role === 'admin' && (
            <Link href="/admin" className="ui-btn ui-btn--sm" title="Admin panel">
              <Shield size={13} /> Admin
            </Link>
          )}

          <button type="button" className="ui-btn ui-btn--sm" onClick={() => setShowGitHubModal(true)} title="Push project to a GitHub repository" id="push-to-github-btn">
            <GitHubIcon size={13} /> Push
          </button>

          <span className="ui-divider-v" style={{ margin: '0 6px' }} />

          <button type="button" className="ui-icon-btn" onClick={handleToggleTheme} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button type="button" className="ui-icon-btn" onClick={() => setShowSettings(true)} title="Settings" aria-label="Settings">
            <Settings size={15} />
          </button>

          <div className="ide-user" title={user?.email}>
            <div className="ide-avatar">{(displayName || user?.email || 'D')[0].toUpperCase()}</div>
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span className="ide-user-name">{displayName}</span>
              <span className="ide-user-email">{user?.email}</span>
            </div>
          </div>

          <button type="button" className="ui-icon-btn ui-icon-btn--danger" onClick={handleLogout} title="Log out" aria-label="Log out">
            <LogOut size={15} />
          </button>
        </div>
      </nav>

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} currentProject={currentProject} />}
      {showGitHubModal && (
        <GitHubModal
          isOpen={showGitHubModal}
          onClose={() => setShowGitHubModal(false)}
          currentProject={currentProject}
          fileSystem={fileSystem}
          user={user}
        />
      )}
    </>
  );
}
