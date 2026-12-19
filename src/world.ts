// The 3D world: a small round planet you walk on in third person.
// Smooth, anti-aliased "cute toy" look: rounded shapes and a soft toon ramp with lifted shadows.
// The Base is a round building you walk into; each region has fixed pads for a station and two filters.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BASE_RADIUS, DUST_UNIT, INTERACT_RADIUS, PAD_RADIUS, PILE_COUNT, PLANET_RADIUS as R, TOOLS, tool } from './data.ts';
import type { ToolId } from './data.ts';
import * as S from './sim.ts';
import { SOIL } from './sim.ts';
import {
  HEIGHTS, LAYERS, PADS, POINTS, POINT_COUNT, POINT_REGION, POINT_SECTION, REGIONS, REGION_POINTS, SECTION_POINTS, TRIANGLES,
  hash01, heightAt as heightAtV, pointsNear, regionWeights, rng as seeded,
} from './planet.ts';
import { MODELS } from './models.ts';
import type { GameState, Vec3 } from './sim.ts';

const v3 = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
const arr = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

const hash = hash01;
export const heightAt = (d: THREE.Vector3) => heightAtV([d.x, d.y, d.z]);
const surface = (d: THREE.Vector3, lift = 0) => d.clone().normalize().multiplyScalar(R + heightAt(d) + lift);

function randomDir(rng = Math.random) {
  const u = rng() * 2 - 1;
  const a = rng() * Math.PI * 2;
  const r = Math.sqrt(1 - u * u);
  return new THREE.Vector3(r * Math.cos(a), u, r * Math.sin(a));
}

/** Soft shading ramp: shadows stay light and blend smoothly, like painted vinyl toys. */
function toonRamp() {
  const t = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 170, 170, 170, 255, 225, 225, 225, 255, 255, 255, 255, 255]), 4, 1);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
const RAMP = toonRamp();
const toon = (color: THREE.ColorRepresentation, extra: THREE.MeshToonMaterialParameters = {}) =>
  new THREE.MeshToonMaterial({ color, gradientMap: RAMP, ...extra });
/** A soft round dot so particles and stars are circles, not squares. */
function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const DOT = dotTexture();

/** A box with soft rounded edges. */
const rbox = (w: number, h: number, d: number, r = Math.min(w, h, d) * 0.3) => new RoundedBoxGeometry(w, h, d, 4, r);
const glow = (color: THREE.ColorRepresentation, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, fog: false });

/** Orients an object so its up is the planet normal and it faces `forward`. */
function orient(obj: THREE.Object3D, up: THREE.Vector3, forward: THREE.Vector3) {
  const f = forward.clone().sub(up.clone().multiplyScalar(forward.dot(up))).normalize();
  const right = new THREE.Vector3().crossVectors(f, up).normalize();
  const m = new THREE.Matrix4().makeBasis(right, up, f.clone().negate());
  obj.quaternion.setFromRotationMatrix(m);
}

// ---------------------------------------------------------------- models

/** A ready-made model scaled to `height`, or null if it isn't available. */
function modelMesh(id: string, height: number, yaw = 0): THREE.Object3D | null {
  const m = MODELS[id];
  if (!m) return null;
  const mat = new THREE.MeshToonMaterial({ gradientMap: RAMP, map: m.map, vertexColors: !!m.geometry.attributes.color });
  const mesh = new THREE.Mesh(m.geometry, mat);
  mesh.scale.setScalar(height / m.height);
  mesh.rotation.y = yaw;
  return mesh;
}

function makeRobot() {
  const model = modelMesh('gardener', 2.3, Math.PI);
  if (model) {
    // Ready-made GARDENER: one mesh inside a pivot so it can waddle side to side as it walks.
    const g = new THREE.Group();
    const waddle = new THREE.Group();
    waddle.add(model);
    g.add(waddle);
    const dummy = () => new THREE.Mesh(new THREE.BufferGeometry(), glow('#ff6b6b'));
    return { group: g, legs: [new THREE.Object3D(), new THREE.Object3D()], fill: new THREE.Object3D(), nozzle: new THREE.Object3D(), bulb: dummy(), waddle };
  }
  const g = new THREE.Group();
  const cream = toon('#f1e4c8');
  const dark = toon('#2a2438');
  const body = new THREE.Mesh(rbox(0.9, 0.8, 0.7), cream);
  body.position.y = 0.95;
  g.add(body);
  const stripe = new THREE.Mesh(rbox(0.94, 0.16, 0.74, 0.06), toon('#e3833a'));
  stripe.position.y = 0.8;
  g.add(stripe);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 32, 24), cream);
  head.position.y = 1.62;
  g.add(head);
  const visor = new THREE.Mesh(rbox(0.62, 0.26, 0.2, 0.09), dark);
  visor.position.set(0, 1.64, -0.33);
  g.add(visor);
  const eyeMat = glow('#7ff3ff');
  for (const x of [-0.13, 0.13]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), eyeMat);
    e.position.set(x, 1.65, -0.44);
    g.add(e);
  }
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.35), dark);
  antenna.position.set(0.18, 2.08, 0);
  g.add(antenna);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), glow('#ff6b6b'));
  bulb.position.set(0.18, 2.27, 0);
  g.add(bulb);
  // Backpack tank with a fill level you can see.
  const tankShell = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.3, 8, 24), toon('#8d8aa6', { transparent: true, opacity: 0.35 }));
  tankShell.position.set(0, 1.0, 0.5);
  g.add(tankShell);
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.76, 24), toon('#d99a55'));
  fill.position.set(0, 0.62, 0.5);
  fill.geometry.translate(0, 0.38, 0);
  g.add(fill);
  // Vacuum arm and nozzle.
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.0), dark);
  arm.position.set(0.35, 0.75, -0.55);
  arm.rotation.x = -1.0;
  g.add(arm);
  const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 24, 1, true), toon('#e3833a', { side: THREE.DoubleSide }));
  nozzle.position.set(0.35, 0.38, -1.0);
  nozzle.rotation.x = -2.4;
  g.add(nozzle);
  const legs: THREE.Mesh[] = [];
  for (const x of [-0.22, 0.22]) {
    const leg = new THREE.Mesh(rbox(0.22, 0.55, 0.26, 0.09), dark);
    leg.geometry.translate(0, -0.27, 0);
    leg.position.set(x, 0.6, 0);
    g.add(leg);
    legs.push(leg);
  }
  g.traverse((o) => { o.castShadow = false; });
  return { group: g, legs, fill, nozzle, bulb, waddle: null as THREE.Group | null };
}
const CREAM = '#f1e4c8';
const ORANGE = '#e3833a';
const LILAC = '#c9c4d8';
const STEEL = '#5b5878';
const ICE = '#c8ecff';
const WATER = '#3fd0c9';
/** Small 3D objects used as HUD icons. */
function makeHudIcon(id: string) {
  const g = new THREE.Group();
  if (id === 'matter') {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.8, 0), toon('#86d67f'));
    gem.scale.y = 1.25;
    gem.rotation.y = 0.5;
    g.add(gem);
  } else if (id === 'o2') {
    for (const [x, y, r] of [[-0.35, -0.2, 0.5], [0.4, 0.05, 0.38], [-0.05, 0.55, 0.28]]) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), toon('#9fd4ff', { transparent: true, opacity: 0.95 }));
      b.position.set(x, y, 0);
      g.add(b);
      const shine = new THREE.Mesh(new THREE.SphereGeometry(r * 0.25, 12, 8), glow('#ffffff'));
      shine.position.set(x - r * 0.35, y + r * 0.35, r * 0.8);
      g.add(shine);
    }
  } else if (id === 'water') {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.6, 28, 20), toon(WATER));
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.8, 28, 1, true), toon(WATER));
    tip.position.y = 0.62;
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), glow('#e8fffd'));
    shine.position.set(-0.22, 0.15, 0.5);
    g.add(drop, tip, shine);
  } else if (id === 'map') {
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.8, 32, 20), toon('#5aa8e8'));
    g.add(globe);
    for (const [a, b, c] of [[0.3, 0.4, '#86d67f'], [-0.5, -0.1, '#e2b878'], [0.2, -0.5, '#86d67f']] as [number, number, string][]) {
      const patch = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), toon(c));
      patch.position.set(a, b, 0.62);
      patch.scale.z = 0.4;
      g.add(patch);
    }
    const ringM = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.06, 8, 40), toon(ORANGE));
    ringM.rotation.x = 1.2;
    g.add(ringM);
  } else {
    const flask = new THREE.Mesh(new THREE.SphereGeometry(0.6, 24, 16), toon('#b9f0d0'));
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.7, 16), toon('#b9f0d0'));
    neck.position.y = 0.75;
    const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.18, 16), toon(ORANGE));
    cork.position.y = 1.15;
    g.add(flask, neck, cork);
  }
  return g;
}
/** The courier drone: a round body, four little rotors and a dust parcel it carries home. */
function makeDrone() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 14), toon(CREAM));
  body.scale.y = 0.6;
  g.add(body);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 8, 24), toon(ORANGE));
  band.rotation.x = Math.PI / 2;
  g.add(band);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8), toon(STEEL));
    arm.position.set(Math.cos(a) * 0.45, 0.05, Math.sin(a) * 0.45);
    arm.rotation.z = Math.PI / 2;
    arm.rotation.y = -a;
    g.add(arm);
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 20), toon(LILAC, { transparent: true, opacity: 0.7 }));
    rotor.position.set(Math.cos(a) * 0.7, 0.12, Math.sin(a) * 0.7);
    g.add(rotor);
  }
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), glow('#7ff3ff'));
  eye.position.set(0, 0, 0.42);
  g.add(eye);
  const load = new THREE.Mesh(rbox(0.45, 0.4, 0.45, 0.12), toon('#cdb497'));
  load.position.y = -0.45;
  g.add(load);
  g.userData.load = load;
  return g;
}

function makeCrawler() {
  const mesh = new THREE.Group();
  const model = modelMesh('crawler', 1.0, Math.PI);
  if (model) { mesh.add(model); return mesh; }
  const b = new THREE.Mesh(rbox(0.8, 0.45, 1.0), toon('#e3a55c'));
  b.position.y = 0.4;
  const eye = new THREE.Mesh(rbox(0.4, 0.1, 0.05, 0.02), glow('#7ff3ff'));
  eye.position.set(0, 0.5, -0.52);
  const tread = new THREE.Mesh(rbox(1.0, 0.22, 1.1), toon('#2a2438'));
  tread.position.y = 0.12;
  mesh.add(b, eye, tread);
  mesh.scale.setScalar(0.6);
  return mesh;
}

const SOIL_DARK = '#6a4030';
const GRASS = '#7cc85e';

