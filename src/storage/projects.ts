/** Projects (PLAN §2): IndexedDB + JSON export/import. API keys are never part of a project. */
import type { Project } from '../types';
import { storeDelete, storeGet, storeGetAll, storePut } from './db';

export interface StoredProject {
  key: string;
  updatedAtIso: string;
  project: Project;
}

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `p${Date.now()}-${Math.floor(Math.random() * 1e9)}`;

export async function saveProject(project: Project, id?: string): Promise<string> {
  const key = id ?? newId();
  await storePut('projects', { key, updatedAtIso: new Date().toISOString(), project });
  return key;
}

export async function loadProject(id: string): Promise<StoredProject | null> {
  return (await storeGet<StoredProject>('projects', id)) ?? null;
}

export async function listProjects(): Promise<StoredProject[]> {
  const all = await storeGetAll<StoredProject>('projects');
  return all.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
}

export async function deleteProject(id: string): Promise<void> {
  await storeDelete('projects', id);
}

export function exportProjectJson(project: Project): string {
  return JSON.stringify(project, null, 2);
}

export function importProjectJson(text: string): Project {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new Error('Project file is not valid JSON.');
  }
  const p = obj as Partial<Project>;
  if (!p || p.version !== 1 || !p.site || !p.array || !p.module || !p.inverter || !p.layout)
    throw new Error('Not a pv-sim project file (expected version 1 with site, array, module, inverter and layout).');
  // Strip anything unexpected that could carry secrets.
  const { version, name, site, array, module: mod, inverter, layout, iscSafetyFactor, overloadLossThresholdPct } = p;
  return {
    version: 1,
    name: name ?? 'Imported project',
    site,
    array,
    module: mod,
    inverter,
    layout,
    iscSafetyFactor: iscSafetyFactor ?? 1,
    overloadLossThresholdPct: overloadLossThresholdPct ?? 3,
  } as Project;
}
