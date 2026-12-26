/* tools/br3_pack.mjs — майстер-моделі художників → файли гри (SPEC 11.4):
     public/br3/data/  soldier.bin soldier-lite.bin · hands.bin hands-lite.bin · guns.bin guns-lite.bin · clips.bin
     public/br3/tex/   soldier.webp soldier-lite.webp · fp.webp fp-lite.webp
   node tools/br3_pack.mjs [soldier] [guns] [hands] [tex] [clips] [--art тека]      без назв — усе, що є
   Джерела (art/…): soldier/soldier.glb · hands/*.npz · rifle/rifle_*.npz, rifle.glb. Чого ще нема — робить просту підставну модель на тому самому скелеті, тож гра працює завжди, а готову модель треба лише перепакувати.
   Осі: Blender (x, y, z) → гра (−x, z, y);  GLB (x, y, z) → гра (−x, y, −z). */
import fs from 'fs'; import path from 'path'; import zlib from 'zlib'; import { fileURLToPath } from 'url';
import { Geo, writeG } from './br3_meshkit.mjs'; import { npz } from './br3_npz.mjs';
import { soldierStandin } from './br3_pack_soldier.mjs'; import { packGuns } from './br3_pack_guns.mjs'; import { packHands, packFp } from './br3_pack_hands.mjs'; import { spawnSync } from 'child_process';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), A = process.argv.slice(2), oi = A.indexOf('--art'), ART = oi >= 0 ? A[oi + 1] : 'C:/Users/G1BS/AppData/Local/Temp/claude/d37e7109c095691d/17d8350d-e154-4443-825e-a910d229690a/scratchpad/br3/art', want = A.filter((x, i) => !x.startsWith('--') && A[i - 1] !== '--art'), on = k => !want.length || want.includes(k);
const DATA = path.join(ROOT, 'public/br3/data'), TEX = path.join(ROOT, 'public/br3/tex'); fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(TEX, { recursive: true });
const kb = b => (b.length / 1024).toFixed(0) + ' КБ, gzip ' + (zlib.gzipSync(b, { level: 9 }).length / 1024).toFixed(0) + ' КБ', tri = m => Object.entries(m).map(([k, g]) => k + ' ' + g.I.length / 3).join(' · ');
const save = (f, meshes, extra) => { const b = writeG(path.join(DATA, f), meshes, extra); console.log(f.padEnd(18), kb(b), '|', tri(meshes)); };
// готового бійця пише сам художник (tools/br3_soldier_pack.py): підставного поверх нього не кладемо
const final = (() => { try { const b = fs.readFileSync(path.join(DATA, 'soldier.bin')), j = JSON.parse(b.toString('utf8', 8, 8 + b.readUInt32LE(4))); return !j.standin; } catch { return false; } })();
if (on('soldier') && final) console.log('soldier.bin — готова модель художника, не чіпаю'); else if (on('soldier')) { const s = await soldierStandin({ ART, npz }); save('soldier.bin', { L0: s.L0, L1: s.L1, L2: s.L2 }, s.extra); save('soldier-lite.bin', { L0: s.L1, L1: s.L2, L2: s.L3 }, s.extra); }
if (on('hands')) packHands({ ART, npz, save });
let fp = null; if (on('fp') || on('guns')) fp = packFp({ ART, npz, save });
if (on('guns')) await packGuns({ ART, npz, save, fp });
if (on('tex')) { const r = spawnSync('python', [path.join(ROOT, 'tools/br3_pack_hands.py'), 'tex', ART, TEX], { encoding: 'utf8' }); console.log((r.stdout || '').trim(), (r.stderr || '').trim().split('\n').pop()); }
