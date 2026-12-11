/** Page header: brand, project bar, theme switch, steps. */
import { useEffect, useRef, useState } from 'react';
import type { ProjectsHook } from '../app/useProjects';
import { SCREENS } from '../app/screens';
import type { Screen, StepStatus } from '../app/screens';

export function Header({ projectName, onProjectName, projects, screen, status, goTo, projectMessage, onDismiss }: {
  projectName: string;
  onProjectName: (name: string) => void;
  projects: ProjectsHook;
  screen: Screen;
  status: Record<Screen, StepStatus>;
  goTo: (s: Screen) => void;
  projectMessage: string | null;
  onDismiss: () => void;
}) {
  const { savedProjects, selectedSavedId, handleNewProject, handleSaveProject, handleLoadSaved, handleDeleteSaved, handleExportProject, handleImportProject } = projects;
  const menuRef = useRef<HTMLDetailsElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('pv-sim-theme', theme);
    } catch {
      /* private mode: theme just won't persist */
    }
  }, [theme]);

  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      const m = menuRef.current;
      if (m?.open && (e instanceof KeyboardEvent ? e.key === 'Escape' : !m.contains(e.target as Node))) m.open = false;
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);

  return (
    <header className="site-header no-print">
      <div className="brand-row">
        <div className="brand">
          <span className="logo" aria-hidden="true">
            <svg viewBox="0 0 32 32">
              <circle cx="16" cy="12" r="5" fill="white" />
              <g stroke="white" strokeWidth="2" strokeLinecap="round">
                <line x1="16" y1="2.5" x2="16" y2="5" />
                <line x1="7.5" y1="12" x2="10" y2="12" />
                <line x1="24.5" y1="12" x2="22" y2="12" />
                <line x1="10" y1="6" x2="11.8" y2="7.8" />
                <line x1="22" y1="6" x2="20.2" y2="7.8" />
              </g>
              <rect x="7" y="21" width="18" height="3" rx="1.5" fill="white" opacity="0.95" />
              <rect x="9.5" y="25.5" width="13" height="2.4" rx="1.2" fill="white" opacity="0.6" />
            </svg>
          </span>
          <span>
            <h1>pv-sim</h1>
            <span className="tag">Grid-connected PV sizing, pre-design estimates</span>
          </span>
        </div>
        <div className="projectbar">
          <input type="text" aria-label="Project name" value={projectName} onChange={(e) => onProjectName(e.target.value)} />
          <button type="button" onClick={() => void handleSaveProject()}>Save</button>
          <details className="menu" ref={menuRef}>
            <summary>Projects</summary>
            <div className="menu-body">
              <select value={selectedSavedId} onChange={(e) => void handleLoadSaved(e.target.value)} aria-label="Saved projects">
                <option value="">Open a saved project…</option>
                {savedProjects.map((sp) => (
                  <option key={sp.key} value={sp.key}>{sp.project.name}</option>
                ))}
              </select>
              <button type="button" onClick={handleNewProject}>New project</button>
              <button type="button" disabled={!selectedSavedId} onClick={() => void handleDeleteSaved()}>Delete this saved project</button>
              <button type="button" onClick={handleExportProject}>Export as JSON</button>
              <button type="button" onClick={() => importRef.current?.click()}>Import JSON…</button>
            </div>
          </details>
          <input
            ref={importRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportProject(f);
              e.target.value = '';
            }}
          />
        </div>
        <button
          type="button"
          className="theme-toggle"
          onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
        >
          {theme === 'light' ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4.2" />
              <line x1="12" y1="2.5" x2="12" y2="5" />
              <line x1="12" y1="19" x2="12" y2="21.5" />
              <line x1="2.5" y1="12" x2="5" y2="12" />
              <line x1="19" y1="12" x2="21.5" y2="12" />
              <line x1="5" y1="5" x2="6.8" y2="6.8" />
              <line x1="17.2" y1="17.2" x2="19" y2="19" />
              <line x1="5" y1="19" x2="6.8" y2="17.2" />
              <line x1="17.2" y1="6.8" x2="19" y2="5" />
            </svg>
          )}
        </button>
      </div>
      <nav className="steps" aria-label="Screens">
        {SCREENS.map((s, i) => (
          <button key={s.id} type="button" className={screen === s.id ? 'step active' : 'step'} aria-current={screen === s.id ? 'step' : undefined} onClick={() => goTo(s.id)}>
            <span className={`dot ${status[s.id]}`} aria-hidden="true">{status[s.id] === 'done' ? '✓' : status[s.id] === 'bad' ? '!' : i + 1}</span>
            {s.label}
            {status[s.id] === 'bad' ? <span className="sr-only"> (needs attention)</span> : null}
          </button>
        ))}
      </nav>
      {projectMessage ? <div className="notice slim" role="status">{projectMessage}<button type="button" className="close" aria-label="Dismiss" onClick={() => onDismiss()}>×</button></div> : null}
    </header>
  );
}