/** Little helper to add a mesh at a spot inside a group. */
function adder(g: THREE.Group) {
  return (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
}

/** The five tools, as small chunky props. Built standing up, about 1 unit tall. */
export function makeTool(id: ToolId) {
  const g = new THREE.Group();
  const add = adder(g);
  const col = tool(id).color;
  if (id === 'vacuum') {
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 12), toon('#2a2438'), 0, 0.55);
    add(new THREE.CapsuleGeometry(0.16, 0.25, 6, 16), toon(col), 0, 0.95);
    const n = add(new THREE.ConeGeometry(0.2, 0.3, 20, 1, true), toon(col, { side: THREE.DoubleSide }), 0, 0.08);
    n.rotation.x = Math.PI;
  } else if (id === 'scrubber') {
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.7, 12), toon('#2a2438'), 0, 0.35);
    add(new THREE.CylinderGeometry(0.32, 0.16, 0.4, 24, 1, true), toon(col, { side: THREE.DoubleSide }), 0, 0.85);
    const fan = add(new THREE.TorusGeometry(0.3, 0.05, 8, 24), toon(CREAM), 0, 1.05);
    fan.rotation.x = Math.PI / 2;
    add(new THREE.SphereGeometry(0.08, 12, 8), glow('#c8bfff'), 0, 0.85);
  } else if (id === 'tiller') {
    add(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 10), toon('#a0704a'), 0, 0.55);
    add(rbox(0.5, 0.08, 0.1, 0.03), toon(STEEL), 0, 0.08);
    for (const x of [-0.2, 0, 0.2]) add(new THREE.ConeGeometry(0.04, 0.2, 8), toon(LILAC), x, -0.04).rotation.x = Math.PI;
    add(rbox(0.3, 0.08, 0.08, 0.03), toon(col), 0, 1.05);
  } else if (id === 'seeds') {
    add(new THREE.SphereGeometry(0.32, 20, 14), toon('#d8c28a'), 0, 0.35).scale.y = 1.1;
    add(new THREE.CylinderGeometry(0.12, 0.2, 0.18, 16), toon('#c2a870'), 0, 0.72);
    add(new THREE.TorusGeometry(0.13, 0.03, 8, 16), toon(col), 0, 0.74).rotation.x = Math.PI / 2;
    for (const [x, y] of [[-0.1, 0.45], [0.12, 0.3], [0.02, 0.2]]) add(new THREE.SphereGeometry(0.04, 8, 6), toon('#7a5a30'), x, y, 0.3);
  } else {
    add(new THREE.CylinderGeometry(0.26, 0.3, 0.45, 24), toon(col), 0, 0.25);
    const sp = add(new THREE.CylinderGeometry(0.04, 0.06, 0.5, 10), toon(col), 0.32, 0.4);
    sp.rotation.z = -0.9;
    add(new THREE.CylinderGeometry(0.08, 0.04, 0.08, 12), toon(CREAM), 0.52, 0.56).rotation.z = -0.9;
    const h = add(new THREE.TorusGeometry(0.17, 0.035, 8, 16, Math.PI), toon(STEEL), 0, 0.5);
    h.rotation.y = Math.PI / 2;
  }
  return g;
}

/** A Tool Rack: a board with pegs. Tools hang on it; the one in your hands is missing. */
function makeRack() {
  const g = new THREE.Group();
  const add = adder(g);
  add(rbox(2.6, 1.7, 0.18, 0.06), toon('#8a6a52'), 0, 1.25);
  add(rbox(2.8, 0.14, 0.3, 0.05), toon(ORANGE), 0, 2.15);
  add(rbox(0.12, 2.2, 0.12, 0.04), toon(STEEL), -1.25, 1.1);
  add(rbox(0.12, 2.2, 0.12, 0.04), toon(STEEL), 1.25, 1.1);
  const slots: Record<string, THREE.Object3D> = {};
  TOOLS.forEach((t, k) => {
    const m = makeTool(t.id);
    m.scale.setScalar(0.85);
    m.position.set(-1.0 + k * 0.5, 0.55, -0.22);
    g.add(m);
    slots[t.id] = m;
  });
  g.userData.slots = slots;
  return g;
}

function makeBench() {
  const g = new THREE.Group();
  const add = adder(g);
  add(rbox(2.4, 0.18, 1.1, 0.06), toon('#b88a5a'), 0, 0.95);
  for (const x of [-1.05, 1.05]) for (const z of [-0.4, 0.4]) add(rbox(0.14, 0.9, 0.14, 0.04), toon(STEEL), x, 0.45, z);
  add(rbox(0.6, 0.35, 0.4, 0.1), toon(LILAC), -0.6, 1.2, 0);
  add(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 12), toon(ORANGE), 0.4, 1.12, 0).rotation.z = Math.PI / 2;
  add(rbox(0.3, 0.12, 0.2, 0.04), toon(STEEL), 0.75, 1.1, 0.2);
  const lamp = add(new THREE.SphereGeometry(0.12, 12, 8), glow('#ffe7a8'), 0.9, 1.75, 0.3);
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 8), toon(STEEL), 0.9, 1.4, 0.3);
  g.userData.lamp = lamp;
  return g;
}

/** A wall panel. Dark until you buy it; then its screen lights up in its colour. */
function makePanel(color: string) {
  const g = new THREE.Group();
  const add = adder(g);
  add(rbox(1.6, 1.9, 0.25, 0.08), toon(CREAM), 0, 1.25);
  const screen = add(rbox(1.3, 1.1, 0.06, 0.04), new THREE.MeshBasicMaterial({ color: '#1a1a2e' }), 0, 1.4, -0.14);
  add(rbox(1.0, 0.12, 0.1, 0.03), toon(ORANGE), 0, 0.55, -0.12);
  g.userData.screen = screen;
  g.userData.color = color;
  return g;
}

/** The Dust Hopper in the middle of the Base, where the tank empties. */
function makeHopper() {
  const g = new THREE.Group();
  const add = adder(g);
  add(new THREE.CylinderGeometry(0.9, 0.6, 0.9, 28), toon(LILAC), 0, 0.45);
  add(new THREE.TorusGeometry(0.9, 0.08, 10, 28), toon(ORANGE), 0, 0.9).rotation.x = Math.PI / 2;
  add(new THREE.CylinderGeometry(0.78, 0.78, 0.05, 28), toon('#8a6a52'), 0, 0.82);
  add(new THREE.SphereGeometry(0.1, 12, 8), glow('#86d67f'), 0, 0.45, 0.62);
  return g;
}

/** A small open Terraforming Station: a round floor, four posts and a roof, a rack and a bot bay panel. */
function makeStationHut() {
  const g = new THREE.Group();
  const add = adder(g);
  add(new THREE.CylinderGeometry(3.2, 3.4, 0.3, 40), toon(LILAC), 0, 0.1);
  add(new THREE.TorusGeometry(3.25, 0.1, 10, 48), toon(ORANGE), 0, 0.26).rotation.x = Math.PI / 2;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    add(new THREE.CylinderGeometry(0.12, 0.14, 2.8, 12), toon(STEEL), Math.cos(a) * 2.8, 1.5, Math.sin(a) * 2.8);
  }
  add(new THREE.SphereGeometry(3.4, 40, 12, 0, Math.PI * 2, 0, Math.PI / 4), toon(CREAM, { side: THREE.DoubleSide }), 0, 0.5);
  add(new THREE.CylinderGeometry(0.15, 0.15, 1.2, 12), toon(STEEL), 0, 3.6);
  add(new THREE.SphereGeometry(0.25, 16, 12), glow('#86d67f'), 0, 4.3);
  const pod = modelMesh('pod', 1.6);
  if (pod) { pod.position.set(0, 0.25, 0.6); g.add(pod); }
  const rack = makeRack();
  rack.scale.setScalar(0.8);
  rack.position.set(-1.6, 0.25, -1.9);
  rack.rotation.y = 0.5;
  g.add(rack);
  const panel = makePanel('#86d67f');
  panel.scale.setScalar(0.8);
  panel.position.set(1.6, 0.25, -1.9);
  panel.rotation.y = -0.5;
  g.add(panel);
  g.userData.rack = rack;
  g.userData.panel = panel;
  return g;
}

function makeFilter() {
  const g = new THREE.Group();
  const model = modelMesh('filter', 1.9);
  if (model) { g.add(model); return g; }
  const add = adder(g);
  add(rbox(1.6, 1.4, 1.6, 0.4), toon(CREAM), 0, 0.7);
  add(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 32), toon(STEEL), 0, 1.45);
  add(new THREE.TorusGeometry(0.62, 0.1, 12, 32), toon(ORANGE), 0, 1.5).rotation.x = Math.PI / 2;
  for (let k = 0; k < 3; k++) add(rbox(1.0, 0.05, 0.22, 0.03), toon(LILAC), 0, 1.53).rotation.y = (k / 3) * Math.PI;
  add(rbox(0.8, 0.14, 0.06, 0.03), glow('#7ff3ff'), 0, 0.8, 0.82);
  return g;
}

/** A clog gauge that floats over each filter: a short bar that fills and turns orange. */
function makeGauge() {
  const g = new THREE.Group();
  const back = new THREE.Mesh(rbox(1.2, 0.2, 0.08, 0.04), glow('#14142a'));
  const fill = new THREE.Mesh(rbox(1.1, 0.12, 0.1, 0.03), glow('#86d67f'));
  fill.geometry.translate(0.55, 0, 0);
  fill.position.x = -0.55;
  g.add(back, fill);
  g.userData.fill = fill;
  return g;
}

/** The pad marker: a ring of glowing dashes that follow the ground, and a faint hologram of what can be built there. */
function makePadMarker(kind: 'station' | 'filter', d: THREE.Vector3) {
  const g = new THREE.Group();
  const mat = glow('#fff3b0', 0.8);
  const dash = rbox(0.7, 0.12, 0.22, 0.05);
  const n = 18;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const p = offsetDir(d, PAD_RADIUS, a);
    const next = offsetDir(d, PAD_RADIUS, a + 0.1);
    const m = new THREE.Mesh(dash, mat);
    placeOn(m, p, next.clone().sub(p), 0.12);
    m.rotateY(Math.PI / 2);
    g.add(m);
  }
  const ghost = kind === 'station' ? makeStationHut() : makeFilter();
  ghost.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) m.material = new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.16, depthWrite: false });
  });
  ghost.scale.setScalar(kind === 'station' ? 0.32 : 0.6);
  const holo = new THREE.Group();
  holo.add(ghost);
  placeOn(holo, d, new THREE.Vector3(0, 1, 0), 0);
  g.add(holo);
  g.userData.mat = mat;
  g.userData.ghost = ghost;
  return g;
}

