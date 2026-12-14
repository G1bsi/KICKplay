// Вирізає з GLB окремі вузли (з усіма нащадками) у новий маленький GLB: лише геометрія + назви матеріалів, без текстур.
// Для реквізиту L_* цього досить — brcore.js підставляє власний матеріал за назвою класу (BR_wood, BR_metal…).
//   node tools/glb-extract.mjs <вхід.glb> <вихід.glb> K_L_crate K_L_barrel
import fs from 'node:fs';
const [, , inFile, outFile, ...names] = process.argv;
if (!inFile || !outFile || !names.length) { console.error('node tools/glb-extract.mjs in.glb out.glb K_name…'); process.exit(1); }
const buf = fs.readFileSync(inFile);
const jl = buf.readUInt32LE(12), J = JSON.parse(buf.slice(20, 20 + jl).toString());
const BIN = buf.slice(20 + jl + 8);
const out = { asset: { version: '2.0', generator: 'KICKplay glb-extract' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
const chunks = []; let len = 0;
const accMap = new Map(), matMap = new Map(), meshMap = new Map();
function copyAcc(i) {
  if (accMap.has(i)) return accMap.get(i);
  const a = J.accessors[i], bv = J.bufferViews[a.bufferView];
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], cs = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType];
  const el = n * cs, stride = bv.byteStride || el, start = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const data = Buffer.alloc(a.count * el);
  for (let k = 0; k < a.count; k++) BIN.copy(data, k * el, start + k * stride, start + k * stride + el);   // без проміжків (stride)
  const pad = (4 - (len % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); len += pad; }
  out.bufferViews.push({ buffer: 0, byteOffset: len, byteLength: data.length, ...(bv.target ? { target: bv.target } : {}) });
  chunks.push(data); len += data.length;
  const na = { ...a, bufferView: out.bufferViews.length - 1 }; delete na.byteOffset; delete na.sparse;
  out.accessors.push(na); accMap.set(i, out.accessors.length - 1);
  return out.accessors.length - 1;
}
function copyMat(i) {
  if (matMap.has(i)) return matMap.get(i);
  const m = J.materials[i], pbr = m.pbrMetallicRoughness || {};
  out.materials.push({ name: m.name, doubleSided: !!m.doubleSided, pbrMetallicRoughness: { baseColorFactor: pbr.baseColorFactor || [1, 1, 1, 1], metallicFactor: pbr.metallicFactor ?? 0, roughnessFactor: pbr.roughnessFactor ?? 1 } });
  matMap.set(i, out.materials.length - 1); return out.materials.length - 1;
}
function copyMesh(i) {
  if (meshMap.has(i)) return meshMap.get(i);
  const m = J.meshes[i];
  out.meshes.push({ name: m.name, primitives: m.primitives.map(p => {
    const attributes = {}; for (const k in p.attributes) attributes[k] = copyAcc(p.attributes[k]);
    return { attributes, ...(p.indices != null ? { indices: copyAcc(p.indices) } : {}), ...(p.material != null ? { material: copyMat(p.material) } : {}), ...(p.mode != null ? { mode: p.mode } : {}) };
  }) });
  meshMap.set(i, out.meshes.length - 1); return out.meshes.length - 1;
}
function copyNode(i) {
  const n = J.nodes[i], o = { name: n.name };
  for (const k of ['translation', 'rotation', 'scale', 'matrix']) if (n[k]) o[k] = n[k];
  if (n.mesh != null) o.mesh = copyMesh(n.mesh);
  out.nodes.push(o); const id = out.nodes.length - 1;
  if (n.children) o.children = n.children.map(copyNode);
  return id;
}
for (const name of names) {
  const i = J.nodes.findIndex(n => n.name === name);
  if (i < 0) { console.error('немає вузла', name); process.exit(1); }
  out.scenes[0].nodes.push(copyNode(i));
}
const bin = Buffer.concat(chunks); const binPad = Buffer.alloc((4 - (bin.length % 4)) % 4);
out.buffers[0].byteLength = bin.length + binPad.length;
let js = Buffer.from(JSON.stringify(out)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
const total = 12 + 8 + js.length + 8 + bin.length + binPad.length;
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length + binPad.length, 0); bh.writeUInt32LE(0x004E4942, 4);
fs.writeFileSync(outFile, Buffer.concat([head, jh, js, bh, bin, binPad]));
console.log('OK', outFile, total, 'байт;', names.join(', '));
