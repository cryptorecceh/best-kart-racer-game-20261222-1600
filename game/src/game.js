// Clockwork Orchard Grand Prix — a complete wind-up kart racer.
// Twelve karts, four circuits, a championship cup, single races, time
// trials against your own ghost and a balloon battle. Drift mini-turbo,
// slipstream, brass gears, eight position-weighted items, rubber-banded
// rivals with personalities, original WebAudio music and engine sound.
// Static files only: no network, no libraries, keyboard + mouse.

import { TRACKS, KARTS, RIVALS, ITEMS, POINTS, WORLD, mulberry, fmtTime } from './data.js';
import { OrchardAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720;
const $ = id => document.getElementById(id);
const audio = new OrchardAudio();
const params = new URLSearchParams(location.search);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ---------------------------------------------------------------- state
const G = {
  mode: 'gp',            // gp | single | trial | battle
  trackIdx: 0, kartIdx: 0,
  speedClass: 1, difficulty: 1, laps: 3, mirror: false,
  state: 'menu',         // menu | countdown | racing | paused | finished
  track: null, samples: [], trackLen: 0, trackCanvas: null,
  karts: [], player: null, projectiles: [], traps: [], particles: [],
  boxes: [], gears: [], pads: [], muds: [],
  cam: { x: 0, y: 0, scale: 1 },
  raceTime: 0, countdown: 0, countStep: 4, message: '', messageUntil: 0,
  champ: null,          // {race:0, points:Map, wins:Map}
  battleTime: 0, ghost: null, ghostRec: [], ghostTimer: 0,
  shake: 0, attract: true, lastTs: 0, shot: params.get('shot') || '',
  keys: {}, mouseSteer: 0, finishedAt: 0, resultsShown: false,
};
if (params.get('track')) G.trackIdx = clamp(+params.get('track') || 0, 0, 3);

// ------------------------------------------------------------- spline
// Catmull-Rom through the circuit's control points, sampled evenly
// enough that nearest-sample lookups stay cheap for twelve karts.
function buildTrack(def, mirror) {
  const pts = def.points.map(([x, y]) => mirror ? [WORLD.w - x, y] : [x, y]);
  const raw = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i];
    const p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let j = 0; j < 60; j++) {
      const t = j / 60, t2 = t * t, t3 = t2 * t;
      raw.push([
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  // Resample to ~900 samples with arc length, tangent, normal, curvature.
  const samples = [];
  let len = 0;
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i], b = raw[(i + 1) % raw.length];
    len += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const N = 900, step = len / N;
  let acc = 0, nextAt = 0;
  for (let i = 0; i < raw.length && samples.length < N; i++) {
    const a = raw[i], b = raw[(i + 1) % raw.length];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (acc + seg >= nextAt && samples.length < N) {
      const t = seg ? (nextAt - acc) / seg : 0;
      samples.push({ x: lerp(a[0], b[0], t), y: lerp(a[1], b[1], t), s: nextAt });
      nextAt += step;
    }
    acc += seg;
  }
  for (let i = 0; i < N; i++) {
    const p = samples[i], q = samples[(i + 1) % N], r = samples[(i - 1 + N) % N];
    let tx = q.x - r.x, ty = q.y - r.y;
    const m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m;
    p.tx = tx; p.ty = ty; p.nx = -ty; p.ny = tx;
    const ahead = samples[(i + 14) % N];
    p.curve = Math.abs(angDiff(Math.atan2(ahead.ty || ty, ahead.tx || tx), Math.atan2(ty, tx)));
  }
  G.samples = samples; G.trackLen = len; G.track = def;
  return { samples, len };
}

function pointAt(s, lateral = 0) {
  const N = G.samples.length;
  const wrapped = ((s % G.trackLen) + G.trackLen) % G.trackLen;
  const f = wrapped / G.trackLen * N;
  const i = Math.floor(f) % N, j = (i + 1) % N, t = f - Math.floor(f);
  const a = G.samples[i], b = G.samples[j];
  return {
    x: lerp(a.x, b.x, t) + lerp(a.nx, b.nx, t) * lateral,
    y: lerp(a.y, b.y, t) + lerp(a.ny, b.ny, t) * lateral,
    angle: Math.atan2(lerp(a.ty, b.ty, t), lerp(a.tx, b.tx, t)),
    curve: lerp(a.curve, b.curve, t),
  };
}

function locate(kart) {
  // Nearest sample near the kart's last known index (karts move
  // continuously, so a local window is exact and fast).
  const N = G.samples.length;
  let best = kart.idx || 0, bestD = Infinity;
  for (let o = -45; o <= 45; o++) {
    const i = ((kart.idx || 0) + o + N) % N;
    const p = G.samples[i];
    const d = (p.x - kart.x) ** 2 + (p.y - kart.y) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  kart.idx = best;
  const p = G.samples[best];
  kart.lateral = (kart.x - p.x) * p.nx + (kart.y - p.y) * p.ny;
  const s = p.s + ((kart.x - p.x) * p.tx + (kart.y - p.y) * p.ty);
  if (kart.sRaw !== undefined) {
    let delta = s - kart.sRaw;
    if (delta > G.trackLen / 2) delta -= G.trackLen;
    if (delta < -G.trackLen / 2) delta += G.trackLen;
    if (Math.abs(delta) < 400) kart.total += delta;
  }
  kart.sRaw = s;
  kart.s = ((s % G.trackLen) + G.trackLen) % G.trackLen;
}

// ------------------------------------------------- track pre-render
// The whole circuit is painted once onto an offscreen canvas: ground,
// road with curbs and dashes, start gantry, and hundreds of seeded
// decorations per theme. Racing then blits one rectangle per frame.
function paintTrack() {
  const def = G.track, pal = def.palette;
  const c = document.createElement('canvas');
  c.width = WORLD.w; c.height = WORLD.h;
  const g = c.getContext('2d');
  const rnd = mulberry(def.seed + (G.mirror ? 77 : 0));

  g.fillStyle = pal.ground; g.fillRect(0, 0, WORLD.w, WORLD.h);
  // Mown stripes + speckle so the ground never looks flat.
  g.fillStyle = pal.ground2;
  for (let x = 0; x < WORLD.w; x += 180) if ((x / 180) % 2) g.fillRect(x, 0, 180, WORLD.h);
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    g.fillRect(rnd() * WORLD.w, rnd() * WORLD.h, 3 + rnd() * 7, 2 + rnd() * 4);
  }
  // Ponds tucked inside the loop.
  for (let i = 0; i < 4; i++) {
    const x = 500 + rnd() * 1900, y = 420 + rnd() * 1200, r = 70 + rnd() * 95;
    if (distToRoad(x, y) < def.width / 2 + r * 0.8) continue;
    g.fillStyle = pal.water;
    g.beginPath(); g.ellipse(x, y, r, r * 0.62, rnd(), 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 4;
    g.beginPath(); g.ellipse(x, y, r * 0.8, r * 0.48, 0, 0.4, 2.4); g.stroke();
  }

  const path = (width, style) => {
    g.strokeStyle = style; g.lineWidth = width;
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    G.samples.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y));
    g.closePath(); g.stroke();
  };
  path(def.width + 34, pal.roadEdge);
  // Curbs: alternating blocks along both edges.
  for (let i = 0; i < G.samples.length; i += 6) {
    const p = G.samples[i];
    g.strokeStyle = (i / 6) % 2 ? pal.curbA : pal.curbB;
    g.lineWidth = 17;
    for (const side of [-1, 1]) {
      const q = G.samples[(i + 6) % G.samples.length];
      g.beginPath();
      g.moveTo(p.x + p.nx * side * (def.width / 2 + 8), p.y + p.ny * side * (def.width / 2 + 8));
      g.lineTo(q.x + q.nx * side * (def.width / 2 + 8), q.y + q.ny * side * (def.width / 2 + 8));
      g.stroke();
    }
  }
  path(def.width, pal.road);
  // Road grain + centre dashes.
  for (let i = 0; i < 2600; i++) {
    const p = G.samples[Math.floor(rnd() * G.samples.length)];
    const lat = (rnd() - 0.5) * def.width * 0.92;
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.09)';
    g.fillRect(p.x + p.nx * lat, p.y + p.ny * lat, 5, 3);
  }
  g.strokeStyle = pal.line; g.lineWidth = 6; g.setLineDash([34, 40]);
  g.beginPath();
  G.samples.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y));
  g.closePath(); g.stroke(); g.setLineDash([]);

  // Start/finish checker strip across the road at s = 0.
  const start = pointAt(0), sp = G.samples[0];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 10; col++) {
      const lat = -def.width / 2 + (col + 0.5) * def.width / 10;
      const along = (row - 1) * 17;
      g.fillStyle = (row + col) % 2 ? '#22252b' : '#fdfdf8';
      g.save();
      g.translate(start.x + sp.nx * lat + sp.tx * along, start.y + sp.ny * lat + sp.ty * along);
      g.rotate(start.angle);
      g.fillRect(-8.5, -def.width / 20, 17, def.width / 10);
      g.restore();
    }
  }

  paintDecor(g, rnd);
  G.trackCanvas = c;
}

