'use client';
import React from 'react';
import { useRouter } from 'next/navigation';
import Auth from '../../components/Auth';
import { isSupabaseConfigured } from '../../supabaseClient';

export default function SignupPage() {
    const router = useRouter();
    const isDemo = !isSupabaseConfigured();

    const handleSuccess = () => {
        router.push('/ide');
    };

    return (
        <Auth
            initialView="signup"
            isDemoMode={isDemo}
            onAuthSuccess={handleSuccess}
        />
    );
}
