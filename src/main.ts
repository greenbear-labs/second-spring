import '@fontsource/fredoka/400.css';
import '@fontsource/fredoka/600.css';
import './style.css';
import {
  BOT_CAP, BOT_JOBS, BOT_UPGRADE_MAX, GEAR, LOG_LINES, MILESTONES, MODULES, RELICS, TECH, TOOLS, botCost, botJobCost, botUpgradeCost,
  gearEffect, tool,
} from './data.ts';
import type { BotJob, BotUpgrade, GearId, MilestoneDef, ToolId } from './data.ts';
import { PADS, REGIONS } from './planet.ts';
import { SERIES, attachChartHover, attachDrag, drawGlobe, followPlayer, progressChart, regionCards, regionNext, stageBars } from './mapview.ts';
import * as S from './sim.ts';
import type { GameState } from './sim.ts';
import { World, renderIcons } from './world.ts';
import type { Input, Spot } from './world.ts';
import { loadModels } from './models.ts';
import { GameAudio } from './audio.ts';
import type { Sfx } from './audio.ts';
import { icon, setIcons } from './icons.ts';
import { fmt, fmtTime } from './format.ts';
import { load, save, exportSave, importSave, wipe, hasOldSave } from './save.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = (tag: string, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const touch = matchMedia('(pointer: coarse)').matches;

const hadOld = hasOldSave();
let state: GameState = load() ?? S.newState();
const isNew = state.playTime === 0 && state.totalDust === 0;
let leaving = false;
const persist = () => { if (!leaving) save(state); };

const audio = new GameAudio();
audio.musicOn = state.settings.music;
audio.sfxOn = state.settings.sfx;
const musicLayer = () => (S.hasTool(state, 'tiller') ? 3 : S.hasTool(state, 'scrubber') ? 2 : 1);
audio.layer = musicLayer();
const sfx = (k: Sfx) => audio.sfx(k);
await loadModels();
setIcons(renderIcons([
  ...TOOLS.map((t) => 'tool_' + t.id), 'crawler', 'filter', 'station', 'bench', 'rack',
  ...MODULES.map((m) => 'panel_' + m.id), 'hud_matter', 'hud_map',
]));
const world = new World($<HTMLCanvasElement>('view'), state);
window.addEventListener('resize', () => world.resize());

// ---------------------------------------------------------------- log, toast

function log(key: string, text?: string) {
  const line = text ?? LOG_LINES[key];
  if (!line) return;
  state.log.unshift({ t: state.playTime, text: line });
  state.log.length = Math.min(state.log.length, 60);
}
function once(flag: string, fn: () => void) {
  if (state.flags[flag]) return;
  state.flags[flag] = true;
  fn();
}
/** Shows a short note. Repeats of a note already on screen are grouped (×2, ×3…) and at most 3 show at once. */
const toastTimers = new WeakMap<HTMLElement, number>();
function toast(text: string, ms = 2600) {
  const box = $('toast');
  const same = [...box.children].find((c) => (c as HTMLElement).dataset.text === text) as HTMLElement | undefined;
  if (same) {
    const n = Number(same.dataset.count ?? 1) + 1;
    same.dataset.count = String(n);
    same.textContent = `${text} ×${n}`;
    clearTimeout(toastTimers.get(same));
    toastTimers.set(same, window.setTimeout(() => same.remove(), ms));
    return;
  }
  const t = el('div', 'toast', text);
  t.dataset.text = text;
  box.append(t);
  while (box.children.length > 3) box.firstElementChild!.remove();
  toastTimers.set(t, window.setTimeout(() => t.remove(), ms));
}
/** A note that shows at most once every `gap` seconds. */
const lastSaid: Record<string, number> = {};
function nag(key: string, text: string, gap = 6, ms = 2600) {
  const now = performance.now() / 1000;
  if (now - (lastSaid[key] ?? -1e9) < gap) return;
  lastSaid[key] = now;
  toast(text, ms);
}
function floatText(text: string, color = 'var(--good)') {
  const f = el('div', 'float', text);
  f.style.color = color;
  f.style.left = '50%';
  f.style.top = '46%';
  $('fx').append(f);
  f.animate([{ transform: 'translate(-50%, 0)', opacity: 1 }, { transform: 'translate(-50%, -60px)', opacity: 0 }],
    { duration: 1100, easing: 'steps(10)' }).onfinish = () => f.remove();
}
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// ---------------------------------------------------------------- modals

const queue: (() => void)[] = [];
let overlayOpen = false;

function showModal(build: (modal: HTMLElement, close: () => void) => void) {
  const open = () => {
    overlayOpen = true;
    const ov = $('overlay');
    ov.innerHTML = '';
    const modal = el('div', 'modal');
    const close = () => {
      ov.hidden = true;
      ov.innerHTML = '';
      overlayOpen = false;
      const next = queue.shift();
      if (next) setTimeout(next, 250);
    };
    build(modal, close);
    ov.append(modal);
    ov.hidden = false;
  };
  if (overlayOpen) queue.push(open); else open();
}

const controlsHtml = () => touch
  ? '<div class="controls"><b>Joystick</b><span>Push up to walk, sideways to turn</span><b>Big button</b><span>Hold to use the tool in your hands</span><b>Prompt button</b><span>Appears when you walk up to a rack, bench, panel or pad</span></div>'
  : '<div class="controls"><b>W A S D</b><span>Walk and turn (arrow keys work too)</span><b>Space</b><span>Hold to use the tool in your hands</span><b>E</b><span>Use the rack, bench, panel or pad in front of you</span><b>M</b><span>Planet map, once the Map panel is lit</span></div>';

function introModal() {
  showModal((m, close) => {
    m.innerHTML = `
      <div class="kicker">Ship log, day 1</div>
      <h2>Welcome home, GARDENER</h2>
      <p>You bought a planet. It is small, ugly, and under a thick carpet of dust, and it is all yours. Your Base is the round building you are standing in.</p>
      <p>Bringing it back takes five steps, one tool each: <b>vacuum</b> the dust, <b>scrub</b> the dust clouds out of the sky, then <b>till</b>, <b>sow</b> and <b>water</b> until grass grows. New tools appear on the Tool Rack as the ground gets ready for them.</p>
      ${hadOld ? '<p class="stats">This version plays very differently, so older saves start fresh.</p>' : ''}
      ${controlsHtml()}
      <p class="kicker" style="margin-top:14px">Name this planet</p>
      <input type="text" id="pname" maxlength="24" value="${escapeHtml(state.planetName)}" />
      <div class="row"><button class="btn primary" id="begin">Begin</button></div>`;
    m.querySelector<HTMLButtonElement>('#begin')!.onclick = () => {
      const v = m.querySelector<HTMLInputElement>('#pname')!.value.trim();
      if (v) state.planetName = v;
      audio.start();
      log('boot');
      close();
    };
  });
}

