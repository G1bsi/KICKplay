/* render/worldlod.js — світ для слабких відеокарт: великі сітки ріжемо на клітинки, а в кожній клітинці шматки складаємо від більших до менших.
   Тоді «що далі, то простіше» — це просто коротший відрізок індексів: дрібниці, меншої за кілька пікселів, не малюємо. Без нових вершин і без стрибків моделей. */
const T3 = window.THREE, { floor, max, min, hypot } = Math;

// keep(середина x, y, z, розміри x, y, z) → у скільки разів важливішим вважати шматок за його розмір (таблички біля дороги мають лишатись, коли решту дрібниць прибрано); −1 — не малювати
export function* splitWorld(meshes, cell = 110, keep = null) {   // шматками: yield після кожної сітки
  const out = [];
  for (const m of meshes) {
    yield; const g = m.geometry, I = g.index.array, P = g.attributes.position.array, nv = g.attributes.position.count, par = new Int32Array(nv).map((_, i) => i), find = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    if (m.name === 'land' || g.boundingSphere.radius > 1400) { out.push(m); continue; }   // далекі пагорби — цілими
    for (let i = 0; i < I.length; i += 3) { const a = find(I[i]), b = find(I[i + 1]); if (a !== b) par[b] = a; const c = find(I[i + 2]), d = find(I[i]); if (c !== d) par[c] = d; }
    const id = new Int32Array(nv).fill(-1), box = []; let n = 0;   // шматки: межі й трикутники
    for (let v = 0; v < nv; v++) { const r = find(v); let k = id[r]; if (k < 0) { k = id[r] = n++; box.push(1e9, 1e9, 1e9, -1e9, -1e9, -1e9); } const o = k * 6; for (let c = 0; c < 3; c++) { const q = P[v * 3 + c]; if (q < box[o + c]) box[o + c] = q; if (q > box[o + 3 + c]) box[o + 3 + c] = q; } }
    const tri = Array.from({ length: n }, () => []); for (let i = 0; i < I.length; i += 3) tri[id[find(I[i])]].push(i);
    const cells = new Map(); for (let k = 0; k < n; k++) { if (!tri[k].length) continue; const o = k * 6, key = floor((box[o] + box[o + 3]) / 2 / cell) + ',' + floor((box[o + 2] + box[o + 5]) / 2 / cell), s = hypot(box[o + 3] - box[o], box[o + 4] - box[o + 1], box[o + 5] - box[o + 2]) * (keep ? keep((box[o] + box[o + 3]) / 2, (box[o + 1] + box[o + 4]) / 2, (box[o + 2] + box[o + 5]) / 2, box[o + 3] - box[o], box[o + 4] - box[o + 1], box[o + 5] - box[o + 2]) : 1); (cells.get(key) || cells.set(key, []).get(key)).push([s, k]); }
    for (const list of cells.values()) {
      list.sort((a, b) => b[0] - a[0]); let t = 0; for (const c of list) t += tri[c[1]].length; const ix = new Uint32Array(t * 3), size = new Float32Array(list.length), upto = new Uint32Array(list.length), B = new T3.Box3(); let w = 0;
      list.forEach(([s, k], j) => { for (const i of tri[k]) { ix[w++] = I[i]; ix[w++] = I[i + 1]; ix[w++] = I[i + 2]; } size[j] = s; upto[j] = w; const o = k * 6; B.min.set(min(B.min.x, box[o]), min(B.min.y, box[o + 1]), min(B.min.z, box[o + 2])); B.max.set(max(B.max.x, box[o + 3]), max(B.max.y, box[o + 4]), max(B.max.z, box[o + 5])); });
      const q = new T3.BufferGeometry(); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setIndex(new T3.BufferAttribute(ix, 1)); q.boundingBox = B; q.boundingSphere = B.getBoundingSphere(new T3.Sphere()); out.push({ name: m.name, kind: m.kind, geometry: q, lod: { size, upto, soft: m.kind === 'foliage' ? 0.35 : m.kind === 'fence' || m.kind === 'led' ? 0 : 1 } });
    }
  }
  return out;
}

// px — який найменший шматок ще малюємо: частка відстані (0.004 ≈ 4 пікселі на телефоні)
export function lodWorld(group, cam, px, crowdFar = 260) {
  const p = cam.position; for (const o of group.children) { const g = o.geometry, s = g.boundingSphere, L = o.userData.lod; if (o.userData.kind === 'crowd') { o.visible = hypot(s.center.x - p.x, s.center.z - p.z) - s.radius < crowdFar; continue; } if (!L) continue;
    const b = g.boundingBox, d = hypot(max(b.min.x - p.x, 0, p.x - b.max.x), max(b.min.y - p.y, 0, p.y - b.max.y), max(b.min.z - p.z, 0, p.z - b.max.z)), lim = d * px * L.soft; let a = 0, e = L.size.length; while (a < e) { const m = (a + e) >> 1; if (L.size[m] >= lim) a = m + 1; else e = m; } o.visible = a > 0; if (a) g.setDrawRange(0, L.upto[a - 1]); }
}
