'use client';
import { supabase } from '../supabaseClient';

/**
 * fetch() that attaches the signed-in user's Supabase access token, so API routes can
 * verify who is calling (per-user quota, workspace ownership, Gmail-only policy).
 */
export async function authFetch(url, options = {}) {
  let token = '';
  try {
    const { data } = await supabase.auth.getSession();
    token = data?.session?.access_token || '';
  } catch { /* demo mode */ }
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(url, { ...options, headers });
}

/** POST JSON with auth; returns parsed JSON (throws with server message on HTTP errors). */
export async function postJson(url, body, { signal, keepalive } = {}) {
  const res = await authFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    keepalive
  });
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (HTTP ${res.status})`);
    err.status = res.status;
    err.code = data?.code;
    err.data = data;
    throw err;
  }
  return data;
}

/**
 * Workspace id the server uses for this user/project. Must match serverAuth.scopedProjectId
 * so the live preview (which cannot send auth headers) reads the same folder.
 */
export function clientProjectId(currentProject, user) {
  if (currentProject?.id) return currentProject.id;
  return `local-${String(user?.id || 'demo').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}