/** One brown dust cloud: a cluster of soft puffs. */
function makeDustCloud(rand: () => number) {
  const g = new THREE.Group();
  const n = 4 + Math.floor(rand() * 3);
  for (let j = 0; j < n; j++) {
    const p = new THREE.Mesh(CLOUD_PUFF, CLOUD_MAT);
    const sc = 1.4 + rand() * 1.3;
    p.scale.set(sc, sc * 0.7, sc);
    const a = (j / n) * Math.PI * 2;
    p.position.set(Math.cos(a) * 1.8 * rand() + (j - n / 2) * 0.9, rand() * 0.6, Math.sin(a) * 1.8 * rand());
    g.add(p);
  }
  return g;
}
const CLOUD_PUFF = new THREE.SphereGeometry(1, 18, 12);
const CLOUD_MAT = toon('#9a7458', { transparent: true, opacity: 0.88 });

/** The Base: a round walk-in building with a door, a dome roof, and rooms inside. */
const WALL_R = BASE_RADIUS;
const DOOR_HALF = 0.24; // radians either side of the door
const FLOOR_Y = 0.08; // floor height above the ground at the very middle
const RAMP_LEN = 3;
/** Where things stand inside the Base: compass angle (0 = the door) and distance from the middle. */
export const BASE_LAYOUT: { id: string; kind: 'rack' | 'bench' | 'panel' | 'dock'; label: string; angle: number; dist: number; color?: string }[] = [
  { id: 'rack', kind: 'rack', label: 'Tool Rack', angle: -1.25, dist: 5.4 },
  { id: 'dock', kind: 'dock', label: 'Bot Dock', angle: -2.05, dist: 5.4, color: '#e3a55c' },
  { id: 'map', kind: 'panel', label: 'Map & Data', angle: -2.75, dist: 5.6, color: '#5aa8e8' },
  { id: 'lab', kind: 'panel', label: 'Science Lab', angle: 2.75, dist: 5.6, color: '#b9f0d0' },
  { id: 'drone', kind: 'panel', label: 'Drone Bay', angle: 2.05, dist: 5.4, color: '#ffd166' },
  { id: 'bench', kind: 'bench', label: 'Workbench', angle: 1.25, dist: 5.2 },
];

/**
 * Renders each thing once into a small transparent picture for the menus, so icons match the 3D look.
 * Ids: 'tool_<id>', 'hud_<id>', 'crawler', 'filter', 'station', 'panel_<id>', 'bench', 'rack'.
 */
