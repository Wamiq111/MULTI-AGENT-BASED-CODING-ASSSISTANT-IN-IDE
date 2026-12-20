import { spawn } from 'child_process';
import net from 'net';
import http from 'http';
import fs from 'fs';
import path from 'path';
import {
  getProjectWorkspaceDir, syncVirtualFilesToDisk, safeChildEnv, assertLocalExecutionAllowed
} from './workspaceManager.js';
import { checkHostCommand } from './guardrails.js';

/**
 * Dev-server manager: runs a project's web app (Next.js, Vite, Express, Flask, Django, …) on THIS
 * machine so it can be opened at http://localhost:<port>.
 *
 * - Installs dependencies first when package.json / requirements.txt need it.
 * - Allocates a free port (4100-4999) and passes it as PORT and via the {PORT} placeholder.
 * - Keeps a rolling log, detects crashes, and can be stopped (the whole process tree is killed).
 * - Several processes per project are supported (e.g. "frontend" + "backend").
 */
const REG = (globalThis.__ideDevServers ||= new Map());
const PORT_MIN = 4100;
const PORT_MAX = 4999;
const MAX_SERVERS = 6;
const MAX_LOG_CHARS = 60000;
const ESC = String.fromCharCode(27);
const ANSI_RE = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, 'g');
const IDE_PORT = Number(process.env.PORT) || 3000;

const keyOf = (projectId, name) => `${projectId}::${name}`;
const cleanName = (name) => String(name || 'app').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'app';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };

/* ── Ports ─────────────────────────────────────────────────────────────── */
function connects(port, host) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host });
    const done = (ok) => { sock.destroy(); resolve(ok); };
    sock.setTimeout(500, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}
export async function isListening(port) {
  return (await connects(port, '127.0.0.1')) || (await connects(port, '::1'));
}
function canBind(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}
async function portFree(port) {
  return port !== IDE_PORT && !(await isListening(port)) && (await canBind(port));
}
async function allocatePort(preferred, usedByUs) {
  const candidates = [];
  const want = Number(preferred);
  if (Number.isInteger(want) && want >= 1024 && want <= 65535) candidates.push(want);
  for (let p = PORT_MIN; p <= PORT_MAX; p++) candidates.push(p);
  for (const p of candidates) {
    if (usedByUs.has(p)) continue;
    if (await portFree(p)) return p;
  }
  throw new Error('No free port available for the app (4100-4999 are all busy).');
}

/* ── Process helpers ───────────────────────────────────────────────────── */
function killTree(child) {
  if (!child?.pid) return;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
  } catch { /* already gone */ }
}

if (!globalThis.__ideDevServersExitHook) {
  globalThis.__ideDevServersExitHook = true;
  process.on('exit', () => { for (const e of REG.values()) killTree(e.child); });
}

function addLog(entry, text) {
  if (!text) return;
  entry.logs += text.replace(ANSI_RE, '').replace(/\r(?!\n)/g, '');
  if (entry.logs.length > MAX_LOG_CHARS) entry.logs = entry.logs.slice(-MAX_LOG_CHARS);
}

function platformCommand(cmd) {
  if (process.platform !== 'win32') return cmd;
  return cmd.replace(/(^|&&\s*|;\s*)pip3?\b/gi, '$1py -m pip').replace(/(^|&&\s*|;\s*)python3?\b/gi, '$1py');
}

