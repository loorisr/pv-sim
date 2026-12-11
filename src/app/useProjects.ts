/** Saved projects, project files and autosave. */
import { useEffect, useRef, useState } from 'react';
import type { Project } from '../types';
import { defaultProject } from '../defaults';
import {
  deleteProject, exportProjectJson, importProjectJson, importProjectWeather, listProjects, loadDraft, loadProject,
  saveDraftProject, saveDraftWeather, saveProject,
} from '../storage/projects';
import type { StoredProject } from '../storage/projects';
import { downloadText } from '../ui/download';
import { withoutSource } from './useWeather';
import type { WeatherHook } from './useWeather';

export function useProjects({ project, setProject, weatherHook, setProjectMessage, onNew }: {
  project: Project;
  setProject: (p: Project) => void;
  weatherHook: WeatherHook;
  setProjectMessage: (m: string | null) => void;
  /** A new project was started: drop what was computed for the previous one. */
  onNew: () => void;
}) {
  const { weather, siteMismatch, storableWeather, restore, clear } = weatherHook;
  /** Autosave starts only once the previous draft has been restored. */
  const [hydrated, setHydrated] = useState(false);
  const [savedProjects, setSavedProjects] = useState<StoredProject[]>([]);
  const [selectedSavedId, setSelectedSavedId] = useState<string>('');

  const currentSavedId = useRef<string | undefined>(undefined);

  useEffect(() => {
    void listProjects().then(setSavedProjects).catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const d = await loadDraft();
        if (cancelled || !d) return;
        setProject(d.project);
        currentSavedId.current = d.savedId;
        setSelectedSavedId(d.savedId ?? '');
        if (d.weather) await restore(d.weather);
      } catch {
        setProjectMessage('The previous session could not be restored.');
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const autosaveFailed = (e: unknown) => setProjectMessage(`Autosave failed: ${e instanceof Error ? e.message : String(e)}`);

  useEffect(() => {
    if (!hydrated) return;
    const save = () => void saveDraftProject(project, currentSavedId.current).catch(autosaveFailed);
    const id = setTimeout(save, 400);
    // Leaving the page before the delay: write at once.
    window.addEventListener('pagehide', save);
    return () => {
      clearTimeout(id);
      window.removeEventListener('pagehide', save);
    };
  }, [hydrated, project, selectedSavedId]);

  useEffect(() => {
    if (!hydrated) return;
    void saveDraftWeather(weather ? withoutSource(weather) : null).catch(autosaveFailed);
  }, [hydrated, weather]);

  const refreshSaved = async () => setSavedProjects(await listProjects());

  const handleNewProject = () => {
    if (!window.confirm('Start a new project? Unsaved changes to the current one are lost.')) return;
    setProject(defaultProject());
    currentSavedId.current = undefined;
    setSelectedSavedId('');
    clear();
    onNew();
    setProjectMessage(null);
  };

  const handleSaveProject = async () => {
    try {
      const stored = storableWeather();
      const id = await saveProject(project, currentSavedId.current, stored);
      currentSavedId.current = id;
      setSelectedSavedId(id);
      await refreshSaved();
      setProjectMessage(`Saved “${project.name}” ${stored ? 'with its TMY' : siteMismatch ? 'without a TMY (the loaded weather is for another site)' : 'without a TMY (none loaded)'} in this browser.`);
    } catch (e) {
      setProjectMessage(`Save failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleLoadSaved = async (id: string) => {
    setSelectedSavedId(id);
    if (!id) return;
    const rec = await loadProject(id);
    if (rec) {
      setProject(rec.project);
      currentSavedId.current = id;
      const w = rec.weather;
      if (w && w.tmy.length === 8760) await restore(w);
      setProjectMessage(`Loaded “${rec.project.name}”${w ? ' with its TMY' : ' (saved without a TMY)'}.`);
    }
  };

  const handleDeleteSaved = async () => {
    if (!selectedSavedId) return;
    await deleteProject(selectedSavedId);
    if (currentSavedId.current === selectedSavedId) currentSavedId.current = undefined;
    setSelectedSavedId('');
    await refreshSaved();
    setProjectMessage('Deleted saved project.');
  };

  const handleExportProject = () =>
    downloadText(`${project.name.replace(/[^\w-]+/g, '_') || 'pv-sim-project'}.json`, exportProjectJson(project, storableWeather()), 'application/json');

  const handleImportProject = async (file: File) => {
    try {
      const text = await file.text();
      const rawIam = (JSON.parse(text) as { array?: { iamModel?: unknown } }).array?.iamModel;
      const imported = importProjectJson(text);
      const w = importProjectWeather(text);
      setProject(imported);
      currentSavedId.current = undefined;
      setSelectedSavedId('');
      if (w) await restore(w);
      let message = `Imported “${imported.name}”${w ? ' with its TMY' : ' (the file has no TMY)'}.`;
      if (rawIam !== 'fresnelGlass' && rawIam !== 'fresnelAr')
        message += ' Optical model migrated to Fresnel (replaces the removed ASHRAE model); results may differ slightly from the original file.';
      setProjectMessage(message);
    } catch (e) {
      setProjectMessage(`Import failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return {
    savedProjects, selectedSavedId, handleNewProject, handleSaveProject, handleLoadSaved, handleDeleteSaved, handleExportProject,
    handleImportProject,
  };
}

export type ProjectsHook = ReturnType<typeof useProjects>;
