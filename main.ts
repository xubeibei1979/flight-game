// Aurora Ridge — Ring Run hand-in (Node 22, standard library only).
// Copies game/ and screenshots/ beside this file into the output directory
// (/output in the grader, MAKEFUN_OUTPUT_DIR locally) and writes
// dossier.json with the vendored make.fun library, under the scorer's caps:
// at most 4 screenshots of 256 KiB, dossier text at most 160 KiB.
// If the checkout carries no screenshot images (a text-only push can drop
// the JPEG binaries), the same renders embedded in screenshots-data.ts are
// decoded into the output instead, byte for byte.
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, type DossierCaps } from './vendor/makefun-game.ts';
import { SCREENSHOTS } from './screenshots-data.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}
const handedIn = readdirSync(join(out, 'screenshots')).filter((name) => !name.startsWith('.'));
if (handedIn.length === 0) {
  for (const [name, base64] of SCREENSHOTS) {
    writeFileSync(join(out, 'screenshots', name), Buffer.from(base64, 'base64'));
  }
}

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
console.log('Aurora Ridge dossier written to', join(out, 'dossier.json'));
