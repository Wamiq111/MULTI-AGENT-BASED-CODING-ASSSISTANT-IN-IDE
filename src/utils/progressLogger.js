/**
 * Per-project activity log (browser storage).
 *
 * - Always scoped to a project: explicit id → active project → "local" (demo / no project).
 *   (Previously every write also overwrote a global log, so projects leaked into each other.)
 * - Keeps up to MAX_ENTRIES events with full ISO timestamps.
 * - Repeated edits of the same file by the same author within COALESCE_MS are merged
 *   into one entry (count + lastTimestamp) instead of flooding the timeline.
 */
const MAX_ENTRIES = 2000;
const COALESCE_MS = 2 * 60 * 1000;

const resolveProjectId = (projectId) => {
  if (projectId) return projectId;
  if (typeof window === 'undefined') return 'local';
  return localStorage.getItem('active_project_id') || 'local';
};

const storageKey = (pId) => `ide_progress_log_${pId}`;

const read = (pId) => {
  try {
    const saved = localStorage.getItem(storageKey(pId));
    const logs = saved ? JSON.parse(saved) : [];
    return Array.isArray(logs) ? logs : [];
  } catch {
    return [];
  }
};

export const logProgress = (action, message, details = null, author = 'user', projectId = null) => {
  if (typeof window === 'undefined') return;
  try {
    const pId = resolveProjectId(projectId);
    const logs = read(pId);
    const now = new Date();
    const last = logs[logs.length - 1];

    const canMerge = last && action === 'edit' && last.action === 'edit' &&
      last.details === details && last.author === author &&
      now - new Date(last.lastTimestamp || last.timestamp) < COALESCE_MS;

    if (canMerge) {
      last.count = (last.count || 1) + 1;
      last.lastTimestamp = now.toISOString();
      last.message = message;
    } else {
      logs.push({
        id: `${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
        action, // 'create' | 'edit' | 'delete' | 'rename' | 'upload' | 'download' | 'ai_task' | 'run'
        message,
        details,
        author, // 'ai' | 'user'
        projectId: pId,
        timestamp: now.toISOString(),
        count: 1
      });
    }

    while (logs.length > MAX_ENTRIES) logs.shift();
    localStorage.setItem(storageKey(pId), JSON.stringify(logs));
    window.dispatchEvent(new CustomEvent('ide_progress_updated', { detail: { projectId: pId } }));
  } catch (error) {
    console.error('Failed to log progress:', error);
  }
};

export const getProgressLogs = (projectId = null) => {
  if (typeof window === 'undefined') return [];
  return read(resolveProjectId(projectId));
};

export const clearProgressLogs = (projectId = null) => {
  if (typeof window === 'undefined') return;
  try {
    const pId = resolveProjectId(projectId);
    localStorage.removeItem(storageKey(pId));
    window.dispatchEvent(new CustomEvent('ide_progress_updated', { detail: { projectId: pId } }));
  } catch (e) {
    console.error('Failed to clear logs:', e);
  }
};

/** "Today 14:05:09", "Yesterday 09:12:44" or "Mon, Nov 3, 2026 18:20:01". */
export const formatDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `Today ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`;
  return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} ${time}`;
};

export const formatRelative = (iso) => {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.round(diff / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  return days < 30 ? `${days}d ago` : new Date(iso).toLocaleDateString();
};
