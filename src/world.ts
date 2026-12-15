// The 3D world: a small round planet you walk on in third person.
// Smooth, anti-aliased "cute toy" look: rounded shapes and a soft toon ramp with lifted shadows.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BASE_RADIUS, MACHINES, PILE_COUNT, PLANET_RADIUS as R, RELICS } from './data.ts';
import * as S from './sim.ts';
import { MODELS } from './models.ts';
import type { GameState, Vec3 } from './sim.ts';

export interface Input { moveX: number; moveY: number; suck: boolean }

export interface FrameEvents {
  sucked: number; // dust collected this frame
  tankFull: boolean;
  deposited: number; // Matter made at Base this frame
  nearBase: boolean;
  relic?: string;
  meteor: boolean;
  homeAngle: number; // radians, 0 = straight ahead
  homeDistance: number;
}

// ---------------------------------------------------------------- helpers

const v3 = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
const arr = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

/** Deterministic smooth noise so the terrain is the same every visit. */
function hash(x: number, y: number, z: number) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x: number, y: number, z: number) {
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
/** Terrain height above the base radius for a unit direction. Flat near the Base. */
export function heightAt(d: THREE.Vector3): number {
  const n = noise(d.x * 3 + 10, d.y * 3 + 10, d.z * 3 + 10) * 0.7 + noise(d.x * 8, d.y * 8, d.z * 8) * 0.3;
  const flat = THREE.MathUtils.smoothstep(d.y, 0.97, 0.99);
  return (n - 0.45) * 2.6 * (1 - flat);
}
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
const STATION_HEIGHT: Record<string, number> = { pod: 1.9, algae: 2.0, tower: 5.6, comet: 3.2, melter: 1.8, pump: 2.8, seeder: 2.4, mirror: 3.4 };

const CREAM = '#f1e4c8';
const ORANGE = '#e3833a';
const LILAC = '#c9c4d8';
const STEEL = '#5b5878';
const ICE = '#c8ecff';
const WATER = '#3fd0c9';

/** Procedural water machines in the same chunky toy style. */
function addWaterMachine(g: THREE.Group, id: string) {
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  if (id === 'melter') {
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
  } else if (id === 'melter' || id === 'pump' || id === 'seeder' || id === 'mirror') {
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
    const obj: THREE.Object3D = id === 'crawler' ? makeCrawler() : id === 'cyclone' ? makeCyclone() : id === 'sweeper' ? makeSweeper() : makeStation(id);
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

interface Pile { dir: THREE.Vector3; pos: THREE.Vector3; amount: number; max: number; respawnAt: number; relic?: string }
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
  private drone: THREE.Mesh;
  private droneT = -1;
  private stars: THREE.Points;
  private sea: THREE.Mesh;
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

    // Planet
    const geo = new THREE.IcosahedronGeometry(R, 24);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors: number[] = [];
    const tmp = new THREE.Vector3();
    const pal = ['#4c241b', '#7a3b24', '#a85a34', '#c8834e', '#dba46a'].map((c) => new THREE.Color(c));
    for (let i = 0; i < pos.count; i++) {
      tmp.fromBufferAttribute(pos, i).normalize();
      const h = heightAt(tmp);
      const p = surface(tmp);
      pos.setXYZ(i, p.x, p.y, p.z);
      const k = THREE.MathUtils.clamp(Math.floor((h + 1.1) / 0.55), 0, 4);
      const c = pal[k].clone().multiplyScalar(0.92 + hash(tmp.x * 50, tmp.y * 50, tmp.z * 50) * 0.16);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    this.planetMat = toon('#ffffff', { vertexColors: true });
    this.scene.add(new THREE.Mesh(geo, this.planetMat));

    // Rocks for detail
    const rockGeo = new THREE.IcosahedronGeometry(0.6, 2);
    const rocks = new THREE.InstancedMesh(rockGeo, toon('#5e3527', {}), 90);
    const m = new THREE.Matrix4();
    let rng = 7;
    const rand = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) {
      const d = randomDir(rand);
      if (d.y > 0.95) { i--; continue; }
      const p = surface(d, -0.1);
      const sc = 0.4 + rand() * 1.4;
      m.compose(p, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6)), new THREE.Vector3(sc, sc * 0.7, sc));
      rocks.setMatrixAt(i, m);
    }
    this.scene.add(rocks);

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
      this.spawnPile(p, rand, i < PILE_COUNT * 0.4 ? 0.9 : undefined);
      this.piles.push(p);
      this.pileMesh.setColorAt(i, new THREE.Color('#ffffff'));
    }
    this.scene.add(this.pileMesh);

    // Suck motes
    this.moteMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), glow('#f0c088'), 80);
    this.moteMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.moteMesh);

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
    this.drone = new THREE.Mesh(rbox(0.6, 0.25, 0.6), toon('#e3833a'));
    this.drone.visible = false;
    this.scene.add(this.drone);

    this.syncMachines(s);
    this.resize();
  }

  get ok() { return !!this.renderer.getContext(); }

  private spawnPile(p: Pile, rand = Math.random, nearBase?: number) {
    let d = randomDir(rand);
    // Keep the Base pad clear; optionally keep the pile within `nearBase` radians of it.
    while (d.angleTo(this.baseDir) < 0.2 || (nearBase && d.angleTo(this.baseDir) > nearBase)) d = randomDir(rand);
    p.dir.copy(d);
    p.pos.copy(surface(d, -0.05));
    p.max = 8 + rand() * 22;
    p.amount = p.max;
    p.relic = undefined;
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
    const nCrawl = Math.min(24, S.count(s, 'crawler'));
    while (this.crawlers.length < nCrawl) {
      const mesh = makeCrawler();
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

  launchDrone() { this.droneT = 0; this.drone.visible = true; }

  update(dt: number, input: Input, s: GameState): FrameEvents {
    this.time += dt;
    const ev: FrameEvents = { sucked: 0, tankFull: false, deposited: 0, nearBase: false, meteor: false, homeAngle: 0, homeDistance: 0 };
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

    // ---- Vacuum
    const cap = S.tankCap(s);
    const nozzle = pos.clone().addScaledVector(this.fwd, 1.2);
    this.sucking = Math.max(0, this.sucking - dt * 4);
    if (input.suck) {
      if (s.tank >= cap) ev.tankFull = true;
      else {
        const reach = S.gear(s, 'nozzle');
        const near: number[] = [];
        this.piles.forEach((p, i) => { if (p.amount > 0 && p.pos.distanceTo(nozzle) < reach + Math.sqrt(p.amount / 30)) near.push(i); });
        if (near.length) {
          this.sucking = 1;
          const share = (S.suckRate(s) * dt) / near.length;
          for (const i of near) {
            const p = this.piles[i];
            const got = S.collect(s, Math.min(p.amount, share));
            p.amount -= got;
            ev.sucked += got;
            if (Math.random() < dt * 14) this.addMote(p.pos);
            if (p.amount <= 0.01) {
              p.amount = 0;
              p.respawnAt = this.time + 25 + Math.random() * 40 + ground * 120;
              if (p.relic) {
                this.relicAt = { id: p.relic, pos: p.pos.clone().addScaledVector(p.dir, 0.8) };
                p.relic = undefined;
              }
            }
          }
        }
      }
    }

    // ---- Base: unload and shop
    const toBase = this.basePos.distanceTo(pos);
    ev.nearBase = toBase < BASE_RADIUS + 1;
    if (ev.nearBase && s.tank > 0) ev.deposited = S.deposit(s);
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

    // ---- Piles: respawn, fewer as the planet clears
    const target = Math.round(PILE_COUNT * (1 - ground * 0.85));
    let alive = 0;
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    this.piles.forEach((p, i) => {
      if (p.amount <= 0 && this.time > p.respawnAt && alive < target) this.spawnPile(p);
      if (p.amount > 0) alive++;
      const sc = p.amount > 0 ? 0.35 + Math.sqrt(p.amount / 30) * 0.9 : 0;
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
    for (const c of this.crawlers) {
      c.turn += (Math.random() - 0.5) * dt * 3;
      c.turn = THREE.MathUtils.clamp(c.turn, -1, 1);
      c.f.applyAxisAngle(c.dir, c.turn * dt);
      c.dir.add(c.f.clone().multiplyScalar((2.5 * dt) / R)).normalize();
      c.f.sub(c.dir.clone().multiplyScalar(c.f.dot(c.dir))).normalize();
      c.mesh.position.copy(surface(c.dir));
      orient(c.mesh, c.dir, c.f);
    }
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

    // Courier drone: flies from GARDENER to Base.
    if (this.droneT >= 0) {
      this.droneT += dt / 2.2;
      const a = pos.clone().addScaledVector(this.dir, 3);
      const b = this.basePos.clone().addScaledVector(this.baseDir, 3);
      const mid = a.clone().add(b).multiplyScalar(0.5).normalize().multiplyScalar(R + 12);
      const t = this.droneT;
      const p = a.clone().multiplyScalar((1 - t) * (1 - t)).add(mid.multiplyScalar(2 * t * (1 - t))).add(b.clone().multiplyScalar(t * t));
      this.drone.position.copy(p);
      this.drone.rotation.y += dt * 6;
      if (t >= 1) { this.droneT = -1; this.drone.visible = false; }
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
    const lakes = S.waterLevel(s, 'lakes');
    const soil = S.waterLevel(s, 'soil');
    const clouds = S.waterLevel(s, 'clouds');
    this.sea.visible = lakes > 0.001;
    this.sea.scale.setScalar(1 + (-0.85 + Math.sqrt(lakes) * 0.8 + Math.sin(this.time * 0.8) * 0.015) / R);
    this.planetMat.color.copy(new THREE.Color('#e8c49a').lerp(new THREE.Color('#ffffff'), ground))
      .lerp(new THREE.Color('#b08f86'), soil * 0.55);
    const shown = Math.ceil(clouds * this.clouds.children.length);
    this.clouds.children.forEach((c, i) => { c.visible = i < shown; });
    this.clouds.rotation.y = this.time * 0.01;
    const hzMat = this.haze.material as THREE.PointsMaterial;
    hzMat.opacity = 0.85 * (1 - ground);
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
}

export const RELIC_IDS = RELICS.map((r) => r.id);
export const STATION_IDS = MACHINES.filter((m) => m.kind === 'station').map((m) => m.id);
