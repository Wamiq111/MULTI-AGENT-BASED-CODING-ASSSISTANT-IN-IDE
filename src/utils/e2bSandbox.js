import fs from 'fs';
import path from 'path';
import { UNBUFFER_HEADER, UNBUFFER_HEADER_PATH, NEED_SCRIPT, NEED_SCRIPT_PATH } from './languageRunners.js';

/**
 * Resolves E2B API Key from process.env or reads directly from .env.local
 */
export function getE2BApiKey(overrideKey) {
  if (overrideKey && typeof overrideKey === 'string' && overrideKey.trim()) {
    return overrideKey.trim();
  }

  if (process.env.E2B_API_KEY && process.env.E2B_API_KEY.trim()) {
    return process.env.E2B_API_KEY.trim();
  }

  // Fallback: Read directly from .env.local if dev server wasn't restarted
  try {
    const envLocalPath = path.resolve(process.cwd(), '.env.local');
    if (fs.existsSync(envLocalPath)) {
      const content = fs.readFileSync(envLocalPath, 'utf8');
      const match = content.match(/^E2B_API_KEY=(.+)$/m);
      if (match && match[1]) {
        const val = match[1].trim();
        process.env.E2B_API_KEY = val;
        return val;
      }
    }
  } catch (err) {
    console.warn('[getE2BApiKey] Failed to read .env.local:', err.message);
  }

  return '';
}

/**
 * Executes a command inside an isolated E2B Cloud Micro-VM Sandbox (one-shot)
 */
export async function runInE2BSandbox({ e2bApiKey, command, files = {}, timeoutMs = 60000 }) {
  const activeKey = getE2BApiKey(e2bApiKey);
  if (!activeKey) {
    throw new Error('E2B API Key is missing. Please set E2B_API_KEY in .env.local');
  }

  const startTime = Date.now();
  let sandbox = null;

  try {
    const { Sandbox } = await import('@e2b/code-interpreter');
    sandbox = await Sandbox.create({
      apiKey: activeKey,
      timeoutMs: Math.max(timeoutMs, 60000)
    });

    // Write all project files into the cloud Linux microVM
    if (files && typeof files === 'object') {
      for (const [vPath, content] of Object.entries(files)) {
        if (typeof content === 'string') {
          const clean = vPath.replace(/^[/\\]+/, '');
          if (!clean || clean.includes('node_modules/') || clean.includes('.git/')) continue;
          try {
            await sandbox.files.write(clean, content);
          } catch (writeErr) {
            console.warn(`[E2B] File write skipped for ${clean}:`, writeErr.message);
          }
        }
      }
    }

    // Execute the command in the sandbox Linux terminal
    const execution = await sandbox.commands.run(command, { timeoutMs });
    const durationMs = Date.now() - startTime;

    return {
      runtime: 'e2b_cloud_sandbox',
      command,
      stdout: execution.stdout || '',
      stderr: execution.stderr || '',
      exitCode: execution.exitCode ?? 0,
      durationMs,
      output: (execution.stdout || '') + (execution.stderr ? `\n[stderr]\n${execution.stderr}` : '')
    };
  } catch (err) {
    // E2B v2 throws CommandExitError on non-zero exit codes (compiler errors, exit 1, etc.)
    if (err.result) {
      return {
        runtime: 'e2b_cloud_sandbox',
        command,
        stdout: err.result.stdout || '',
        stderr: err.result.stderr || '',
        exitCode: err.result.exitCode ?? 1,
        durationMs: Date.now() - startTime,
        output: (err.result.stdout || '') + (err.result.stderr ? `\n${err.result.stderr}` : '')
      };
    }
    console.error('[E2B Sandbox Error]:', err);
    throw new Error(`E2B Cloud Sandbox execution failed: ${err.message}`, { cause: err });
  } finally {
    if (sandbox) {
      try {
        await (sandbox.kill ? sandbox.kill() : sandbox.close());
      } catch {}
    }
  }
}


/* ══════════════════════════════════════════════════════════════════════════
   Per-project persistent sandboxes
   ──────────────────────────────────────────────────────────────────────────
   One E2B sandbox per project, shared by the interactive terminal (PTY) and the
   agents. Installed packages, compiled binaries and shell state survive between
   commands. Sandboxes are kept alive while used and reaped after IDLE_MS.
   ══════════════════════════════════════════════════════════════════════════ */

export const SANDBOX_ROOT = '/home/user/project';
const IDLE_MS = 20 * 60 * 1000;
const SANDBOX_TIMEOUT_MS = 30 * 60 * 1000;
const KEEPALIVE_EVERY_MS = 4 * 60 * 1000;
const REG = globalThis.__ideSandboxes || (globalThis.__ideSandboxes = new Map());

