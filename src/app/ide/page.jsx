'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured, getUserProfile, getProjects, createProject } from '../../supabaseClient';
import Workspace from '../../components/Workspace';
import { Cpu } from 'lucide-react';
import { isAllowedEmail } from '../../utils/emailPolicy';

export default function IDEPage() {
    const router = useRouter();
    const [user, setUser] = useState(null);
    const [profile, setProfile] = useState(null);
    const [loading, setLoading] = useState(true);
    const [isDemoMode, setIsDemoMode] = useState(false);
    const [currentProject, setCurrentProject] = useState(null);

    useEffect(() => {
        const configured = isSupabaseConfigured();
        setIsDemoMode(!configured);

        const savedTheme = localStorage.getItem('ide_theme') || 'dark';
        document.documentElement.setAttribute('data-theme', savedTheme);

        const handleUnhandledRejection = (event) => {
            const err = event?.reason;
            if (err?.name === 'AbortError' || err?.message?.includes('aborted') || err?.message?.includes('The user aborted a request')) {
                event.preventDefault();
                console.warn('Suppressed benign AbortError:', err.message);
            }
        };
        window.addEventListener('unhandledrejection', handleUnhandledRejection);

        const setupAuth = async () => {
            const { data: { session } } = await supabase.auth.getSession();

            if (!session?.user && configured) {
                router.replace('/login');
                return;
            }

            // Gmail-only policy: sessions from other providers/domains are signed out
            if (configured && session?.user && !isAllowedEmail(session.user.email)) {
                await supabase.auth.signOut();
                router.replace('/login?error=domain');
                return;
            }

            const u = session?.user || { id: 'demo-user', email: 'demo@session', user_metadata: { display_name: 'Demo User' } };
            setUser(u);

            // Fetch profile & check admin role
            if (configured && session?.user) {
                const { data: prof } = await getUserProfile(u.id);
                setProfile(prof);

                // Apply individual user theme preference
                const userTheme = prof?.theme || localStorage.getItem(`ide_theme_${u.id}`) || 'dark';
                document.documentElement.setAttribute('data-theme', userTheme);
                localStorage.setItem('ide_theme', userTheme);
                localStorage.setItem(`ide_theme_${u.id}`, userTheme);

                if (prof?.role === 'admin') {
                    router.replace('/admin');
                    return;
                }

                // Load or create default project
                const { data: projects } = await getProjects(u.id);
                if (projects && projects.length > 0) {
                    // Restore last active project from localStorage
                    const lastId = localStorage.getItem('active_project_id');
                    const found = projects.find(p => p.id === lastId) || projects[0];
                    setCurrentProject(found);
                } else {
                    // Auto-create first project
                    const { data: created } = await createProject(u.id, 'My First Project', 'Getting started with Multi Agent Based Coding Assistant in IDE');
                    if (created) {
                        const proj = Array.isArray(created) ? created[0] : created;
                        setCurrentProject(proj);
                    }
                }
            }

            setLoading(false);
        };

        setupAuth();

        const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
            if (!session?.user && isSupabaseConfigured()) {
                router.replace('/login');
            } else if (session?.user) {
                setUser(session.user);
            }
        });

        return () => {
            window.removeEventListener('unhandledrejection', handleUnhandledRejection);
            subscription.unsubscribe();
        };
    }, [router]);

    const handleLogout = async () => {
        await supabase.auth.signOut();
        localStorage.removeItem('active_project_id');
        setUser(null);
        router.push('/login');
    };

    const handleProjectSwitch = (proj) => {
        setCurrentProject(proj);
        localStorage.setItem('active_project_id', proj.id);
    };

    const handleProjectCreate = (proj) => {
        setCurrentProject(proj);
        localStorage.setItem('active_project_id', proj.id);
    };

    if (loading) {
        return (
            <div style={styles.loadingContainer}>
                <div style={styles.logoWrapper}>
                    <Cpu size={40} color="var(--color-primary)" style={styles.loadingLogo} />
                </div>
                <h3 style={styles.loadingText}>Initializing Workspace...</h3>
                <p style={styles.loadingSub}>Loading your projects & session</p>
            </div>
        );
    }

    return (
        <Workspace
            user={user}
            profile={profile}
            isDemoMode={isDemoMode}
            onLogout={handleLogout}
            currentProject={currentProject}
            onProjectSwitch={handleProjectSwitch}
            onProjectCreate={handleProjectCreate}
        />
    );
}

const styles = {
    loadingContainer: {
        height: '100vh', width: '100vw',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        backgroundColor: 'var(--bg-primary)', gap: '12px',
    },
    logoWrapper: {
        position: 'relative', width: '80px', height: '80px', borderRadius: '20px',
        border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        backgroundColor: 'var(--bg-secondary)', boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
        animation: 'pulseGlow 2s infinite',
    },
    loadingLogo: { animation: 'rotate3d 4s linear infinite' },
    loadingText: { fontSize: '1.2rem', fontWeight: '600', color: 'var(--text-primary)', marginTop: '8px' },
    loadingSub: { fontSize: '0.8rem', color: 'var(--text-muted)' }
};
