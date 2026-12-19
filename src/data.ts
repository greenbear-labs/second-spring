// All balance data for Second Spring lives here so it can be tuned without touching game code.
//
// The loop: every patch of ground goes through five stages, one tool each.
//   Vacuum the dust → scrub the dust clouds out of the sky → till → seed → water → grass grows.
// You hold one tool at a time and swap tools at a Tool Rack (inside the Base, or at a region's station).

export type ToolId = 'vacuum' | 'scrubber' | 'tiller' | 'seeds' | 'can';

export interface ToolDef { id: ToolId; name: string; short: string; verb: string; desc: string; color: string }
export const TOOLS: ToolDef[] = [
  { id: 'vacuum', name: 'Vacuum', short: 'VAC', verb: 'Vacuum', desc: 'Lifts the dust carpet and dust piles into your tank.', color: '#e3833a' },
  { id: 'scrubber', name: 'Air Scrubber', short: 'SCRUB', verb: 'Scrub', desc: 'Point it up under a dust cloud and pull the cloud down into your tank.', color: '#8a7dff' },
  { id: 'tiller', name: 'Tiller', short: 'TILL', verb: 'Till', desc: 'Turns clean bare ground into soft brown rows.', color: '#b06a3a' },
  { id: 'seeds', name: 'Seed Bag', short: 'SEED', verb: 'Sow', desc: 'Sows grass seed on tilled rows. Refill it at any Tool Rack.', color: '#d9c25a' },
  { id: 'can', name: 'Watering Can', short: 'WATER', verb: 'Water', desc: 'Waters seeded ground so the grass can grow. Refill it at any Tool Rack.', color: '#3fd0c9' },
];
export const tool = (id: ToolId) => TOOLS.find((t) => t.id === id)!;

/** Upgrades to GARDENER and the tools. Bought in levels at the Workbench in the Base. */
export interface GearDef {
  id: GearId;
  /** The tool this upgrade belongs to; it shows once that tool is unlocked. */
  tool?: ToolId;
  name: string;
  desc: string;
  baseCost: number;
  growth: number;
  max: number;
}
export type GearId = 'suction' | 'nozzle' | 'tank' | 'speed' | 'refine' | 'rotor' | 'scrub' | 'tiller' | 'bag';

export const GEAR: GearDef[] = [
  { id: 'suction', tool: 'vacuum', name: 'Suction Motor', desc: 'Pull dust in faster.', baseCost: 15, growth: 1.9, max: 25 },
  { id: 'tank', tool: 'vacuum', name: 'Bigger Tank', desc: 'Carry more dust per trip.', baseCost: 20, growth: 1.8, max: 25 },
  { id: 'nozzle', tool: 'vacuum', name: 'Wide Nozzle', desc: 'Every tool reaches a wider strip of ground.', baseCost: 40, growth: 2.3, max: 10 },
  { id: 'speed', name: 'Leg Servos', desc: 'Walk faster.', baseCost: 60, growth: 2.4, max: 8 },
  { id: 'refine', name: 'Fine Mesh', desc: 'More Matter from every scoop of dust.', baseCost: 300, growth: 3, max: 8 },
  { id: 'scrub', tool: 'scrubber', name: 'Scrubber Fan', desc: 'The Air Scrubber pulls clouds down faster.', baseCost: 400, growth: 2.0, max: 20 },
  { id: 'tiller', tool: 'tiller', name: 'Sharp Tines', desc: 'Till, sow and water faster.', baseCost: 1_500, growth: 2.1, max: 15 },
  { id: 'bag', tool: 'seeds', name: 'Big Pockets', desc: 'The Seed Bag and Watering Can hold more.', baseCost: 2_000, growth: 2.0, max: 15 },
  { id: 'rotor', name: 'Drone Rotors', desc: 'The courier drone flies faster.', baseCost: 20_000, growth: 2.0, max: 10 },
];

export const gearEffect: Record<GearId, (l: number) => number> = {
  suction: (l) => 5 * Math.pow(1.3, l), // dust per second while vacuuming
  tank: (l) => Math.round(30 * Math.pow(1.7, l)),
  nozzle: (l) => 2.4 + 0.5 * l, // reach in metres
  speed: (l) => 7 + 1.1 * l, // metres per second
  refine: (l) => 1 + 0.5 * l, // Matter per dust
  rotor: (l) => 9 * Math.pow(1.25, l), // courier drone speed, metres per second
  scrub: (l) => 4 * Math.pow(1.4, l), // air dust per second pulled out of a cloud
  tiller: (l) => 6 * Math.pow(1.3, l), // ground points tilled, sown or watered per second
  bag: (l) => Math.round(60 * Math.pow(1.5, l)), // points of seed in the bag and water in the can
};

/** Base panels: rooms inside the Base that start dark and light up when you buy them. */
export interface ModuleDef { id: string; name: string; desc: string; cost: number }
export const MODULES: ModuleDef[] = [
  { id: 'map', name: 'Map & Data Panel', desc: 'A planet map with every region and its five stages, plus charts of your progress.', cost: 200 },
  { id: 'lab', name: 'Science Lab', desc: 'Opens Research: one-time upgrades for you, your bots and your filters.', cost: 1_200 },
  { id: 'drone', name: 'Drone Bay', desc: 'A courier drone. When your tank is full it flies out, takes the dust, and carries it home.', cost: 8_000 },
];

