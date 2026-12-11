import { describe, expect, it } from 'vitest';
import { defaultProject } from '../src/defaults';
import { exportProjectJson, importProjectJson, saveProject, loadProject, listProjects, deleteProject } from '../src/storage/projects';
import { setApiKey, getApiKey, clearApiKey } from '../src/storage/apiKey';
import { clearMemoryStoresForTests } from '../src/storage/db';

describe('project storage (in-memory fallback)', () => {
  it('round-trips save/load/list/delete', async () => {
    clearMemoryStoresForTests();
    const p = defaultProject();
    p.name = 'Roundtrip';
    const id = await saveProject(p);
    const loaded = await loadProject(id);
    expect(loaded?.project.name).toBe('Roundtrip');
    expect((await listProjects()).map((x) => x.key)).toContain(id);
    await deleteProject(id);
    expect(await loadProject(id)).toBeNull();
  });

  it('JSON export/import round-trips and never contains an API key', async () => {
    const p = defaultProject();
    setApiKey('SUPERSECRETKEY', false);
    const text = exportProjectJson(p);
    expect(text).not.toContain('SUPERSECRETKEY');
    const imported = importProjectJson(text);
    expect(imported.module.iscA).toBe(p.module.iscA);
    expect(imported.site.latDeg).toBe(p.site.latDeg);
    clearApiKey();
  });

  it('import rejects non-project JSON', () => {
    expect(() => importProjectJson('{"hello":1}')).toThrow(/pv-sim project/);
    expect(() => importProjectJson('not json')).toThrow(/JSON/);
  });
});

describe('api key storage', () => {
  it('memory-only by default, clearable', () => {
    setApiKey('abc123', false);
    expect(getApiKey()).toBe('abc123');
    clearApiKey();
    expect(getApiKey()).toBeNull();
  });
});