const SKIP_SYNC = (p) => !p || p.includes('node_modules/') || p.includes('.git/') || /\.(pdf|docx|png|jpe?g|gif|webp|ico|zip|exe)$/i.test(p);

/** Bash init for the interactive terminal: friendly prompt + exit-code marker after every command. */
const TERMINAL_INIT = `# IDE terminal init (sourced once per terminal session)
export PS1='\\[\\e[38;5;141m\\]➜ \\[\\e[38;5;81m\\]\\W\\[\\e[0m\\] $ '
__ide_prompt() { local ec=$?; printf '\\033]777;cmd;%s\\007' "$(HISTTIMEFORMAT= history 1 | sed 's/^ *[0-9]* *//' | head -n1 | cut -c1-200)"; printf '\\033]777;exit;%s\\007' "$ec"; }
export PROMPT_COMMAND=__ide_prompt
export PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1 NPM_CONFIG_UPDATE_NOTIFIER=false
alias ll='ls -la'
`;

if (!globalThis.__ideSandboxReaper) {
  globalThis.__ideSandboxReaper = setInterval(() => {
    for (const [pid, entry] of REG) {
      if (entry.activeTerminals > 0) continue;
      if (Date.now() - entry.lastUsed > IDLE_MS) {
        REG.delete(pid);
        entry.sandbox?.kill?.().catch(() => {});
      }
    }
  }, 60 * 1000);
  globalThis.__ideSandboxReaper.unref?.();
}

async function createEntry(projectId, key) {
  const { Sandbox } = await import('@e2b/code-interpreter');
  const sandbox = await Sandbox.create({ apiKey: key, timeoutMs: SANDBOX_TIMEOUT_MS });
  await sandbox.files.makeDir(`${SANDBOX_ROOT}/.ide`);
  await sandbox.files.write([
    { path: `${SANDBOX_ROOT}/${UNBUFFER_HEADER_PATH}`, data: UNBUFFER_HEADER },
    { path: `${SANDBOX_ROOT}/${NEED_SCRIPT_PATH}`, data: NEED_SCRIPT },
    { path: `${SANDBOX_ROOT}/.ide/init.sh`, data: TERMINAL_INIT }
  ]);
  await sandbox.commands.run('touch /tmp/.ide_sync_marker', { timeoutMs: 10000 });
  return { projectId, sandbox, synced: new Map(), lastUsed: Date.now(), lastKeepAlive: Date.now(), activeTerminals: 0 };
}

/** Returns the live sandbox entry for a project, creating it on first use. */
export async function getProjectSandbox(projectId, e2bApiKey) {
  const key = getE2BApiKey(e2bApiKey);
  if (!key) throw new Error('E2B API Key is missing.');
  let entry = REG.get(projectId);
  if (entry?.creating) entry = await entry.creating;
  if (entry?.sandbox) {
    entry.lastUsed = Date.now();
    if (Date.now() - entry.lastKeepAlive > KEEPALIVE_EVERY_MS) {
      entry.lastKeepAlive = Date.now();
      entry.sandbox.setTimeout(SANDBOX_TIMEOUT_MS).catch(() => { REG.delete(projectId); });
    }
    return entry;
  }
  const creating = createEntry(projectId, key);
  REG.set(projectId, { creating });
  try {
    entry = await creating;
    REG.set(projectId, entry);
    return entry;
  } catch (err) {
    REG.delete(projectId);
    throw err;
  }
}

export function dropProjectSandbox(projectId) {
  const entry = REG.get(projectId);
  REG.delete(projectId);
  entry?.sandbox?.kill?.().catch(() => {});
}

const isDeadSandboxError = (err) => /not found|not running|sandbox.*(closed|timeout|expired)|404|502|ECONNRESET/i.test(err?.message || '');

/** Runs fn(entry) and transparently recreates the sandbox once if it has expired. */
export async function withProjectSandbox(projectId, e2bApiKey, fn) {
  try {
    return await fn(await getProjectSandbox(projectId, e2bApiKey));
  } catch (err) {
    if (!isDeadSandboxError(err)) throw err;
    dropProjectSandbox(projectId);
    return fn(await getProjectSandbox(projectId, e2bApiKey));
  }
}

