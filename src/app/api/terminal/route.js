import { executeCommandInWorkspace, getProjectLogs, clearProjectLogs, syncVirtualFilesToDisk } from '../../../utils/workspaceManager.js';
import { getE2BApiKey, createE2BSession, withProjectSandbox, syncFilesToSandbox } from '../../../utils/e2bSandbox.js';
import { getRequestUser, scopedProjectId, checkProjectAccess } from '../../../utils/serverAuth.js';
import { isCancelledRequest, cancelledResponse } from '../../../utils/apiErrors.js';
import { buildRunCommand, projectRunCommand } from '../../../utils/languageRunners.js';
import {
  startSession, getSession, writeToSession, readSession, resizeSession, interruptSession,
  closeStdin, killSession, syncSessionFiles, pullSessionChanges, resetProjectRuntime
} from '../../../utils/terminalSessions.js';

/**
 * Terminal API.
 *
 * Interactive sessions (used by the IDE terminal):
 *   session_start {projectId, files, cols, rows}      → { id, mode: 'pty'|'line', runtime }
 *   session_write {id, data}                          → raw keystrokes (pty) or a full line (line mode)
 *   session_read  {id, since}                         → long-poll: { data, seq, exited }
 *   session_resize {id, cols, rows} · session_interrupt {id} · session_eof {id} · session_kill {id}
 *   session_sync  {id, files}                         → push editor files into the runtime
 *   session_pull  {id}                                → files created/changed by commands
 *   run_command   {filePath, files, mode}             → shell command that compiles/runs a file
 *   reset_runtime {projectId}                         → kill terminals + recycle the cloud sandbox
 *
 * One-shot commands (kept for compatibility): execute, install, run_file, compile_and_run,
 * sync_files, get_logs, clear_logs.
 */
