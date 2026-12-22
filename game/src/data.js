// Clockwork Orchard Grand Prix — circuits, karts, rivals and items.
// Everything here is original: names, palettes and layouts were invented
// for this game. A circuit is a closed loop of control points; the engine
// smooths it with a Catmull-Rom spline and derives the racing line,
// item rows, boost pads and decorations from that one definition.

export const WORLD = { w: 2900, h: 2050 };

export const TRACKS = [
  {
    id: 'orchard',
    name: 'Orchard Loop',
    sub: 'Spring blossom & the great apple tree',
    difficulty: '★☆☆☆ · welcoming',
    width: 215, grip: 1, seed: 1103,
    points: [
      [620, 1620], [520, 1120], [700, 640], [1120, 430], [1560, 520],
      [1880, 380], [2280, 470], [2450, 860], [2180, 1180], [2280, 1520],
      [1880, 1720], [1400, 1580], [1020, 1760],
    ],
    palette: {
      ground: '#69a854', ground2: '#5c9a48', road: '#8a6f52', roadEdge: '#6f563d',
      curbA: '#f3ead2', curbB: '#c94f38', line: '#f7efcf', decor: 'orchard',
      sky: '#bfe6f2', water: '#7fc7d9',
    },
    itemRows: [0.16, 0.44, 0.72],
    boostPads: [0.30, 0.60, 0.88],
    gearLines: [0.08, 0.36, 0.55, 0.80],
    mud: [],
  },
  {
    id: 'frost',
    name: 'Frosted Greenhouse',
    sub: 'Glasshouse bends on polished ice',
    difficulty: '★★☆☆ · slippery',
    width: 200, grip: 0.78, seed: 2207,
    points: [
      [560, 1500], [430, 900], [760, 520], [1240, 640], [1500, 400],
      [1960, 430], [2340, 700], [2080, 1040], [2380, 1400], [2000, 1700],
      [1480, 1500], [1120, 1740], [760, 1680],
    ],
    palette: {
      ground: '#cfe8ec', ground2: '#bcdde4', road: '#7d94a6', roadEdge: '#5f7688',
      curbA: '#ffffff', curbB: '#3e7ca8', line: '#eaf7fb', decor: 'frost',
      sky: '#dceef5', water: '#a8d4e6',
    },
    itemRows: [0.14, 0.40, 0.66, 0.90],
    boostPads: [0.26, 0.54, 0.80],
    gearLines: [0.06, 0.33, 0.60, 0.84],
    mud: [],
  },
  {
    id: 'canyon',
    name: 'Cider Mill Canyon',
    sub: 'Narrow ledges, waterwheel & dust',
    difficulty: '★★★☆ · technical',
    width: 185, grip: 0.94, seed: 3311,
    points: [
      [640, 1680], [470, 1180], [820, 900], [700, 520], [1180, 380],
      [1520, 640], [1880, 420], [2320, 560], [2200, 980], [2480, 1320],
      [2060, 1660], [1600, 1420], [1240, 1700], [920, 1560],
    ],
    palette: {
      ground: '#d9a05f', ground2: '#c98f4c', road: '#9c6b45', roadEdge: '#7c5233',
      curbA: '#f7e3bd', curbB: '#a83e2a', line: '#fbeecd', decor: 'canyon',
      sky: '#f6d9a8', water: '#6fb7c9',
    },
    itemRows: [0.12, 0.38, 0.62, 0.86],
    boostPads: [0.24, 0.50, 0.76],
    gearLines: [0.05, 0.30, 0.56, 0.82],
    mud: [0.46, 0.70],
  },
  {
    id: 'moonlit',
    name: 'Moonlit Conservatory',
    sub: 'Fireflies, glass domes & the final bend',
    difficulty: '★★★★ · the decider',
    width: 195, grip: 0.9, seed: 4417,
    points: [
      [600, 1560], [460, 1020], [840, 700], [760, 420], [1260, 360],
      [1580, 620], [1960, 400], [2380, 620], [2140, 1020], [2420, 1460],
      [1960, 1720], [1500, 1480], [1140, 1760], [820, 1640],
    ],
    palette: {
      ground: '#2c4a3e', ground2: '#244033', road: '#5a5f7d', roadEdge: '#43465f',
      curbA: '#f2e6b8', curbB: '#7a4a9e', line: '#f7efcf', decor: 'moonlit',
      sky: '#1c2b4a', water: '#3d6b8a',
    },
    itemRows: [0.15, 0.42, 0.68, 0.92],
    boostPads: [0.28, 0.57, 0.83],
    gearLines: [0.07, 0.34, 0.61, 0.87],
    mud: [0.52],
  },
];