function welcomeBackModal(r: ReturnType<typeof S.applyOffline>) {
  showModal((m, close) => {
    const gained = [
      r.matter > 0 ? `<li><b>${fmt(r.matter)}</b> Matter</li>` : '',
      r.dust > 0 ? `<li><b>${fmt(r.dust)}</b> dust cleared by your bots</li>` : '',
      r.grass > 0 ? `<li><b>${fmt(r.grass)}</b> new patches of grass</li>` : '',
    ].join('');
    m.innerHTML = `
      <img class="shot" alt="" src="${world.snapshot()}" />
      <div class="kicker">While you were away · ${fmtTime(r.seconds)}</div>
      <h2>${escapeHtml(state.planetName)} kept working</h2>
      <ul>${gained || '<li>Nothing yet. Bots keep working while you are away.</li>'}</ul>
      <p>Habitability <b>${r.habBefore.toFixed(1)}%</b> → <b>${r.habAfter.toFixed(1)}%</b></p>
      ${r.seconds > 2 * 3600 ? '<p class="stats">Bots work at full speed for 2 hours away, then half speed, up to 12 hours.</p>' : ''}
      <div class="row"><button class="btn primary" id="ok">Continue</button></div>`;
    m.querySelector<HTMLButtonElement>('#ok')!.onclick = () => { audio.start(); close(); };
  });
}

function milestoneModal(ms: MilestoneDef) {
  sfx('milestone');
  showModal((m, close) => {
    const shot = world.snapshot();
    m.innerHTML = `
      <img class="shot" alt="" src="${shot}" />
      <div class="kicker">Milestone · ${fmtTime(state.playTime)} played</div>
      <h2>${ms.title}</h2>
      <p>${ms.line}</p>
      <div class="row"><button class="btn primary" id="ok">Continue</button><button class="btn" id="share">Share</button></div>`;
    m.querySelector<HTMLButtonElement>('#ok')!.onclick = close;
    m.querySelector<HTMLButtonElement>('#share')!.onclick = () => shareCard(ms, shot);
  });
}
function hitMilestone(id: string) {
  if (state.milestones.includes(id)) return;
  state.milestones.push(id);
  log(id, `Milestone: ${MILESTONES[id].title}.`);
  milestoneModal(MILESTONES[id]);
}

function relicModal(id: string) {
  const r = RELICS.find((x) => x.id === id)!;
  sfx('relic');
  showModal((m, close) => {
    m.innerHTML = `
      <div class="kicker">Buried relic found · ${state.relics.length} of ${RELICS.length}</div>
      <h2>${r.name}</h2>
      <p><i>${r.text}</i></p>
      <p class="stats">Every relic adds +5% to everything you and your machines make.</p>
      <div class="row"><button class="btn primary" id="ok">Keep it</button></div>`;
    m.querySelector<HTMLButtonElement>('#ok')!.onclick = close;
  });
}

function settingsModal() {
  showModal((m, close) => {
    const s = state.settings;
    m.innerHTML = `
      <h2>Settings</h2>
      <div class="toggle-row"><span>Music</span><button class="btn" id="mus">${s.music ? 'On' : 'Off'}</button></div>
      <div class="toggle-row"><span>Sound effects</span><button class="btn" id="fx">${s.sfx ? 'On' : 'Off'}</button></div>
      <p class="kicker" style="margin-top:14px">Controls</p>
      ${controlsHtml()}
      <p class="kicker" style="margin-top:14px">Save</p>
      <p class="stats">The game saves itself every 30 seconds on this device. Copy this code to back it up or move it.</p>
      <textarea id="code" spellcheck="false"></textarea>
      <div class="row">
        <button class="btn" id="copy">Copy save code</button>
        <button class="btn" id="load">Load from code</button>
        <button class="btn danger" id="wipe">Start over</button>
      </div>
      <p class="stats" style="margin-top:12px">Planet <b>${escapeHtml(state.planetName)}</b> · Played <b>${fmtTime(state.playTime)}</b> · Dust cleared <b>${fmt(state.totalDust)}</b> · Matter made <b>${fmt(state.totalMatter)}</b></p>
      <p class="kicker" style="margin-top:14px">Credits</p>
      <p class="stats">Made by Alex. Some 3D models were made with Meshy (meshy.ai), used under CC BY 4.0. Font: Fredoka (SIL Open Font License).</p>
      <div class="row"><button class="btn primary" id="close">Close</button></div>`;
    const q = <T extends HTMLElement>(id: string) => m.querySelector<T>('#' + id)!;
    const code = q<HTMLTextAreaElement>('code');
    code.value = exportSave(state);
    q('mus').onclick = () => { s.music = !s.music; audio.start(); audio.setMusic(s.music); q('mus').textContent = s.music ? 'On' : 'Off'; };
    q('fx').onclick = () => { s.sfx = !s.sfx; audio.start(); audio.setSfx(s.sfx); q('fx').textContent = s.sfx ? 'On' : 'Off'; };
    q('copy').onclick = async () => {
      code.select();
      try { await navigator.clipboard.writeText(code.value); toast('Save code copied'); } catch { toast('Select the text and copy it'); }
    };
    q('load').onclick = () => {
      const loaded = importSave(code.value);
      if (!loaded) { toast('That code did not work'); return; }
      leaving = true;
      save(loaded);
      location.reload();
    };
    let armed = false;
    q('wipe').onclick = () => {
      if (!armed) { armed = true; q('wipe').textContent = 'Tap again to erase everything'; return; }
      leaving = true;
      wipe();
      location.reload();
    };
    q('close').onclick = close;
  });
}

