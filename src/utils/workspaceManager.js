import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { checkHostCommand } from './guardrails.js';

const execAsync = promisify(exec);

// In-memory ring buffer for recent project logs
const projectLogStore = new Map();

/**
 * Sanitizes project ID for safe filesystem folder naming
 */
export function sanitizeProjectId(projectId) {
  if (!projectId || typeof projectId !== 'string') return 'default';
  const clean = projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return clean || 'default';
}

/**
 * Resolves the absolute path to the project's workspace directory on disk
 */
export function getProjectWorkspaceDir(projectId) {
  const safeId = sanitizeProjectId(projectId);
  const baseWorkspacesDir = path.resolve(process.cwd(), '.workspaces');
  const projectDir = path.resolve(baseWorkspacesDir, safeId);

  // Guard against path traversal
  if (!projectDir.startsWith(baseWorkspacesDir)) {
    return path.resolve(baseWorkspacesDir, 'default');
  }

  if (!fs.existsSync(projectDir)) {
    fs.mkdirSync(projectDir, { recursive: true });
  }

  return projectDir;
}

/**
 * Normalizes virtual IDE path (e.g. '/src/main.js' or 'src/main.js') to disk path
 */
function toDiskPath(workspaceDir, virtualPath) {
  const cleanPath = virtualPath.replace(/^[/\\]+/, '');
  const resolved = path.resolve(workspaceDir, cleanPath);
  if (!resolved.startsWith(workspaceDir)) {
    throw new Error(`Security Exception: Access outside workspace is forbidden: ${virtualPath}`);
  }
  return resolved;
}

/**
 * Syncs the in-memory/virtual files from the IDE state to disk
 */
export function syncVirtualFilesToDisk(projectId, files = {}) {
  const workspaceDir = getProjectWorkspaceDir(projectId);

  for (const [vPath, content] of Object.entries(files)) {
    if (typeof content !== 'string' || isBinaryPath(vPath)) continue;
    try {
      const diskPath = toDiskPath(workspaceDir, vPath);
      const parentDir = path.dirname(diskPath);
      if (!fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
      }
      fs.writeFileSync(diskPath, content, 'utf8');
    } catch (err) {
      console.warn(`Failed to sync virtual file ${vPath} to disk:`, err.message);
    }
  }

  return workspaceDir;
}

/**
 * Scans disk workspace for key modified/created files (like package.json, src files)
 * while excluding heavy directories like node_modules or .git
 */
const EXCLUDED_DIRS = new Set(['node_modules', '.git', '.next', 'dist', '.cache', 'build', '.turbo', 'coverage', '__pycache__', '.pytest_cache', 'venv', '.venv']);

// Binary artifacts must never be read as UTF-8 text into the IDE's virtual filesystem
const BINARY_EXTENSIONS = new Set([
  '.pdf', '.docx', '.doc', '.xlsx', '.pptx', '.zip', '.gz', '.tar', '.exe', '.dll', '.so', '.o', '.obj',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.woff', '.woff2', '.ttf', '.otf', '.mp3', '.mp4',
  '.wav', '.class', '.jar', '.pyc', '.wasm', '.sqlite', '.db'
]);

export function isBinaryPath(filePath) {
  return BINARY_EXTENSIONS.has(path.extname(filePath || '').toLowerCase());
}

/**
 * Writes a binary artifact (e.g. generated PDF / DOCX) into the project workspace.
 * Returns the virtual path ("/docs/file.pdf").
 */
export function writeBinaryFileToWorkspace(projectId, virtualPath, buffer) {
  const workspaceDir = getProjectWorkspaceDir(projectId);
  const diskPath = toDiskPath(workspaceDir, virtualPath);
  fs.mkdirSync(path.dirname(diskPath), { recursive: true });
  fs.writeFileSync(diskPath, buffer);
  return '/' + path.relative(workspaceDir, diskPath).replace(/\\/g, '/');
}

