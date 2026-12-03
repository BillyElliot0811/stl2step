'use strict';

const fs = require('fs');
const path = require('path');

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};

function parseBinaryStl(buf) {
  const count = buf.readUInt32LE(80);
  const triangles = new Array(count);
  for (let i = 0; i < count; i++) {
    const off = 84 + i * 50 + 12;
    triangles[i] = [
      [buf.readFloatLE(off), buf.readFloatLE(off + 4), buf.readFloatLE(off + 8)],
      [buf.readFloatLE(off + 12), buf.readFloatLE(off + 16), buf.readFloatLE(off + 20)],
      [buf.readFloatLE(off + 24), buf.readFloatLE(off + 28), buf.readFloatLE(off + 32)]
    ];
  }
  return triangles;
}

function orthoBasis(axis) {
  const a = norm(axis);
  const helper = Math.abs(a[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
  const u = norm(cross(a, helper));
  const v = norm(cross(a, u));
  return { a, u, v };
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

function analyzeFile(filePath) {
  const buf = fs.readFileSync(filePath);
  const triangles = parseBinaryStl(buf);
  const nTri = triangles.length;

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
  const planeAdj = Array.from({ length: nTri }, () => []);
  const edgeAxisVotes = [];

  for (const list of edgeMap.values()) {
    if (list.length !== 2) continue;
    const [t1, t2] = list;
    allAdj[t1].push(t2);
    allAdj[t2].push(t1);
    const d = Math.max(-1, Math.min(1, dot(triNormals[t1], triNormals[t2])));
    const deg = Math.acos(d) * (180 / Math.PI);
    if (deg < 0.1) {
      planeAdj[t1].push(t2);
      planeAdj[t2].push(t1);
    } else if (deg >= 0.5 && deg <= 25) {
      const ax = norm(cross(triNormals[t1], triNormals[t2]));
      // Chuẩn hóa dấu hướng trục
      const canonical = (ax[0] < -1e-6 || (Math.abs(ax[0]) <= 1e-6 && ax[1] < -1e-6) || (Math.abs(ax[0]) <= 1e-6 && Math.abs(ax[1]) <= 1e-6 && ax[2] < 0))
        ? [-ax[0], -ax[1], -ax[2]]
        : ax;
      edgeAxisVotes.push(canonical);
    }
  }

  // 1. Tách các mặt phẳng lớn (>= 4 tam giác, góc < 0.1°)
  const claimed = new Uint8Array(nTri);
  const planes = [];
  const visPlane = new Uint8Array(nTri);
  for (let i = 0; i < nTri; i++) {
    if (visPlane[i]) continue;
    const q = [i];
    visPlane[i] = 1;
    let h = 0;
    while (h < q.length) {
      const cur = q[h++];
      for (const nxt of planeAdj[cur]) {
        if (!visPlane[nxt]) { visPlane[nxt] = 1; q.push(nxt); }
      }
    }
    if (q.length >= 4) {
      planes.push({ tris: q.length, normal: triNormals[i] });
      for (const tid of q) claimed[tid] = 1;
    }
  }
  const planeTriTotal = planes.reduce((s, p) => s + p.tris, 0);

  // 2. Gom nhóm hướng trục trụ ứng viên từ tích có hướng pháp tuyến cạnh kề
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

  // 3. Với từng trục ứng viên lớn (>= 20 votes), lọc tam giác chưa claimed có |n · axis| < 0.02
  const cylinders = [];
  for (const cl of axisClusters.slice(0, 12)) {
    if (cl.count < 20) break;
    const ax = cl.axis;
    const { u, v } = orthoBasis(ax);
    const inAxis = new Uint8Array(nTri);
    for (let i = 0; i < nTri; i++) {
      if (!claimed[i] && Math.abs(dot(triNormals[i], ax)) < 0.02) inAxis[i] = 1;
    }

    // Gom thành phần liên thông của các tam giác vuông góc trục ax
    const vis = new Uint8Array(nTri);
    for (let i = 0; i < nTri; i++) {
      if (!inAxis[i] || vis[i]) continue;
      const q = [i];
      vis[i] = 1;
      let h = 0;
      while (h < q.length) {
        const cur = q[h++];
        for (const nxt of allAdj[cur]) {
          if (inAxis[nxt] && !vis[nxt]) { vis[nxt] = 1; q.push(nxt); }
        }
      }
      if (q.length < 16) continue;

      // Trong thành phần liên thông này, có thể gồm nhiều cung trụ tiếp tuyến có tâm/R khác nhau!
      // Thử fit 1 trụ trước; nếu maxErr > 0.01, tách bằng RANSAC đường tròn 2D trên tập tam giác này.
      let remaining = q.slice();
      while (remaining.length >= 16) {
        const vSet = new Set();
        for (const tid of remaining) for (const vid of triVids[tid]) vSet.add(vid);
        const pts2D = [...vSet].map((vid) => [dot(vertices[vid], u), dot(vertices[vid], v)]);
        const wholeFit = fitCircle2D(pts2D);
        if (wholeFit && wholeFit.maxErr <= 0.01 && wholeFit.radius > 0.2 && wholeFit.radius < 500) {
          cylinders.push({
            axis: ax,
            tris: remaining.length,
            verts: vSet.size,
            radius: wholeFit.radius,
            maxErr: wholeFit.maxErr,
            rms: wholeFit.rms
          });
          for (const tid of remaining) claimed[tid] = 2;
          break;
        }

        // RANSAC 2D tách từng cung trụ trong thành phần liên thông
        let bestInliers = [];
        let bestFit = null;
        const step = Math.max(1, Math.floor(remaining.length / 80));
        for (let sIdx = 0; sIdx < remaining.length; sIdx += step) {
          // Lấy 1 tam giác seed và các tam giác lân cận bậc 1,2 trong remaining
          const seedTid = remaining[sIdx];
          const localSet = new Set([seedTid]);
          let frontier = [seedTid];
          for (let depth = 0; depth < 3; depth++) {
            const nextF = [];
            for (const cur of frontier) {
              for (const nb of allAdj[cur]) {
                if (inAxis[nb] && !claimed[nb] && !localSet.has(nb)) {
                  localSet.add(nb);
                  nextF.push(nb);
                }
              }
            }
            frontier = nextF;
          }
          if (localSet.size < 6) continue;
          const lVids = new Set();
          for (const tid of localSet) for (const vid of triVids[tid]) lVids.add(vid);
          const lPts = [...lVids].map((vid) => [dot(vertices[vid], u), dot(vertices[vid], v)]);
          const cFit = fitCircle2D(lPts);
          if (!cFit || cFit.maxErr > 0.01 || cFit.radius < 0.2 || cFit.radius > 500) continue;

          // Đếm tất cả tam giác trong remaining khớp đường tròn này (3 đỉnh cách cung <= 0.01 mm)
          const inliers = [];
          for (const tid of remaining) {
            let ok = true;
            for (const vid of triVids[tid]) {
              const p = vertices[vid];
              const r = Math.hypot(dot(p, u) - cFit.cx, dot(p, v) - cFit.cy);
              if (Math.abs(r - cFit.radius) > 0.01) { ok = false; break; }
            }
            if (ok) inliers.push(tid);
          }
          if (inliers.length > bestInliers.length) {
            bestInliers = inliers;
            bestFit = cFit;
          }
        }

        if (bestInliers.length < 16) break;
        // Refit trên toàn bộ bestInliers
        const iVids = new Set();
        for (const tid of bestInliers) for (const vid of triVids[tid]) iVids.add(vid);
        const refit = fitCircle2D([...iVids].map((vid) => [dot(vertices[vid], u), dot(vertices[vid], v)]));
        if (!refit || refit.maxErr > 0.015) break;
        cylinders.push({
          axis: ax,
          tris: bestInliers.length,
          verts: iVids.size,
          radius: refit.radius,
          maxErr: refit.maxErr,
          rms: refit.rms
        });
        const inSet = new Set(bestInliers);
        for (const tid of bestInliers) claimed[tid] = 2;
        remaining = remaining.filter((tid) => !inSet.has(tid));
      }
    }
  }

  const cylTriTotal = cylinders.reduce((s, c) => s + c.tris, 0);
  const leftoverTris = nTri - planeTriTotal - cylTriTotal;

  console.log(`\n================ ${path.basename(filePath)} ================`);
  console.log(`Tổng tam giác: ${nTri}`);
  console.log(`Mặt phẳng (>=4 tris): ${planes.length} mặt, phủ ${planeTriTotal} tam giác (${((planeTriTotal / nTri) * 100).toFixed(1)}%)`);
  console.log(`Top hướng trục ứng viên: ${axisClusters.slice(0, 6).map((c) => `[${c.axis.map((v) => v.toFixed(4)).join(',')}] (${c.count} cạnh)`).join(' | ')}`);
  console.log(`Mặt trụ phát hiện (maxErr <= 0.015 mm): ${cylinders.length} vùng, phủ ${cylTriTotal} tam giác (${((cylTriTotal / nTri) * 100).toFixed(1)}%)`);
  cylinders.sort((a, b) => b.tris - a.tris);
  cylinders.forEach((c, idx) => {
    console.log(`  Trụ #${idx + 1}: tris=${c.tris}, verts=${c.verts}, axis=[${c.axis.map((v) => v.toFixed(4)).join(', ')}], R=${c.radius.toFixed(4)} mm, rms=${c.rms.toFixed(6)} mm, maxErr=${c.maxErr.toFixed(6)} mm`);
  });
  console.log(`Tam giác còn lại (nón / xuyến / fillet / spline / mặt nhỏ): ${leftoverTris} (${((leftoverTris / nTri) * 100).toFixed(1)}%)`);
  console.log(`Ước lượng số mặt tối đa nếu chỉ thay PLANE + CYLINDER: ${planes.length + cylinders.length + leftoverTris} mặt (so với ${nTri} tam giác gốc)`);
}

const files = process.argv.slice(2);
if (!files.length) {
  files.push('D:/Extension/Downloads/Gacam1.stl', 'D:/Extension/Downloads/Gacam2.stl');
}
for (const f of files) analyzeFile(path.resolve(f));
