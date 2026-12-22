// Clockwork Orchard Grand Prix — entry program for make.fun (program/v1).
//
// The game itself is static files under game/ (no build step, no
// network, no libraries): a twelve-kart wind-up racer with four
// circuits (Orchard Loop, Frosted Greenhouse, Cider Mill Canyon,
// Moonlit Conservatory), an Orchard Cup championship across all four,
// single races, time trials against a saved ghost, and a balloon
// Gear Battle. It has drift mini-turbo with two charge stages,
// slipstream boosts, brass-gear pickups, boost pads, mud, eight
// position-weighted items (Turbo Tonic, Bubble Shield, Seeker Acorn,
// Triple Acorns, Honey Puddle, Magnet Sprocket, Comet Charm, Storm
// Bell), rubber-banded rivals with personalities, a live standings
// tower and minimap, and original WebAudio music and engine sound.
//
// This program hands the game in: it copies game/ and screenshots/
// into the output directory and writes dossier.json with the kit's
// buildDossier, so the judge reads the same contact sheet and source
// outline that were play-tested locally.
// Run with Node 22+:  node main.ts
// Outside the grader:  MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it:             node serve.ts   then open http://localhost:8080

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// The grader's /output starts empty and is not ours to recreate:
// only ever write inside it, never remove it.
mkdirSync(outDir, { recursive: true });
cpSync(join(here, 'game'), join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(outDir, 'screenshots'), { recursive: true });
}

const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);
console.log('clockwork-orchard-grand-prix: wrote game/, screenshots/ and dossier.json ('
  + dossier.length + ' bytes) to ' + outDir);