export function scanWorkspaceDiskFiles(projectId, maxFileSize = 1024 * 1024) {
  const workspaceDir = getProjectWorkspaceDir(projectId);
  const results = {};

  function walk(currentDir) {
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const name = entry.name;
      if (EXCLUDED_DIRS.has(name) || name.startsWith('.')) continue;

      const fullPath = path.join(currentDir, name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        if (isBinaryPath(name) || /^app(\.exe)?$/.test(name)) continue;
        try {
          const stats = fs.statSync(fullPath);
          if (stats.size <= maxFileSize) {
            const relPath = '/' + path.relative(workspaceDir, fullPath).replace(/\\/g, '/');
            results[relPath] = fs.readFileSync(fullPath, 'utf8');
          }
        } catch {
          // Skip unreadable files
        }
      }
    }
  }

  walk(workspaceDir);
  return results;
}

/**
 * Environment for user / agent commands run on the host: the server's own secrets
 * (shared LLM keys, Supabase service role, E2B key …) are never inherited.
 */
const SECRET_ENV_RE = /(API_KEY|SECRET|TOKEN|SERVICE_ROLE|PASSWORD|DATABASE_URL|SUPABASE|CONNECTION_STRING|PRIVATE_KEY)/i;
export function safeChildEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!SECRET_ENV_RE.test(k) && !k.startsWith('__NEXT')) env[k] = v;
  }
  return { ...env, ...extra };
}

/** Running commands on the host machine is a development convenience; opt in for production. */
export function assertLocalExecutionAllowed() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_EXECUTION !== 'true') {
    throw new Error('Local command execution is disabled in production. Configure E2B_API_KEY (cloud sandbox) or set ALLOW_LOCAL_EXECUTION=true.');
  }
}

/**
 * Executes a terminal command in the project workspace
 */
