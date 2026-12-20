'use client';
import React, { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { postJson } from '../utils/clientAuth';

/**
 * A real terminal in the browser.
 *
 * pty mode  (cloud sandbox): keystrokes are streamed straight to bash — programs can read
 *           input, Ctrl+C works, colours/cursor movement work.
 * line mode (local fallback): the component provides line editing and history; Enter sends
 *           the line, which is either a new command or input for the running program.
 *           Ctrl+C stops the program, Ctrl+D closes its input.
 *
 * Imperative API (ref): run(command), interrupt(), clear(), restart(), writeNotice(text, color),
 *                       focus(), getText()
 * Callbacks: onFilesChanged(map), onCommandDone({ command, exitCode, output }),
 *            onStatus({ state, runtime, mode, busy })
 */
// Built from char codes so the source contains no literal control characters
const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
const EXIT_RE = new RegExp(`${ESC}\\]777;exit;(\\d+)${BEL}`, 'g');
const ANSI_RE = new RegExp(`${ESC}(?:\\[[0-9;?]*[ -/]*[@-~]|\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)|[@-_])`, 'g');
const CMD_RE = new RegExp(`${ESC}\\]777;cmd;([^${BEL}]*)${BEL}`, 'g');
const OSC_START = `${ESC}]777;`;
const stripAnsi = (s) => s.replace(ANSI_RE, '').replace(/\r(?!\n)/g, '');

const readTheme = () => {
  const css = getComputedStyle(document.documentElement);
  const v = (n, d) => (css.getPropertyValue(n).trim() || d);
  const light = document.documentElement.getAttribute('data-theme') === 'light';
  return {
    background: v('--bg-primary', light ? '#ffffff' : '#0b0d12'),
    foreground: v('--text-primary', light ? '#161a22' : '#e7e9ee'),
    cursor: v('--color-primary', '#7c6cf6'),
    cursorAccent: v('--bg-primary', '#0b0d12'),
    selectionBackground: 'rgba(124,108,246,0.35)',
    black: light ? '#161a22' : '#2f3542',
    red: light ? '#c92a45' : '#f0556e',
    green: light ? '#15803d' : '#4ade80',
    yellow: light ? '#a16207' : '#f2b45a',
    blue: light ? '#1d4ed8' : '#6ea8fe',
    magenta: light ? '#6d28d9' : '#b4a9ff',
    cyan: light ? '#0e7490' : '#67d4f0',
    white: light ? '#4d5565' : '#d5d9e0',
    brightBlack: light ? '#6b7280' : '#6c7484',
    brightRed: '#ff7a8f', brightGreen: light ? '#16a34a' : '#7ee2a0', brightYellow: light ? '#b45309' : '#ffd08a',
    brightBlue: light ? '#2563eb' : '#9cc4ff', brightMagenta: light ? '#7c3aed' : '#cfc7ff',
    brightCyan: light ? '#0891b2' : '#9ae6fa', brightWhite: light ? '#111827' : '#ffffff'
  };
};

const InteractiveTerminal = forwardRef(function InteractiveTerminal(
  { projectId, getFiles, onFilesChanged, onCommandDone, onStatus, visible = true },
  ref
) {
  const hostRef = useRef(null);
  const api = useRef(null);
  const callbacks = useRef({});
  callbacks.current = { getFiles, onFilesChanged, onCommandDone, onStatus };
  const [generation, setGeneration] = useState(0); // bump to restart the session

  useImperativeHandle(ref, () => ({
    run: (cmd, label) => api.current?.run(cmd, label),
    interrupt: () => api.current?.interrupt(),
    clear: () => api.current?.clear(),
    restart: () => setGeneration(g => g + 1),
    writeNotice: (t, c) => api.current?.writeNotice(t, c),
    focus: () => api.current?.focus(),
    getText: () => api.current?.getText() || ''
  }), []);

  useEffect(() => {
    let disposed = false;
    let teardown = null;

    // xterm touches `self`/`window` at import time, so it is loaded in the browser only
    const setup = (XTerm, FitAddon) => {
    // Requests are deliberately not aborted on unmount: aborting a pending fetch surfaces as a
    // runtime AbortError in the dev overlay. Late responses are ignored via `disposed`, and
    // session_kill ends the pending long-poll on the server.
    const term = new XTerm({
      cursorBlink: true,
      convertEol: false,
      fontFamily: "'JetBrains Mono', 'Cascadia Mono', Consolas, monospace",
      fontSize: 12.5,
      lineHeight: 1.25,
      scrollback: 5000,
      theme: readTheme()
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current);
    const safeFit = () => {
      if (!hostRef.current || hostRef.current.clientHeight < 20 || hostRef.current.clientWidth < 40) return;
      try { fit.fit(); } catch { /* not visible yet */ }
    };
    safeFit();
    // Re-measure once the web font has loaded, otherwise the column count can be off by one
    document.fonts?.ready.then(() => {
      if (disposed) return;
      term.options.fontFamily = "'JetBrains Mono', 'Cascadia Mono', Consolas, 'Courier New', monospace";
      safeFit();
    });

    const state = {
      id: null, mode: null, runtime: null, ready: false, busy: false,
      line: '', cursorSaved: 0, history: [], histIdx: -1,
      pending: [], command: '', label: '', output: '', carry: '', typed: false, inputQueue: '', flushTimer: null, sending: Promise.resolve()
    };
    const emitStatus = (s) => callbacks.current.onStatus?.({ state: s, runtime: state.runtime, mode: state.mode, busy: state.busy });
    const writeNotice = (text, color = '2') => term.write(`\r\n\u001b[${color}m${text}\u001b[0m\r\n`);
    const call = (action, body = {}) => postJson('/api/terminal', { action, id: state.id, projectId, ...body });
    // Serialise input requests so keystrokes arrive in order
    const send = (action, body) => {
      state.sending = state.sending.then(() => call(action, body)).catch((err) => {
        if (!disposed) writeNotice(`terminal: ${err.message}`, '31');
      });
      return state.sending;
    };

    const setBusy = (b) => {
      if (state.busy === b) return;
      state.busy = b;
      emitStatus(state.ready ? 'ready' : 'connecting');
    };

    const pullFiles = async () => {
      try {
        const res = await call('session_pull');
        if (res.modifiedFiles && Object.keys(res.modifiedFiles).length) callbacks.current.onFilesChanged?.(res.modifiedFiles);
      } catch { /* session ended */ }
    };

    const handleOutput = (chunk) => {
      if (!chunk) return;
      // A marker can be split across two reads: hold back an unterminated one
      let data = state.carry + chunk;
      state.carry = '';
      const open = data.lastIndexOf(OSC_START);
      if (open >= 0 && data.indexOf(BEL, open) < 0) {
        state.carry = data.slice(open);
        data = data.slice(0, open);
        if (!data) return;
      }
      // The shell reports which command it just ran (covers typed commands and history recall)
      CMD_RE.lastIndex = 0;
      let reported;
      while ((reported = CMD_RE.exec(data)) !== null) {
        if (state.busy && !state.command) state.command = reported[1].trim();
      }
      data = data.replace(CMD_RE, '');
      let last = 0;
      let match;
      EXIT_RE.lastIndex = 0;
      while ((match = EXIT_RE.exec(data)) !== null) {
        state.output += data.slice(last, match.index);
        last = match.index + match[0].length;
        const exitCode = Number(match[1]);
        if (state.busy) {
          const finished = { command: state.label || state.command, exitCode, output: stripAnsi(state.output).trim().slice(-8000) };
          setBusy(false);
          pullFiles();
          if (finished.command) callbacks.current.onCommandDone?.(finished);
        }
        state.command = '';
        state.label = '';
        state.output = '';
        if (state.mode === 'line') {
          const color = exitCode === 0 ? '38;5;141' : '31';
          term.write(`\u001b[${color}m➜\u001b[0m `);
          state.line = '';
        }
      }
      state.output = (state.output + data.slice(last)).slice(-20000);
      term.write(data);
    };

    const syncFiles = async () => {
      const files = callbacks.current.getFiles?.();
      if (files) await call('session_sync', { files });
    };

    const submitCommand = async (command, label = '') => {
      state.command = command;
      state.label = label;
      state.output = '';
      setBusy(true);
      try { await syncFiles(); } catch (err) { writeNotice(`Could not sync files: ${err.message}`, '33'); }
    };

    const run = async (command, label = '') => {
      if (!command) return;
      if (!state.ready) { state.pending.push([command, label]); return; }
      if (state.busy) {
        // A program is still running: stop it before starting the new one
        await send('session_interrupt');
        await new Promise(r => setTimeout(r, 350));
        setBusy(false);
      }
      await submitCommand(command, label);
      state.typed = false;
      if (state.mode === 'line') {
        term.write(`${command}\r\n`);
        await send('session_write', { data: command });
      } else {
        // Ctrl+U clears anything half-typed at the prompt
        await send('session_write', { data: `\u0015${command}\r` });
      }
      term.focus();
    };

    const interrupt = () => {
      if (state.mode === 'line' && !state.busy) {
        term.write('^C\r\n\u001b[38;5;141m➜\u001b[0m ');
        state.line = '';
        return;
      }
      send('session_interrupt');
    };

    /* ── Keyboard input ─────────────────────────────────────────────── */
    // Copy selection with Ctrl+C / Ctrl+Shift+C; paste with Ctrl+V
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true;
      const key = e.key.toLowerCase();
      if (e.ctrlKey && key === 'c' && (e.shiftKey || term.hasSelection())) {
        navigator.clipboard?.writeText(term.getSelection()).catch(() => {});
        term.clearSelection();
        e.preventDefault();
        return false;
      }
      if (e.ctrlKey && key === 'v') return false; // let the browser paste
      return true;
    });

    const replaceLine = (next) => {
      if (state.line.length) term.write('\b \b'.repeat(state.line.length));
      state.line = next;
      term.write(next);
    };

    const handleLineInput = (data) => {
      if (data === '\u0003') return interrupt();
      if (data === '\u0004') { if (state.busy) send('session_eof'); return; }
      if (data === '\u000c') { term.clear(); return; }
      if (data === '\u001b[A' || data === '\u001b[B') {
        if (state.busy || !state.history.length) return;
        state.histIdx = data === '\u001b[A'
          ? Math.min(state.histIdx + 1, state.history.length - 1)
          : Math.max(state.histIdx - 1, -1);
        replaceLine(state.histIdx < 0 ? '' : state.history[state.history.length - 1 - state.histIdx]);
        return;
      }
      if (data.startsWith('\u001b')) return; // other escape sequences are ignored in line mode

      for (const ch of data.replace(/\r\n/g, '\r').replace(/\n/g, '\r')) {
        if (ch === '\r') {
          const line = state.line;
          state.line = '';
          state.histIdx = -1;
          term.write('\r\n');
          if (state.busy) {
            send('session_write', { data: line }); // input for the running program
          } else if (!line.trim()) {
            term.write('\u001b[38;5;141m➜\u001b[0m ');
          } else {
            state.history = [...state.history.filter(h => h !== line), line].slice(-100);
            submitCommand(line).then(() => send('session_write', { data: line }));
          }
        } else if (ch === '\u007f' || ch === '\b') {
          if (state.line.length) { state.line = state.line.slice(0, -1); term.write('\b \b'); }
        } else if (ch >= ' ' || ch === '\t') {
          state.line += ch;
          term.write(ch);
        }
      }
    };

    const flushPty = () => {
      state.flushTimer = null;
      const data = state.inputQueue;
      state.inputQueue = '';
      if (data) send('session_write', { data });
    };

    const handlePtyInput = (data) => {
      // Enter at an idle prompt after typing (or recalling history) = a new command
      if (!state.busy) {
        const enter = data.includes('\r');
        if (data === '\u0003') state.typed = false;
        else if (!enter || data.length > 1) state.typed = true;
        if (enter && state.typed) {
          state.typed = false;
          // sync editor files first so the command sees the latest code
          submitCommand('').then(() => { state.inputQueue += data; flushPty(); });
          return;
        }
      }
      state.inputQueue += data;
      if (!state.flushTimer) state.flushTimer = setTimeout(flushPty, 12);
    };

    const dataSub = term.onData((data) => {
      if (!state.ready) return;
      if (state.mode === 'pty') handlePtyInput(data);
      else handleLineInput(data);
    });

    const resizeSub = term.onResize(({ cols, rows }) => {
      if (state.ready && state.mode === 'pty') call('session_resize', { cols, rows }).catch(() => {});
    });
    const observer = new ResizeObserver(() => safeFit());
    observer.observe(hostRef.current);
    const themeObserver = new MutationObserver(() => { term.options.theme = readTheme(); });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    /* ── Session lifecycle ──────────────────────────────────────────── */
    const readLoop = async () => {
      let since = 0;
      let failures = 0;
      while (!disposed && state.id) {
        try {
          const res = await postJson('/api/terminal', { action: 'session_read', id: state.id, projectId, since });
          if (disposed) return;
          failures = 0;
          since = res.seq;
          handleOutput(res.data);
          if (res.exited) break;
        } catch (err) {
          if (disposed) return;
          if (err.code === 'NO_SESSION' || err.status === 401 || err.status === 403 || ++failures >= 5) {
            writeNotice(`${err.message} Press “Restart terminal” to reconnect.`, '33');
            break;
          }
          await new Promise(r => setTimeout(r, 1000 * failures));
        }
      }
      if (!disposed) { state.ready = false; setBusy(false); emitStatus('closed'); }
    };

    const start = async () => {
      emitStatus('connecting');
      term.write('\u001b[2mStarting terminal…\u001b[0m\r\n');
      try {
        const res = await postJson('/api/terminal', {
          action: 'session_start', projectId, files: callbacks.current.getFiles?.() || {}, cols: term.cols, rows: term.rows
        });
        if (disposed) { postJson('/api/terminal', { action: 'session_kill', id: res.id, projectId }).catch(() => {}); return; }
        state.id = res.id;
        state.mode = res.mode;
        state.runtime = res.runtime;
        term.reset();
        state.ready = true;
        emitStatus('ready');
        readLoop();
        if (state.pending.length) {
          const queued = state.pending.splice(0);
          setTimeout(() => queued.forEach(([c, l]) => run(c, l)), state.mode === 'pty' ? 900 : 150);
        }
      } catch (err) {
        if (disposed) return;
        writeNotice(`Could not start the terminal: ${err.message}`, '31');
        emitStatus('closed');
      }
    };

    api.current = {
      run,
      interrupt,
      clear: () => { term.clear(); term.focus(); },
      writeNotice,
      focus: () => term.focus(),
      getText: () => {
        const b = term.buffer.active;
        const lines = [];
        for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) || '');
        return lines.join('\n').trimEnd();
      }
    };

    const startTimer = setTimeout(start, 50);

    return () => {
      clearTimeout(startTimer);
      clearTimeout(state.flushTimer);
      observer.disconnect();
      themeObserver.disconnect();
      dataSub.dispose();
      resizeSub.dispose();
      if (state.id) postJson('/api/terminal', { action: 'session_kill', id: state.id, projectId }, { keepalive: true }).catch(() => {});
      api.current = null;
      term.dispose();
    };
    };

    Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')])
      .then(([xterm, fitAddon]) => {
        if (!disposed && hostRef.current) teardown = setup(xterm.Terminal, fitAddon.FitAddon);
      })
      .catch((err) => console.error('Could not load the terminal:', err));

    return () => {
      disposed = true;
      teardown?.();
    };
  }, [projectId, generation]);

  return (
    <div
      ref={hostRef}
      onClick={() => api.current?.focus()}
      style={{ width: '100%', height: '100%', display: visible ? 'block' : 'none', overflow: 'hidden' }}
      aria-label="Interactive terminal"
    />
  );
});

export default InteractiveTerminal;