async function shareCard(ms: MilestoneDef, shot: string) {
  const c = document.createElement('canvas');
  c.width = 960; c.height = 420;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b0b1a'; g.fillRect(0, 0, 960, 420);
  g.imageSmoothingEnabled = true;
  const img = new Image();
  img.src = shot;
  await img.decode().catch(() => undefined);
  const w = 560, h = Math.round(560 * (img.height / img.width || 0.56));
  g.drawImage(img, 20, (420 - h) / 2, w, h);
  g.fillStyle = '#a8a3c0'; g.font = '20px Fredoka, sans-serif';
  g.fillText('MILESTONE', 600, 90);
  g.fillStyle = '#ffd166'; g.font = '38px Fredoka, sans-serif';
  g.fillText(ms.title, 600, 136);
  g.fillStyle = '#ece6d8'; g.font = '22px Fredoka, sans-serif';
  g.fillText(state.planetName, 600, 196);
  g.fillText(`Habitability ${S.habitability(state).toFixed(1)}%`, 600, 232);
  g.fillText(`${fmtTime(state.playTime)} played`, 600, 268);
  g.fillStyle = '#86d67f'; g.font = '28px Fredoka, sans-serif';
  g.fillText('Second Spring', 600, 370);
  const blob: Blob | null = await new Promise((res) => c.toBlob(res, 'image/png'));
  if (!blob) return;
  const file = new File([blob], 'second-spring-milestone.png', { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `${ms.title} · Second Spring` }); return; } catch { /* cancelled */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Milestone card saved');
}

// ---------------------------------------------------------------- input

const input: Input = { moveX: 0, moveY: 0, use: false };
const keys = new Set<string>();
let stick = { x: 0, y: 0 };
let useHeld = false;
let mouseUse = false;
let spot: Spot | null = null;

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
  keys.add(e.code);
  audio.start();
  if (e.code === 'Space') e.preventDefault();
  if (e.code === 'KeyE' && !e.repeat) interact();
  if (e.code === 'KeyM' && S.hasModule(state, 'map')) openSheet({ kind: 'map' });
  if (e.code === 'Escape') closeSheet();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const stickEl = $('stick');
const knob = $('knob');
let stickId = -1;
function stickMove(e: PointerEvent) {
  const r = stickEl.getBoundingClientRect();
  let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
  let y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  stick = { x, y: -y };
  knob.style.transform = `translate(${x * 38}px, ${y * 38}px)`;
}
stickEl.addEventListener('pointerdown', (e) => { audio.start(); stickId = e.pointerId; stickEl.setPointerCapture(e.pointerId); stickMove(e); });
stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) stickMove(e); });
const stickEnd = (e: PointerEvent) => { if (e.pointerId !== stickId) return; stickId = -1; stick = { x: 0, y: 0 }; knob.style.transform = ''; };
stickEl.addEventListener('pointerup', stickEnd);
stickEl.addEventListener('pointercancel', stickEnd);

const useBtn = $('useBtn');
useBtn.addEventListener('pointerdown', (e) => { audio.start(); useBtn.setPointerCapture(e.pointerId); useHeld = true; });
const useEnd = () => { useHeld = false; };
useBtn.addEventListener('pointerup', useEnd);
useBtn.addEventListener('pointercancel', useEnd);
useBtn.addEventListener('contextmenu', (e) => e.preventDefault());
$('actBtn').addEventListener('click', () => { audio.start(); interact(); });
const view = $('view');
view.addEventListener('pointerdown', (e) => { audio.start(); if (e.pointerType === 'mouse') { mouseUse = true; view.setPointerCapture(e.pointerId); } });
view.addEventListener('pointerup', () => { mouseUse = false; });

function readInput() {
  const k = (...codes: string[]) => codes.some((c) => keys.has(c));
  const kx = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
  const ky = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0);
  input.moveX = kx || stick.x;
  input.moveY = ky || (Math.abs(stick.y) > 0.15 ? stick.y : 0);
  input.use = useHeld || mouseUse || k('Space', 'KeyJ');
  useBtn.classList.toggle('on', input.use);
}

$('sheetClose').addEventListener('click', () => closeSheet());
$('settingsBtn').addEventListener('click', () => { audio.start(); settingsModal(); });
$('logBtn').addEventListener('click', () => { audio.start(); openSheet({ kind: 'log' }); });
$('mapBtn').addEventListener('click', () => { audio.start(); openSheet({ kind: 'map' }); });
if (icon('hud_map')) $('mapBtn').innerHTML = `<img alt="" src="${icon('hud_map')}" />`;

/** Walks up to whatever is in front of GARDENER and uses it. */
function interact() {
  const sp = spot;
  if (!sp) return;
  if (sheet && sheetSpot === sp) { closeSheet(); return; }
  if (sp.kind === 'filter') {
    const b = state.buildings[sp.building!];
    if (b.held <= 0.01) { toast('This filter is clean'); return; }
    const m = S.emptyFilter(state, b);
    sfx('refine');
    floatText(`+${fmt(m)} Matter`);
    return;
  }
  const kind = sp.kind === 'dock' ? 'station' : sp.kind === 'stationPanel' ? 'station' : sp.kind === 'panel' ? (sp.id as 'map' | 'lab' | 'drone') : sp.kind;
  openSheet({ kind, region: sp.region, pad: sp.pad }, sp);
}

// ---------------------------------------------------------------- sheets

type SheetKind = 'rack' | 'bench' | 'map' | 'lab' | 'drone' | 'station' | 'pad' | 'log';
interface SheetDef { kind: SheetKind; region?: number; pad?: number }
let sheet: SheetDef | null = null;
let sheetSpot: Spot | null = null;
let currentRegion = 0;
let regionSettle = 0;
const regionToasted: Record<number, number> = { 0: 0 };
let pendingDeposit = 0;
let depositTimer = 0;
let mapCanvas: HTMLCanvasElement | null = null;
let mapDrawn = 0;
let sheetKey = '';

const ACCENT: Record<SheetKind, string> = {
  rack: 'var(--dust)', bench: 'var(--dust)', map: 'var(--water)', lab: 'var(--good)', drone: 'var(--warn)', station: 'var(--good)', pad: 'var(--air)', log: 'var(--warn)',
};

