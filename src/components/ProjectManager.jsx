'use client';
import React, { useState, useEffect, useCallback } from 'react';
import { getProjects, createProject, updateProject, deleteProject } from '../supabaseClient';
import { FolderOpen, Plus, Trash2, Check, X, FolderPlus, Loader, Pencil } from 'lucide-react';

export default function ProjectManager({ user, currentProject, onProjectSwitch, onProjectCreate }) {
    const [projects, setProjects] = useState([]);
    const [loading, setLoading] = useState(false);
    const [showModal, setShowModal] = useState(false);
    const [newName, setNewName] = useState('');
    const [newDesc, setNewDesc] = useState('');
    const [creating, setCreating] = useState(false);
    const [editing, setEditing] = useState(null); // the project being renamed, or null when creating
    const [error, setError] = useState('');

    const loadProjects = useCallback(async () => {
        if (!user?.id) return;
        setLoading(true);
        const { data } = await getProjects(user.id);
        setProjects(data || []);
        setLoading(false);
    }, [user]);

    useEffect(() => { loadProjects(); }, [loadProjects]);

    const openCreate = () => { setEditing(null); setNewName(''); setNewDesc(''); setError(''); setShowModal(true); };
    const openEdit = (e, proj) => {
        e.stopPropagation();
        setEditing(proj); setNewName(proj.name || ''); setNewDesc(proj.description || ''); setError(''); setShowModal(true);
    };

    const handleCreate = async () => {
        if (!newName.trim()) { setError('Project name is required'); return; }
        setCreating(true); setError('');
        if (editing) {
            const fields = { name: newName.trim(), description: newDesc.trim(), updated_at: new Date().toISOString() };
            const { error: updErr } = await updateProject(editing.id, fields);
            if (updErr) { setError(updErr.message || 'Failed to update project'); setCreating(false); return; }
            const updated = { ...editing, ...fields };
            setProjects(prev => prev.map(p => (p.id === editing.id ? updated : p)));
            if (currentProject?.id === editing.id) onProjectSwitch(updated); // keep the navbar title in step
            setEditing(null); setNewName(''); setNewDesc(''); setShowModal(false); setCreating(false);
            return;
        }
        const { data, error: err } = await createProject(user.id, newName.trim(), newDesc.trim());
        if (err) {
            setError(err.message || 'Failed to create project');
            setCreating(false);
            return;
        }
        setNewName(''); setNewDesc('');
        setShowModal(false);
        setCreating(false);
        if (data && onProjectCreate) onProjectCreate(data);
        await loadProjects(); // Refresh full list from DB
    };


    const handleDelete = async (e, proj) => {
        e.stopPropagation();
        if (!confirm(`Delete project "${proj.name}"? All files and chats will be permanently deleted.`)) return;
        await deleteProject(proj.id);
        setProjects(prev => prev.filter(p => p.id !== proj.id));
        if (currentProject?.id === proj.id && projects.length > 1) {
            const next = projects.find(p => p.id !== proj.id);
            if (next) onProjectSwitch(next);
        }
    };

    return (
        <div style={s.root}>
            <div style={s.header}>
                <span style={s.headerTitle}><FolderOpen size={14} /> Projects</span>
                <button style={s.addBtn} onClick={openCreate} title="New project" aria-label="New project">
                    <Plus size={16} />
                </button>
            </div>

            {loading && <div style={s.loader}><Loader size={16} style={{ animation: 'rotate3d 1s linear infinite' }} /> Loading...</div>}

            <div style={s.list}>
                {projects.map(proj => (
                    <div
                        key={proj.id}
                        onClick={() => onProjectSwitch(proj)}
                        style={{ ...s.item, ...(currentProject?.id === proj.id ? s.itemActive : {}) }}
                    >
                        <FolderOpen size={14} color={currentProject?.id === proj.id ? 'var(--color-primary)' : 'var(--text-muted)'} />
                        <div style={s.itemText}>
                            <span style={s.itemName}>{proj.name}</span>
                            {proj.description && <span style={s.itemDesc}>{proj.description}</span>}
                        </div>
                        <button
                            onClick={e => openEdit(e, proj)}
                            style={s.deleteBtn}
                            title="Rename project"
                            aria-label="Rename project"
                        >
                            <Pencil size={12} />
                        </button>
                        <button
                            onClick={e => handleDelete(e, proj)}
                            style={s.deleteBtn}
                            title="Delete project"
                        >
                            <Trash2 size={12} />
                        </button>
                    </div>
                ))}
                {!loading && projects.length === 0 && (
                    <div style={s.empty}>
                        <FolderPlus size={28} color="var(--text-muted)" />
                        <p>No projects yet — create your first one!</p>
                    </div>
                )}
            </div>

            {/* New Project Modal */}
            {showModal && (
                <div style={s.modalBg}>
                    <div style={s.modal}>
                        <div style={s.modalHeader}>
                            <span style={s.modalTitle}><FolderPlus size={16} /> {editing ? 'Edit Project' : 'New Project'}</span>
                            <button onClick={() => { setShowModal(false); setEditing(null); }} style={s.iconBtn}><X size={16} /></button>
                        </div>
                        <div style={s.modalBody}>
                            {error && <div style={s.errorBox}>{error}</div>}
                            <label style={s.label}>Project Name *</label>
                            <input
                                style={s.input}
                                placeholder="My Awesome App"
                                value={newName}
                                onChange={e => setNewName(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && handleCreate()}
                                autoFocus
                            />
                            <label style={s.label}>Description (optional)</label>
                            <input
                                style={s.input}
                                placeholder="What is this project about?"
                                value={newDesc}
                                onChange={e => setNewDesc(e.target.value)}
                            />
                        </div>
                        <div style={s.modalFooter}>
                            <button onClick={() => { setShowModal(false); setEditing(null); }} style={s.btnSecondary}>Cancel</button>
                            <button onClick={handleCreate} disabled={creating} style={s.btnPrimary}>
                                {creating ? <Loader size={14} style={{ animation: 'rotate3d 1s linear infinite' }} /> : <Check size={14} />}
                                {editing ? 'Save Changes' : 'Create Project'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

const s = {
    root: { display: 'flex', flexDirection: 'column', height: '100%', backgroundColor: 'var(--bg-secondary)' },
    header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderBottom: '1px solid var(--border-color)' },
    headerTitle: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' },
    addBtn: { width: '24px', height: '24px', borderRadius: '6px', background: 'var(--color-primary-glow)', border: 'none', color: 'var(--color-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' },
    loader: { display: 'flex', alignItems: 'center', gap: '8px', padding: '12px', color: 'var(--text-muted)', fontSize: '0.8rem' },
    list: { flex: 1, overflowY: 'auto', padding: '8px' },
    item: { display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '8px', cursor: 'pointer', marginBottom: '4px', transition: 'background 0.15s', border: '1px solid transparent' },
    itemActive: { backgroundColor: 'var(--color-primary-glow)', border: '1px solid var(--color-primary)' },
    itemText: { flex: 1, overflow: 'hidden' },
    itemName: { display: 'block', fontSize: '0.82rem', fontWeight: '600', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    itemDesc: { display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    deleteBtn: { background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px', borderRadius: '4px', display: 'flex', alignItems: 'center', opacity: 0.6, flexShrink: 0 },
    empty: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 16px', gap: '8px', color: 'var(--text-muted)', fontSize: '0.78rem', textAlign: 'center' },
    modalBg: { position: 'fixed', inset: 0, backgroundColor: 'var(--bg-overlay)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, backdropFilter: 'blur(4px)' },
    modal: { width: '420px', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '14px', overflow: 'hidden' },
    modalHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 18px', borderBottom: '1px solid var(--border-color)' },
    modalTitle: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.95rem', fontWeight: '700', color: 'var(--text-primary)' },
    iconBtn: { background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' },
    modalBody: { padding: '18px', display: 'flex', flexDirection: 'column', gap: '10px' },
    errorBox: { padding: '8px 12px', backgroundColor: 'var(--error-glow)', border: '1px solid var(--error)', borderRadius: '6px', color: 'var(--error)', fontSize: '0.8rem' },
    label: { fontSize: '0.77rem', fontWeight: '600', color: 'var(--text-secondary)' },
    input: { padding: '9px 12px', backgroundColor: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.85rem', outline: 'none', width: '100%', boxSizing: 'border-box' },
    modalFooter: { display: 'flex', justifyContent: 'flex-end', gap: '10px', padding: '14px 18px', borderTop: '1px solid var(--border-color)' },
    btnPrimary: { display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', background: 'linear-gradient(135deg,var(--color-primary),var(--color-secondary))', border: 'none', borderRadius: '8px', color: '#fff', fontWeight: '700', fontSize: '0.82rem', cursor: 'pointer' },
    btnSecondary: { padding: '8px 16px', backgroundColor: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', borderRadius: '8px', color: 'var(--text-primary)', fontWeight: '600', fontSize: '0.82rem', cursor: 'pointer' },
};
