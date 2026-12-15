import { newState } from './sim.ts';
import type { GameState } from './sim.ts';

const KEY = 'second-spring-save-v2';
let memory: string | null = null; // used when storage is blocked (some embedded previews)

function read(): string | null {
  try { return localStorage.getItem(KEY); } catch { return memory; }
}

function parse(raw: string | null): GameState | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<GameState>;
    if (data.version !== 2) return null;
    const base = newState();
    return { ...base, ...data, settings: { ...base.settings, ...data.settings }, flags: { ...data.flags }, machines: { ...data.machines }, gear: { ...base.gear, ...data.gear }, water: { ...base.water, ...data.water }, split: { ...base.split, ...data.split }, player: data.player ?? base.player };
  } catch {
    return null;
  }
}

export function load(): GameState | null {
  return parse(read());
}

export function save(s: GameState) {
  s.lastSave = Date.now();
  const raw = JSON.stringify(s);
  try { localStorage.setItem(KEY, raw); } catch { memory = raw; }
}

export function wipe() {
  try { localStorage.removeItem(KEY); } catch { memory = null; }
}

export function exportSave(s: GameState): string {
  s.lastSave = Date.now();
  return btoa(unescape(encodeURIComponent(JSON.stringify(s))));
}

export function importSave(code: string): GameState | null {
  try { return parse(decodeURIComponent(escape(atob(code.trim())))); } catch { return null; }
}
