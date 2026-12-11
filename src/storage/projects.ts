/** Projects: IndexedDB + JSON export/import. API keys are never part of a project. */
import { defaultSelfUse } from '../defaults';
import { isValidTimeZone } from '../energy/load';
import type { SelfUseConfig } from '../types';
import type { ArrayConfig, ExtraPlane, Project, TmyHour } from '../types';
import type { TmyQuality } from '../weather/quality';
import { storeDelete, storeGet, storeGetAll, storePut } from './db';

/** The TMY saved with a project. The multi-year source is not duplicated here:
 *  `sourceKey` points to it in the weather cache when it was downloaded. */
export interface StoredWeather {
  tmy: TmyHour[];
  origin: string;
  warnings: string[];
  builtAtIso: string;
  quality: TmyQuality | null;
  latDeg: number;
  lonDeg: number;
  yearsUsed: number[];
  timeShiftH: number;
  sourceKey?: string;
}

export interface StoredProject {
  key: string;
  updatedAtIso: string;
  project: Project;
  /** Absent when saved without weather, or by an older version. */
  weather?: StoredWeather;
}

/** Autosave records live in the projects store under this prefix, hidden from the list. */
const DRAFT_PREFIX = '~draft-';

export interface Draft {
  project: Project;
  /** Saved project the draft belongs to. */
  savedId?: string;
  weather: StoredWeather | null;
}

export async function saveDraftProject(project: Project, savedId?: string): Promise<void> {
  await storePut('projects', { key: `${DRAFT_PREFIX}project`, updatedAtIso: new Date().toISOString(), project, savedId });
}

/** Kept apart from the project: it is large and changes rarely. */
export async function saveDraftWeather(weather: StoredWeather | null): Promise<void> {
  await storePut('projects', { key: `${DRAFT_PREFIX}weather`, updatedAtIso: new Date().toISOString(), weather });
}

export async function loadDraft(): Promise<Draft | null> {
  const p = await storeGet<{ project: Project; savedId?: string }>('projects', `${DRAFT_PREFIX}project`);
  if (!p) return null;
  const w = await storeGet<{ weather: StoredWeather | null }>('projects', `${DRAFT_PREFIX}weather`);
  return {
    project: normalizeProject(p.project),
    ...(p.savedId ? { savedId: p.savedId } : {}),
    weather: w?.weather && w.weather.tmy.length === 8760 ? w.weather : null,
  };
}

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `p${Date.now()}-${Math.floor(Math.random() * 1e9)}`;

export async function saveProject(project: Project, id?: string, weather?: StoredWeather | null): Promise<string> {
  const key = id ?? newId();
  await storePut('projects', { key, updatedAtIso: new Date().toISOString(), project, ...(weather ? { weather } : {}) });
  return key;
}

export async function loadProject(id: string): Promise<StoredProject | null> {
  const rec = await storeGet<StoredProject>('projects', id);
  return rec ? { ...rec, project: normalizeProject(rec.project) } : null;
}

export async function listProjects(): Promise<StoredProject[]> {
  const all = await storeGetAll<StoredProject>('projects');
  return all.filter((p) => !p.key.startsWith(DRAFT_PREFIX)).sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
}

export async function deleteProject(id: string): Promise<void> {
  await storeDelete('projects', id);
}

const HOUR_FIELDS = ['ghi', 'dni', 'dhi', 'tempC', 'dewPointC', 'windSpeed'] as const;

/** Project file; the TMY, when given, is included as compact hourly rows. */
export function exportProjectJson(project: Project, weather?: StoredWeather | null): string {
  const text = JSON.stringify(project, null, 2);
  if (!weather) return text;
  const { tmy, ...meta } = weather;
  const rows = tmy.map((h) => HOUR_FIELDS.map((k) => Math.round(h[k] * 1000) / 1000));
  return `${text.slice(0, -2)},\n  "weather": ${JSON.stringify({ ...meta, fields: HOUR_FIELDS, rows })}\n}`;
}

