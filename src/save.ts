import { newState } from './sim.ts';
import type { GameState } from './sim.ts';
import { POINT_COUNT } from './planet.ts';

const KEY = 'second-spring-save-v3';
let memory: string | null = null; // used when storage is blocked (some embedded previews)

function read(): string | null {
  try { return localStorage.getItem(KEY); } catch { return memory; }
}

// The grid layers are stored as one byte per point, base64 encoded.
function packBytes(a: Float32Array): string {
  const b = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) b[i] = a[i] <= 0 ? 0 : Math.max(1, Math.min(255, Math.round(a[i] * 255)));
  let str = '';
  for (let i = 0; i < b.length; i += 0x8000) str += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(str);
}
function unpackBytes(s: unknown, fallback: Float32Array): Float32Array {
  if (typeof s !== 'string') return fallback;
  try {
    const bin = atob(s);
    if (bin.length !== POINT_COUNT) return fallback;
    const out = new Float32Array(POINT_COUNT);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) / 255;
    return out;
  } catch { return fallback; }
}

function serialize(s: GameState): string {
  return JSON.stringify({ ...s, dust: packBytes(s.dust), moist: packBytes(s.moist) });
}

function parse(raw: string | null): GameState | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown> & Partial<GameState>;
    if (data.version !== 3) return null;
    const base = newState();
    return {
      ...base,
      ...data,
      settings: { ...base.settings, ...data.settings },
      flags: { ...data.flags },
      machines: { ...data.machines },
      gear: { ...base.gear, ...data.gear },
      player: data.player ?? base.player,
      dust: unpackBytes(data.dust, base.dust),
      moist: unpackBytes(data.moist, base.moist),
      air: Array.isArray(data.air) && data.air.length === base.air.length ? data.air : base.air,
      settled: Array.isArray(data.settled) && data.settled.length === base.settled.length ? data.settled : base.settled,
      history: Array.isArray(data.history) ? data.history : [],
      bots: Array.isArray(data.bots) ? data.bots : [],
      drone: data.drone ?? base.drone,
      modules: Array.isArray(data.modules) ? data.modules : [],
      tankValue: data.tankValue ?? data.tank ?? 0,
    } as GameState;
  } catch {
    return null;
  }
}

/** True if an older save from a previous version is on this device. */
export function hasOldSave(): boolean {
  try { return !!localStorage.getItem('second-spring-save-v2') && !localStorage.getItem(KEY); } catch { return false; }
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
