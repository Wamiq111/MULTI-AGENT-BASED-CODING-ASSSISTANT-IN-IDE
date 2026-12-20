'use client';
import React from 'react';
import { Files, Search, Settings, Activity, FolderOpen, Database } from 'lucide-react';

const items = [
  { id: 'explorer', icon: Files, title: 'Explorer' },
  { id: 'search', icon: Search, title: 'Search' },
  { id: 'database', icon: Database, title: 'Database' },
  { id: 'projects', icon: FolderOpen, title: 'Projects' },
  { id: 'progress', icon: Activity, title: 'Activity & progress' },
];

export default function ActivityBar({ activeView, setActiveView }) {
  return (
    <nav className="ide-activitybar" aria-label="Primary">
      <div className="ide-activity-group">
        {items.map(({ id, icon: Icon, title }) => {
          const isActive = activeView === id;
          return (
            <button
              key={id}
              type="button"
              className={`ide-activity-item${isActive ? ' is-active' : ''}`}
              onClick={() => setActiveView(isActive ? null : id)}
              title={title}
              aria-label={title}
              aria-pressed={isActive}
            >
              <Icon size={18} strokeWidth={1.75} />
            </button>
          );
        })}
      </div>

      <div className="ide-activity-group">
        <button
          type="button"
          className="ide-activity-item"
          onClick={() => window.dispatchEvent(new Event('open_settings'))}
          title="Settings"
          aria-label="Settings"
        >
          <Settings size={18} strokeWidth={1.75} />
        </button>
      </div>
    </nav>
  );
}