/** One-time upgrades bought at the Science Lab. */
export interface TechDef { id: string; name: string; desc: string; cost: number; needs?: ToolId }
export const TECH: TechDef[] = [
  { id: 'batteries', name: 'Bot Batteries', desc: 'Every vacuum bot carries twice as much before driving home.', cost: 5_000 },
  { id: 'static', name: 'Static Mesh', desc: 'Air Filters clog half as fast.', cost: 15_000, needs: 'scrubber' },
  { id: 'magnet', name: 'Dust Magnet', desc: 'Your vacuum and scrubber pull from twice as far.', cost: 40_000, needs: 'scrubber' },
  { id: 'loam', name: 'Rich Loam', desc: 'Grass grows twice as fast.', cost: 60_000, needs: 'tiller' },
  { id: 'dew', name: 'Dew Catchers', desc: 'Tool Racks refill your Seed Bag and Watering Can twice as full.', cost: 120_000, needs: 'tiller' },
];

// ---------------------------------------------------------------- regions, stations and pads

/** Matter value of a unit of dust from each region. Far regions pay more. */
export const REGION_VALUE = [1, 2, 4, 7, 12, 20, 32];
/** Thickest dust layers found in each region. Thick patches look darker and come up one layer at a time. */
export const REGION_MAX_LAYERS = [3, 3, 3, 5, 5, 7, 7];
/** Cost to build each region's Terraforming Station (the Landing Plain has the Base). */
export const STATION_COST = [0, 1_500, 6_000, 25_000, 90_000, 300_000, 1_000_000];
/** Air Filter cost in each region (each region has two filter pads; the second costs more). */
export const FILTER_COST = (r: number, n: number) => Math.round(250 * REGION_VALUE[r] * Math.pow(2.5, n));

/** Rolling vacuum bots: each station holds up to BOT_CAP, and they never leave their region. */
export const BOT_CAP = 4;
export const botCost = (r: number, n: number) => Math.round(60 * REGION_VALUE[r] * Math.pow(2.2, n));
export type BotUpgrade = 'speed' | 'nozzle';
export const BOT_UPGRADE_MAX = 8;
export const botUpgradeCost = (r: number, which: BotUpgrade, l: number) =>
  Math.round((which === 'speed' ? 150 : 220) * REGION_VALUE[r] * Math.pow(2.1, l));
/** New jobs you can teach a station's bots. With every job, the region looks after itself. */
export type BotJob = 'till' | 'seed' | 'water' | 'filters';
export const BOT_JOBS: { id: BotJob; name: string; desc: string; cost: number; needs: ToolId }[] = [
  { id: 'filters', name: 'Filter Duty', desc: 'Bots empty this region\'s Air Filters when they clog.', cost: 1_500, needs: 'scrubber' },
  { id: 'till', name: 'Tilling', desc: 'Bots till clean ground, once the region is stable.', cost: 3_000, needs: 'tiller' },
  { id: 'seed', name: 'Sowing', desc: 'Bots sow seed on tilled rows.', cost: 4_500, needs: 'tiller' },
  { id: 'water', name: 'Watering', desc: 'Bots water seeded ground.', cost: 6_000, needs: 'tiller' },
];
export const botJobCost = (r: number, cost: number) => Math.round(cost * REGION_VALUE[r]);
export const BOT_SPEED = 4; // metres per second at level 0
export const BOT_RATE = 1.2; // dust per second at level 0
export const BOT_REACH = 1.6; // metres

// ---------------------------------------------------------------- the world grid

export const PLANET_RADIUS = 42;
/** Dust in one layer on one grid point. */
export const DUST_UNIT = 2;
/** A region's dust clouds hold this many times one layer of its ground dust. */
export const AIR_RATIO = 0.5;
/** Seconds for unfiltered cloud dust to mostly settle into piles (time constant). */
export const SETTLE_SECONDS = 1_500;
/** New dust drifting in from space, per second, as a share of a region's starting clouds. Filters catch it. */
export const INFALL = 0.0001;
/** Scrubbed cloud dust is light and fluffy: it takes this much tank space per unit. */
export const AIR_BULK = 0.5;
/** A section counts as clean when this share of its points are clean. */
export const SECTION_CLEAN = 0.95;
/** A region is stable (ready to plant) when this much ground is clean... */
export const STABLE_GROUND = 0.85;
/** ...and the clouds are down to this share of what they started at. */
export const STABLE_AIR = 0.25;
/** Seconds for watered seed to grow into grass. */
export const GROW_SECONDS = 50;
/** Air Filters: time constant for pulling a region's clouds down, and how much they hold before clogging. */
export const FILTER_SECONDS = 400;
export const FILTER_HOLD = 0.2; // share of the region's starting clouds
/** Habitability weights per region: ground, sky, grass. */
export const WEIGHTS = { ground: 25, sky: 25, grass: 50 };
/** Share of the Landing Plain that must be clean before the Air Scrubber is ready. */
export const SCRUBBER_UNLOCK = 0.5;

