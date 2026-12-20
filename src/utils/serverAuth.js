/**
 * Server-side identity for API routes.
 *
 * The browser sends its Supabase access token as `Authorization: Bearer <jwt>`.
 * We verify it with Supabase (cached for 60s so terminal polling stays cheap) and
 * enforce the email-domain policy. When Supabase is not configured (local demo),
 * every request is treated as a single local demo user.
 */
import { createClient } from '@supabase/supabase-js';
import { isAllowedEmail } from './emailPolicy.js';

const CACHE_TTL_MS = 60 * 1000;
const cache = globalThis.__ideAuthCache || (globalThis.__ideAuthCache = new Map());
let client = null;

function getClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  if (!client) client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export function isAuthConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY));
}

/**
 * @returns {Promise<{ user: {id: string, email: string|null}, demo?: boolean } | { error: string, status: number }>}
 */
export async function getRequestUser(request) {
  const sb = getClient();
  if (!sb) return { user: { id: 'local-demo', email: null }, demo: true };

  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return { error: 'You are not signed in. Please sign in again.', status: 401 };

  const hit = cache.get(token);
  if (hit && hit.expires > Date.now()) return hit.result;

  let result;
  try {
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data?.user) {
      result = { error: 'Your session has expired. Please sign in again.', status: 401 };
    } else if (!isAllowedEmail(data.user.email)) {
      result = { error: 'Only Gmail accounts are allowed to use this IDE.', status: 403 };
    } else {
      result = { user: { id: data.user.id, email: data.user.email } };
    }
  } catch (err) {
    return { error: `Could not verify your session: ${err.message}`, status: 503 };
  }

  cache.set(token, { result, expires: Date.now() + CACHE_TTL_MS });
  if (cache.size > 500) {
    for (const [k, v] of cache) if (v.expires < Date.now()) cache.delete(k);
  }
  return result;
}

export const localWorkspaceId = (userId) => `local-${String(userId || 'demo').replace(/[^a-zA-Z0-9_-]/g, '_')}`;

/**
 * Workspace folder id for a request: the user's project id, or a private
 * per-user scratch workspace instead of one "default" folder shared by everyone.
 */
export function scopedProjectId(projectId, user) {
  const p = String(projectId || '').trim();
  if (p && p !== 'default') return p;
  return localWorkspaceId(user?.id);
}

const projectOwnerCache = globalThis.__ideProjectOwners || (globalThis.__ideProjectOwners = new Map());

/**
 * Ensures the caller owns the workspace they are addressing, so one user cannot run commands
 * in (or read files from) another user's project. Returns null when allowed, else an error.
 */
export async function checkProjectAccess(projectId, user, { demo = false } = {}) {
  if (demo) return null;
  if (projectId.startsWith('local-')) {
    return projectId === localWorkspaceId(user.id) ? null : { error: 'This workspace belongs to another user.', status: 403 };
  }
  const cached = projectOwnerCache.get(projectId);
  let owner = cached && cached.expires > Date.now() ? cached.owner : undefined;
  if (owner === undefined) {
    const sb = getClient();
    if (!sb) return null;
    const { data, error } = await sb.from('projects').select('user_id').eq('id', projectId).maybeSingle();
    if (error) return null; // do not lock users out because of a transient DB error
    owner = data?.user_id || null;
    projectOwnerCache.set(projectId, { owner, expires: Date.now() + 5 * 60 * 1000 });
  }
  if (owner && owner !== user.id) return { error: 'This project belongs to another user.', status: 403 };
  return null;
}
