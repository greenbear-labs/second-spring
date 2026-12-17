// The Map Room: a turnable globe of the grid, a card per region, and a chart of progress over time.
import { MACHINES } from './data.ts';
import { POINTS, POINT_COUNT, POINT_REGION, REGIONS, REGION_COUNT } from './planet.ts';
import * as S from './sim.ts';
import type { GameState } from './sim.ts';
import { fmtTime } from './format.ts';

// Validated series colours for the dark panels (ground, air, water).
export const SERIES = { ground: '#d08a3c', atmos: '#8a7dff', water: '#24b39a' };

const view = { yaw: 0.6, pitch: 0.5, follow: true };

const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const REGION_RGB = REGIONS.map((r) => hex(r.ground));

/** Draws the globe into `canvas`. `player` is GARDENER's direction. */
export function drawGlobe(canvas: HTMLCanvasElement, s: GameState, player: [number, number, number]) {
  const size = canvas.width;
  const g = canvas.getContext('2d')!;
  if (view.follow) {
    view.yaw = Math.atan2(player[0], player[2]);
    view.pitch = Math.asin(Math.max(-1, Math.min(1, player[1])));
  }
  const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  const proj = (p: number[]) => {
    // rotate around Y by -yaw, then around X by pitch, so the view direction faces the screen
    const x1 = p[0] * cy - p[2] * sy;
    const z1 = p[0] * sy + p[2] * cy;
    const y2 = p[1] * cp - z1 * sp;
    const z2 = p[1] * sp + z1 * cp;
    return [x1, y2, z2];
  };
  const r = size / 2 - 6;
  g.clearRect(0, 0, size, size);
  const bg = g.createRadialGradient(size * 0.4, size * 0.38, r * 0.1, size / 2, size / 2, r * 1.05);
  bg.addColorStop(0, '#2b2a4a');
  bg.addColorStop(1, '#141428');
  g.fillStyle = bg;
  g.beginPath(); g.arc(size / 2, size / 2, r + 4, 0, Math.PI * 2); g.fill();
  const dot = size / 150;
  for (let i = 0; i < POINT_COUNT; i++) {
    const [x, y, z] = proj(POINTS[i]);
    if (z < 0.02) continue;
    const shade = 0.55 + 0.45 * z;
    let [cr, cg, cb] = REGION_RGB[POINT_REGION[i]];
    const d = Math.min(1, s.dust[i] * 1.6);
    cr += (204 - cr) * d; cg += (180 - cg) * d; cb += (150 - cb) * d;
    if (s.moist[i] * 255 >= 100) { cr = cr * 0.45 + 36 * 0.55; cg = cg * 0.45 + 179 * 0.55; cb = cb * 0.45 + 154 * 0.55; }
    g.fillStyle = `rgb(${cr * shade | 0},${cg * shade | 0},${cb * shade | 0})`;
    // Dots overlap a little so the globe reads as one smooth surface.
    g.beginPath();
    g.arc(size / 2 + x * r, size / 2 - y * r, dot * 0.95, 0, Math.PI * 2);
    g.fill();
  }
  // Region machines
  for (const st of s.stations) {
    const [x, y, z] = proj(normalize(st.at));
    if (z < 0.05) continue;
    g.fillStyle = MACHINES.find((m) => m.id === st.id)?.kind === 'filter' ? '#7ff3ff' : '#ffffff';
    g.beginPath(); g.arc(size / 2 + x * r, size / 2 - y * r, dot * 0.9, 0, Math.PI * 2); g.fill();
  }
  // Base and player
  const mark = (p: number[], fill: string, rad: number) => {
    const [x, y, z] = proj(p);
    if (z < 0) return;
    g.fillStyle = fill; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.arc(size / 2 + x * r, size / 2 - y * r, rad, 0, Math.PI * 2); g.fill(); g.stroke();
  };
  mark([0, 1, 0], '#e3833a', dot * 2.2);
  mark(player, '#ffffff', dot * 2);
  // Region names
  g.font = `600 ${Math.round(size / 26)}px Fredoka, sans-serif`;
  g.textAlign = 'center';
  REGIONS.forEach((reg) => {
    const [x, y, z] = proj(reg.center);
    if (z < 0.25) return;
    g.globalAlpha = Math.min(1, (z - 0.25) * 3);
    g.lineWidth = 4; g.strokeStyle = 'rgba(10,10,26,0.85)'; g.fillStyle = '#fff6e0';
    g.strokeText(reg.name, size / 2 + x * r, size / 2 - y * r);
    g.fillText(reg.name, size / 2 + x * r, size / 2 - y * r);
    g.globalAlpha = 1;
  });
  // Soft rim
  g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 2;
  g.beginPath(); g.arc(size / 2, size / 2, r, 0, Math.PI * 2); g.stroke();
}

