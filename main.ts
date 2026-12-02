// Ember Circuit — make.fun entry program (Node 22, standard library only).
// Hands the game in: copies game/ and screenshots/ from beside this file to
// /output (or MAKEFUN_OUTPUT_DIR outside the grader) and writes
// /output/dossier.json with buildDossier from vendor/makefun-game.ts.
// It never deletes /output itself — it only writes files into it — because
// the grader's /output is a bind mount. Two runs write identical bytes.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Clear stale files from a previous run without ever removing /output itself.
import { readdirSync, rmSync } from 'node:fs';
mkdirSync(out, { recursive: true });
for (const entry of readdirSync(out, { withFileTypes: true })) {
  rmSync(join(out, entry.name), { recursive: true, force: true });
}

cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps: text_max_bytes shapes the dossier text; the others
// refuse an entry the scorer would refuse (more than 4 screenshots or one
// over 256 KiB; more than 993 files in game/ or 48 MiB of game files in all,
// or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`ember-circuit: wrote ${out}/dossier.json`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  console.error(refusalSummary(out, caps));
  process.exitCode = 1;
}

// A short human-readable summary of what buildDossier refused, built from
// the output tree itself: counts, sizes and the offending paths.
import { lstatSync } from 'node:fs';

function refusalSummary(dir: string, caps: DossierCaps): string {
  const lines: string[] = [];
  try {
    const gameDir = join(dir, 'game');
    let files = 0;
    let bytes = 0;
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.isFile()) {
          files++;
          try { bytes += lstatSync(p).size; } catch { /* gone mid-walk */ }
        }
      }
    };
    walk(gameDir);
    lines.push(`  game/: ${files} files, ${bytes} bytes (caps: ${caps.game_max_files} files, ${caps.game_max_bytes} bytes)`);
    const shots = readdirSync(join(dir, 'screenshots'), { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name);
    lines.push(`  screenshots/: ${shots.length} files: ${shots.join(', ')}`);
  } catch (e) {
    lines.push(`  (could not summarise the output tree: ${(e as Error).message})`);
  }
  return lines.join('\n');
}
