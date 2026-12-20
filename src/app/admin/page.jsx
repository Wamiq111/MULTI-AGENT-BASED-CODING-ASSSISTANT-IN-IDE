'use client';
import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, getUserProfile } from '../../supabaseClient';
import AdminPanel from '../../components/AdminPanel';
import { Cpu, ShieldAlert } from 'lucide-react';
import { isAllowedEmail } from '../../utils/emailPolicy';

export default function AdminPage() {
    const router = useRouter();
    const [adminUser, setAdminUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [denied, setDenied] = useState(false);

    useEffect(() => {
        const savedTheme = localStorage.getItem('ide_theme') || 'dark';
        document.documentElement.setAttribute('data-theme', savedTheme);

        const checkAdmin = async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.user) {
                router.replace('/login');
                return;
            }
            if (!isAllowedEmail(session.user.email)) {
                await supabase.auth.signOut();
                router.replace('/login?error=domain');
                return;
            }
            const { data: profile } = await getUserProfile(session.user.id);
            if (!profile || profile.role !== 'admin') {
                setDenied(true);
                setLoading(false);
                return;
            }
            setAdminUser(session.user);
            setLoading(false);
        };

        checkAdmin();

        const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
            if (!session?.user) router.replace('/login');
        });
        return () => subscription.unsubscribe();
    }, [router]);

    const handleLogout = async () => {
        await supabase.auth.signOut();
        router.push('/login');
    };

    if (loading) {
        return (
            <div style={styles.loading}>
                <div style={styles.logoBox}><Cpu size={36} color="var(--color-primary)" style={{ animation: 'rotate3d 3s linear infinite' }} /></div>
                <p style={styles.loadingText}>Verifying admin credentials...</p>
            </div>
        );
    }

    if (denied) {
        return (
            <div style={styles.loading}>
                <ShieldAlert size={48} color="var(--error)" />
                <h2 style={{ color: 'var(--error)', margin: '12px 0 4px' }}>Access Denied</h2>
                <p style={styles.loadingText}>You don't have administrator privileges to view this control panel.</p>
                <button onClick={handleLogout} style={styles.backBtn}>Sign Out</button>
            </div>
        );
    }

    return <AdminPanel adminUser={adminUser} onLogout={handleLogout} />;
}

const styles = {
    loading: { height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-primary)', gap: '12px' },
    logoBox: { width: '80px', height: '80px', borderRadius: '20px', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-secondary)' },
    loadingText: { fontSize: '0.9rem', color: 'var(--text-muted)' },
    backBtn: { marginTop: '8px', padding: '10px 20px', background: 'linear-gradient(135deg,var(--color-primary),var(--color-secondary))', border: 'none', borderRadius: '8px', color: '#fff', fontWeight: '700', cursor: 'pointer', fontSize: '0.9rem' }
};
