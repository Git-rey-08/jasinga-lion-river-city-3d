import * as THREE from './three.module.js';

/**
 * Watertight Loop Subdivision Surface Modifier for Three.js BufferGeometry.
 * - Welds 3D vertex positions across UV/normal seams so extruded & box cages
 *   subdivide into smooth continuous C² organic surfaces without tearing holes.
 * - Preserves & interpolates UV coordinates (and vertex colors if present).
 * - Computes seam-welded smooth vertex normals so UV boundaries never show hard facets.
 * - Supports optional creaseAngle (in radians): set to Math.PI for full organic Loop
 *   subdivision, or e.g. Math.PI * 0.72 to keep very sharp >130° architectural corners creased.
 */
export class LoopSubdivision {
  static modify(baseGeometry, iterations = 1, options = {}) {
    const creaseAngle = options.creaseAngle !== undefined ? options.creaseAngle : Math.PI;
    const cosCrease = creaseAngle >= Math.PI - 1e-4 ? -2.0 : Math.cos(creaseAngle);

    let geo = baseGeometry.index ? baseGeometry.toNonIndexed() : baseGeometry.clone();
    if (iterations <= 0) {
      LoopSubdivision.computeWeldedNormals(geo);
      return geo;
    }

    for (let iter = 0; iter < iterations; iter++) {
      geo = LoopSubdivision._singlePass(geo, cosCrease);
    }

    LoopSubdivision.computeWeldedNormals(geo);
    return geo;
  }

