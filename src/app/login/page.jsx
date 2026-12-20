'use client';
import React from 'react';
import { useRouter } from 'next/navigation';
import Auth from '../../components/Auth';
import { isSupabaseConfigured, getUserProfile } from '../../supabaseClient';

export default function LoginPage() {
    const router = useRouter();
    const isDemo = !isSupabaseConfigured();

    const handleSuccess = async (user) => {
        if (user?.id && !isDemo) {
            const { data: prof } = await getUserProfile(user.id);
            if (prof?.theme) {
                localStorage.setItem(`ide_theme_${user.id}`, prof.theme);
                localStorage.setItem('ide_theme', prof.theme);
                document.documentElement.setAttribute('data-theme', prof.theme);
            }
            if (prof?.role === 'admin') {
                router.replace('/admin');
                return;
            }
        }
        router.replace('/ide');
    };

    return (
        <Auth
            initialView="login"
            isDemoMode={isDemo}
            onAuthSuccess={handleSuccess}
        />
    );
}
