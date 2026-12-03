'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_STL = 'D:/Extension/Downloads/Gacam1.stl';
const ANGLE_THRESHOLD_DEG = 15;
const MIN_TRIANGLES = 50;
const MIN_PLANE_DEV_MM = 0.05;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const norm = (a) => {
  const len = Math.hypot(a[0], a[1], a[2]);
  return len > 0 ? [a[0] / len, a[1] / len, a[2] / len] : [0, 0, 0];
};

function parseBinaryStl(buf) {
  if (buf.length < 84) throw new Error('File STL nhị phân quá ngắn.');
  const count = buf.readUInt32LE(80);
  if (84 + count * 50 > buf.length) throw new Error('Kích thước file STL nhị phân không khớp số tam giác.');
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

// Jacobi eigensolver cho ma trận đối xứng 3x3: trả về { values, vectors } (cột là eigenvector)
function eigenSymmetric3x3(mat) {
  const A = [mat[0].slice(), mat[1].slice(), mat[2].slice()];
  const V = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ];
  for (let iter = 0; iter < 40; iter++) {
    let p = 0, q = 1;
    let maxVal = Math.abs(A[0][1]);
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
  const pairs = [0, 1, 2].map((k) => ({
    val: A[k][k],
    vec: norm([V[0][k], V[1][k], V[2][k]])
  }));
  pairs.sort((a, b) => a.val - b.val);
  return pairs;
}

function planeMaxDeviation(pts) {
  const n = pts.length;
  const mean = [0, 0, 0];
  for (const p of pts) {
    mean[0] += p[0]; mean[1] += p[1]; mean[2] += p[2];
  }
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

function orthoBasis(axis) {
  const a = norm(axis);
  const helper = Math.abs(a[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
  const u = norm(cross(a, helper));
  const v = norm(cross(a, u));
  return { a, u, v };
}

function fitCircleAlongAxis(pts, axis) {
  const { a, u, v } = orthoBasis(axis);
  const proj = pts.map((p) => [dot(p, u), dot(p, v)]);
  let mx = 0, my = 0;
  for (const p of proj) { mx += p[0]; my += p[1]; }
  mx /= proj.length; my /= proj.length;
  let sxx = 0, sxy = 0, syy = 0, sxq = 0, syq = 0;
  for (const p of proj) {
    const x = p[0] - mx, y = p[1] - my, q = x * x + y * y;
    sxx += x * x; sxy += x * y; syy += y * y; sxq += x * q; syq += y * q;
  }
  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) < 1e-16 * (sxx * syy + 1e-30)) return null;
  const cx = mx + (sxq * syy - syq * sxy) / (2 * det);
  const cy = my + (syq * sxx - sxq * sxy) / (2 * det);
  const radii = proj.map((p) => Math.hypot(p[0] - cx, p[1] - cy));
  const radius = radii.reduce((s, r) => s + r, 0) / radii.length;
  let sumSq = 0, maxErr = 0;
  for (const r of radii) {
    const e = Math.abs(r - radius);
    sumSq += e * e;
    if (e > maxErr) maxErr = e;
  }
  return {
    axis: a,
    radius,
    rms: Math.sqrt(sumSq / radii.length),
    maxError: maxErr
  };
}

function fitCylinderLSQ(pts, triNormals) {
  // Khởi tạo hướng trục từ eigenvector nhỏ nhất của sum(n_i * n_i^T)
  const covN = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const n of triNormals) {
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) covN[r][c] += n[r] * n[c];
  }
  let bestAxis = eigenSymmetric3x3(covN)[0].vec;
  let best = fitCircleAlongAxis(pts, bestAxis);
  if (!best) return null;

  // Tinh chỉnh trục trên hình cầu đơn vị để cực tiểu hóa RMS bán kính
  for (const step of [0.2, 0.05, 0.01, 0.002, 0.0004, 0.00008]) {
    let improved = true;
    while (improved) {
      improved = false;
      const { u, v } = orthoBasis(best.axis);
      const dirs = [
        [step, 0], [-step, 0], [0, step], [0, -step],
        [step, step], [step, -step], [-step, step], [-step, -step]
      ];
      for (const [du, dv] of dirs) {
        const candAxis = norm([
          best.axis[0] + du * u[0] + dv * v[0],
          best.axis[1] + du * u[1] + dv * v[1],
          best.axis[2] + du * u[2] + dv * v[2]
        ]);
        const cand = fitCircleAlongAxis(pts, candAxis);
        if (cand && cand.rms < best.rms - 1e-12) {
          best = cand;
          improved = true;
        }
      }
    }
  }
  return best;
}

