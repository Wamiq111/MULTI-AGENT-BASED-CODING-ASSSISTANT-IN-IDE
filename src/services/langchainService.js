'use client';
import { classifyPrompt } from '../utils/agentRouter';
import { authFetch } from '../utils/clientAuth';

/** Reads a newline-delimited JSON stream and calls onEvent for every complete line. */
async function readNdjson(response, onEvent) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const flushLine = (line) => {
    const text = line.trim();
    if (!text) return;
    try { onEvent(JSON.parse(text)); } catch { /* ignore a malformed line */ }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      flushLine(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
    }
  }
  flushLine(buffer);
}

/**
 * Executes multi-agent tasks via the server-side Next.js /api/agent route.
 * The server streams progress (which tool is running, which file was written) so the UI can show
 * live activity, and files appear in the editor the moment an agent writes them.
 */
export async function runOrchestratedTask({
  modelProvider,
  apiKey,
  workspaceAPI,
  prompt,
  history,
  activeFile,
  projectId = 'default',
  onRoutingComplete,
  onTerminalOutput,
  onProgress
}) {
  // Snapshot files from workspaceAPI to pass to the agent
  const files = {};
  if (workspaceAPI && typeof workspaceAPI.listFiles === 'function') {
    const list = workspaceAPI.listFiles() || [];
    for (const p of list) {
      const content = workspaceAPI.readFile(p);
      if (content !== null && content !== undefined) {
        files[p] = content;
      }
    }
  }

  // Same router the server uses, so the UI shows the right agent immediately
  const predictedRole = classifyPrompt(prompt);
  if (onRoutingComplete) {
    onRoutingComplete(predictedRole);
  }

  // ── Applying files to the workspace (live while streaming, and once more at the end) ──
  const applyFiles = (map) => {
    if (!workspaceAPI || !map || !Object.keys(map).length) return;
    if (typeof workspaceAPI.syncModifiedFiles === 'function') {
      workspaceAPI.syncModifiedFiles(map);
    } else {
      for (const [filePath, fileContent] of Object.entries(map)) {
        const existing = workspaceAPI.readFile(filePath);
        if (existing !== null && existing !== undefined) {
          workspaceAPI.updateFile(filePath, fileContent);
        } else if (!workspaceAPI.createFile(filePath, fileContent)) {
          workspaceAPI.updateFile(filePath, fileContent);
        }
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('workspace_files_updated', { detail: { modifiedFiles: map } }));
    }
  };
  const applied = {};       // path → content already shown in the editor
  let pending = {};
  let flushTimer = null;
  const flushPending = () => {
    clearTimeout(flushTimer);
    flushTimer = null;
    const batch = pending;
    pending = {};
    applyFiles(batch);
  };
  const onLiveFile = (path, content) => {
    applied[path] = content;
    pending[path] = content;
    if (!flushTimer) flushTimer = setTimeout(flushPending, 150); // batch bursts into one UI update
  };

  const streamable = typeof onProgress === 'function';
  let response;
  let data = null;
  let streamStatus = 0;
  try {
    response = await authFetch(`/api/agent${streamable ? '?stream=1' : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelProvider, apiKey, prompt, history, activeFile, files, projectId })
    });
  } catch (netErr) {
    if (netErr?.name === 'AbortError' || netErr?.message?.includes('aborted')) {
      throw new Error('Connection timed out or was interrupted. Please try submitting again.', { cause: netErr });
    }
    throw new Error(`Failed to connect to agent service: ${netErr.message}`, { cause: netErr });
  }

  const isStream = streamable && (response.headers.get('content-type') || '').includes('ndjson');
  if (isStream) {
    try {
      await readNdjson(response, (ev) => {
        if (ev.type === 'file') return onLiveFile(ev.path, ev.content);
        if (ev.type === 'done' || ev.type === 'error') { data = ev.data; streamStatus = ev.status; return; }
        if (ev.type === 'route' && ev.agent && ev.agent !== predictedRole) onRoutingComplete?.(ev.agent);
        if (ev.type !== 'ping') onProgress(ev);
      });
    } catch (streamErr) {
      flushPending();
      throw new Error(`The connection to the agent was interrupted (${streamErr.message}). Please send the request again.`, { cause: streamErr });
    }
    flushPending();
    if (!data) throw new Error('The agent stopped responding before it finished. Please try again.');
  } else {
    try {
      data = await response.json();
    } catch {
      throw new Error(`Server returned status ${response.status} with invalid JSON.`);
    }
    streamStatus = response.status;
  }

  if ((isStream ? streamStatus >= 400 : !response.ok) || data.error) {
    const err = new Error(data.error || `Agent execution failed (HTTP ${streamStatus})`);
    err.status = streamStatus;
    err.code = data.code;
    err.keySource = data.keySource;
    err.quota = data.quota;
    throw err;
  }

  // Notify UI if the backend selected a different role
  if (data.agentRole && data.agentRole !== predictedRole && onRoutingComplete) {
    onRoutingComplete(data.agentRole);
  }

  // Forward terminal steps to IDE terminal & dispatch event
  if (data.terminalSteps && data.terminalSteps.length > 0) {
    if (onTerminalOutput) {
      onTerminalOutput(data.terminalSteps);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('agent_terminal_event', {
        detail: { terminalSteps: data.terminalSteps, agentRole: data.agentRole }
      }));
    }
  }

  // Apply whatever the live stream did not already deliver (or that changed afterwards)
  if (data.modifiedFiles) {
    const rest = {};
    for (const [p, c] of Object.entries(data.modifiedFiles)) if (applied[p] !== c) rest[p] = c;
    applyFiles(rest);
  }

  return {
    agentRole: data.agentRole || predictedRole,
    response: data.response || 'Task executed successfully.',
    intermediateSteps: data.intermediateSteps || [],
    terminalSteps: data.terminalSteps || [],
    modifiedFiles: data.modifiedFiles ? Object.keys(data.modifiedFiles) : [],
    documents: data.documents || [],
    devServers: data.devServers || [],
    testSummary: data.testSummary || null,
    keySource: data.keySource || null,
    quota: data.quota || null
  };
}
