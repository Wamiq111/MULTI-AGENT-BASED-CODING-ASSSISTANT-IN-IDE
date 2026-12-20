/**
 * Interactive terminal sessions.
 *
 * Two backends, same API (start / write / read / resize / interrupt / kill):
 *  - "pty"  — a real bash PTY inside the project's persistent E2B sandbox. Full interactivity:
 *             programs that read input (cin, scanf, input(), Scanner…), Ctrl+C, colours, cd, etc.
 *  - "line" — local fallback (no E2B key). Each submitted line runs as a child process in the
 *             project workspace with stdin piped, so programs can still read input. `cd` is
 *             tracked per session. Output is streamed as it arrives.
 *
 * Output is buffered per session and fetched with long-polling (read waits until new data
 * arrives or a timeout). An OSC marker ESC]777;exit;<code>BEL is emitted after each command so
 * the browser knows when a command finished and with which exit code.
 */
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { getProjectSandbox, dropProjectSandbox, syncFilesToSandbox, pullChangesFromSandbox, SANDBOX_ROOT } from './e2bSandbox.js';
import { getProjectWorkspaceDir, syncVirtualFilesToDisk, scanWorkspaceDiskFiles, safeChildEnv, assertLocalExecutionAllowed } from './workspaceManager.js';
import { UNBUFFER_HEADER, UNBUFFER_HEADER_PATH } from './languageRunners.js';

const SESSIONS = globalThis.__ideTermSessions || (globalThis.__ideTermSessions = new Map());
const MAX_BUFFER_CHARS = 400_000;
const IDLE_KILL_MS = 3 * 60 * 1000; // no reads for 3 min → browser tab is gone
const exitMarker = (code) => `\u001b]777;exit;${code}\u0007`;

if (!globalThis.__ideTermReaper) {
  globalThis.__ideTermReaper = setInterval(() => {
    for (const [id, s] of SESSIONS) {
      if (Date.now() - s.lastRead > IDLE_KILL_MS) killSession(id);
    }
  }, 30 * 1000);
  globalThis.__ideTermReaper.unref?.();
}