export async function POST(request) {
  try {
    const auth = await getRequestUser(request);
    if (auth.error) return Response.json({ error: auth.error, code: 'AUTH' }, { status: auth.status });
    const user = auth.user;

    const body = await request.json();
    const {
      action = 'execute',
      command,
      packages,
      isDev = false,
      files = {},
      filePath,
      language,
      e2bApiKey: requestE2BKey
    } = body;
    const projectId = scopedProjectId(body.projectId, user);
    const denied = await checkProjectAccess(projectId, user, { demo: auth.demo });
    if (denied) return Response.json({ error: denied.error, code: 'FORBIDDEN' }, { status: denied.status });
    const activeE2BKey = getE2BApiKey(requestE2BKey);

    // ── Interactive sessions ───────────────────────────────────────────────
    if (action === 'session_start') {
      const s = await startSession({ projectId, ownerId: user.id, files, cols: body.cols, rows: body.rows, e2bApiKey: activeE2BKey });
      return Response.json({ id: s.id, mode: s.mode, runtime: s.runtime, platform: s.mode === 'pty' ? 'linux' : process.platform });
    }

    if (action.startsWith('session_')) {
      const s = getSession(body.id, user.id);
      if (!s) return Response.json({ error: 'Terminal session not found or expired.', code: 'NO_SESSION' }, { status: 404 });
      switch (action) {
        case 'session_write': await writeToSession(s, String(body.data ?? '')); return Response.json({ ok: true });
        case 'session_read': return Response.json(await readSession(s, Number(body.since) || 0, Math.min(25000, Number(body.waitMs) || 20000)));
        case 'session_resize': await resizeSession(s, body.cols, body.rows); return Response.json({ ok: true });
        case 'session_interrupt': await interruptSession(s); return Response.json({ ok: true });
        case 'session_eof': await closeStdin(s); return Response.json({ ok: true });
        case 'session_kill': killSession(s.id); return Response.json({ ok: true });
        case 'session_sync': return Response.json({ ok: true, written: await syncSessionFiles(s, files) });
        case 'session_pull': return Response.json({ ok: true, modifiedFiles: await pullSessionChanges(s) });
        default: return Response.json({ error: `Unknown action ${action}` }, { status: 400 });
      }
    }

    if (action === 'reset_runtime') {
      resetProjectRuntime(projectId);
      return Response.json({ ok: true });
    }

    if (action === 'run_command') {
      // The live session decides the platform; before it is ready, assume cloud (Linux) if E2B is configured
      const platform = body.mode === 'line' ? process.platform : body.mode === 'pty' || activeE2BKey ? 'linux' : process.platform;
      const name = String(filePath || '').split('/').pop();
      if (/\.html?$/i.test(name)) return Response.json({ isHtml: true });
      const projectCmd = projectRunCommand(filePath, files, platform);
      if (projectCmd) return Response.json({ command: projectCmd, label: name });
      // Toolchains are only auto-installed inside the cloud sandbox, never on the host machine
      const built = buildRunCommand({ filePath, language, platform, autoInstall: body.mode !== 'line' && Boolean(activeE2BKey) });
      if (!built) {
        return Response.json({ error: `Don't know how to run "${name}". Supported: C, C++, Python, JavaScript, TypeScript, Java, Go, Rust, C#, PHP, Ruby, Perl, Lua, R, Bash, Kotlin.` }, { status: 400 });
      }
      return Response.json(built);
    }

    // ── Logs & file sync ───────────────────────────────────────────────────
    if (action === 'get_logs') return Response.json({ success: true, logs: getProjectLogs(projectId) });
    if (action === 'clear_logs') { clearProjectLogs(projectId); return Response.json({ success: true }); }

    if (action === 'sync_files') {
      syncVirtualFilesToDisk(projectId, files);
      // Keep a live cloud sandbox in step with the editor (no-op if none is running yet)
      if (activeE2BKey && globalThis.__ideSandboxes?.get(projectId)?.sandbox) {
        withProjectSandbox(projectId, activeE2BKey, (entry) => syncFilesToSandbox(entry, files)).catch(() => {});
      }
      return Response.json({ success: true });
    }

    // ── One-shot commands ──────────────────────────────────────────────────
    const runOnce = async (cmd, timeout) => {
      if (activeE2BKey) {
        try {
          const res = await createE2BSession(activeE2BKey, { projectId }).run(cmd, files, timeout);
          return { success: res.exitCode === 0, ...res };
        } catch (e2bErr) {
          console.warn('[terminal] E2B one-shot failed, using local workspace:', e2bErr.message);
        }
      }
      const res = await executeCommandInWorkspace({ projectId, command: cmd, files, timeout });
      return { success: res.exitCode === 0, runtime: 'local_workspace', ...res };
    };
    const platform = activeE2BKey ? 'linux' : process.platform;

    if (action === 'install') {
      if (!packages || !packages.trim()) return Response.json({ error: 'No packages specified to install.' }, { status: 400 });
      const isPip = packages.startsWith('pip:');
      const cleanPkg = packages.replace(/^pip:/, '').trim();
      const cmd = isPip
        ? (platform === 'win32' ? `py -m pip install ${cleanPkg}` : `pip install ${cleanPkg}`)
        : `npm install ${isDev ? '-D ' : ''}${cleanPkg}`;
      return Response.json(await runOnce(cmd, 240000));
    }

    if (action === 'compile_and_run' || action === 'run_file') {
      if (!filePath) return Response.json({ error: 'filePath is required.' }, { status: 400 });
      if (/\.html?$/i.test(filePath)) {
        return Response.json({ success: true, isHtml: true, exitCode: 0, output: `Opened ${filePath} in the live preview.` });
      }
      const cmd = projectRunCommand(filePath, files, platform) ||
        buildRunCommand({ filePath, language, platform, autoInstall: Boolean(activeE2BKey) })?.command;
      if (!cmd) return Response.json({ error: `Don't know how to run ${filePath}.`, exitCode: 1 }, { status: 400 });
      return Response.json(await runOnce(cmd, 180000));
    }

    if (!command || !command.trim()) return Response.json({ error: 'Command is required.' }, { status: 400 });
    return Response.json(await runOnce(command.trim(), 120000));
  } catch (error) {
    if (isCancelledRequest(error)) return cancelledResponse();
    console.error('Terminal API Error:', error);
    return Response.json({ error: error.message || 'Terminal execution encountered an error.', exitCode: 1 }, { status: 500 });
  }
}