function distToRoad(x, y) {
  let best = Infinity;
  for (let i = 0; i < G.samples.length; i += 6) {
    const p = G.samples[i];
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

function paintDecor(g, rnd) {
  const def = G.track, pal = def.palette, kind = pal.decor;
  const clear = (x, y, m) => distToRoad(x, y) > def.width / 2 + m;
  // Trees / pines / cacti / glowing mushrooms, kept off the road.
  for (let i = 0; i < 340; i++) {
    const x = 60 + rnd() * (WORLD.w - 120), y = 60 + rnd() * (WORLD.h - 120);
    if (!clear(x, y, 42)) continue;
    const r = 14 + rnd() * 24;
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.beginPath(); g.ellipse(x + 8, y + r * 0.75, r * 0.95, r * 0.34, 0, 0, 7); g.fill();
    if (kind === 'frost') {
      g.fillStyle = '#2e5b4a';
      for (let t = 0; t < 3; t++) {
        const w = r * (1.15 - t * 0.28), yy = y + r * 0.7 - t * r * 0.62;
        g.beginPath(); g.moveTo(x - w, yy); g.lineTo(x + w, yy); g.lineTo(x, yy - r * 1.05); g.closePath(); g.fill();
      }
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.beginPath(); g.arc(x, y - r * 1.45, r * 0.2, 0, 7); g.fill();
    } else if (kind === 'canyon') {
      g.fillStyle = '#b07a45';
      g.beginPath(); g.ellipse(x, y, r * 1.15, r * 0.8, rnd(), 0, 7); g.fill();
      g.fillStyle = '#c98f52';
      g.beginPath(); g.ellipse(x - r * 0.25, y - r * 0.25, r * 0.7, r * 0.45, 0, 0, 7); g.fill();
      if (rnd() > 0.55) { // a stubborn cactus
        g.fillStyle = '#4c7a4a';
        g.fillRect(x - 5, y - r * 1.5, 10, r * 1.5);
        g.fillRect(x - 18, y - r * 1.05, 8, r * 0.55); g.fillRect(x + 10, y - r * 1.25, 8, r * 0.7);
      }
    } else if (kind === 'moonlit') {
      g.fillStyle = '#1f3a30';
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.fillStyle = '#2c5244';
      g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.62, 0, 7); g.fill();
      for (let f = 0; f < 5; f++) { // fireflies in the canopy
        g.fillStyle = 'rgba(244,201,93,0.9)';
        g.beginPath(); g.arc(x + (rnd() - 0.5) * r * 1.7, y + (rnd() - 0.5) * r * 1.7, 2.6, 0, 7); g.fill();
      }
    } else { // orchard: blossom & apple trees
      g.fillStyle = '#6f4a2a'; g.fillRect(x - 5, y, 10, r * 0.8);
      const blossom = rnd() > 0.62;
      g.fillStyle = blossom ? '#e8a7bf' : '#4c8a3f';
      g.beginPath(); g.arc(x, y - r * 0.35, r, 0, 7); g.fill();
      g.fillStyle = blossom ? '#f2c4d6' : '#69a854';
      g.beginPath(); g.arc(x - r * 0.35, y - r * 0.62, r * 0.62, 0, 7); g.fill();
      g.fillStyle = blossom ? '#fff0f5' : '#c94f38';
      for (let a = 0; a < 7; a++) {
        g.beginPath();
        g.arc(x + (rnd() - 0.5) * r * 1.6, y - r * 0.35 + (rnd() - 0.5) * r * 1.6, 4.2, 0, 7);
        g.fill();
      }
    }
  }
  // Flower / snow / pebble confetti near the road.
  for (let i = 0; i < 700; i++) {
    const p = G.samples[Math.floor(rnd() * G.samples.length)];
    const side = rnd() > 0.5 ? 1 : -1;
    const lat = side * (def.width / 2 + 26 + rnd() * 190);
    const x = p.x + p.nx * lat, y = p.y + p.ny * lat;
    const cols = kind === 'moonlit' ? ['#f4c95d', '#c9b8e8', '#9fd8c9']
      : kind === 'frost' ? ['#ffffff', '#cfe8ec']
      : kind === 'canyon' ? ['#e8c98a', '#c96a1e']
      : ['#ffffff', '#f4c95d', '#e56b9f', '#c94f38'];
    g.fillStyle = cols[Math.floor(rnd() * cols.length)];
    g.beginPath(); g.arc(x, y, 3 + rnd() * 3.4, 0, 7); g.fill();
  }
  // Grandstand + banners by the start line.
  const sp = G.samples[0];
  const gx = sp.x + sp.nx * (def.width / 2 + 252), gy = sp.y + sp.ny * (def.width / 2 + 252);
  g.save(); g.translate(gx, gy); g.rotate(Math.atan2(sp.ty, sp.tx));
  g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(-215, -72, 440, 150);
  g.fillStyle = '#7a4a21'; g.fillRect(-220, -80, 440, 150);
  const crowd = ['#c94f38', '#f4c95d', '#3e7ca8', '#7fb069', '#e56b9f', '#fdf6e3'];
  for (let row = 0; row < 5; row++) for (let i = 0; i < 34; i++) {
    g.fillStyle = crowd[Math.floor(rnd() * crowd.length)];
    g.beginPath(); g.arc(-205 + i * 12.4 + rnd() * 4, -62 + row * 26 + rnd() * 5, 5.4, 0, 7); g.fill();
  }
  g.fillStyle = '#2e5b34'; g.fillRect(-228, -104, 456, 30);
  g.fillStyle = '#ffe9b0'; g.font = '900 21px Trebuchet MS, sans-serif';
  g.textAlign = 'center'; g.fillText('★ CLOCKWORK ORCHARD GRAND PRIX ★', 0, -82);
  g.restore();
  // Bunting poles along the home straight.
  for (let s = -320; s <= 420; s += 92) {
    for (const side of [-1, 1]) {
      const p = pointAt(s, side * (def.width / 2 + 30));
      g.strokeStyle = '#6f4a2a'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(p.x, p.y + 26); g.lineTo(p.x, p.y - 34); g.stroke();
      g.fillStyle = ['#c94f38', '#f4c95d', '#3e7ca8', '#7fb069'][Math.abs(s / 92) % 4];
      g.beginPath(); g.moveTo(p.x, p.y - 34); g.lineTo(p.x + 30, p.y - 25); g.lineTo(p.x, p.y - 15);
      g.closePath(); g.fill();
    }
  }
}

// ---------------------------------------------------------- race setup
function makeKart(def, isPlayer, gridPos) {
  const row = Math.floor(gridPos / 2), col = gridPos % 2;
  const s = -46 - row * 62, lat = col ? 48 : -48;
  const p = pointAt(s, lat);
  const stats = isPlayer ? KARTS[G.kartIdx]
    : { speed: 6 + def.skill * 3, accel: 7, handling: 7, weight: 6 };
  return {
    name: isPlayer ? 'You' : def.name,
    color: isPlayer ? KARTS[G.kartIdx].color : def.color,
    trim: isPlayer ? KARTS[G.kartIdx].trim : def.trim,
    isPlayer, skill: isPlayer ? 1 : def.skill,
    aggression: def.aggression ?? 0.5, driftLove: def.drift ?? 0.5,
    stats, x: p.x, y: p.y, angle: p.angle, vx: 0, vy: 0,
    idx: Math.floor(((s % G.trackLen) + G.trackLen) % G.trackLen / G.trackLen * G.samples.length),
    sRaw: undefined, s: 0, total: s, lateral: lat, gridPos,
    position: gridPos + 1, lap: 1, lapStart: 0, bestLap: Infinity, lastLap: null,
    item: null, itemCount: 0, roulette: 0, shield: 0, boost: 0, spin: 0,
    comet: 0, magnet: 0, gears: 0, draft: 0, driftCharge: 0, drifting: 0,
    offroad: false, finished: false, finishTime: null, balloons: 3, pops: 0,
    aiOffset: (Math.random() - 0.5) * 110, aiTimer: Math.random() * 3,
    itemTimer: 2 + Math.random() * 4, wheelSpin: 0, keySpin: Math.random() * 6,
    stuckTimer: 0, respawnCooldown: 0,
  };
}

function setupRace() {
  const def = TRACKS[G.trackIdx];
  buildTrack(def, G.mirror);
  paintTrack();
  G.projectiles = []; G.traps = []; G.particles = [];
  G.raceTime = 0; G.finishedAt = 0; G.resultsShown = false;
  G.battleTime = 120; G.ghostRec = []; G.ghostTimer = 0;

  // Item rows, boost pads, gear lines and mud come from the circuit def.
  G.boxes = [];
  if (G.mode !== 'trial') for (const f of def.itemRows)
    for (const lat of [-62, 0, 62]) {
      const p = pointAt(f * G.trackLen, lat);
      G.boxes.push({ x: p.x, y: p.y, s: f * G.trackLen, lat, active: true, timer: 0, spin: Math.random() * 6 });
    }
  G.pads = def.boostPads.map(f => {
    const p = pointAt(f * G.trackLen, 0);
    return { x: p.x, y: p.y, angle: p.angle, s: f * G.trackLen };
  });
  G.gears = [];
  for (const f of def.gearLines) for (let i = 0; i < 5; i++) {
    const p = pointAt(f * G.trackLen + i * 46, Math.sin(i * 1.2) * 52);
    G.gears.push({ x: p.x, y: p.y, active: true, spin: i });
  }
  G.muds = def.mud.map(f => {
    const p = pointAt(f * G.trackLen, 30);
    return { x: p.x, y: p.y, r: 74 };
  });

  // Grid: championship leaders start at the back of the front rows so
  // the cup stays interesting; the player starts eighth in race one.
  const order = [...RIVALS];
  if (G.mode === 'gp' && G.champ && G.champ.race > 0)
    order.sort((a, b) => (G.champ.points.get(b.name) || 0) - (G.champ.points.get(a.name) || 0));
  G.karts = [];
  if (G.mode === 'trial') {
    G.player = makeKart({}, true, 0);
    G.karts = [G.player];
    G.ghost = loadGhost();
  } else {
    let slot = 0;
    for (const rival of order) {
      if (slot === 7) { G.player = makeKart({}, true, slot++); G.karts.push(G.player); }
      G.karts.push(makeKart(rival, false, slot++));
    }
    if (slot === 7) { G.player = makeKart({}, true, slot); G.karts.push(G.player); }
  }
  for (const k of G.karts) locate(k);
  updatePositions();
  const p = G.player;
  G.cam.x = p.x; G.cam.y = p.y; G.cam.scale = 1;
}

function loadGhost() {
  try {
    const raw = localStorage.getItem('orchard-ghost-' + TRACKS[G.trackIdx].id + (G.mirror ? '-m' : ''));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveGhost() {
  try {
    const key = 'orchard-ghost-' + TRACKS[G.trackIdx].id + (G.mirror ? '-m' : '');
    const prev = loadGhost();
    if (!prev || G.raceTime < prev.time)
      localStorage.setItem(key, JSON.stringify({ time: G.raceTime, frames: G.ghostRec }));
  } catch { /* private mode: ghost simply does not persist */ }
}

function updatePositions() {
  const sorted = [...G.karts].sort((a, b) =>
    (b.finished - a.finished) || (b.total - a.total));
  sorted.forEach((k, i) => k.position = i + 1);
  return sorted;
}

function toast(text, ms = 2600) {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add('hidden'), ms);
}
function banner(text, seconds = 2.2) {
  G.message = text;
  G.messageUntil = performance.now() / 1000 + seconds;
}

// ---------------------------------------------------------------- input
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  G.keys[k] = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (k === ' ' && G.state === 'racing') useItem(G.player);
  if ((k === 'p' || k === 'escape') && G.state === 'racing') pauseGame();
  else if ((k === 'p' || k === 'escape') && G.state === 'paused') resumeGame();
  if (k === 'r' && (G.state === 'racing' || G.state === 'paused')) startRace(false);
  if (k === 'm') {
    const on = !$('optSound').checked;
    $('optSound').checked = on;
    audio.setEnabled(on);
    toast(on ? '🔊 Sound on' : '🔇 Sound off', 1400);
  }
});
addEventListener('keyup', e => { G.keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('pointerdown', e => {
  audio.ensure();
  if (G.state !== 'racing') return;
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width;
  // Click near the item slot (or anywhere with the right button) fires;
  // holding left/right of centre steers with the mouse.
  if (e.button === 2 || (x < 0.16 && (e.clientY - rect.top) / rect.height < 0.3)) useItem(G.player);
  else G.mouseSteer = x < 0.5 ? -1 : 1;
});
addEventListener('pointerup', () => { G.mouseSteer = 0; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.state === 'racing') pauseGame();
});

function playerInput() {
  const k = G.keys;
  return {
    throttle: (k['w'] || k['arrowup']) ? 1 : 0,
    brake: (k['s'] || k['arrowdown']) ? 1 : 0,
    steer: ((k['a'] || k['arrowleft']) ? -1 : 0) + ((k['d'] || k['arrowright']) ? 1 : 0) + G.mouseSteer,
    drift: !!(k['shift'] || k['x']),
  };
}

// --------------------------------------------------------------- items
function rollItem(position) {
  const entries = Object.entries(ITEMS)
    .map(([id, def]) => [id, def.weight(position)])
    .filter(([, w]) => w > 0);
  let total = entries.reduce((a, [, w]) => a + w, 0);
  let roll = Math.random() * total;
  for (const [id, w] of entries) { roll -= w; if (roll <= 0) return id; }
  return 'tonic';
}

function useItem(kart) {
  if (!kart || !kart.item || kart.roulette > 0 || kart.spin > 0) return;
  const item = kart.item;
  const ahead = updatePositions().filter(k => k !== kart && k.total > kart.total);
  const target = ahead[ahead.length - 1] || null;
  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  if (item === 'tonic') {
    kart.boost = Math.max(kart.boost, 1.5);
    burst(kart.x, kart.y, '#58b368', 16, 160);
    if (kart.isPlayer) audio.boost();
  } else if (item === 'bubble') {
    kart.shield = 9;
    if (kart.isPlayer) audio.itemReady();
  } else if (item === 'acorn' || item === 'triple') {
    G.projectiles.push({
      x: kart.x + fx * 34, y: kart.y + fy * 34,
      vx: fx * 640 + kart.vx * 0.4, vy: fy * 640 + kart.vy * 0.4,
      owner: kart, target, life: 6, spin: 0,
    });
    if (kart.isPlayer) audio.fire();
  } else if (item === 'honey') {
    G.traps.push({ x: kart.x - fx * 40, y: kart.y - fy * 40, owner: kart, life: 26, r: 30 });
    if (kart.isPlayer) audio.pickup();
  } else if (item === 'magnet') {
    kart.magnet = 8;
    if (kart.isPlayer) audio.itemReady();
  } else if (item === 'comet') {
    kart.comet = 6.5;
    kart.boost = Math.max(kart.boost, 6.5);
    burst(kart.x, kart.y, '#f4c95d', 26, 220);
    if (kart.isPlayer) audio.boost();
  } else if (item === 'bell') {
    let hitCount = 0;
    for (const rival of G.karts)
      if (rival !== kart && rival.total > kart.total && !rival.finished) {
        hitKart(rival, kart); hitCount++;
      }
    banner(kart.isPlayer ? '🔔 Storm Bell! ' + hitCount + ' rivals spin!' : '🔔 ' + kart.name + ' rings the Storm Bell!');
    audio.bell();
    G.shake = Math.max(G.shake, 7);
  }
  kart.itemCount--;
  if (kart.itemCount <= 0) kart.item = null;
}

function hitKart(kart, by) {
  if (kart.comet > 0 || kart.spin > 0 || kart.finished) return false;
  if (kart.shield > 0) {
    kart.shield = 0;
    burst(kart.x, kart.y, '#7fc7d9', 20, 200);
    if (kart.isPlayer) { audio.shieldPop(); toast('🫧 Bubble shield saved you!'); }
    return true;
  }
  kart.spin = 1.35;
  kart.boost = 0; kart.driftCharge = 0;
  if (kart.gears > 0) kart.gears = Math.max(0, kart.gears - 3);
  burst(kart.x, kart.y, '#f4c95d', 22, 240);
  if (G.mode === 'battle' && kart.balloons > 0) {
    kart.balloons--;
    if (by) by.pops++;
    if (kart.isPlayer) toast('🎈 Balloon popped! ' + kart.balloons + ' left');
    if (by && by.isPlayer) toast('🎈 You popped ' + kart.name + '!');
  }
  if (kart.isPlayer) { audio.hit(); G.shake = Math.max(G.shake, 9); }
  return true;
}

function burst(x, y, color, count, speed) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.9);
    G.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: 0.45 + Math.random() * 0.55, maxLife: 1, color,
      size: 2.5 + Math.random() * 4.5,
    });
  }
}

