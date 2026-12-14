import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/500.css';
import './style.css';
import { GENERATORS, LOG_LINES, MILESTONES, PHASE_UNLOCK, RELICS, UPGRADES } from './data.ts';
import type { GeneratorDef, MilestoneDef } from './data.ts';
import * as S from './sim.ts';
import type { GameState } from './sim.ts';
import { Globe } from './globe.ts';
import { GameAudio } from './audio.ts';
import type { Sfx } from './audio.ts';
import { icon } from './icons.ts';
import { fmt, fmtTime } from './format.ts';
import { load, save, exportSave, importSave, wipe } from './save.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = (tag: string, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

let state: GameState = load() ?? S.newState();
/** Set just before a reload that replaced or erased the save, so the old state is not written back. */
let leaving = false;
const persist = () => { if (!leaving) save(state); };
const isNew = state.playTime === 0 && state.taps === 0;
const audio = new GameAudio();
audio.musicOn = state.settings.music;
audio.sfxOn = state.settings.sfx;
const globe = new Globe($<HTMLCanvasElement>('globe'));

type Tab = 'dust' | 'air' | 'log';
let tab: Tab = 'dust';
let seenAir = !!state.flags.seenAir;
let flash = 0;
const sfx = (k: Sfx) => audio.sfx(k);

// ---------------------------------------------------------------- log, toast

