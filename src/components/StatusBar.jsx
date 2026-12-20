'use client';
import React from 'react';
import { GitBranch, CircleAlert, TriangleAlert, CircleCheck, Wifi, WifiOff } from 'lucide-react';

const LANG_DISPLAY = {
  javascript: 'JavaScript', typescript: 'TypeScript', html: 'HTML', css: 'CSS', json: 'JSON',
  markdown: 'Markdown', python: 'Python', sql: 'SQL', yaml: 'YAML', plaintext: 'Plain Text', shell: 'Shell',
  cpp: 'C++', c: 'C', java: 'Java', go: 'Go', rust: 'Rust', xml: 'XML'
};

export default function StatusBar({ cursorPos, language, errorCount, warningCount, isDemoMode }) {
  const hasProblems = errorCount > 0 || warningCount > 0;
  return (
    <footer className="ide-statusbar">
      <div className="ide-status-group">
        <span className="ide-status-item"><GitBranch size={12} /> main</span>
        {hasProblems ? (
          <span className="ide-status-item" title="Problems in the active file">
            <CircleAlert size={12} color="var(--error)" /> {errorCount}
            <TriangleAlert size={12} color="var(--warning)" style={{ marginLeft: 4 }} /> {warningCount}
          </span>
        ) : (
          <span className="ide-status-item"><CircleCheck size={12} color="var(--success)" /> No problems</span>
        )}
      </div>

      <div className="ide-status-group">
        <span className="ide-status-item">Ln {cursorPos.line}, Col {cursorPos.column}</span>
        <span className="ide-status-item">Spaces: 2</span>
        <span className="ide-status-item">UTF-8</span>
        <span className="ide-status-item">LF</span>
        <span className="ide-status-item" style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{LANG_DISPLAY[language] || language || 'Plain Text'}</span>
        <span className="ide-status-item" style={{ color: isDemoMode ? 'var(--warning)' : 'var(--success)' }}>
          {isDemoMode ? <WifiOff size={12} /> : <Wifi size={12} />}
          {isDemoMode ? 'Demo' : 'Synced'}
        </span>
      </div>
    </footer>
  );
}
