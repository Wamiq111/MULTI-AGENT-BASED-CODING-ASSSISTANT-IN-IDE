'use client';
import React, { useState, useEffect } from 'react';
import { X, Check, Copy, ExternalLink, Loader2, Lock, Globe, GitBranch, ArrowRight, ShieldCheck, AlertCircle } from 'lucide-react';

export default function GitHubModal({ isOpen, onClose, currentProject, fileSystem, user }) {
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [repoName, setRepoName] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [commitMessage, setCommitMessage] = useState('Initial commit');
  const [loading, setLoading] = useState(false);
  const [statusStep, setStatusStep] = useState('');
  const [error, setError] = useState(null);
  const [successData, setSuccessData] = useState(null);
  const [copiedClone, setCopiedClone] = useState(false);

  // Load saved GitHub token for this user
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const storageKey = user?.id ? `github_pat_${user.id}` : 'github_pat';
      const savedToken = localStorage.getItem(storageKey) || '';
      setToken(savedToken);
    }
  }, [user?.id, isOpen]);

  // Set default repo name based on project
  useEffect(() => {
    if (currentProject?.name) {
      const sanitized = currentProject.name
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
      setRepoName(sanitized || 'my-project');
    } else {
      setRepoName('my-project');
    }
    setError(null);
    setSuccessData(null);
    setCommitMessage(`Update from Multi-Agent Coding Assistant (${new Date().toLocaleDateString()})`);
  }, [currentProject, isOpen]);

  if (!isOpen) return null;

  const handlePush = async (e) => {
    e.preventDefault();
    if (!token.trim()) {
      setError('Please provide your GitHub Personal Access Token.');
      return;
    }
    if (!repoName.trim()) {
      setError('Please provide a repository name.');
      return;
    }

    setLoading(true);
    setError(null);
    setStatusStep('Verifying credentials & inspecting repository...');

    // Save token for next time
    try {
      const storageKey = user?.id ? `github_pat_${user.id}` : 'github_pat';
      localStorage.setItem(storageKey, token.trim());
    } catch {}

    // Collect workspace files
    const filesPayload = {};
    for (const [path, node] of Object.entries(fileSystem || {})) {
      if (node && node.type === 'file' && typeof node.content === 'string') {
        filesPayload[path] = node.content;
      }
    }

    if (Object.keys(filesPayload).length === 0) {
      setLoading(false);
      setError('Workspace is empty. Create or open project files before pushing.');
      return;
    }

    try {
      setStatusStep(`Uploading ${Object.keys(filesPayload).length} files & creating Git commit on GitHub...`);

      const response = await fetch('/api/github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'push',
          token: token.trim(),
          repoName: repoName.trim(),
          isPrivate,
          commitMessage: commitMessage.trim(),
          files: filesPayload
        })
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Failed to push to GitHub.');
      }

      setSuccessData(data);
    } catch (err) {
      setError(err.message || 'Push to GitHub failed.');
    } finally {
      setLoading(false);
      setStatusStep('');
    }
  };

  const handleCopyClone = () => {
    if (successData?.cloneUrl) {
      navigator.clipboard.writeText(`git clone ${successData.cloneUrl}`);
      setCopiedClone(true);
      setTimeout(() => setCopiedClone(false), 2000);
    }
  };

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={e => e.stopPropagation()}>
        {/* Modal Header */}
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={styles.gitIconWrapper}>
              <svg height="22" width="22" viewBox="0 0 16 16" fill="#ffffff">
                <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"></path>
              </svg>
            </div>
            <div>
              <h3 style={styles.title}>Push to GitHub</h3>
              <p style={styles.subtitle}>Deploy workspace files directly to your GitHub repository</p>
            </div>
          </div>
          <button onClick={onClose} style={styles.closeBtn} title="Close">
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div style={styles.body}>
          {error && (
            <div style={styles.errorAlert}>
              <AlertCircle size={16} color="var(--error)" style={{ flexShrink: 0, marginTop: 1 }} />
              <div style={{ flex: 1, fontSize: '0.82rem', lineHeight: 1.4 }}>
                <strong>Error:</strong> {error}
              </div>
            </div>
          )}

          {successData ? (
            /* Success View */
            <div style={styles.successContainer}>
              <div style={styles.successIcon}>
                <Check size={28} color="var(--success)" />
              </div>
              <h4 style={{ margin: '0 0 4px', fontSize: '1.1rem', color: 'var(--text-primary)', fontWeight: 700 }}>
                Successfully Pushed to GitHub!
              </h4>
              <p style={{ margin: '0 0 18px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Uploaded {successData.filesUploaded} files to <strong>{successData.owner}/{successData.repoName}</strong> on branch <code>{successData.branch}</code>.
              </p>

              <div style={styles.repoLinkCard}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <GitBranch size={16} color="var(--color-primary)" />
                  <span style={{ fontSize: '0.86rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                    {successData.owner}/{successData.repoName}
                  </span>
                </div>
                <a
                  href={successData.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={styles.openGithubBtn}
                >
                  <span>Open on GitHub</span>
                  <ExternalLink size={13} />
                </a>
              </div>

              {/* Clone command snippet */}
              <div style={styles.cloneBox}>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem', fontFamily: 'monospace' }}>
                  git clone {successData.cloneUrl}
                </span>
                <button onClick={handleCopyClone} style={styles.copyBtn} title="Copy clone command">
                  {copiedClone ? <Check size={12} color="var(--success)" /> : <Copy size={12} />}
                  <span>{copiedClone ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
                <button onClick={onClose} className="btn-primary" style={{ padding: '8px 22px' }}>
                  Done
                </button>
              </div>
            </div>
          ) : (
            /* Configuration Form */
            <form onSubmit={handlePush} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Token Input */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label style={styles.label}>
                    Personal access token
                  </label>
                  <a
                    href="https://github.com/settings/tokens/new?scopes=repo&description=Multi-Agent%20Coding%20Assistant"
                    target="_blank"
                    rel="noreferrer"
                    style={styles.helperLink}
                  >
                    <span>Create a token</span>
                    <ExternalLink size={10} />
                  </a>
                </div>
                <div style={styles.inputWrapper}>
                  <input
                    type={showToken ? 'text' : 'password'}
                    value={token}
                    onChange={e => setToken(e.target.value)}
                    placeholder="ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    style={styles.input}
                    disabled={loading}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken(s => !s)}
                    style={styles.toggleShowBtn}
                  >
                    {showToken ? 'Hide' : 'Show'}
                  </button>
                </div>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                  Requires <code>repo</code> scope to create repositories and push code. Stored in this browser only.
                </span>
              </div>

              {/* Repository Name */}
              <div>
                <label style={styles.label}>Repository</label>
                <div style={styles.inputWrapper}>
                  <input
                    type="text"
                    value={repoName}
                    onChange={e => setRepoName(e.target.value)}
                    placeholder="my-project-repo"
                    style={styles.input}
                    disabled={loading}
                    required
                  />
                </div>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 4, display: 'block' }}>
                  If the repository does not exist, it will be automatically created on your GitHub account.
                </span>
              </div>

              {/* Visibility Options */}
              <div>
                <label style={styles.label}>Visibility</label>
                <div style={styles.visibilityRow}>
                  <label
                    style={{
                      ...styles.visibilityOption,
                      borderColor: !isPrivate ? 'var(--color-primary)' : 'var(--border-color)',
                      backgroundColor: !isPrivate ? 'var(--color-primary-soft)' : 'var(--bg-tertiary)'
                    }}
                  >
                    <input
                      type="radio"
                      name="visibility"
                      checked={!isPrivate}
                      onChange={() => setIsPrivate(false)}
                      style={{ display: 'none' }}
                      disabled={loading}
                    />
                    <Globe size={16} color={!isPrivate ? 'var(--color-primary)' : 'var(--text-secondary)'} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.82rem', color: 'var(--text-primary)' }}>Public</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Anyone on the internet can view this repository.</div>
                    </div>
                  </label>

                  <label
                    style={{
                      ...styles.visibilityOption,
                      borderColor: isPrivate ? 'var(--color-primary)' : 'var(--border-color)',
                      backgroundColor: isPrivate ? 'var(--color-primary-soft)' : 'var(--bg-tertiary)'
                    }}
                  >
                    <input
                      type="radio"
                      name="visibility"
                      checked={isPrivate}
                      onChange={() => setIsPrivate(true)}
                      style={{ display: 'none' }}
                      disabled={loading}
                    />
                    <Lock size={16} color={isPrivate ? 'var(--color-primary)' : 'var(--text-secondary)'} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.82rem', color: 'var(--text-primary)' }}>Private</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Only you and chosen collaborators can view.</div>
                    </div>
                  </label>
                </div>
              </div>

              {/* Commit Message */}
              <div>
                <label style={styles.label}>Commit message</label>
                <div style={styles.inputWrapper}>
                  <input
                    type="text"
                    value={commitMessage}
                    onChange={e => setCommitMessage(e.target.value)}
                    style={styles.input}
                    disabled={loading}
                  />
                </div>
              </div>

              {/* Progress & Submit */}
              {loading && (
                <div style={styles.loadingBanner}>
                  <Loader2 size={16} className="spin" color="var(--color-primary)" />
                  <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{statusStep}</span>
                </div>
              )}

              <div style={styles.footer}>
                <button
                  type="button"
                  onClick={onClose}
                  style={styles.cancelBtn}
                  disabled={loading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  style={{ ...styles.submitBtn, opacity: loading ? 0.7 : 1 }}
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <Loader2 size={14} className="spin" />
                      <span>Pushing to GitHub...</span>
                    </>
                  ) : (
                    <>
                      <span>Push to GitHub</span>
                      <ArrowRight size={14} />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = {
  overlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'var(--bg-overlay)',
    backdropFilter: 'blur(8px)',
    zIndex: 99999,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20
  },
  modal: {
    backgroundColor: 'var(--bg-card)',
    border: '1px solid var(--border-color)',
    borderRadius: 14,
    width: '100%',
    maxWidth: 540,
    boxShadow: 'var(--shadow-lg)',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column'
  },
  header: {
    padding: '16px 20px',
    backgroundColor: 'var(--bg-secondary)',
    borderBottom: '1px solid var(--border-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  gitIconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: 'var(--bg-hover)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: '1px solid var(--border-color)'
  },
  title: {
    margin: 0,
    fontSize: '1rem',
    fontWeight: 700,
    color: 'var(--text-primary)'
  },
  subtitle: {
    margin: 0,
    fontSize: '0.74rem',
    color: 'var(--text-secondary)'
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--text-secondary)',
    cursor: 'pointer',
    padding: 4,
    borderRadius: 4,
    display: 'flex',
    alignItems: 'center'
  },
  body: {
    padding: '20px',
    overflowY: 'auto',
    maxHeight: '78vh'
  },
  label: {
    fontSize: 'var(--fs-xs)',
    fontWeight: 500,
    color: 'var(--text-secondary)',
    display: 'block'
  },
  helperLink: {
    fontSize: '0.72rem',
    color: 'var(--color-primary)',
    textDecoration: 'none',
    display: 'flex',
    alignItems: 'center',
    gap: 4
  },
  inputWrapper: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    borderRadius: 8,
    marginTop: 6
  },
  input: {
    flex: 1,
    background: 'none',
    border: 'none',
    color: 'var(--text-primary)',
    padding: '10px 12px',
    fontSize: '0.85rem',
    outline: 'none',
    fontFamily: 'inherit'
  },
  toggleShowBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--text-secondary)',
    padding: '0 12px',
    cursor: 'pointer',
    fontSize: '0.75rem'
  },
  visibilityRow: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 10,
    marginTop: 6
  },
  visibilityOption: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    padding: '10px 12px',
    borderRadius: 8,
    border: '1px solid var(--border-color)',
    cursor: 'pointer',
    transition: 'all 0.15s ease'
  },
  loadingBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '10px 14px',
    backgroundColor: 'var(--color-primary-soft)',
    border: '1px solid var(--border-glow)',
    borderRadius: 8
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6
  },
  cancelBtn: {
    background: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    color: 'var(--text-secondary)',
    padding: '8px 16px',
    borderRadius: 8,
    cursor: 'pointer',
    fontSize: '0.82rem',
    fontWeight: 600
  },
  submitBtn: {
    padding: '8px 18px',
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontWeight: 600,
    fontSize: '0.85rem'
  },
  errorAlert: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    padding: '10px 14px',
    backgroundColor: 'var(--error-glow)',
    border: '1px solid transparent',
    borderRadius: 8,
    color: 'var(--error)',
    marginBottom: 16
  },
  successContainer: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    textAlign: 'center',
    padding: '10px 0'
  },
  successIcon: {
    width: 52,
    height: 52,
    borderRadius: '50%',
    backgroundColor: 'var(--success-glow)',
    border: '1px solid transparent',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14
  },
  repoLinkCard: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    padding: '12px 16px',
    backgroundColor: 'var(--bg-tertiary)',
    border: '1px solid var(--border-color)',
    borderRadius: 8,
    marginBottom: 12
  },
  openGithubBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'var(--color-primary)',
    color: '#ffffff',
    textDecoration: 'none',
    padding: '6px 12px',
    borderRadius: 6,
    fontSize: '0.78rem',
    fontWeight: 600,
    transition: 'opacity 0.15s ease'
  },
  cloneBox: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    padding: '8px 12px',
    backgroundColor: 'var(--bg-tertiary)',
    borderRadius: 6,
    border: '1px solid var(--border-color)'
  },
  copyBtn: {
    background: 'var(--bg-hover)',
    border: 'none',
    color: 'var(--text-secondary)',
    cursor: 'pointer',
    padding: '3px 8px',
    borderRadius: 4,
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    fontSize: '0.7rem'
  }
};