// ------------------------------------------------------------ driving
function driveKart(kart, input, dt) {
  const def = G.track;
  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  const fwdSpeed = kart.vx * fx + kart.vy * fy;
  const speed = Math.hypot(kart.vx, kart.vy);

  kart.offroad = Math.abs(kart.lateral) > def.width / 2;
  let maxSpeed = (415 + kart.stats.speed * 24) * G.speedClass;
  if (!kart.isPlayer) {
    // Gentle rubber-banding: rivals far behind gain a little, leaders
    // ease off a touch. Clamped tight so skill still decides races.
    const gap = (G.player.total - kart.total) / G.trackLen;
    maxSpeed *= kart.skill * G.difficulty * 0.91 * clamp(1 + gap * 0.16, 0.94, 1.07);
  }
  maxSpeed *= 1 + Math.min(kart.gears, 10) * 0.006;   // brass gears help
  if (kart.boost > 0) maxSpeed *= 1.42;
  if (kart.offroad && kart.boost <= 0) maxSpeed *= 0.46;
  for (const mud of G.muds)
    if (Math.hypot(kart.x - mud.x, kart.y - mud.y) < mud.r && kart.boost <= 0)
      maxSpeed *= 0.55;

  if (kart.spin > 0) {
    kart.spin -= dt;
    kart.angle += dt * 11;
    kart.vx *= Math.pow(0.12, dt); kart.vy *= Math.pow(0.12, dt);
  } else {
    const turnBase = 2.05 + kart.stats.handling * 0.085;
    // A wind-up kart can pivot slowly at a standstill, so a spin-out
    // facing the wrong way is recoverable instead of a deadlock.
    const speedFactor = Math.max(
      clamp(Math.abs(fwdSpeed) / 190, 0, 1) *
        (1 - clamp(Math.abs(fwdSpeed) / (maxSpeed * 1.9), 0, 0.42)),
      (input.throttle || input.brake) ? 0.24 : 0);
    const drifting = input.drift && Math.abs(input.steer) > 0 && fwdSpeed > 240;
    kart.drifting = drifting ? Math.sign(input.steer) : 0;
    kart.angle += input.steer * turnBase * speedFactor *
      (drifting ? 1.55 : 1) * (fwdSpeed < 0 ? -1 : 1) * dt;

    if (drifting) {
      const before = kart.driftCharge;
      kart.driftCharge = Math.min(2, kart.driftCharge + dt * 0.85);
      if (kart.isPlayer && Math.floor(before) !== Math.floor(kart.driftCharge) && kart.driftCharge >= 1)
        audio.driftCharge(kart.driftCharge >= 2 ? 1 : 0);
      if (Math.random() < 0.75)
        G.particles.push({
          x: kart.x - fx * 20, y: kart.y - fy * 20,
          vx: -kart.vx * 0.15 + (Math.random() - 0.5) * 60,
          vy: -kart.vy * 0.15 + (Math.random() - 0.5) * 60,
          life: 0.4, maxLife: 0.4,
          color: kart.driftCharge >= 2 ? '#f28c38' : kart.driftCharge >= 1 ? '#57b6e8' : '#e8e2d2',
          size: 4 + kart.driftCharge * 2.4,
        });
    } else if (kart.driftCharge >= 1) {
      // Releasing a charged drift fires the mini-turbo.
      kart.boost = Math.max(kart.boost, kart.driftCharge >= 2 ? 1.15 : 0.65);
      kart.driftCharge = 0;
      if (kart.isPlayer) audio.boost();
    } else kart.driftCharge = Math.max(0, kart.driftCharge - dt * 2.2);

    const accel = (265 + kart.stats.accel * 30) * G.speedClass;
    if (input.throttle && fwdSpeed < maxSpeed) {
      kart.vx += fx * accel * dt; kart.vy += fy * accel * dt;
    }
    if (input.brake) {
      if (fwdSpeed > 30) { kart.vx -= fx * 520 * dt; kart.vy -= fy * 520 * dt; }
      else if (fwdSpeed > -150) { kart.vx -= fx * 240 * dt; kart.vy -= fy * 240 * dt; }
    }
  }

  // Grip: bleed sideways velocity; ice and drift keep more slide.
  const grip = def.grip * (kart.drifting ? 0.45 : 1);
  const f2 = kart.vx * fx + kart.vy * fy;
  let latX = kart.vx - fx * f2, latY = kart.vy - fy * f2;
  const keep = Math.pow(1 - clamp(grip, 0.05, 1) * 0.92, dt * 7);
  latX *= keep; latY *= keep;
  kart.vx = fx * f2 + latX; kart.vy = fy * f2 + latY;
  const drag = Math.pow(kart.offroad ? 0.55 : 0.86, dt);
  kart.vx *= drag; kart.vy *= drag;
  if (speed > maxSpeed * 1.5) { kart.vx *= 0.985; kart.vy *= 0.985; }

  kart.x += kart.vx * dt; kart.y += kart.vy * dt;
  kart.wheelSpin += fwdSpeed * dt * 0.09;
  kart.keySpin += dt * (2 + Math.abs(fwdSpeed) * 0.02);
  locate(kart);

  // Soft barrier well beyond the curb so nobody gets lost in the trees.
  const limit = def.width / 2 + 105;
  if (Math.abs(kart.lateral) > limit) {
    const p = G.samples[kart.idx];
    kart.x = p.x + p.nx * Math.sign(kart.lateral) * limit;
    kart.y = p.y + p.ny * Math.sign(kart.lateral) * limit;
    kart.vx *= 0.55; kart.vy *= 0.55;
    locate(kart);
  }
  for (const key of ['shield', 'boost', 'comet', 'magnet'])
    if (kart[key] > 0) kart[key] -= dt;
  if (kart.boost > 0 && Math.random() < 0.8)
    G.particles.push({
      x: kart.x - fx * 26, y: kart.y - fy * 26,
      vx: -fx * 130 + (Math.random() - 0.5) * 70,
      vy: -fy * 130 + (Math.random() - 0.5) * 70,
      life: 0.32, maxLife: 0.32, color: kart.comet > 0 ? '#f4c95d' : '#57b6e8',
      size: 5.5,
    });
  if (kart.offroad && speed > 160 && Math.random() < 0.5)
    G.particles.push({
      x: kart.x, y: kart.y + 14, vx: -kart.vx * 0.2, vy: -kart.vy * 0.2 - 30,
      life: 0.5, maxLife: 0.5, color: 'rgba(160,130,90,0.8)', size: 5,
    });
}