function openSheet(def: SheetDef, from: Spot | null = null) {
  sheet = def;
  sheetSpot = from;
  sheetKey = '';
  $('sheet').hidden = false;
  document.documentElement.style.setProperty('--accent', ACCENT[def.kind]);
  if (def.kind === 'map') followPlayer();
}
function closeSheet() { sheet = null; sheetSpot = null; $('sheet').hidden = true; }

function itemButton(opts: { icon?: string; lvl?: string; name: string; desc: string; data: string; onBuy: () => boolean; sound?: Sfx }) {
  const b = el('button', 'item') as HTMLButtonElement;
  b.dataset.item = opts.data;
  b.innerHTML = `${opts.icon ? `<img class="ico" alt="" src="${opts.icon}" />` : `<span class="lvl" data-v="lvl">${opts.lvl ?? ''}</span>`}
    <div><div class="name">${opts.name}</div><div class="desc">${opts.desc}</div><div class="desc" data-v="info"></div></div>
    <div class="right"><div class="count" data-v="count"></div><div class="cost" data-v="cost"></div></div>`;
  b.onclick = () => {
    if (opts.onBuy()) { sfx(opts.sound ?? 'buy'); sheetKey = ''; } else sfx('deny');
  };
  return b;
}

const toolLock: Record<ToolId, string> = {
  vacuum: '',
  scrubber: 'Clean half of the Landing Plain to unlock.',
  tiller: 'Make a region stable (clean ground, clear sky) to unlock.',
  seeds: 'Comes with the Tiller.',
  can: 'Comes with the Tiller.',
};

