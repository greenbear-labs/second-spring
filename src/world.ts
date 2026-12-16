// The 3D world: a small round planet you walk on in third person.
// Smooth, anti-aliased "cute toy" look: rounded shapes and a soft toon ramp with lifted shadows.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BASE_RADIUS, MACHINES, PILE_COUNT, PLANET_RADIUS as R, RELICS } from './data.ts';
import * as S from './sim.ts';
import {
  HEIGHTS, POINTS, POINT_COUNT, POINT_REGION, POINT_SECTION, REGIONS, REGION_POINTS, SECTION_POINTS, TRIANGLES,
  hash01, heightAt as heightAtV, pointsNear, regionOfDir, regionWeights, rng as seeded,
} from './planet.ts';
import { MODELS } from './models.ts';
import type { GameState, Vec3 } from './sim.ts';


export interface FrameEvents {
  sucked: number; // dust collected this frame
  tankFull: boolean;
  deposited: number; // Matter made at Base this frame
  nearBase: boolean;
  relic?: string;
  meteor: boolean;
  homeAngle: number; // radians, 0 = straight ahead
  homeDistance: number;
  region: number; // region GARDENER stands in
  sprayed: number; // ground patches watered this frame
  sectionCleared?: number; // region index of a section that just became clean
  refilled: number;
}

export interface Input { moveX: number; moveY: number; suck: boolean; spray?: boolean }

// ---------------------------------------------------------------- helpers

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

function makeBase() {
  const g = new THREE.Group();
  const model = modelMesh('base', 4.6, Math.PI);
  if (model) g.add(model);
  else addBaseShapes(g);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(BASE_RADIUS - 0.5, 0.12, 8, 64), glow('#86d67f', 0.8));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.15;
  g.add(ring);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 40, 24, 1, true), glow('#86d67f', 0.35));
  beam.position.y = 24;
  g.add(beam);
  return { group: g, ring, beam };
}

function addBaseShapes(g: THREE.Group) {
  const hull = toon('#c9c4d8');
  const body = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 2.2, 24), hull);
  body.position.y = 2.1;
  g.add(body);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.82, 1.82, 0.3, 24), toon('#e3833a'));
  band.position.y = 1.4;
  g.add(band);
  const top = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.2, 24), hull);
  top.position.y = 3.8;
  g.add(top);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.7, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2.5), toon('#8d8aa6', { side: THREE.DoubleSide }));
  dish.position.set(0.8, 4.4, 0);
  dish.rotation.z = -0.6;
  g.add(dish);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.6), toon('#5b5878'));
    leg.position.set(Math.cos(a) * 1.9, 0.7, Math.sin(a) * 1.9);
    leg.rotation.z = Math.cos(a) * 0.4;
    leg.rotation.x = -Math.sin(a) * 0.4;
    g.add(leg);
  }
}

/** Display heights for station models, in world units. */
const STATION_HEIGHT: Record<string, number> = { filter: 1.8, sprinkler: 2.0, pod: 1.9, algae: 2.0, tower: 5.6, comet: 3.2, melter: 1.8, pump: 2.8, seeder: 2.4, mirror: 3.4 };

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

/** Base modules: small rounded buildings that sit around the lander. */
function makeModule(id: string) {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  if (id === 'map') {
    add(new THREE.CylinderGeometry(1.2, 1.3, 0.9, 32), toon(CREAM), 0, 0.45);
    add(new THREE.SphereGeometry(1.1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), toon('#9fd8ff', { transparent: true, opacity: 0.85 }), 0, 0.9);
    add(new THREE.SphereGeometry(0.45, 24, 16), toon('#7fbf6a'), 0, 1.35);
    add(new THREE.CylinderGeometry(1.32, 1.32, 0.14, 32), toon(ORANGE), 0, 0.95);
  } else if (id === 'lab') {
    add(rbox(2.0, 1.3, 1.5, 0.35), toon(CREAM), 0, 0.65);
    add(rbox(2.1, 0.2, 1.6, 0.08), toon(ORANGE), 0, 1.35);
    add(new THREE.CylinderGeometry(0.22, 0.22, 1.0, 16), toon('#b9f0d0', { transparent: true, opacity: 0.85 }), 0.55, 1.85);
    add(new THREE.SphereGeometry(0.38, 20, 14), toon('#b9f0d0', { transparent: true, opacity: 0.85 }), -0.4, 1.75);
    add(new THREE.SphereGeometry(0.14, 12, 10), glow('#7ff3ff'), 0, 0.8, 0.78);
  } else {
    for (const [x, z] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) add(new THREE.CylinderGeometry(0.1, 0.12, 2.0, 10), toon(STEEL), x, 1.0, z);
    add(new THREE.CylinderGeometry(1.0, 1.0, 1.3, 32), toon(WATER), 0, 2.6);
    add(new THREE.SphereGeometry(1.0, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), toon(CREAM), 0, 3.25);
    add(new THREE.CylinderGeometry(1.04, 1.04, 0.14, 32), toon(ORANGE), 0, 2.0);
  }
  return g;
}