/** Runs one shell command to completion, streaming its output into the entry log. */
function runStep(entry, command, env) {
  return new Promise((resolve) => {
    addLog(entry, `\n$ ${command}\n`);
    const child = spawn(platformCommand(command), {
      shell: true, cwd: entry.cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe']
    });
    entry.child = child;
    child.stdout.on('data', d => addLog(entry, d.toString()));
    child.stderr.on('data', d => addLog(entry, d.toString()));
    child.on('error', (err) => { addLog(entry, `${err.message}\n`); resolve(1); });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

function installSteps(cwd) {
  const steps = [];
  const pkg = path.join(cwd, 'package.json');
  if (exists(pkg)) {
    const nm = path.join(cwd, 'node_modules');
    const stamp = exists(path.join(nm, '.package-lock.json')) ? path.join(nm, '.package-lock.json') : nm;
    if (!exists(nm) || fs.statSync(pkg).mtimeMs > fs.statSync(stamp).mtimeMs + 1000) {
      steps.push({ command: 'npm install --no-audit --no-fund --loglevel=error', label: 'npm install' });
    }
  }
  const req = path.join(cwd, 'requirements.txt');
  if (exists(req)) {
    const marker = path.join(cwd, '.ide-pip-stamp');
    const mtime = String(fs.statSync(req).mtimeMs);
    let prev = '';
    try { prev = fs.readFileSync(marker, 'utf8'); } catch { /* first run */ }
    if (prev !== mtime) steps.push({ command: 'python -m pip install -r requirements.txt', label: 'pip install', onDone: () => fs.writeFileSync(marker, mtime) });
  }
  return steps;
}

const PORT_HINTS = [
  /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/gi,
  /\bport\s*(?:is|:|=)?\s*(\d{4,5})\b/gi,
  /\blisten(?:ing)?\s+(?:on|at)\s+(?:port\s+)?(\d{4,5})\b/gi
];
function portsMentioned(logs) {
  const found = [];
  for (const re of PORT_HINTS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(logs.slice(-6000))) !== null) {
      const p = Number(m[1]);
      if (p >= 1024 && p <= 65535 && p !== IDE_PORT && !found.includes(p)) found.push(p);
    }
  }
  return found;
}

/* ── Lifecycle ─────────────────────────────────────────────────────────── */
async function runPipeline(entry, { fresh }) {
  const baseEnv = safeChildEnv({
    PORT: String(entry.port),
    HOST: '127.0.0.1',
    BROWSER: 'none',
    FORCE_COLOR: '0',
    NEXT_TELEMETRY_DISABLED: '1',
    npm_config_yes: 'true'
  });
  delete baseEnv.NODE_ENV; // the IDE itself runs with its own NODE_ENV; let each app pick its default

  try {
    if (fresh) {
      for (const step of installSteps(entry.cwd)) {
        entry.status = 'installing';
        entry.phase = step.label;
        const code = await runStep(entry, step.command, { ...baseEnv, CI: 'true' });
        if (entry.stopped) return;
        if (code !== 0) {
          entry.status = 'crashed';
          entry.exitCode = code;
          entry.error = `${step.label} failed (exit ${code})`;
          return;
        }
        step.onDone?.();
      }
    }

    entry.status = 'starting';
    entry.phase = 'starting';
    const command = platformCommand(entry.command);
    addLog(entry, `\n$ ${command}\n`);
    const child = spawn(command, {
      shell: true, cwd: entry.cwd, env: baseEnv, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe']
    });
    entry.child = child;
    entry.pid = child.pid;
    child.stdout.on('data', d => addLog(entry, d.toString()));
    child.stderr.on('data', d => addLog(entry, d.toString()));
    child.on('error', (err) => { addLog(entry, `${err.message}\n`); });
    child.on('close', (code) => {
      entry.exitCode = code;
      if (entry.stopped) { entry.status = 'stopped'; return; }
      // A process that exits on its own is a crash unless it exited cleanly after serving
      entry.status = 'crashed';
      entry.error = `The process exited with code ${code}`;
    });

    // Wait until something answers on the port (or on the port the app announced in its log)
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline && entry.status === 'starting') {
      if (await isListening(entry.port)) { entry.status = 'running'; break; }
      for (const p of portsMentioned(entry.logs)) {
        if (p !== entry.port && await isListening(p)) { entry.port = p; entry.status = 'running'; break; }
      }
      if (entry.status === 'running') break;
      await sleep(600);
    }
    if (entry.status === 'starting') {
      entry.status = 'crashed';
      entry.error = 'The app did not start listening within 2 minutes';
      killTree(entry.child);
    }
    if (entry.status === 'running') {
      entry.url = `http://localhost:${entry.port}`;
      entry.readyAt = Date.now();
    }
  } catch (err) {
    entry.status = 'crashed';
    entry.error = err.message;
  }
}