function main() {
  const filePath = path.resolve(process.argv[2] || DEFAULT_STL);
  const buf = fs.readFileSync(filePath);
  const triangles = parseBinaryStl(buf);
  const triCount = triangles.length;

  const vertices = [];
  const vMap = new Map();
  const getVid = (p) => {
    const k = `${p[0].toFixed(5)},${p[1].toFixed(5)},${p[2].toFixed(5)}`;
    let id = vMap.get(k);
    if (id === undefined) {
      id = vertices.length;
      vMap.set(k, id);
      vertices.push(p);
    }
    return id;
  };

  const triVids = new Array(triCount);
  const triNormals = new Array(triCount);
  const edgeMap = new Map();

  for (let i = 0; i < triCount; i++) {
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

  const angles = [];
  const adj = Array.from({ length: triCount }, () => []);
  let sharedEdgeCount = 0;
  let nonManifoldEdges = 0;
  let boundaryEdges = 0;

  for (const list of edgeMap.values()) {
    if (list.length === 1) {
      boundaryEdges++;
      continue;
    }
    if (list.length !== 2) {
      nonManifoldEdges++;
      continue;
    }
    sharedEdgeCount++;
    const [t1, t2] = list;
    const d = Math.max(-1, Math.min(1, dot(triNormals[t1], triNormals[t2])));
    const deg = Math.acos(d) * (180 / Math.PI);
    angles.push(deg);
    if (deg <= ANGLE_THRESHOLD_DEG) {
      adj[t1].push(t2);
      adj[t2].push(t1);
    }
  }

  angles.sort((a, b) => a - b);
  const pct = (p) => angles[Math.min(angles.length - 1, Math.floor(p * (angles.length - 1)))];
  const lt5 = angles.filter((a) => a < 5).length;
  const lt15 = angles.filter((a) => a < 15).length;
  const lt30 = angles.filter((a) => a < 30).length;

  console.log(`File: ${filePath}`);
  console.log(`Tam giác: ${triCount}, Đỉnh duy nhất: ${vertices.length}, Cạnh chung (2 tam giác): ${sharedEdgeCount}, Biên hở: ${boundaryEdges}, Non-manifold: ${nonManifoldEdges}`);
  console.log('--- PHÂN BỐ GÓC GIỮA HAI PHÁP TUYẾN CẠNH CHUNG ---');
  console.log(`min: ${angles[0].toFixed(4)}°`);
  console.log(`median: ${pct(0.5).toFixed(4)}°`);
  console.log(`p95: ${pct(0.95).toFixed(4)}°`);
  console.log(`max: ${angles[angles.length - 1].toFixed(4)}°`);
  console.log(`< 5°: ${lt5} (${((lt5 / sharedEdgeCount) * 100).toFixed(2)}%)`);
  console.log(`< 15°: ${lt15} (${((lt15 / sharedEdgeCount) * 100).toFixed(2)}%)`);
  console.log(`< 30°: ${lt30} (${((lt30 / sharedEdgeCount) * 100).toFixed(2)}%)`);

  // Region growing với ngưỡng góc 15°
  const visited = new Uint8Array(triCount);
  const regions = [];
  for (let i = 0; i < triCount; i++) {
    if (visited[i]) continue;
    const queue = [i];
    visited[i] = 1;
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      for (const nxt of adj[cur]) {
        if (!visited[nxt]) {
          visited[nxt] = 1;
          queue.push(nxt);
        }
      }
    }
    if (queue.length >= MIN_TRIANGLES) {
      const vSet = new Set();
      for (const tid of queue) for (const vid of triVids[tid]) vSet.add(vid);
      const pts = [...vSet].map((vid) => vertices[vid]);
      const planeDev = planeMaxDeviation(pts);
      if (planeDev > MIN_PLANE_DEV_MM) {
        const cyl = fitCylinderLSQ(pts, queue.map((tid) => triNormals[tid]));
        regions.push({
          tris: queue.length,
          verts: pts.length,
          planeDev,
          cyl
        });
      }
    }
  }

  console.log(`--- CÁC VÙNG >= ${MIN_TRIANGLES} TAM GIÁC VÀ KHÔNG GẦN PHẲNG (độ lệch phẳng > ${MIN_PLANE_DEV_MM} mm) ---`);
  console.log(`Số vùng đạt điều kiện: ${regions.length}`);
  regions.sort((a, b) => b.tris - a.tris);
  regions.forEach((r, idx) => {
    const c = r.cyl;
    console.log(
      `Vùng #${idx + 1}: tris=${r.tris}, verts=${r.verts}, planeDev=${r.planeDev.toFixed(4)} mm` +
      (c
        ? `, axis=[${c.axis.map((v) => v.toFixed(5)).join(', ')}], R=${c.radius.toFixed(5)} mm, rms=${c.rms.toFixed(6)} mm, maxErr=${c.maxError.toFixed(6)} mm`
        : ', fit trụ thất bại')
    );
  });
}

main();