/** Procedural water machines in the same chunky toy style. */
function addWaterMachine(g: THREE.Group, id: string) {
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  if (id === 'filter') {
    add(rbox(1.6, 1.4, 1.6, 0.4), toon(CREAM), 0, 0.7);
    add(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 32), toon(STEEL), 0, 1.45);
    const fan = add(new THREE.TorusGeometry(0.62, 0.1, 12, 32), toon(ORANGE), 0, 1.5);
    fan.rotation.x = Math.PI / 2;
    for (let k = 0; k < 3; k++) {
      const blade = add(rbox(1.0, 0.05, 0.22, 0.03), toon(LILAC), 0, 1.53);
      blade.rotation.y = (k / 3) * Math.PI;
    }
    add(rbox(0.8, 0.14, 0.06, 0.03), glow('#7ff3ff'), 0, 0.8, 0.82);
  } else if (id === 'sprinkler') {
    add(new THREE.CylinderGeometry(0.5, 0.65, 0.4, 24), toon(LILAC), 0, 0.2);
    add(new THREE.CylinderGeometry(0.12, 0.14, 1.2, 14), toon(STEEL), 0, 1.0);
    add(new THREE.SphereGeometry(0.32, 20, 14), toon(WATER), 0, 1.7);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const arm = add(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 10), toon(ORANGE), Math.cos(a) * 0.4, 1.7, Math.sin(a) * 0.4);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = -a;
    }
  } else if (id === 'melter') {
    add(rbox(1.5, 0.7, 1.5, 0.25), toon(CREAM), 0, 0.35);
    add(rbox(1.0, 0.8, 1.0, 0.3), toon(ICE, { transparent: true, opacity: 0.9 }), 0, 1.1);
    const coil = add(new THREE.TorusGeometry(0.72, 0.09, 12, 32), toon(ORANGE), 0, 1.0);
    coil.rotation.x = Math.PI / 2;
    const coil2 = add(new THREE.TorusGeometry(0.72, 0.09, 12, 32), toon(ORANGE), 0, 1.3);
    coil2.rotation.x = Math.PI / 2;
    add(new THREE.SphereGeometry(0.14, 16, 12), glow('#ffb36b'), 0.6, 0.55, 0.76);
    add(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 12), toon(STEEL), -0.5, 0.15, 0.76).rotation.x = Math.PI / 2;
  } else if (id === 'pump') {
    add(new THREE.CylinderGeometry(0.75, 0.9, 0.5, 28), toon(LILAC), 0, 0.25);
    add(new THREE.CylinderGeometry(0.38, 0.5, 1.8, 24), toon(CREAM), 0, 1.3);
    add(new THREE.SphereGeometry(0.5, 24, 16), toon(ORANGE), 0, 2.35);
    add(new THREE.SphereGeometry(0.16, 16, 12), glow('#7ff3ff'), 0, 2.4, 0.42);
    add(new THREE.SphereGeometry(0.55, 24, 16), toon(WATER, { transparent: true, opacity: 0.92 }), 0.95, 0.75);
    add(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 12), toon(STEEL), 0.5, 1.25).rotation.z = Math.PI / 2.6;
  } else if (id === 'seeder') {
    add(new THREE.CylinderGeometry(0.8, 0.9, 0.7, 28), toon(CREAM), 0, 0.35);
    add(new THREE.CylinderGeometry(0.82, 0.82, 0.16, 28), toon(ORANGE), 0, 0.72);
    const barrel = add(new THREE.CylinderGeometry(0.28, 0.4, 1.3, 24), toon(LILAC), 0, 1.35);
    barrel.rotation.z = -0.25;
    add(new THREE.SphereGeometry(0.28, 20, 14), toon(ORANGE), 0.2, 2.0);
    for (const [x, y, r] of [[0.4, 2.45, 0.28], [0.1, 2.6, 0.22], [0.65, 2.3, 0.2]]) add(new THREE.SphereGeometry(r, 16, 12), toon('#ffffff'), x, y);
  } else {
    add(new THREE.CylinderGeometry(0.6, 0.75, 0.4, 24), toon(LILAC), 0, 0.2);
    add(new THREE.CylinderGeometry(0.14, 0.18, 2.0, 16), toon(STEEL), 0, 1.3);
    const dish = new THREE.Group();
    dish.position.set(0, 2.5, 0);
    dish.rotation.x = -0.7;
    const back = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.18, 40), toon(CREAM));
    const face = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.06, 40), toon('#eaf8ff', { emissive: '#7fc8ff', emissiveIntensity: 0.35 }));
    face.position.y = 0.11;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.08, 10, 40), toon(ORANGE));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.05;
    dish.add(back, face, rim);
    g.add(dish);
  }
}

