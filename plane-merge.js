/* Coplanar planar face merging from STL triangles before OCCT sewing.
 * Runs strictly on coplanar triangle groups (float32 normal noise <= angTol,
 * vertex-to-plane deviation <= distTol) without crossing curved facets or
 * non-manifold edges. Pure JS, no external dependencies.
 */
(function (root) {
  'use strict';

  function detect(triangles, options = {}) {
    const skipSet = options.skipSet || null;
    const angTol = options.angTol === undefined ? 1e-4 : options.angTol;
    const distTol = options.distTol === undefined ? 1e-4 : options.distTol;
    const minTriangles = options.minTriangles === undefined ? 2 : options.minTriangles;

    const nTris = triangles.length;
    const vMap = new Map();
    const vertices = [];
    const triVids = new Array(nTris);
    const triNormals = new Array(nTris);
    const triArea = new Float64Array(nTris);

    for (let i = 0; i < nTris; i++) {
      if (skipSet && skipSet.has(i)) continue;
      const t = triangles[i];
      const ids = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const v = t[k];
        const key = Math.round(v[0] * 1e6) + ',' + Math.round(v[1] * 1e6) + ',' + Math.round(v[2] * 1e6);
        let vid = vMap.get(key);
        if (vid === undefined) {
          vid = vertices.length;
          vertices.push(v);
          vMap.set(key, vid);
        }
        ids[k] = vid;
      }
      if (ids[0] === ids[1] || ids[1] === ids[2] || ids[2] === ids[0]) continue;
      triVids[i] = ids;

      const e1x = t[1][0] - t[0][0], e1y = t[1][1] - t[0][1], e1z = t[1][2] - t[0][2];
      const e2x = t[2][0] - t[0][0], e2y = t[2][1] - t[0][1], e2z = t[2][2] - t[0][2];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-14) { triVids[i] = undefined; continue; }
      triNormals[i] = [nx / nl, ny / nl, nz / nl];
      triArea[i] = nl * 0.5;
    }

    // Build strict manifold adjacency (only edges shared by exactly 2 triangles)
    const edgeMap = new Map();
    const adj = Array.from({ length: nTris }, () => []);
    for (let i = 0; i < nTris; i++) {
      const tv = triVids[i];
      if (!tv) continue;
      for (let k = 0; k < 3; k++) {
        const a = tv[k], b = tv[(k + 1) % 3];
        const ek = a < b ? a + ',' + b : b + ',' + a;
        let arr = edgeMap.get(ek);
        if (!arr) { arr = []; edgeMap.set(ek, arr); }
        arr.push(i);
      }
    }
    for (const arr of edgeMap.values()) {
      if (arr.length !== 2) continue;
      adj[arr[0]].push(arr[1]);
      adj[arr[1]].push(arr[0]);
    }

    const cosTol = Math.cos(angTol);
    const vis = new Uint8Array(nTris);
    const groups = [];

    for (let i = 0; i < nTris; i++) {
      if (vis[i] || !triVids[i]) continue;
      const comp = [i];
      vis[i] = 1;
      const refN = triNormals[i];
      const refP = vertices[triVids[i][0]];
      const refD = refN[0] * refP[0] + refN[1] * refP[1] + refN[2] * refP[2];

      let h = 0;
      while (h < comp.length) {
        const u = comp[h++];
        const nbs = adj[u];
        for (let j = 0; j < nbs.length; j++) {
          const nb = nbs[j];
          if (vis[nb]) continue;
          const n2 = triNormals[nb];
          if (refN[0] * n2[0] + refN[1] * n2[1] + refN[2] * n2[2] < cosTol) continue;
          const nbVids = triVids[nb];
          let ok = true;
          for (let k = 0; k < 3; k++) {
            const v = vertices[nbVids[k]];
            if (Math.abs(refN[0] * v[0] + refN[1] * v[1] + refN[2] * v[2] - refD) > distTol) {
              ok = false;
              break;
            }
          }
          if (ok) {
            vis[nb] = 1;
            comp.push(nb);
          }
        }
      }
      if (comp.length < minTriangles) continue;

      // Area-weighted normal and vertex centroid for best-fit plane
      let nx = 0, ny = 0, nz = 0;
      let cx = 0, cy = 0, cz = 0;
      const vset = new Set();
      for (let c = 0; c < comp.length; c++) {
        const tid = comp[c];
        const a = triArea[tid];
        const n = triNormals[tid];
        nx += n[0] * a; ny += n[1] * a; nz += n[2] * a;
        const tv = triVids[tid];
        vset.add(tv[0]); vset.add(tv[1]); vset.add(tv[2]);
      }
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-14) continue;
      nx /= nl; ny /= nl; nz /= nl;

      for (const vid of vset) {
        const v = vertices[vid];
        cx += v[0]; cy += v[1]; cz += v[2];
      }
      cx /= vset.size; cy /= vset.size; cz /= vset.size;

      // Verify all vertices and triangle normals against the fitted plane
      let maxErr = 0;
      let normalsOk = true;
      for (const vid of vset) {
        const v = vertices[vid];
        const err = Math.abs((v[0] - cx) * nx + (v[1] - cy) * ny + (v[2] - cz) * nz);
        if (err > maxErr) maxErr = err;
      }
      if (maxErr > distTol) continue;
      for (let c = 0; c < comp.length; c++) {
        const n = triNormals[comp[c]];
        if (nx * n[0] + ny * n[1] + nz * n[2] < cosTol) { normalsOk = false; break; }
      }
      if (!normalsOk) continue;

      // Extract directed boundary loops (require strictly manifold boundary without pinch vertices)
      const dirEdges = new Map();
      for (let c = 0; c < comp.length; c++) {
        const tv = triVids[comp[c]];
        for (let k = 0; k < 3; k++) {
          const a = tv[k], b = tv[(k + 1) % 3];
          const rev = b + ',' + a;
          if (dirEdges.has(rev)) dirEdges.delete(rev);
          else dirEdges.set(a + ',' + b, [a, b]);
        }
      }
      const outMap = new Map();
      let manifold = true;
      for (const [a, b] of dirEdges.values()) {
        if (outMap.has(a)) { manifold = false; break; }
        outMap.set(a, b);
      }
      if (!manifold || outMap.size < 3) continue;

      const loops = [];
      const used = new Set();
      for (const start of outMap.keys()) {
        if (used.has(start)) continue;
        const loop = [];
        let cur = start;
        while (!used.has(cur)) {
          used.add(cur);
          loop.push(cur);
          cur = outMap.get(cur);
          if (cur === undefined) { manifold = false; break; }
        }
        if (!manifold || cur !== start || loop.length < 3) { manifold = false; break; }
        loops.push(loop);
      }
      if (!manifold || loops.length === 0) continue;

      groups.push({
        triIds: comp,
        origin: [cx, cy, cz],
        normal: [nx, ny, nz],
        maxErr,
        loops
      });
    }

    return { vertices, groups };
  }

  function buildPlanarFace(oc, group, vertices, sft, local) {
    const { origin, normal, loops, maxErr } = group;
    const ref = Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const ux = normal[1] * ref[2] - normal[2] * ref[1];
    const uy = normal[2] * ref[0] - normal[0] * ref[2];
    const uz = normal[0] * ref[1] - normal[1] * ref[0];
    const ul = Math.hypot(ux, uy, uz);
    const u = [ux / ul, uy / ul, uz / ul];
    const v = [
      normal[1] * u[2] - normal[2] * u[1],
      normal[2] * u[0] - normal[0] * u[2],
      normal[0] * u[1] - normal[1] * u[0]
    ];

    const proj = loops.map((vids) => {
      const pts2 = vids.map((id) => {
        const p = vertices[id];
        const dx = p[0] - origin[0], dy = p[1] - origin[1], dz = p[2] - origin[2];
        return [dx * u[0] + dy * u[1] + dz * u[2], dx * v[0] + dy * v[1] + dz * v[2]];
      });
      let area = 0;
      for (let i = 0; i < pts2.length; i++) {
        const a = pts2[i], b = pts2[(i + 1) % pts2.length];
        area += a[0] * b[1] - b[0] * a[1];
      }
      return { vids, area: area * 0.5 };
    });
    proj.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
    if (Math.abs(proj[0].area) < 1e-12) throw new Error('Degenerate planar outer loop');

    const pln = local(new oc.gp_Pln_3(
      local(new oc.gp_Pnt_3(...origin)),
      local(new oc.gp_Dir_4(...normal))
    ));

    const makeWire = (vids) => {
      const wm = local(new oc.BRepBuilderAPI_MakeWire_1());
      const n = vids.length;
      for (let i = 0; i < n; i++) {
        const pa = vertices[vids[i]];
        const pb = vertices[vids[(i + 1) % n]];
        if (Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]) < 1e-12) continue;
        const em = local(new oc.BRepBuilderAPI_MakeEdge_3(
          local(new oc.gp_Pnt_3(...pa)),
          local(new oc.gp_Pnt_3(...pb))
        ));
        if (!em.IsDone()) throw new Error('Failed planar boundary edge');
        wm.Add_1(local(em.Edge()));
      }
      if (!wm.IsDone()) throw new Error('Failed planar boundary wire');
      return local(wm.Wire());
    };

    const outerVids = proj[0].area >= 0 ? proj[0].vids : proj[0].vids.slice().reverse();
    const fm = local(new oc.BRepBuilderAPI_MakeFace_16(pln, makeWire(outerVids), true));
    for (let i = 1; i < proj.length; i++) {
      if (Math.abs(proj[i].area) < 1e-12) throw new Error('Degenerate planar hole loop');
      const holeVids = proj[i].area <= 0 ? proj[i].vids : proj[i].vids.slice().reverse();
      fm.Add(makeWire(holeVids));
    }
    if (!fm.IsDone()) throw new Error('Failed planar MakeFace');
    const face = local(fm.Face());
    if (maxErr > 1e-7) {
      const ftol = Math.max(1e-5, maxErr * 2);
      sft.LimitTolerance(face, ftol, ftol, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
    }
    return face;
  }

  const api = { detect, buildPlanarFace };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PlaneMerge = api;
})(typeof self === 'object' ? self : globalThis);