function newSession(fields) {
  const id = `term_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const s = {
    id, chunks: [], seq: 0, bufferChars: 0, waiters: new Set(), exited: false,
    lastRead: Date.now(), createdAt: Date.now(), ...fields
  };
  SESSIONS.set(id, s);
  return s;
}

function push(s, text) {
  if (!text) return;
  s.seq += 1;
  s.chunks.push({ seq: s.seq, text });
  s.bufferChars += text.length;
  while (s.bufferChars > MAX_BUFFER_CHARS && s.chunks.length > 1) {
    s.bufferChars -= s.chunks.shift().text.length;
  }
  for (const w of s.waiters) w();
  s.waiters.clear();
}

export function getSession(id, ownerId) {
  const s = SESSIONS.get(id);
  if (!s || (ownerId && s.ownerId !== ownerId)) return null;
  return s;
}

/* ── Start ─────────────────────────────────────────────────────────────── */
export async function startSession({ projectId, ownerId, files = {}, cols = 100, rows = 24, e2bApiKey = '' }) {
  if (e2bApiKey) {
    try {
      return await startPtySession({ projectId, ownerId, files, cols, rows, e2bApiKey });
    } catch (err) {
      console.warn('[terminal] E2B PTY unavailable, falling back to local line mode:', err.message);
    }
  }
  return startLineSession({ projectId, ownerId, files });
}

async function startPtySession({ projectId, ownerId, files, cols, rows, e2bApiKey }) {
  const entry = await getProjectSandbox(projectId, e2bApiKey);
  await syncFilesToSandbox(entry, files);
  const decoder = new TextDecoder();
  const s = newSession({ mode: 'pty', runtime: 'e2b_cloud_sandbox', projectId, ownerId, entry, e2bApiKey });
  const handle = await entry.sandbox.pty.create({
    cols: Math.max(20, cols | 0),
    rows: Math.max(5, rows | 0),
    cwd: SANDBOX_ROOT,
    timeoutMs: 0, // keep the shell open until we kill it
    envs: { TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: 'C.UTF-8' },
    onData: (bytes) => push(s, decoder.decode(bytes, { stream: true }))
  });
  s.pid = handle.pid;
  s.handle = handle;
  entry.activeTerminals += 1;
  handle.wait().catch(() => {}).finally(() => {
    s.exited = true;
    entry.activeTerminals = Math.max(0, entry.activeTerminals - 1);
    push(s, '\r\n\u001b[2m[shell exited]\u001b[0m\r\n');
  });
  // Load prompt + exit-code marker, then clear the screen so the init line is not visible
  await sendPty(s, ` source ${SANDBOX_ROOT}/.ide/init.sh && clear\n`);
  return s;
}

function startLineSession({ projectId, ownerId, files }) {
  assertLocalExecutionAllowed();
  const cwd = getProjectWorkspaceDir(projectId);
  syncVirtualFilesToDisk(projectId, files);
  try {
    fs.mkdirSync(path.join(cwd, '.ide'), { recursive: true });
    fs.writeFileSync(path.join(cwd, UNBUFFER_HEADER_PATH), UNBUFFER_HEADER);
  } catch { /* ignore */ }
  const s = newSession({
    mode: 'line', runtime: 'local_workspace', projectId, ownerId, root: cwd, cwd, child: null,
    snapshot: scanWorkspaceDiskFiles(projectId)
  });
  push(s, `\u001b[2mLocal terminal (${process.platform === 'win32' ? 'Windows cmd' : 'sh'}) · ${path.basename(cwd)}\u001b[0m\r\n`);
  push(s, exitMarker(0));
  return s;
}

/* ── Input ─────────────────────────────────────────────────────────────── */
async function sendPty(s, data) {
  await s.entry.sandbox.pty.sendInput(s.pid, new TextEncoder().encode(data));
  s.entry.lastUsed = Date.now();
}

/** Raw keystrokes (pty) or a submitted line (line mode). */
export async function writeToSession(s, data) {
  if (s.exited) throw new Error('Session has exited.');
  if (s.mode === 'pty') return sendPty(s, data);

  // line mode: if a program is running, the line is its stdin; otherwise it is a new command
  if (s.child) {
    s.child.stdin.write(data.replace(/\r?\n$/, '') + (process.platform === 'win32' ? '\r\n' : '\n'));
    return;
  }
  const line = data.replace(/\r?\n$/, '').trim();
  if (!line) { push(s, exitMarker(0)); return; }
  runLine(s, line);
}

function runLine(s, line) {
  // Built-in `cd` (each command is its own process, so the session tracks the directory)
  const cd = line.match(/^cd(?:\s+(.+))?$/i);
  if (cd) {
    const target = (cd[1] || '').trim().replace(/^["']|["']$/g, '');
    const next = !target ? s.root : path.resolve(s.cwd, target);
    if (!next.startsWith(s.root)) {
      push(s, 'cd: cannot leave the project workspace\r\n'); push(s, exitMarker(1)); return;
    }
    if (!fs.existsSync(next) || !fs.statSync(next).isDirectory()) {
      push(s, `cd: no such directory: ${target}\r\n`); push(s, exitMarker(1)); return;
    }
    s.cwd = next;
    push(s, exitMarker(0));
    return;
  }
  if (/^(clear|cls)$/i.test(line)) { push(s, '\u001b[2J\u001b[H'); push(s, exitMarker(0)); return; }

  let cmd = line;
  if (process.platform === 'win32') {
    // `python`/`pip` on Windows often resolve to the Microsoft Store stub; use the py launcher
    cmd = cmd.replace(/(^|&&\s*|\|\|\s*|;\s*)pip3?\b/gi, '$1py -m pip').replace(/(^|&&\s*|\|\|\s*|;\s*)python3?\b/gi, '$1py -u');
  }
  const isWin = process.platform === 'win32';
  const child = spawn(isWin ? 'cmd.exe' : 'sh', isWin ? ['/d', '/s', '/c', cmd] : ['-c', cmd], {
    cwd: s.cwd,
    env: safeChildEnv({ PYTHONUNBUFFERED: '1', FORCE_COLOR: '1', NPM_CONFIG_UPDATE_NOTIFIER: 'false' }),
    windowsHide: true,
    windowsVerbatimArguments: isWin
  });
  s.child = child;
  const onOut = (buf) => push(s, buf.toString('utf8').replace(/\r?\n/g, '\r\n'));
  child.stdout.on('data', onOut);
  child.stderr.on('data', onOut);
  child.on('error', (err) => push(s, `\u001b[31m${err.message}\u001b[0m\r\n`));
  child.on('close', (code, signal) => {
    if (s.child === child) s.child = null;
    if (signal) push(s, `\u001b[2m[terminated: ${signal}]\u001b[0m\r\n`);
    push(s, exitMarker(code ?? (signal ? 130 : 0)));
  });
}

export async function closeStdin(s) {
  if (s.mode === 'pty') return sendPty(s, '\u0004');
  s.child?.stdin.end();
}

export async function interruptSession(s) {
  if (s.mode === 'pty') return sendPty(s, '\u0003');
  if (s.child) {
    const pid = s.child.pid;
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    } else {
      s.child.kill('SIGINT');
    }
    push(s, '^C\r\n');
  }
}

export async function resizeSession(s, cols, rows) {
  if (s.mode !== 'pty' || !s.pid) return;
  await s.entry.sandbox.pty.resize(s.pid, { cols: Math.max(20, cols | 0), rows: Math.max(5, rows | 0) }).catch(() => {});
}

/* ── Output (long-poll) ────────────────────────────────────────────────── */
export async function readSession(s, since = 0, waitMs = 20000) {
  s.lastRead = Date.now();
  const available = () => s.chunks.filter(c => c.seq > since);
  let out = available();
  if (!out.length && !s.exited) {
    await new Promise((resolve) => {
      const done = () => { clearTimeout(t); s.waiters.delete(done); resolve(); };
      const t = setTimeout(done, waitMs);
      s.waiters.add(done);
    });
    out = available();
  }
  s.lastRead = Date.now();
  const truncated = s.chunks.length > 0 && since > 0 && s.chunks[0].seq > since + 1;
  return {
    data: (truncated ? '\r\n\u001b[2m[… older output trimmed …]\u001b[0m\r\n' : '') + out.map(c => c.text).join(''),
    seq: out.length ? out[out.length - 1].seq : Math.max(since, s.seq),
    exited: s.exited
  };
}

/* ── Files ─────────────────────────────────────────────────────────────── */
/** Push IDE files into the session's runtime before a command runs. */
export async function syncSessionFiles(s, files) {
  if (s.mode === 'pty') return syncFilesToSandbox(s.entry, files);
  syncVirtualFilesToDisk(s.projectId, files);
  s.snapshot = { ...s.snapshot, ...Object.fromEntries(Object.entries(files).map(([k, v]) => [k.startsWith('/') ? k : `/${k}`, v])) };
  return Object.keys(files).length;
}

/** Files created/changed by commands since the last pull (e.g. npm init, program output files). */
export async function pullSessionChanges(s) {
  if (s.mode === 'pty') return pullChangesFromSandbox(s.entry);
  const now = scanWorkspaceDiskFiles(s.projectId);
  const changed = {};
  for (const [k, v] of Object.entries(now)) {
    if (s.snapshot[k] !== v) changed[k] = v;
  }
  s.snapshot = now;
  return changed;
}

/* ── Teardown ──────────────────────────────────────────────────────────── */
export function killSession(id) {
  const s = SESSIONS.get(id);
  if (!s) return;
  SESSIONS.delete(id);
  s.exited = true;
  for (const w of s.waiters) w();
  if (s.mode === 'pty' && s.pid) {
    s.entry.sandbox.pty.kill(s.pid).catch(() => {});
  } else if (s.child) {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(s.child.pid), '/T', '/F'], { windowsHide: true });
    else s.child.kill('SIGKILL');
  }
}

export function resetProjectRuntime(projectId) {
  for (const [id, s] of SESSIONS) if (s.projectId === projectId) killSession(id);
  dropProjectSandbox(projectId);
}