export const RELIC_BONUS = 0.05;
export const PILE_COUNT = 160;
export const BASE_RADIUS = 7; // the Base's wall, in metres from its centre
export const PAD_RADIUS = 3; // ground within this of a pad must be clean before you can build on it
export const INTERACT_RADIUS = 2.4;

export interface RelicDef { id: string; region: number; name: string; text: string }

/** One story moment per region: a relic buried in a glinting dust pile once the region is half clean. */
export const RELICS: RelicDef[] = [
  { id: 'deed', region: 0, name: 'Folded Deed', text: 'My own deed of sale, tucked in the lander door. "One planet, as seen. No refunds." I laughed when I bought it. I still do.' },
  { id: 'bolt', region: 1, name: 'Stamped Bolt', text: 'A machine bolt. The thread pitch matches my own parts exactly. Someone like me was here.' },
  { id: 'tile', region: 2, name: 'Painted Tile', text: 'Blue paint, faded almost white. Someone here knew what a sky looked like.' },
  { id: 'shell', region: 3, name: 'Tiny Shell', text: 'A spiral shell, smaller than my fingertip. There was a sea here once.' },
  { id: 'casing', region: 4, name: 'Seed Casing', text: 'A hollow seed made of glass. Something grew in it once, a long time ago.' },
  { id: 'glass', region: 5, name: 'Etched Glass', text: 'Words cut into glass: "Keep going. It works. It worked."' },
  { id: 'gauge', region: 6, name: 'Rain Gauge', text: 'A glass tube with marks up the side. The last reading, scratched beside it: full.' },
];

export interface MilestoneDef { id: string; title: string; line: string }

export const MILESTONES: Record<string, MilestoneDef> = {
  scrubber: { id: 'scrubber', title: 'Look Up', line: 'The ground around the Base is clean enough to notice the sky. Those brown clouds are where the dust keeps coming from. The Air Scrubber is waiting on the Tool Rack: stand under a cloud and pull it down.' },
  stable: { id: 'stable', title: 'Ready to Plant', line: 'Clean ground, a clearing sky. This patch of the world is stable enough to hold life. The Tiller, Seed Bag and Watering Can are on the Tool Rack now. Till, sow, water, and wait.' },
  sick: { id: 'sick', title: 'Too Soon', line: 'The seedlings came up yellow and stopped. The ground here is still too dusty, or the sky too thick. Make the region stable first, then till the sick patch again.' },
  firstGrass: { id: 'firstGrass', title: 'First Green', line: 'A blade of grass. Then another. I stood very still and watched them for a while.' },
  station: { id: 'station', title: 'A Second Home', line: 'The first Terraforming Station is standing. It has its own Tool Rack and a bay for bots that will look after this region.' },
  clearsky: { id: 'clearsky', title: 'First Clear Sky', line: 'The clouds over the Landing Plain are gone. For the first time, the sky is blue.' },
  automated: { id: 'automated', title: 'It Looks After Itself', line: 'This region has filters and bots for every job. It will stay clean and green now, even while I am away.' },
  plainGreen: { id: 'plainGreen', title: 'A Lawn', line: 'The Landing Plain is green from edge to edge. Flowers are opening. It is starting to look like a home.' },
  bluesky: { id: 'bluesky', title: 'Blue World', line: 'Every cloud of dust is gone. The whole sky is blue. It looks like the painted tile.' },
  allGreen: { id: 'allGreen', title: 'Second Spring', line: 'Green everywhere. Trees on the hills. I bought an ugly rock, and now it is a garden.' },
};

export const LOG_LINES: Record<string, string> = {
  boot: 'GARDENER online. I bought this rock. Now to make it a home.',
  rack: 'Vacuum in hand. The dust starts right outside the door.',
  firstSuck: 'Dust collected. There is a great deal more of it.',
  layers: 'Dark dust is thick dust. It comes up one layer at a time, lighter each time.',
  tankFull: 'Tank full. Time to walk it back to the Base.',
  firstDeposit: 'Refined dust is useful. I will call it Matter.',
  firstBot: 'A vacuum bot is rolling. It hums. I like the hum.',
  courier: 'The courier drone hums overhead. I can stay out in the dust now.',
  scrubber: 'New tool: Air Scrubber. Dust falls from the clouds, so the clouds come next.',
  firstFilter: 'The first Air Filter is breathing in. It will need emptying now and then.',
  clog: 'An Air Filter is clogged. Walk up to it and empty it, or teach the bots Filter Duty.',
  stable: 'New tools: Tiller, Seed Bag, Watering Can. Grass, at last.',
  sick: 'The seeds came up sick. This ground was not ready.',
  firstGrass: 'Grass. Real grass.',
  map: 'The Map panel lights up. Seven regions. Most of them still under dust.',
  lab: 'The Science Lab is warm and humming. Research is open.',
  drone: 'The Drone Bay doors slide open. A little courier is ready.',
};
