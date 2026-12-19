// The planet's shape and its hidden grid. Pure math (no 3D library), so the rules can run headless.
//
// The surface is a geodesic sphere of about 10,000 points. Every point carries its own dust and moisture.
// Points are grouped into ~170 sections, and sections into 7 named regions. The player never sees the grid,
// but progress (sections cleared, regions cared for) is counted on it.
import { PAD_RADIUS, PLANET_RADIUS as R, REGION_MAX_LAYERS } from './data.ts';

export type V = [number, number, number];

const norm = (v: V): V => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// ---------------------------------------------------------------- noise (deterministic)

function hash(x: number, y: number, z: number) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
export function noise(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = (t: number) => t * t * (3 - 2 * t);
  const ux = u(fx), uy = u(fy), uz = u(fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(hash(ix, iy, iz), hash(ix + 1, iy, iz), ux), l(hash(ix, iy + 1, iz), hash(ix + 1, iy + 1, iz), ux), uy),
    l(l(hash(ix, iy, iz + 1), hash(ix + 1, iy, iz + 1), ux), l(hash(ix, iy + 1, iz + 1), hash(ix + 1, iy + 1, iz + 1), ux), uy),
    uz,
  );
}
export const hash01 = hash;

/** Seeded random numbers, so the planet is the same on every device. */
export function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// ---------------------------------------------------------------- regions

export interface RegionDef {
  id: string;
  name: string;
  blurb: string;
  center: V;
  /** Ground colour once the dust is gone. */
  ground: string;
}

const ring = (deg: number, y: number): V => norm([Math.cos((deg * Math.PI) / 180), y, Math.sin((deg * Math.PI) / 180)]);

export const REGIONS: RegionDef[] = [
  { id: 'plain', name: 'Landing Plain', blurb: 'Flat, quiet ground around the Base.', center: [0, 1, 0], ground: '#c98d5e' },
  { id: 'rocky', name: 'Rocky Valley', blurb: 'A long valley full of tumbled boulders.', center: ring(0, 0.3), ground: '#a0705a' },
  { id: 'dunes', name: 'Glass Dunes', blurb: 'Rippled dunes that glitter when the sun is low.', center: ring(120, 0.3), ground: '#e2b878' },
  { id: 'craters', name: 'Crater Fields', blurb: 'Old impact bowls, some deep enough to hold a lake.', center: ring(240, 0.3), ground: '#b88878' },
  { id: 'mesas', name: 'Red Mesas', blurb: 'Flat-topped hills in bands of red stone.', center: ring(60, -0.55), ground: '#c45c3e' },
  { id: 'vents', name: 'Vent Highlands', blurb: 'High, warm ground. Something breathes under it.', center: ring(200, -0.55), ground: '#8a6478' },
  { id: 'frost', name: 'Frost Basin', blurb: 'A low, cold bowl at the bottom of the world.', center: [0, -1, 0], ground: '#d8dbe8' },
];
export const REGION_COUNT = REGIONS.length;

// ---------------------------------------------------------------- terrain

const CRATERS: { c: V; r: number }[] = (() => {
  const rand = rng(91);
  const out: { c: V; r: number }[] = [];
  const cc = REGIONS[3].center;
  while (out.length < 16) {
    const p = norm([cc[0] + (rand() - 0.5) * 1.1, cc[1] + (rand() - 0.5) * 1.1, cc[2] + (rand() - 0.5) * 1.1]);
    if (dot(p, cc) < 0.8) continue;
    out.push({ c: p, r: 0.06 + rand() * 0.1 });
  }
  return out;
})();
const DUNE_AXIS = norm([0.3, 0.2, 1]);

/** Soft weight of each region at a point: used to blend terrain so borders are smooth hills, not cliffs. */
export function regionWeights(d: V): number[] {
  const w = REGIONS.map((r) => Math.exp(14 * dot(d, r.center)));
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
}

function regionHeight(i: number, d: V): number {
  const [x, y, z] = d;
  const n = noise(x * 3 + 10, y * 3 + 10, z * 3 + 10) * 0.7 + noise(x * 8, y * 8, z * 8) * 0.3;
  switch (REGIONS[i].id) {
    case 'plain': return (n - 0.5) * 0.8;
    case 'rocky': {
      const r = 1 - Math.abs(noise(x * 5 + 3, y * 5, z * 5) * 2 - 1);
      return (r - 0.5) * 3.2 + (n - 0.5) * 1.2;
    }
    case 'dunes': return Math.sin(dot(d, DUNE_AXIS) * 70 + n * 6) * 0.45 + (n - 0.5) * 1.2;
    case 'craters': {
      let h = (n - 0.5) * 0.8;
      for (const c of CRATERS) {
        const a = Math.acos(Math.min(1, dot(d, c.c))) / c.r;
        if (a < 1.4) h += a < 1 ? -1.8 * (1 - a * a) + 0.4 * a * a * a : 0.4 * (1.4 - a) / 0.4;
      }
      return h;
    }
    case 'mesas': {
      const t = n * 5;
      const step = Math.floor(t) + Math.min(1, Math.max(0, (t - Math.floor(t) - 0.75) * 4));
      return (step / 5 - 0.5) * 4;
    }
    case 'vents': return 0.8 + (n - 0.5) * 2.6 + Math.pow(noise(x * 12, y * 12, z * 12), 3) * 1.5;
    default: return -1.1 + (n - 0.5) * 0.7; // frost basin
  }
}