function log(key: keyof typeof LOG_LINES | string, text?: string) {
  const line = text ?? LOG_LINES[key];
  if (!line) return;
  state.log.unshift({ t: state.playTime, text: line });
  state.log.length = Math.min(state.log.length, 60);
  if (tab === 'log') structureKey = '';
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

// ---------------------------------------------------------------- overlays

const queue: (() => void)[] = [];
let overlayOpen = false;

function showModal(build: (modal: HTMLElement, close: () => void) => void, onClose?: () => void) {
  const open = () => {
    overlayOpen = true;
    const ov = $('overlay');
    ov.innerHTML = '';
    const modal = el('div', 'modal');
    const close = () => {
      ov.hidden = true;
      ov.innerHTML = '';
      overlayOpen = false;
      onClose?.();
      const next = queue.shift();
      if (next) setTimeout(next, 250);
    };
    build(modal, close);
    ov.append(modal);
    ov.hidden = false;
  };
  if (overlayOpen) queue.push(open); else open();
}

function introModal() {
  showModal((m, close) => {
    m.innerHTML = `
      <div class="kicker">Ship log, day 1</div>
      <h2>GARDENER online</h2>
      <p>You have landed on a dead, dusty world. One instruction is stored in your memory: <b>make it live</b>.</p>
      <p>Tap or hold the planet to vacuum up dust. Refine it into Matter, then build machines that do the work for you.</p>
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
      r.dust > 0 ? `<li><b>${fmt(r.dust)}</b> dust cleared</li>` : '',
      r.o2 > 0 ? `<li><b>${fmt(r.o2)}</b> oxygen released</li>` : '',
    ].join('');
    m.innerHTML = `
      <img class="shot" alt="" src="${globe.canvas.toDataURL()}" />
      <div class="kicker">While you were away · ${fmtTime(r.seconds)}</div>
      <h2>${escapeHtml(state.planetName)} kept working</h2>
      <ul>${gained || '<li>Nothing much. Build some machines first.</li>'}</ul>
      <p>Habitability <b>${r.habBefore.toFixed(1)}%</b> → <b>${r.habAfter.toFixed(1)}%</b></p>
      ${r.seconds > 2 * 3600 ? '<p class="stats">Machines work at full speed for 2 hours away, then half speed, up to 12 hours.</p>' : ''}
      <div class="row"><button class="btn primary" id="ok">Continue</button></div>`;
    m.querySelector<HTMLButtonElement>('#ok')!.onclick = () => { audio.start(); close(); };
  });
}

function milestoneModal(ms: MilestoneDef) {
  sfx('milestone');
  showModal((m, close) => {
    const shot = globe.canvas.toDataURL();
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
      <p class="stats">Every relic adds +5% to all production.</p>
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
      <p class="kicker" style="margin-top:14px">Save</p>
      <p class="stats">Your game saves itself every 30 seconds on this device. Copy the code below to back it up or move it.</p>
      <textarea id="code" spellcheck="false"></textarea>
      <div class="row">
        <button class="btn" id="copy">Copy save code</button>
        <button class="btn" id="load">Load from code</button>
        <button class="btn danger" id="wipe">Start over</button>
      </div>
      <p class="kicker" style="margin-top:14px">Stats</p>
      <p class="stats">Planet <b>${escapeHtml(state.planetName)}</b> · Played <b>${fmtTime(state.playTime)}</b> · Taps <b>${fmt(state.taps)}</b> · Dust cleared <b>${fmt(state.totalDust)}</b> · Matter made <b>${fmt(state.totalMatter)}</b></p>
      <p class="stats">Second Spring prototype, milestone 2. Music and sound are synthesised live.</p>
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
  c.width = 800; c.height = 420;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b0b1a'; g.fillRect(0, 0, 800, 420);
  g.imageSmoothingEnabled = false;
  const img = new Image();
  img.src = shot;
  await img.decode().catch(() => undefined);
  g.drawImage(img, 20, 20, 380, 380);
  g.fillStyle = '#9c97b4'; g.font = '20px "Pixelify Sans", monospace';
  g.fillText('MILESTONE', 420, 90);
  g.fillStyle = '#ffd166'; g.font = '42px "Pixelify Sans", monospace';
  g.fillText(ms.title, 420, 140);
  g.fillStyle = '#ece6d8'; g.font = '24px "Pixelify Sans", monospace';
  g.fillText(state.planetName, 420, 200);
  g.fillText(`Habitability ${S.habitability(state).toFixed(1)}%`, 420, 240);
  g.fillText(`${fmtTime(state.playTime)} played`, 420, 280);
  g.fillStyle = '#86d67f'; g.font = '28px "Pixelify Sans", monospace';
  g.fillText('Second Spring', 420, 370);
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

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// ---------------------------------------------------------------- effects

function floatText(x: number, y: number, text: string, color = '') {
  const fx = $('fx');
  const r = fx.getBoundingClientRect();
  const f = el('div', 'float', text);
  if (color) f.style.color = color;
  f.style.left = `${x - r.left}px`;
  f.style.top = `${y - r.top}px`;
  fx.append(f);
  f.animate([{ transform: 'translate(-50%, 0)', opacity: 1 }, { transform: 'translate(-50%, -48px)', opacity: 0 }],
    { duration: 800, easing: 'steps(8)' }).onfinish = () => f.remove();
}

function motes(x: number, y: number, n: number) {
  const fx = $('fx');
  const r = fx.getBoundingClientRect();
  const h = $('hopper').getBoundingClientRect();
  const tx = h.left + h.width / 2 - r.left;
  const ty = h.top + h.height / 2 - r.top;
  for (let i = 0; i < n; i++) {
    const m = el('div', 'mote');
    const sx = x - r.left + (Math.random() - 0.5) * 24;
    const sy = y - r.top + (Math.random() - 0.5) * 24;
    m.style.left = `${sx}px`;
    m.style.top = `${sy}px`;
    fx.append(m);
    m.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${tx - sx}px, ${ty - sy}px) scale(0.5)` }],
      { duration: 420 + Math.random() * 200, easing: 'ease-in', delay: i * 25 }).onfinish = () => m.remove();
  }
}

// ---------------------------------------------------------------- input

let holding = false;
let holdTimer = 0;
let lastPt = { x: 0, y: 0 };
let lastFullNote = 0;

