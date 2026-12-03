/* Recover large cylindrical faces from STL triangle meshes (Phase B, opt-in flag). */
(function (root) {
  'use strict';

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
  const norm = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
  };

  function orthoBasis(axis) {
    const a = norm(axis);
    const helper = Math.abs(a[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
    const u = norm(cross(a, helper));
    const v = norm(cross(a, u));
    return { a, u, v };
  }

  function eigenSymmetric3x3(mat) {
    const A = [mat[0].slice(), mat[1].slice(), mat[2].slice()];
    const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let iter = 0; iter < 40; iter++) {
      let p = 0, q = 1, maxVal = Math.abs(A[0][1]);
      if (Math.abs(A[0][2]) > maxVal) { p = 0; q = 2; maxVal = Math.abs(A[0][2]); }
      if (Math.abs(A[1][2]) > maxVal) { p = 1; q = 2; maxVal = Math.abs(A[1][2]); }
      if (maxVal < 1e-14) break;
      const app = A[p][p], aqq = A[q][q], apq = A[p][q];
      const phi = 0.5 * Math.atan2(2 * apq, aqq - app);
      const c = Math.cos(phi), s = Math.sin(phi);
      for (let i = 0; i < 3; i++) {
        if (i !== p && i !== q) {
          const aip = A[i][p], aiq = A[i][q];
          A[i][p] = A[p][i] = c * aip - s * aiq;
          A[i][q] = A[q][i] = s * aip + c * aiq;
        }
      }
      A[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq;
      A[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq;
      A[p][q] = A[q][p] = 0;
      for (let i = 0; i < 3; i++) {
        const vip = V[i][p], viq = V[i][q];
        V[i][p] = c * vip - s * viq;
        V[i][q] = s * vip + c * viq;
      }
    }
    const pairs = [0, 1, 2].map((k) => ({ val: A[k][k], vec: norm([V[0][k], V[1][k], V[2][k]]) }));
    pairs.sort((a, b) => a.val - b.val);
    return pairs;
  }

  function fitCircle2D(pts2D) {
    let mx = 0, my = 0;
    for (const p of pts2D) { mx += p[0]; my += p[1]; }
    mx /= pts2D.length; my /= pts2D.length;
    let sxx = 0, sxy = 0, syy = 0, sxq = 0, syq = 0;
    for (const p of pts2D) {
      const x = p[0] - mx, y = p[1] - my, q = x * x + y * y;
      sxx += x * x; sxy += x * y; syy += y * y; sxq += x * q; syq += y * q;
    }
    const det = sxx * syy - sxy * sxy;
    if (Math.abs(det) < 1e-14 * (sxx * syy + 1e-30)) return null;
    const cx = mx + (sxq * syy - syq * sxy) / (2 * det);
    const cy = my + (syq * sxx - sxq * sxy) / (2 * det);
    const radii = pts2D.map((p) => Math.hypot(p[0] - cx, p[1] - cy));
    const radius = radii.reduce((s, r) => s + r, 0) / radii.length;
    let maxErr = 0, sumSq = 0;
    for (const r of radii) {
      const e = Math.abs(r - radius);
      if (e > maxErr) maxErr = e;
      sumSq += e * e;
    }
    return { cx, cy, radius, maxErr, rms: Math.sqrt(sumSq / radii.length) };
  }

  function evalAxisFit(pts, axis) {
    const { a, u, v } = orthoBasis(axis);
    const proj = pts.map((p) => [dot(p, u), dot(p, v)]);
    const fit = fitCircle2D(proj);
    if (!fit) return null;
    const zVals = pts.map((p) => dot(p, a));
    const zMean = zVals.reduce((s, z) => s + z, 0) / zVals.length;
    const origin = add(add(mul(u, fit.cx), mul(v, fit.cy)), mul(a, zMean));
    return {
      axis: a,
      origin,
      radius: fit.radius,
      rms: fit.rms,
      maxErr: fit.maxErr
    };
  }

  function fitCylinderLSQ(pts, normals, seedAxis) {
    let initAxis = seedAxis ? norm(seedAxis) : null;
    if (!initAxis && normals && normals.length >= 3) {
      const covN = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (const n of normals) {
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) covN[r][c] += n[r] * n[c];
      }
      initAxis = eigenSymmetric3x3(covN)[0].vec;
    }
    if (!initAxis) return null;
    let best = evalAxisFit(pts, initAxis);
    if (!best) return null;

    for (const step of [0.05, 0.01, 0.002, 0.0004, 0.00008]) {
      let improved = true;
      let guard = 0;
      while (improved && guard++ < 20) {
        improved = false;
        const { u, v } = orthoBasis(best.axis);
        for (const [du, dv] of [[step, 0], [-step, 0], [0, step], [0, -step], [step, step], [step, -step], [-step, step], [-step, -step]]) {
          const candAxis = norm([
            best.axis[0] + du * u[0] + dv * v[0],
            best.axis[1] + du * u[1] + dv * v[1],
            best.axis[2] + du * u[2] + dv * v[2]
          ]);
          const cand = evalAxisFit(pts, candAxis);
          if (cand && cand.rms < best.rms - 1e-12) {
            best = cand;
            improved = true;
          }
        }
      }
    }
    // Canonical axis sign
    const ax = best.axis;
    if (ax[0] < -1e-6 || (Math.abs(ax[0]) <= 1e-6 && ax[1] < -1e-6) || (Math.abs(ax[0]) <= 1e-6 && Math.abs(ax[1]) <= 1e-6 && ax[2] < 0)) {
      best.axis = [-ax[0], -ax[1], -ax[2]];
    }
    return best;
  }

  function pointToAxisDist(p, origin, axis) {
    const d = sub(p, origin);
    const along = dot(d, axis);
    const radial = sub(d, mul(axis, along));
    return Math.hypot(radial[0], radial[1], radial[2]);
  }

  function computeAngularSpan(pts, origin, axis) {
    const { u, v } = orthoBasis(axis);
    const angles = pts.map((p) => {
      const d = sub(p, origin);
      return Math.atan2(dot(d, v), dot(d, u));
    }).sort((a, b) => a - b);
    let maxGap = angles[0] + 2 * Math.PI - angles[angles.length - 1];
    let gapIdx = angles.length - 1;
    for (let i = 0; i < angles.length - 1; i++) {
      const g = angles[i + 1] - angles[i];
      if (g > maxGap) { maxGap = g; gapIdx = i; }
    }
    const span = 2 * Math.PI - maxGap;
    const startAngle = angles[(gapIdx + 1) % angles.length];
    const midAngle = startAngle + span / 2;
    return { span, startAngle, midAngle, maxGap };
  }

  function connectedComponents(triIds, allAdj) {
    const inSet = new Set(triIds);
    const vis = new Set();
    const comps = [];
    for (const start of triIds) {
      if (vis.has(start)) continue;
      const q = [start];
      vis.add(start);
      let h = 0;
      while (h < q.length) {
        const cur = q[h++];
        for (const nb of allAdj[cur]) {
          if (inSet.has(nb) && !vis.has(nb)) {
            vis.add(nb);
            q.push(nb);
          }
        }
      }
      comps.push(q);
    }
    return comps;
  }

  function extractBoundaryLoops(triIds, triVids) {
    // Directed half-edges from triangles in the patch; cancel internal opposite pairs.
    const halfEdges = new Map();
    for (const tid of triIds) {
      const [a, b, c] = triVids[tid];
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const revKey = `${v},${u}`;
        if (halfEdges.has(revKey)) {
          halfEdges.delete(revKey);
        } else {
          const fwdKey = `${u},${v}`;
          if (halfEdges.has(fwdKey)) return null; // non-manifold duplicate edge
          halfEdges.set(fwdKey, [u, v]);
        }
      }
    }
    if (!halfEdges.size) return null;
    const outAdj = new Map();
    const inCount = new Map();
    for (const [u, v] of halfEdges.values()) {
      if (outAdj.has(u)) return null; // pinch / branching boundary vertex
      outAdj.set(u, v);
      inCount.set(v, (inCount.get(v) || 0) + 1);
    }
    for (const [u] of outAdj) {
      if (inCount.get(u) !== 1) return null;
    }
    const visited = new Set();
    const loops = [];
    for (const start of outAdj.keys()) {
      if (visited.has(start)) continue;
      const loop = [];
      let cur = start;
      while (!visited.has(cur)) {
        visited.add(cur);
        loop.push(cur);
        cur = outAdj.get(cur);
      }
      if (cur !== start || loop.length < 3) return null;
      loops.push(loop);
    }
    return loops;
  }

  function planeMaxDeviation(pts) {
    const n = pts.length;
    const mean = [0, 0, 0];
    for (const p of pts) { mean[0] += p[0]; mean[1] += p[1]; mean[2] += p[2]; }
    mean[0] /= n; mean[1] /= n; mean[2] /= n;
    const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const p of pts) {
      const d = sub(p, mean);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) cov[r][c] += d[r] * d[c];
    }
    const normal = eigenSymmetric3x3(cov)[0].vec;
    let maxDev = 0;
    for (const p of pts) {
      const dev = Math.abs(dot(sub(p, mean), normal));
      if (dev > maxDev) maxDev = dev;
    }
    return maxDev;
  }

  function detect(triangles, options = {}) {
    const minTriangles = options.minTriangles || 50;
    const maxError = options.maxError || 0.015;
    const minRadius = options.minRadius || 3.0;
    const radiusMergeTol = options.radiusMergeTol || 0.02;
    const angleThresholdDeg = options.angleThresholdDeg || 15;
    const nTri = triangles.length;
    if (nTri < minTriangles) return { vertices: [], patches: [], groups: [], replacedSet: new Set() };

    const vertices = [];
    const vMap = new Map();
    const getVid = (p) => {
      const k = `${p[0].toFixed(5)},${p[1].toFixed(5)},${p[2].toFixed(5)}`;
      let id = vMap.get(k);
      if (id === undefined) { id = vertices.length; vMap.set(k, id); vertices.push(p); }
      return id;
    };

    const triVids = new Array(nTri);
    const triNormals = new Array(nTri);
    const edgeMap = new Map();
    for (let i = 0; i < nTri; i++) {
      const t = triangles[i];
      const vids = [getVid(t[0]), getVid(t[1]), getVid(t[2])];
      triVids[i] = vids;
      triNormals[i] = norm(cross(sub(t[1], t[0]), sub(t[2], t[0])));
      for (let k = 0; k < 3; k++) {
        const a = vids[k], b = vids[(k + 1) % 3];
        const ek = a < b ? `${a},${b}` : `${b},${a}`;
        let list = edgeMap.get(ek);
        if (!list) { list = []; edgeMap.set(ek, list); }
        list.push(i);
      }
    }

    const allAdj = Array.from({ length: nTri }, () => []);
    const smoothAdj = Array.from({ length: nTri }, () => []);
    for (const list of edgeMap.values()) {
      if (list.length !== 2) continue;
      const [t1, t2] = list;
      allAdj[t1].push(t2);
      allAdj[t2].push(t1);
      const d = Math.max(-1, Math.min(1, dot(triNormals[t1], triNormals[t2])));
      const deg = Math.acos(d) * (180 / Math.PI);
      if (deg <= angleThresholdDeg) {
        smoothAdj[t1].push(t2);
        smoothAdj[t2].push(t1);
      }
    }

    const getPts = (tids) => {
      const vSet = new Set();
      for (const tid of tids) for (const vid of triVids[tid]) vSet.add(vid);
      return [...vSet].map((vid) => vertices[vid]);
    };

    // 1. Region growing with 15-degree threshold (same as Phase A measure-cyl.js)
    const visited = new Uint8Array(nTri);
    const claimed = new Uint8Array(nTri);
    const rawPatches = [];
    const mixedRegions = [];

    for (let i = 0; i < nTri; i++) {
      if (visited[i]) continue;
      const q = [i];
      visited[i] = 1;
      let h = 0;
      while (h < q.length) {
        const cur = q[h++];
        for (const nxt of smoothAdj[cur]) {
          if (!visited[nxt]) { visited[nxt] = 1; q.push(nxt); }
        }
      }
      if (q.length < minTriangles) continue;
      const pts = getPts(q);
      if (planeMaxDeviation(pts) <= 0.05) continue;

      const fit = fitCylinderLSQ(pts, q.map((id) => triNormals[id]), null);
      if (fit && fit.maxErr <= maxError && fit.radius >= minRadius && fit.radius < 500) {
        rawPatches.push({ triIds: q, fit });
        for (const tid of q) claimed[tid] = 2;
      } else {
        mixedRegions.push(q);
      }
    }

    // 2. For mixed smooth regions (e.g. cylinders smoothly tangent to fillets/planes),
    //    detect dominant cylinder axes via facet normal cross products + local circle RANSAC.
    for (const region of mixedRegions) {
      const regSet = new Set(region);
      const edgeAxisVotes = [];
      for (const tid of region) {
        for (const nb of allAdj[tid]) {
          if (nb <= tid || !regSet.has(nb)) continue;
          const d = Math.max(-1, Math.min(1, dot(triNormals[tid], triNormals[nb])));
          const deg = Math.acos(d) * (180 / Math.PI);
          if (deg >= 0.5 && deg <= 25) {
            const ax = norm(cross(triNormals[tid], triNormals[nb]));
            const canonical = (ax[0] < -1e-6 || (Math.abs(ax[0]) <= 1e-6 && ax[1] < -1e-6) || (Math.abs(ax[0]) <= 1e-6 && Math.abs(ax[1]) <= 1e-6 && ax[2] < 0))
              ? [-ax[0], -ax[1], -ax[2]]
              : ax;
            edgeAxisVotes.push(canonical);
          }
        }
      }
      const axisClusters = [];
      for (const ax of edgeAxisVotes) {
        let best = null;
        for (const c of axisClusters) {
          const d = dot(c.axis, ax);
          if (Math.abs(d) > Math.cos((2 * Math.PI) / 180)) {
            best = c;
            const s = d < 0 ? -1 : 1;
            c.sum[0] += s * ax[0]; c.sum[1] += s * ax[1]; c.sum[2] += s * ax[2];
            c.count++;
            c.axis = norm(c.sum);
            break;
          }
        }
        if (!best) axisClusters.push({ axis: ax, sum: ax.slice(), count: 1 });
      }
      axisClusters.sort((a, b) => b.count - a.count);

      for (const cl of axisClusters.slice(0, 8)) {
        if (cl.count < 20) break;
        const ax = cl.axis;
        const axisTids = region.filter((tid) => !claimed[tid] && Math.abs(dot(triNormals[tid], ax)) < 0.04);
        const comps = connectedComponents(axisTids, allAdj);

        for (const comp of comps) {
          if (comp.length < minTriangles) continue;
          let remaining = comp.slice();

          const wholePts = getPts(remaining);
          const wholeFit = fitCylinderLSQ(wholePts, remaining.map((id) => triNormals[id]), ax);
          if (wholeFit && wholeFit.maxErr <= maxError && wholeFit.radius >= minRadius && wholeFit.radius < 500 && planeMaxDeviation(wholePts) > 0.05) {
            rawPatches.push({ triIds: remaining, fit: wholeFit });
            for (const tid of remaining) claimed[tid] = 2;
            continue;
          }

          while (remaining.length >= minTriangles) {
            const remSet = new Set(remaining);
            let bestInliers = [];
            const step = Math.max(1, Math.floor(remaining.length / 80));
            for (let sIdx = 0; sIdx < remaining.length; sIdx += step) {
              const seedTid = remaining[sIdx];
              const localSet = new Set([seedTid]);
              let frontier = [seedTid];
              for (let depth = 0; depth < 3; depth++) {
                const nextF = [];
                for (const cur of frontier) {
                  for (const nb of allAdj[cur]) {
                    if (remSet.has(nb) && !localSet.has(nb)) {
                      localSet.add(nb);
                      nextF.push(nb);
                    }
                  }
                }
                frontier = nextF;
              }
              if (localSet.size < 8) continue;
              const lPts = getPts([...localSet]);
              if (planeMaxDeviation(lPts) <= 0.01) continue;
              const cFit = evalAxisFit(lPts, ax);
              if (!cFit || cFit.maxErr > maxError || cFit.radius < minRadius || cFit.radius >= 500) continue;

              const inliers = [];
              for (const tid of remaining) {
                let ok = true;
                for (const vid of triVids[tid]) {
                  if (Math.abs(pointToAxisDist(vertices[vid], cFit.origin, cFit.axis) - cFit.radius) > maxError) {
                    ok = false; break;
                  }
                }
                if (ok) inliers.push(tid);
              }
              if (inliers.length > bestInliers.length) bestInliers = inliers;
            }

            if (bestInliers.length < minTriangles) break;
            const subComps = connectedComponents(bestInliers, allAdj);
            let acceptedAny = false;
            for (const subComp of subComps) {
              if (subComp.length < minTriangles) continue;
              const sPts = getPts(subComp);
              if (planeMaxDeviation(sPts) <= 0.05) continue;
              let fit = fitCylinderLSQ(sPts, subComp.map((id) => triNormals[id]), ax);
              if (!fit || fit.maxErr > maxError || fit.radius < minRadius || fit.radius >= 500) continue;

              const grown = new Set(subComp);
              const q = subComp.slice();
              let h = 0;
              while (h < q.length) {
                const cur = q[h++];
                for (const nb of allAdj[cur]) {
                  if (claimed[nb] || grown.has(nb) || !regSet.has(nb)) continue;
                  if (Math.abs(dot(triNormals[nb], fit.axis)) > 0.04) continue;
                  let ok = true;
                  for (const vid of triVids[nb]) {
                    if (Math.abs(pointToAxisDist(vertices[vid], fit.origin, fit.axis) - fit.radius) > maxError) {
                      ok = false; break;
                    }
                  }
                  if (ok) { grown.add(nb); q.push(nb); }
                }
              }
              const finalTids = [...grown];
              const finalPts = getPts(finalTids);
              fit = fitCylinderLSQ(finalPts, finalTids.map((id) => triNormals[id]), fit.axis);
              if (!fit || fit.maxErr > maxError || fit.radius < minRadius || fit.radius >= 500) continue;
              rawPatches.push({ triIds: finalTids, fit });
              for (const tid of finalTids) claimed[tid] = 2;
              acceptedAny = true;
            }
            if (!acceptedAny) break;
            remaining = remaining.filter((tid) => !claimed[tid]);
          }
        }
      }
    }

    // 4. Merge adjacent coaxial patches if they share boundary edges and combined span < 290 deg
    const sameCylinder = (a, b) => {
      if (Math.abs(dot(a.axis, b.axis)) < Math.cos((1.0 * Math.PI) / 180)) return false;
      if (Math.abs(a.radius - b.radius) > radiusMergeTol) return false;
      const dist = Math.min(
        pointToAxisDist(b.origin, a.origin, a.axis),
        pointToAxisDist(a.origin, b.origin, b.axis)
      );
      return dist <= radiusMergeTol * 2;
    };
    const shareEdge = (tidsA, tidsB) => {
      const setB = new Set(tidsB);
      for (const tid of tidsA) for (const nb of allAdj[tid]) if (setB.has(nb)) return true;
      return false;
    };

    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < rawPatches.length && !merged; i++) {
        for (let j = i + 1; j < rawPatches.length && !merged; j++) {
          if (!sameCylinder(rawPatches[i].fit, rawPatches[j].fit)) continue;
          if (!shareEdge(rawPatches[i].triIds, rawPatches[j].triIds)) continue;
          const combined = rawPatches[i].triIds.concat(rawPatches[j].triIds);
          const pts = getPts(combined);
          const fit = fitCylinderLSQ(pts, combined.map((id) => triNormals[id]), rawPatches[i].fit.axis);
          if (!fit || fit.maxErr > maxError) continue;
          const { span } = computeAngularSpan(pts, fit.origin, fit.axis);
          if (span < (290 * Math.PI) / 180) {
            rawPatches[i] = { triIds: combined, fit };
            rawPatches.splice(j, 1);
            merged = true;
          }
        }
      }
    }

    // 5. Split any full-wrap (>= 290 deg) patch into 2 mesh-aligned halves so UV is strictly non-periodic
    const finalPatches = [];
    for (const p of rawPatches) {
      const pts = getPts(p.triIds);
      const spanInfo = computeAngularSpan(pts, p.fit.origin, p.fit.axis);
      let pieces = [p.triIds];
      if (spanInfo.span >= (290 * Math.PI) / 180) {
        const { u, v } = orthoBasis(p.fit.axis);
        const sideA = [], sideB = [];
        for (const tid of p.triIds) {
          const t = triangles[tid];
          const cent = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3];
          const rel = sub(cent, p.fit.origin);
          if (dot(rel, u) >= 0) sideA.push(tid); else sideB.push(tid);
        }
        pieces = [...connectedComponents(sideA, allAdj), ...connectedComponents(sideB, allAdj)].filter((c) => c.length >= 6);
      }

      const segCross = (a, b, c, d) => {
        const ccw = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        const d1 = ccw(a, b, c), d2 = ccw(a, b, d), d3 = ccw(c, d, a), d4 = ccw(c, d, b);
        return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
      };

      const triRadErr = (tid, fit) => {
        let me = 0;
        for (const vid of triVids[tid]) {
          const v = vertices[vid];
          const d = sub(v, fit.origin);
          const z = dot(d, fit.axis);
          const radial = sub(d, mul(fit.axis, z));
          const r = Math.hypot(radial[0], radial[1], radial[2]);
          const e = Math.abs(r - fit.radius);
          if (e > me) me = e;
        }
        return me;
      };

      const peelUVCrossings = (initTids, fit) => {
        let curTids = initTids;
        for (let iter = 0; iter < 25; iter++) {
          if (curTids.length < 6) return null;
          const loops = extractBoundaryLoops(curTids, triVids);
          if (!loops) return null;
          const piecePts = getPts(curTids);
          const pieceSpan = computeAngularSpan(piecePts, fit.origin, fit.axis);
          if (pieceSpan.span >= (340 * Math.PI) / 180) return null;

          const { u: baseU, v: baseV } = orthoBasis(fit.axis);
          const seam = pieceSpan.midAngle - Math.PI;
          const refX = add(mul(baseU, Math.cos(seam)), mul(baseV, Math.sin(seam)));
          const refY = cross(fit.axis, refX);
          const toUV = (pt) => {
            const d = sub(pt, fit.origin);
            const z = dot(d, fit.axis);
            let th = Math.atan2(dot(d, refY), dot(d, refX));
            if (th < 0) th += 2 * Math.PI;
            return [th, z];
          };
          const uvLoops = loops.map((vids) => {
            const uvs = vids.map((vid) => toUV(vertices[vid]));
            for (let i = 1; i < uvs.length; i++) {
              const du = uvs[i][0] - uvs[i - 1][0];
              if (du > Math.PI) uvs[i][0] -= 2 * Math.PI;
              else if (du < -Math.PI) uvs[i][0] += 2 * Math.PI;
            }
            return uvs;
          });

          // Build map from directed boundary edge -> owning triangle in curTids
          const segs = [];
          for (let li = 0; li < loops.length; li++) {
            const vids = loops[li], uvs = uvLoops[li];
            for (let i = 0; i < vids.length; i++) {
              const j = (i + 1) % vids.length;
              segs.push({ li, i, va: vids[i], vb: vids[j], a: uvs[i], b: uvs[j] });
            }
          }
          const crossingSegs = new Set();
          for (let i = 0; i < segs.length; i++) {
            for (let j = i + 1; j < segs.length; j++) {
              const s1 = segs[i], s2 = segs[j];
              if (s1.va === s2.va || s1.va === s2.vb || s1.vb === s2.va || s1.vb === s2.vb) continue;
              if (segCross(s1.a, s1.b, s2.a, s2.b)) {
                crossingSegs.add(i);
                crossingSegs.add(j);
              }
            }
          }
          if (crossingSegs.size === 0) {
            return { triIds: curTids, loops, spanInfo: pieceSpan };
          }

          const edgeOwner = new Map();
          for (const tid of curTids) {
            const tv = triVids[tid];
            edgeOwner.set(tv[0] + ',' + tv[1], tid);
            edgeOwner.set(tv[1] + ',' + tv[2], tid);
            edgeOwner.set(tv[2] + ',' + tv[0], tid);
          }
          // For each crossing pair, remove the boundary triangle with larger radial error
          const toRemove = new Set();
          const cArr = Array.from(crossingSegs);
          for (let a = 0; a < cArr.length; a++) {
            for (let b = a + 1; b < cArr.length; b++) {
              const s1 = segs[cArr[a]], s2 = segs[cArr[b]];
              if (s1.va === s2.va || s1.va === s2.vb || s1.vb === s2.va || s1.vb === s2.vb) continue;
              if (!segCross(s1.a, s1.b, s2.a, s2.b)) continue;
              const t1 = edgeOwner.get(s1.va + ',' + s1.vb);
              const t2 = edgeOwner.get(s2.va + ',' + s2.vb);
              if (t1 === undefined && t2 === undefined) continue;
              if (t1 === undefined) { toRemove.add(t2); continue; }
              if (t2 === undefined) { toRemove.add(t1); continue; }
              if (t1 === t2) { toRemove.add(t1); continue; }
              const e1 = triRadErr(t1, fit), e2 = triRadErr(t2, fit);
              toRemove.add(e1 >= e2 ? t1 : t2);
            }
          }
          if (toRemove.size === 0) return null;
          const remaining = curTids.filter((tid) => !toRemove.has(tid));
          const comps = connectedComponents(remaining, allAdj).filter((c) => c.length >= 6);
          if (comps.length === 0) return null;
          comps.sort((a, b) => b.length - a.length);
          curTids = comps[0];
        }
        return null;
      };

      for (const rawPieceTids of pieces) {
        const cleaned = peelUVCrossings(rawPieceTids, p.fit);
        if (!cleaned) continue;
        const { triIds: pieceTids, loops, spanInfo: pieceSpan } = cleaned;

        // Determine outward vs inward orientation (boss vs hole)
        let outVotes = 0;
        for (const tid of pieceTids) {
          const t = triangles[tid];
          const cent = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3];
          const rel = sub(cent, p.fit.origin);
          const radial = sub(rel, mul(p.fit.axis, dot(rel, p.fit.axis)));
          outVotes += dot(triNormals[tid], radial) >= 0 ? 1 : -1;
        }
        const isInward = outVotes < 0;

        finalPatches.push({
          triIds: pieceTids,
          fit: p.fit,
          loops,
          spanInfo: pieceSpan,
          isInward
        });
      }
    }

    // Group coaxial patches for reporting (anchor each group's representative fit on its largest patch)
    const groups = [];
    for (let idx = 0; idx < finalPatches.length; idx++) {
      const fp = finalPatches[idx];
      let grp = groups.find((g) => sameCylinder(g.fit, fp.fit));
      if (!grp) {
        grp = { fit: fp.fit, bestTris: fp.triIds.length, patchIndices: [], totalTriangles: 0, maxErr: 0 };
        groups.push(grp);
      } else if (fp.triIds.length > grp.bestTris) {
        grp.fit = fp.fit;
        grp.bestTris = fp.triIds.length;
      }
      grp.patchIndices.push(idx);
      grp.totalTriangles += fp.triIds.length;
      grp.maxErr = Math.max(grp.maxErr, fp.fit.maxErr);
    }

    return { vertices, triVids, patches: finalPatches, groups };
  }

  function buildCylinderFace(oc, patch, vertices, keep) {
    const { axis, origin, radius, maxErr } = patch.fit;
    const { u: baseU, v: baseV } = orthoBasis(axis);
    // Place cylinder seam opposite midAngle so all patch UV angles lie cleanly inside (0, 2*PI)
    const seamAngle = patch.spanInfo.midAngle - Math.PI;
    const refX = add(mul(baseU, Math.cos(seamAngle)), mul(baseV, Math.sin(seamAngle)));
    const refY = cross(axis, refX);

    const toUV = (p) => {
      const d = sub(p, origin);
      const z = dot(d, axis);
      let theta = Math.atan2(dot(d, refY), dot(d, refX));
      if (theta < 0) theta += 2 * Math.PI;
      return [theta, z];
    };

    const loopArea2D = (uvs) => {
      let a = 0;
      for (let i = 0; i < uvs.length; i++) {
        const p = uvs[i], q = uvs[(i + 1) % uvs.length];
        a += p[0] * q[1] - q[0] * p[1];
      }
      return a / 2;
    };

    // Unwrap each loop continuously around PI
    const preparedLoops = patch.loops.map((vids) => {
      const uvs = vids.map((vid) => toUV(vertices[vid]));
      // Keep u continuous across steps (avoid any edge jump > PI)
      for (let i = 1; i < uvs.length; i++) {
        let du = uvs[i][0] - uvs[i - 1][0];
        if (du > Math.PI) uvs[i][0] -= 2 * Math.PI;
        else if (du < -Math.PI) uvs[i][0] += 2 * Math.PI;
      }
      const area = loopArea2D(uvs);
      return { vids, uvs, area };
    });

    // Sort by |area| descending: largest loop is outer boundary
    preparedLoops.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));

    // On Geom_CylindricalSurface (normal = outward), outer wire must be CCW (area > 0), inner wires CW (area < 0)
    for (let i = 0; i < preparedLoops.length; i++) {
      const wantPositive = i === 0;
      if ((wantPositive && preparedLoops[i].area < 0) || (!wantPositive && preparedLoops[i].area > 0)) {
        preparedLoops[i].vids = preparedLoops[i].vids.slice().reverse();
        preparedLoops[i].uvs = preparedLoops[i].uvs.slice().reverse();
        preparedLoops[i].area = -preparedLoops[i].area;
      }
    }

    const ax3 = keep(new oc.gp_Ax3_3(
      keep(new oc.gp_Pnt_3(...origin)),
      keep(new oc.gp_Dir_4(...axis)),
      keep(new oc.gp_Dir_4(...refX))
    ));
    const cyl = keep(new oc.Geom_CylindricalSurface_1(ax3, radius));
    const hSurf = keep(new oc.Handle_Geom_Surface_2(cyl));

    const makeWire = (loop) => {
      const wMaker = keep(new oc.BRepBuilderAPI_MakeWire_1());
      const n = loop.vids.length;
      for (let i = 0; i < n; i++) {
        const ua = loop.uvs[i];
        const ub = loop.uvs[(i + 1) % n];
        if (Math.hypot(ub[0] - ua[0], ub[1] - ua[1]) < 1e-9) continue;
        const seg = keep(new oc.GCE2d_MakeSegment_1(
          keep(new oc.gp_Pnt2d_3(ua[0], ua[1])),
          keep(new oc.gp_Pnt2d_3(ub[0], ub[1]))
        ));
        if (!seg.IsDone()) throw new Error('Failed cylinder boundary 2D pcurve');
        const hTrim = keep(seg.Value());
        const hCur2d = keep(new oc.Handle_Geom2d_Curve_2(hTrim.get()));
        const eMaker = keep(new oc.BRepBuilderAPI_MakeEdge_30(hCur2d, hSurf));
        if (!eMaker.IsDone()) throw new Error('Failed cylinder boundary edge');
        wMaker.Add_1(keep(eMaker.Edge()));
      }
      if (!wMaker.IsDone()) throw new Error('Failed cylinder boundary wire');
      return keep(wMaker.Wire());
    };

    const outerWire = makeWire(preparedLoops[0]);
    const fMaker = keep(new oc.BRepBuilderAPI_MakeFace_21(hSurf, outerWire, true));
    for (let i = 1; i < preparedLoops.length; i++) {
      fMaker.Add(makeWire(preparedLoops[i]));
    }
    if (!fMaker.IsDone()) throw new Error('Failed cylinder MakeFace');
    const face = keep(fMaker.Face());
    oc.BRepLib.BuildCurves3d_2(face);
    if (patch.isInward) face.Reverse();
    const check = new oc.BRepCheck_Analyzer(face, true);
    let isValid = false;
    try { isValid = check.IsValid_2(); } finally { check.delete(); }
    if (!isValid) throw new Error('Cylinder face failed BRepCheck');
    return face;
  }

  const api = { detect, buildCylinderFace };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CylinderRecover = api;
})(typeof self === 'object' ? self : globalThis);