  static _singlePass(nonIndexedGeo, cosCrease) {
    const posAttr = nonIndexedGeo.attributes.position;
    const uvAttr = nonIndexedGeo.attributes.uv || null;
    const colAttr = nonIndexedGeo.attributes.color || null;

    const vertCount = posAttr.count;
    const triCount = Math.floor(vertCount / 3);

    // 1. Spatial position welding (1e4 precision) so UV seams don't split open
    const posMap = new Map();
    const canonPos = []; // [x, y, z] per canonical vertex
    const cornerToCanon = new Int32Array(vertCount);

    for (let i = 0; i < vertCount; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const ix = Math.round((x + 512) * 128);
      const iy = Math.round((y + 512) * 128);
      const iz = Math.round((z + 512) * 128);
      const key = (ix * 131072 + iy) * 131072 + iz;
      let cid = posMap.get(key);
      if (cid === undefined) {
        cid = canonPos.length / 3;
        posMap.set(key, cid);
        canonPos.push(x, y, z);
      }
      cornerToCanon[i] = cid;
    }

    const numCanon = canonPos.length / 3;

    // 2. Compute per-triangle face normals & build canonical edge + neighbor tables
    const triNormals = new Float32Array(triCount * 3);
    const edgeMap = new Map();
    const edges = []; // { a, b, opp0, opp1, count, t0, t1, isCrease, oddX, oddY, oddZ }
    const triEdges = new Int32Array(triCount * 3); // [e01, e12, e20] per triangle

    // Adjacency sets per canonical vertex
    const allNeighbors = Array.from({ length: numCanon }, () => []);
    const creaseNeighbors = Array.from({ length: numCanon }, () => []);

    function addUnique(arr, val) {
      if (arr.indexOf(val) === -1) arr.push(val);
    }

    for (let t = 0; t < triCount; t++) {
      const c0 = cornerToCanon[t * 3];
      const c1 = cornerToCanon[t * 3 + 1];
      const c2 = cornerToCanon[t * 3 + 2];

      const ax = canonPos[c0 * 3], ay = canonPos[c0 * 3 + 1], az = canonPos[c0 * 3 + 2];
      const bx = canonPos[c1 * 3], by = canonPos[c1 * 3 + 1], bz = canonPos[c1 * 3 + 2];
      const cx = canonPos[c2 * 3], cy = canonPos[c2 * 3 + 1], cz = canonPos[c2 * 3 + 2];

      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      triNormals[t * 3] = nx / nLen;
      triNormals[t * 3 + 1] = ny / nLen;
      triNormals[t * 3 + 2] = nz / nLen;

      const pairs = [
        [c0, c1, c2],
        [c1, c2, c0],
        [c2, c0, c1]
      ];

      for (let eIdx = 0; eIdx < 3; eIdx++) {
        const u = pairs[eIdx][0];
        const v = pairs[eIdx][1];
        const opp = pairs[eIdx][2];

        addUnique(allNeighbors[u], v);
        addUnique(allNeighbors[v], u);

        const minV = u < v ? u : v;
        const maxV = u < v ? v : u;
        const eKey = minV * 1048576 + maxV;
        let eid = edgeMap.get(eKey);
        if (eid === undefined) {
          eid = edges.length;
          edgeMap.set(eKey, eid);
          edges.push({
            a: minV,
            b: maxV,
            opp0: opp,
            opp1: -1,
            count: 1,
            t0: t,
            t1: -1,
            isCrease: false,
            oddX: 0,
            oddY: 0,
            oddZ: 0
          });
        } else {
          const ed = edges[eid];
          if (ed.count === 1) {
            ed.opp1 = opp;
            ed.t1 = t;
          }
          ed.count++;
        }
        triEdges[t * 3 + eIdx] = eid;
      }
    }

    // 3. Classify smooth vs boundary/creased edges & compute Loop Odd (edge midpoint) positions
    for (let i = 0; i < edges.length; i++) {
      const ed = edges[i];
      const ax = canonPos[ed.a * 3], ay = canonPos[ed.a * 3 + 1], az = canonPos[ed.a * 3 + 2];
      const bx = canonPos[ed.b * 3], by = canonPos[ed.b * 3 + 1], bz = canonPos[ed.b * 3 + 2];

      let crease = ed.count !== 2 || ed.opp0 === ed.opp1;
      if (!crease && cosCrease > -1.5) {
        const dot =
          triNormals[ed.t0 * 3] * triNormals[ed.t1 * 3] +
          triNormals[ed.t0 * 3 + 1] * triNormals[ed.t1 * 3 + 1] +
          triNormals[ed.t0 * 3 + 2] * triNormals[ed.t1 * 3 + 2];
        if (dot < cosCrease) crease = true;
      }
      ed.isCrease = crease;

      if (crease) {
        ed.oddX = 0.5 * (ax + bx);
        ed.oddY = 0.5 * (ay + by);
        ed.oddZ = 0.5 * (az + bz);
        addUnique(creaseNeighbors[ed.a], ed.b);
        addUnique(creaseNeighbors[ed.b], ed.a);
      } else {
        const o0x = canonPos[ed.opp0 * 3], o0y = canonPos[ed.opp0 * 3 + 1], o0z = canonPos[ed.opp0 * 3 + 2];
        const o1x = canonPos[ed.opp1 * 3], o1y = canonPos[ed.opp1 * 3 + 1], o1z = canonPos[ed.opp1 * 3 + 2];
        ed.oddX = 0.375 * (ax + bx) + 0.125 * (o0x + o1x);
        ed.oddY = 0.375 * (ay + by) + 0.125 * (o0y + o1y);
        ed.oddZ = 0.375 * (az + bz) + 0.125 * (o0z + o1z);
      }
    }

    // 4. Compute Loop Even (repositioned original vertex) positions
    const evenPos = new Float32Array(numCanon * 3);
    for (let v = 0; v < numCanon; v++) {
      const px = canonPos[v * 3], py = canonPos[v * 3 + 1], pz = canonPos[v * 3 + 2];
      const cNbrs = creaseNeighbors[v];
      const nbrs = allNeighbors[v];
      const n = nbrs.length;

      if (cNbrs.length > 2 || n < 2) {
        // Corner / dart / isolated vertex: keep pinned
        evenPos[v * 3] = px;
        evenPos[v * 3 + 1] = py;
        evenPos[v * 3 + 2] = pz;
      } else if (cNbrs.length === 2) {
        // Smooth boundary / crease spline rule: 3/4 P + 1/8 (B0 + B1)
        const b0 = cNbrs[0], b1 = cNbrs[1];
        evenPos[v * 3]     = 0.75 * px + 0.125 * (canonPos[b0 * 3] + canonPos[b1 * 3]);
        evenPos[v * 3 + 1] = 0.75 * py + 0.125 * (canonPos[b0 * 3 + 1] + canonPos[b1 * 3 + 1]);
        evenPos[v * 3 + 2] = 0.75 * pz + 0.125 * (canonPos[b0 * 3 + 2] + canonPos[b1 * 3 + 2]);
      } else {
        // Interior smooth Loop rule (Warren beta weights)
        const beta = n === 3 ? 0.1875 : 3.0 / (8.0 * n);
        const selfW = 1.0 - n * beta;
        let sx = 0, sy = 0, sz = 0;
        for (let k = 0; k < n; k++) {
          const q = nbrs[k];
          sx += canonPos[q * 3];
          sy += canonPos[q * 3 + 1];
          sz += canonPos[q * 3 + 2];
        }
        evenPos[v * 3]     = selfW * px + beta * sx;
        evenPos[v * 3 + 1] = selfW * py + beta * sy;
        evenPos[v * 3 + 2] = selfW * pz + beta * sz;
      }
    }

    // 5. Emit 4 subdivided triangles per input triangle
    const outVerts = triCount * 12;
    const outPos = new Float32Array(outVerts * 3);
    const outUV = uvAttr ? new Float32Array(outVerts * 2) : null;
    const outCol = colAttr ? new Float32Array(outVerts * 3) : null;

    let ptr = 0;
    function pushVert(x, y, z, u, v, r, g, b) {
      outPos[ptr * 3]     = x;
      outPos[ptr * 3 + 1] = y;
      outPos[ptr * 3 + 2] = z;
      if (outUV) {
        outUV[ptr * 2]     = u;
        outUV[ptr * 2 + 1] = v;
      }
      if (outCol) {
        outCol[ptr * 3]     = r;
        outCol[ptr * 3 + 1] = g;
        outCol[ptr * 3 + 2] = b;
      }
      ptr++;
    }

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3, i1 = t * 3 + 1, i2 = t * 3 + 2;
      const c0 = cornerToCanon[i0], c1 = cornerToCanon[i1], c2 = cornerToCanon[i2];
      const e01 = edges[triEdges[i0]];
      const e12 = edges[triEdges[i1]];
      const e20 = edges[triEdges[i2]];

      const e0x = evenPos[c0 * 3], e0y = evenPos[c0 * 3 + 1], e0z = evenPos[c0 * 3 + 2];
      const e1x = evenPos[c1 * 3], e1y = evenPos[c1 * 3 + 1], e1z = evenPos[c1 * 3 + 2];
      const e2x = evenPos[c2 * 3], e2y = evenPos[c2 * 3 + 1], e2z = evenPos[c2 * 3 + 2];

      let u0 = 0, v0 = 0, u1 = 0, v1 = 0, u2 = 0, v2 = 0;
      if (uvAttr) {
        u0 = uvAttr.getX(i0); v0 = uvAttr.getY(i0);
        u1 = uvAttr.getX(i1); v1 = uvAttr.getY(i1);
        u2 = uvAttr.getX(i2); v2 = uvAttr.getY(i2);
      }
      const u01 = 0.5 * (u0 + u1), v01 = 0.5 * (v0 + v1);
      const u12 = 0.5 * (u1 + u2), v12 = 0.5 * (v1 + v2);
      const u20 = 0.5 * (u2 + u0), v20 = 0.5 * (v2 + v0);

      let r0 = 1, g0 = 1, b0 = 1, r1 = 1, g1 = 1, b1 = 1, r2 = 1, g2 = 1, b2 = 1;
      if (colAttr) {
        r0 = colAttr.getX(i0); g0 = colAttr.getY(i0); b0 = colAttr.getZ(i0);
        r1 = colAttr.getX(i1); g1 = colAttr.getY(i1); b1 = colAttr.getZ(i1);
        r2 = colAttr.getX(i2); g2 = colAttr.getY(i2); b2 = colAttr.getZ(i2);
      }
      const r01 = 0.5 * (r0 + r1), g01 = 0.5 * (g0 + g1), b01 = 0.5 * (b0 + b1);
      const r12 = 0.5 * (r1 + r2), g12 = 0.5 * (g1 + g2), b12 = 0.5 * (b1 + b2);
      const r20 = 0.5 * (r2 + r0), g20 = 0.5 * (g2 + g0), b20 = 0.5 * (b2 + b0);

      // Tri 1: (E0, O01, O20)
      pushVert(e0x, e0y, e0z, u0, v0, r0, g0, b0);
      pushVert(e01.oddX, e01.oddY, e01.oddZ, u01, v01, r01, g01, b01);
      pushVert(e20.oddX, e20.oddY, e20.oddZ, u20, v20, r20, g20, b20);

      // Tri 2: (O01, E1, O12)
      pushVert(e01.oddX, e01.oddY, e01.oddZ, u01, v01, r01, g01, b01);
      pushVert(e1x, e1y, e1z, u1, v1, r1, g1, b1);
      pushVert(e12.oddX, e12.oddY, e12.oddZ, u12, v12, r12, g12, b12);

      // Tri 3: (O20, O12, E2)
      pushVert(e20.oddX, e20.oddY, e20.oddZ, u20, v20, r20, g20, b20);
      pushVert(e12.oddX, e12.oddY, e12.oddZ, u12, v12, r12, g12, b12);
      pushVert(e2x, e2y, e2z, u2, v2, r2, g2, b2);

      // Tri 4 (center): (O01, O12, O20)
      pushVert(e01.oddX, e01.oddY, e01.oddZ, u01, v01, r01, g01, b01);
      pushVert(e12.oddX, e12.oddY, e12.oddZ, u12, v12, r12, g12, b12);
      pushVert(e20.oddX, e20.oddY, e20.oddZ, u20, v20, r20, g20, b20);
    }

    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
    if (outUV) nextGeo.setAttribute('uv', new THREE.BufferAttribute(outUV, 2));
    if (outCol) nextGeo.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
    return nextGeo;
  }

  /**
   * Computes area-weighted smooth normals welded by 3D position so UV seams
   * on non-indexed subdivided geometries shade completely smoothly.
   */
  static computeWeldedNormals(geo) {
    const pos = geo.attributes.position;
    const count = pos.count;
    const map = new Map();
    const cornerId = new Int32Array(count);
    let numUnique = 0;

    for (let i = 0; i < count; i++) {
      const ix = Math.round((pos.getX(i) + 512) * 128);
      const iy = Math.round((pos.getY(i) + 512) * 128);
      const iz = Math.round((pos.getZ(i) + 512) * 128);
      const key = (ix * 131072 + iy) * 131072 + iz;
      let id = map.get(key);
      if (id === undefined) {
        id = numUnique++;
        map.set(key, id);
      }
      cornerId[i] = id;
    }

    const accum = new Float32Array(numUnique * 3);
    const triCount = Math.floor(count / 3);

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3, i1 = i0 + 1, i2 = i0 + 2;
      const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
      const ux = pos.getX(i1) - ax, uy = pos.getY(i1) - ay, uz = pos.getZ(i1) - az;
      const vx = pos.getX(i2) - ax, vy = pos.getY(i2) - ay, vz = pos.getZ(i2) - az;

      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;

      const c0 = cornerId[i0] * 3, c1 = cornerId[i1] * 3, c2 = cornerId[i2] * 3;
      accum[c0] += nx; accum[c0 + 1] += ny; accum[c0 + 2] += nz;
      accum[c1] += nx; accum[c1 + 1] += ny; accum[c1 + 2] += nz;
      accum[c2] += nx; accum[c2 + 1] += ny; accum[c2 + 2] += nz;
    }

    for (let u = 0; u < numUnique; u++) {
      const o = u * 3;
      const len = Math.hypot(accum[o], accum[o + 1], accum[o + 2]) || 1;
      accum[o] /= len;
      accum[o + 1] /= len;
      accum[o + 2] /= len;
    }

    const outNorm = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const c = cornerId[i] * 3;
      outNorm[i * 3]     = accum[c];
      outNorm[i * 3 + 1] = accum[c + 1];
      outNorm[i * 3 + 2] = accum[c + 2];
    }
    geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  }
}
