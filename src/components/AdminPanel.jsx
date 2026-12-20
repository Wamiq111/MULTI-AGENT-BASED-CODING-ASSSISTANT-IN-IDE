'use client';
import React, { useState, useEffect, useCallback } from 'react';
import {
    Users, FolderOpen, MessageSquare, LayoutDashboard,
    Shield, LogOut, Trash2, Edit3, Check, X, RefreshCw,
    Cpu, Activity, Calendar, Mail, UserCheck,
    Search, BarChart2, AlertCircle, FileCode, Clock,
    Eye, ChevronRight, KeyRound, Sun, Moon
} from 'lucide-react';

import { authFetch } from '../utils/clientAuth';

const perfTable = {
    table: { width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' },
    th: { textAlign: 'left', padding: '8px 10px', borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)', fontWeight: 600, whiteSpace: 'nowrap' },
    td: { padding: '8px 10px', borderBottom: '1px solid var(--border-color)', color: 'var(--text-primary)', whiteSpace: 'nowrap' }
};

// ── API Helper ────────────────────────────────────────────────────────────
async function adminAPI(action, payload = {}) {
    const res = await authFetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload })
    });
    return res.json();
}

// ── Stat Card ─────────────────────────────────────────────────────────────
function StatCard({ icon: Icon, label, value, color }) {
    return (
        <div style={s.statCard}>
            <div style={{ ...s.statIcon, background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}>
                <Icon size={22} />
            </div>
            <div>
                <div style={s.statValue}>{value ?? '—'}</div>
                <div style={s.statLabel}>{label}</div>
            </div>
        </div>
    );
}

// ── Edit User Modal ───────────────────────────────────────────────────────
function EditUserModal({ user, onSave, onClose }) {
    const [displayName, setDisplayName] = useState(user.display_name || '');
    const [role, setRole] = useState(user.role || 'user');
    const [password, setPassword] = useState('');
    const [saving, setSaving] = useState(false);

    const handleSave = async () => {
        setSaving(true);
        await onSave(user.id, displayName, role, password);
        setSaving(false);
        onClose();
    };

    return (
        <div style={s.modalBg}>
            <div style={s.modal}>
                <div style={s.modalHeader}>
                    <h3 style={s.modalTitle}><Edit3 size={18} /> Edit User Account</h3>
                    <button onClick={onClose} style={s.iconBtn}><X size={18} /></button>
                </div>
                <div style={s.modalBody}>
                    <div style={s.formRow}>
                        <label style={s.label}>User Email</label>
                        <div style={{ ...s.input, opacity: 0.7 }}>{user.email}</div>
                    </div>
                    <div style={s.formRow}>
                        <label style={s.label}>Display Name</label>
                        <input
                            style={s.input}
                            value={displayName}
                            onChange={e => setDisplayName(e.target.value)}
                            placeholder="Display name"
                        />
                    </div>
                    <div style={s.formRow}>
                        <label style={s.label}>System Role</label>
                        <select style={s.select} value={role} onChange={e => setRole(e.target.value)}>
                            <option value="user">Regular User (IDE Developer)</option>
                            <option value="admin">Platform Administrator</option>
                        </select>
                    </div>
                    <div style={s.formRow}>
                        <label style={s.label}>Reset Password (leave empty to keep unchanged)</label>
                        <input
                            type="password"
                            style={s.input}
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                            placeholder="Min. 6 characters"
                        />
                    </div>
                </div>
                <div style={s.modalFooter}>
                    <button onClick={onClose} style={s.btnSecondary}>Cancel</button>
                    <button onClick={handleSave} disabled={saving} style={s.btnPrimary}>
                        {saving ? <div style={s.spinner} /> : <><Check size={14} /> Save Changes</>}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ── Project Files Inspector Modal ─────────────────────────────────────────
function ProjectFilesModal({ project, onClose, onDelete }) {
    const [loading, setLoading] = useState(true);
    const [files, setFiles] = useState([]);
    const [selectedFile, setSelectedFile] = useState(null);

    useEffect(() => {
        let isMounted = true;
        (async () => {
            setLoading(true);
            const res = await adminAPI('getProjectDetails', { projectId: project.id });
            if (isMounted) {
                if (res.files) {
                    setFiles(res.files);
                    if (res.files.length > 0) setSelectedFile(res.files[0]);
                }
                setLoading(false);
            }
        })();
        return () => { isMounted = false; };
    }, [project.id]);

    const getFileContent = (file) => {
        if (!file?.node_data) return '';
        try {
            const parsed = typeof file.node_data === 'string' ? JSON.parse(file.node_data) : file.node_data;
            return parsed.content || '(Empty file)';
        } catch {
            return String(file.node_data);
        }
    };

    return (
        <div style={s.modalBg}>
            <div style={{ ...s.modal, width: '850px', maxWidth: '96vw', height: '85vh', display: 'flex', flexDirection: 'column' }}>
                <div style={s.modalHeader}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <FolderOpen size={18} color="var(--color-primary)" />
                        <div>
                            <h3 style={s.modalTitle}>Project Files: {project.name}</h3>
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                                Owner: {project.owner_name || 'User'} &bull; {files.length} Files Saved
                            </span>
                        </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {onDelete && (
                            <button
                                onClick={() => onDelete(project.id, project.name)}
                                style={{ ...s.iconBtn, color: 'var(--error)', backgroundColor: 'var(--error-glow)', padding: '6px 12px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px' }}
                                title="Delete Project"
                            >
                                <Trash2 size={13} /> Delete Project
                            </button>
                        )}
                        <button onClick={onClose} style={s.iconBtn}><X size={18} /></button>
                    </div>
                </div>

                <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '240px 1fr', overflow: 'hidden' }}>
                    {/* File list sidebar */}
                    <div style={{ borderRight: '1px solid var(--border-color)', backgroundColor: 'var(--bg-tertiary)', overflowY: 'auto', padding: '8px' }}>
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', padding: '6px 8px', letterSpacing: '0.05em' }}>
                            Virtual Filesystem
                        </div>
                        {loading ? (
                            <div style={{ padding: '16px', color: 'var(--text-muted)', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <div style={s.spinner} /> Loading files...
                            </div>
                        ) : files.length === 0 ? (
                            <div style={{ padding: '16px', color: 'var(--text-muted)', fontSize: '0.8rem' }}>No files found.</div>
                        ) : (
                            files.map(f => {
                                const isSel = selectedFile?.id === f.id || selectedFile?.path === f.path;
                                return (
                                    <button
                                        key={f.id || f.path}
                                        onClick={() => setSelectedFile(f)}
                                        style={{
                                            width: '100%',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '8px',
                                            padding: '8px 10px',
                                            borderRadius: '6px',
                                            border: 'none',
                                            backgroundColor: isSel ? 'var(--color-primary-glow)' : 'transparent',
                                            color: isSel ? 'var(--color-primary-light)' : 'var(--text-secondary)',
                                            fontWeight: isSel ? 600 : 400,
                                            fontSize: '0.8rem',
                                            cursor: 'pointer',
                                            textAlign: 'left',
                                            marginBottom: '2px',
                                            fontFamily: 'Fira Code, monospace',
                                            transition: 'all 0.15s ease'
                                        }}
                                    >
                                        <FileCode size={14} color={isSel ? 'var(--color-primary)' : 'var(--color-accent)'} />
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.path}</span>
                                    </button>
                                );
                            })
                        )}
                    </div>

                    {/* File Content Viewer */}
                    <div style={{ display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-secondary)', overflow: 'hidden' }}>
                        {selectedFile ? (
                            <>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-primary)' }}>
                                    <span style={{ fontFamily: 'Fira Code, monospace', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                        {selectedFile.path}
                                    </span>
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                        {selectedFile.updated_at ? `Updated: ${new Date(selectedFile.updated_at).toLocaleString()}` : ''}
                                    </span>
                                </div>
                                <pre style={{ flex: 1, margin: 0, padding: '16px', overflow: 'auto', fontFamily: 'Fira Code, monospace', fontSize: '0.82rem', lineHeight: '1.6', color: 'var(--text-primary)', backgroundColor: 'var(--bg-primary)' }}>
                                    <code>{getFileContent(selectedFile)}</code>
                                </pre>
                            </>
                        ) : (
                            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                                Select a file from the left to view contents.
                            </div>
                        )}
                    </div>
                </div>

                <div style={s.modalFooter}>
                    <button onClick={onClose} style={s.btnSecondary}>Close</button>
                </div>
            </div>
        </div>
    );
}

// ── User Activity & Development Status Drawer Modal ───────────────────────
function UserActivityModal({ user, onClose, onDeleteProject, onViewProject }) {
    const [loading, setLoading] = useState(true);
    const [activity, setActivity] = useState({ projects: [], files: [], messages: [] });
    const [activeSubTab, setActiveSubTab] = useState('projects');

    useEffect(() => {
        let isMounted = true;
        (async () => {
            setLoading(true);
            const res = await adminAPI('getUserActivity', { userId: user.id });
            if (isMounted) {
                if (!res.error) setActivity(res);
                setLoading(false);
            }
        })();
        return () => { isMounted = false; };
    }, [user.id]);

    return (
        <div style={s.modalBg}>
            <div style={{ ...s.modal, width: '780px', maxWidth: '94vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}>
                <div style={s.modalHeader}>
                    <div>
                        <h3 style={s.modalTitle}><Activity size={18} color="var(--color-primary)" /> Developer Activity & Status</h3>
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{user.display_name || user.email} ({user.email})</span>
                    </div>
                    <button onClick={onClose} style={s.iconBtn}><X size={18} /></button>
                </div>

                {/* Subtabs */}
                <div style={{ display: 'flex', gap: '8px', padding: '12px 20px', borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-tertiary)' }}>
                    <button
                        onClick={() => setActiveSubTab('projects')}
                        style={{ ...s.subTabBtn, ...(activeSubTab === 'projects' ? s.subTabBtnActive : {}) }}
                    >
                        <FolderOpen size={14} /> Projects ({activity.projects.length})
                    </button>
                    <button
                        onClick={() => setActiveSubTab('files')}
                        style={{ ...s.subTabBtn, ...(activeSubTab === 'files' ? s.subTabBtnActive : {}) }}
                    >
                        <FileCode size={14} /> Project Files ({activity.files.length})
                    </button>
                    <button
                        onClick={() => setActiveSubTab('messages')}
                        style={{ ...s.subTabBtn, ...(activeSubTab === 'messages' ? s.subTabBtnActive : {}) }}
                    >
                        <MessageSquare size={14} /> Agent Chat Logs ({activity.messages.length})
                    </button>
                </div>

                <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
                    {loading ? (
                        <div style={s.loader}><div style={s.spinner} /> Loading developer status...</div>
                    ) : (
                        <>
                            {activeSubTab === 'projects' && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    {activity.projects.length === 0 ? (
                                        <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '24px' }}>No projects created yet.</div>
                                    ) : (
                                        activity.projects.map(p => (
                                            <div key={p.id} style={s.activityCard}>
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                                                    <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                        <FolderOpen size={15} color="var(--color-primary)" /> {p.name}
                                                    </span>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <span style={s.dateCell}><Calendar size={11} /> Updated: {new Date(p.updated_at || p.created_at).toLocaleString()}</span>
                                                        <button
                                                            onClick={() => onViewProject({ ...p, owner_name: user.display_name || user.email })}
                                                            style={{ ...s.iconBtn, color: 'var(--color-primary)' }}
                                                            title="Inspect Project Files"
                                                        >
                                                            <Eye size={15} />
                                                        </button>
                                                        {onDeleteProject && (
                                                            <button
                                                                onClick={() => onDeleteProject(p.id, p.name)}
                                                                style={{ ...s.iconBtn, color: 'var(--error)' }}
                                                                title="Delete Project"
                                                            >
                                                                <Trash2 size={15} />
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '4px 0 0' }}>{p.description || 'No description provided.'}</p>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}

                            {activeSubTab === 'files' && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                    {activity.files.length === 0 ? (
                                        <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '24px' }}>No files found in projects.</div>
                                    ) : (
                                        activity.files.map((f, i) => (
                                            <div key={i} style={s.fileRow}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <FileCode size={14} color="var(--color-accent)" />
                                                    <span style={{ fontFamily: 'Fira Code, monospace', fontSize: '0.82rem', color: 'var(--text-primary)' }}>{f.path}</span>
                                                </div>
                                                <span style={s.dateCell}>{f.updated_at ? new Date(f.updated_at).toLocaleString() : '—'}</span>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}

                            {activeSubTab === 'messages' && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    {activity.messages.length === 0 ? (
                                        <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '24px' }}>No AI chat interaction logs found.</div>
                                    ) : (
                                        activity.messages.map((m, i) => (
                                            <div key={m.id || i} style={{ ...s.chatRow, ...(m.sender === 'user' ? s.chatUser : s.chatAgent) }}>
                                                <div style={s.chatMeta}>
                                                    <span style={s.chatSender}>{m.sender === 'user' ? '👤 Developer' : `🤖 ${m.role_id || 'AI Agent'}`}</span>
                                                    <span style={s.chatProject}>{m.projects?.name || 'Workspace'}</span>
                                                    <span style={s.chatDate}>{new Date(m.created_at).toLocaleString()}</span>
                                                </div>
                                                <div style={s.chatText}>{m.text}</div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}
                        </>
                    )}
                </div>

                <div style={s.modalFooter}>
                    <button onClick={onClose} style={s.btnSecondary}>Close</button>
                </div>
            </div>
        </div>
    );
}

// ── Main Admin Panel ──────────────────────────────────────────────────────
export default function AdminPanel({ adminUser, onLogout }) {
    const [tab, setTab] = useState('dashboard');
    const [loading, setLoading] = useState(false);
    const [theme, setTheme] = useState('dark');

    useEffect(() => {
        const userKey = adminUser?.id ? `ide_theme_${adminUser.id}` : 'ide_theme';
        const saved = localStorage.getItem(userKey) || localStorage.getItem('ide_theme') || 'dark';
        setTheme(saved);
        document.documentElement.setAttribute('data-theme', saved);
    }, [adminUser?.id]);

    const handleToggleTheme = () => {
        const next = theme === 'dark' ? 'light' : 'dark';
        setTheme(next);
        const userKey = adminUser?.id ? `ide_theme_${adminUser.id}` : 'ide_theme';
        localStorage.setItem(userKey, next);
        localStorage.setItem('ide_theme', next);
        document.documentElement.setAttribute('data-theme', next);
    };

    // Data
    const [stats, setStats] = useState({});
    const [users, setUsers] = useState([]);
    const [projects, setProjects] = useState([]);
    const [messages, setMessages] = useState([]);
    const [agentMetrics, setAgentMetrics] = useState(null);

    // UI state
    const [editingUser, setEditingUser] = useState(null);
    const [viewingUserActivity, setViewingUserActivity] = useState(null);
    const [viewingProject, setViewingProject] = useState(null);
    const [userSearch, setUserSearch] = useState('');
    const [projectSearch, setProjectSearch] = useState('');
    const [msgUser, setMsgUser] = useState('');
    const [error, setError] = useState('');
    const [successNotice, setSuccessNotice] = useState('');

    const fetchStats = useCallback(async () => {
        const data = await adminAPI('getStats');
        if (!data.error) setStats(data);
    }, []);

    const fetchUsers = useCallback(async () => {
        setLoading(true); setError('');
        const data = await adminAPI('listUsers');
        if (data.error) setError(data.error);
        else setUsers(data.users || []);
        setLoading(false);
    }, []);

    const fetchProjects = useCallback(async () => {
        setLoading(true); setError('');
        const data = await adminAPI('getAllProjects');
        if (data.error) setError(data.error);
        else setProjects(data.projects || []);
        setLoading(false);
    }, []);

    const fetchAgentMetrics = useCallback(async () => {
        setLoading(true); setError('');
        const data = await adminAPI('getAgentMetrics');
        if (data.error) setError(data.error);
        else setAgentMetrics(data);
        setLoading(false);
    }, []);

    const fetchMessages = useCallback(async (uid = '') => {
        setLoading(true); setError('');
        const data = await adminAPI('getAllMessages', { userId: uid || undefined });
        if (data.error) setError(data.error);
        else setMessages(data.messages || []);
        setLoading(false);
    }, []);

    const handleDeleteProject = async (projectId, projectName) => {
        if (!confirm(`Are you sure you want to delete project "${projectName}"?\nAll virtual files and chat records will be permanently removed.`)) return;
        const res = await adminAPI('deleteProject', { projectId });
        if (!res.error) {
            setProjects(prev => prev.filter(p => p.id !== projectId));
            if (viewingProject?.id === projectId) setViewingProject(null);
            setSuccessNotice(`Project "${projectName}" deleted successfully.`);
            setTimeout(() => setSuccessNotice(''), 3000);
            fetchStats();
            if (tab === 'projects') fetchProjects();
        } else {
            setError(res.error);
        }
    };

    useEffect(() => {
        fetchStats();
    }, [fetchStats]);

    useEffect(() => {
        if (tab === 'users') fetchUsers();
        if (tab === 'projects') fetchProjects();
        if (tab === 'chats') fetchMessages();
        if (tab === 'agents') fetchAgentMetrics();
    }, [tab, fetchUsers, fetchProjects, fetchMessages, fetchAgentMetrics]);

    const handleSaveUser = async (userId, displayName, role, password) => {
        const res = await adminAPI('updateUser', { userId, display_name: displayName, role, password });
        if (!res.error) {
            setUsers(prev => prev.map(u => u.id === userId ? { ...u, display_name: displayName, role } : u));
            setSuccessNotice('User updated successfully');
            setTimeout(() => setSuccessNotice(''), 3000);
            fetchStats();
        } else {
            setError(res.error);
        }
    };

    const handleDeleteUser = async (userId, email) => {
        if (!confirm(`Are you sure you want to permanently delete user "${email}"?\nAll their projects, virtual files, and chat messages will be wiped.`)) return;
        const res = await adminAPI('deleteUser', { userId });
        if (!res.error) {
            setUsers(prev => prev.filter(u => u.id !== userId));
            setSuccessNotice(`User ${email} deleted`);
            setTimeout(() => setSuccessNotice(''), 3000);
            fetchStats();
        } else {
            setError(res.error);
        }
    };

    const filteredUsers = users.filter(u =>
        u.email?.toLowerCase().includes(userSearch.toLowerCase()) ||
        u.display_name?.toLowerCase().includes(userSearch.toLowerCase())
    );

    const filteredProjects = projects.filter(p =>
        p.name?.toLowerCase().includes(projectSearch.toLowerCase()) ||
        p.owner_name?.toLowerCase().includes(projectSearch.toLowerCase())
    );

    const TABS = [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'users', label: 'Users & Dev Status', icon: Users },
        { id: 'projects', label: 'User Projects', icon: FolderOpen },
        { id: 'chats', label: 'Agent Interactions', icon: MessageSquare },
        { id: 'agents', label: 'Agent Performance', icon: Cpu },
    ];

    return (
        <div style={s.root}>
            {/* ── Sidebar ── */}
            <aside style={s.sidebar}>
                <div style={s.sidebarTop}>
                    <div style={s.logo}>
                        <div style={s.logoIcon}><Cpu size={20} color="#fff" /></div>
                        <div>
                            <div style={s.logoTitle}>Admin Console</div>
                            <div style={s.logoSub}>Supervisor Hub</div>
                        </div>
                    </div>
                    <nav style={s.nav}>
                        {TABS.map(t => (
                            <button
                                key={t.id}
                                onClick={() => setTab(t.id)}
                                style={{ ...s.navBtn, ...(tab === t.id ? s.navBtnActive : {}) }}
                            >
                                <t.icon size={17} />
                                <span>{t.label}</span>
                            </button>
                        ))}
                    </nav>
                </div>
                <div style={s.sidebarBottom}>
                    <div style={s.adminInfo}>
                        <div style={s.adminAvatar}>{adminUser?.email?.[0]?.toUpperCase() || 'A'}</div>
                        <div>
                            <div style={s.adminName}>{adminUser?.user_metadata?.display_name || 'Administrator'}</div>
                            <div style={s.adminEmail}>{adminUser?.email}</div>
                        </div>
                    </div>
                    <button onClick={onLogout} style={{ ...s.navBtn, color: 'var(--error)' }} title="Logout">
                        <LogOut size={16} /> <span>Sign Out</span>
                    </button>
                </div>
            </aside>

            {/* ── Main Content ── */}
            <main style={s.main}>
                {/* Header */}
                <header style={s.header}>
                    <div>
                        <h1 style={s.headerTitle}>{TABS.find(t => t.id === tab)?.label}</h1>
                        <p style={s.headerSub}>
                            {tab === 'dashboard' && 'Platform Overview & Activity Metrics'}
                            {tab === 'users' && `Manage ${users.length} registered developers and inspect their workspaces`}
                            {tab === 'projects' && `${projects.length} user codebases stored in database`}
                            {tab === 'chats' && 'Real-time multi-agent conversation logs'}
                            {tab === 'agents' && 'Request counts, utilization, response times and error rates of every AI agent'}
                        </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <button
                            onClick={handleToggleTheme}
                            style={{
                                background: 'var(--bg-tertiary)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '8px',
                                width: '36px',
                                height: '36px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                transition: 'all 0.2s ease',
                            }}
                            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                        >
                            {theme === 'dark'
                                ? <Sun size={17} color="var(--warning)" />
                                : <Moon size={17} color="var(--color-primary)" />}
                        </button>
                        <button
                            onClick={() => {
                                fetchStats();
                                if (tab === 'users') fetchUsers();
                                if (tab === 'projects') fetchProjects();
                                if (tab === 'chats') fetchMessages(msgUser);
                                if (tab === 'agents') fetchAgentMetrics();
                            }}
                            style={s.refreshBtn}
                        >
                            <RefreshCw size={15} /> Refresh Data
                        </button>
                    </div>
                </header>

                {error && (
                    <div style={s.errorBanner}>
                        <AlertCircle size={15} />
                        <span>{error}</span>
                        <button onClick={() => setError('')} style={{ backgroundColor: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer' }}><X size={14} /></button>
                    </div>
                )}

                {successNotice && (
                    <div style={s.successBanner}>
                        <Check size={15} />
                        <span>{successNotice}</span>
                    </div>
                )}

                <div style={s.content}>
                    {/* ── AGENT PERFORMANCE ── */}
                    {tab === 'agents' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="agent-performance">
                            {!agentMetrics ? (
                                <div style={s.card}><p style={s.cardText}>Loading agent metrics…</p></div>
                            ) : agentMetrics.totals.requests === 0 ? (
                                <div style={s.card}><p style={s.cardText}>No agent requests have been recorded yet. Ask an agent to do something in the IDE and the activity will appear here.</p></div>
                            ) : (
                                <>
                                    <div style={s.dashGrid}>
                                        <StatCard icon={Activity} label="Total Agent Requests" value={agentMetrics.totals.requests} color="var(--color-primary)" />
                                        <StatCard icon={Clock} label="Average Response Time" value={`${(agentMetrics.totals.avgMs / 1000).toFixed(1)} s`} color="#06b6d4" />
                                        <StatCard icon={AlertCircle} label="Error Rate" value={`${(agentMetrics.totals.errorRate * 100).toFixed(1)}%`} color="var(--error)" />
                                        <StatCard icon={Cpu} label="Active Agents" value={agentMetrics.agents.length} color="var(--success)" />
                                    </div>
                                    <div style={s.card}>
                                        <h3 style={s.cardTitle}><BarChart2 size={16} /> Utilization by Agent</h3>
                                        <div style={{ overflowX: 'auto' }}>
                                            <table style={perfTable.table}>
                                                <thead><tr>{['Agent', 'Requests', 'Utilization', 'Avg response', 'Slowest', 'Error rate', 'Last used'].map(h => <th key={h} style={perfTable.th}>{h}</th>)}</tr></thead>
                                                <tbody>
                                                    {agentMetrics.agents.map(a => (
                                                        <tr key={a.agent}>
                                                            <td style={{ ...perfTable.td, fontWeight: 600, textTransform: 'capitalize' }}>{a.agent}</td>
                                                            <td style={perfTable.td}>{a.requests}</td>
                                                            <td style={perfTable.td}>{(a.utilization * 100).toFixed(0)}%</td>
                                                            <td style={perfTable.td}>{(a.avgMs / 1000).toFixed(1)} s</td>
                                                            <td style={perfTable.td}>{(a.maxMs / 1000).toFixed(1)} s</td>
                                                            <td style={perfTable.td}>{(a.errorRate * 100).toFixed(0)}%</td>
                                                            <td style={perfTable.td}>{new Date(a.lastUsed).toLocaleString()}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                    <div style={s.card}>
                                        <h3 style={s.cardTitle}><Clock size={16} /> Recent Agent Activity</h3>
                                        <div style={{ overflowX: 'auto' }}>
                                            <table style={perfTable.table}>
                                                <thead><tr>{['Time', 'Agent', 'Model provider', 'Duration', 'Tool calls', 'Files changed', 'Status'].map(h => <th key={h} style={perfTable.th}>{h}</th>)}</tr></thead>
                                                <tbody>
                                                    {agentMetrics.recent.map((r, i) => (
                                                        <tr key={`${r.at}-${i}`}>
                                                            <td style={perfTable.td}>{new Date(r.at).toLocaleString()}</td>
                                                            <td style={{ ...perfTable.td, textTransform: 'capitalize' }}>{r.agent}</td>
                                                            <td style={perfTable.td}>{r.provider || '—'}</td>
                                                            <td style={perfTable.td}>{((r.durationMs || 0) / 1000).toFixed(1)} s</td>
                                                            <td style={perfTable.td}>{r.tools ?? 0}</td>
                                                            <td style={perfTable.td}>{r.files ?? 0}</td>
                                                            <td style={{ ...perfTable.td, color: r.ok ? 'var(--success)' : 'var(--error)', fontWeight: 600 }}>{r.ok ? 'Success' : 'Failed'}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {/* ── DASHBOARD ── */}
                    {tab === 'dashboard' && (
                        <div style={s.dashGrid}>
                            <StatCard icon={Users} label="Registered Users" value={stats.totalUsers} color="var(--color-primary)" />
                            <StatCard icon={FolderOpen} label="Total Code Projects" value={stats.totalProjects} color="var(--success)" />
                            <StatCard icon={FileCode} label="Virtual Project Files" value={stats.totalFiles} color="#06b6d4" />
                            <StatCard icon={MessageSquare} label="AI Interactions" value={stats.totalMessages} color="#f59e0b" />

                            <div style={{ ...s.card, gridColumn: '1 / -1' }}>
                                <h3 style={s.cardTitle}><Activity size={16} /> System Control & Oversight</h3>
                                <p style={s.cardText}>
                                    This dedicated Admin Control Panel allows comprehensive monitoring of developer activity, project creations, file manipulations, and AI agent execution logs. The IDE has been strictly reserved for active development sessions, keeping this console focused on security, user governance, and development metrics.
                                </p>
                                <div style={s.summaryGrid}>
                                    <div style={s.summaryItem}><BarChart2 size={14} /><span>Average Projects / Dev: <b>{users.length ? (stats.totalProjects / users.length).toFixed(1) : '—'}</b></span></div>
                                    <div style={s.summaryItem}><MessageSquare size={14} /><span>Average AI Inquiries / Project: <b>{stats.totalProjects ? (stats.totalMessages / stats.totalProjects).toFixed(1) : '—'}</b></span></div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ── USERS & DEV STATUS ── */}
                    {tab === 'users' && (
                        <div style={s.card}>
                            <div style={s.tableToolbar}>
                                <div style={s.searchWrap}>
                                    <Search size={15} style={s.searchIcon} />
                                    <input style={s.searchInput} placeholder="Search developers by name or email..." value={userSearch} onChange={e => setUserSearch(e.target.value)} />
                                </div>
                                <span style={s.countBadge}>{filteredUsers.length} Developers</span>
                            </div>
                            {loading ? <div style={s.loader}><div style={s.spinner} /> Loading developer profiles...</div> : (
                                <table style={s.table}>
                                    <thead>
                                        <tr>
                                            {['Developer', 'Role', 'Theme', 'Projects', 'AI Chats', 'Last Active', 'Actions'].map(h => (
                                                <th key={h} style={s.th}>{h}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredUsers.map(u => (
                                            <tr key={u.id} style={s.tr}>
                                                <td style={s.td}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                        <div style={{ ...s.tableAvatar, background: u.role === 'admin' ? 'linear-gradient(135deg,#f43f5e,#f59e0b)' : 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}>
                                                            {(u.display_name || u.email || 'U')[0].toUpperCase()}
                                                        </div>
                                                        <div>
                                                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{u.display_name || 'Unnamed Developer'}</div>
                                                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{u.email}</div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td style={s.td}>
                                                    <span style={{ ...s.roleBadge, ...(u.role === 'admin' ? s.roleAdmin : s.roleUser) }}>
                                                        {u.role === 'admin' ? <Shield size={11} /> : <UserCheck size={11} />}
                                                        {u.role}
                                                    </span>
                                                </td>
                                                <td style={s.td}>
                                                    <span style={{ fontSize: '0.75rem', textTransform: 'capitalize', color: 'var(--text-secondary)' }}>{u.theme || 'dark'}</span>
                                                </td>
                                                <td style={s.td}>
                                                    <span style={s.fileCount}>{u.project_count ?? 0}</span>
                                                </td>
                                                <td style={s.td}>
                                                    <span style={s.fileCount}>{u.message_count ?? 0}</span>
                                                </td>
                                                <td style={s.td}>
                                                    <span style={s.dateCell}><Clock size={11} /> {u.last_activity ? new Date(u.last_activity).toLocaleDateString() : 'Never'}</span>
                                                </td>
                                                <td style={s.td}>
                                                    <div style={s.actions}>
                                                        <button onClick={() => setViewingUserActivity(u)} style={{ ...s.iconBtn, color: 'var(--color-primary)' }} title="View Development Status & Activity">
                                                            <Eye size={15} />
                                                        </button>
                                                        <button onClick={() => setEditingUser(u)} style={s.iconBtn} title="Edit User Account">
                                                            <Edit3 size={15} />
                                                        </button>
                                                        <button onClick={() => handleDeleteUser(u.id, u.email)} style={{ ...s.iconBtn, color: 'var(--error)' }} title="Delete User">
                                                            <Trash2 size={15} />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    )}

                    {/* ── PROJECTS ── */}
                    {tab === 'projects' && (
                        <div style={s.card}>
                            <div style={s.tableToolbar}>
                                <div style={s.searchWrap}>
                                    <Search size={15} style={s.searchIcon} />
                                    <input style={s.searchInput} placeholder="Search projects by name or owner..." value={projectSearch} onChange={e => setProjectSearch(e.target.value)} />
                                </div>
                                <span style={s.countBadge}>{filteredProjects.length} Projects</span>
                            </div>
                            {loading ? <div style={s.loader}><div style={s.spinner} /> Loading projects from database...</div> : (
                                <table style={s.table}>
                                    <thead>
                                        <tr>{['Project Name', 'Description', 'Owner', 'Files Saved', 'Last Updated', 'Actions'].map(h => <th key={h} style={s.th}>{h}</th>)}</tr>
                                    </thead>
                                    <tbody>
                                        {filteredProjects.map(p => (
                                            <tr key={p.id} style={s.tr}>
                                                <td style={s.td}>
                                                    <span style={s.projectName}>
                                                        <FolderOpen size={14} style={{ color: 'var(--color-primary)' }} />
                                                        {p.name}
                                                    </span>
                                                </td>
                                                <td style={s.td}>{p.description || <span style={{ color: 'var(--text-muted)' }}>No description</span>}</td>
                                                <td style={s.td}><span style={s.emailCell}><Mail size={11} />{p.owner_name}</span></td>
                                                <td style={s.td}><span style={s.fileCount}>{p.file_count ?? 0} files</span></td>
                                                <td style={s.td}><span style={s.dateCell}><Calendar size={11} />{p.updated_at ? new Date(p.updated_at).toLocaleString() : '—'}</span></td>
                                                <td style={s.td}>
                                                    <div style={s.actions}>
                                                        <button
                                                            onClick={() => setViewingProject(p)}
                                                            style={{ ...s.iconBtn, color: 'var(--color-primary)' }}
                                                            title="Inspect Project Files"
                                                        >
                                                            <Eye size={15} />
                                                        </button>
                                                        <button
                                                            onClick={() => handleDeleteProject(p.id, p.name)}
                                                            style={{ ...s.iconBtn, color: 'var(--error)' }}
                                                            title="Delete Project"
                                                        >
                                                            <Trash2 size={15} />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                        {filteredProjects.length === 0 && <tr><td colSpan={6} style={{ ...s.td, textAlign: 'center', color: 'var(--text-muted)', padding: '32px' }}>No projects found</td></tr>}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    )}

                    {/* ── CHAT TRACKING ── */}
                    {tab === 'chats' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={s.card}>
                                <div style={s.tableToolbar}>
                                    <label style={s.label}>Filter by Developer</label>
                                    <select style={s.select} value={msgUser} onChange={e => { setMsgUser(e.target.value); fetchMessages(e.target.value); }}>
                                        <option value="">All Developers</option>
                                        {users.map(u => <option key={u.id} value={u.id}>{u.display_name || u.email}</option>)}
                                    </select>
                                    <span style={s.countBadge}>{messages.length} Recorded Messages</span>
                                </div>
                            </div>
                            <div style={s.card}>
                                {loading ? <div style={s.loader}><div style={s.spinner} /> Loading messages...</div> : (
                                    messages.length === 0
                                        ? <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '40px' }}>No interaction logs recorded.</div>
                                        : (
                                            <div style={s.chatList}>
                                                {messages.map((m, i) => (
                                                    <div key={m.id || i} style={{ ...s.chatRow, ...(m.sender === 'user' ? s.chatUser : s.chatAgent) }}>
                                                        <div style={s.chatMeta}>
                                                            <span style={s.chatSender}>{m.sender === 'user' ? '👤 Developer' : `🤖 ${m.role_id || 'Agent'}`}</span>
                                                            <span style={s.chatProject}>{m.projects?.name || 'Project'}</span>
                                                            <span style={s.chatDate}>{m.created_at ? new Date(m.created_at).toLocaleString() : ''}</span>
                                                        </div>
                                                        <div style={s.chatText}>{m.text?.substring(0, 400)}{m.text?.length > 400 ? '...' : ''}</div>
                                                    </div>
                                                ))}
                                            </div>
                                        )
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </main>

            {/* Edit Modal */}
            {editingUser && <EditUserModal user={editingUser} onSave={handleSaveUser} onClose={() => setEditingUser(null)} />}

            {/* Developer Activity Modal */}
            {viewingUserActivity && (
                <UserActivityModal
                    user={viewingUserActivity}
                    onClose={() => setViewingUserActivity(null)}
                    onViewProject={(p) => setViewingProject(p)}
                    onDeleteProject={handleDeleteProject}
                />
            )}

            {/* Project Files Inspector Modal */}
            {viewingProject && (
                <ProjectFilesModal
                    project={viewingProject}
                    onClose={() => setViewingProject(null)}
                    onDelete={handleDeleteProject}
                />
            )}
        </div>
    );
}

// ── Styles ────────────────────────────────────────────────────────────────
const s = {
    root: { display: 'flex', height: '100vh', width: '100vw', overflow: 'hidden', backgroundColor: 'var(--bg-primary)', fontFamily: 'inherit' },
    sidebar: { width: '230px', flexShrink: 0, backgroundColor: 'var(--bg-secondary)', borderRight: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '20px 12px' },
    sidebarTop: { display: 'flex', flexDirection: 'column', gap: '24px' },
    sidebarBottom: { display: 'flex', flexDirection: 'column', gap: '8px' },
    logo: { display: 'flex', alignItems: 'center', gap: '10px', padding: '0 8px' },
    logoIcon: { width: '36px', height: '36px', borderRadius: '10px', background: 'linear-gradient(135deg,var(--color-primary),var(--color-secondary))', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    logoTitle: { fontSize: '0.95rem', fontWeight: '700', color: 'var(--text-primary)' },
    logoSub: { fontSize: '0.7rem', color: 'var(--text-muted)' },
    nav: { display: 'flex', flexDirection: 'column', gap: '4px' },
    navBtn: { display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '8px', backgroundColor: 'transparent', border: 'none', color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: '500', cursor: 'pointer', transition: 'all 0.15s ease', width: '100%', textAlign: 'left' },
    navBtnActive: { backgroundColor: 'var(--color-primary-glow)', color: 'var(--color-primary)', fontWeight: '700' },
    adminInfo: { display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', borderRadius: '8px', backgroundColor: 'var(--bg-tertiary)', marginBottom: '4px' },
    adminAvatar: { width: '28px', height: '28px', borderRadius: '50%', background: 'linear-gradient(135deg,#f43f5e,#f59e0b)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '0.8rem', fontWeight: '700', flexShrink: 0 },
    adminName: { fontSize: '0.78rem', fontWeight: '700', color: 'var(--text-primary)' },
    adminEmail: { fontSize: '0.65rem', color: 'var(--text-muted)' },
    main: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' },
    header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 24px 16px', borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary)' },
    headerTitle: { fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-primary)', margin: 0 },
    headerSub: { fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '2px' },
    refreshBtn: { display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', color: 'var(--text-secondary)', fontSize: '0.8rem', cursor: 'pointer', fontWeight: '600' },
    content: { flex: 1, overflowY: 'auto', padding: '20px 24px' },
    errorBanner: { display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 24px', backgroundColor: 'var(--error-glow)', color: 'var(--error)', fontSize: '0.82rem', borderBottom: '1px solid var(--error)' },
    successBanner: { display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 24px', backgroundColor: 'var(--success-glow)', color: 'var(--success)', fontSize: '0.82rem', borderBottom: '1px solid var(--success)' },
    dashGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '16px' },
    statCard: { display: 'flex', alignItems: 'center', gap: '14px', padding: '16px 18px', borderRadius: 'var(--radius-lg)', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', boxShadow: 'var(--shadow-sm)' },
    statIcon: { width: '44px', height: '44px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    statValue: { fontSize: '1.8rem', fontWeight: '800', color: 'var(--text-primary)', lineHeight: 1 },
    statLabel: { fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '4px' },
    card: { backgroundColor: 'var(--bg-secondary)', borderRadius: '12px', border: '1px solid var(--border-color)', overflow: 'hidden' },
    cardTitle: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary)', margin: '0 0 12px', padding: '18px 20px 0' },
    cardText: { fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.6, padding: '0 20px' },
    summaryGrid: { display: 'flex', gap: '20px', padding: '14px 20px 18px' },
    summaryItem: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', color: 'var(--text-secondary)' },
    tableToolbar: { display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 16px', borderBottom: '1px solid var(--border-color)' },
    searchWrap: { position: 'relative', flex: 1 },
    searchIcon: { position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' },
    searchInput: { width: '100%', padding: '7px 10px 7px 32px', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.82rem', outline: 'none', boxSizing: 'border-box' },
    countBadge: { padding: '4px 10px', borderRadius: '20px', backgroundColor: 'var(--color-primary-glow)', color: 'var(--color-primary)', fontSize: '0.72rem', fontWeight: '700', whiteSpace: 'nowrap' },
    table: { width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' },
    th: { padding: '10px 14px', textAlign: 'left', color: 'var(--text-muted)', fontWeight: '600', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-tertiary)' },
    tr: { borderBottom: '1px solid var(--border-color)', transition: 'background 0.1s' },
    td: { padding: '10px 14px', color: 'var(--text-primary)', verticalAlign: 'middle' },
    tableAvatar: { width: '30px', height: '30px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: '700', fontSize: '0.85rem' },
    emailCell: { display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--text-secondary)' },
    roleBadge: { display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: '700' },
    roleAdmin: { backgroundColor: 'rgba(244,63,94,0.15)', color: '#f43f5e', border: '1px solid #f43f5e44' },
    roleUser: { backgroundColor: 'var(--color-primary-glow)', color: 'var(--color-primary)', border: '1px solid var(--color-primary)44' },
    dateCell: { display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-muted)', fontSize: '0.77rem' },
    projectName: { display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '600' },
    fileCount: { padding: '2px 8px', borderRadius: '12px', backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-secondary)', fontSize: '0.75rem', fontWeight: 600 },
    actions: { display: 'flex', gap: '6px' },
    iconBtn: { backgroundColor: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '6px', borderRadius: '6px', transition: 'all 0.15s' },
    loader: { display: 'flex', alignItems: 'center', gap: '10px', padding: '32px', justifyContent: 'center', color: 'var(--text-muted)' },
    spinner: { width: '18px', height: '18px', border: '2px solid var(--border-color)', borderTopColor: 'var(--color-primary)', borderRadius: '50%', animation: 'rotate3d 0.7s linear infinite' },
    chatList: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px' },
    chatRow: { padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-color)' },
    chatUser: { backgroundColor: 'var(--bg-hover)', borderLeft: '3px solid var(--color-primary)' },
    chatAgent: { backgroundColor: 'var(--bg-tertiary)', borderLeft: '3px solid #10b981' },
    chatMeta: { display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '6px' },
    chatSender: { fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-secondary)' },
    chatProject: { fontSize: '0.72rem', padding: '2px 8px', borderRadius: '12px', backgroundColor: 'var(--color-primary-glow)', color: 'var(--color-primary)' },
    chatDate: { fontSize: '0.7rem', color: 'var(--text-muted)', marginLeft: 'auto' },
    chatText: { fontSize: '0.82rem', color: 'var(--text-primary)', lineHeight: 1.5 },
    activityCard: { padding: '12px 14px', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-primary)' },
    fileRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: '6px', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)' },
    subTabBtn: { display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', borderRadius: '6px', backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'solid', borderColor: 'transparent', color: 'var(--text-secondary)', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 },
    subTabBtnActive: { backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border-color)', color: 'var(--color-primary)' },
    // Modal
    modalBg: { position: 'fixed', inset: 0, backgroundColor: 'var(--bg-overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999, backdropFilter: 'blur(4px)' },
    modal: { width: '460px', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '14px', overflow: 'hidden' },
    modalHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px', borderBottom: '1px solid var(--border-color)' },
    modalTitle: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary)', margin: 0 },
    modalBody: { padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' },
    modalFooter: { display: 'flex', justifyContent: 'flex-end', gap: '10px', padding: '16px 20px', borderTop: '1px solid var(--border-color)' },
    formRow: { display: 'flex', flexDirection: 'column', gap: '6px' },
    label: { fontSize: '0.78rem', fontWeight: '600', color: 'var(--text-secondary)' },
    input: { padding: '9px 12px', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.85rem', outline: 'none' },
    select: { padding: '9px 12px', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.85rem', cursor: 'pointer', outline: 'none' },
    btnPrimary: { display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 18px', background: 'linear-gradient(135deg,var(--color-primary),var(--color-secondary))', border: 'none', borderRadius: '8px', color: '#fff', fontWeight: '700', fontSize: '0.85rem', cursor: 'pointer' },
    btnSecondary: { padding: '9px 18px', backgroundColor: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', fontWeight: '600', fontSize: '0.85rem', cursor: 'pointer' },
};