function renderSheet() {
  if (!sheet) return;
  const sh = sheet;
  const key = [sh.kind, sh.region, sh.pad, state.tool, state.tools.join(), state.tech.join(), state.modules.join(), state.buildings.length,
    sh.kind === 'map' ? Math.floor(state.playTime / 3) : '', sh.kind === 'station' ? JSON.stringify(state.care[sh.region ?? 0]) : '',
    sh.kind === 'pad' ? S.padCheck(state, sh.pad!) : '', state.relics.length, state.log.length].join('|');
  if (key === sheetKey) return;
  sheetKey = key;
  const body = $('sheetBody');
  const scroll = body.scrollTop;
  body.innerHTML = '';
  const title = (t: string) => { $('sheetTitle').textContent = t; };
  const h3 = (t: string) => body.append(el('h3', '', t));
  const note = (t: string, cls = 'slot-note') => body.append(el('p', cls, t));

  if (sh.kind === 'rack') {
    title('Tool Rack');
    note('Pick up one tool at a time. The rack also refills your Seed Bag and Watering Can.', 'stats');
    for (const t of TOOLS) {
      const have = S.hasTool(state, t.id);
      const b = itemButton({
        icon: icon('tool_' + t.id), name: t.name, desc: have ? t.desc : toolLock[t.id], data: 'tool:' + t.id, sound: 'upgrade',
        onBuy: () => {
          if (!S.takeTool(state, t.id)) return false;
          once('rack', () => log('rack'));
          toast(`${t.name} in hand`);
          return true;
        },
      });
      if (!have) b.classList.add('locked');
      body.append(b);
    }
  } else if (sh.kind === 'bench') {
    title('Workbench');
    note('Upgrades for GARDENER and every tool on the rack.', 'stats');
    for (const g of GEAR.filter((x) => S.gearShown(state, x.id))) {
      body.append(itemButton({ lvl: String(state.gear[g.id]), name: g.name, desc: g.desc + (g.tool ? ` (${tool(g.tool).name})` : ''), data: 'gear:' + g.id, onBuy: () => S.buyGear(state, g.id), sound: 'upgrade' }));
    }
    const next = GEAR.filter((x) => !S.gearShown(state, x.id) && x.id !== 'rotor');
    if (next.length) note(`More upgrades appear as new tools reach the rack.`);
  } else if (sh.kind === 'map' || sh.kind === 'lab' || sh.kind === 'drone') {
    const m = MODULES.find((x) => x.id === sh.kind)!;
    title(m.name);
    if (!S.hasModule(state, m.id)) {
      note('This panel is dark. Power it up to use it.', 'stats');
      body.append(itemButton({
        icon: icon('panel_' + m.id), name: `Light the ${m.name}`, desc: m.desc, data: 'module:' + m.id, sound: 'upgrade',
        onBuy: () => {
          const ok = S.buyModule(state, m.id);
          if (ok) { toast(`${m.name} is on`); log(m.id); if (m.id === 'drone') log('courier'); }
          return ok;
        },
      }));
    } else if (sh.kind === 'map') renderMap(body);
    else if (sh.kind === 'lab') {
      h3('Research');
      const techs = TECH.filter((t) => !S.hasTech(state, t.id));
      if (!techs.length) note('Everything has been researched.');
      for (const t of techs) {
        const b = itemButton({
          lvl: '★', name: t.name, desc: t.needs && !S.hasTool(state, t.needs) ? `${t.desc} Needs the ${tool(t.needs).name}.` : t.desc, data: 'tech:' + t.id, sound: 'upgrade',
          onBuy: () => { const ok = S.buyTech(state, t.id); if (ok) toast(`${t.name} ready`); return ok; },
        });
        if (t.needs && !S.hasTool(state, t.needs)) b.classList.add('locked');
        body.append(b);
      }
      if (state.tech.length) note(`Done: ${state.tech.map((id) => TECH.find((t) => t.id === id)?.name).join(', ')}`, 'stats');
    } else {
      note(`The courier drone flies out whenever your tank is full, takes the dust, and carries it home at ${fmt(S.droneSpeed(state))} m/s. Far from home, the round trip takes a while.`, 'stats');
      body.append(itemButton({ lvl: String(state.gear.rotor), name: 'Drone Rotors', desc: 'The courier drone flies faster.', data: 'gear:rotor', onBuy: () => S.buyGear(state, 'rotor'), sound: 'upgrade' }));
    }
  } else if (sh.kind === 'station') {
    const r = sh.region ?? 0;
    const c = state.care[r];
    title(r === 0 ? 'Bot Dock · Landing Plain' : `Bot Bay · ${REGIONS[r].name}`);
    body.append(el('div', 'chart-card', `<div class="kicker">${REGIONS[r].name}</div>${stageBars(state, r)}<div class="stats">${regionNext(state, r)}</div>`));
    h3(`Vacuum bots · ${c.bots} of ${BOT_CAP}`);
    note('These bots live here and never leave this region. They vacuum, bring the dust home, and learn new jobs.', 'stats');
    if (c.bots < BOT_CAP) body.append(itemButton({ icon: icon('crawler'), name: 'Build a bot', desc: `Bot ${c.bots + 1} of ${BOT_CAP} for this region.`, data: `bot:${r}`, onBuy: () => { const ok = S.buyBot(state, r); if (ok) once('firstBot', () => log('firstBot')); return ok; } }));
    if (c.bots) {
      h3('Upgrades');
      body.append(itemButton({ lvl: String(c.speed), name: 'Faster Wheels', desc: 'Bots drive and work faster.', data: `botup:${r}:speed`, onBuy: () => S.buyBotUpgrade(state, r, 'speed'), sound: 'upgrade' }));
      body.append(itemButton({ lvl: String(c.nozzle), name: 'Wider Nozzles', desc: 'Bots cover a wider patch.', data: `botup:${r}:nozzle`, onBuy: () => S.buyBotUpgrade(state, r, 'nozzle'), sound: 'upgrade' }));
      h3(`Jobs · ${c.jobs.length} of ${BOT_JOBS.length}`);
      for (const j of BOT_JOBS) {
        if (c.jobs.includes(j.id)) { note(`✓ ${j.name}: ${j.desc}`, 'stats'); continue; }
        const b = itemButton({ lvl: '+', name: `Teach ${j.name}`, desc: S.hasTool(state, j.needs) ? j.desc : `${j.desc} Needs the ${tool(j.needs).name}.`, data: `job:${r}:${j.id}`, sound: 'upgrade', onBuy: () => S.buyJob(state, r, j.id) });
        if (!S.hasTool(state, j.needs)) b.classList.add('locked');
        body.append(b);
      }
    }
    const f = S.filtersIn(state, r);
    h3(`Air Filters · ${f.length} of 2`);
    note(f.length ? f.map((b, k) => `Filter ${k + 1}: ${Math.round(b.clog * 100)}% clogged`).join(' · ') : 'Clean a filter pad in this region to build one.', 'stats');
    if (S.automated(state, r)) note('This region looks after itself now. It will never backslide.', 'stats ok');
  } else if (sh.kind === 'pad') {
    const k = sh.pad!;
    const p = PADS[k];
    const isStation = p.kind === 'station';
    title(isStation ? `Station pad · ${REGIONS[p.region].name}` : `Filter pad · ${REGIONS[p.region].name}`);
    note(isStation
      ? 'A Terraforming Station: a Tool Rack, a place to empty your tank, and a bay for up to four bots that look after this region.'
      : 'An Air Filter pulls this region\'s dust clouds down, catches new dust drifting in, and stops piles falling. It clogs as it fills: walk up and empty it for Matter.', 'stats');
    const chk = S.padCheck(state, k);
    const share = S.padCleanShare(state, k);
    if (chk === 'tool') note('Filters come with the Air Scrubber.');
    else if (chk === 'dusty') note(`Clean the ground inside the ring first: ${Math.floor(share * 100)}% clean.`);
    body.append(itemButton({
      icon: icon(isStation ? 'station' : 'filter'), name: isStation ? 'Build Terraforming Station' : 'Build Air Filter', desc: isStation ? 'One per region, right here.' : `Filter ${S.filtersIn(state, p.region).length + 1} of 2 for this region.`, data: `pad:${k}`, sound: 'upgrade',
      onBuy: () => {
        const c2 = S.padCheck(state, k);
        if (c2 === 'dusty') { toast('Clean the ground inside the ring first'); return false; }
        if (c2 === 'tool') { toast('Unlock the Air Scrubber first'); return false; }
        const ok = S.buildPad(state, k);
        if (ok) {
          toast(`${isStation ? 'Terraforming Station' : 'Air Filter'} built in ${REGIONS[p.region].name}`);
          if (isStation) hitMilestone('station');
          else once('firstFilter', () => log('firstFilter'));
          closeSheet();
        }
        return ok;
      },
    }));
  } else {
    title('Ship log');
    const found = state.relics.length;
    h3(`Relics · ${found} of ${RELICS.length} · +${found * 5}% to everything`);
    for (const r of RELICS) {
      if (state.relics.includes(r.id)) body.append(el('div', 'relic', `<div class="name">${r.name}</div><div>${r.text}</div>`));
      else body.append(el('div', 'relic unknown', `Somewhere in ${REGIONS[r.region].name}. Clean half of it and watch for a glinting dust pile.`));
    }
    h3('Log');
    for (const l of state.log) {
      const line = el('div', 'log-line');
      line.append(el('time', '', fmtTime(l.t)), document.createTextNode(l.text));
      body.append(line);
    }
  }
  body.scrollTop = scroll;
}

function renderMap(body: HTMLElement) {
  const wrap = el('div', 'map-wrap');
  const canvas = document.createElement('canvas');
  canvas.className = 'map-canvas';
  canvas.width = canvas.height = 640;
  wrap.append(canvas, el('div', 'map-hint', 'Drag to turn the planet. White dot: you. Orange: the Base. Green: stations. Purple: filters. Faint: empty pads.'));
  const hab = S.habitability(state);
  wrap.append(el('div', 'chart-card', `<div class="kicker">Habitability ${hab.toFixed(1)}%</div>${progressChart(state)}<div class="chart-legend"><span><i style="background:${SERIES.ground}"></i>Ground clean</span>${S.hasTool(state, 'scrubber') ? `<span><i style="background:${SERIES.sky}"></i>Sky clear</span>` : ''}${S.hasTool(state, 'tiller') ? `<span><i style="background:${SERIES.grass}"></i>Grass</span>` : ''}</div><div class="stats" id="chartRead"></div>`));
  wrap.append(el('h3', '', 'Regions'));
  wrap.append(el('div', 'map-wrap', regionCards(state)));
  body.append(wrap);
  const redraw = () => drawGlobe(canvas, state, state.player.p);
  attachDrag(canvas, redraw);
  attachChartHover(wrap, wrap.querySelector('#chartRead')!);
  mapCanvas = canvas;
  mapDrawn = performance.now();
  redraw();
}