/** TMY of a project file; null when it has none. Throws when it is damaged. */
export function importProjectWeather(text: string): StoredWeather | null {
  const raw = (JSON.parse(text) as { weather?: Record<string, unknown> }).weather;
  if (!raw) return null;
  const bad = (what: string) => new Error(`The TMY in this project file is damaged (${what}).`);
  const fields = raw.fields as string[] | undefined;
  const rows = raw.rows as number[][] | undefined;
  if (!Array.isArray(rows) || rows.length !== 8760 || !Array.isArray(fields)) throw bad('expected 8760 hours');
  const col = HOUR_FIELDS.map((k) => fields.indexOf(k));
  if (col.includes(-1)) throw bad('missing column');
  const tmy = rows.map((r, i) => {
    const v = col.map((c) => r?.[c]);
    if (!v.every((x) => typeof x === 'number' && Number.isFinite(x))) throw bad(`hour ${i + 1}`);
    const [ghi, dni, dhi, tempC, dewPointC, windSpeed] = v as number[];
    return { ghi: ghi!, dni: dni!, dhi: dhi!, tempC: tempC!, dewPointC: dewPointC!, windSpeed: windSpeed! };
  });
  const num = (x: unknown, name: string): number => {
    if (typeof x !== 'number' || !Number.isFinite(x)) throw bad(name);
    return x;
  };
  const latDeg = num(raw.latDeg, 'latitude');
  const lonDeg = num(raw.lonDeg, 'longitude');
  const timeShiftH = typeof raw.timeShiftH === 'number' && Number.isFinite(raw.timeShiftH) ? raw.timeShiftH : 0;
  const q = raw.quality as TmyQuality | null | undefined;
  const usable = !!q && Array.isArray(q.months) && q.months.length === 12 && Array.isArray(q.warnings) && Array.isArray(q.monthly?.tmyGhi);
  return {
    tmy,
    latDeg,
    lonDeg,
    timeShiftH,
    origin: typeof raw.origin === 'string' ? raw.origin : 'Project file',
    warnings: Array.isArray(raw.warnings) ? raw.warnings.filter((w): w is string => typeof w === 'string') : [],
    builtAtIso: typeof raw.builtAtIso === 'string' && Number.isFinite(Date.parse(raw.builtAtIso)) ? raw.builtAtIso : new Date().toISOString(),
    quality: usable ? q : null,
    yearsUsed: Array.isArray(raw.yearsUsed) ? raw.yearsUsed.filter((y): y is number => typeof y === 'number') : [],
    ...(typeof raw.sourceKey === 'string' ? { sourceKey: raw.sourceKey } : {}),
  };
}

/** Complete a project saved by an older version (unknown IAM models fall back to Fresnel). */
export function normalizeProject(p: Project): Project {
  const d = defaultSelfUse();
  const u: Partial<SelfUseConfig> = p.selfUse ?? {};
  const loadOk = Array.isArray(u.loadUtcW) && u.loadUtcW.length === 8760 && u.loadUtcW.every((w) => Number.isFinite(w) && w >= 0);
  const selfUse: SelfUseConfig = {
    ...d,
    ...u,
    timeZone: isValidTimeZone(u.timeZone) ? u.timeZone : d.timeZone,
    battery: { ...d.battery, ...u.battery },
    economics: { ...d.economics, ...u.economics },
  };
  if (!loadOk) {
    delete selfUse.loadUtcW;
    delete selfUse.loadFileName;
    if (selfUse.profile === 'file') selfUse.profile = d.profile;
  }
  // Drop the removed ASHRAE-only factors; map unknown IAM models (e.g. 'ashrae'
  // from old project files) to Fresnel.
  const { iamBeamB0: _b0, iamDiffuse: _d, iamAlbedo: _a, iamModel, extraPlanes, ...array } = p.array as Omit<ArrayConfig, 'iamModel' | 'extraPlanes'> & {
    iamModel?: string; iamBeamB0?: unknown; iamDiffuse?: unknown; iamAlbedo?: unknown; extraPlanes?: ExtraPlane[];
  };
  return {
    ...p,
    selfUse,
    array: {
      ...array,
      iamModel: iamModel === 'fresnelGlass' || iamModel === 'fresnelAr' ? iamModel : 'fresnelGlass',
      extraPlanes: extraPlanes ?? [],
    },
  };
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
  const { version, name, site, array, module: mod, inverter, layout, iscSafetyFactor, overloadLossThresholdPct, tmyMethod, tmyWeights, selfUse } = p;
  return normalizeProject({
    version: 1,
    name: name ?? 'Imported project',
    site,
    array,
    module: mod,
    inverter,
    layout,
    iscSafetyFactor: iscSafetyFactor ?? 1,
    overloadLossThresholdPct: overloadLossThresholdPct ?? 3,
    ...(tmyMethod ? { tmyMethod } : {}),
    ...(tmyWeights ? { tmyWeights } : {}),
    ...(selfUse ? { selfUse } : {}),
  } as Project);
}