/** Writes only files whose content changed since the last sync. */
export async function syncFilesToSandbox(entry, files = {}) {
  const batch = [];
  for (const [vPath, content] of Object.entries(files)) {
    if (typeof content !== 'string') continue;
    const clean = vPath.replace(/^[/\\]+/, '');
    if (SKIP_SYNC(clean) || entry.synced.get(clean) === content) continue;
    batch.push({ path: `${SANDBOX_ROOT}/${clean}`, data: content, clean });
  }
  for (let i = 0; i < batch.length; i += 25) {
    const chunk = batch.slice(i, i + 25);
    try {
      await entry.sandbox.files.write(chunk.map(({ path, data }) => ({ path, data })));
      chunk.forEach(({ clean, data }) => entry.synced.set(clean, data));
    } catch (err) {
      if (isDeadSandboxError(err)) throw err;
      console.warn('[E2B] batch write failed:', err.message);
    }
  }
  entry.lastUsed = Date.now();
  return batch.length;
}

/** Text files created/changed inside the sandbox since the last pull (by programs, npm, the shell …). */
export async function pullChangesFromSandbox(entry) {
  const cmd = `cd ${SANDBOX_ROOT} && touch /tmp/.ide_sync_next && ` +
    `find . -type f -newer /tmp/.ide_sync_marker -size -512k -not -path './node_modules/*' -not -path '*/.*' -not -path '*/__pycache__/*' 2>/dev/null | head -200; ` +
    `mv /tmp/.ide_sync_next /tmp/.ide_sync_marker`;
  let listing;
  try {
    listing = (await entry.sandbox.commands.run(cmd, { timeoutMs: 20000 })).stdout || '';
  } catch (err) {
    if (isDeadSandboxError(err)) throw err;
    listing = err?.result?.stdout || '';
  }
  const changed = {};
  const paths = listing.split('\n').map(s => s.trim().replace(/^\.\//, '')).filter(p => p && !SKIP_SYNC(p));
  // Read the changed files in parallel batches instead of one network round trip each
  for (let i = 0; i < paths.length; i += 12) {
    await Promise.all(paths.slice(i, i + 12).map(async (rel) => {
      try {
        const content = await entry.sandbox.files.read(`${SANDBOX_ROOT}/${rel}`);
        if (typeof content !== 'string' || content.includes('\u0000')) return; // binary
        if (entry.synced.get(rel) === content) return;
        entry.synced.set(rel, content);
        changed[`/${rel}`] = content;
      } catch { /* deleted meanwhile */ }
    }));
  }
  return changed;
}

/** Non-interactive command in the project sandbox (used by agents). */
export async function runInProjectSandbox(entry, command, { timeoutMs = 120000, envs = {} } = {}) {
  const startTime = Date.now();
  let result;
  try {
    result = await entry.sandbox.commands.run(command, {
      cwd: SANDBOX_ROOT,
      timeoutMs,
      envs: { CI: 'true', FORCE_COLOR: '0', PYTHONUNBUFFERED: '1', DEBIAN_FRONTEND: 'noninteractive', ...envs }
    });
  } catch (err) {
    if (!err.result) throw new Error(`E2B Cloud Sandbox execution failed: ${err.message}`, { cause: err });
    result = err.result; // CommandExitError on non-zero exit codes
  }
  entry.lastUsed = Date.now();
  const stdout = result.stdout || '';
  const stderr = result.stderr || '';
  return {
    runtime: 'e2b_cloud_sandbox',
    command,
    stdout,
    stderr,
    exitCode: result.exitCode ?? 0,
    durationMs: Date.now() - startTime,
    output: [stdout.trim(), stderr.trim()].filter(Boolean).join('\n') || `Process exited with code ${result.exitCode ?? 0}`
  };
}

/**
 * Agent session bound to the project's persistent sandbox: same packages and files the
 * user sees in the terminal. close() does not kill the shared sandbox.
 */
export function createE2BSession(e2bApiKey, { projectId = 'default' } = {}) {
  const activeKey = getE2BApiKey(e2bApiKey);
  return {
    enabled: Boolean(activeKey),
    async run(command, files, timeoutMs = 120000) {
      if (!activeKey) throw new Error('E2B API Key is missing.');
      return withProjectSandbox(projectId, activeKey, async (entry) => {
        await syncFilesToSandbox(entry, files);
        const res = await runInProjectSandbox(entry, command, { timeoutMs });
        res.modifiedFiles = await pullChangesFromSandbox(entry);
        return res;
      });
    },
    async writeFile(path, content) {
      return withProjectSandbox(projectId, activeKey, (entry) => syncFilesToSandbox(entry, { [path]: content }));
    },
    async close() { /* shared sandbox stays alive for the terminal; the reaper cleans it up */ }
  };
}