function vacuumAt(x: number, y: number) {
  const hit = globe.hit(x, y);
  if (!hit) return;
  globe.poke(hit.x, hit.y);
  const got = S.tap(state);
  once('firstTap', () => log('firstTap'));
  if (got <= 0) {
    sfx('full');
    if (performance.now() - lastFullNote > 700) { lastFullNote = performance.now(); floatText(x, y, 'Hopper full!', 'var(--warn)'); }
    once('hopperFull', () => log('hopperFull'));
    return;
  }
  sfx('tap');
  floatText(x, y, `+${fmt(got)}`);
  if (!S.has(state, 'autorefine')) motes(x, y, 3);
  maybeRelic(1 / 150);
}

const globeEl = $('globe');
globeEl.addEventListener('pointerdown', (e) => {
  audio.start();
  globeEl.setPointerCapture(e.pointerId);
  holding = true;
  lastPt = { x: e.clientX, y: e.clientY };
  vacuumAt(e.clientX, e.clientY);
  clearInterval(holdTimer);
  holdTimer = window.setInterval(() => { if (holding) vacuumAt(lastPt.x, lastPt.y); }, 160);
});
globeEl.addEventListener('pointermove', (e) => { if (holding) lastPt = { x: e.clientX, y: e.clientY }; });
const endHold = () => { holding = false; clearInterval(holdTimer); };
globeEl.addEventListener('pointerup', endHold);
globeEl.addEventListener('pointercancel', endHold);
globeEl.addEventListener('contextmenu', (e) => e.preventDefault());

$('hopper').addEventListener('click', () => {
  audio.start();
  if (S.has(state, 'autorefine')) return;
  if (state.hopper <= 0) { sfx('deny'); return; }
  const got = S.refine(state);
  sfx('refine');
  const r = $('hopper').getBoundingClientRect();
  floatText(r.left + r.width / 2, r.top, `+${fmt(got)} Matter`, 'var(--good)');
  once('firstRefine', () => log('firstRefine'));
});

$('settingsBtn').addEventListener('click', () => { audio.start(); settingsModal(); });
document.addEventListener('pointerdown', () => audio.start(), { once: true });

// ---------------------------------------------------------------- relics & meteors

function maybeRelic(chance: number) {
  const left = RELICS.filter((r) => !state.relics.includes(r.id) && S.phaseUnlocked(state, r.phase));
  if (!left.length || state.playTime < 90 || Math.random() >= chance) return;
  const r = left[0];
  state.relics.push(r.id);
  log('relic', `Relic found: ${r.name}.`);
  relicModal(r.id);
}

let meteorUntil = 0;
const meteorEl = $<HTMLButtonElement>('meteor');
function spawnMeteor() {
  const stage = $('stage').getBoundingClientRect();
  meteorEl.hidden = false;
  meteorEl.style.left = `${20 + Math.random() * (stage.width - 90)}px`;
  meteorEl.style.top = `${50 + Math.random() * (stage.height - 140)}px`;
  meteorEl.animate([{ transform: 'translate(-30px, -20px)' }, { transform: 'translate(30px, 20px)' }],
    { duration: 12000, easing: 'linear' });
  meteorUntil = state.playTime + 12;
}
meteorEl.addEventListener('click', (e) => {
  audio.start();
  meteorEl.hidden = true;
  sfx('meteor');
  once('meteor', () => log('meteor'));
  if (Math.random() < 0.5 && (S.dustRate(state, false) > 0)) {
    state.frenzyUntil = state.playTime + 60;
    floatText(e.clientX, e.clientY, 'SURGE x7!', 'var(--warn)');
    toast('Meteor surge: everything x7 for 60 seconds');
  } else {
    const gain = Math.max(25, (S.matterRate(state) || S.dustRate(state, false)) * 90 + state.matter * 0.05);
    state.matter += gain;
    state.totalMatter += gain;
    floatText(e.clientX, e.clientY, `+${fmt(gain)} Matter`, 'var(--warn)');
  }
  state.nextMeteor = state.playTime + 150 + Math.random() * 150;
});