// The six karts the player can pick. Stats are 1..10 and trade off:
// nobody gets speed, acceleration, handling and weight all at once.
export const KARTS = [
  { id: 'acorn',  name: 'Acorn Dasher',   color: '#c96a1e', trim: '#f4c95d', speed: 7, accel: 7, handling: 7, weight: 6,
    blurb: 'The all-rounder every orchard kid learns on.' },
  { id: 'petal',  name: 'Petal Sprite',   color: '#e56b9f', trim: '#ffd6e7', speed: 6, accel: 9, handling: 9, weight: 4,
    blurb: 'Feather-light; drifts like a blossom on the wind.' },
  { id: 'barrel', name: 'Cider Barrel',   color: '#8a5a2b', trim: '#d9a05f', speed: 9, accel: 5, handling: 5, weight: 10,
    blurb: 'A rolling barrel. Slow to wake, impossible to bully.' },
  { id: 'frost',  name: 'Frost Skimmer',  color: '#3e7ca8', trim: '#cfe8ec', speed: 8, accel: 6, handling: 8, weight: 5,
    blurb: 'Polished runners; loves the greenhouse ice.' },
  { id: 'comet',  name: 'Comet Moth',     color: '#7a4a9e', trim: '#f2e6b8', speed: 10, accel: 6, handling: 4, weight: 5,
    blurb: 'Fastest wings in the cup, if you can hold the line.' },
  { id: 'tortoise', name: 'Old Tortoise', color: '#4c7a3f', trim: '#b7d977', speed: 5, accel: 8, handling: 10, weight: 8,
    blurb: 'Unhurried, unshakeable, annoyingly consistent.' },
];

// Eleven rivals join the player for a twelve-kart grid. Each has a
// personality: skill scales their pace, aggression how often they use
// items offensively, drift how much they slide through bends.
export const RIVALS = [
  { name: 'Marigold', color: '#e8b33a', trim: '#fff3d6', skill: 1.00, aggression: 0.6, drift: 0.5 },
  { name: 'Bramble',  color: '#5c4a8a', trim: '#c9b8e8', skill: 0.99, aggression: 0.9, drift: 0.4 },
  { name: 'Tock',     color: '#8a8f98', trim: '#e8ecf0', skill: 0.98, aggression: 0.4, drift: 0.7 },
  { name: 'Juniper',  color: '#2e7d6b', trim: '#b8e6d9', skill: 0.97, aggression: 0.5, drift: 0.8 },
  { name: 'Clover',   color: '#7fb069', trim: '#e6f4d9', skill: 0.96, aggression: 0.3, drift: 0.6 },
  { name: 'Rusty',    color: '#b5542c', trim: '#f0c9a8', skill: 0.95, aggression: 1.0, drift: 0.3 },
  { name: 'Wren',     color: '#a86b4a', trim: '#f7e3bd', skill: 0.94, aggression: 0.5, drift: 0.9 },
  { name: 'Hazel',    color: '#96613a', trim: '#ecd9b8', skill: 0.93, aggression: 0.6, drift: 0.5 },
  { name: 'Fig',      color: '#6b3a6e', trim: '#d9b8e0', skill: 0.92, aggression: 0.7, drift: 0.6 },
  { name: 'Sorrel',   color: '#c94f38', trim: '#ffd9c9', skill: 0.91, aggression: 0.8, drift: 0.4 },
  { name: 'Pip',      color: '#3a9e8a', trim: '#c9f0e6', skill: 0.90, aggression: 0.4, drift: 0.7 },
];

// Eight items. `weight(position)` shapes the roulette: leaders mostly
// draw defence, the back of the pack draws the big swings, so a race
// stays alive to the final bend without ever feeling rigged.
export const ITEMS = {
  tonic:  { name: 'Turbo Tonic',   icon: '🧪', color: '#58b368',
            desc: 'A fizzy boost, right now.',
            weight: p => (p <= 3 ? 26 : p <= 7 ? 20 : 14) },
  bubble: { name: 'Bubble Shield', icon: '🫧', color: '#7fc7d9',
            desc: 'Blocks one hit, then pops.',
            weight: p => (p <= 3 ? 30 : p <= 7 ? 18 : 8) },
  acorn:  { name: 'Seeker Acorn',  icon: '🌰', color: '#c96a1e',
            desc: 'Homes in on the kart ahead.',
            weight: p => (p === 1 ? 2 : p <= 6 ? 22 : 16) },
  triple: { name: 'Triple Acorns', icon: '🌰🌰', color: '#a85a18',
            desc: 'Three seekers, fired one by one.',
            weight: p => (p <= 3 ? 2 : p <= 8 ? 14 : 18) },
  honey:  { name: 'Honey Puddle',  icon: '🍯', color: '#e8b33a',
            desc: 'Drop a sticky trap behind you.',
            weight: p => (p <= 4 ? 22 : p <= 8 ? 14 : 6) },
  magnet: { name: 'Magnet Sprocket', icon: '🧲', color: '#c94f38',
            desc: 'Pulls brass gears to you for 8s.',
            weight: p => (p <= 6 ? 10 : 14) },
  comet:  { name: 'Comet Charm',   icon: '☄️', color: '#f4c95d',
            desc: 'Invincible, faster, and rude to touch.',
            weight: p => (p <= 5 ? 0 : p <= 8 ? 6 : 16) },
  bell:   { name: 'Storm Bell',    icon: '🔔', color: '#7a4a9e',
            desc: 'Every rival ahead spins out.',
            weight: p => (p <= 7 ? 0 : p <= 10 ? 5 : 11) },
};

export const POINTS = [15, 12, 10, 8, 6, 5, 4, 3, 2, 1, 1, 1];

export function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fmtTime(ms) {
  if (!isFinite(ms) || ms == null) return '--:--.---';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const t = Math.floor(ms % 1000);
  return m + ':' + String(s).padStart(2, '0') + '.' + String(t).padStart(3, '0');
}