function setText(root: ParentNode, key: string, text: string) {
  const n = root.querySelector<HTMLElement>(`[data-v="${key}"]`);
  if (n && n.textContent !== text) n.textContent = text;
}

const GEAR_UNIT: Record<GearId, string> = { suction: ' dust/s', tank: ' dust', nozzle: ' m reach', speed: ' m/s', refine: ' Matter per dust', rotor: ' m/s', scrub: ' cloud/s', tiller: ' patches/s', bag: ' seed and water' };

function updateSheet() {
  if (!sheet) return;
  // Walked away from the rack, bench or panel: close it.
  if (sheetSpot && spot !== sheetSpot) { closeSheet(); return; }
  if (sheet.kind === 'map' && mapCanvas && performance.now() - mapDrawn > 800) { mapDrawn = performance.now(); drawGlobe(mapCanvas, state, state.player.p); }
  const price = (b: HTMLElement, cost: number, can = true, maxed = false) => {
    b.classList.toggle('can', can && !maxed && cost <= state.matter);
    b.classList.toggle('done', maxed);
    setText(b, 'cost', maxed ? 'MAX' : `${fmt(cost)} Matter`);
  };
  $('sheetBody').querySelectorAll<HTMLButtonElement>('.item').forEach((b) => {
    const [kind, a, c] = b.dataset.item!.split(':');
    if (kind === 'gear') {
      const g = a as GearId;
      const maxed = S.gearMaxed(state, g);
      price(b, S.gearCost(state, g), true, maxed);
      setText(b, 'lvl', String(state.gear[g]));
      const now = gearEffect[g](state.gear[g]);
      const next = gearEffect[g](state.gear[g] + 1);
      setText(b, 'info', maxed ? `${fmt(now)}${GEAR_UNIT[g]} · max level` : `${fmt(now)} → ${fmt(next)}${GEAR_UNIT[g]}`);
    } else if (kind === 'tool') {
      const t = a as ToolId;
      const held = state.tool === t;
      b.classList.toggle('can', S.hasTool(state, t) && !held);
      b.classList.toggle('done', held);
      setText(b, 'cost', !S.hasTool(state, t) ? 'Locked' : held ? 'In hand' : 'Take');
      if (t === 'seeds' || t === 'can') setText(b, 'info', S.hasTool(state, t) ? `Holds ${fmt(S.refillCap(state))}` : '');
    } else if (kind === 'module') {
      price(b, MODULES.find((x) => x.id === a)!.cost);
    } else if (kind === 'tech') {
      const t = TECH.find((x) => x.id === a)!;
      price(b, t.cost, !t.needs || S.hasTool(state, t.needs));
    } else if (kind === 'bot') {
      const r = Number(a);
      price(b, botCost(r, state.care[r].bots));
      setText(b, 'count', `${state.care[r].bots}/${BOT_CAP}`);
    } else if (kind === 'botup') {
      const r = Number(a), w = c as BotUpgrade;
      const l = state.care[r][w];
      price(b, botUpgradeCost(r, w, l), true, l >= BOT_UPGRADE_MAX);
      setText(b, 'lvl', String(l));
    } else if (kind === 'job') {
      const r = Number(a);
      const j = BOT_JOBS.find((x) => x.id === (c as BotJob))!;
      price(b, botJobCost(r, j.cost), S.hasTool(state, j.needs));
    } else if (kind === 'pad') {
      const k = Number(a);
      const chk = S.padCheck(state, k);
      price(b, S.padCost(state, k), chk === 'ok' || chk === 'cost');
      setText(b, 'info', chk === 'dusty' ? `${Math.floor(S.padCleanShare(state, k) * 100)}% of the pad is clean` : '');
    }
  });
}

// ---------------------------------------------------------------- HUD

const spotLabel = (sp: Spot) => {
  if (sp.kind === 'filter') {
    const b = state.buildings[sp.building!];
    return `Empty filter · ${Math.round(b.clog * 100)}%`;
  }
  if (sp.kind === 'pad') return S.padReady(state, sp.pad!) ? `Build ${PADS[sp.pad!].kind === 'station' ? 'Station' : 'Filter'}` : `${sp.label} · ${Math.floor(S.padCleanShare(state, sp.pad!) * 100)}% clean`;
  if (sp.kind === 'panel' && !S.hasModule(state, sp.id)) return `${sp.label} (dark)`;
  return sp.label;
};