// ---------------------------------------------------------------- panel rendering

let structureKey = '';

function genVisible(g: GeneratorDef, i: number, list: GeneratorDef[]) {
  return i === 0 || S.owned(state, g.id) > 0 || S.owned(state, list[i - 1].id) > 0;
}

function upgradeVisible(id: string) {
  const u = UPGRADES.find((x) => x.id === id)!;
  return S.phaseUnlocked(state, u.phase) && !S.has(state, u.id) && (!u.reveal || S.owned(state, u.reveal.gen) >= u.reveal.count);
}

function computeKey() {
  const gens = GENERATORS.filter((g) => {
    const list = GENERATORS.filter((x) => x.phase === g.phase);
    return genVisible(g, list.indexOf(g), list);
  }).map((g) => g.id);
  const ups = UPGRADES.filter((u) => upgradeVisible(u.id)).map((u) => u.id);
  return [tab, state.buyAmount, state.flags.phase2, gens.join(), ups.join(), state.upgrades.length, state.relics.length].join('|');
}

function renderTabs() {
  const nav = $('tabs');
  nav.innerHTML = '';
  const tabs: [Tab, string, string][] = [['dust', 'Dust', 'var(--dust)']];
  if (state.flags.phase2) tabs.push(['air', 'Air', 'var(--air)']);
  tabs.push(['log', 'Log', 'var(--warn)']);
  for (const [id, label, color] of tabs) {
    const b = el('button', 'tab' + (tab === id ? ' on' : ''), label);
    b.style.setProperty('--tab-color', color);
    if (id === 'air' && !seenAir) b.append(el('span', 'new', 'NEW'));
    b.onclick = () => {
      tab = id;
      if (id === 'air') { seenAir = true; state.flags.seenAir = true; }
      document.documentElement.style.setProperty('--accent', color);
      structureKey = '';
    };
    nav.append(b);
  }
}

function renderPhase(phase: 1 | 2) {
  const body = $('tabBody');
  const title = phase === 1 ? 'Clear the Dust' : 'Make Air';
  const meterLabel = phase === 1 ? 'Ground' : 'Atmosphere';
  const head = el('div', 'phase-head', `
    <h2>${title}</h2>
    <div class="submeter">${meterLabel} <div class="meter"><div class="meter-fill" data-v="submeter"></div></div><span data-v="subpct"></span></div>`);
  body.append(head);

  if (phase === 2) {
    const v = el('div', 'vent', `
      <label><span>Vent rate</span><span data-v="vent"></span></label>
      <input type="range" min="1" max="2.5" step="0.1" value="${state.vent}" aria-label="Vent rate" />
      <div class="risk" data-v="risk"></div>`);
    const input = v.querySelector('input')!;
    input.oninput = () => { state.vent = Number(input.value); };
    body.append(v);
  }

  const amt = el('div', 'buyamt');
  for (const [n, label] of [[1, 'x1'], [10, 'x10'], [0, 'Max']] as const) {
    const b = el('button', state.buyAmount === n ? 'on' : '', label);
    b.onclick = () => { state.buyAmount = n; structureKey = ''; };
    amt.append(b);
  }
  const h = el('h3', '', phase === 1 ? 'Vacuums' : 'Oxygen stations');
  h.style.display = 'flex';
  h.style.justifyContent = 'space-between';
  h.style.alignItems = 'center';
  h.append(amt);
  body.append(h);

  const list = GENERATORS.filter((g) => g.phase === phase);
  list.forEach((g, i) => {
    if (!genVisible(g, i, list)) return;
    const b = el('button', 'gen') as HTMLButtonElement;
    b.dataset.gen = g.id;
    b.innerHTML = `
      <img class="ico" alt="" src="${icon(g.id)}" />
      <div><div class="name">${g.name}</div><div class="desc">${g.desc}</div><div class="rate" data-v="rate"></div></div>
      <div class="right"><div class="count" data-v="count"></div><div class="cost" data-v="cost"></div></div>`;
    b.onclick = () => {
      const n = buyCount(g);
      if (n > 0 && S.buyGen(state, g.id, n)) {
        sfx('buy');
        if (g.id === 'hand') once('firstGen', () => log('firstGen'));
        if (g.id === 'pod') once('firstPod', () => log('firstPod'));
      } else sfx('deny');
    };
    body.append(b);
  });

  const ups = UPGRADES.filter((u) => u.phase === phase && upgradeVisible(u.id));
  if (ups.length) {
    body.append(el('h3', '', 'Upgrades'));
    const grid = el('div', 'upgrades');
    for (const u of ups) {
      const b = el('button', 'upg') as HTMLButtonElement;
      b.dataset.upg = u.id;
      b.innerHTML = `<div class="name">${u.name}</div><div class="desc">${u.desc}</div><div class="cost">${fmt(u.cost)} Matter</div>`;
      b.onclick = () => {
        if (S.buyUpgrade(state, u.id)) {
          sfx('upgrade');
          toast(`${u.name} installed`);
          if (u.id === 'autorefine') { log('autorefine'); S.refine(state); }
        } else sfx('deny');
      };
      grid.append(b);
    }
    body.append(grid);
  }
  const owned = UPGRADES.filter((u) => u.phase === phase && S.has(state, u.id));
  if (owned.length) body.append(el('div', 'owned-upgrades', `Installed: ${owned.map((u) => u.name).join(', ')}`));
}

