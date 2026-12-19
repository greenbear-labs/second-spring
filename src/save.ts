import { newState } from './sim.ts';
import type { GameState } from './sim.ts';
import { POINT_COUNT } from './planet.ts';

const KEY = 'second-spring-save-v4';
let memory: string | null = null; // used when storage is blocked (some embedded previews)

function read(): string | null {
  try { return localStorage.getItem(KEY); } catch { return memory; }
}

// The grid layers are stored as one byte per point, base64 encoded.
function packBytes(a: Float32Array | Uint8Array): string {
  const b = a instanceof Uint8Array ? a : new Uint8Array(a.length);
  if (a instanceof Float32Array) for (let i = 0; i < a.length; i++) b[i] = a[i] <= 0 ? 0 : Math.max(1, Math.min(255, Math.round(a[i] * 255)));
  let str = '';
  for (let i = 0; i < b.length; i += 0x8000) str += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(str);
}
function unpackBytes(s: unknown, fallback: Float32Array): Float32Array {
  const raw = unpackRaw(s);
  if (!raw) return fallback;
  return Float32Array.from(raw, (v) => v / 255);
}
function unpackRaw(s: unknown): Uint8Array | null {
  if (typeof s !== 'string') return null;
  try {
    const bin = atob(s);
    if (bin.length !== POINT_COUNT) return null;
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch { return null; }
}

function serialize(s: GameState): string {
  return JSON.stringify({ ...s, dust: packBytes(s.dust), soil: packBytes(s.soil), grow: packBytes(s.grow) });
}

function parse(raw: string | null): GameState | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown> & Partial<GameState>;
    if (data.version !== 4) return null;
    const base = newState();
    const arr = <T,>(v: unknown, fb: T[]): T[] => (Array.isArray(v) && v.length === fb.length ? v as T[] : fb);
    return {
      ...base,
      ...data,
      settings: { ...base.settings, ...data.settings },
      flags: { ...data.flags },
      gear: { ...base.gear, ...data.gear },
      player: data.player ?? base.player,
      dust: unpackBytes(data.dust, base.dust),
      soil: unpackRaw(data.soil) ?? base.soil,
      grow: unpackBytes(data.grow, base.grow),
      air: arr(data.air, base.air),
      settled: arr(data.settled, base.settled),
      care: arr(data.care, base.care).map((c, i) => ({ ...base.care[i], ...c })),
      history: Array.isArray(data.history) ? data.history : [],
      bots: Array.isArray(data.bots) ? data.bots : [],
      buildings: Array.isArray(data.buildings) ? data.buildings : [],
      tools: Array.isArray(data.tools) ? data.tools : base.tools,
      drone: data.drone ?? base.drone,
      modules: Array.isArray(data.modules) ? data.modules : [],
    } as GameState;
  } catch {
    return null;
  }
}

/** True if an older save from a previous version is on this device. */
export function hasOldSave(): boolean {
  try { return !!(localStorage.getItem('second-spring-save-v3') || localStorage.getItem('second-spring-save-v2')) && !localStorage.getItem(KEY); } catch { return false; }
}

export function load(): GameState | null {
  return parse(read());
}

export function save(s: GameState) {
  s.lastSave = Date.now();
  const raw = serialize(s);
  try { localStorage.setItem(KEY, raw); } catch { memory = raw; }
}

export function wipe() {
  try { localStorage.removeItem(KEY); } catch { memory = null; }
}

export function exportSave(s: GameState): string {
  s.lastSave = Date.now();
  return btoa(unescape(encodeURIComponent(serialize(s))));
}

export function importSave(code: string): GameState | null {
  try { return parse(decodeURIComponent(escape(atob(code.trim())))); } catch { return null; }
}