function aiInput(kart, dt) {
  kart.aiTimer -= dt;
  if (kart.aiTimer <= 0) {
    kart.aiTimer = 1.6 + Math.random() * 2.6;
    kart.aiOffset = clamp(kart.aiOffset + (Math.random() - 0.5) * 130,
      -G.track.width / 2 + 42, G.track.width / 2 - 42);
  }
  // Aim at a point up the road; ease off for the bend beyond it.
  const look = 130 + Math.hypot(kart.vx, kart.vy) * 0.42;
  const target = pointAt(kart.s + look, kart.aiOffset * (1 - kart.driftLove * 0.35));
  const want = Math.atan2(target.y - kart.y, target.x - kart.x);
  const diff = angDiff(want, kart.angle);
  const bend = pointAt(kart.s + look + 170).curve;
  const brave = 0.62 + kart.skill * 0.5;
  const speed = Math.hypot(kart.vx, kart.vy);
  // Recovery: facing backwards at a crawl, reverse out with opposite
  // lock (a three-point turn) instead of sitting there forever.
  if (Math.abs(diff) > 1.85 && speed < 130)
    return { throttle: 0, brake: 1, steer: -Math.sign(diff), drift: false };
  return {
    throttle: Math.abs(diff) < 2.1 ? 1 : 0,
    brake: bend > 0.62 * brave && speed > 430 * brave ? 1 : 0,
    steer: clamp(diff * 2.4, -1, 1),
    drift: Math.abs(diff) > 0.34 && Math.random() < kart.driftLove + 0.25,
  };
}

function aiItems(kart, dt) {
  if (!kart.item || kart.roulette > 0) return;
  kart.itemTimer -= dt;
  if (kart.itemTimer > 0) return;
  kart.itemTimer = 1.2 + Math.random() * 3.4 / Math.max(0.25, kart.aggression);
  const item = kart.item;
  if ((item === 'acorn' || item === 'triple') && kart.position === 1) return;
  if (item === 'bubble' && kart.position > 6 && Math.random() < 0.6) return;
  useItem(kart);
}

// ------------------------------------------------------------ race tick
function tickRace(dt) {
  G.raceTime += dt * 1000;
  const player = G.player;

  for (const kart of G.karts) {
    if (kart.roulette > 0) {
      kart.roulette -= dt;
      if (kart.isPlayer && Math.random() < 0.35) audio.roulette();
      if (kart.roulette <= 0) {
        kart.item = rollItem(kart.position);
        kart.itemCount = kart.item === 'triple' ? 3 : 1;
        if (kart.isPlayer) {
          audio.itemReady();
          toast(ITEMS[kart.item].icon + ' ' + ITEMS[kart.item].name + ' — ' + ITEMS[kart.item].desc, 2200);
        }
      }
    }
    const input = kart.isPlayer && !G.attract ? playerInput() : aiInput(kart, dt);
    if (!kart.finished || G.mode === 'battle') driveKart(kart, input, dt);
    else driveKart(kart, { throttle: 0.55, brake: 0, steer: input.steer, drift: false }, dt);
    if (!kart.isPlayer) aiItems(kart, dt);
    // Anti-stuck marshal: a kart that has barely moved for seconds is
    // lifted back to the centre line, facing the right way.
    const spd = Math.hypot(kart.vx, kart.vy);
    kart.stuckTimer = spd < 28 && kart.spin <= 0 ? kart.stuckTimer + dt : 0;
    if (kart.stuckTimer > (kart.isPlayer ? 7 : 3.5) && !kart.finished) {
      const p = pointAt(kart.s, 0);
      kart.x = p.x; kart.y = p.y; kart.angle = p.angle;
      kart.vx = Math.cos(p.angle) * 190; kart.vy = Math.sin(p.angle) * 190;
      kart.stuckTimer = 0; kart.sRaw = undefined;
      locate(kart);
      burst(kart.x, kart.y, '#fdf6e3', 16, 150);
      if (kart.isPlayer) toast('🧑‍🌾 The marshal sets you back on track');
    }
  }

  // Kart-to-kart bumps, weighted: heavy karts shove light ones.
  for (let i = 0; i < G.karts.length; i++) for (let j = i + 1; j < G.karts.length; j++) {
    const a = G.karts[i], b = G.karts[j];
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.01 && d < 46) {
      const push = (46 - d) / d;
      const aw = b.stats.weight / (a.stats.weight + b.stats.weight);
      a.x -= dx * push * aw; a.y -= dy * push * aw;
      b.x += dx * push * (1 - aw); b.y += dy * push * (1 - aw);
      if (a.comet > 0) hitKart(b, a);
      if (b.comet > 0) hitKart(a, b);
      const rel = Math.abs((a.vx - b.vx) * dx / d + (a.vy - b.vy) * dy / d);
      if (rel > 190 && (a.isPlayer || b.isPlayer)) { audio.noise(0.12, 0.1, 700); G.shake = Math.max(G.shake, 4); }
    }
  }

  // Slipstream: sit in a rival's wake to charge a draft boost.
  let drafting = false;
  for (const rival of G.karts) {
    if (rival === player) continue;
    const dx = rival.x - player.x, dy = rival.y - player.y;
    const d = Math.hypot(dx, dy);
    const ahead = dx * Math.cos(player.angle) + dy * Math.sin(player.angle);
    if (d < 150 && ahead > 55 && Math.abs(dx * -Math.sin(player.angle) + dy * Math.cos(player.angle)) < 42)
      drafting = true;
  }
  if (drafting && !player.finished) {
    player.draft = Math.min(1, player.draft + dt * 0.55);
    if (Math.random() < 0.6)
      G.particles.push({
        x: player.x + (Math.random() - 0.5) * 50, y: player.y + (Math.random() - 0.5) * 50,
        vx: -player.vx * 0.5, vy: -player.vy * 0.5,
        life: 0.3, maxLife: 0.3, color: 'rgba(255,255,255,0.85)', size: 3,
      });
    if (player.draft >= 1) {
      player.draft = 0;
      player.boost = Math.max(player.boost, 1.1);
      toast('💨 Slipstream boost!', 1500);
      audio.boost();
    }
  } else player.draft = Math.max(0, player.draft - dt * 0.4);

  // Pickups: item boxes, brass gears (magnetised or driven over), pads.
  for (const box of G.boxes) {
    box.spin += dt * 3;
    if (!box.active) { box.timer -= dt; if (box.timer <= 0) box.active = true; continue; }
    for (const kart of G.karts) {
      if (kart.item || kart.roulette > 0 || kart.finished) continue;
      if (Math.hypot(kart.x - box.x, kart.y - box.y) < 40) {
        box.active = false; box.timer = 6;
        kart.roulette = 0.95;
        burst(box.x, box.y, '#f4c95d', 14, 170);
        if (kart.isPlayer) audio.pickup();
        break;
      }
    }
  }
  for (const gear of G.gears) {
    gear.spin += dt * 4;
    if (!gear.active) continue;
    for (const kart of G.karts) {
      const d = Math.hypot(kart.x - gear.x, kart.y - gear.y);
      if (kart.magnet > 0 && d < 230 && d > 1) {
        gear.x += (kart.x - gear.x) / d * 430 * dt;
        gear.y += (kart.y - gear.y) / d * 430 * dt;
      }
      if (d < 38) {
        gear.active = false;
        kart.gears = Math.min(10, kart.gears + 1);
        burst(gear.x, gear.y, '#e8b33a', 8, 120);
        if (kart.isPlayer) audio.gear();
        break;
      }
    }
  }
  for (const pad of G.pads) for (const kart of G.karts)
    if (Math.hypot(kart.x - pad.x, kart.y - pad.y) < 58 && kart.boost < 0.7) {
      kart.boost = 0.95;
      if (kart.isPlayer) audio.boost();
    }
  for (const trap of G.traps) {
    trap.life -= dt;
    for (const kart of G.karts) {
      if (kart === trap.owner && trap.life > 24.5) continue;
      if (Math.hypot(kart.x - trap.x, kart.y - trap.y) < trap.r + 16) {
        if (hitKart(kart, trap.owner)) trap.life = 0;
      }
    }
  }
  G.traps = G.traps.filter(t => t.life > 0);

  // Seeker acorns home, wobble, and expire.
  for (const pr of G.projectiles) {
    pr.life -= dt; pr.spin += dt * 14;
    if (pr.target && !pr.target.finished) {
      const want = Math.atan2(pr.target.y - pr.y, pr.target.x - pr.x);
      const now = Math.atan2(pr.vy, pr.vx);
      const turn = clamp(angDiff(want, now), -2.6 * dt, 2.6 * dt);
      const speed = Math.min(760, Math.hypot(pr.vx, pr.vy) + 420 * dt);
      pr.vx = Math.cos(now + turn) * speed;
      pr.vy = Math.sin(now + turn) * speed;
    }
    pr.x += pr.vx * dt; pr.y += pr.vy * dt;
    if (Math.random() < 0.7)
      G.particles.push({ x: pr.x, y: pr.y, vx: 0, vy: -24, life: 0.35, maxLife: 0.35, color: 'rgba(201,106,30,0.7)', size: 3.4 });
    for (const kart of G.karts) {
      if (kart === pr.owner) continue;
      if (Math.hypot(kart.x - pr.x, kart.y - pr.y) < 34) {
        hitKart(kart, pr.owner);
        pr.life = 0;
        break;
      }
    }
    if (distToRoad(pr.x, pr.y) > G.track.width / 2 + 160) pr.life = Math.min(pr.life, 0.4);
  }
  G.projectiles = G.projectiles.filter(p => p.life > 0);

  // Laps, lap times and the finish.
  const sorted = updatePositions();
  for (const kart of G.karts) {
    const lapNow = clamp(Math.floor(kart.total / G.trackLen) + 1, 1, G.laps);
    if (lapNow > kart.lap && !kart.finished && G.mode !== 'battle') {
      const lapTime = G.raceTime - kart.lapStart;
      if (kart.lap >= 1 && lapTime > 4000) {
        kart.lastLap = lapTime;
        kart.bestLap = Math.min(kart.bestLap, lapTime);
      }
      kart.lap = lapNow; kart.lapStart = G.raceTime;
      if (kart.isPlayer) {
        audio.lap();
        banner(lapNow >= G.laps ? '🏁 Final lap!' : 'Lap ' + lapNow + ' / ' + G.laps, 1.8);
        // Fresh gears each lap keeps the lines worth fighting for.
        for (const gear of G.gears) gear.active = true;
      }
    }
    if (!kart.finished && G.mode !== 'battle' && kart.total >= G.laps * G.trackLen) {
      kart.finished = true;
      kart.finishTime = G.raceTime;
      burst(kart.x, kart.y, kart.color, 34, 260);
      if (kart.isPlayer) {
        G.finishedAt = G.raceTime;
        banner('🏁 Finish — ' + ordinal(kart.position) + '!', 3);
        audio.fanfare();
        if (G.mode === 'trial') saveGhost();
      }
    }
  }

  if (G.mode === 'battle') {
    G.battleTime -= dt;
    if (G.battleTime <= 0 || player.balloons <= 0 ||
        G.karts.filter(k => k.balloons > 0).length <= 1) finishBattle();
  } else if (player.finished && !G.resultsShown &&
             (G.raceTime - G.finishedAt > 2600 || sorted.every(k => k.finished))) {
    showResults();
  }

  // Ghost recording for time trials (10 frames a second is plenty).
  if (G.mode === 'trial' && !player.finished) {
    G.ghostTimer -= dt;
    if (G.ghostTimer <= 0) {
      G.ghostTimer = 0.1;
      G.ghostRec.push([Math.round(G.raceTime), Math.round(player.x), Math.round(player.y),
        Math.round(player.angle * 100) / 100]);
    }
  }

  for (const p of G.particles) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.94; p.vy *= 0.94;
  }
  G.particles = G.particles.filter(p => p.life > 0);
  G.shake = Math.max(0, G.shake - dt * 26);

  const speedRatio = clamp(Math.hypot(player.vx, player.vy) / 640, 0, 1);
  audio.engine(speedRatio, G.state === 'racing' && !G.attract);
}