function renderLog() {
  const body = $('tabBody');
  const found = state.relics.length;
  body.append(el('h3', '', `Relics · ${found} of ${RELICS.length} · +${found * 5}% production`));
  for (const r of RELICS) {
    if (state.relics.includes(r.id)) body.append(el('div', 'relic', `<div class="name">${r.name}</div><div>${r.text}</div>`));
    else body.append(el('div', 'relic unknown', S.phaseUnlocked(state, r.phase) ? 'Still buried somewhere. Keep vacuuming.' : 'Unknown.'));
  }
  body.append(el('h3', '', 'Ship log'));
  for (const l of state.log) {
    const line = el('div', 'log-line');
    line.append(el('time', '', fmtTime(l.t)), document.createTextNode(l.text));
    body.append(line);
  }
}

function renderPanel() {
  const key = computeKey();
  if (key === structureKey) return;
  structureKey = key;
  const scroll = $('tabBody').scrollTop;
  renderTabs();
  $('tabBody').innerHTML = '';
  if (tab === 'dust') renderPhase(1);
  else if (tab === 'air') renderPhase(2);
  else renderLog();
  $('tabBody').scrollTop = scroll;
}

function buyCount(g: GeneratorDef) {
  const have = S.owned(state, g.id);
  if (state.buyAmount === 0) return S.maxAffordable(g, have, state.matter);
  return S.genCost(g, have, state.buyAmount) <= state.matter ? state.buyAmount : 0;
}

function setText(root: ParentNode, key: string, text: string) {
  const n = root.querySelector<HTMLElement>(`[data-v="${key}"]`);
  if (n && n.textContent !== text) n.textContent = text;
}

