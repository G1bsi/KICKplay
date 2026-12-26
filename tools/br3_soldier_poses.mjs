/* tools/br3_soldier_poses.mjs — пози з render/rig.js (ті самі, що в грі) для знімків у Blender: blender/br3_anim.py читає цей файл і ставить у них низьку модель бійця.
   node tools/br3_soldier_poses.mjs вихід.json jog:12 aim:1 sprint:8:3 …      рух:кадрів[:зброя 0…6];  «рух@0.35» — одна мить (частка тривалості);  падіння: dead_<номер>:12 */
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
import { SHOW, row } from '../public/br3/render/shows.js'; import { readClips } from '../public/br3/render/clips.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), [out, ...L] = process.argv.slice(2); let rigf = ROOT + '/public/br3/render/rig.js'; if (process.env.RIG) { fs.writeFileSync(out + '.rig.mjs', fs.readFileSync(process.env.RIG, 'utf8').replace(/from '\.\//g, `from 'file:///${ROOT.replace(/\\/g, '/')}/public/br3/render/`)); rigf = out + '.rig.mjs'; }      // RIG=файл — пробна копія rig.js
const { createRig } = await import('file:///' + path.resolve(rigf).replace(/\\/g, '/')); let clips = null; try { const b = fs.readFileSync(ROOT + '/public/br3/data/clips.bin'); clips = readClips(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); } catch {}
const R = {}, BS = 8;
for (const e of L) {
  const [nm, cnt, gun] = e.split(':'), [name, at] = nm.split('@'); let S; if (name.startsWith('dead')) { const k = +name.split('_')[1] || 0; S = { dur: 2.2, pre: .6, f: t => row({ dead: t < 0 ? -1 : t, look: 4 * (k * 37 + 1) }) }; } else S = SHOW[name] && SHOW[name](); if (!S) { console.error('нема руху', name); continue; }
  const rig = createRig({ clips }), b = new Float32Array(25 * BS), dt = 1 / 60, n = at != null ? 1 : +(cnt || 12), T = Array.from({ length: n }, (_, k) => at != null ? S.dur * +at : k * S.dur / n); let k = 0; const fr = [];
  for (let t = -S.pre; k < n && t < S.dur + 1; t += dt) { const r = S.f(t); if (gun != null) r[12] = +gun; rig.pose(0, r, 0, dt, false, b, 0); while (k < n && t >= T[k] - dt * .5) { fr.push({ t: +t.toFixed(4), row: [...r].map(v => +v.toFixed(5)), bones: [...b].map(v => +v.toFixed(6)) }); k++; } }
  R[e] = { dur: S.dur, frames: fr, box: S.box || null };
}
fs.writeFileSync(out, JSON.stringify(R)); console.log(Object.entries(R).map(([k, v]) => k + ' ' + v.frames.length).join(' · '));