function makeStation(id: string) {
  const g = new THREE.Group();
  const model = modelMesh(id, STATION_HEIGHT[id] ?? 2);
  if (model) {
    g.add(model);
  } else if (id === 'melter' || id === 'pump' || id === 'seeder' || id === 'mirror' || id === 'sprinkler' || id === 'filter') {
    addWaterMachine(g, id);
  } else if (id === 'pod') {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 1.0, 24), toon('#62b6ff'));
    b.position.y = 0.5;
    const t = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), toon('#c8ecff'));
    t.position.y = 1.0;
    g.add(b, t);
  } else if (id === 'algae') {
    const frame = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.6, 24, 1, true), toon('#8d8aa6', { side: THREE.DoubleSide, transparent: true, opacity: 0.5 }));
    frame.position.y = 0.8;
    const goo = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 1.3, 24), toon('#5fbf5a'));
    goo.position.y = 0.66;
    g.add(goo, frame);
  } else if (id === 'tower') {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.9, 5, 24), toon('#b9b4c9'));
    t.position.y = 2.5;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 0.4, 24), toon('#e3833a'));
    cap.position.y = 5.1;
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), glow('#ff6b6b'));
    light.position.y = 5.4;
    g.add(t, cap, light);
  } else {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 1.6), toon('#5b5878'));
    post.position.y = 0.8;
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.4, 32, 8, 0, Math.PI * 2, 0, Math.PI / 3), toon('#e8e4f2', { side: THREE.DoubleSide }));
    dish.position.y = 2.6;
    dish.rotation.x = Math.PI;
    g.add(post, dish);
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