function updateValues() {
  const body = $('tabBody');
  const phase = tab === 'air' ? 2 : 1;
  const sub = phase === 1 ? S.groundCleared(state) : S.atmosphere(state);
  const fill = body.querySelector<HTMLElement>('[data-v="submeter"]');
  if (fill) fill.style.width = `${sub * 100}%`;
  setText(body, 'subpct', `${(sub * 100).toFixed(1)}%`);
  if (tab === 'air') {
    setText(body, 'vent', `${state.vent.toFixed(1)}x output`);
    const per = 0.006 * Math.pow(state.vent - 1, 2);
    setText(body, 'risk', state.vent <= 1 ? 'Safe. No storms at this rate.'
      : `Storm risk: about one every ${fmtTime(1 / per)}. Storms cut station output for 30 seconds.`);
  }
  body.querySelectorAll<HTMLButtonElement>('.gen').forEach((b) => {
    const g = S.genDef(b.dataset.gen!);
    const have = S.owned(state, g.id);
    const n = buyCount(g);
    const shown = state.buyAmount === 0 ? Math.max(1, n) : state.buyAmount;
    const cost = S.genCost(g, have, shown);
    b.classList.toggle('can', n > 0);
    setText(b, 'count', String(have));
    setText(b, 'cost', `${state.buyAmount === 0 ? `x${shown} ` : ''}${fmt(cost)} Matter`);
    const unit = g.makes === 'dust' ? 'dust' : 'O2';
    const each = have ? S.genRate(state, g.id) / have : g.rate;
    const next = S.nextMilestoneCount(have);
    setText(b, 'rate', `${fmt(each)} ${unit}/s each${have ? ` · ${fmt(S.genRate(state, g.id))}/s total` : ''}${next ? ` · x2 at ${next}` : ''}`);
  });
  body.querySelectorAll<HTMLButtonElement>('.upg').forEach((b) => {
    const u = UPGRADES.find((x) => x.id === b.dataset.upg)!;
    b.classList.toggle('can', u.cost <= state.matter);
  });
}

function updateHud() {
  const hab = S.habitability(state);
  $('habFill').style.width = `${Math.min(100, hab)}%`;
  $('habPct').textContent = `${hab.toFixed(1)}%`;
  const target = state.flags.phase2 ? PHASE_UNLOCK[3] : PHASE_UNLOCK[2];
  $('habMark').style.left = `${target}%`;
  $('nextGoal').textContent = !state.flags.phase2
    ? `Next: clear the dust to reach ${PHASE_UNLOCK[2]}% and unlock Make Air`
    : hab < PHASE_UNLOCK[3]
      ? `Next: ${PHASE_UNLOCK[3]}% Habitability. Bring Water is coming in the next build`
      : 'Prototype goal reached. Keep going for a fully blue sky (30%)';

  // Resource chips
  const chips: string[] = [
    `<div class="chip"><i style="background:var(--good)"></i><b>${fmt(state.matter)}</b><small>Matter${S.matterRate(state) ? ` +${fmt(S.matterRate(state))}/s` : ''}</small></div>`,
    `<div class="chip"><i style="background:var(--dust)"></i><b>${fmt(S.dustRate(state))}</b><small>dust/s</small></div>`,
  ];
  if (state.flags.phase2) chips.push(`<div class="chip"><i style="background:var(--air)"></i><b>${fmt(state.totalO2)}</b><small>O2 +${fmt(S.o2Rate(state))}/s</small></div>`);
  const html = chips.join('');
  if ($('chips').innerHTML !== html) $('chips').innerHTML = html;

  // Hopper
  const auto = S.has(state, 'autorefine');
  const cap = S.hopperCap(state);
  $('hopper').classList.toggle('auto', auto);
  $('hopper').classList.toggle('full', !auto && state.hopper >= cap - 1e-9);
  $('hopperFill').style.width = auto ? '100%' : `${(state.hopper / cap) * 100}%`;
  $('hopperText').textContent = auto ? 'Auto-refining' : `${fmt(state.hopper)} / ${fmt(cap)} · tap to refine`;

  // Status pills
  const pills: string[] = [];
  if (S.frenzy(state) > 1) pills.push(`<div class="status-pill" style="color:var(--warn)">Surge x7 · ${Math.ceil(state.frenzyUntil - state.playTime)}s</div>`);
  if (S.storming(state)) pills.push(`<div class="status-pill" style="color:var(--air)">Storm · stations at ${Math.round((1 - state.stormLoss) * 100)}% · ${Math.ceil(state.stormUntil - state.playTime)}s</div>`);
  const ph = pills.join('');
  if ($('status').innerHTML !== ph) $('status').innerHTML = ph;
}