export async function executeCommandInWorkspace({
  projectId,
  command,
  files = null,
  timeout = 60000 // 60s max
}) {
  assertLocalExecutionAllowed();
  const workspaceDir = getProjectWorkspaceDir(projectId);

  // Sync virtual files before execution if provided
  if (files && typeof files === 'object') {
    syncVirtualFilesToDisk(projectId, files);
  }

  const startTime = Date.now();
  let stdout;
  let stderr;
  let exitCode;

  // Trim and validate command
  const trimmedCmd = (command || '').trim();
  if (!trimmedCmd) {
    return {
      command: '',
      stdout: '',
      stderr: 'Error: No command specified.',
      exitCode: 1,
      durationMs: 0,
      modifiedFiles: {}
    };
  }

  const blocked = checkHostCommand(trimmedCmd, process.cwd());
  if (blocked) {
    return { command: trimmedCmd, stdout: '', stderr: blocked, output: blocked, exitCode: 1, durationMs: 0, modifiedFiles: {} };
  }

  try {
    const isWindows = process.platform === 'win32';
    // Use powershell.exe on Windows for consistent modern CLI commands like curl, npm, cat, etc.
    const execOptions = {
      cwd: workspaceDir,
      timeout,
      maxBuffer: 10 * 1024 * 1024, // 10MB buffer
      env: safeChildEnv({
        CI: 'true', // Non-interactive mode for npm
        FORCE_COLOR: '0' // Plain text logs
      })
    };

    // Auto-resolve Python and Pip on Windows (where py launcher is used).
    // NOTE: must be declared before the shell selection below (previously referenced
    // before initialization, which made EVERY local command throw a ReferenceError).
    let cmdToRun = trimmedCmd;
    if (isWindows) {
      cmdToRun = cmdToRun
        .replace(/(^|&&\s*|;\s*)pip3?\b/gi, '$1py -m pip')
        .replace(/(^|&&\s*|;\s*)python3?\b/gi, '$1py');
    }

    if (isWindows) {
      // PowerShell 5.1 does not support '&&', so fall back to cmd.exe for chained commands
      execOptions.shell = cmdToRun.includes('&&') ? 'cmd.exe' : 'powershell.exe';
    }

    const result = await execAsync(cmdToRun, execOptions);
    stdout = result.stdout || '';
    stderr = result.stderr || '';
    exitCode = 0;
  } catch (error) {
    stdout = error.stdout || '';
    stderr = error.stderr || error.message || 'Execution error';
    exitCode = typeof error.code === 'number' ? error.code : 1;
  }

  const durationMs = Date.now() - startTime;
  const combinedOutput = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n') || (exitCode === 0 ? 'Command finished with no output (Exit 0).' : `Process exited with code ${exitCode}`);

  // Scan for any files created or modified by the command (e.g. package.json, new files)
  const diskFiles = scanWorkspaceDiskFiles(projectId);

  // Record log in project log store
  const logEntry = {
    id: `log_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
    timestamp: new Date().toISOString(),
    command: trimmedCmd,
    stdout,
    stderr,
    exitCode,
    durationMs,
    combinedOutput
  };
  addProjectLog(projectId, logEntry);

  return {
    command: trimmedCmd,
    stdout,
    stderr,
    exitCode,
    output: combinedOutput,
    durationMs,
    modifiedFiles: diskFiles
  };
}

/**
 * Appends a log entry to project's in-memory terminal history
 */
export function addProjectLog(projectId, logEntry) {
  const safeId = sanitizeProjectId(projectId);
  if (!projectLogStore.has(safeId)) {
    projectLogStore.set(safeId, []);
  }
  const logs = projectLogStore.get(safeId);
  logs.push(logEntry);
  // Keep last 100 entries
  if (logs.length > 100) {
    logs.shift();
  }
}

/**
 * Retrieves the terminal log history for a project
 */
export function getProjectLogs(projectId, limit = 50) {
  const safeId = sanitizeProjectId(projectId);
  const logs = projectLogStore.get(safeId) || [];
  return logs.slice(-limit);
}

/**
 * Clears the terminal log history for a project
 */
export function clearProjectLogs(projectId) {
  const safeId = sanitizeProjectId(projectId);
  projectLogStore.set(safeId, []);
}

/**
 * Writes or merges environment variables into .env and .env.local in the workspace
 */
export function writeEnvVariablesToWorkspace(projectId, envVars = {}) {
  const workspaceDir = getProjectWorkspaceDir(projectId);
  const envPath = path.resolve(workspaceDir, '.env');
  const envLocalPath = path.resolve(workspaceDir, '.env.local');

  let existingContent = '';
  if (fs.existsSync(envPath)) {
    try {
      existingContent = fs.readFileSync(envPath, 'utf8');
    } catch {}
  }

  const lines = existingContent.split(/\r?\n/);
  const map = new Map();
  const order = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx !== -1) {
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      map.set(key, val);
      order.push(key);
    }
  }

  for (const [k, v] of Object.entries(envVars)) {
    if (v !== undefined && v !== null && v !== '') {
      if (!map.has(k)) {
        order.push(k);
      }
      map.set(k, String(v));
    }
  }

  let newContent = '# Project environment variables (managed by the IDE)\n';
  for (const k of order) {
    newContent += `${k}=${map.get(k)}\n`;
  }

  try {
    fs.writeFileSync(envPath, newContent, 'utf8');
    fs.writeFileSync(envLocalPath, newContent, 'utf8');
  } catch (err) {
    console.error('Failed to write .env in workspace:', err);
  }

  return { envContent: newContent, path: envPath };
}

/**
 * Reads environment variables from the project workspace's .env file
 */
export function readWorkspaceEnv(projectId) {
  const workspaceDir = getProjectWorkspaceDir(projectId);
  const envPath = path.resolve(workspaceDir, '.env');

  if (!fs.existsSync(envPath)) return {};
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    const result = {};
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx !== -1) {
        result[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
      }
    }
    return result;
  } catch {
    return {};
  }
}