function updateHud(homeAngle: number, homeDistance: number) {
  const hab = S.habitability(state);
  $('habFill').style.width = `${Math.min(100, hab)}%`;
  $('habPct').textContent = `${hab.toFixed(1)}%`;
  const plain = S.regionStages(state, 0);
  $('nextGoal').textContent = !S.hasTool(state, 'scrubber')
    ? `Clean the Landing Plain: ${Math.floor(plain.ground * 100)}% of ${Math.round(50)}% to unlock the Air Scrubber`
    : !S.hasTool(state, 'tiller') ? 'Make a region stable to unlock planting: clean ground and a clear sky'
      : `Grow grass: ${(S.grassShare(state) * 100).toFixed(1)}% of the planet is green`;
  $('habMark').hidden = true;

  const ci = (id: string, fallback: string) => icon(id) ? `<img class="ci" alt="" src="${icon(id)}" />` : `<i style="background:${fallback}"></i>`;
  const chips = [`<div class="chip">${ci('hud_matter', 'var(--good)')}<b>${fmt(state.matter)}</b><small>Matter</small></div>`];
  if (S.hasTool(state, 'seeds')) chips.push(`<div class="chip">${ci('tool_seeds', '#d9c25a')}<b>${fmt(state.seeds)}</b><small>seed</small></div>`);
  if (S.hasTool(state, 'can')) chips.push(`<div class="chip">${ci('tool_can', 'var(--water)')}<b>${fmt(state.water)}</b><small>water</small></div>`);
  const html = chips.join('');
  if ($('chips').innerHTML !== html) $('chips').innerHTML = html;

  const cap = S.tankCap(state);
  const full = state.tank >= cap * 0.999;
  $('tankFill').style.width = `${(state.tank / cap) * 100}%`;
  $('tankText').textContent = `${fmt(state.tank)} / ${fmt(cap)}`;
  $('tankBox').classList.toggle('full', full);
  $('tankBox').hidden = !(state.tool === 'vacuum' || state.tool === 'scrubber' || state.tank > 0);

  // The big button shows the tool in your hands.
  const t = state.tool ? tool(state.tool) : null;
  const ub = t ? `${icon('tool_' + t.id) ? `<img alt="" src="${icon('tool_' + t.id)}" />` : ''}<span>${t.short}</span>` : '<span>EMPTY</span>';
  if (useBtn.dataset.tool !== (state.tool ?? '')) { useBtn.dataset.tool = state.tool ?? ''; useBtn.innerHTML = ub; useBtn.style.setProperty('--tool', t?.color ?? '#8d8aa6'); }

  const act = $('actBtn');
  act.hidden = !spot;
  if (spot) {
    const label = `${touch ? '' : 'E · '}${spotLabel(spot)}`;
    if (act.textContent !== label) act.textContent = label;
  }

  const pills: string[] = [];
  if (S.frenzy(state) > 1) pills.push(`<div class="status-pill" style="color:var(--warn)">Meteor surge x7 · ${Math.ceil(state.frenzyUntil - state.playTime)}s</div>`);
  if (world.meteorActive) pills.push('<div class="status-pill" style="color:var(--warn)">Meteor shard nearby! Find the light</div>');
  const ph = pills.join('');
  if ($('status').innerHTML !== ph) $('status').innerHTML = ph;

  const courier = S.hasModule(state, 'drone');
  const showArrow = !atHome && (full || (state.tank > cap * 0.6 && homeDistance > 10)) && !courier;
  if (courier && state.drone.mode === 'out') {
    const d = Math.acos(Math.max(-1, Math.min(1, state.drone.p[0] * state.player.p[0] + state.drone.p[1] * state.player.p[1] + state.drone.p[2] * state.player.p[2]))) * 42;
    $('tankText').textContent = `drone ${Math.round(d)} m away`;
  }
  $('homeArrow').hidden = !showArrow;
  if (showArrow) {
    ($('homeArrow').firstElementChild as HTMLElement).style.transform = `rotate(${homeAngle}rad)`;
    $('homeText').textContent = `Home ${Math.round(homeDistance)} m`;
  }
  $('mapBtn').hidden = !S.hasModule(state, 'map');

  // Where am I, and how is this region doing?
  const stable = S.regionStable(state, currentRegion);
  const warn = (state.tool === 'seeds' || state.tool === 'tiller') && !stable ? ' · <span class="warn">not stable: seed will get sick</span>' : '';
  const tag = `<div class="tag-top"><b>${REGIONS[currentRegion].name}</b>${S.automated(state, currentRegion) ? ' · <span class="ok">looks after itself</span>' : stable && S.hasTool(state, 'tiller') ? ' · <span class="ok">stable</span>' : ''}${warn}</div>${stageBars(state, currentRegion, true)}`;
  if ($('regionTag').innerHTML !== tag) $('regionTag').innerHTML = tag;

  const hint = full && !courier ? 'Tank full! Follow the arrow home to empty it'
    : full ? 'Tank full. The courier drone is on its way'
      : !state.tool ? (atHome ? 'Walk to the Tool Rack and pick up the Vacuum' : 'Your hands are empty: pick up a tool at a Tool Rack')
        : spot ? (touch ? `Tap the button: ${spotLabel(spot)}` : `Press E: ${spotLabel(spot)}`)
          : state.totalDust < 30 ? (touch ? 'Walk out the door and hold the big button to vacuum' : 'Walk out the door and hold Space to vacuum')
            : state.tool !== 'scrubber' && S.hasTool(state, 'scrubber') && !state.flags.usedScrub ? 'The Air Scrubber is on the Tool Rack'
              : state.tool === 'scrubber' && !state.flags.usedScrub ? 'Stand under a brown dust cloud and hold to pull it down'
                : S.hasTool(state, 'tiller') && !state.flags.usedTill ? 'The Tiller, Seed Bag and Watering Can are on the Tool Rack'
                  : regionNext(state, currentRegion);
  if ($('hint').textContent !== hint) $('hint').textContent = hint;
}

// ---------------------------------------------------------------- milestones & events

function checkMilestones() {
  const hit = (id: string, ok: boolean) => { if (ok) hitMilestone(id); };
  hit('clearsky', S.skyClear(state, 0) >= 0.99);
  hit('automated', REGIONS.some((_, r) => S.automated(state, r)));
  hit('plainGreen', S.regionStages(state, 0).grass >= 0.95);
  hit('bluesky', REGIONS.every((_, r) => S.skyClear(state, r) >= 0.99));
  hit('allGreen', S.grassShare(state) >= 0.95);
  if (audio.layer !== musicLayer()) audio.layer = musicLayer();
}

let workSound = 0;
let idleUse = 0;
let fullNoted = false;
let atHome = true;
let nextMeteor = state.playTime + 120 + Math.random() * 120;
let nextRelicTry = state.playTime + 30;

