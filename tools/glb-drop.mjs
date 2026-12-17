// Викидає з GLB вузли (з мешами) за назвою й стискає буфер:  node tools/glb-drop.mjs файл.glb K_L_Broads …
import fs from 'fs';
const [f, ...names] = process.argv.slice(2), b = fs.readFileSync(f), jl = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + jl)), bin = b.subarray(28 + jl);
const drop = new Set(g.nodes.map((n, i) => names.includes(n.name) ? i : -1).filter(i => i >= 0)); if (!drop.size) { console.log('немає таких вузлів'); process.exit(0); }
const nm = new Map(), nodes = []; g.nodes.forEach((n, i) => { if (!drop.has(i)) { nm.set(i, nodes.length); nodes.push(n); } });
g.scenes.forEach(s => s.nodes = s.nodes.filter(i => !drop.has(i)).map(i => nm.get(i))); nodes.forEach(n => { if (n.children) n.children = n.children.filter(i => !drop.has(i)).map(i => nm.get(i)); }); g.nodes = nodes;
const mm = new Map(), meshes = []; nodes.forEach(n => { if (n.mesh != null) { if (!mm.has(n.mesh)) { mm.set(n.mesh, meshes.length); meshes.push(g.meshes[n.mesh]); } n.mesh = mm.get(n.mesh); } }); g.meshes = meshes;
const am = new Map(), acc = [], bv = [], out = []; let off = 0; const bm = new Map();
const A = i => { if (!am.has(i)) { const a = g.accessors[i]; if (!bm.has(a.bufferView)) { const v = g.bufferViews[a.bufferView], d = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), p = (4 - d.length % 4) % 4; bm.set(a.bufferView, bv.length); bv.push({ ...v, byteOffset: off }); out.push(d, Buffer.alloc(p)); off += d.length + p; } am.set(i, acc.length); acc.push({ ...a, bufferView: bm.get(a.bufferView) }); } return am.get(i); };
for (const m of meshes) for (const p of m.primitives) { for (const k in p.attributes) p.attributes[k] = A(p.attributes[k]); if (p.indices != null) p.indices = A(p.indices); }
if (g.images && g.images.some(i => i.bufferView != null)) throw new Error('GLB із вбудованими картинками — не підтримується');
g.accessors = acc; g.bufferViews = bv; g.buffers = [{ byteLength: off }];
let j = Buffer.from(JSON.stringify(g)); j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]); const h = Buffer.alloc(20), h2 = Buffer.alloc(8), B = Buffer.concat(out);
h.writeUInt32LE(0x46546C67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + B.length, 8); h.writeUInt32LE(j.length, 12); h.writeUInt32LE(0x4E4F534A, 16); h2.writeUInt32LE(B.length, 0); h2.writeUInt32LE(0x004E4942, 4);
fs.writeFileSync(f, Buffer.concat([h, j, h2, B])); console.log(f, b.length, '→', 28 + j.length + B.length);