// ---------------------------------------------------------------- milestones

function checkMilestones() {
  const g = S.groundCleared(state);
  const a = S.atmosphere(state);
  const hab = S.habitability(state);
  const hit = (id: string, ok: boolean) => {
    if (!ok || state.milestones.includes(id)) return;
    state.milestones.push(id);
    log(id, `Milestone: ${MILESTONES[id].title}.`);
    milestoneModal(MILESTONES[id]);
  };
  hit('ground50', g >= 0.5);
  hit('clearsky', a >= 0.25);
  hit('ground100', g >= 1);
  hit('proto', hab >= PHASE_UNLOCK[3]);
  hit('bluesky', a >= 1);
  if (state.flags.phase2 && a >= 0.1) once('signal', () => log('signal'));
}

function handleEvents(events: string[]) {
  for (const e of events) {
    if (e === 'phase2') {
      log('phase2');
      state.milestones.push('phase2');
      milestoneModal(MILESTONES.phase2);
      audio.layer = 2;
      structureKey = '';
    }
    if (e === 'storm') {
      sfx('storm');
      flash = 1;
      $('stage').classList.remove('shake');
      void $('stage').offsetWidth;
      $('stage').classList.add('shake');
      state.flags.storms = true;
      if (state.flags.stormOnce) once('calmwinds', () => log('calmwinds'));
      else { state.flags.stormOnce = true; log('storm'); }
    }
  }
}

// ---------------------------------------------------------------- loop

let last = performance.now();
let uiTimer = 0;
let saveTimer = 0;
let hiddenAt = 0;

function step(dt: number) {
  const events: string[] = [];
  S.tick(state, dt, events);
  handleEvents(events);
  maybeRelic(dt / 900);
  if (state.playTime > state.nextMeteor && meteorEl.hidden && S.owned(state, 'hand') > 0) spawnMeteor();
  if (!meteorEl.hidden && state.playTime > meteorUntil) {
    meteorEl.hidden = true;
    state.nextMeteor = state.playTime + 150 + Math.random() * 150;
  }
}

function frame(now: number) {
  const dt = Math.min(1, (now - last) / 1000);
  last = now;
  if (!overlayOpen || state.playTime > 0) step(dt);
  flash = Math.max(0, flash - dt * 1.5);
  const stormFlicker = S.storming(state) && Math.random() < 0.02 ? 0.8 : 0;
  globe.render(now / 1000, dt, {
    dust: 1 - S.groundCleared(state),
    atmos: S.atmosphere(state),
    flash: Math.max(flash, stormFlicker),
  });
  uiTimer += dt;
  if (uiTimer > 0.1) {
    uiTimer = 0;
    renderPanel();
    updateValues();
    updateHud();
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
  } else {
    audio.suspend(false);
    const away = (Date.now() - hiddenAt) / 1000;
    if (hiddenAt && away > 60) welcomeBackModal(S.applyOffline(state, away));
    else if (hiddenAt && away > 1) for (let t = 0; t < away; t++) step(Math.min(1, away - t));
    hiddenAt = 0;
    last = performance.now();
  }
});
window.addEventListener('pagehide', persist);

// ---------------------------------------------------------------- boot

if (state.flags.phase2) audio.layer = 2;
// Draw the planet once before any welcome screen so its snapshot is not blank.
globe.render(0, 0, { dust: 1 - S.groundCleared(state), atmos: S.atmosphere(state), flash: 0 });
if (isNew) introModal();
else {
  const away = (Date.now() - state.lastSave) / 1000;
  if (away > 60) welcomeBackModal(S.applyOffline(state, away));
}
if (!globe.ok) toast('Your browser could not draw the planet (WebGL is off).', 6000);
renderPanel();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && import.meta.env.PROD && !import.meta.env.VITE_SINGLEFILE) {
  import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => undefined);
}