function handle(ev: ReturnType<World['update']>, events: string[], dt: number) {
  spot = ev.spot;
  atHome = ev.atHome;
  workSound -= dt;
  if (ev.used > 0) {
    if (state.tool === 'vacuum') once('firstSuck', () => log('firstSuck'));
    if (state.tool === 'scrubber') state.flags.usedScrub = true;
    if (state.tool === 'tiller') state.flags.usedTill = true;
    if (workSound <= 0) { sfx('tap'); workSound = state.tool === 'vacuum' ? 0.28 : 0.2; }
  }
  if (input.use && !state.tool) nag('empty', 'Your hands are empty. Pick up a tool at a Tool Rack.');
  if (ev.layer) {
    if (workSound <= 0.1) { sfx('refine'); workSound = 0.3; }
    once('layers', () => { log('layers'); toast('Thick dust! It comes up one layer at a time, a little lighter each time.', 4500); });
  }
  if (ev.noCloud) nag('noCloud', 'No dust cloud overhead. Walk under a brown cloud.');
  if (ev.empty) nag('emptyBag', ev.empty === 'seeds' ? 'Seed Bag empty. Refill it at a Tool Rack.' : 'Watering Can empty. Refill it at a Tool Rack.');
  idleUse = ev.nothing && input.use ? idleUse + dt : 0;
  if (idleUse > 0.8) {
    const what = { vacuum: 'No dust here.', scrubber: '', tiller: 'Nothing to till here. The Tiller works on clean, bare ground.', seeds: 'Nothing to sow here. Till the ground first.', can: 'Nothing to water here. Sow seed first.' }[state.tool ?? 'vacuum'];
    if (what) nag('nothing', what, 8);
  }
  if (ev.sick > 0) {
    sfx('deny');
    nag('sick', 'The seed came up sick. This region is not stable yet.', 6, 3500);
    once('sickNote', () => { log('sick'); hitMilestone('sick'); });
  }
  if (ev.tankFull && !fullNoted && !S.hasModule(state, 'drone')) {
    fullNoted = true;
    sfx('full');
    once('tankFull', () => log('tankFull'));
  }
  if (state.tank < S.tankCap(state)) fullNoted = false;
  depositTimer -= dt;
  if (ev.deposited > 0) pendingDeposit += ev.deposited;
  if (pendingDeposit > 0 && depositTimer <= 0) {
    sfx('refine');
    floatText(`+${fmt(pendingDeposit)} Matter`);
    pendingDeposit = 0;
    depositTimer = 1.5;
  }
  if (ev.deposited > 0) once('firstDeposit', () => { log('firstDeposit'); toast('Spend Matter at the Workbench and the panels inside the Base', 4000); });
  if (ev.region !== currentRegion) {
    currentRegion = ev.region;
    regionSettle = 2.5;
  }
  if (regionSettle > 0 && (regionSettle -= dt) <= 0 && performance.now() - (regionToasted[currentRegion] ?? -1e9) > 90_000) {
    regionToasted[currentRegion] = performance.now();
    const reg = REGIONS[currentRegion];
    const thick = S.thickness(currentRegion);
    toast(`${reg.name} · ${reg.blurb}${thick > 1.3 ? ` Thick dust here: up to ${[3, 3, 3, 5, 5, 7, 7][currentRegion]} layers.` : ''}`, 4000);
  }
  if (ev.sectionCleared !== undefined) {
    sfx('upgrade');
    floatText('Section clean!', 'var(--warn)');
  }
  if (ev.relic) {
    state.relics.push(ev.relic);
    log('relic', `Relic found: ${RELICS.find((r) => r.id === ev.relic)!.name}.`);
    relicModal(ev.relic);
  }
  if (ev.meteor) {
    sfx('meteor');
    if (Math.random() < 0.5) {
      state.frenzyUntil = state.playTime + 60;
      toast('Meteor surge: everything x7 for 60 seconds');
    } else {
      const gain = Math.max(40, state.matter * 0.08 + S.gearCost(state, 'suction') * 0.5);
      state.matter += gain;
      state.totalMatter += gain;
      floatText(`+${fmt(gain)} Matter`, 'var(--warn)');
    }
  }
  for (const e of events) {
    if (e === 'scrubber') { log('scrubber'); hitMilestone('scrubber'); sheetKey = ''; }
    if (e === 'stable') { log('stable'); hitMilestone('stable'); sheetKey = ''; }
    if (e === 'grass') once('firstGrass', () => { log('firstGrass'); hitMilestone('firstGrass'); });
    if (e === 'clog') { once('clog', () => log('clog')); nag('clog', 'An Air Filter is clogged. Empty it, or teach the bots Filter Duty.', 30, 4000); }
    if (e === 'droneOut') toast('Tank full. The courier drone is on its way to you.');
    if (e === 'dronePick') { sfx('refine'); floatText('Drone took the dust', 'var(--good)'); }
    if (e === 'courier') sfx('refine');
  }
  if (state.playTime > nextMeteor) {
    world.dropMeteor();
    sfx('meteor');
    toast('A meteor shard fell nearby! Look for the pillar of light');
    nextMeteor = state.playTime + 150 + Math.random() * 150;
  }
  if (state.playTime > nextRelicTry) {
    nextRelicTry = state.playTime + 45;
    // Each region hides one relic, once it is a little under half clean.
    const left = RELICS.find((r) => !state.relics.includes(r.id) && S.regionStages(state, r.region).ground >= 0.4);
    if (left && world.hideRelic(left.id, left.region)) once('relicHint_' + left.id, () => toast(`Something glints in a dust pile in ${REGIONS[left.region].name}...`, 4000));
  }
}

// ---------------------------------------------------------------- loop

let last = performance.now();
let uiTimer = 0;
let saveTimer = 0;
let hiddenAt = 0;
let lastHome = { a: 0, d: 0 };

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  readInput();
  if (overlayOpen) { input.moveX = input.moveY = 0; input.use = false; }
  const events: string[] = [];
  if (!(isNew && state.log.length === 0)) S.tick(state, dt, events);
  const ev = world.update(dt, input, state);
  lastHome = { a: ev.homeAngle, d: ev.homeDistance };
  handle(ev, events, dt);
  uiTimer += dt;
  if (uiTimer > 0.1) {
    uiTimer = 0;
    updateHud(lastHome.a, lastHome.d);
    renderSheet();
    updateSheet();
    checkMilestones();
  }
  saveTimer += dt;
  if (saveTimer > 30) { saveTimer = 0; persist(); }
  requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    persist();
    audio.suspend(true);
    keys.clear();
  } else {
    audio.suspend(false);
    const away = (Date.now() - hiddenAt) / 1000;
    if (hiddenAt && away > 60) welcomeBackModal(S.applyOffline(state, away));
    else if (hiddenAt && away > 1) S.tick(state, away);
    hiddenAt = 0;
    last = performance.now();
  }
});
window.addEventListener('pagehide', persist);

// ---------------------------------------------------------------- boot

world.update(0, input, state);
if (isNew) introModal();
else {
  const away = (Date.now() - state.lastSave) / 1000;
  if (away > 60) welcomeBackModal(S.applyOffline(state, away));
}
if (!world.ok) toast('Your browser could not start 3D graphics (WebGL is off).', 6000);
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && import.meta.env.PROD && !import.meta.env.VITE_SINGLEFILE) {
  import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => undefined);
}

// Test hook for automated checks (no effect on play).
(window as unknown as { __game: unknown }).__game = { get state() { return state; }, S, world };