/** Terrain height above the base radius for a unit direction. Flat near the Base. */
export function heightAt(d: V): number {
  const w = regionWeights(d);
  let h = 0;
  for (let i = 0; i < REGION_COUNT; i++) if (w[i] > 0.002) h += w[i] * regionHeight(i, d);
  // Flat floor under the Base (about 8 m around the pole), and a flat pad at every region's station spot.
  const ss = (t: number) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
  let flat = ss((d[1] - 0.968) / 0.014);
  for (let i = 1; i < REGION_COUNT; i++) flat = Math.max(flat, ss((dot(d, REGIONS[i].center) - 0.9925) / 0.004));
  return h * (1 - flat);
}

// ---------------------------------------------------------------- geodesic grid

function icosphere(freq: number) {
  const t = (1 + Math.sqrt(5)) / 2;
  const base: V[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((v) => norm(v as V));
  const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const pts: V[] = [];
  const index = new Map<string, number>();
  const tris: number[] = [];
  const key = (v: V) => `${v[0].toFixed(5)},${v[1].toFixed(5)},${v[2].toFixed(5)}`;
  const vid = (v: V) => {
    const k = key(v);
    let i = index.get(k);
    if (i === undefined) { i = pts.length; pts.push(v); index.set(k, i); }
    return i;
  };
  for (const [a, b, c] of faces) {
    const A = base[a], B = base[b], C = base[c];
    const at = (i: number, j: number) => vid(norm([
      A[0] + ((B[0] - A[0]) * i + (C[0] - A[0]) * j) / freq,
      A[1] + ((B[1] - A[1]) * i + (C[1] - A[1]) * j) / freq,
      A[2] + ((B[2] - A[2]) * i + (C[2] - A[2]) * j) / freq,
    ]));
    for (let i = 0; i < freq; i++) {
      for (let j = 0; j < freq - i; j++) {
        tris.push(at(i, j), at(i + 1, j), at(i, j + 1));
        if (j < freq - i - 1) tris.push(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
      }
    }
  }
  return { pts, tris };
}

const GEO = icosphere(32);
/** Unit direction of every grid point. */
export const POINTS: V[] = GEO.pts;
/** Triangles over the points, for drawing the planet. */
export const TRIANGLES: number[] = GEO.tris;
export const POINT_COUNT = POINTS.length;
/** Terrain height of every point. */
export const HEIGHTS = Float32Array.from(POINTS, (p) => heightAt(p));

// Sections: Fibonacci-sphere centres, each point belongs to the nearest one.
const SECTION_TARGET = 168;
const SECTION_CENTERS: V[] = Array.from({ length: SECTION_TARGET }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / SECTION_TARGET;
  const r = Math.sqrt(1 - y * y);
  const a = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.cos(a) * r, y, Math.sin(a) * r] as V;
});
export const SECTION_COUNT = SECTION_CENTERS.length;

/** Which region a direction is in. Region borders wobble with noise so they look natural. */
export function regionOfDir(d: V): number {
  let best = 0, bd = -Infinity;
  for (let i = 0; i < REGION_COUNT; i++) {
    const s = dot(d, REGIONS[i].center) + (noise(d[0] * 4 + i * 7, d[1] * 4, d[2] * 4) - 0.5) * 0.25;
    if (s > bd) { bd = s; best = i; }
  }
  return best;
}
export const SECTION_REGION = SECTION_CENTERS.map(regionOfDir);

function nearest(d: V, list: V[]) {
  let best = 0, bd = -Infinity;
  for (let i = 0; i < list.length; i++) { const s = dot(d, list[i]); if (s > bd) { bd = s; best = i; } }
  return best;
}
export const POINT_SECTION = Uint16Array.from(POINTS, (p) => nearest(p, SECTION_CENTERS));
export const POINT_REGION = Uint8Array.from(POINT_SECTION, (s) => SECTION_REGION[s]);

/** Point indices for each region and section. */
export const REGION_POINTS: number[][] = REGIONS.map(() => []);
export const SECTION_POINTS: number[][] = SECTION_CENTERS.map(() => []);
POINTS.forEach((_, i) => { REGION_POINTS[POINT_REGION[i]].push(i); SECTION_POINTS[POINT_SECTION[i]].push(i); });
export const REGION_SECTIONS: number[][] = REGIONS.map((_, r) => SECTION_REGION.map((x, i) => (x === r ? i : -1)).filter((i) => i >= 0));

// ---------------------------------------------------------------- lookups