function makeCyclone() {
  const c = new THREE.Mesh(new THREE.ConeGeometry(1.6, 6, 24, 3, true), toon('#d8a56e', { transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
  c.geometry.rotateX(Math.PI);
  c.geometry.translate(0, 3, 0);
  return c;
}

const makeSweeper = () => new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.25, 12, 32), toon(LILAC));

/**
 * Renders each machine once into a small transparent picture for the shop lists,
 * so the icons match the 3D look. Returns an empty map if WebGL is unavailable.
 */
export function renderMachineIcons(ids: string[], size = 128): Record<string, string> {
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
    const obj: THREE.Object3D = id === 'crawler' ? makeCrawler() : id === 'cyclone' ? makeCyclone() : id === 'sweeper' ? makeSweeper()
      : id.startsWith('mod_') ? makeModule(id.slice(4)) : id.startsWith('hud_') ? makeHudIcon(id.slice(4)) : makeStation(id);
    if (id === 'sweeper') obj.rotation.x = 1.1;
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

interface Pile { dir: THREE.Vector3; pos: THREE.Vector3; amount: number; max: number; respawnAt: number; region?: number; relic?: string }
interface Wanderer { dir: THREE.Vector3; f: THREE.Vector3; turn: number; mesh: THREE.Object3D }
interface Mote { from: THREE.Vector3; t: number; speed: number }

export class World {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.1, 600);
  private planetMat: THREE.MeshToonMaterial;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private robot = makeRobot();
  private base = makeBase();
  private baseDir = new THREE.Vector3(0, 1, 0);
  private basePos: THREE.Vector3;
  private piles: Pile[] = [];
  private pileMesh: THREE.InstancedMesh;
  private crawlers: Wanderer[] = [];
  private cyclones: THREE.Mesh[] = [];
  private sweepers: THREE.Mesh[] = [];
  private stationGroup = new THREE.Group();
  private stationCount = 0;
  private bubbles: THREE.Points;
  private haze: THREE.Points;
  private motes: Mote[] = [];
  private moteMesh: THREE.InstancedMesh;
  private relicMesh: THREE.Mesh;
  private relicAt: { id: string; pos: THREE.Vector3 } | null = null;
  private meteorMesh: THREE.Group;
  private meteor: { pos: THREE.Vector3; fall: number; until: number } | null = null;
  private drone: THREE.Group;
  private stars: THREE.Points;
  private sea: THREE.Mesh;
  private planetGeo!: THREE.BufferGeometry;
  private planetPos!: Float32Array;
  private planetCol!: Float32Array;
  private groundCol!: Float32Array;
  private cleanSections = new Set<number>();
  private nearBuf: number[] = [];
  private pileTimer = 0;
  private rings: { mesh: THREE.Mesh; t: number }[] = [];
  private drops: THREE.InstancedMesh;
  private dropList: { from: THREE.Vector3; to: THREE.Vector3; t: number }[] = [];
  private modules = new THREE.Group();
  private moduleKey = '';
  private lastState: GameState | null = null;
  private clouds = new THREE.Group();
  private walkPhase = 0;
  private dir: THREE.Vector3;
  private fwd: THREE.Vector3;
  private camPos = new THREE.Vector3();
  private camUp = new THREE.Vector3(0, 1, 0);
  private sucking = 0;
  private time = 0;

  constructor(canvas: HTMLCanvasElement, s: GameState) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene.fog = new THREE.Fog('#8a5a3a', 10, 60);

    // Planet: one vertex per grid point, so dust and moisture can be painted point by point.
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
      // Low ground a little darker, high ground a little lighter, plus a gentle speckle.
      tmpC.multiplyScalar(0.86 + THREE.MathUtils.clamp(HEIGHTS[i] * 0.06, -0.12, 0.1) + hash(p[0] * 50, p[1] * 50, p[2] * 50) * 0.1);
      this.groundCol.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
    }
    let tris = TRIANGLES;
    { // make sure triangles face outward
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
    this.planetMat = toon('#ffffff', { vertexColors: true });
    this.scene.add(new THREE.Mesh(geo, this.planetMat));
    S.takeDirty();
    for (let k = 0; k < SECTION_POINTS.length; k++) if (S.isSectionClean(s, k)) this.cleanSections.add(k);

    this.addScenery();

    // Base at the north pole
    this.basePos = surface(this.baseDir);
    this.base.group.position.copy(this.basePos);
    this.scene.add(this.base.group);

    // Dust piles
    // Soft rounded mounds, same footprint and height as before.
    const pileGeo = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    pileGeo.scale(1, 0.7, 1);
    pileGeo.translate(0, -0.1, 0);
    this.pileMesh = new THREE.InstancedMesh(pileGeo, toon('#d8a56e', {}), PILE_COUNT);
    this.pileMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < PILE_COUNT; i++) {
      const p: Pile = { dir: new THREE.Vector3(), pos: new THREE.Vector3(), amount: 0, max: 0, respawnAt: 0 };
      this.piles.push(p);
      this.pileMesh.setColorAt(i, new THREE.Color('#ffffff'));
    }
    this.scene.add(this.pileMesh);

    // Suck motes
    this.moteMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), glow('#f0c088'), 80);
    this.moteMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.moteMesh);
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.08, 8, 6), glow('#7ff3ff'), 120);
    this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.drops);
    this.base.group.add(this.modules);

    // Player
    this.dir = v3(s.player.p).normalize();
    this.fwd = v3(s.player.f);
    this.scene.add(this.robot.group);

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

    // Station bubbles
    const bb = new Float32Array(240 * 3);
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(bb, 3));
    this.bubbles = new THREE.Points(bGeo, new THREE.PointsMaterial({ map: DOT, depthWrite: false, color: '#c8ecff', size: 0.14, transparent: true, opacity: 0.85 }));
    this.scene.add(this.bubbles, this.stationGroup);

    // Stars
    const st = new Float32Array(500 * 3);
    for (let i = 0; i < 500; i++) { const d = randomDir().multiplyScalar(400); st.set([d.x, d.y, d.z], i * 3); }
    const stGeo = new THREE.BufferGeometry();
    stGeo.setAttribute('position', new THREE.BufferAttribute(st, 3));
    this.stars = new THREE.Points(stGeo, new THREE.PointsMaterial({ map: DOT, depthWrite: false, color: '#ffffff', size: 3, sizeAttenuation: false, fog: false, transparent: true }));
    this.scene.add(this.stars);

    // Water: one shared sea level that rises and floods the low craters into lakes.
    this.sea = new THREE.Mesh(new THREE.IcosahedronGeometry(R, 20),
      toon(WATER, { transparent: true, opacity: 0.88, emissive: '#1a6f8a', emissiveIntensity: 0.25 }));
    this.sea.visible = false;
    this.scene.add(this.sea);

    // Clouds: chunky puffs on a slow orbit; more of them appear as the cloud layer fills.
    const puffGeo = new THREE.SphereGeometry(1, 20, 14);
    const puffMat = toon('#ffffff', { transparent: true, opacity: 0.95 });
    let crng = 11;
    const crand = () => ((crng = (crng * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 26; i++) {
      const cloud = new THREE.Group();
      const n = 3 + Math.floor(crand() * 3);
      for (let j = 0; j < n; j++) {
        const p = new THREE.Mesh(puffGeo, puffMat);
        const sc = 1.1 + crand() * 1.0;
        p.scale.set(sc, sc * 0.75, sc);
        p.position.set((j - (n - 1) / 2) * 1.5, crand() * 0.5, (crand() - 0.5) * 1.2);
        cloud.add(p);
      }
      const d = randomDir(crand);
      cloud.position.copy(d.clone().multiplyScalar(R + 11 + crand() * 4));
      cloud.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      cloud.visible = false;
      this.clouds.add(cloud);
    }
    this.scene.add(this.clouds);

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

    this.syncMachines(s);
    this.resize();
  }

  get ok() { return !!this.renderer.getContext(); }

  /** Turns settled air dust into a pile somewhere in its region. */
  private spawnPile(p: Pile, region: number, amount: number) {
    const pts = REGION_POINTS[region];
    let d = new THREE.Vector3();
    for (let k = 0; k < 8; k++) {
      d = new THREE.Vector3(...POINTS[pts[Math.floor(Math.random() * pts.length)]]);
      if (d.angleTo(this.baseDir) > 0.2) break;
    }
    p.dir.copy(d);
    p.pos.copy(surface(d, -0.05));
    p.max = amount;
    p.amount = amount;
    p.region = region;
    p.relic = undefined;
  }

  /** Colour and height of one grid point from its dust and moisture. */
  private paintPoint(i: number, s: GameState) {
    const dust = s.dust[i];
    const wet = Math.min(1, s.moist[i] * 1.4);
    const g = this.groundCol;
    let r = g[i * 3], gg = g[i * 3 + 1], b = g[i * 3 + 2];
    // Damp ground: darker and a touch cooler.
    r *= 1 - wet * 0.5; gg *= 1 - wet * 0.4; b *= 1 - wet * 0.2;
    // Dust carpet: soft sandy grey over everything.
    const k = Math.min(1, dust * 1.6);
    const hsh = (hash(i * 0.37, 1.3, 2.1) - 0.5) * 0.1;
    r = r + (0.72 + hsh - r) * k; gg = gg + (0.60 + hsh - gg) * k; b = b + (0.49 + hsh * 0.8 - b) * k;
    this.planetCol[i * 3] = r; this.planetCol[i * 3 + 1] = gg; this.planetCol[i * 3 + 2] = b;
    const p = POINTS[i];
    const h = R + HEIGHTS[i] + dust * 0.22;
    this.planetPos[i * 3] = p[0] * h; this.planetPos[i * 3 + 1] = p[1] * h; this.planetPos[i * 3 + 2] = p[2] * h;
  }

  /** Per-region scenery: boulders, ice, vents. */
  private addScenery() {
    const rand = seeded(7);
    const place = (geo: THREE.BufferGeometry, mat: THREE.Material, region: number, n: number, size: [number, number], squash = 0.7) => {
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      const m = new THREE.Matrix4();
      const pts = REGION_POINTS[region];
      for (let i = 0; i < n; i++) {
        let d = new THREE.Vector3(...POINTS[pts[Math.floor(rand() * pts.length)]]);
        if (d.y > 0.95) d = new THREE.Vector3(...POINTS[pts[Math.floor(rand() * pts.length)]]);
        const sc = size[0] + rand() * (size[1] - size[0]);
        m.compose(surface(d, -0.15), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6)), new THREE.Vector3(sc, sc * squash, sc));
        mesh.setMatrixAt(i, m);
      }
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

  get playerPos() { return surface(this.dir); }

  /** Spot just in front of GARDENER, used when building a station. */
  buildSpot(): Vec3 {
    return arr(this.dir.clone().add(this.fwd.clone().multiplyScalar(2.6 / R)).normalize());
  }

  /** Makes the visible machines match the counts in the save. */
  syncMachines(s: GameState) {
    const nCrawl = Math.min(80, s.bots.length);
    while (this.crawlers.length < nCrawl) {
      const mesh = makeCrawler();
      // A little dust bag on the back shows how full each bot is.
      const bag = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), toon('#cdb497'));
      bag.position.set(0, 0.75, 0.35);
      mesh.add(bag);
      mesh.userData.bag = bag;
      const d = randomDir();
      this.crawlers.push({ dir: d, f: randomDir().cross(d).normalize(), turn: 0, mesh });
      this.scene.add(mesh);
    }
    const nCyc = Math.min(8, S.count(s, 'cyclone'));
    while (this.cyclones.length < nCyc) {
      const i = this.cyclones.length;
      const c = makeCyclone();
      const a = (i / 8) * Math.PI * 2;
      const d = new THREE.Vector3(Math.cos(a) * 0.55, 0.83, Math.sin(a) * 0.55).normalize();
      c.position.copy(surface(d));
      c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      this.cyclones.push(c);
      this.scene.add(c);
    }
    const nSw = Math.min(6, S.count(s, 'sweeper'));
    while (this.sweepers.length < nSw) {
      const ring = makeSweeper();
      ring.userData.axis = randomDir();
      ring.userData.phase = Math.random() * Math.PI * 2;
      this.sweepers.push(ring);
      this.scene.add(ring);
    }
    while (this.stationCount < s.stations.length) {
      const st = s.stations[this.stationCount++];
      const mesh = makeStation(st.id);
      const d = v3(st.at).normalize();
      mesh.position.copy(surface(d, -0.1));
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      mesh.rotateY(Math.random() * 6);
      this.stationGroup.add(mesh);
    }
    this.base.beam.visible = true;
  }

  dropMeteor(seconds = 30) {
    const d = this.dir.clone().add(randomDir().multiplyScalar(0.55)).normalize();
    if (d.angleTo(this.dir) < 0.25) d.add(this.fwd.clone().multiplyScalar(0.4)).normalize();
    this.meteor = { pos: surface(d, 0.6), fall: 1, until: this.time + seconds };
    this.meteorMesh.visible = true;
  }

  get meteorActive() { return !!this.meteor; }

  /** Marks a pile far from the player as holding a relic. */
  hideRelic(id: string) {
    if (this.piles.some((p) => p.relic) || this.relicAt) return;
    const far = this.piles.filter((p) => p.amount > 0 && p.dir.angleTo(this.dir) > 0.5 && p.dir.angleTo(this.dir) < 1.4);
    const p = far[Math.floor(Math.random() * far.length)];
    if (p) { p.relic = id; p.amount = p.max = 40; }
  }


  update(dt: number, input: Input, s: GameState): FrameEvents {
    this.time += dt;
    this.lastState = s;
    this.syncModules(s);
    const ev: FrameEvents = { sucked: 0, tankFull: false, deposited: 0, nearBase: false, meteor: false, homeAngle: 0, homeDistance: 0, region: 0, sprayed: 0, refilled: 0 };
    const ground = S.groundCleared(s);
    const atmos = S.atmosphere(s);

    // ---- Movement on the sphere: stick Y walks, stick X turns.
    const up = this.dir;
    const turn = -input.moveX * 2.4 * dt;
    if (turn) this.fwd.applyAxisAngle(up, turn);
    const speed = S.gear(s, 'speed') * input.moveY;
    if (speed) {
      this.dir.add(this.fwd.clone().multiplyScalar((speed * dt) / R)).normalize();
      this.walkPhase += dt * Math.abs(input.moveY) * 10;
    }
    this.fwd.sub(this.dir.clone().multiplyScalar(this.fwd.dot(this.dir))).normalize();
    const pos = surface(this.dir);
    this.robot.group.position.copy(pos);
    orient(this.robot.group, this.dir, this.fwd);
    const swing = speed ? Math.sin(this.walkPhase) * 0.6 : 0;
    this.robot.legs[0].rotation.x = swing;
    this.robot.legs[1].rotation.x = -swing;
    if (this.robot.waddle) this.robot.waddle.rotation.z = swing * 0.18;
    this.robot.group.position.addScaledVector(this.dir, speed ? Math.abs(Math.sin(this.walkPhase)) * 0.08 : 0);
    s.player.p = arr(this.dir);
    s.player.f = arr(this.fwd);

    // ---- Vacuum: piles and the dust carpet in front of the nozzle
    const cap = S.tankCap(s);
    const nozzle = pos.clone().addScaledVector(this.fwd, 1.2);
    const nozzleDir = this.dir.clone().addScaledVector(this.fwd, 1.6 / R).normalize();
    const reach = S.gear(s, 'nozzle');
    ev.region = POINT_REGION[this.nearestPoint(this.dir)];
    this.sucking = Math.max(0, this.sucking - dt * 4);
    const spraying = !!input.spray && !input.suck;
    if (input.suck) {
      if (s.tank >= cap) ev.tankFull = true;
      else {
        const near: number[] = [];
        this.piles.forEach((p, i) => { if (p.amount > 0 && p.pos.distanceTo(nozzle) < reach + Math.sqrt(p.amount / (S.regionCap(p.region ?? 0) * 8))) near.push(i); });
        const pts = pointsNear([nozzleDir.x, nozzleDir.y, nozzleDir.z], reach / R, this.nearBuf);
        const dustyPts = pts.some((i) => s.dust[i] > 0);
        const budget = S.suckRate(s) * dt;
        if (near.length) {
          this.sucking = 1;
          const share = (dustyPts ? budget * 0.5 : budget) / near.length;
          for (const i of near) {
            const p = this.piles[i];
            const got = S.collect(s, Math.min(p.amount, share * S.density(p.region ?? 0)), p.region ?? 0);
            p.amount -= got;
            ev.sucked += got;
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
          this.sucking = 1;
          const got = S.vacuumPoints(s, pts, near.length ? budget * 0.5 : budget);
          ev.sucked += got;
          if (got > 0) {
            for (let k = 0; k < 2; k++) if (Math.random() < dt * 20) {
              const i = pts[Math.floor(Math.random() * pts.length)];
              this.addMote(new THREE.Vector3(...POINTS[i]).multiplyScalar(R + HEIGHTS[i] + 0.1));
            }
            // Did any section just become clean?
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
      }
    }
    if (spraying && s.water > 0) {
      const pts = pointsNear([nozzleDir.x, nozzleDir.y, nozzleDir.z], (reach + 0.6) / R, this.nearBuf);
      ev.sprayed = S.sprayPoints(s, pts, dt);
      this.sucking = 1;
      for (let k = 0; k < 3; k++) if (this.dropList.length < 120 && Math.random() < dt * 40) {
        const i = pts[Math.floor(Math.random() * pts.length)];
        if (i !== undefined) this.dropList.push({ from: nozzle.clone().addScaledVector(this.dir, 0.4), to: new THREE.Vector3(...POINTS[i]).multiplyScalar(R + HEIGHTS[i] + 0.1), t: 0 });
      }
    }
    // Forget sections that got dusty again, so cleaning them twice still celebrates.
    if (Math.random() < dt) for (const k of [...this.cleanSections]) if (!S.isSectionClean(s, k)) this.cleanSections.delete(k);
    this.updateDrops(dt);
    this.updateRings(dt);
    this.repaint();

    // ---- Base: unload and shop
    const toBase = this.basePos.distanceTo(pos);
    ev.nearBase = toBase < BASE_RADIUS + 1;
    if (ev.nearBase && s.tank > 0) ev.deposited = S.deposit(s);
    if (ev.nearBase && S.hasModule(s, 'well') && s.water < S.packCap(s)) ev.refilled = S.refill(s);
    // Direction to Base for the on-screen arrow.
    const tangent = this.baseDir.clone().sub(this.dir.clone().multiplyScalar(this.baseDir.dot(this.dir)));
    if (tangent.lengthSq() > 1e-6) {
      tangent.normalize();
      const right = new THREE.Vector3().crossVectors(this.fwd, this.dir);
      ev.homeAngle = Math.atan2(tangent.dot(right), tangent.dot(this.fwd));
    }
    ev.homeDistance = this.dir.angleTo(this.baseDir) * R;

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

    // ---- Piles: settled air dust gathers into piles in its region
    this.pileTimer += dt;
    if (this.pileTimer > 0.4) {
      this.pileTimer = 0;
      for (let r = 0; r < REGIONS.length; r++) {
        const unit = S.regionCap(r) * 12;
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
      const unit = S.regionCap(p.region ?? 0) * 12;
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
    for (let i = 0; i < 80; i++) {
      const m = this.motes[i];
      if (m) {
        const p = m.from.clone().lerp(nozzle, m.t).addScaledVector(this.dir, Math.sin(m.t * Math.PI) * 0.6);
        mtx.makeTranslation(p.x, p.y, p.z);
      } else mtx.makeScale(0, 0, 0);
      this.moteMesh.setMatrixAt(i, mtx);
    }
    this.moteMesh.instanceMatrix.needsUpdate = true;
    this.robot.nozzle.scale.setScalar(1 + this.sucking * 0.15 * Math.sin(this.time * 40));

    // ---- Tank fill on the backpack
    this.robot.fill.scale.y = Math.max(0.02, s.tank / cap);
    (this.robot.bulb.material as THREE.MeshBasicMaterial).color.set(s.tank >= cap && Math.sin(this.time * 8) > 0 ? '#ffd166' : '#ff6b6b');

    // ---- Machines
    this.syncMachines(s);
    const bcap = S.botCap(s) || 1;
    this.crawlers.forEach((c, i) => {
      const b = s.bots[i];
      if (!b) return;
      c.dir.set(b.p[0], b.p[1], b.p[2]).normalize();
      const f = new THREE.Vector3(b.f[0], b.f[1], b.f[2]);
      if (f.lengthSq() > 0.1) c.f.lerp(f, Math.min(1, dt * 6)).normalize();
      c.mesh.position.copy(surface(c.dir)).addScaledVector(c.dir, b.mode === 'clean' ? Math.abs(Math.sin(this.time * 18 + i)) * 0.06 : 0);
      orient(c.mesh, c.dir, c.f);
      const bag = c.mesh.userData.bag as THREE.Mesh;
      bag.scale.setScalar(0.4 + Math.min(1, b.load / bcap) * 0.9);
    });
    this.cyclones.forEach((c, i) => c.rotateY(dt * (3 + i * 0.2)));
    this.sweepers.forEach((r) => {
      const axis = r.userData.axis as THREE.Vector3;
      const ph = (r.userData.phase as number) + this.time * 0.15;
      const perp = new THREE.Vector3(axis.y, -axis.x, 0.3).normalize().cross(axis).normalize();
      const p = perp.clone().applyAxisAngle(axis, ph).multiplyScalar(R + 14);
      r.position.copy(p);
      r.lookAt(0, 0, 0);
    });
    // Bubbles rise from stations.
    const bp = this.bubbles.geometry.attributes.position as THREE.BufferAttribute;
    const stations = this.stationGroup.children;
    for (let i = 0; i < bp.count; i++) {
      if (!stations.length) { bp.setXYZ(i, 0, 0, 0); continue; }
      const st = stations[i % stations.length];
      const t = ((this.time * 0.3 + i * 0.137) % 1);
      const n = st.position.clone().normalize();
      const p = st.position.clone().addScaledVector(n, 1 + t * 6);
      p.x += Math.sin(i * 12.9 + this.time) * 0.4;
      p.z += Math.cos(i * 7.3 + this.time) * 0.4;
      bp.setXYZ(i, p.x, p.y, p.z);
    }
    bp.needsUpdate = true;
    this.bubbles.visible = stations.length > 0;

    // Courier drone: really flies out to GARDENER and back to the Base.
    const dr = s.drone;
    this.drone.visible = dr.mode !== 'idle';
    if (this.drone.visible) {
      const dd = new THREE.Vector3(dr.p[0], dr.p[1], dr.p[2]).normalize();
      // Fly high in the middle of the trip, low at either end.
      const toPlayer = dd.angleTo(this.dir) * R;
      const toBase = dd.angleTo(this.baseDir) * R;
      const alt = 2.5 + Math.min(9, Math.min(toPlayer, toBase) * 0.35);
      this.drone.position.copy(dd).multiplyScalar(R + heightAt(dd) + alt);
      this.drone.rotation.y += dt * 6;
      (this.drone.userData.load as THREE.Mesh).visible = dr.mode === 'back';
    }

    // ---- Sky and light follow the meters
    const dusty = new THREE.Color('#9a6440');
    const clear = new THREE.Color('#5aa8e8');
    const hazy = dusty.clone().lerp(new THREE.Color('#c79a78'), ground * 0.6);
    const sky = hazy.lerp(clear, THREE.MathUtils.smoothstep(atmos, 0.05, 0.9));
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(sky);
    fog.near = 8 + ground * 14 + atmos * 20;
    fog.far = 45 + ground * 30 + atmos * 60;
    this.scene.background = sky;
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, 0.6 - atmos) * (0.3 + ground);
    this.hemi.color.copy(new THREE.Color('#ffd6a8').lerp(new THREE.Color('#cfe8ff'), atmos));
    // Water layers: the sea rises with the lakes, damp soil darkens the ground, clouds drift in.
    const lakes = S.lakeLevel(s);
    const clouds = S.cloudLevel(s);
    this.sea.visible = lakes > 0.001;
    this.sea.scale.setScalar(1 + (-2.4 + lakes * 2.0 + Math.sin(this.time * 0.8) * 0.015) / R);
    const shown = Math.ceil(clouds * this.clouds.children.length);
    this.clouds.children.forEach((c, i) => { c.visible = i < shown; });
    this.clouds.rotation.y = this.time * 0.01;
    const hzMat = this.haze.material as THREE.PointsMaterial;
    // Haze is the air dust over the region you stand in: thick until a filter catches it.
    const airHere = Math.min(1, s.air[ev.region] / S.regionAirStart(ev.region));
    hzMat.opacity = 0.9 * Math.sqrt(airHere);
    hzMat.color.copy(sky).lerp(new THREE.Color('#f0d0a0'), 0.5);
    // Haze specks drift around the player in local space.
    this.haze.position.copy(pos);
    this.haze.quaternion.copy(this.robot.group.quaternion);
    this.haze.rotateY(this.time * 0.05);
    this.base.ring.scale.setScalar(1 + Math.sin(this.time * 3) * 0.04);

    // Sun follows the player a little so the side we see is lit.
    this.sun.position.copy(pos).addScaledVector(this.dir, 30).addScaledVector(this.fwd, -15).add(new THREE.Vector3(10, 0, 0));
    this.sun.target.position.copy(pos);

    // ---- Camera: behind and above, smoothly.
    const want = pos.clone().addScaledVector(this.dir, 4.8).addScaledVector(this.fwd, -8.5);
    const k = 1 - Math.pow(0.002, dt);
    this.camPos.lerp(want, this.camPos.lengthSq() ? k : 1);
    this.camUp.lerp(this.dir, k).normalize();
    this.camera.position.copy(this.camPos);
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(pos.clone().addScaledVector(this.dir, 1.6).addScaledVector(this.fwd, 3));

    this.renderer.render(this.scene, this.camera);
    return ev;
  }

  private addMote(from: THREE.Vector3) {
    if (this.motes.length >= 80) return;
    this.motes.push({ from: from.clone().add(randomDir().multiplyScalar(0.4)), t: 0, speed: 2 + Math.random() * 1.5 });
  }

  snapshot(): string { return this.canvas.toDataURL(); }

  private nearestPoint(d: THREE.Vector3) {
    const pts = pointsNear([d.x, d.y, d.z], 0.05, this.nearBuf);
    let best = pts[0] ?? 0, bd = -2;
    for (const i of pts) { const v = POINTS[i]; const x = v[0] * d.x + v[1] * d.y + v[2] * d.z; if (x > bd) { bd = x; best = i; } }
    return best;
  }

  /** Pushes changed grid points to the planet mesh. */
  private repaint(state?: GameState) {
    const dirty = S.takeDirty();
    if (!dirty.length || !this.lastState) return;
    for (const i of dirty) this.paintPoint(i, state ?? this.lastState);
    (this.planetGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.planetGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  /** A glowing ring that spreads over a section when it is cleaned. */
  private cleanRing(k: number) {
    const pts = SECTION_POINTS[k];
    const c = new THREE.Vector3();
    for (const i of pts) c.add(new THREE.Vector3(...POINTS[i]));
    c.normalize();
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.1, 48), glow('#fff3b0', 0.9));
    mesh.material.side = THREE.DoubleSide;
    mesh.position.copy(surface(c, 0.4));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), c);
    this.scene.add(mesh);
    this.rings.push({ mesh, t: 0 });
  }

  private updateRings(dt: number) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt / 1.4;
      r.mesh.scale.setScalar(1 + r.t * 5);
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

  /** Base modules appear as small buildings around the lander. */
  private syncModules(s: GameState) {
    const key = s.modules.join();
    if (key === this.moduleKey) return;
    this.moduleKey = key;
    this.modules.clear();
    s.modules.forEach((id) => {
      const g = makeModule(id);
      const a = { map: -0.9, lab: 0.9, well: 2.6 }[id] ?? 0;
      g.position.set(Math.sin(a) * 5.2, 0, Math.cos(a) * 5.2);
      g.rotation.y = a + Math.PI;
      this.modules.add(g);
    });
  }
}

export const RELIC_IDS = RELICS.map((r) => r.id);
export const STATION_IDS = MACHINES.filter((m) => m.kind === 'station').map((m) => m.id);
