// Runs after `vite build`: lists every file of dist/ that the game needs offline into dist/precache.json
// and stamps a build id into dist/sw.js, so each deploy gets a fresh cache and the old one is deleted.
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';

const dist = new URL('../dist/', import.meta.url).pathname;
// folders left out of the offline download (none: every file in public/ is used by the game)
// v27: the big character folders are cached when a character is used (the service worker caches everything it fetches), not all at install time
const SKIP_DIRS = ['models/zayn/', 'models/police/', 'models/obsidian/', 'models/cotton/', 'models/world/train_lhb.glb', 'models/world/coach.glb', 'models/world/tile.glb', 'models/owner_originals/stage_original.glb', 'models/owner_originals/roadshow_stage.glb', 'models/owner_originals/lightning_low_poly.glb'];
// v135: the New City files are only needed when that map is played: they are saved in the second step (after the game has started), not at install time
const CITY_PARTS = ['models/newcity/', 'models/traffic/', 'models/extra/kb-', 'models/extra/skyline.glb', 'models/extra/walker-', 'models/extra/police-new.glb'];
SKIP_DIRS.push(...CITY_PARTS);
const SKIP_FILES = ['sw.js', 'precache.json'];

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(relative(dist, p).split(sep).join('/'));
  }
})(dist);

const list = files
  .filter((f) => !SKIP_FILES.includes(f) && !f.endsWith('.map') && !SKIP_DIRS.some((d) => f.startsWith(d)))
  .sort();
// v79: the hero folders left out above are saved right after the game has started, so every hero works offline
const rest = files.filter((f) => ['models/police/', 'models/obsidian/', 'models/cotton/', ...CITY_PARTS].some((d) => f.startsWith(d))).sort();
// the page itself first, so the app shell is cached even if the download is interrupted
list.unshift('./');
const hash = createHash('sha1');
for (const f of [...list, ...rest]) if (f !== './') hash.update(f).update(readFileSync(join(dist, f))); // v99: the file CONTENT counts, not only name and size (a v98 to v99 text change kept the same cache id)
const build = hash.digest('hex').slice(0, 10);

writeFileSync(join(dist, 'precache.json'), JSON.stringify({ core: list, rest }));
const swPath = join(dist, 'sw.js');
writeFileSync(swPath, readFileSync(swPath, 'utf8').replaceAll('__BUILD__', build));
const mb = list.reduce((n, f) => n + (f === './' ? 0 : statSync(join(dist, f)).size), 0) / 1048576;
console.log(`[precache] ${list.length} files, ${mb.toFixed(1)} MB, build ${build}`);
