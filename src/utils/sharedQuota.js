/**
 * Optional per-user daily allowance on the shared (.env) provider keys.
 *
 * - Default: UNLIMITED. Shared-key requests are not counted or blocked.
 * - To cap usage, set SHARED_QUOTA_DAILY_REQUESTS to a positive number (agent requests per user per UTC day).
 * - When a cap is set, counters persist in .workspaces/.shared-quota.json so restarts do not reset them.
 * - BYOK requests never touch this quota: a user's own key is only ever used for that user.
 */
import fs from 'fs';
import path from 'path';

const FILE = path.resolve(process.cwd(), '.workspaces', '.shared-quota.json');

// Infinity = no cap (the default). Only a positive whole number turns the daily cap on.
const limit = () => {
  const n = parseInt(process.env.SHARED_QUOTA_DAILY_REQUESTS || '', 10);
  return Number.isFinite(n) && n > 0 ? n : Infinity;
};
const today = () => new Date().toISOString().slice(0, 10);
const resetsAt = () => {
  const d = new Date();
  d.setUTCHours(24, 0, 0, 0);
  return d.toISOString();
};

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (data.date === today() && data.users && typeof data.users === 'object') return data;
  } catch { /* missing or corrupt → start fresh */ }
  return { date: today(), users: {} };
}

function save(data) {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(data));
  } catch (err) {
    console.warn('[sharedQuota] could not persist counters:', err.message);
  }
}

function view(used) {
  const l = limit();
  return { used, limit: l, remaining: Math.max(0, l - used), resetsAt: resetsAt() };
}

/** Returns the caller's quota, or null when the shared quota is unlimited. */
export function getQuota(userId) {
  if (limit() === Infinity) return null;
  return view(load().users[userId] || 0);
}

/** Reserves one shared request. Returns { allowed, used, limit, remaining, resetsAt }. */
export function consumeQuota(userId) {
  if (limit() === Infinity) return { allowed: true, unlimited: true };
  const data = load();
  const used = data.users[userId] || 0;
  if (used >= limit()) return { allowed: false, ...view(used) };
  data.users[userId] = used + 1;
  save(data);
  return { allowed: true, ...view(used + 1) };
}

/** Gives a reserved request back (e.g. the request failed before reaching the model). */
export function refundQuota(userId) {
  if (limit() === Infinity) return null;
  const data = load();
  if (data.users[userId] > 0) {
    data.users[userId] -= 1;
    save(data);
  }
  return getQuota(userId);
}