function normalize(v: number[]) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

/** Lets the player turn the globe by dragging. Tapping "Center" follows GARDENER again. */
export function attachDrag(canvas: HTMLCanvasElement, redraw: () => void) {
  let last: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => { last = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); view.follow = false; });
  canvas.addEventListener('pointermove', (e) => {
    if (!last) return;
    view.yaw -= (e.clientX - last.x) * 0.012;
    view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch + (e.clientY - last.y) * 0.012));
    last = { x: e.clientX, y: e.clientY };
    redraw();
  });
  const end = () => { last = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}
export const followPlayer = () => { view.follow = true; };

/** Region machines and limits as one short line. */
function careLine(s: GameState, r: number) {
  const parts: string[] = [];
  for (const m of MACHINES) {
    if (!m.limit || !S.phaseUnlocked(s, m.phase)) continue;
    const n = S.countIn(s, m.id, r);
    if (m.kind === 'filter' || n > 0 || m.id === 'sprinkler') parts.push(`${m.name} ${n}/${m.limit}`);
  }
  return parts.join(' · ');
}

/** True when a region is clean and has the machines to stay that way. */
export function regionSafe(s: GameState, r: number) {
  const st = S.stats(s).regions[r];
  const clean = st.clean >= st.sections * 0.9;
  return clean && S.hasFilter(s, r) && (!s.flags.phase3 || S.countIn(s, 'sprinkler', r) > 0);
}

export function regionCards(s: GameState): string {
  const st = S.stats(s);
  return REGIONS.map((reg, r) => {
    const rs = st.regions[r];
    const air = Math.min(1, s.air[r] / S.regionAirStart(r));
    const falling = !S.hasFilter(s, r) && air > 0.03;
    const safe = regionSafe(s, r);
    const bar = (label: string, v: number, col: string) =>
      `<span>${label}</span><span class="bar" role="img" aria-label="${label} ${Math.round(v * 100)}%"><span style="width:${Math.round(v * 100)}%;background:${col}"></span></span>`;
    return `<div class="region-row${safe ? ' safe' : ''}">
      <div class="rname"><i style="background:${reg.ground}"></i>${reg.name}</div>
      <div class="rstat">${rs.clean}/${rs.sections} sections clean${safe ? ' · <span style="color:var(--good)">cared for</span>' : ''}</div>
      <div class="bars">
        ${bar('Clean', rs.clean / rs.sections, SERIES.ground)}
        ${bar('Air dust', air, '#a8a3c0')}
        ${s.flags.phase3 ? bar('Damp', Math.min(1, rs.damp / 0.85), SERIES.water) : ''}
      </div>
      <div class="care">${falling ? '<span style="color:var(--warn)">Dust is falling here.</span> ' : ''}${S.phaseUnlocked(s, 2) ? careLine(s, r) : reg.blurb}</div>
    </div>`;
  }).join('');
}

