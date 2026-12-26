/* Спільне для інструментів «Шариків 3»: завантажити карту й код гри в node. */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'marbles3');
const G = {}; const run = f => new Function('window', fs.readFileSync(path.join(DIR, f), 'utf8'))(G);
export function core() { if (!G.MB2Core) { run('mb2-core.js'); run('mb3-geo.js'); run('mb3-specs.js'); run('mb3-map.js'); } return G; }
export function raw(id) { const b = fs.readFileSync(path.join(DIR, 'maps', id + '.pack.bin')); return core().MB3Map.unpack(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
export async function loadAll(id) { const g = core(), map = g.MB2Core.loadMap(raw(id)); return { g, map, build: () => g.MB3Geo.build(map, g.MB3Specs[id]) }; }