function ordinal(n) {
  return n + (['th', 'st', 'nd', 'rd'][((n % 100) > 10 && (n % 100) < 14) ? 0 : Math.min(n % 10, 4)] || 'th');
}

function finishBattle() {
  if (G.resultsShown) return;
  for (const k of G.karts) { k.finished = true; k.finishTime = G.raceTime; }
  banner('🎈 Battle over!', 2.5);
  audio.fanfare();
  setTimeout(showResults, 900);
}

// ------------------------------------------------------------- drawing
function drawKart(g, kart, ghostAlpha = 1) {
  g.save();
  g.translate(kart.x, kart.y);
  g.globalAlpha = ghostAlpha;
  // Soft shadow first, then the kart rotated to its heading.
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.beginPath(); g.ellipse(4, 9, 27, 15, 0, 0, 7); g.fill();
  g.rotate(kart.angle + (kart.drifting ? kart.drifting * 0.34 : 0));
  if (kart.comet > 0) {
    g.fillStyle = 'rgba(244,201,93,0.4)';
    g.beginPath(); g.arc(0, 0, 40 + Math.sin(performance.now() / 60) * 4, 0, 7); g.fill();
  }
  // Wheels with spinning spokes.
  for (const [wx, wy] of [[15, -17], [15, 17], [-16, -18], [-16, 18]]) {
    g.fillStyle = '#22252b';
    g.beginPath(); g.arc(wx, wy, 9.5, 0, 7); g.fill();
    g.strokeStyle = '#8a8f98'; g.lineWidth = 2.4;
    for (let s = 0; s < 3; s++) {
      const a = kart.wheelSpin + s * Math.PI * 2 / 3;
      g.beginPath();
      g.moveTo(wx, wy);
      g.lineTo(wx + Math.cos(a) * 7.5, wy + Math.sin(a) * 7.5);
      g.stroke();
    }
  }
  // Body: rounded nose, side pods, seat and the wind-up key that
  // gives the whole cup its name, spinning faster with speed.
  const bodyGrad = g.createLinearGradient(-24, 0, 26, 0);
  bodyGrad.addColorStop(0, kart.color);
  bodyGrad.addColorStop(1, kart.trim);
  g.fillStyle = bodyGrad;
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
  g.beginPath();
  g.moveTo(28, 0);
  g.quadraticCurveTo(27, -15, 10, -16);
  g.lineTo(-16, -17);
  g.quadraticCurveTo(-26, -16, -26, -6);
  g.lineTo(-26, 6);
  g.quadraticCurveTo(-26, 16, -16, 17);
  g.lineTo(10, 16);
  g.quadraticCurveTo(27, 15, 28, 0);
  g.fill(); g.stroke();
  g.fillStyle = kart.trim;
  g.beginPath(); g.ellipse(15, 0, 11, 6.5, 0, 0, 7); g.fill();      // nose stripe
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.beginPath(); g.ellipse(-9, 0, 13, 11.5, 0, 0, 7); g.fill();     // cockpit
  // Driver: helmet, ears, determined eyes.
  g.fillStyle = kart.trim;
  g.beginPath(); g.arc(-6, -8, 4.6, 0, 7); g.arc(-6, 8, 4.6, 0, 7); g.fill();
  g.fillStyle = '#f7e3bd';
  g.beginPath(); g.arc(-5, 0, 9.5, 0, 7); g.fill();
  g.fillStyle = kart.color;
  g.beginPath(); g.arc(-7.5, 0, 9.5, Math.PI * 0.55, Math.PI * 1.45); g.fill();
  g.fillStyle = '#22252b';
  g.beginPath(); g.arc(1.5, -3.6, 1.7, 0, 7); g.arc(1.5, 3.6, 1.7, 0, 7); g.fill();
  // Wind-up key.
  g.save();
  g.translate(-30, 0); g.rotate(kart.keySpin);
  g.strokeStyle = '#c9a13a'; g.lineWidth = 3.4;
  g.beginPath(); g.moveTo(4, 0); g.lineTo(-4, 0); g.stroke();
  g.fillStyle = '#e8b33a';
  g.beginPath(); g.ellipse(-9, -7, 6, 4.6, 0.5, 0, 7); g.fill();
  g.beginPath(); g.ellipse(-9, 7, 6, 4.6, -0.5, 0, 7); g.fill();
  g.restore();
  if (kart.shield > 0) {
    g.strokeStyle = 'rgba(127,199,217,0.9)'; g.lineWidth = 3.5;
    g.fillStyle = 'rgba(127,199,217,0.16)';
    g.beginPath(); g.arc(0, 0, 37, 0, 7); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.beginPath(); g.arc(-13, -16, 6, 0, 7); g.fill();
  }
  g.restore();

  // Name tag + battle balloons float above the kart.
  if (ghostAlpha === 1 && (kart.isPlayer || G.mode === 'battle')) {
    g.font = '800 13px Trebuchet MS, sans-serif';
    g.textAlign = 'center';
    const label = kart.isPlayer ? '▼ YOU' : kart.name;
    const w = g.measureText(label).width + 14;
    g.fillStyle = kart.isPlayer ? 'rgba(201,106,30,0.92)' : 'rgba(20,37,26,0.72)';
    g.beginPath(); g.roundRect(kart.x - w / 2, kart.y - 58, w, 20, 10); g.fill();
    g.fillStyle = '#fff8e6';
    g.fillText(label, kart.x, kart.y - 43.5);
  }
  if (G.mode === 'battle' && ghostAlpha === 1) {
    for (let i = 0; i < kart.balloons; i++) {
      const bx = kart.x + (i - (kart.balloons - 1) / 2) * 17;
      const by = kart.y - 78 - Math.sin(performance.now() / 300 + i) * 3;
      g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(kart.x, kart.y - 24); g.lineTo(bx, by + 11); g.stroke();
      g.fillStyle = kart.color;
      g.beginPath(); g.ellipse(bx, by, 9, 11.5, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath(); g.ellipse(bx - 3, by - 4, 3, 4.6, -0.4, 0, 7); g.fill();
    }
  }
  if (kart.spin > 0 && ghostAlpha === 1) {
    g.font = '17px sans-serif'; g.textAlign = 'center';
    g.fillText('💫', kart.x, kart.y - 34);
  }
}

function drawWorld() {
  const player = G.player;
  // Camera: leads the player slightly, eases after teleports.
  const lead = 0.32;
  const tx = player.x + player.vx * lead, ty = player.y + player.vy * lead;
  G.cam.x = lerp(G.cam.x, tx, 0.14);
  G.cam.y = lerp(G.cam.y, ty, 0.14);
  const viewW = W / G.cam.scale, viewH = H / G.cam.scale;
  const camX = clamp(G.cam.x, viewW / 2, WORLD.w - viewW / 2);
  const camY = clamp(G.cam.y, viewH / 2, WORLD.h - viewH / 2);
  const shakeX = (Math.random() - 0.5) * G.shake, shakeY = (Math.random() - 0.5) * G.shake;

  ctx.fillStyle = G.track.palette.sky;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
  ctx.scale(G.cam.scale, G.cam.scale);
  ctx.translate(-camX, -camY);
  ctx.drawImage(G.trackCanvas, 0, 0);

  // Mud patches glisten; boost pads pulse with chevrons.
  for (const mud of G.muds) {
    ctx.fillStyle = 'rgba(94,64,36,0.82)';
    ctx.beginPath(); ctx.ellipse(mud.x, mud.y, mud.r, mud.r * 0.66, 0.4, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(160,115,70,0.7)';
    ctx.beginPath(); ctx.ellipse(mud.x - 16, mud.y - 10, mud.r * 0.5, mud.r * 0.3, 0.4, 0, 7); ctx.fill();
  }
  for (const pad of G.pads) {
    ctx.save(); ctx.translate(pad.x, pad.y); ctx.rotate(pad.angle);
    const pulse = 0.72 + Math.sin(performance.now() / 160) * 0.28;
    ctx.fillStyle = 'rgba(46,91,52,' + pulse + ')';
    ctx.beginPath(); ctx.roundRect(-34, -52, 68, 104, 14); ctx.fill();
    ctx.strokeStyle = '#b7f0c9'; ctx.lineWidth = 6;
    for (const off of [-18, 4, 26]) {
      ctx.beginPath();
      ctx.moveTo(off - 13, -30); ctx.lineTo(off + 11, 0); ctx.lineTo(off - 13, 30);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Honey traps, brass gears, item crates.
  for (const trap of G.traps) {
    ctx.fillStyle = 'rgba(232,179,58,0.88)';
    ctx.beginPath(); ctx.ellipse(trap.x, trap.y, trap.r, trap.r * 0.72, 0.3, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,240,190,0.85)';
    ctx.beginPath(); ctx.ellipse(trap.x - 8, trap.y - 7, 11, 6, 0.3, 0, 7); ctx.fill();
    ctx.font = '19px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('🍯', trap.x, trap.y + 7);
  }
  for (const gear of G.gears) {
    if (!gear.active) continue;
    ctx.save(); ctx.translate(gear.x, gear.y); ctx.rotate(gear.spin);
    ctx.fillStyle = '#e8b33a'; ctx.strokeStyle = '#a87c1e'; ctx.lineWidth = 2;
    for (let t = 0; t < 8; t++) {
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-3.4, -15, 6.8, 7);
    }
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath(); ctx.arc(0, 0, 4.6, 0, 7); ctx.fill();
    ctx.restore();
  }
  for (const box of G.boxes) {
    if (!box.active) continue;
    const bob = Math.sin(box.spin * 1.7) * 4;
    ctx.save(); ctx.translate(box.x, box.y + bob);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(2, 20 - bob, 20, 7, 0, 0, 7); ctx.fill();
    ctx.rotate(Math.sin(box.spin) * 0.16);
    const grad = ctx.createLinearGradient(-19, -19, 19, 19);
    grad.addColorStop(0, '#f4c95d'); grad.addColorStop(1, '#c96a1e');
    ctx.fillStyle = grad; ctx.strokeStyle = '#7a4a21'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(-19, -19, 38, 38, 9); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff8e6';
    ctx.font = '900 26px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('?', 0, 10);
    ctx.restore();
  }
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Time-trial ghost, translucent and slightly ahead of its recording.
  if (G.mode === 'trial' && G.ghost && G.state !== 'menu') {
    const frames = G.ghost.frames;
    let i = frames.findIndex(f => f[0] >= G.raceTime);
    if (i > 0 && i < frames.length) {
      const a = frames[i - 1], b = frames[i];
      const t = (G.raceTime - a[0]) / Math.max(1, b[0] - a[0]);
      drawKart(ctx, {
        ...G.player, name: 'Ghost', isPlayer: false,
        x: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t),
        angle: lerp(a[3], b[3], t), drifting: 0, spin: 0, shield: 0, comet: 0,
        color: '#b8c9d9', trim: '#eef6fb', balloons: 0,
      }, 0.42);
    }
  }
  const drawOrder = [...G.karts].sort((a, b) => a.y - b.y);
  for (const kart of drawOrder) drawKart(ctx, kart);

  for (const pr of G.projectiles) {
    ctx.save(); ctx.translate(pr.x, pr.y); ctx.rotate(pr.spin);
    ctx.font = '27px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('🌰', 0, 10);
    ctx.restore();
  }
  ctx.restore();
}

function hudPanel(x, y, w, h, alpha = 0.78) {
  ctx.fillStyle = 'rgba(20,37,26,' + alpha + ')';
  ctx.strokeStyle = 'rgba(244,201,93,0.75)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 15); ctx.fill(); ctx.stroke();
}

function drawHUD() {
  const player = G.player;
  const sorted = updatePositions();
  ctx.textAlign = 'left';

  // Position + lap, big and readable at a glance.
  hudPanel(18, 16, 196, 104);
  ctx.fillStyle = '#f4c95d';
  ctx.font = '900 52px Trebuchet MS, sans-serif';
  ctx.fillText(ordinal(player.position), 34, 72);
  ctx.fillStyle = '#fdf6e3';
  ctx.font = '800 15px Trebuchet MS, sans-serif';
  ctx.fillText(G.mode === 'battle'
    ? '🎈 ' + player.balloons + ' balloons · ' + player.pops + ' pops'
    : 'LAP ' + player.lap + ' / ' + G.laps, 36, 100);
  ctx.fillStyle = 'rgba(253,246,227,0.75)';
  ctx.font = '700 13px Trebuchet MS, sans-serif';
  ctx.fillText(G.mode === 'battle' ? 'Gear Battle' : G.track.name, 120, 100);

  // Item slot with roulette.
  hudPanel(18, 132, 104, 104);
  if (player.roulette > 0) {
    const ids = Object.keys(ITEMS);
    const fake = ITEMS[ids[Math.floor(performance.now() / 90) % ids.length]];
    ctx.font = '44px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(fake.icon, 70, 192);
    ctx.fillStyle = '#f4c95d'; ctx.font = '800 12px Trebuchet MS, sans-serif';
    ctx.fillText('ROLLING…', 70, 222);
  } else if (player.item) {
    const def = ITEMS[player.item];
    ctx.font = (def.icon.length > 2 ? '33px' : '46px') + ' sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(def.icon, 70, 190);
    ctx.fillStyle = '#fdf6e3'; ctx.font = '800 12.5px Trebuchet MS, sans-serif';
    ctx.fillText(def.name.toUpperCase(), 70, 216);
    if (player.itemCount > 1) {
      ctx.fillStyle = '#f4c95d'; ctx.font = '900 17px Trebuchet MS, sans-serif';
      ctx.fillText('×' + player.itemCount, 104, 160);
    }
    ctx.fillStyle = 'rgba(253,246,227,0.7)'; ctx.font = '700 11px Trebuchet MS, sans-serif';
    ctx.fillText('SPACE / CLICK', 70, 231);
  } else {
    ctx.fillStyle = 'rgba(253,246,227,0.4)';
    ctx.font = '900 34px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('?', 70, 192);
    ctx.font = '700 11px Trebuchet MS, sans-serif';
    ctx.fillText(G.mode === 'trial' ? 'NO ITEMS' : 'GRAB A CRATE', 70, 222);
  }
  ctx.textAlign = 'left';

  // Live standings tower.
  if (G.karts.length > 1) {
    const rows = G.mode === 'battle'
      ? [...G.karts].sort((a, b) => (b.pops - a.pops) || (b.balloons - a.balloons))
      : sorted;
    hudPanel(18, 248, 168, 26 + rows.length * 21, 0.66);
    ctx.font = '800 12px Trebuchet MS, sans-serif';
    ctx.fillStyle = '#f4c95d';
    ctx.fillText(G.mode === 'battle' ? 'POPS' : 'STANDINGS', 30, 268);
    rows.forEach((k, i) => {
      const y = 290 + i * 21;
      if (k.isPlayer) {
        ctx.fillStyle = 'rgba(244,201,93,0.28)';
        ctx.beginPath(); ctx.roundRect(24, y - 14, 156, 19, 6); ctx.fill();
      }
      ctx.fillStyle = k.color;
      ctx.beginPath(); ctx.roundRect(30, y - 11, 13, 13, 4); ctx.fill();
      ctx.fillStyle = '#fdf6e3';
      ctx.font = (k.isPlayer ? '900' : '700') + ' 13px Trebuchet MS, sans-serif';
      ctx.fillText((i + 1) + '. ' + k.name, 50, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(253,246,227,0.8)';
      ctx.fillText(G.mode === 'battle' ? '🎈' + k.balloons + ' · ' + k.pops
        : k.finished ? '🏁' : i === 0 ? '—' : '+' + Math.max(1, Math.round((sorted[0].total - k.total) / 55)) + 'm', 176, y);
      ctx.textAlign = 'left';
    });
  }

  // Clock, lap times, gears — top right above the minimap.
  hudPanel(W - 252, 16, 234, 92);
  ctx.fillStyle = '#fdf6e3';
  ctx.font = '900 27px "Trebuchet MS", monospace';
  ctx.fillText(G.mode === 'battle'
    ? Math.floor(Math.max(0, G.battleTime) / 60) + ':' + String(Math.floor(Math.max(0, G.battleTime) % 60)).padStart(2, '0')
    : fmtTime(G.raceTime), W - 234, 50);
  ctx.font = '700 13.5px Trebuchet MS, sans-serif';
  ctx.fillStyle = 'rgba(253,246,227,0.85)';
  ctx.fillText('Last lap  ' + fmtTime(player.lastLap), W - 234, 74);
  ctx.fillText('Best lap  ' + fmtTime(isFinite(player.bestLap) ? player.bestLap : null), W - 234, 94);
  ctx.fillStyle = '#f4c95d';
  ctx.font = '900 16px Trebuchet MS, sans-serif';
  ctx.fillText('⚙ ' + player.gears + '/10', W - 96, 94);

  drawMinimap(W - 252, 120, 234, 166);

  // Speedometer + drift/draft charge, bottom right.
  const kmh = Math.round(Math.hypot(player.vx, player.vy) * 0.24);
  hudPanel(W - 216, H - 118, 198, 100);
  ctx.fillStyle = '#f4c95d';
  ctx.font = '900 44px Trebuchet MS, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(kmh, W - 74, H - 62);
  ctx.font = '800 14px Trebuchet MS, sans-serif';
  ctx.fillStyle = '#fdf6e3';
  ctx.fillText('km/h', W - 34, H - 62);
  ctx.textAlign = 'left';
  const charge = player.driftCharge > 0 ? player.driftCharge / 2 : player.draft;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(W - 198, H - 44, 162, 13, 7); ctx.fill();
  ctx.fillStyle = player.driftCharge >= 2 ? '#f28c38'
    : player.driftCharge >= 1 ? '#57b6e8' : '#b7f0c9';
  if (charge > 0) {
    ctx.beginPath(); ctx.roundRect(W - 198, H - 44, 162 * clamp(charge, 0, 1), 13, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(253,246,227,0.8)';
  ctx.font = '700 11px Trebuchet MS, sans-serif';
  ctx.fillText(player.driftCharge > 0 ? 'DRIFT — RELEASE FOR TURBO' : 'DRIFT / SLIPSTREAM', W - 198, H - 48);

  // Centre banner + countdown lights.
  const now = performance.now() / 1000;
  if (G.state === 'countdown') {
    const n = Math.ceil(G.countdown);
    ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < 3 - n + 1 && n <= 3 ? '#c94f38' : 'rgba(20,37,26,0.65)';
      ctx.beginPath(); ctx.arc(W / 2 + (i - 1) * 74, 128, 27, 0, 7); ctx.fill();
      ctx.strokeStyle = '#f4c95d'; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.fillStyle = '#fff8e6';
    ctx.font = '900 96px Georgia, serif';
    ctx.strokeStyle = 'rgba(20,37,26,0.85)'; ctx.lineWidth = 10;
    const label = n > 0 ? String(n) : 'GO!';
    ctx.strokeText(label, W / 2, 300);
    ctx.fillText(label, W / 2, 300);
    ctx.font = '800 19px Trebuchet MS, sans-serif';
    ctx.fillText(G.track.name + ' · ' + (G.mode === 'battle' ? 'pop balloons!' : G.laps + ' laps'), W / 2, 338);
    ctx.textAlign = 'left';
  } else if (G.message && now < G.messageUntil) {
    ctx.textAlign = 'center';
    ctx.font = '900 44px Georgia, serif';
    ctx.strokeStyle = 'rgba(20,37,26,0.88)'; ctx.lineWidth = 9;
    ctx.strokeText(G.message, W / 2, 150);
    ctx.fillStyle = '#ffe9b0';
    ctx.fillText(G.message, W / 2, 150);
    ctx.textAlign = 'left';
  }
  if (player.offroad && G.state === 'racing' && !player.finished) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,233,176,0.95)';
    ctx.font = '900 17px Trebuchet MS, sans-serif';
    ctx.fillText('🌿 OFF-ROAD — back to the track!', W / 2, H - 26);
    ctx.textAlign = 'left';
  }
}

function drawMinimap(x, y, w, h) {
  hudPanel(x, y, w, h, 0.72);
  const sx = w / WORLD.w, sy = h / WORLD.h;
  ctx.strokeStyle = 'rgba(253,246,227,0.9)';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  G.samples.forEach((p, i) => {
    const px = x + p.x * sx, py = y + p.y * sy;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  });
  ctx.closePath(); ctx.stroke();
  const start = G.samples[0];
  ctx.fillStyle = '#22252b';
  ctx.fillRect(x + start.x * sx - 5, y + start.y * sy - 5, 10, 10);
  for (const k of [...G.karts].sort((a, b) => a.isPlayer - b.isPlayer)) {
    ctx.fillStyle = k.color;
    ctx.strokeStyle = k.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.45)';
    ctx.lineWidth = k.isPlayer ? 2.6 : 1.4;
    ctx.beginPath();
    ctx.arc(x + k.x * sx, y + k.y * sy, k.isPlayer ? 6.4 : 4.6, 0, 7);
    ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(253,246,227,0.85)';
  ctx.font = '800 11px Trebuchet MS, sans-serif';
  ctx.fillText(G.track.name.toUpperCase(), x + 12, y + h - 10);
}

// ------------------------------------------------------------ flow
function startRace(freshCup = true) {
  audio.ensure();
  audio.setEnabled($('optSound').checked);
  G.speedClass = +$('optClass').value;
  G.difficulty = +$('optDiff').value;
  G.laps = G.mode === 'trial' ? 3 : +$('optLaps').value;
  G.mirror = $('optMirror').checked;
  if (G.mode === 'gp' && freshCup) {
    G.champ = { race: 0, points: new Map(), wins: new Map() };
    G.trackIdx = 0;
  }
  if (G.mode === 'gp' && G.champ) G.trackIdx = G.champ.race;
  G.attract = false;
  setupRace();
  $('menu').classList.add('hidden');
  $('results').classList.add('hidden');
  $('pause').classList.add('hidden');
  G.state = 'countdown';
  G.countdown = 3.4; G.countStep = 4;
  audio.stopMusic();
  toast('🏁 ' + G.track.name + ' — ' +
    (G.mode === 'battle' ? 'pop balloons, keep yours!'
      : G.mode === 'trial' ? 'beat your ghost!'
      : G.laps + ' laps, 12 karts'), 3200);
}

function pauseGame() {
  if (G.state !== 'racing' && G.state !== 'countdown') return;
  G.state = 'paused';
  $('pause').classList.remove('hidden');
  audio.engine(0, false);
}
function resumeGame() {
  $('pause').classList.add('hidden');
  G.state = G.countdown > 0 ? 'countdown' : 'racing';
}
function toMenu() {
  $('pause').classList.add('hidden');
  $('results').classList.add('hidden');
  $('menu').classList.remove('hidden');
  G.state = 'menu';
  G.attract = true;
  audio.engine(0, false);
  audio.stopMusic();
  setupAttract();
}

function raceOrder() {
  if (G.mode === 'battle')
    return [...G.karts].sort((a, b) =>
      (b.pops - a.pops) || (b.balloons - a.balloons) || (b.total - a.total));
  // Finishers by time; the rest by distance still to run, converted
  // to an estimated time so the table always shows twelve results.
  return [...G.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.total - a.total;
  });
}
function estimatedTime(kart) {
  if (kart.finished) return kart.finishTime;
  const remaining = G.laps * G.trackLen - kart.total;
  return G.raceTime + remaining / 0.52;   // ~520 px/s average pace
}

function showResults() {
  if (G.resultsShown || G.state === 'menu') return;
  G.resultsShown = true;
  G.state = 'finished';
  audio.engine(0, false);
  const order = raceOrder();
  const playerPos = order.indexOf(G.player) + 1;

  if (G.mode === 'gp' && G.champ) {
    order.forEach((k, i) => {
      G.champ.points.set(k.name, (G.champ.points.get(k.name) || 0) + POINTS[i]);
      if (i === 0) G.champ.wins.set(k.name, (G.champ.wins.get(k.name) || 0) + 1);
    });
  }

  $('resultsBadge').textContent = G.mode === 'gp'
    ? 'ORCHARD CUP · RACE ' + (G.champ.race + 1) + ' OF 4 · ' + G.track.name.toUpperCase()
    : G.mode === 'battle' ? 'GEAR BATTLE · ' + G.track.name.toUpperCase()
    : G.mode === 'trial' ? 'TIME TRIAL · ' + G.track.name.toUpperCase()
    : 'SINGLE RACE · ' + G.track.name.toUpperCase();
  $('resultsTitle').textContent = G.mode === 'trial'
    ? '⏱ ' + fmtTime(G.player.finishTime)
    : playerPos === 1 ? '🏆 You win!'
    : playerPos <= 3 ? '🥉 Podium — ' + ordinal(playerPos) + '!'
    : 'Finished ' + ordinal(playerPos);

  const podium = $('podium');
  podium.innerHTML = '';
  const steps = [[1, 'step-2'], [0, 'step-1'], [2, 'step-3']];
  for (const [idx, cls] of steps) {
    const k = order[idx];
    if (!k) continue;
    const div = document.createElement('div');
    div.className = 'podium-step ' + cls;
    div.innerHTML = '<span class="who">' + ['🥇', '🥈', '🥉'][idx] + ' ' + k.name + '</span>' +
      '<span class="pts">' + (G.mode === 'battle'
        ? k.pops + ' pops · 🎈' + k.balloons
        : G.mode === 'gp' ? '+' + POINTS[idx] + ' pts'
        : fmtTime(estimatedTime(k))) + '</span>';
    podium.appendChild(div);
  }

  const table = $('resultsTable');
  table.innerHTML = '<tr><th>POS</th><th>RACER</th><th>' +
    (G.mode === 'battle' ? 'POPS' : 'TIME') + '</th><th>BEST LAP</th>' +
    (G.mode === 'gp' ? '<th>PTS</th><th>CUP TOTAL</th>' : '') + '</tr>';
  order.forEach((k, i) => {
    const tr = document.createElement('tr');
    if (k.isPlayer) tr.className = 'me';
    tr.innerHTML = '<td>' + (i + 1) + '</td>' +
      '<td><span class="dot" style="background:' + k.color + '"></span>' + k.name + '</td>' +
      '<td>' + (G.mode === 'battle' ? k.pops + ' pops · 🎈' + k.balloons
        : fmtTime(estimatedTime(k)) + (k.finished ? '' : ' (est)')) + '</td>' +
      '<td>' + fmtTime(isFinite(k.bestLap) ? k.bestLap : null) + '</td>' +
      (G.mode === 'gp'
        ? '<td>+' + POINTS[i] + '</td><td><b>' + (G.champ.points.get(k.name) || 0) + '</b></td>'
        : '');
    table.appendChild(tr);
  });

  const champBox = $('champBox');
  const nextBtn = $('nextBtn');
  if (G.mode === 'gp' && G.champ) {
    const table2 = [...G.champ.points.entries()].sort((a, b) => b[1] - a[1]);
    const leader = table2[0];
    if (G.champ.race >= 3) {
      champBox.innerHTML = '👑 <b>' + leader[0] + '</b> takes the Golden Wind-Up Key with <b>' +
        leader[1] + ' points</b>!' +
        (leader[0] === 'You' ? ' The orchard erupts — champion!' :
          ' You finished the cup ' + ordinal(table2.findIndex(([n]) => n === 'You') + 1) + '.');
      nextBtn.textContent = '🏆 New cup';
      audio.fanfare();
    } else {
      champBox.innerHTML = 'Cup standings: ' +
        table2.slice(0, 4).map(([n, p], i) => (i + 1) + '. <b>' + n + '</b> ' + p).join(' · ') +
        '<br>Next: <b>' + TRACKS[G.champ.race + 1].name + '</b> — ' + TRACKS[G.champ.race + 1].sub;
      nextBtn.textContent = 'Next race: ' + TRACKS[G.champ.race + 1].name + ' →';
    }
  } else if (G.mode === 'trial') {
    const ghost = loadGhost();
    champBox.innerHTML = ghost
      ? 'Your best on ' + G.track.name + ': <b>' + fmtTime(ghost.time) + '</b>. The ghost is saved for next time.'
      : 'First recorded run — your ghost is saved for next time.';
    nextBtn.textContent = 'Run it again →';
  } else {
    champBox.innerHTML = playerPos === 1
      ? 'The wind-up key is yours. Fancy the full Orchard Cup?'
      : 'Items favour the back of the pack — one crate can change everything.';
    nextBtn.textContent = G.mode === 'battle' ? 'Battle again →' : 'Race again →';
  }
  $('results').classList.remove('hidden');
}

// ------------------------------------------------------------- menus
function buildMenus() {
  const trackGrid = $('trackGrid');
  TRACKS.forEach((def, i) => {
    const btn = document.createElement('button');
    btn.className = 'track-card' + (i === G.trackIdx ? ' selected' : '');
    btn.innerHTML = '<canvas width="220" height="92"></canvas><strong>' + def.name + '</strong>' +
      '<small>' + def.sub + '</small><small class="meta">' + def.difficulty + '</small>';
    btn.onclick = () => {
      G.trackIdx = i;
      trackGrid.querySelectorAll('.track-card').forEach((el, j) =>
        el.classList.toggle('selected', j === i));
      if (G.mode !== 'gp') setupAttract();
    };
    trackGrid.appendChild(btn);
    // Mini circuit map drawn from the real spline.
    const keep = { track: G.track, samples: G.samples, len: G.trackLen };
    buildTrack(def, false);
    const g = btn.querySelector('canvas').getContext('2d');
    g.fillStyle = def.palette.ground; g.fillRect(0, 0, 220, 92);
    g.strokeStyle = def.palette.road; g.lineWidth = 9; g.lineJoin = 'round';
    g.beginPath();
    G.samples.forEach((p, j) => {
      const x = p.x / WORLD.w * 220, y = p.y / WORLD.h * 92;
      j ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.closePath(); g.stroke();
    g.strokeStyle = def.palette.curbB; g.lineWidth = 2; g.stroke();
    const s0 = G.samples[0];
    g.fillStyle = '#22252b';
    g.fillRect(s0.x / WORLD.w * 220 - 3, s0.y / WORLD.h * 92 - 3, 6, 6);
    G.track = keep.track; G.samples = keep.samples; G.trackLen = keep.len;
  });

  const kartGrid = $('kartGrid');
  KARTS.forEach((kart, i) => {
    const btn = document.createElement('button');
    btn.className = 'kart-card' + (i === G.kartIdx ? ' selected' : '');
    const stat = (label, v) =>
      '<div class="stat"><span>' + label + '</span><div class="bar">' +
      '<div class="fill" style="width:' + v * 10 + '%"></div></div></div>';
    btn.innerHTML = '<div class="swatch" style="background:' + kart.color + '"></div>' +
      '<strong>' + kart.name + '</strong><small>' + kart.blurb + '</small>' +
      stat('SPD', kart.speed) + stat('ACC', kart.accel) +
      stat('HND', kart.handling) + stat('WGT', kart.weight);
    btn.onclick = () => {
      G.kartIdx = i;
      kartGrid.querySelectorAll('.kart-card').forEach((el, j) =>
        el.classList.toggle('selected', j === i));
    };
    kartGrid.appendChild(btn);
  });

  $('modeGrid').querySelectorAll('.mode-card').forEach(card => {
    card.onclick = () => {
      G.mode = card.dataset.mode;
      $('modeGrid').querySelectorAll('.mode-card').forEach(el =>
        el.classList.toggle('selected', el === card));
      $('startBtn').textContent = G.mode === 'gp' ? '🏆 Start the Orchard Cup →'
        : G.mode === 'trial' ? '⏱ Start time trial →'
        : G.mode === 'battle' ? '🎈 Start gear battle →'
        : 'Wind up & race →';
    };
  });
  $('startBtn').onclick = () => startRace(true);
  $('resumeBtn').onclick = resumeGame;
  $('restartBtn').onclick = () => startRace(false);
  $('quitBtn').onclick = toMenu;
  $('menuBtn').onclick = toMenu;
  $('againBtn').onclick = () => startRace(G.mode === 'gp');
  $('nextBtn').onclick = () => {
    if (G.mode === 'gp' && G.champ) {
      if (G.champ.race >= 3) { startRace(true); return; }
      G.champ.race++;
      startRace(false);
    } else startRace(false);
  };
}

// Attract mode: rivals tour the circuit behind the menu.
function setupAttract() {
  G.mode = G.mode || 'gp';
  const keepMode = G.mode;
  G.mode = 'single';
  setupRace();
  G.mode = keepMode;
  G.attract = true;
  for (const k of G.karts) {
    const p = pointAt((k.gridPos / 12) * G.trackLen * 0.92, (k.gridPos % 2 ? 46 : -46));
    k.x = p.x; k.y = p.y; k.angle = p.angle; k.total = (k.gridPos / 12) * G.trackLen * 0.92;
    k.sRaw = undefined; locate(k);
  }
}

// ------------------------------------------------- screenshot staging
// ?shot=grid|race|items|results renders a deterministic, staged moment
// of real gameplay (same code paths as playing) for screenshots/.
function stageShot() {
  const shot = G.shot;
  if (!shot) return false;
  G.mode = shot === 'results' ? 'gp' : 'single';
  G.laps = 3; G.mirror = false;
  if (G.mode === 'gp') G.champ = { race: 1, points: new Map(), wins: new Map() };
  setupRace();
  G.attract = false;
  $('menu').classList.add('hidden');
  const place = (kart, frac, lat, speed) => {
    const p = pointAt(frac * G.trackLen, lat);
    kart.x = p.x; kart.y = p.y; kart.angle = p.angle;
    kart.vx = Math.cos(p.angle) * speed; kart.vy = Math.sin(p.angle) * speed;
    kart.total = frac * G.trackLen + G.trackLen;   // lap 2
    kart.lap = 2; kart.sRaw = undefined; locate(kart);
  };
  if (shot === 'grid') {
    G.state = 'countdown'; G.countdown = 2.4;
    G.cam.scale = 0.82;
    const s = pointAt(-120, 0);
    G.cam.x = s.x; G.cam.y = s.y;
    G.player.item = null;
  } else if (shot === 'race' || shot === 'items') {
    G.state = 'racing';
    G.raceTime = 64210;
    const base = shot === 'race' ? 0.30 : 0.585;
    G.karts.forEach((k, i) => {
      const back = (i - 2) * 0.016;
      place(k, base - back, [-52, 38, -8, 58, -64, 14, -34, 66, -58, 26, -18, 48][i], 560 - i * 9);
      k.gears = 3 + (i % 6);
      k.bestLap = 28400 + i * 640;
      k.lastLap = 29100 + i * 520;
    });
    // Player runs third, mid-drift, item in hand, boost lit.
    const me = G.karts[2];
    G.karts[2] = G.player; G.karts[7] = me;
    place(G.player, base, -8, 612);
    G.player.drifting = 1; G.player.driftCharge = 1.6;
    G.player.boost = 0.8; G.player.gears = 7;
    G.player.item = shot === 'race' ? 'acorn' : 'triple';
    G.player.itemCount = shot === 'race' ? 1 : 3;
    G.karts[0].shield = 5;
    G.karts[1].comet = 4; G.karts[1].boost = 2;
    if (shot === 'items') {
      // A seeker acorn mid-flight and a honey trap on the racing line.
      const target = G.karts[1];
      G.projectiles.push({
        x: G.player.x + Math.cos(G.player.angle) * 150,
        y: G.player.y + Math.sin(G.player.angle) * 150,
        vx: Math.cos(G.player.angle) * 700, vy: Math.sin(G.player.angle) * 700,
        owner: G.player, target, life: 5, spin: 2,
      });
      const trapP = pointAt((base + 0.035) * G.trackLen, 24);
      G.traps.push({ x: trapP.x, y: trapP.y, owner: G.karts[0], life: 20, r: 30 });
      G.karts[4].spin = 1.1;
      banner('🔔 Storm Bell!', 60);
    } else banner('Lap 2 / 3', 60);
    G.cam.x = G.player.x; G.cam.y = G.player.y; G.cam.scale = 1;
    for (let i = 0; i < 26; i++) burst(
      G.player.x - Math.cos(G.player.angle) * 30 + (Math.random() - 0.5) * 30,
      G.player.y - Math.sin(G.player.angle) * 30 + (Math.random() - 0.5) * 30,
      i % 2 ? '#57b6e8' : '#f4c95d', 1, 60);
    updatePositions();
  } else if (shot === 'results') {
    G.state = 'racing';
    G.raceTime = 96420;
    G.karts.forEach((k, i) => {
      place(k, 0.97 - i * 0.008, (i % 3 - 1) * 52, 480);
      k.finished = i < 5;
      k.finishTime = 91200 + i * 1730;
      k.bestLap = 28750 + i * 610;
      k.total = 3 * G.trackLen - i * 420; k.lap = 3;
    });
    G.player.finished = true;
    G.player.finishTime = 91200;
    G.player.bestLap = 28750;
    // Put the player on top of the order for the cover shot.
    G.karts.sort((a, b) => (b.isPlayer - a.isPlayer));
    G.karts.forEach((k, i) => {
      k.finishTime = 91200 + i * 1730;
      k.finished = i < 6;
      k.total = 3 * G.trackLen - i * 420;
      k.position = i + 1;
      k.gears = 8 - (i % 5);
    });
    G.player.item = 'tonic'; G.player.itemCount = 1;
    G.cam.x = G.player.x; G.cam.y = G.player.y;
    showResults();
  }
  return true;
}

// ------------------------------------------------------------- main loop
let accumulator = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (ts - G.lastTs) / 1000 || 0.016);
  G.lastTs = ts;

  if (G.state === 'countdown') {
    G.countdown -= dt;
    const step = Math.ceil(G.countdown);
    if (step !== G.countStep && step >= 0) {
      G.countStep = step;
      audio.countBeep(step === 0);
      if (step === 0) {
        G.state = 'racing';
        banner('GO! 🏁', 1.1);
        audio.startMusic();
        // Rocket start: throttle held through the lights.
        if (playerInput().throttle) {
          G.player.boost = 0.9;
          toast('🚀 Rocket start!', 1600);
        }
      }
    }
    // Karts rev on the grid.
    for (const k of G.karts) k.keySpin += dt * 9;
  } else if (!G.shot && (G.state === 'racing' || G.state === 'finished' || G.state === 'menu')) {
    accumulator += dt;
    const step = 1 / 60;
    let guard = 0;
    while (accumulator >= step && guard++ < 4) {
      tickRace(step);
      accumulator -= step;
    }
    if (guard >= 4) accumulator = 0;
  }

  drawWorld();
  if (G.state !== 'menu') drawHUD();
}

buildMenus();
if (!stageShot()) {
  setupAttract();
  G.state = 'menu';
}
requestAnimationFrame(frame);

// Small handle for automated play-testing (not used by the game itself).
window.__orchard = { G, startRace, useItem, tickRace, setupRace, TRACKS, KARTS, ITEMS };