/** Line chart of the three Habitability parts over play time, with a hover readout. */
export function progressChart(s: GameState): string {
  const h = s.history.length > 1 ? s.history : [{ t: 0, hab: 0, ground: 0, atmos: 0, water: 0 }, ...s.history];
  const W = 320, H = 130, L = 30, Rr = 72, T = 8, B = 20;
  const t0 = h[0].t, t1 = Math.max(h[h.length - 1].t, t0 + 60);
  const x = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - Rr);
  const y = (v: number) => T + (1 - v) * (H - T - B);
  const series: { key: 'ground' | 'atmos' | 'water'; name: string; show: boolean }[] = [
    { key: 'ground', name: 'Ground', show: true },
    { key: 'atmos', name: 'Air', show: !!s.flags.phase2 },
    { key: 'water', name: 'Water', show: !!s.flags.phase3 },
  ];
  const grid = [0, 0.5, 1].map((v) => `<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(255,255,255,0.08)"/><text x="${L - 4}" y="${y(v) + 3}" fill="#a8a3c0" font-size="9" text-anchor="end">${v * 100}%</text>`).join('');
  const lines = series.filter((se) => se.show).map((se) => {
    const d = h.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p[se.key]).toFixed(1)}`).join('');
    const lastP = h[h.length - 1];
    return `<path d="${d}" fill="none" stroke="${SERIES[se.key]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(lastP.t)}" cy="${y(lastP[se.key])}" r="3" fill="${SERIES[se.key]}" stroke="#1a1a2e" stroke-width="2"/>`;
  }).join('');
  // End labels, nudged apart so they never overlap.
  const ends = series.filter((se) => se.show).map((se) => ({ se, v: h[h.length - 1][se.key], yy: y(h[h.length - 1][se.key]) })).sort((a, b) => a.yy - b.yy);
  for (let i = 1; i < ends.length; i++) if (ends[i].yy - ends[i - 1].yy < 11) ends[i].yy = ends[i - 1].yy + 11;
  const labels = ends.map((e) => `<text x="${W - Rr + 6}" y="${e.yy + 3}" fill="#ece6d8" font-size="10">${e.se.name} ${Math.round(e.v * 100)}%</text>`).join('');
  const xl = `<text x="${L}" y="${H - 5}" fill="#a8a3c0" font-size="9">${fmtTime(t0)}</text><text x="${W - Rr}" y="${H - 5}" fill="#a8a3c0" font-size="9" text-anchor="end">${fmtTime(t1)} played</text>`;
  const data = encodeURIComponent(JSON.stringify(h.map((p) => [p.t, p.ground, p.atmos, p.water])));
  return `<svg viewBox="0 0 ${W} ${H}" class="progress-chart" data-series="${data}" data-l="${L}" data-r="${Rr}" data-w="${W}" role="img" aria-label="Habitability parts over time">
    ${grid}${lines}${labels}${xl}
    <line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="rgba(255,255,255,0.4)" visibility="hidden"/>
    <rect x="${L}" y="${T}" width="${W - L - Rr}" height="${H - T - B}" fill="transparent"/>
  </svg>`;
}

/** Crosshair and readout for the chart. */
export function attachChartHover(root: HTMLElement, out: HTMLElement) {
  const svg = root.querySelector<SVGSVGElement>('.progress-chart');
  if (!svg) return;
  const rows = JSON.parse(decodeURIComponent(svg.dataset.series!)) as number[][];
  const L = Number(svg.dataset.l), Rr = Number(svg.dataset.r), W = Number(svg.dataset.w);
  const cross = svg.querySelector<SVGLineElement>('.cross')!;
  const show = (e: PointerEvent) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const t0 = rows[0][0], t1 = Math.max(rows[rows.length - 1][0], t0 + 60);
    const t = t0 + ((px - L) / (W - L - Rr)) * (t1 - t0);
    let best = rows[0];
    for (const r of rows) if (Math.abs(r[0] - t) < Math.abs(best[0] - t)) best = r;
    const cx = L + ((best[0] - t0) / (t1 - t0)) * (W - L - Rr);
    cross.setAttribute('x1', String(cx)); cross.setAttribute('x2', String(cx)); cross.setAttribute('visibility', 'visible');
    out.textContent = `At ${fmtTime(best[0])}: Ground ${Math.round(best[1] * 100)}% · Air ${Math.round(best[2] * 100)}% · Water ${Math.round(best[3] * 100)}%`;
  };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); out.textContent = ''; });
}

export const REGION_NAMES = REGIONS.map((r) => r.name);
export { REGION_COUNT };