const LAT = 48, LON = 96;
const bins: number[][] = Array.from({ length: LAT * LON }, () => []);
const latOf = (d: V) => Math.asin(Math.max(-1, Math.min(1, d[1])));
const lonOf = (d: V) => Math.atan2(d[2], d[0]);
const binLat = (lat: number) => Math.min(LAT - 1, Math.max(0, Math.floor(((lat + Math.PI / 2) / Math.PI) * LAT)));
const binLon = (lon: number) => ((Math.floor(((lon + Math.PI) / (2 * Math.PI)) * LON) % LON) + LON) % LON;
POINTS.forEach((p, i) => bins[binLat(latOf(p)) * LON + binLon(lonOf(p))].push(i));

/** Indices of grid points within `angle` radians of direction `d`. */
export function pointsNear(d: V, angle: number, out: number[] = []): number[] {
  out.length = 0;
  const lat = latOf(d);
  const lon = lonOf(d);
  const c = Math.cos(angle);
  const l0 = binLat(lat - angle), l1 = binLat(lat + angle);
  const cl = Math.cos(Math.min(Math.PI / 2 - 0.01, Math.max(Math.abs(lat - angle), Math.abs(lat + angle))));
  const span = cl > 0.05 ? Math.ceil((angle / cl / (2 * Math.PI)) * LON) + 1 : LON;
  const b0 = binLon(lon);
  for (let la = l0; la <= l1; la++) {
    for (let k = -Math.min(span, LON / 2); k <= Math.min(span, LON / 2 - 1); k++) {
      for (const i of bins[la * LON + ((b0 + k + LON) % LON)]) if (dot(POINTS[i], d) >= c) out.push(i);
    }
  }
  return out;
}

/** Nearest grid point to a direction. */
export function pointAt(d: V): number {
  const near = pointsNear(d, 0.06);
  let best = near[0] ?? 0, bd = -Infinity;
  for (const i of near) { const s = dot(POINTS[i], d); if (s > bd) { bd = s; best = i; } }
  return best;
}

export const regionAt = (d: V) => POINT_REGION[pointAt(norm(d))];

/** Metres between two directions along the surface. */
export const surfaceDistance = (a: V, b: V) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) * R;

// ---------------------------------------------------------------- thick dust

/** How many layers of dust each point starts with: 1 almost everywhere, thicker in dark patches (x3, x5, x7). */
export const LAYERS = Uint8Array.from(POINTS, (p, i) => {
  const r = POINT_REGION[i];
  const max = REGION_MAX_LAYERS[r];
  // Keep the ground right around the Base thin so the first minutes are quick.
  if (r === 0 && p[1] > Math.cos(15 / R)) return 1;
  const n = noise(p[0] * 7 + 31, p[1] * 7 + 5, p[2] * 7 + 17);
  // Far regions have more of their ground under thick dust.
  if (n > 0.7 - 0.03 * r) return max;
  if (n > 0.6 - 0.04 * r) return max >= 5 ? 3 : r > 0 ? 2 : 1;
  return 1;
});

// ---------------------------------------------------------------- build pads

/** Fixed spots where buildings can go. Clean the ground around a pad and you can build on it. */
export interface PadDef { kind: 'station' | 'filter'; region: number; dir: V; slot: number }

/** Moves direction `d` along the surface by `metres` toward compass angle `deg` (0 = toward the north pole). */
function offset(d: V, metres: number, deg: number): V {
  const up: V = Math.abs(d[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0];
  const e = norm([up[0] - d[0] * dot(up, d), up[1] - d[1] * dot(up, d), up[2] - d[2] * dot(up, d)]);
  const w: V = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
  const a = (deg * Math.PI) / 180, t = metres / R;
  const dirT: V = [e[0] * Math.cos(a) + w[0] * Math.sin(a), e[1] * Math.cos(a) + w[1] * Math.sin(a), e[2] * Math.cos(a) + w[2] * Math.sin(a)];
  return norm([d[0] * Math.cos(t) + dirT[0] * Math.sin(t), d[1] * Math.cos(t) + dirT[1] * Math.sin(t), d[2] * Math.cos(t) + dirT[2] * Math.sin(t)]);
}

export const PADS: PadDef[] = (() => {
  const out: PadDef[] = [];
  REGIONS.forEach((reg, r) => {
    // The Landing Plain's station is the Base itself.
    if (r > 0) out.push({ kind: 'station', region: r, dir: reg.center, slot: 0 });
    const dist = r === 0 ? 16 : 11;
    for (let k = 0; k < 2; k++) {
      let deg = r === 0 ? 70 + k * 150 : 40 + k * 180;
      let d = offset(reg.center, dist, deg);
      for (let tries = 0; tries < 12 && regionOfDir(d) !== r; tries++) { deg += 30; d = offset(reg.center, dist * 0.8, deg); }
      out.push({ kind: 'filter', region: r, dir: d, slot: k });
    }
  });
  return out;
})();
/** Grid points under each pad. */
export const PAD_POINTS: number[][] = PADS.map((p) => pointsNear(p.dir, PAD_RADIUS / R).slice());
export const stationPad = (r: number) => PADS.findIndex((p) => p.kind === 'station' && p.region === r);
/** Where each region's bots live: the Base for the Landing Plain, the station pad elsewhere. */
export const regionHome = (r: number): V => (r === 0 ? [0, 1, 0] : REGIONS[r].center);
