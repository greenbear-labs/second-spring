import '@fontsource/fredoka/400.css';
import '@fontsource/fredoka/600.css';
import './style.css';
import { GEAR, KIND_UNIT, LOG_LINES, MACHINES, MILESTONES, PHASE_UNLOCK, RELICS, TECH, WATER_LAYERS, gearEffect } from './data.ts';
import type { GearId, MilestoneDef } from './data.ts';
import * as S from './sim.ts';
import type { GameState } from './sim.ts';
import { World, renderMachineIcons } from './world.ts';
import { loadModels } from './models.ts';
import type { Input } from './world.ts';
import { GameAudio } from './audio.ts';
import type { Sfx } from './audio.ts';
import { icon, setIcons } from './icons.ts';
import { fmt, fmtTime } from './format.ts';
import { load, save, exportSave, importSave, wipe } from './save.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = (tag: string, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const touch = matchMedia('(pointer: coarse)').matches;

let state: GameState = load() ?? S.newState();
const isNew = state.playTime === 0 && state.totalDust === 0;
let leaving = false;
const persist = () => { if (!leaving) save(state); };

const audio = new GameAudio();
audio.musicOn = state.settings.music;
audio.sfxOn = state.settings.sfx;
audio.layer = state.flags.phase3 ? 3 : state.flags.phase2 ? 2 : 1;
const sfx = (k: Sfx) => audio.sfx(k);
await loadModels();
setIcons(renderMachineIcons(MACHINES.map((m) => m.id)));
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
function toast(text: string, ms = 2600) {
  const t = el('div', 'toast', text);
  $('toast').append(t);
  setTimeout(() => t.remove(), ms);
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
  ? '<div class="controls"><b>Joystick</b><span>Push up to walk, sideways to turn</span><b>VAC</b><span>Hold to vacuum dust in front of you</span><b>Base</b><span>Walk home to unload your tank and shop</span></div>'
  : '<div class="controls"><b>W A S D</b><span>Walk and turn (arrow keys work too)</span><b>Space</b><span>Hold to vacuum dust in front of you</span><b>E</b><span>Open the Base shop when you are home</span><b>B</b><span>Build menu, once you can make air or water</span></div>';

function introModal() {
  showModal((m, close) => {
    m.innerHTML = `
      <div class="kicker">Ship log, day 1</div>
      <h2>GARDENER online</h2>
      <p>You have landed on a dead, dusty little world. One instruction is stored in your memory: <b>make it live</b>.</p>
      <p>Vacuum the dust piles, carry your full tank back to the Base, and turn the dust into Matter for upgrades and machines.</p>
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
      r.dust > 0 ? `<li><b>${fmt(r.dust)}</b> dust cleared by your machines</li>` : '',
      r.o2 > 0 ? `<li><b>${fmt(r.o2)}</b> oxygen released</li>` : '',
      r.water > 0 ? `<li><b>${fmt(r.water)}</b> water made</li>` : '',
    ].join('');
    m.innerHTML = `
      <img class="shot" alt="" src="${world.snapshot()}" />
      <div class="kicker">While you were away · ${fmtTime(r.seconds)}</div>
      <h2>${escapeHtml(state.planetName)} kept working</h2>
      <ul>${gained || '<li>Nothing yet. Helper machines keep working while you are away.</li>'}</ul>
      <p>Habitability <b>${r.habBefore.toFixed(1)}%</b> → <b>${r.habAfter.toFixed(1)}%</b></p>
      ${r.seconds > 2 * 3600 ? '<p class="stats">Machines work at full speed for 2 hours away, then half speed, up to 12 hours.</p>' : ''}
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

const input: Input = { moveX: 0, moveY: 0, suck: false };
const keys = new Set<string>();
let stick = { x: 0, y: 0 };
let suckHeld = false;
let mouseSuck = false;

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
  keys.add(e.code);
  audio.start();
  if (e.code === 'Space') e.preventDefault();
  if (e.code === 'KeyE' && nearBase) openSheet('base');
  if (e.code === 'KeyB' && state.flags.phase2) openSheet('build');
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

const suckBtn = $('suckBtn');
suckBtn.addEventListener('pointerdown', (e) => { audio.start(); suckBtn.setPointerCapture(e.pointerId); suckHeld = true; });
const suckEnd = () => { suckHeld = false; };
suckBtn.addEventListener('pointerup', suckEnd);
suckBtn.addEventListener('pointercancel', suckEnd);
suckBtn.addEventListener('contextmenu', (e) => e.preventDefault());
const view = $('view');
view.addEventListener('pointerdown', (e) => { audio.start(); if (e.pointerType === 'mouse') { mouseSuck = true; view.setPointerCapture(e.pointerId); } });
view.addEventListener('pointerup', () => { mouseSuck = false; });

function readInput() {
  const k = (...codes: string[]) => codes.some((c) => keys.has(c));
  const kx = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
  const ky = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0);
  input.moveX = kx || stick.x;
  input.moveY = ky || (Math.abs(stick.y) > 0.15 ? stick.y : 0);
  input.suck = suckHeld || mouseSuck || k('Space', 'KeyJ');
  suckBtn.classList.toggle('on', input.suck);
}

$('baseBtn').addEventListener('click', () => { audio.start(); openSheet('base'); });
$('buildBtn').addEventListener('click', () => { audio.start(); openSheet('build'); });
$('sheetClose').addEventListener('click', () => closeSheet());
$('settingsBtn').addEventListener('click', () => { audio.start(); settingsModal(); });
$('logBtn').addEventListener('click', () => { audio.start(); openSheet('log'); });

// ---------------------------------------------------------------- shop sheets

type Sheet = 'base' | 'build' | 'log' | null;
let sheet: Sheet = null;
let sheetKey = '';
let nearBase = false;

function openSheet(which: Exclude<Sheet, null>) {
  if (which === 'base' && !nearBase) { toast('Walk back to the Base to shop'); return; }
  sheet = which;
  sheetKey = '';
  $('sheet').hidden = false;
  document.documentElement.style.setProperty('--accent', which === 'build' ? 'var(--air)' : which === 'log' ? 'var(--warn)' : 'var(--dust)');
}
function closeSheet() { sheet = null; $('sheet').hidden = true; }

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

function renderSheet() {
  if (!sheet) return;
  const key = [sheet, state.tech.join(), state.flags.phase2, state.flags.phase3, Object.values(state.machines).join(), state.relics.length, state.log.length].join('|');
  if (key === sheetKey) return;
  sheetKey = key;
  const body = $('sheetBody');
  const scroll = body.scrollTop;
  body.innerHTML = '';
  if (sheet === 'base') {
    $('sheetTitle').textContent = 'Base';
    body.append(el('h3', '', 'Your gear'));
    for (const g of GEAR) {
      body.append(itemButton({
        lvl: String(state.gear[g.id]), name: g.name, desc: g.desc, data: 'gear:' + g.id,
        onBuy: () => S.buyGear(state, g.id), sound: 'upgrade',
      }));
    }
    body.append(el('h3', '', 'Helper machines'));
    for (const m of MACHINES.filter((x) => x.kind === 'helper')) {
      body.append(itemButton({
        icon: icon(m.id), name: m.name, desc: m.desc, data: 'machine:' + m.id,
        onBuy: () => {
          const ok = S.buyMachine(state, m.id);
          if (ok && m.id === 'crawler') once('firstHelper', () => log('firstHelper'));
          return ok;
        },
      }));
    }
    const techs = TECH.filter((t) => S.phaseUnlocked(state, t.phase) && !S.hasTech(state, t.id));
    if (techs.length) {
      body.append(el('h3', '', 'Research'));
      for (const t of techs) {
        body.append(itemButton({
          lvl: '★', name: t.name, desc: t.desc, data: 'tech:' + t.id, sound: 'upgrade',
          onBuy: () => {
            const ok = S.buyTech(state, t.id);
            if (ok) { toast(`${t.name} ready`); if (t.id === 'courier') log('courier'); }
            return ok;
          },
        }));
      }
    }
  } else if (sheet === 'build') {
    $('sheetTitle').textContent = 'Build here';
    body.append(el('p', 'stats', 'Machines are built right in front of you. They keep working forever, even while you are away.'));
    if (state.flags.phase3) {
      body.append(el('h3', '', 'Where the water goes'));
      body.append(splitControls());
      body.append(el('h3', '', 'Water machines'));
      for (const m of MACHINES.filter((x) => x.kind === 'water')) body.append(buildButton(m.id));
    }
    body.append(el('h3', '', 'Oxygen stations'));
    for (const m of MACHINES.filter((x) => x.kind === 'station')) body.append(buildButton(m.id));
  } else {
    $('sheetTitle').textContent = 'Ship log';
    const found = state.relics.length;
    body.append(el('h3', '', `Relics · ${found} of ${RELICS.length} · +${found * 5}% to everything`));
    for (const r of RELICS) {
      if (state.relics.includes(r.id)) body.append(el('div', 'relic', `<div class="name">${r.name}</div><div>${r.text}</div>`));
      else body.append(el('div', 'relic unknown', S.phaseUnlocked(state, r.phase) ? 'Still buried. Watch for a glinting dust pile.' : 'Unknown.'));
    }
    body.append(el('h3', '', 'Log'));
    for (const l of state.log) {
      const line = el('div', 'log-line');
      line.append(el('time', '', fmtTime(l.t)), document.createTextNode(l.text));
      body.append(line);
    }
  }
  body.scrollTop = scroll;
}

function buildButton(id: string) {
  const m = S.machine(id);
  return itemButton({
    icon: icon(m.id), name: m.name, desc: m.desc, data: 'machine:' + m.id,
    onBuy: () => {
      const ok = S.buyMachine(state, m.id, world.buildSpot());
      if (ok) {
        if (m.kind === 'water') once('firstWater', () => { log('firstWater'); log('split'); });
        else once('firstStation', () => log('firstStation'));
        toast(`${m.name} built`);
      }
      return ok;
    },
  });
}

/** Three sliders that share new water between lakes, soil and clouds. */
function splitControls() {
  const box = el('div', 'split');
  for (const l of WATER_LAYERS) {
    const row = el('label', 'split-row');
    row.innerHTML = `<span class="name">${l.name}</span>
      <input type="range" min="0" max="100" step="1" value="${state.split[l.id]}" aria-label="${l.name} share" />
      <span class="pct" data-split="${l.id}"></span>
      <span class="bonus" data-level="${l.id}"></span>`;
    row.querySelector('input')!.addEventListener('input', (e) => {
      state.split[l.id] = Number((e.target as HTMLInputElement).value);
      updateSplit();
    });
    box.append(row);
  }
  return box;
}

function updateSplit() {
  const sh = S.splitShares(state);
  for (const l of WATER_LAYERS) {
    const p = document.querySelector<HTMLElement>(`[data-split="${l.id}"]`);
    if (p) p.textContent = `${Math.round(sh[l.id] * 100)}%`;
    const b = document.querySelector<HTMLElement>(`[data-level="${l.id}"]`);
    const lv = S.waterLevel(state, l.id);
    if (b) b.textContent = `${Math.round(lv * 100)}% full · +${Math.round(lv * 100)}% ${l.bonus}`;
  }
}

function setText(root: ParentNode, key: string, text: string) {
  const n = root.querySelector<HTMLElement>(`[data-v="${key}"]`);
  if (n && n.textContent !== text) n.textContent = text;
}

function updateSheet() {
  if (!sheet) return;
  if (sheet === 'base' && !nearBase) { closeSheet(); return; }
  if (sheet === 'build') updateSplit();
  $('sheetBody').querySelectorAll<HTMLButtonElement>('.item').forEach((b) => {
    const [kind, id] = b.dataset.item!.split(':');
    if (kind === 'gear') {
      const g = id as GearId;
      const maxed = S.gearMaxed(state, g);
      const cost = S.gearCost(state, g);
      b.classList.toggle('can', !maxed && cost <= state.matter);
      b.classList.toggle('done', maxed);
      setText(b, 'lvl', String(state.gear[g]));
      const now = gearEffect[g](state.gear[g]);
      const next = gearEffect[g](state.gear[g] + 1);
      const unit = { suction: ' dust/s', tank: ' dust', nozzle: ' m reach', speed: ' m/s', refine: ' Matter per dust' }[g];
      setText(b, 'info', maxed ? `${fmt(now)}${unit} · max level` : `${fmt(now)} → ${fmt(next)}${unit}`);
      setText(b, 'cost', maxed ? 'MAX' : `${fmt(cost)} Matter`);
    } else if (kind === 'machine') {
      const def = S.machine(id);
      const have = S.count(state, id);
      const cost = S.machineCost(def, have);
      b.classList.toggle('can', cost <= state.matter);
      setText(b, 'count', String(have));
      setText(b, 'cost', `${fmt(cost)} Matter`);
      const unit = KIND_UNIT[def.kind];
      const nd = S.nextDoubling(have);
      setText(b, 'info', `${have ? `${fmt(S.machineRate(state, id))} ${unit} total` : `${fmt(def.rate)} ${unit} each`}${nd ? ` · x2 at ${nd}` : ''}`);
    } else if (kind === 'tech') {
      const t = TECH.find((x) => x.id === id)!;
      b.classList.toggle('can', t.cost <= state.matter);
      setText(b, 'cost', `${fmt(t.cost)} Matter`);
    }
  });
}

// ---------------------------------------------------------------- HUD

function updateHud(homeAngle: number, homeDistance: number) {
  const hab = S.habitability(state);
  $('habFill').style.width = `${Math.min(100, hab)}%`;
  $('habPct').textContent = `${hab.toFixed(1)}%`;
  $('habMark').style.left = `${!state.flags.phase2 ? PHASE_UNLOCK[2] : !state.flags.phase3 ? PHASE_UNLOCK[3] : PHASE_UNLOCK[4]}%`;
  $('nextGoal').textContent = !state.flags.phase2
    ? `Clear dust to reach ${PHASE_UNLOCK[2]}% and unlock Make Air`
    : !state.flags.phase3 ? `Reach ${PHASE_UNLOCK[3]}% to unlock Bring Water`
      : hab < PHASE_UNLOCK[4] ? `Reach ${PHASE_UNLOCK[4]}%: Grow Green comes in the next build` : 'Build goal reached! Fill the lakes, soil and sky (50%)';

  const rate = S.helperDustRate(state) * S.refineYield(state);
  const chips = [`<div class="chip"><i style="background:var(--good)"></i><b>${fmt(state.matter)}</b><small>Matter${rate ? ` +${fmt(rate)}/s` : ''}</small></div>`];
  if (state.flags.phase2) chips.push(`<div class="chip"><i style="background:var(--air)"></i><b>${fmt(state.totalO2)}</b><small>O2${S.o2Rate(state) ? ` +${fmt(S.o2Rate(state))}/s` : ''}</small></div>`);
  if (state.flags.phase3) chips.push(`<div class="chip"><i style="background:var(--water)"></i><b>${fmt(S.totalWater(state))}</b><small>Water${S.waterRate(state) ? ` +${fmt(S.waterRate(state))}/s` : ''}</small></div>`);
  const html = chips.join('');
  if ($('chips').innerHTML !== html) $('chips').innerHTML = html;

  const cap = S.tankCap(state);
  const full = state.tank >= cap;
  $('tankFill').style.width = `${(state.tank / cap) * 100}%`;
  $('tankText').textContent = `${fmt(state.tank)} / ${fmt(cap)}`;
  $('tankBox').classList.toggle('full', full);

  const pills: string[] = [];
  if (S.frenzy(state) > 1) pills.push(`<div class="status-pill" style="color:var(--warn)">Meteor surge x7 · ${Math.ceil(state.frenzyUntil - state.playTime)}s</div>`);
  if (world.meteorActive) pills.push('<div class="status-pill" style="color:var(--warn)">Meteor shard nearby! Find the light</div>');
  const ph = pills.join('');
  if ($('status').innerHTML !== ph) $('status').innerHTML = ph;

  const showArrow = !nearBase && (full || (state.tank > cap * 0.6 && homeDistance > 10)) && !S.hasTech(state, 'courier');
  $('homeArrow').hidden = !showArrow;
  if (showArrow) {
    ($('homeArrow').firstElementChild as HTMLElement).style.transform = `rotate(${homeAngle}rad)`;
    $('homeText').textContent = `Base ${Math.round(homeDistance)} m`;
  }
  $('baseBtn').hidden = !nearBase;
  $('buildBtn').hidden = !state.flags.phase2;

  const hint = full && !S.hasTech(state, 'courier') ? 'Tank full! Follow the arrow back to Base'
    : nearBase ? (touch ? 'Tap Base to upgrade and buy machines' : 'Press E to open the Base shop')
      : state.totalDust < 30 ? (touch ? 'Walk to a dust pile and hold VAC' : 'Walk to a dust pile with WASD and hold Space')
        : state.flags.phase2 && !state.stations.length ? (touch ? 'Tap Build to place an oxygen station' : 'Press B to place an oxygen station')
          : state.flags.phase3 && !MACHINES.some((m) => m.kind === 'water' && S.count(state, m.id)) ? (touch ? 'Tap Build to place an Ice Melter' : 'Press B to place an Ice Melter') : '';
  if ($('hint').textContent !== hint) $('hint').textContent = hint;
}

// ---------------------------------------------------------------- milestones & events

function checkMilestones() {
  const g = S.groundCleared(state);
  const a = S.atmosphere(state);
  const hit = (id: string, ok: boolean) => {
    if (!ok || state.milestones.includes(id)) return;
    state.milestones.push(id);
    log(id, `Milestone: ${MILESTONES[id].title}.`);
    milestoneModal(MILESTONES[id]);
  };
  hit('ground50', g >= 0.5);
  hit('clearsky', a >= 0.25);
  hit('ground100', g >= 1);
  hit('bluesky', a >= 1);
  if (state.flags.phase3 && !state.milestones.includes('phase3')) {
    log('phase3');
    audio.layer = 3;
    sheetKey = '';
  }
  hit('phase3', !!state.flags.phase3);
  hit('firstlake', S.waterLevel(state, 'lakes') >= 0.2);
  hit('rain', S.waterLevel(state, 'clouds') >= 0.3);
  hit('proto2', S.habitability(state) >= PHASE_UNLOCK[4]);
  if (state.flags.phase2 && a >= 0.1) once('signal', () => log('signal'));
}

let suckSound = 0;
let fullNoted = false;
let nextMeteor = state.playTime + 120 + Math.random() * 120;
let nextRelicTry = state.playTime + 90;

function handle(ev: ReturnType<World['update']>, events: string[], dt: number) {
  if (ev.sucked > 0) {
    once('firstSuck', () => log('firstSuck'));
    suckSound -= dt;
    if (suckSound <= 0) { sfx('tap'); suckSound = 0.11; }
  }
  if (ev.tankFull && !fullNoted && !S.hasTech(state, 'courier')) {
    fullNoted = true;
    sfx('full');
    once('tankFull', () => log('tankFull'));
  }
  if (state.tank < S.tankCap(state)) fullNoted = false;
  if (ev.deposited > 0) {
    sfx('refine');
    floatText(`+${fmt(ev.deposited)} Matter`);
    once('firstDeposit', () => { log('firstDeposit'); toast(touch ? 'Tap Base to spend Matter' : 'Press E to spend Matter'); });
  }
  if (ev.nearBase !== nearBase) nearBase = ev.nearBase;
  if (ev.relic) {
    state.relics.push(ev.relic);
    log('relic', `Relic found: ${RELICS.find((r) => r.id === ev.relic)!.name}.`);
    relicModal(ev.relic);
  }
  if (ev.meteor) {
    sfx('meteor');
    once('meteor', () => log('meteor'));
    if (Math.random() < 0.5) {
      state.frenzyUntil = state.playTime + 60;
      toast('Meteor surge: everything x7 for 60 seconds');
    } else {
      const gain = Math.max(40, S.helperDustRate(state, false) * S.refineYield(state) * 120 + state.matter * 0.08 + S.gearCost(state, 'suction') * 0.5);
      state.matter += gain;
      state.totalMatter += gain;
      floatText(`+${fmt(gain)} Matter`, 'var(--warn)');
    }
  }
  for (const e of events) {
    if (e === 'phase2') {
      log('phase2');
      state.milestones.push('phase2');
      milestoneModal(MILESTONES.phase2);
      audio.layer = 2;
      sheetKey = '';
    }
    if (e === 'courier') { world.launchDrone(); sfx('refine'); }
  }
  // Meteors and relics
  if (state.playTime > nextMeteor) {
    world.dropMeteor();
    sfx('meteor');
    toast('A meteor shard fell nearby! Look for the pillar of light');
    nextMeteor = state.playTime + 150 + Math.random() * 150;
  }
  if (state.playTime > nextRelicTry) {
    nextRelicTry = state.playTime + 60;
    const left = RELICS.find((r) => !state.relics.includes(r.id) && S.phaseUnlocked(state, r.phase));
    if (left) {
      world.hideRelic(left.id);
      once('relicHint_' + left.id, () => toast('Something glints in a dust pile...'));
    }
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
  if (overlayOpen) { input.moveX = input.moveY = 0; input.suck = false; }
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