export function stopDevServer(projectId, ownerId, name) {
  let stopped = 0;
  for (const [k, e] of REG) {
    if (e.projectId !== projectId || (ownerId && e.ownerId !== ownerId)) continue;
    if (name && e.name !== cleanName(name)) continue;
    e.stopped = true;
    if (e.status !== 'crashed') e.status = 'stopped';
    killTree(e.child);
    REG.delete(k);
    stopped += 1;
  }
  return stopped;
}

/**
 * Start (or restart) a dev server. Resolves immediately with the entry; use waitForDevServer()
 * to wait until it is running or has failed.
 */
export async function startDevServer({ projectId, ownerId, files, command, subdir = '', name = 'app', port, framework = '' }) {
  assertLocalExecutionAllowed();
  const cmd = String(command || '').trim();
  const blocked = checkHostCommand(cmd, process.cwd());
  if (blocked) throw new Error(blocked);
  if (!cmd) throw new Error('No start command. Provide one (e.g. "npm run dev") or add a package.json with a dev/start script.');

  const nm = cleanName(name);
  const key = keyOf(projectId, nm);
  const previous = REG.get(key);
  const fresh = true;
  if (previous) { previous.stopped = true; killTree(previous.child); REG.delete(key); await sleep(400); }

  // Make room: stop the oldest server when too many are running
  if (REG.size >= MAX_SERVERS) {
    const oldest = [...REG.values()].sort((a, b) => a.startedAt - b.startedAt)[0];
    if (oldest) stopDevServer(oldest.projectId, oldest.ownerId, oldest.name);
  }

  const workspace = syncVirtualFilesToDisk(projectId, files || {}) || getProjectWorkspaceDir(projectId);
  const cwd = path.resolve(workspace, String(subdir || '').replace(/^[/\\]+/, ''));
  if (cwd !== workspace && !cwd.startsWith(workspace + path.sep)) throw new Error('subdir must stay inside the project.');
  if (!exists(cwd)) fs.mkdirSync(cwd, { recursive: true });

  const used = new Set([...REG.values()].map(e => e.port));
  const allocated = await allocatePort(port, used);
  const finalCommand = cmd.replace(/\$\{PORT\}|\$PORT|%PORT%|\{PORT\}/g, String(allocated));

  const entry = {
    projectId, ownerId, name: nm, command: finalCommand, cwd, subdir, framework,
    port: allocated, url: '', status: 'installing', phase: 'preparing', logs: '', child: null, pid: null,
    startedAt: Date.now(), readyAt: 0, exitCode: null, error: '', stopped: false
  };
  REG.set(key, entry);
  entry.pipeline = runPipeline(entry, { fresh });
  return entry;
}

export async function waitForDevServer(entry, ms = 150000) {
  const end = Date.now() + ms;
  while (Date.now() < end && (entry.status === 'installing' || entry.status === 'starting')) await sleep(500);
  return entry;
}

/** One HTTP request to the running app, to catch 500s and blank pages before the user opens it. */
export function probeDevServer(entry, timeoutMs = 45000) {
  return new Promise((resolve) => {
    if (!entry.port) return resolve(null);
    const req = http.get({ host: '127.0.0.1', port: entry.port, path: '/', timeout: timeoutMs, headers: { Accept: 'text/html' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 4000) body += c; });
      res.on('end', () => resolve({ statusCode: res.statusCode, contentType: res.headers['content-type'] || '', snippet: body.replace(/\s+/g, ' ').slice(0, 300) }));
      res.on('error', () => resolve(null));
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

export function getDevServer(projectId, ownerId, name = 'app') {
  const e = REG.get(keyOf(projectId, cleanName(name)));
  return e && (!ownerId || e.ownerId === ownerId) ? e : null;
}

export function listDevServers(projectId, ownerId) {
  return [...REG.values()].filter(e => e.projectId === projectId && (!ownerId || e.ownerId === ownerId));
}

export function snapshot(entry, logLines = 40) {
  const lines = entry.logs.split('\n');
  return {
    name: entry.name, status: entry.status, phase: entry.phase, url: entry.status === 'running' ? entry.url : '',
    port: entry.port, command: entry.command, framework: entry.framework, subdir: entry.subdir,
    pid: entry.pid, startedAt: entry.startedAt, readyAt: entry.readyAt, exitCode: entry.exitCode, error: entry.error,
    logs: lines.slice(-logLines).join('\n').trim()
  };
}
