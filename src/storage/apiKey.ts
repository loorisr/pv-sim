/**
 * Open-Meteo API key handling (PLAN §7):
 * - kept in memory only, unless "remember" is ticked (off by default);
 * - then stored in localStorage — which is shared by every site served from
 *   the same `username.github.io` origin. The UI says so.
 * - never written to project exports or error messages.
 */
const LS_KEY = 'pv-sim-openmeteo-key';
let memoryKey: string | null = null;

export function getApiKey(): string | null {
  if (memoryKey) return memoryKey;
  try {
    return localStorage.getItem(LS_KEY);
  } catch {
    return null;
  }
}

export function setApiKey(key: string | null, remember: boolean): void {
  memoryKey = key && key.trim() ? key.trim() : null;
  try {
    if (remember && memoryKey) localStorage.setItem(LS_KEY, memoryKey);
    else localStorage.removeItem(LS_KEY);
  } catch {
    /* storage unavailable: memory only */
  }
}

export function clearApiKey(): void {
  setApiKey(null, false);
}

export function isRemembered(): boolean {
  try {
    return !!localStorage.getItem(LS_KEY);
  } catch {
    return false;
  }
}
