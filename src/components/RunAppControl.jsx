'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Rocket, Loader2, Square, ExternalLink, AlertCircle, ScrollText } from 'lucide-react';
import { postJson } from '../utils/clientAuth';

/**
 * Starts / stops the project's web app (Next.js, Vite, Express, Flask …) on this machine and links
 * to it at http://localhost:<port>. The same servers are started by the agents (start_dev_server).
 *
 * Props: projectId, getFiles() → { '/path': content }, onNotice(text, ansiColor)
 */
export const DEV_SERVER_EVENT = 'ide:devserver-changed';

export default function RunAppControl({ projectId, getFiles, onNotice }) {
  const [servers, setServers] = useState([]);
  const [starting, setStarting] = useState(false);
  const reportedCrash = useRef(new Set());
  const mounted = useRef(true);
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;

  const refresh = useCallback(async () => {
    try {
      const res = await postJson('/api/devserver', { action: 'status', projectId, logLines: 40 });
      if (!mounted.current) return [];
      const list = res.servers || [];
      setServers(list);
      // Show the log of a crashed app once, so the failure is visible without opening anything
      for (const s of list) {
        const id = `${s.name}:${s.startedAt}`;
        if (s.status === 'crashed' && !reportedCrash.current.has(id)) {
          reportedCrash.current.add(id);
          noticeRef.current?.(`App "${s.name}" stopped: ${s.error || 'crashed'}\n${s.logs || ''}`.trimEnd().replace(/\n/g, '\r\n'), '31');
        }
      }
      return list;
    } catch { return []; }
  }, [projectId]);

  useEffect(() => {
    mounted.current = true;
    reportedCrash.current = new Set();
    let timer;
    const tick = async () => {
      // Do not poll from a background tab (saves requests, and avoids errors while the server restarts)
      if (typeof document !== 'undefined' && document.hidden) { timer = setTimeout(tick, 8000); return; }
      const list = await refresh();
      const busy = list.some(s => s.status === 'installing' || s.status === 'starting');
      timer = setTimeout(tick, busy ? 1500 : 8000);
    };
    tick();
    const onChange = () => { clearTimeout(timer); tick(); };
    window.addEventListener(DEV_SERVER_EVENT, onChange);
    return () => { mounted.current = false; clearTimeout(timer); window.removeEventListener(DEV_SERVER_EVENT, onChange); };
  }, [refresh]);

  const start = async () => {
    setStarting(true);
    try {
      noticeRef.current?.('Starting the app — installing dependencies first if needed…', '2');
      const res = await postJson('/api/devserver', { action: 'start', projectId, files: getFiles?.() || {}, wait: 0 });
      setServers(prev => [...prev.filter(s => s.name !== res.server.name), res.server]);
      window.dispatchEvent(new CustomEvent(DEV_SERVER_EVENT));
    } catch (err) {
      noticeRef.current?.(`Cannot start the app: ${err.message}`, '31');
    } finally {
      setStarting(false);
    }
  };

  const stop = async (name) => {
    try {
      await postJson('/api/devserver', { action: 'stop', projectId, name });
      setServers(prev => prev.filter(s => s.name !== name));
    } catch (err) {
      noticeRef.current?.(`Cannot stop the app: ${err.message}`, '31');
    }
  };

  const showLogs = async (name) => {
    try {
      const res = await postJson('/api/devserver', { action: 'logs', projectId, name, logLines: 80 });
      noticeRef.current?.(`── ${name} logs ──\n${res.server.logs || '(no output)'}`.replace(/\n/g, '\r\n'), '36');
    } catch (err) {
      noticeRef.current?.(err.message, '31');
    }
  };

  const live = servers.filter(s => s.status !== 'stopped');

  return (
    <>
      {live.map(s => (
        <span key={s.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {s.status === 'running' ? (
            <a
              className="ui-btn ui-btn--sm ui-btn--success"
              href={s.url}
              target="_blank"
              rel="noopener noreferrer"
              title={`${s.framework || 'App'} “${s.name}” is running — open in a new tab`}
            >
              <ExternalLink size={12} /> {live.length > 1 ? `${s.name} · ` : ''}localhost:{s.port}
            </a>
          ) : s.status === 'crashed' ? (
            <span className="ui-badge ui-badge--error" title={s.error}><AlertCircle size={10} /> {s.name} crashed</span>
          ) : (
            <span className="ui-badge ui-badge--accent"><Loader2 size={10} className="spin" /> {s.phase === 'starting' ? 'Starting' : s.phase || 'Preparing'}…</span>
          )}
          <button type="button" className="ui-icon-btn ui-icon-btn--sm" onClick={() => showLogs(s.name)} title="Show the app's console output" aria-label="Show app logs"><ScrollText size={12} /></button>
          <button type="button" className="ui-icon-btn ui-icon-btn--sm" onClick={() => stop(s.name)} title="Stop the app" aria-label="Stop app"><Square size={11} fill="currentColor" /></button>
        </span>
      ))}
      <button
        type="button"
        onClick={start}
        disabled={starting}
        className="ui-btn ui-btn--ghost ui-btn--sm"
        title={live.length ? 'Restart the app with the latest code' : 'Run the web app on localhost (Next.js, Vite, Express, Flask…)'}
      >
        {starting ? <Loader2 size={12} className="spin" /> : <Rocket size={12} />} {live.length ? 'Restart app' : 'Run app'}
      </button>
    </>
  );
}