export function renderIcons(ids: string[], size = 128): Record<string, string> {
  const out: Record<string, string> = {};
  let r: THREE.WebGLRenderer;
  try {
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch { return out; }
  r.setPixelRatio(1);
  r.setSize(size, size, false);
  r.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#fff1e0', '#6a5a70', 1.8));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2);
  sun.position.set(3, 5, 4);
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  for (const id of ids) {
    let obj: THREE.Object3D;
    if (id.startsWith('tool_')) obj = makeTool(id.slice(5) as ToolId);
    else if (id.startsWith('hud_')) obj = makeHudIcon(id.slice(4));
    else if (id.startsWith('panel_')) { const p = makePanel(''); (p.userData.screen as THREE.Mesh).material = glow(BASE_LAYOUT.find((x) => x.id === id.slice(6))?.color ?? '#86d67f'); obj = p; obj.rotation.y = Math.PI; }
    else if (id === 'crawler') obj = makeCrawler();
    else if (id === 'filter') obj = makeFilter();
    else if (id === 'station') obj = makeStationHut();
    else if (id === 'bench') { obj = makeBench(); obj.rotation.y = Math.PI; }
    else { obj = makeRack(); obj.rotation.y = Math.PI; }
    obj.rotation.y += 0.5;
    scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    const rad = box.getSize(new THREE.Vector3()).length() / 2;
    const dist = rad / Math.sin(THREE.MathUtils.degToRad(15)) * 0.95;
    cam.position.set(c.x + dist * 0.35, c.y + dist * 0.3, c.z + dist * 0.88);
    cam.lookAt(c);
    r.render(scene, cam);
    out[id] = r.domElement.toDataURL();
    scene.remove(obj);
  }
  r.dispose();
  r.forceContextLoss();
  return out;
}

// ---------------------------------------------------------------- world

interface Pile { dir: THREE.Vector3; pos: THREE.Vector3; amount: number; max: number; region: number; relic?: string }
interface Wanderer { dir: THREE.Vector3; f: THREE.Vector3; mesh: THREE.Object3D }
interface Mote { from: THREE.Vector3; t: number; speed: number }
interface Cloud { region: number; k: number; mesh: THREE.Group; angle0: number; dist: number; speed: number; dir: THREE.Vector3; size: number; radius: number }
interface Ring { mesh: THREE.Mesh; t: number; grow: number; life: number }

/** Something GARDENER can walk up to and use. */
export interface Spot {
  kind: 'rack' | 'bench' | 'panel' | 'dock' | 'pad' | 'filter' | 'stationPanel';
  id: string;
  label: string;
  region: number;
  pad?: number;
  building?: number;
  pos: THREE.Vector3;
}

/** Compass point `metres` from direction `d`, toward compass angle `a` (0 = toward +z near the pole, else toward the north pole). */
function offsetDir(d: THREE.Vector3, metres: number, a: number) {
  const up = Math.abs(d.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const e = up.clone().sub(d.clone().multiplyScalar(up.dot(d))).normalize();
  const w = new THREE.Vector3().crossVectors(e, d).normalize();
  const t = metres / R;
  const dirT = e.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
  return d.clone().multiplyScalar(Math.cos(t)).addScaledVector(dirT, Math.sin(t)).normalize();
}
/** Direction of a spot inside the Base: `dist` metres from the middle, at compass angle `a` (0 = the door, +z). */
const baseDir = (dist: number, a: number) => {
  const t = dist / R;
  return new THREE.Vector3(Math.sin(t) * Math.sin(a), Math.cos(t), Math.sin(t) * Math.cos(a));
};
/** Places an object on the ground at `d`, standing up, its front (-z) facing `face`. */
function placeOn(obj: THREE.Object3D, d: THREE.Vector3, face: THREE.Vector3, lift = 0) {
  obj.position.copy(surface(d, lift));
  orient(obj, d.clone().normalize(), face);
}

export interface FrameEvents {
  used: number; // amount of work the tool did this frame (dust taken, points tilled...)
  tankFull: boolean;
  deposited: number;
  atHome: boolean;
  relic?: string;
  meteor: boolean;
  homeAngle: number;
  homeDistance: number;
  region: number;
  sectionCleared?: number;
  layer: boolean; // a thick layer of dust came off
  sick: number; // seeds sown sick this frame
  noCloud: boolean; // scrubbing with no cloud overhead
  empty?: 'seeds' | 'water';
  nothing: boolean; // the tool found nothing to work on
  spot: Spot | null;
}

export interface Input { moveX: number; moveY: number; use: boolean }

export class World {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.1, 600);
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private robot = makeRobot();
  private tools: Record<string, THREE.Object3D> = {};
  private homeDir = new THREE.Vector3(0, 1, 0);
  private roof = new THREE.Group();
  private home = new THREE.Group();
  private homeRack!: THREE.Group;
  private homePanels: Record<string, THREE.Group> = {};
  private piles: Pile[] = [];
  private pileMesh: THREE.InstancedMesh;
  private crawlers: Wanderer[] = [];
  private padMarkers: THREE.Group[] = [];
  private builtCount = -1;
  private builtGroup = new THREE.Group();
  private gauges: { b: number; g: THREE.Group }[] = [];
  private stationRacks: { region: number; rack: THREE.Group }[] = [];
  private spots: Spot[] = [];
  private clouds: Cloud[] = [];
  private haze: THREE.Points;
  private motes: Mote[] = [];
  private moteMesh: THREE.InstancedMesh;
  private relicMesh: THREE.Mesh;
  private relicAt: { id: string; pos: THREE.Vector3 } | null = null;
  private meteorMesh: THREE.Group;
  private meteor: { pos: THREE.Vector3; fall: number; until: number } | null = null;
  private drone: THREE.Group;
  private stars: THREE.Points;
  private beam: THREE.Mesh;
  private planetGeo!: THREE.BufferGeometry;
  private planetPos!: Float32Array;
  private planetCol!: Float32Array;
  private groundCol!: Float32Array;
  private cleanSections = new Set<number>();
  private nearBuf: number[] = [];
  private pileTimer = 0;
  private rings: Ring[] = [];
  private drops: THREE.InstancedMesh;
  private dropList: { from: THREE.Vector3; to: THREE.Vector3; t: number }[] = [];
  private tufts: THREE.InstancedMesh;
  private flowers: THREE.InstancedMesh;
  private trunks: THREE.InstancedMesh;
  private crowns: THREE.InstancedMesh;
  private greenKey = '';
  private rows!: THREE.InstancedMesh;
  private seedDots!: THREE.InstancedMesh;
  private sprouts!: THREE.InstancedMesh;
  private sickTufts!: THREE.InstancedMesh;
  private greenTimer = 0;
  private tmpObj = new THREE.Object3D();
  private lastState: GameState | null = null;
  private walkPhase = 0;
  private dir: THREE.Vector3;
  private fwd: THREE.Vector3;
  private camPos = new THREE.Vector3();
  private camUp = new THREE.Vector3(0, 1, 0);
  private camIn = 0;
  private working = 0;
  private time = 0;

  constructor(canvas: HTMLCanvasElement, s: GameState) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene.fog = new THREE.Fog('#8a5a3a', 10, 60);

    // Planet: one vertex per grid point, so every stage can be painted point by point.
    const geo = new THREE.BufferGeometry();
    this.planetPos = new Float32Array(POINT_COUNT * 3);
    this.planetCol = new Float32Array(POINT_COUNT * 3);
    this.groundCol = new Float32Array(POINT_COUNT * 3);
    const tmpC = new THREE.Color();
    const regionCols = REGIONS.map((r) => new THREE.Color(r.ground));
    for (let i = 0; i < POINT_COUNT; i++) {
      const p = POINTS[i];
      const w = regionWeights(p);
      tmpC.setRGB(0, 0, 0);
      w.forEach((x, r) => { if (x > 0.002) { tmpC.r += regionCols[r].r * x; tmpC.g += regionCols[r].g * x; tmpC.b += regionCols[r].b * x; } });
      tmpC.multiplyScalar(0.86 + THREE.MathUtils.clamp(HEIGHTS[i] * 0.06, -0.12, 0.1) + hash(p[0] * 50, p[1] * 50, p[2] * 50) * 0.1);
      this.groundCol.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
    }
    let tris = TRIANGLES;
    {
      const [a0, b0, c0] = [POINTS[tris[0]], POINTS[tris[1]], POINTS[tris[2]]].map((v) => new THREE.Vector3(...v));
      const n = new THREE.Vector3().crossVectors(b0.clone().sub(a0), c0.clone().sub(a0));
      if (n.dot(a0) < 0) { tris = tris.slice(); for (let k = 0; k < tris.length; k += 3) [tris[k + 1], tris[k + 2]] = [tris[k + 2], tris[k + 1]]; }
    }
    geo.setIndex(tris);
    geo.setAttribute('position', new THREE.BufferAttribute(this.planetPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.planetCol, 3));
    for (let i = 0; i < POINT_COUNT; i++) this.paintPoint(i, s);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    this.planetGeo = geo;
    this.scene.add(new THREE.Mesh(geo, toon('#ffffff', { vertexColors: true })));
    S.takeDirty();
    for (let k = 0; k < SECTION_POINTS.length; k++) if (S.isSectionClean(s, k)) this.cleanSections.add(k);

    this.addScenery();
    this.buildHome();

    // Build pads
    PADS.forEach((p) => {
      const m = makePadMarker(p.kind, new THREE.Vector3(...p.dir));
      this.padMarkers.push(m);
      this.scene.add(m);
    });
    this.scene.add(this.builtGroup);

    // Dust piles
    const pileGeo = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    pileGeo.scale(1, 0.7, 1);
    pileGeo.translate(0, -0.1, 0);
    this.pileMesh = new THREE.InstancedMesh(pileGeo, toon('#d8a56e', {}), PILE_COUNT);
    this.pileMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < PILE_COUNT; i++) {
      this.piles.push({ dir: new THREE.Vector3(), pos: new THREE.Vector3(), amount: 0, max: 0, region: 0 });
      this.pileMesh.setColorAt(i, new THREE.Color('#ffffff'));
    }
    this.scene.add(this.pileMesh);

    this.moteMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), glow('#f0c088'), 120);
    this.moteMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.moteMesh);
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.08, 8, 6), glow('#7ff3ff'), 120);
    this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.drops);

    // Grass tufts, flowers and trees: rebuilt from the soil now and then.
    const blade = (a: number) => new THREE.ConeGeometry(0.07, 0.42, 4).translate(0, 0.21, 0).rotateZ(0.25).rotateY(a);
    const tuftGeo = mergeGeometries([blade(0), blade(2.1), blade(4.2)]);
    this.tufts = new THREE.InstancedMesh(tuftGeo, toon(GRASS), POINT_COUNT);
    const flowerGeo = mergeGeometries([new THREE.CylinderGeometry(0.02, 0.02, 0.4, 5).translate(0, 0.2, 0), new THREE.SphereGeometry(0.11, 10, 8).translate(0, 0.44, 0)]);
    this.flowers = new THREE.InstancedMesh(flowerGeo, toon('#ffffff'), 1500);
    this.trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.22, 1.6, 10).translate(0, 0.8, 0), toon('#8a5a3a'), 500);
    this.crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2).scale(1, 1.15, 1).translate(0, 2.2, 0), toon('#5fae4e'), 500);
    // Tilled rows, seeds, sprouts and sick seedlings, so every stage reads clearly up close.
    const ridge = (z: number) => rbox(1.1, 0.12, 0.2, 0.05).translate(0, 0.02, z);
    this.rows = new THREE.InstancedMesh(mergeGeometries([ridge(-0.4), ridge(0), ridge(0.4)]), toon(SOIL_DARK), POINT_COUNT);
    const seed = (x: number, z: number) => new THREE.SphereGeometry(0.06, 6, 4).translate(x, 0.12, z);
    this.seedDots = new THREE.InstancedMesh(mergeGeometries([seed(-0.3, -0.4), seed(0.2, -0.4), seed(-0.1, 0), seed(0.35, 0), seed(-0.35, 0.4), seed(0.1, 0.4)]), toon('#f0e2a8'), POINT_COUNT);
    const sprout = (x: number, z: number, a: number) => new THREE.ConeGeometry(0.05, 0.3, 4).translate(0, 0.15, 0).rotateZ(0.3).rotateY(a).translate(x, 0.05, z);
    this.sprouts = new THREE.InstancedMesh(mergeGeometries([sprout(-0.3, -0.4, 0), sprout(0.2, 0, 2), sprout(-0.2, 0.4, 4)]), toon('#9be07a'), POINT_COUNT);
    this.sickTufts = new THREE.InstancedMesh(mergeGeometries([sprout(-0.3, -0.4, 0), sprout(0.2, 0, 2), sprout(-0.2, 0.4, 4)]).rotateX(0.5), toon('#c9b25a'), POINT_COUNT);
    for (const m of [this.tufts, this.flowers, this.trunks, this.crowns, this.rows, this.seedDots, this.sprouts, this.sickTufts]) { m.count = 0; m.frustumCulled = false; this.scene.add(m); }

    // Player and the tools in hand
    this.dir = v3(s.player.p).normalize();
    this.fwd = v3(s.player.f);
    this.scene.add(this.robot.group);
    for (const t of TOOLS) {
      const m = makeTool(t.id);
      m.scale.setScalar(0.9);
      m.position.set(0.62, 0.35, -0.55);
      m.rotation.x = -0.5;
      m.visible = false;
      this.robot.group.add(m);
      this.tools[t.id] = m;
    }
    // A thin beam from the scrubber up into the cloud you are pulling down.
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.9, 1, 16, 1, true), glow('#c8bfff', 0.25));
    this.beam.geometry.translate(0, 0.5, 0);
    this.beam.visible = false;
    this.scene.add(this.beam);

    // Lights
    this.hemi = new THREE.HemisphereLight('#ffd6a8', '#4a2a20', 1.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff1d6', 2.2);
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Floating haze specks
    const hz = new Float32Array(400 * 3);
    for (let i = 0; i < 400; i++) { hz[i * 3] = (Math.random() - 0.5) * 50; hz[i * 3 + 1] = Math.random() * 14; hz[i * 3 + 2] = (Math.random() - 0.5) * 50; }
    const hzGeo = new THREE.BufferGeometry();
    hzGeo.setAttribute('position', new THREE.BufferAttribute(hz, 3));
    this.haze = new THREE.Points(hzGeo, new THREE.PointsMaterial({ map: DOT, depthWrite: false, color: '#e0b080', size: 0.1, transparent: true, opacity: 0.8 }));
    this.scene.add(this.haze);

    // Stars
    const st = new Float32Array(500 * 3);
    for (let i = 0; i < 500; i++) { const d = randomDir().multiplyScalar(400); st.set([d.x, d.y, d.z], i * 3); }
    const stGeo = new THREE.BufferGeometry();
    stGeo.setAttribute('position', new THREE.BufferAttribute(st, 3));
    this.stars = new THREE.Points(stGeo, new THREE.PointsMaterial({ map: DOT, depthWrite: false, color: '#ffffff', size: 3, sizeAttenuation: false, fog: false, transparent: true }));
    this.scene.add(this.stars);

    // Dust clouds: five over each region. They shrink and vanish one by one as the region's air clears.
    const crand = seeded(11);
    REGIONS.forEach((_, r) => {
      for (let k = 0; k < CLOUDS_PER_REGION; k++) {
        const mesh = makeDustCloud(crand);
        this.scene.add(mesh);
        this.clouds.push({ region: r, k, mesh, angle0: crand() * Math.PI * 2, dist: (r === 0 ? 8 : 3) + crand() * 11, speed: (0.02 + crand() * 0.03) * (crand() < 0.5 ? -1 : 1), dir: new THREE.Vector3(), size: 0, radius: 0 });
      }
    });

    // Relic, meteor and courier drone
    this.relicMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), glow('#ffd166'));
    this.relicMesh.visible = false;
    this.scene.add(this.relicMesh);
    this.meteorMesh = new THREE.Group();
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), glow('#fff6c8'));
    const trail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.3, 4, 6, 1, true), glow('#ffd166', 0.5));
    trail.position.y = 2.2;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 30, 6, 1, true), glow('#fff6c8', 0.3));
    pillar.position.y = 15;
    this.meteorMesh.add(shard, trail, pillar);
    this.meteorMesh.visible = false;
    this.scene.add(this.meteorMesh);
    this.drone = makeDrone();
    this.drone.visible = false;
    this.scene.add(this.drone);

    this.syncBuildings(s);
    this.resize();
  }

  get ok() { return !!this.renderer.getContext(); }

  /**
   * The walk-in Base: one rigid building standing straight up at the north pole, on a flat round plinth.
   * Floor, a ring of wall with a door and a ramp, a dome roof, and the rooms inside.
   */
  private buildHome() {
    const g = this.home;
    g.position.set(0, R + FLOOR_Y, 0);
    this.scene.add(g);
    const at = (obj: THREE.Object3D, dist: number, a: number, y = 0) => {
      obj.position.set(Math.sin(a) * dist, y, Math.cos(a) * dist);
      obj.rotation.y = a; // front (-z) faces the middle of the room
      g.add(obj);
      return obj;
    };
    // Plinth and floor
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(WALL_R + 0.5, WALL_R + 0.9, 1.6, 64), toon('#b8a890'));
    plinth.position.y = -0.8;
    g.add(plinth);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(WALL_R + 0.3, WALL_R + 0.3, 0.06, 64), toon('#d9cbb3'));
    floor.position.y = -0.02;
    g.add(floor);
    const rug = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.04, 48), toon('#e3a55c'));
    rug.position.y = 0.02;
    g.add(rug);
    // Ramp down from the door to the ground.
    const ramp = new THREE.Mesh(rbox(2.8, 0.3, RAMP_LEN + 0.6, 0.1), toon('#b8a890'));
    const drop = WALL_R + RAMP_LEN;
    const fall = drop * drop / (2 * R) + FLOOR_Y;
    ramp.position.set(0, -fall / 2 - 0.12, WALL_R + RAMP_LEN / 2);
    ramp.rotation.x = Math.atan2(fall, RAMP_LEN);
    g.add(ramp);
    // Wall segments
    const segMat = toon(CREAM);
    const bandMat = toon(ORANGE);
    const n = 44;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 - Math.PI;
      if (Math.abs(a) < DOOR_HALF + 0.05) continue;
      const seg = new THREE.Group();
      const wall = new THREE.Mesh(rbox(1.08, 2.6, 0.4, 0.12), segMat);
      wall.position.y = 1.3;
      const band = new THREE.Mesh(rbox(1.1, 0.22, 0.44, 0.08), bandMat);
      band.position.y = 1.9;
      seg.add(wall, band);
      if (k % 4 === 2) { const win = new THREE.Mesh(rbox(0.6, 0.5, 0.46, 0.12), toon('#9fd8ff')); win.position.y = 1.3; seg.add(win); }
      at(seg, WALL_R, a);
    }
    for (const side of [-1, 1]) {
      const post = new THREE.Group();
      const m = new THREE.Mesh(rbox(0.5, 3.0, 0.6, 0.15), toon(ORANGE));
      m.position.y = 1.5;
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), glow('#86d67f'));
      light.position.y = 3.15;
      post.add(m, light);
      at(post, WALL_R, side * (DOOR_HALF + 0.05));
    }
    // Dome roof: hidden while you (or the camera) are inside so it never blocks the view.
    const dome = new THREE.Mesh(new THREE.SphereGeometry(WALL_R + 0.35, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), toon('#e8e2f2'));
    dome.scale.y = 0.42;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.5, 24), toon(ORANGE));
    cap.position.y = (WALL_R + 0.35) * 0.42;
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 40, 24, 1, true), glow('#86d67f', 0.3));
    beacon.position.y = 22;
    this.roof.add(dome, cap, beacon);
    this.roof.position.y = 2.5;
    g.add(this.roof);
    // Rooms inside
    g.updateMatrixWorld(true);
    for (const it of BASE_LAYOUT) {
      const obj = it.kind === 'rack' ? makeRack() : it.kind === 'bench' ? makeBench() : makePanel(it.color ?? '#86d67f');
      at(obj, it.dist, it.angle);
      if (it.kind === 'rack') this.homeRack = obj;
      if (it.kind === 'panel' || it.kind === 'dock') this.homePanels[it.id] = obj;
      const front = new THREE.Vector3(Math.sin(it.angle) * (it.dist - 1.4), 0, Math.cos(it.angle) * (it.dist - 1.4));
      g.updateMatrixWorld(true);
      this.spots.push({ kind: it.kind, id: it.id, label: it.label, region: 0, pos: g.localToWorld(front) });
    }
    at(makeHopper(), 0, 0);
    // The lander that brought you here rests just outside, behind the Base.
    const lander = modelMesh('base', 4.2, 0.4);
    if (lander) {
      const lg = new THREE.Group();
      lg.add(lander);
      const d = baseDir(13.5, Math.PI * 0.82);
      placeOn(lg, d, new THREE.Vector3().sub(d).add(this.homeDir).normalize(), -0.1);
      this.scene.add(lg);
    }
  }

  /** How far above the bare ground something stands at `d`: the Base floor and its door ramp are raised. */
  floorLift(d: THREE.Vector3) {
    const th = d.angleTo(this.homeDir);
    const rho = th * R;
    const floor = (R + FLOOR_Y) / Math.cos(th) - (R + heightAt(d));
    if (rho < WALL_R + 0.3) return floor;
    const a = Math.atan2(d.x, d.z);
    if (Math.abs(a) < DOOR_HALF + 0.12 && rho < WALL_R + RAMP_LEN) return floor * (1 - (rho - WALL_R - 0.3) / (RAMP_LEN - 0.3));
    return 0;
  }

  /** Turns settled cloud dust into a pile under one of the region's clouds. */
  private spawnPile(p: Pile, region: number, amount: number) {
    const over = this.clouds.filter((c) => c.region === region && c.size > 0.05);
    let d = new THREE.Vector3();
    for (let k = 0; k < 8; k++) {
      if (over.length) {
        const c = over[Math.floor(Math.random() * over.length)];
        d = offsetDir(c.dir, Math.random() * c.radius, Math.random() * Math.PI * 2);
      } else {
        const pts = REGION_POINTS[region];
        d = new THREE.Vector3(...POINTS[pts[Math.floor(Math.random() * pts.length)]]);
      }
      if (d.angleTo(this.homeDir) * R > WALL_R + 2 && POINT_REGION[this.nearestPoint(d)] === region) break;
    }
    p.dir.copy(d);
    p.pos.copy(surface(d, -0.05));
    p.max = amount;
    p.amount = amount;
    p.region = region;
    p.relic = undefined;
  }

  /** Colour and height of one grid point from its dust layers and soil stage. */
  private paintPoint(i: number, s: GameState) {
    const g = this.groundCol;
    let r = g[i * 3], gg = g[i * 3 + 1], b = g[i * 3 + 2];
    const p = POINTS[i];
    const L = LAYERS[i];
    const rem = s.dust[i] * L;
    let lift = 0;
    const hsh = hash(i * 0.37, 1.3, 2.1);
    if (rem > 0) {
      // Dust carpet. Each extra layer is darker and stands a little higher, so you can watch it come off.
      const layers = Math.ceil(rem - 1e-6);
      const dark = 1 - 0.1 * (layers - 1);
      const k = Math.min(1, rem * 1.6);
      const dr = (0.72 + (hsh - 0.5) * 0.1) * dark, dg = (0.60 + (hsh - 0.5) * 0.1) * dark * (1 - 0.02 * (layers - 1)), db = (0.49 + (hsh - 0.5) * 0.08) * dark * (1 - 0.05 * (layers - 1));
      r += (dr - r) * k; gg += (dg - gg) * k; b += (db - b) * k;
      lift = 0.22 * Math.min(1, rem) + 0.13 * Math.max(0, rem - 1);
    } else {
      const so = s.soil[i];
      const rows = Math.sin((p[0] * 0.7 + p[2] * 0.7 + p[1] * 0.2) * R * 2.6) > 0 ? 1 : 0.8;
      if (so === SOIL.TILLED || so === SOIL.SEEDED || so === SOIL.GROWING) {
        const wet = so === SOIL.GROWING ? 0.7 : 1;
        r = r * 0.62 * rows * wet; gg = gg * 0.55 * rows * wet; b = b * 0.5 * rows * wet;
        if (so === SOIL.SEEDED && hsh > 0.55) { r = 0.9; gg = 0.82; b = 0.55; }
        if (so === SOIL.GROWING) { const t = s.grow[i]; r += (0.42 - r) * t * 0.8; gg += (0.7 - gg) * t * 0.8; b += (0.3 - b) * t * 0.8; }
      } else if (so === SOIL.GRASS) {
        r = 0.42 + (hsh - 0.5) * 0.08; gg = 0.72 + (hsh - 0.5) * 0.1; b = 0.33;
      } else if (so === SOIL.SICK) {
        r = 0.72 * rows; gg = 0.66 * rows; b = 0.36 * rows;
      }
    }
    this.planetCol[i * 3] = r; this.planetCol[i * 3 + 1] = gg; this.planetCol[i * 3 + 2] = b;
    const h = R + HEIGHTS[i] + lift;
    this.planetPos[i * 3] = p[0] * h; this.planetPos[i * 3 + 1] = p[1] * h; this.planetPos[i * 3 + 2] = p[2] * h;
  }

  /** Per-region scenery: boulders, ice, vents. */
  private addScenery() {
    const rand = seeded(7);
    const place = (geo: THREE.BufferGeometry, mat: THREE.Material, region: number, n: number, size: [number, number], squash = 0.7) => {
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      const m = new THREE.Matrix4();
      const pts = REGION_POINTS[region];
      let placed = 0;
      for (let i = 0; i < n * 3 && placed < n; i++) {
        const d = new THREE.Vector3(...POINTS[pts[Math.floor(rand() * pts.length)]]);
        // Keep the Base and the build pads clear.
        if (d.angleTo(this.homeDir) * R < WALL_R + 4) continue;
        if (PADS.some((pad) => d.angleTo(new THREE.Vector3(...pad.dir)) * R < PAD_RADIUS + 1.5)) continue;
        const sc = size[0] + rand() * (size[1] - size[0]);
        m.compose(surface(d, -0.15), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6)), new THREE.Vector3(sc, sc * squash, sc));
        mesh.setMatrixAt(placed++, m);
      }
      mesh.count = placed;
      this.scene.add(mesh);
    };
    const rock = new THREE.IcosahedronGeometry(0.6, 2);
    place(rock, toon('#6e4636'), 1, 140, [0.5, 2.4]);
    place(rock, toon('#7a4a3a'), 0, 18, [0.3, 0.9]);
    place(rock, toon('#8a6a62'), 3, 40, [0.4, 1.2]);
    place(rock, toon('#9a3f2c'), 4, 50, [0.6, 1.8], 1.1);
    place(rbox(1.2, 1, 1.2, 0.35), toon('#e6f4ff', { transparent: true, opacity: 0.92 }), 6, 70, [0.5, 1.6], 0.8);
    place(new THREE.ConeGeometry(0.7, 1.4, 20), toon('#5a3e50'), 5, 45, [0.6, 1.4], 1);
    place(new THREE.SphereGeometry(0.22, 16, 12), glow('#ffb36b'), 5, 45, [0.6, 1.4], 1);
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Makes buildings, pad markers and walk-up spots match the save. */
  syncBuildings(s: GameState) {
    if (this.builtCount === s.buildings.length) return;
    this.builtCount = s.buildings.length;
    this.builtGroup.clear();
    this.gauges = [];
    this.stationRacks = [];
    this.spots = this.spots.filter((x) => x.region === 0 && x.kind !== 'pad' && x.kind !== 'filter');
    s.buildings.forEach((b, bi) => {
      const pad = PADS[b.pad];
      const d = new THREE.Vector3(...pad.dir);
      const face = new THREE.Vector3(0, 1, 0);
      if (b.kind === 'station') {
        const hut = makeStationHut();
        placeOn(hut, d, face, -0.1);
        this.builtGroup.add(hut);
        hut.updateMatrixWorld(true);
        const rack = hut.userData.rack as THREE.Group;
        const panel = hut.userData.panel as THREE.Group;
        this.stationRacks.push({ region: b.region, rack });
        const front = (o: THREE.Object3D) => o.localToWorld(new THREE.Vector3(0, 0, -1.2));
        this.spots.push({ kind: 'rack', id: 'rack', label: 'Tool Rack', region: b.region, pos: front(rack) });
        this.spots.push({ kind: 'stationPanel', id: 'station', label: 'Bot Bay', region: b.region, pos: front(panel) });
      } else {
        const f = makeFilter();
        placeOn(f, d, face, -0.1);
        this.builtGroup.add(f);
        const gauge = makeGauge();
        gauge.position.copy(surface(d, 2.6));
        this.builtGroup.add(gauge);
        this.gauges.push({ b: bi, g: gauge });
        this.spots.push({ kind: 'filter', id: 'filter', label: 'Air Filter', region: b.region, building: bi, pos: surface(d) });
      }
    });
    PADS.forEach((p, k) => {
      const built = S.padBuilt(s, k);
      this.padMarkers[k].visible = !built;
      if (!built) this.spots.push({ kind: 'pad', id: p.kind, label: p.kind === 'station' ? 'Station pad' : 'Filter pad', region: p.region, pad: k, pos: surface(new THREE.Vector3(...p.dir)) });
    });
  }

  dropMeteor(seconds = 30) {
    const d = this.dir.clone().add(randomDir().multiplyScalar(0.55)).normalize();
    if (d.angleTo(this.dir) < 0.25) d.add(this.fwd.clone().multiplyScalar(0.4)).normalize();
    this.meteor = { pos: surface(d, 0.6), fall: 1, until: this.time + seconds };
    this.meteorMesh.visible = true;
  }

  get meteorActive() { return !!this.meteor; }

  /** Hides a relic in a glinting dust pile somewhere in its region. */
  hideRelic(id: string, region: number) {
    if (this.piles.some((p) => p.relic) || this.relicAt) return false;
    const free = this.piles.find((p) => p.amount <= 0) ?? this.piles[0];
    this.spawnPile(free, region, DUST_UNIT * 20);
    free.relic = id;
    return true;
  }

  /** Is the player inside the Base walls? */
  private insideHome(d = this.dir) { return d.angleTo(this.homeDir) * R < WALL_R - 0.3; }

  /** Keeps GARDENER out of the Base walls (the door is the way in and out). */
  private collide(prev: THREE.Vector3) {
    const band = (d: THREE.Vector3) => {
      const rho = d.angleTo(this.homeDir) * R;
      const a = Math.atan2(d.x, d.z);
      return Math.abs(rho - WALL_R) < 0.6 && Math.abs(a) > DOOR_HALF - 0.04;
    };
    if (!band(this.dir)) return;
    // Slide along the wall: keep only the sideways part of the step.
    const step = this.dir.clone().sub(prev);
    const radial = prev.clone().sub(this.homeDir.clone().multiplyScalar(prev.dot(this.homeDir))).normalize();
    const slid = prev.clone().add(step.sub(radial.multiplyScalar(step.dot(radial)))).normalize();
    this.dir.copy(band(slid) ? prev : slid);
  }

  update(dt: number, input: Input, s: GameState): FrameEvents {
    this.time += dt;
    this.lastState = s;
    this.syncBuildings(s);
    const ev: FrameEvents = { used: 0, tankFull: false, deposited: 0, atHome: false, meteor: false, homeAngle: 0, homeDistance: 0, region: 0, layer: false, sick: 0, noCloud: false, nothing: false, spot: null };

    // ---- Movement on the sphere: stick Y walks, stick X turns.
    const prev = this.dir.clone();
    const turn = -input.moveX * 2.4 * dt;
    if (turn) this.fwd.applyAxisAngle(this.dir, turn);
    const speed = S.gear(s, 'speed') * input.moveY;
    if (speed) {
      this.dir.add(this.fwd.clone().multiplyScalar((speed * dt) / R)).normalize();
      this.collide(prev);
      this.walkPhase += dt * Math.abs(input.moveY) * 10;
    }
    this.fwd.sub(this.dir.clone().multiplyScalar(this.fwd.dot(this.dir))).normalize();
    const inside = this.insideHome();
    const pos = surface(this.dir, this.floorLift(this.dir));
    this.robot.group.position.copy(pos);
    orient(this.robot.group, this.dir, this.fwd);
    const swing = speed ? Math.sin(this.walkPhase) * 0.6 : 0;
    this.robot.legs[0].rotation.x = swing;
    this.robot.legs[1].rotation.x = -swing;
    if (this.robot.waddle) this.robot.waddle.rotation.z = swing * 0.18;
    this.robot.group.position.addScaledVector(this.dir, speed ? Math.abs(Math.sin(this.walkPhase)) * 0.08 : 0);
    s.player.p = arr(this.dir);
    s.player.f = arr(this.fwd);
    ev.region = POINT_REGION[this.nearestPoint(this.dir)];
    for (const t of TOOLS) this.tools[t.id].visible = s.tool === t.id;

    // ---- Clouds drift slowly over their regions and shrink as the air clears.
    for (const c of this.clouds) {
      const share = S.airShare(s, c.region);
      const size = THREE.MathUtils.clamp(share * CLOUDS_PER_REGION - c.k, 0, 1);
      c.size += (size - c.size) * Math.min(1, dt * 2);
      const center = new THREE.Vector3(...REGIONS[c.region].center);
      c.dir.copy(offsetDir(center, c.dist, c.angle0 + this.time * c.speed / Math.max(4, c.dist) * 4));
      const sc = c.size > 0.02 ? 0.35 + 0.65 * Math.sqrt(c.size) : 0;
      c.radius = 1.5 + 4.2 * sc;
      c.mesh.visible = sc > 0;
      c.mesh.scale.setScalar(sc * 1.15);
      c.mesh.position.copy(c.dir).multiplyScalar(R + heightAt(c.dir) + 10 + c.k * 0.6);
      c.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.dir);
      c.mesh.rotateY(this.time * 0.02 + c.k);
    }

    // ---- Using the tool in hand
    const cap = S.tankCap(s);
    const nozzle = pos.clone().addScaledVector(this.fwd, 1.2);
    const nozzleDir = this.dir.clone().addScaledVector(this.fwd, 1.6 / R).normalize();
    const reach = S.reach(s) * (hasMagnet(s) ? 1.4 : 1);
    this.working = Math.max(0, this.working - dt * 4);
    this.beam.visible = false;
    const toolMesh = s.tool ? this.tools[s.tool] : null;
    if (toolMesh) toolMesh.rotation.x = s.tool === 'scrubber' && input.use ? 0.2 : -0.5;
    if (input.use && s.tool) {
      const pts = pointsNear([nozzleDir.x, nozzleDir.y, nozzleDir.z], reach / R, this.nearBuf);
      if (s.tool === 'vacuum' || s.tool === 'scrubber') {
        if (s.tank >= cap) ev.tankFull = true;
      }
      if (s.tool === 'vacuum' && !ev.tankFull) this.useVacuum(s, dt, pts, nozzle, reach, ev);
      else if (s.tool === 'scrubber' && !ev.tankFull) {
        const over = this.clouds.filter((c) => c.size > 0.03 && c.dir.angleTo(this.dir) * R < c.radius + (hasMagnet(s) ? 2 : 0));
        if (!over.length) ev.noCloud = true;
        else {
          const c = over.reduce((a, b) => (a.dir.angleTo(this.dir) < b.dir.angleTo(this.dir) ? a : b));
          ev.used = S.scrub(s, c.region, dt);
          if (ev.used > 0) {
            this.working = 1;
            for (let k = 0; k < 3; k++) if (Math.random() < dt * 25) this.addMote(c.mesh.position.clone().add(randomDir().multiplyScalar(2)), 0.8);
            const top = c.mesh.position.clone();
            const base = pos.clone().addScaledVector(this.dir, 1.6);
            this.beam.visible = true;
            this.beam.position.copy(base);
            this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(base).normalize());
            this.beam.scale.set(1 + Math.sin(this.time * 20) * 0.08, top.distanceTo(base), 1);
          }
        }
      } else if (s.tool === 'tiller') {
        ev.used = S.tillPoints(s, sortNear(pts, nozzleDir), dt);
        if (ev.used) { this.working = 1; this.puffAt(pts, '#8a5a3a'); }
        else if (!pts.some((i) => s.dust[i] <= 0 && (s.soil[i] === SOIL.BARE || s.soil[i] === SOIL.SICK))) ev.nothing = true;
      } else if (s.tool === 'seeds') {
        if (s.seeds < 1) ev.empty = 'seeds';
        else {
          const r = S.sowPoints(s, sortNear(pts, nozzleDir), dt);
          ev.used = r.sown;
          ev.sick = r.sick;
          if (r.sown) this.working = 1;
          else if (!pts.some((i) => s.soil[i] === SOIL.TILLED)) ev.nothing = true;
        }
      } else if (s.tool === 'can') {
        if (s.water < 1) ev.empty = 'water';
        else {
          ev.used = S.waterPoints(s, sortNear(pts, nozzleDir), dt);
          if (ev.used) this.working = 1;
          else if (!pts.some((i) => s.soil[i] === SOIL.SEEDED)) ev.nothing = true;
          for (let k = 0; k < 3; k++) if (this.dropList.length < 120 && Math.random() < dt * 40) {
            const i = pts[Math.floor(Math.random() * pts.length)];
            if (i !== undefined) this.dropList.push({ from: nozzle.clone().addScaledVector(this.dir, 0.8), to: new THREE.Vector3(...POINTS[i]).multiplyScalar(R + HEIGHTS[i] + 0.1), t: 0 });
          }
        }
      }
    }
    // Thick dust layers that came off: a little puff each.
    if (S.layerPops.length) {
      for (const i of S.layerPops.splice(0)) {
        if (new THREE.Vector3(...POINTS[i]).angleTo(this.dir) * R < 6) { ev.layer = true; this.ring(surface(new THREE.Vector3(...POINTS[i]), 0.35), '#b08860', 0.5, 1.8, 0.6); }
      }
    }
    if (Math.random() < dt) for (const k of [...this.cleanSections]) if (!S.isSectionClean(s, k)) this.cleanSections.delete(k);
    this.updateDrops(dt);
    this.updateRings(dt);
    this.repaint();

    // ---- Home: inside the Base, or at a station, the tank empties itself.
    const homes = [this.homeDir.clone(), ...s.buildings.filter((b) => b.kind === 'station').map((b) => new THREE.Vector3(...PADS[b.pad].dir))];
    const nearest = homes.reduce((a, b) => (a.angleTo(this.dir) < b.angleTo(this.dir) ? a : b));
    const homeDist = nearest.angleTo(this.dir) * R;
    ev.atHome = inside || (!nearest.equals(this.homeDir) && homeDist < 3.8);
    if (ev.atHome) {
      if (s.tank > 0) ev.deposited = S.deposit(s);
    }
    const tangent = nearest.clone().sub(this.dir.clone().multiplyScalar(nearest.dot(this.dir)));
    if (tangent.lengthSq() > 1e-8) {
      tangent.normalize();
      const right = new THREE.Vector3().crossVectors(this.fwd, this.dir);
      ev.homeAngle = Math.atan2(tangent.dot(right), tangent.dot(this.fwd));
    }
    ev.homeDistance = homeDist;

    // ---- Walk-up spots
    let best: Spot | null = null, bd = INTERACT_RADIUS;
    for (const sp of this.spots) {
      const d = sp.pos.distanceTo(pos);
      if (d < bd && (sp.kind !== 'pad' || d < PAD_RADIUS)) { bd = d; best = sp; }
    }
    ev.spot = best;

    // ---- Base rooms light up as you buy them; the rack shows which tools hang on it.
    const showRack = (rack: THREE.Group) => {
      const slots = rack.userData.slots as Record<string, THREE.Object3D>;
      for (const t of TOOLS) slots[t.id].visible = S.hasTool(s, t.id) && s.tool !== t.id;
    };
    showRack(this.homeRack);
    for (const sr of this.stationRacks) showRack(sr.rack);
    for (const [id, g] of Object.entries(this.homePanels)) {
      const on = id === 'dock' || S.hasModule(s, id);
      const screen = g.userData.screen as THREE.Mesh;
      const mat = screen.material as THREE.MeshBasicMaterial;
      mat.color.set(on ? g.userData.color : '#1a1a2e');
      if (on) mat.color.multiplyScalar(0.85 + Math.sin(this.time * 2 + id.length) * 0.15);
    }
    // Roof fades away when you walk in.
    this.camIn += ((inside ? 1 : 0) - this.camIn) * Math.min(1, dt * 4);
    // Hide the roof while you or the camera are inside it, so it never blocks the view.
    this.roof.visible = this.camIn < 0.6 && this.camPos.clone().normalize().angleTo(this.homeDir) * R > WALL_R + 1.5;
    // Pads glow green once their ground is clean.
    PADS.forEach((p, k) => {
      const m = this.padMarkers[k];
      if (!m.visible) return;
      const ready = S.padReady(s, k);
      const mat = m.userData.mat as THREE.MeshBasicMaterial;
      mat.color.set(ready ? '#86d67f' : '#fff3b0');
      mat.opacity = ready ? 0.65 + Math.sin(this.time * 4) * 0.25 : 0.6;
      const ghost = m.userData.ghost as THREE.Group;
      ghost.rotation.y = this.time * 0.4;
      ghost.position.y = 2.6 + Math.sin(this.time * 1.5 + k) * 0.15;
    });
    for (const gg of this.gauges) {
      const b = s.buildings[gg.b];
      const fill = gg.g.userData.fill as THREE.Mesh;
      fill.scale.x = Math.max(0.02, b.clog);
      (fill.material as THREE.MeshBasicMaterial).color.set(b.clog > 0.9 ? (Math.sin(this.time * 8) > 0 ? '#ff6b6b' : '#ffd166') : b.clog > 0.6 ? '#ffd166' : '#86d67f');
      gg.g.quaternion.copy(this.camera.quaternion);
    }

    // ---- Relics and meteors
    if (this.relicAt) {
      this.relicMesh.visible = true;
      this.relicMesh.position.copy(this.relicAt.pos).addScaledVector(this.relicAt.pos.clone().normalize(), Math.sin(this.time * 3) * 0.2);
      this.relicMesh.rotation.y += dt * 2;
      if (this.relicAt.pos.distanceTo(pos) < 2.2) { ev.relic = this.relicAt.id; this.relicAt = null; this.relicMesh.visible = false; }
    }
    if (this.meteor) {
      const m = this.meteor;
      m.fall = Math.max(0, m.fall - dt * 0.8);
      const n = m.pos.clone().normalize();
      this.meteorMesh.position.copy(m.pos).addScaledVector(n, m.fall * 40);
      this.meteorMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      this.meteorMesh.children[0].rotation.y += dt * 3;
      (this.meteorMesh.children[1] as THREE.Mesh).visible = m.fall > 0;
      if (m.fall === 0 && m.pos.distanceTo(pos) < 2.4) { ev.meteor = true; this.meteor = null; }
      else if (this.time > m.until) this.meteor = null;
      if (!this.meteor) this.meteorMesh.visible = false;
    }

    // ---- Piles: settled cloud dust lands as piles under the clouds
    this.pileTimer += dt;
    if (this.pileTimer > 0.4) {
      this.pileTimer = 0;
      for (let r = 0; r < REGIONS.length; r++) {
        const unit = DUST_UNIT * 12;
        if (s.settled[r] < unit) continue;
        const free = this.piles.find((p) => p.amount <= 0 && !p.relic);
        if (!free) break;
        const amount = Math.min(s.settled[r], unit * (1 + Math.random() * 3));
        s.settled[r] -= amount;
        this.spawnPile(free, r, amount);
      }
    }
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    this.piles.forEach((p, i) => {
      const unit = DUST_UNIT * 12;
      const sc = p.amount > 0 ? 0.35 + Math.sqrt(p.amount / unit) * 0.7 : 0;
      q.setFromUnitVectors(yAxis, p.dir);
      mtx.compose(p.pos, q, new THREE.Vector3(sc, sc, sc));
      this.pileMesh.setMatrixAt(i, mtx);
      if (p.relic) this.pileMesh.setColorAt(i, new THREE.Color().setHSL(0.12, 1, 0.65 + Math.sin(this.time * 6) * 0.15));
      else this.pileMesh.setColorAt(i, new THREE.Color('#ffffff'));
    });
    this.pileMesh.instanceMatrix.needsUpdate = true;
    if (this.pileMesh.instanceColor) this.pileMesh.instanceColor.needsUpdate = true;

    // ---- Motes fly into the nozzle
    for (let i = this.motes.length - 1; i >= 0; i--) {
      const m = this.motes[i];
      m.t += dt * m.speed;
      if (m.t >= 1) this.motes.splice(i, 1);
    }
    for (let i = 0; i < 120; i++) {
      const m = this.motes[i];
      if (m) {
        const p = m.from.clone().lerp(nozzle, m.t).addScaledVector(this.dir, Math.sin(m.t * Math.PI) * 0.6);
        mtx.makeTranslation(p.x, p.y, p.z);
      } else mtx.makeScale(0, 0, 0);
      this.moteMesh.setMatrixAt(i, mtx);
    }
    this.moteMesh.instanceMatrix.needsUpdate = true;
    if (toolMesh) toolMesh.scale.setScalar(0.9 * (1 + this.working * 0.08 * Math.sin(this.time * 40)));

    this.robot.fill.scale.y = Math.max(0.02, s.tank / cap);
    (this.robot.bulb.material as THREE.MeshBasicMaterial).color.set(s.tank >= cap && Math.sin(this.time * 8) > 0 ? '#ffd166' : '#ff6b6b');

    // ---- Bots
    while (this.crawlers.length < Math.min(60, s.bots.length)) {
      const mesh = makeCrawler();
      const bag = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), toon('#cdb497'));
      bag.position.set(0, 0.75, 0.35);
      mesh.add(bag);
      mesh.userData.bag = bag;
      const tooly = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), glow('#ffffff'));
      tooly.position.set(0, 1.0, 0);
      mesh.add(tooly);
      mesh.userData.light = tooly;
      this.crawlers.push({ dir: new THREE.Vector3(0, 1, 0), f: new THREE.Vector3(0, 0, 1), mesh });
      this.scene.add(mesh);
    }
    this.crawlers.forEach((c, i) => {
      const b = s.bots[i];
      c.mesh.visible = !!b;
      if (!b) return;
      c.dir.set(b.p[0], b.p[1], b.p[2]).normalize();
      const f = new THREE.Vector3(b.f[0], b.f[1], b.f[2]);
      if (f.lengthSq() > 0.1) c.f.lerp(f, Math.min(1, dt * 6)).normalize();
      c.mesh.position.copy(surface(c.dir, this.floorLift(c.dir))).addScaledVector(c.dir, b.mode === 'work' ? Math.abs(Math.sin(this.time * 18 + i)) * 0.06 : 0);
      orient(c.mesh, c.dir, c.f);
      (c.mesh.userData.bag as THREE.Mesh).scale.setScalar(0.4 + Math.min(1, b.load / (S.botCap(s, b.region) || 1)) * 0.9);
      // A little light on top shows the job: orange vacuum, brown till, yellow sow, teal water.
      const jc = { vac: '#e3833a', till: '#b06a3a', seed: '#d9c25a', water: '#3fd0c9', filters: '#8a7dff' }[b.job ?? 'vac'] ?? '#ffffff';
      ((c.mesh.userData.light as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(jc);
    });

    // Courier drone: really flies out to GARDENER and back to the Base.
    const dr = s.drone;
    this.drone.visible = dr.mode !== 'idle';
    if (this.drone.visible) {
      const dd = new THREE.Vector3(dr.p[0], dr.p[1], dr.p[2]).normalize();
      const toPlayer = dd.angleTo(this.dir) * R;
      const toBase = dd.angleTo(this.homeDir) * R;
      const alt = 2.5 + Math.min(9, Math.min(toPlayer, toBase) * 0.35);
      this.drone.position.copy(dd).multiplyScalar(R + heightAt(dd) + alt);
      this.drone.rotation.y += dt * 6;
      (this.drone.userData.load as THREE.Mesh).visible = dr.mode === 'back';
    }

    // ---- Grass, flowers and trees
    this.greenTimer -= dt;
    if (this.greenTimer <= 0) { this.greenTimer = 0.4; this.syncGreen(s); }

    // ---- Sky and light follow the clouds over the region you stand in
    const clear = S.skyClear(s, ev.region);
    const grass = S.regionStages(s, ev.region).grass;
    const dusty = new THREE.Color('#9a6440');
    const blue = new THREE.Color('#5aa8e8');
    const sky = dusty.clone().lerp(new THREE.Color('#c79a78'), Math.min(1, clear * 1.4) * 0.5).lerp(blue, THREE.MathUtils.smoothstep(clear, 0.3, 1));
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(sky);
    fog.near = 8 + clear * 34;
    fog.far = 50 + clear * 90;
    this.scene.background = sky;
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, clear - 0.6) * 1.2;
    this.hemi.color.copy(new THREE.Color('#ffd6a8').lerp(new THREE.Color('#e8f4ff'), clear));
    this.hemi.groundColor.copy(new THREE.Color('#4a2a20').lerp(new THREE.Color('#3f6a3a'), grass));
    const hzMat = this.haze.material as THREE.PointsMaterial;
    hzMat.opacity = 0.9 * Math.sqrt(S.airShare(s, ev.region));
    hzMat.color.copy(sky).lerp(new THREE.Color('#f0d0a0'), 0.5);
    this.haze.position.copy(pos);
    this.haze.quaternion.copy(this.robot.group.quaternion);
    this.haze.rotateY(this.time * 0.05);

    this.sun.position.copy(pos).addScaledVector(this.dir, 30).addScaledVector(this.fwd, -15).add(new THREE.Vector3(10, 0, 0));
    this.sun.target.position.copy(pos);

    // ---- Camera: behind and above. A little higher and closer inside the Base.
    const back = 8.5 - this.camIn * 2.2, up = 4.8 + this.camIn * 2.4;
    const want = pos.clone().addScaledVector(this.dir, up).addScaledVector(this.fwd, -back);
    const k = 1 - Math.pow(0.002, dt);
    this.camPos.lerp(want, this.camPos.lengthSq() ? k : 1);
    this.camUp.lerp(this.dir, k).normalize();
    this.camera.position.copy(this.camPos);
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(pos.clone().addScaledVector(this.dir, 1.6).addScaledVector(this.fwd, 3 - this.camIn));

    this.renderer.render(this.scene, this.camera);
    return ev;
  }

  private useVacuum(s: GameState, dt: number, pts: number[], nozzle: THREE.Vector3, reach: number, ev: FrameEvents) {
    const near: number[] = [];
    this.piles.forEach((p, i) => { if (p.amount > 0 && p.pos.distanceTo(nozzle) < reach + Math.sqrt(p.amount / (DUST_UNIT * 8))) near.push(i); });
    const dustyPts = pts.some((i) => s.dust[i] > 0);
    const budget = S.suckRate(s) * dt;
    if (near.length) {
      this.working = 1;
      const share = (dustyPts ? budget * 0.5 : budget) / near.length;
      for (const i of near) {
        const p = this.piles[i];
        const got = S.collect(s, Math.min(p.amount, share), p.region);
        p.amount -= got;
        ev.used += got;
        if (Math.random() < dt * 14) this.addMote(p.pos);
        if (p.amount <= p.max * 0.002 + 1e-6) {
          p.amount = 0;
          if (p.relic) {
            this.relicAt = { id: p.relic, pos: p.pos.clone().addScaledVector(p.dir, 0.8) };
            p.relic = undefined;
          }
        }
      }
    }
    if (dustyPts) {
      this.working = 1;
      const got = S.vacuumPoints(s, pts, near.length ? budget * 0.5 : budget);
      ev.used += got;
      if (got > 0) {
        for (let k = 0; k < 2; k++) if (Math.random() < dt * 20) {
          const i = pts[Math.floor(Math.random() * pts.length)];
          this.addMote(new THREE.Vector3(...POINTS[i]).multiplyScalar(R + HEIGHTS[i] + 0.1));
        }
        const secs = new Set(pts.map((i) => POINT_SECTION[i]));
        for (const k of secs) {
          if (!this.cleanSections.has(k) && S.isSectionClean(s, k)) {
            this.cleanSections.add(k);
            ev.sectionCleared = POINT_REGION[SECTION_POINTS[k][0]];
            this.cleanRing(k);
          }
        }
      }
    }
    if (!near.length && !dustyPts) ev.nothing = true;
  }

  /** Rebuilds grass tufts, flowers and trees when the grass changes. */
  private syncGreen(s: GameState) {
    const st = S.stats(s, 0);
    let growSum = 0;
    for (let i = 0; i < POINT_COUNT; i++) if (s.soil[i] === SOIL.GROWING) growSum += Math.floor(s.grow[i] * 5);
    const key = `${st.grass}|${st.regions.map((r) => `${r.tilled},${r.seeded},${r.sick},${Math.floor((r.grass / r.points) * 10)}`).join()}|${growSum}`;
    if (key === this.greenKey) return;
    this.greenKey = key;
    const share = st.regions.map((r) => r.grass / r.points);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yA = new THREE.Vector3(0, 1, 0);
    const sc = new THREE.Vector3();
    const col = new THREE.Color();
    const petals = ['#ff9ec7', '#ffd166', '#ffffff', '#c8a8ff', '#ff8a6b'];
    let nt = 0, nf = 0, nTree = 0, nRow = 0, nSeed = 0, nSprout = 0, nSick = 0;
    const rowDir = new THREE.Vector3(0.7, 0.2, 0.7).normalize();
    for (let i = 0; i < POINT_COUNT; i++) {
      const so = s.soil[i];
      if (so === SOIL.BARE || s.dust[i] > 0) continue;
      const p = POINTS[i];
      const d = new THREE.Vector3(p[0], p[1], p[2]);
      if (d.angleTo(this.homeDir) * R < WALL_R + 0.4) continue;
      const h = hash(p[0] * 91, p[1] * 37, p[2] * 53);
      const pos = surface(d, -0.03);
      if (so !== SOIL.GRASS) {
        // Furrows all run the same way, so a tilled field shows neat rows.
        orient(this.tmpObj, d, rowDir);
        this.tmpObj.position.copy(pos);
        this.tmpObj.scale.setScalar(1);
        this.tmpObj.updateMatrix();
        this.rows.setMatrixAt(nRow++, this.tmpObj.matrix);
        if (so === SOIL.SEEDED) this.seedDots.setMatrixAt(nSeed++, this.tmpObj.matrix);
        if (so === SOIL.GROWING) {
          this.tmpObj.scale.setScalar(0.3 + 0.9 * s.grow[i]);
          this.tmpObj.updateMatrix();
          this.sprouts.setMatrixAt(nSprout++, this.tmpObj.matrix);
        }
        if (so === SOIL.SICK) this.sickTufts.setMatrixAt(nSick++, this.tmpObj.matrix);
        continue;
      }
      q.setFromUnitVectors(yA, d).multiply(new THREE.Quaternion().setFromAxisAngle(yA, h * 6.28));
      m.compose(pos, q, sc.setScalar(0.8 + h * 0.6));
      this.tufts.setMatrixAt(nt++, m);
      const r = POINT_REGION[i];
      if (share[r] >= 0.35 && h < 0.09 && nf < this.flowers.instanceMatrix.count) {
        m.compose(pos, q, sc.setScalar(0.8 + h * 3));
        this.flowers.setMatrixAt(nf, m);
        this.flowers.setColorAt(nf, col.set(petals[Math.floor(h * 1000) % petals.length]));
        nf++;
      }
      if (share[r] >= 0.8 && h > 0.985 && nTree < this.trunks.instanceMatrix.count && !PADS.some((pad) => d.angleTo(new THREE.Vector3(...pad.dir)) * R < PAD_RADIUS + 1)) {
        m.compose(pos, q, sc.setScalar(0.8 + (h - 0.985) * 40));
        this.trunks.setMatrixAt(nTree, m);
        this.crowns.setMatrixAt(nTree, m);
        nTree++;
      }
    }
    this.rows.count = nRow;
    this.seedDots.count = nSeed;
    this.sprouts.count = nSprout;
    this.sickTufts.count = nSick;
    for (const x of [this.rows, this.seedDots, this.sprouts, this.sickTufts]) x.instanceMatrix.needsUpdate = true;
    this.tufts.count = nt;
    this.flowers.count = nf;
    this.trunks.count = this.crowns.count = nTree;
    for (const x of [this.tufts, this.flowers, this.trunks, this.crowns]) x.instanceMatrix.needsUpdate = true;
    if (this.flowers.instanceColor) this.flowers.instanceColor.needsUpdate = true;
  }

  private addMote(from: THREE.Vector3, speed = 2) {
    if (this.motes.length >= 120) return;
    this.motes.push({ from: from.clone().add(randomDir().multiplyScalar(0.4)), t: 0, speed: speed + Math.random() * 1.5 * (speed / 2) });
  }

  snapshot(): string { return this.canvas.toDataURL(); }

  private nearestPoint(d: THREE.Vector3) {
    const pts = pointsNear([d.x, d.y, d.z], 0.05, this.nearBuf);
    let best = pts[0] ?? 0, bd = -2;
    for (const i of pts) { const v = POINTS[i]; const x = v[0] * d.x + v[1] * d.y + v[2] * d.z; if (x > bd) { bd = x; best = i; } }
    return best;
  }

  /** Pushes changed grid points to the planet mesh. */
  private repaint() {
    const dirty = S.takeDirty();
    if (!dirty.length || !this.lastState) return;
    for (const i of dirty) this.paintPoint(i, this.lastState);
    (this.planetGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.planetGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  private puffAt(pts: number[], color: string) {
    if (Math.random() > 0.15 || !pts.length) return;
    const i = pts[Math.floor(Math.random() * pts.length)];
    this.ring(surface(new THREE.Vector3(...POINTS[i]), 0.2), color, 0.3, 1.2, 0.5);
  }

  /** A soft ring that spreads and fades: used for puffs of dust and celebrations. */
  private ring(at: THREE.Vector3, color: string, size: number, grow: number, life: number) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(size, size * 1.5, 32), glow(color, 0.9));
    (mesh.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
    mesh.position.copy(at);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), at.clone().normalize());
    this.scene.add(mesh);
    this.rings.push({ mesh, t: 0, grow, life });
  }

  /** A glowing ring that spreads over a section when it is cleaned. */
  private cleanRing(k: number) {
    const c = new THREE.Vector3();
    for (const i of SECTION_POINTS[k]) c.add(new THREE.Vector3(...POINTS[i]));
    c.normalize();
    this.ring(surface(c, 0.4), '#fff3b0', 0.8, 5, 1.4);
  }

  private updateRings(dt: number) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt / r.life;
      r.mesh.scale.setScalar(1 + r.t * r.grow);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - r.t);
      if (r.t >= 1) { this.scene.remove(r.mesh); r.mesh.geometry.dispose(); this.rings.splice(i, 1); }
    }
  }

  private updateDrops(dt: number) {
    const m = new THREE.Matrix4();
    for (let i = this.dropList.length - 1; i >= 0; i--) {
      const d = this.dropList[i];
      d.t += dt * 2.2;
      if (d.t >= 1) this.dropList.splice(i, 1);
    }
    for (let i = 0; i < 120; i++) {
      const d = this.dropList[i];
      if (d) {
        const p = d.from.clone().lerp(d.to, d.t).addScaledVector(this.dir, Math.sin(d.t * Math.PI) * 1.2);
        m.makeTranslation(p.x, p.y, p.z);
      } else m.makeScale(0, 0, 0);
      this.drops.setMatrixAt(i, m);
    }
    this.drops.instanceMatrix.needsUpdate = true;
  }
}

const CLOUDS_PER_REGION = 5;
const hasMagnet = (s: GameState) => S.hasTech(s, 'magnet');
/** Points sorted nearest-first to a direction, so tools work from the middle of the nozzle out. */
function sortNear(pts: number[], d: THREE.Vector3) {
  return [...pts].sort((a, b) => {
    const pa = POINTS[a], pb = POINTS[b];
    return (pb[0] * d.x + pb[1] * d.y + pb[2] * d.z) - (pa[0] * d.x + pa[1] * d.y + pa[2] * d.z);
  });
}
