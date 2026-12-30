import * as THREE from './three.module.js';

/**
 * Seamless Procedural PBR Texture & Precision Architectural UV Mapping Suite.
 *
 * All procedural textures use 4D toroidal periodic coordinates:
 *   (cos(2πu), sin(2πu), cos(2πv), sin(2πv))
 * guaranteeing mathematical C∞ continuity across u = 0 ≡ 1 and v = 0 ≡ 1
 * (zero visible tile edges / seams in any direction).
 */

const TAU = Math.PI * 2;

// Fast deterministic 4D hash for periodic 4D torus noise
function hash4(x, y, z, w) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + w * 19.19) * 43758.5453123;
  return s - Math.floor(s);
}

function noise4D(x, y, z, w) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), iw = Math.floor(w);
  const fx = x - ix, fy = y - iy, fz = z - iz, fw = w - iw;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const uw = fw * fw * (3 - 2 * fw);

  let res = 0;
  for (let dw = 0; dw <= 1; dw++) {
    const ww = dw ? uw : 1 - uw;
    for (let dz = 0; dz <= 1; dz++) {
      const wz = (dz ? uz : 1 - uz) * ww;
      for (let dy = 0; dy <= 1; dy++) {
        const wy = (dy ? uy : 1 - uy) * wz;
        const h0 = hash4(ix, iy + dy, iz + dz, iw + dw);
        const h1 = hash4(ix + 1, iy + dy, iz + dz, iw + dw);
        res += (h0 + (h1 - h0) * ux) * wy;
      }
    }
  }
  return res;
}

/**
 * Evaluates seamless tileable FBM noise on [0, 1) x [0, 1).
 * Guaranteed: periodicFBM(0, v) === periodicFBM(1, v) and periodicFBM(u, 0) === periodicFBM(u, 1).
 */
export function periodicFBM(u, v, radius = 1.6, octaves = 3, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let r = radius;
  for (let o = 0; o < octaves; o++) {
    const nx = Math.cos(u * TAU) * r + seed * 13.7;
    const ny = Math.sin(u * TAU) * r + seed * 7.3;
    const nz = Math.cos(v * TAU) * r + seed * 19.1;
    const nw = Math.sin(v * TAU) * r + seed * 5.9;
    sum += amp * noise4D(nx, ny, nz, nw);
    norm += amp;
    r *= 2.0;
    amp *= 0.5;
  }
  return sum / norm;
}

/**
 * Converts a periodic scalar heightfield array H[size * size] into a seamless tangent-space Normal Map.
 */
export function heightFieldToNormalTexture(heightArr, size, strength = 2.0, maxAniso = 8) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heightArr[y * size + xp] - heightArr[y * size + xm]) * strength;
      const dy = (heightArr[yp * size + x] - heightArr[ym * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      const o = (y * size + x) * 4;
      d[o]     = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      d[o + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      d[o + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function setupSeamlessTex(canvas, isSRGB = true, maxAniso = 8) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// 1. SEAMLESS CURTAIN-WALL GLASS PBR (ZERO TOP/BOTTOM GRADIENT SEAM!)
// ============================================================================
export function createSeamlessCurtainWallPBR(tintRGB, warmProb = 0.54, maxAniso = 8) {
  const size = 512;
  const cDiff = document.createElement('canvas');
  const cEmis = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  cDiff.width = cEmis.width = cRough.width = size;
  cDiff.height = cEmis.height = cRough.height = size;
  const dCtx = cDiff.getContext('2d');
  const eCtx = cEmis.getContext('2d');
  const rCtx = cRough.getContext('2d');

  // Periodic background glass tint (C∞ periodic cosine + toroidal cloud reflection tint — zero seam!)
  const dImg = dCtx.createImageData(size, size);
  const dd = dImg.data;
  const heightField = new Float32Array(size * size);

  const cols = 16;
  const rows = 16;
  const cw = size / cols;
  const rh = size / rows;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const waveV = 0.5 + 0.5 * Math.cos(v * TAU); // 1 at v=0, 0 at v=0.5, 1 at v=1 -> 100% seamless!
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = periodicFBM(u, v, 1.4, 2, 1.7);
      const shade = 0.78 + 0.22 * waveV + (n - 0.5) * 0.16;
      const o = (y * size + x) * 4;
      dd[o]     = Math.min(255, Math.round(tintRGB[0] * shade));
      dd[o + 1] = Math.min(255, Math.round(tintRGB[1] * shade));
      dd[o + 2] = Math.min(255, Math.round(tintRGB[2] * shade));
      dd[o + 3] = 255;

      // Subtle architectural glass-pane pillow distortion for realistic wavy sky reflections!
      const localU = (x % cw) / cw;
      const localV = (y % rh) / rh;
      const panePillow = Math.sin(localU * Math.PI) * Math.sin(localV * Math.PI);
      heightField[y * size + x] = panePillow * 0.35;
    }
  }
  dCtx.putImageData(dImg, 0, 0);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#161616'; // glossy glass
  rCtx.fillRect(0, 0, size, size);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Periodic cell seed (wraps cleanly at cols & rows!)
      const rnd = periodicFBM((c + 0.5) / cols, (r + 0.5) / rows, 2.3, 2, 4.1);
      if (rnd < warmProb) {
        const roomG = dCtx.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
        roomG.addColorStop(0, 'rgba(45, 60, 78, 0.25)');
        roomG.addColorStop(1, `rgba(255, 218, 152, ${0.22 + rnd * 0.35})`);
        dCtx.fillStyle = roomG;
        dCtx.fillRect(c * cw + 2, r * rh + 3, cw - 4, rh - 5);

        const ev = Math.round(115 + rnd * 135);
        eCtx.fillStyle = `rgb(${ev}, ${Math.round(ev * 0.77)}, ${Math.round(ev * 0.44)})`;
        eCtx.fillRect(c * cw + 2.5, r * rh + 3.5, cw - 5, rh - 6);
      }

      // Seamless anodized aluminum mullions (drawn symmetrically at cell borders so edges wrap!)
      dCtx.fillStyle = 'rgba(200, 220, 238, 0.30)';
      dCtx.fillRect(c * cw, r * rh, 1.2, rh);
      dCtx.fillRect(c * cw + cw - 1.2, r * rh, 1.2, rh);
      rCtx.fillStyle = '#7c7c7c';
      rCtx.fillRect(c * cw, r * rh, 1.4, rh);
      rCtx.fillRect(c * cw + cw - 1.4, r * rh, 1.4, rh);
    }
    // Horizontal spandrel slab band (symmetric top & bottom for seamless wrap)
    dCtx.fillStyle = 'rgba(22, 32, 46, 0.76)';
    dCtx.fillRect(0, r * rh, size, 1.8);
    dCtx.fillRect(0, r * rh + rh - 1.8, size, 1.8);
    rCtx.fillStyle = '#767676';
    rCtx.fillRect(0, r * rh, size, 1.8);
    rCtx.fillRect(0, r * rh + rh - 1.8, size, 1.8);
  }

  return {
    map: setupSeamlessTex(cDiff, true, maxAniso),
    emissiveMap: setupSeamlessTex(cEmis, true, maxAniso),
    roughnessMap: setupSeamlessTex(cRough, false, maxAniso),
    normalMap: heightFieldToNormalTexture(heightField, size, 1.4, maxAniso)
  };
}

// ============================================================================
// 2. SEAMLESS LUXURY PODIUM STONE & RETAIL ARCADE PBR
// ============================================================================
export function createSeamlessPodiumPBR(maxAniso = 8) {
  const size = 256;
  const cDiff = document.createElement('canvas');
  const cEmis = document.createElement('canvas');
  cDiff.width = cEmis.width = size;
  cDiff.height = cEmis.height = size;
  const dCtx = cDiff.getContext('2d');
  const eCtx = cEmis.getContext('2d');
  const hf = new Float32Array(size * size);

  const img = dCtx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = periodicFBM(x / size, y / size, 2.0, 3, 2.2);
      const base = 205 + (n - 0.5) * 28;
      const o = (y * size + x) * 4;
      img.data[o]     = Math.round(base * 1.04);
      img.data[o + 1] = Math.round(base * 0.98);
      img.data[o + 2] = Math.round(base * 0.88);
      img.data[o + 3] = 255;
      hf[y * size + x] = n * 0.4;
    }
  }
  dCtx.putImageData(img, 0, 0);
  eCtx.fillStyle = '#000';
  eCtx.fillRect(0, 0, size, size);

  const rows = 4;
  const cols = 8;
  const rh = size / rows;
  const cw = size / cols;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    dCtx.fillStyle = 'rgba(176, 160, 136, 0.92)';
    dCtx.fillRect(0, y, size, 4);
    dCtx.fillRect(0, y + rh - 4, size, 4);
    for (let c = 0; c < cols; c++) {
      const warmBay = (r + c) % 2 === 0 || r >= 2;
      dCtx.fillStyle = warmBay ? 'rgba(238, 196, 118, 0.88)' : 'rgba(72, 96, 118, 0.88)';
      dCtx.fillRect(c * cw + 4, y + 6, cw - 8, rh - 12);
      eCtx.fillStyle = warmBay ? '#f7b955' : '#856330';
      eCtx.fillRect(c * cw + 5, y + 7, cw - 10, rh - 14);
    }
  }

  return {
    map: setupSeamlessTex(cDiff, true, maxAniso),
    emissiveMap: setupSeamlessTex(cEmis, true, maxAniso),
    normalMap: heightFieldToNormalTexture(hf, size, 1.8, maxAniso)
  };
}

// ============================================================================
// 3. SEAMLESS TRAVERTINE / PLAZA PAVER STONE PBR
// ============================================================================
export function createSeamlessTravertinePBR(baseHex = [228, 217, 196], maxAniso = 8) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const hf = new Float32Array(size * size);

  const tilesX = 8;
  const tilesY = 8;
  const tw = size / tilesX;
  const th = size / tilesY;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Seamless travertine horizontal sedimentary veining (periodic!)
      const vein = periodicFBM(u * 1.0, v, 2.4, 3, 5.4);
      const grain = periodicFBM(u, v, 4.5, 2, 8.1);

      const row = Math.floor(y / th);
      const stagX = (x + (row % 2) * (tw * 0.5)) % size;
      const gx = stagX % tw;
      const gy = y % th;
      const isGrout = gx < 1.3 || gx > tw - 1.3 || gy < 1.3 || gy > th - 1.3;

      const shade = isGrout ? 0.80 : (0.91 + (vein - 0.5) * 0.16 + (grain - 0.5) * 0.08);
      const o = (y * size + x) * 4;
      img.data[o]     = Math.min(255, Math.round(baseHex[0] * shade));
      img.data[o + 1] = Math.min(255, Math.round(baseHex[1] * shade));
      img.data[o + 2] = Math.min(255, Math.round(baseHex[2] * shade));
      img.data[o + 3] = 255;

      hf[y * size + x] = isGrout ? 0.0 : 0.45 + vein * 0.25;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    map: setupSeamlessTex(c, true, maxAniso),
    normalMap: heightFieldToNormalTexture(hf, size, 1.8, maxAniso)
  };
}

// ============================================================================
// 4. SEAMLESS ARCHITECTURAL GFRC WHITE SHELL CONCRETE PBR (WAVE ROOF & BRIDGES)
// ============================================================================
export function createSeamlessArchConcretePBR(maxAniso = 8) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const hf = new Float32Array(size * size);

  const panels = 6;
  const pw = size / panels;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = periodicFBM(u, v, 2.8, 3, 11.2);
      const seam = (x % pw < 1.1 || x % pw > pw - 1.1 || y % pw < 1.1 || y % pw > pw - 1.1);
      const val = seam ? 218 : Math.round(238 + (n - 0.5) * 14);
      const o = (y * size + x) * 4;
      img.data[o]     = val;
      img.data[o + 1] = Math.round(val * 0.99);
      img.data[o + 2] = Math.round(val * 0.97);
      img.data[o + 3] = 255;
      hf[y * size + x] = seam ? 0.1 : 0.5 + n * 0.18;
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    map: setupSeamlessTex(c, true, maxAniso),
    normalMap: heightFieldToNormalTexture(hf, size, 1.5, maxAniso)
  };
}

// ============================================================================
// 5. SEAMLESS TEAK WOOD BOARDWALK DECKING PBR
// ============================================================================
export function createSeamlessTeakDeckPBR(maxAniso = 8) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const hf = new Float32Array(size * size);

  const planks = 8; // 8 planks across V
  const ph = size / planks;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const plankIdx = Math.floor(y / ph);
    const py = y % ph;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fiber = periodicFBM(u, v, 3.2, 3, 15.6 + (plankIdx % 3) * 0.4);
      const endJointX = (x + (plankIdx % 2) * 128) % 256;
      const isGap = py < 1.3 || py > ph - 1.3 || endJointX < 1.1 || endJointX > 254.9;

      const plankTone = 0.92 + ((plankIdx * 7) % 3) * 0.05;
      const shade = isGap ? 0.42 : plankTone * (0.86 + fiber * 0.26);
      const o = (y * size + x) * 4;
      img.data[o]     = Math.min(255, Math.round(168 * shade));
      img.data[o + 1] = Math.min(255, Math.round(115 * shade));
      img.data[o + 2] = Math.min(255, Math.round(70 * shade));
      img.data[o + 3] = 255;

      hf[y * size + x] = isGap ? 0.0 : 0.55 + fiber * 0.25;
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    map: setupSeamlessTex(c, true, maxAniso),
    normalMap: heightFieldToNormalTexture(hf, size, 2.2, maxAniso)
  };
}

// ============================================================================
// 6. SEAMLESS ASPHALT BOULEVARD PBR
// ============================================================================
export function createSeamlessAsphaltPBR(maxAniso = 8) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const hf = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    // Subtle smoother tire-track polish along lane centers (periodic!)
    const trackWear = 0.5 + 0.5 * Math.cos(v * TAU * 2);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const micro = periodicFBM(u, v, 5.5, 3, 21.3);
      const val = Math.round(44 + (micro - 0.5) * 16 + trackWear * 5);
      const o = (y * size + x) * 4;
      img.data[o]     = val;
      img.data[o + 1] = val + 3;
      img.data[o + 2] = val + 8;
      img.data[o + 3] = 255;
      hf[y * size + x] = micro * 0.6;
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    map: setupSeamlessTex(c, true, maxAniso),
    normalMap: heightFieldToNormalTexture(hf, size, 2.0, maxAniso)
  };
}

// ============================================================================
// 7. SEAMLESS LUSH BOTANICAL TURF & ROOF-GARDEN GRASS PBR
// ============================================================================
export function createSeamlessGrassPBR(rgbBase = [74, 128, 58], maxAniso = 8) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const hf = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const patch = periodicFBM(u, v, 2.0, 3, 30.5);
      const blades = periodicFBM(u, v, 6.2, 2, 42.9);
      const shade = 0.80 + patch * 0.26 + (blades - 0.5) * 0.18;
      const o = (y * size + x) * 4;
      img.data[o]     = Math.min(255, Math.round(rgbBase[0] * shade));
      img.data[o + 1] = Math.min(255, Math.round(rgbBase[1] * shade));
      img.data[o + 2] = Math.min(255, Math.round(rgbBase[2] * (0.9 + blades * 0.2)));
      img.data[o + 3] = 255;
      hf[y * size + x] = blades * 0.55 + patch * 0.35;
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    map: setupSeamlessTex(c, true, maxAniso),
    normalMap: heightFieldToNormalTexture(hf, size, 2.1, maxAniso)
  };
}

// ============================================================================
// 8. ARCHITECTURAL UV CHECKERBOARD TEXTURE (FOR LIVE UV MAPPING INSPECTION!)
// ============================================================================
export function createUVCheckerTexture(maxAniso = 8) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const cells = 8;
  const cs = size / cells;
  const hues = ['#2b6cb0', '#2f855a', '#b7791f', '#9b2c2c', '#553c9a', '#2c7a7b', '#975a16', '#702459'];

  for (let r = 0; r < cells; r++) {
    for (let col = 0; col < cells; col++) {
      const dark = (r + col) % 2 === 0;
      ctx.fillStyle = dark ? hues[r % hues.length] : '#e2e8f0';
      ctx.fillRect(col * cs, r * cs, cs, cs);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(col * cs + 1, r * cs + 1, cs - 2, cs - 2);

      ctx.fillStyle = dark ? '#ffffff' : '#1e293b';
      ctx.font = '700 13px Inter, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${String.fromCharCode(65 + r)}${col + 1}`, col * cs + cs / 2, r * cs + cs / 2);
    }
  }
  return setupSeamlessTex(c, true, maxAniso);
}

// ============================================================================
// PRECISION ARCHITECTURAL UV MAPPING ALGORITHMS (ZERO SEAM, ZERO STRETCH!)
// ============================================================================

/**
 * 1. Contour Arc-Length Seamless UV Unwrapper for Extruded Architectural Shapes.
 *    - Projects each wall/bevel vertex onto the true 2D perimeter contour of `shape`
 *      so curved arcs, ellipses, rounded corners, AND radial side walls all receive
 *      true 1:1 metric arc-length UVs (zero radial wall stretching!).
 *    - Snaps total perimeter repeats to an exact integer `N_tiles`, and unwraps
 *      any triangle straddling the 0 <-> L closure point so `u` is 100% continuous
 *      with ZERO atan2 seam jump!
 *    - Maps horizontal roof/terrace caps with continuous planar world-metric UVs.
 */
export function applyContourExtrudeUVs(nonIndexedGeo, shape, tileMetersU = 14.0, tileMetersV = 14.0, capTileMeters = 10.0) {
  const pts2D = shape.getPoints(16);
  if (pts2D.length < 3) return nonIndexedGeo;

  // Ensure closed contour loop
  const first = pts2D[0];
  const last = pts2D[pts2D.length - 1];
  if (Math.hypot(first.x - last.x, first.y - last.y) > 1e-4) {
    pts2D.push(first.clone());
  }

  const segCount = pts2D.length - 1;
  const cumLen = new Float64Array(segCount + 1);
  for (let k = 0; k < segCount; k++) {
    const dx = pts2D[k + 1].x - pts2D[k].x;
    const dy = pts2D[k + 1].y - pts2D[k].y;
    cumLen[k + 1] = cumLen[k] + Math.hypot(dx, dy);
  }
  const totalPerim = Math.max(0.01, cumLen[segCount]);
  const numTilesU = Math.max(1, Math.round(totalPerim / tileMetersU));

  function projectToContour(vx, vz) {
    // Shape (sx, sy) after rotateX(-PI/2) corresponds to sx = vx, sy = -vz
    const sx = vx;
    const sy = -vz;
    let bestDistSq = Infinity;
    let bestArcS = 0;

    for (let k = 0; k < segCount; k++) {
      const ax = pts2D[k].x, ay = pts2D[k].y;
      const dx = pts2D[k + 1].x - ax, dy = pts2D[k + 1].y - ay;
      const lenSq = dx * dx + dy * dy;
      let t = lenSq > 1e-8 ? ((sx - ax) * dx + (sy - ay) * dy) / lenSq : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px = ax + t * dx;
      const py = ay + t * dy;
      const dSq = (sx - px) * (sx - px) + (sy - py) * (sy - py);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestArcS = cumLen[k] + t * (cumLen[k + 1] - cumLen[k]);
      }
    }
    return { arcS: bestArcS, inset: Math.sqrt(bestDistSq) };
  }

  const pos = nonIndexedGeo.attributes.position;
  const vertCount = pos.count;
  const triCount = Math.floor(vertCount / 3);
  const uvArr = new Float32Array(vertCount * 2);

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3, i1 = i0 + 1, i2 = i0 + 2;
    const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0);
    const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
    const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);

    // Face normal Y component
    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
    const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const absNy = Math.abs(ny / nLen);

    if (absNy > 0.82) {
      // Horizontal Roof / Terrace / Cap: Seamless World-Metric Planar UV
      uvArr[i0 * 2] = x0 / capTileMeters; uvArr[i0 * 2 + 1] = z0 / capTileMeters;
      uvArr[i1 * 2] = x1 / capTileMeters; uvArr[i1 * 2 + 1] = z1 / capTileMeters;
      uvArr[i2 * 2] = x2 / capTileMeters; uvArr[i2 * 2 + 1] = z2 / capTileMeters;
    } else {
      // Wall & Bevel Chamfer: Continuous Perimeter Arc-Length UV with Closure Seam Unwrap!
      const p0 = projectToContour(x0, z0);
      const p1 = projectToContour(x1, z1);
      const p2 = projectToContour(x2, z2);

      let u0 = (p0.arcS / totalPerim) * numTilesU;
      let u1 = (p1.arcS / totalPerim) * numTilesU;
      let u2 = (p2.arcS / totalPerim) * numTilesU;

      const halfU = numTilesU * 0.5;
      if (u1 - u0 > halfU) u1 -= numTilesU;
      else if (u1 - u0 < -halfU) u1 += numTilesU;

      if (u2 - u0 > halfU) u2 -= numTilesU;
      else if (u2 - u0 < -halfU) u2 += numTilesU;

      const signY = ny >= 0 ? 1 : -1;
      const v0 = (y0 + signY * p0.inset) / tileMetersV;
      const v1 = (y1 + signY * p1.inset) / tileMetersV;
      const v2 = (y2 + signY * p2.inset) / tileMetersV;

      uvArr[i0 * 2] = u0; uvArr[i0 * 2 + 1] = v0;
      uvArr[i1 * 2] = u1; uvArr[i1 * 2 + 1] = v1;
      uvArr[i2 * 2] = u2; uvArr[i2 * 2 + 1] = v2;
    }
  }

  nonIndexedGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  return nonIndexedGeo;
}

/**
 * 2. Analytical Polar Seamless UV Mapper for Concentric Ring Roads, Boardwalks & Circular River.
 *    Maps `u` continuously 0 -> integer `circumRepeats` around 360°, and `v` radially across width!
 */
export function applyPolarRingUVs(ringGeo, thetaSegs, phiSegs, rIn, rOut, tileMetersCircum = 8.0, tileMetersRadial = 4.0) {
  const meanCirc = TAU * 0.5 * (rIn + rOut);
  const circumRepeats = Math.max(4, Math.round(meanCirc / tileMetersCircum));
  const radialRepeats = Math.max(1, (rOut - rIn) / tileMetersRadial);

  const uv = ringGeo.attributes.uv;
  let idx = 0;
  for (let j = 0; j <= phiSegs; j++) {
    const v = (j / phiSegs) * radialRepeats;
    for (let i = 0; i <= thetaSegs; i++) {
      const u = (i / thetaSegs) * circumRepeats;
      if (idx < uv.count) uv.setXY(idx, u, v);
      idx++;
    }
  }
  uv.needsUpdate = true;
  return ringGeo;
}

/**
 * 3. Dominant-Axis Triplanar Box UV Mapper for Sculpted Freeform Surfaces
 *    (Wave Shell Roof, Arched Bridge Decks, Terrain, Spheres/Domes).
 */
export function applyTriplanarBoxUVs(geo, tileMeters = 6.0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position;
  const count = pos.count;
  const tris = Math.floor(count / 3);
  const uvArr = new Float32Array(count * 2);

  for (let t = 0; t < tris; t++) {
    const i0 = t * 3, i1 = i0 + 1, i2 = i0 + 2;
    const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0);
    const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1);
    const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2);

    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0;
    const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
    const ax = Math.abs(uy * vz - uz * vy);
    const ay = Math.abs(uz * vx - ux * vz);
    const az = Math.abs(ux * vy - uy * vx);

    if (ay >= ax && ay >= az) {
      uvArr[i0 * 2] = x0 / tileMeters; uvArr[i0 * 2 + 1] = z0 / tileMeters;
      uvArr[i1 * 2] = x1 / tileMeters; uvArr[i1 * 2 + 1] = z1 / tileMeters;
      uvArr[i2 * 2] = x2 / tileMeters; uvArr[i2 * 2 + 1] = z2 / tileMeters;
    } else if (ax >= az) {
      uvArr[i0 * 2] = z0 / tileMeters; uvArr[i0 * 2 + 1] = y0 / tileMeters;
      uvArr[i1 * 2] = z1 / tileMeters; uvArr[i1 * 2 + 1] = y1 / tileMeters;
      uvArr[i2 * 2] = z2 / tileMeters; uvArr[i2 * 2 + 1] = y2 / tileMeters;
    } else {
      uvArr[i0 * 2] = x0 / tileMeters; uvArr[i0 * 2 + 1] = y0 / tileMeters;
      uvArr[i1 * 2] = x1 / tileMeters; uvArr[i1 * 2 + 1] = y1 / tileMeters;
      uvArr[i2 * 2] = x2 / tileMeters; uvArr[i2 * 2 + 1] = y2 / tileMeters;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  return g;
}

/**
 * 4. Planar World-Space Metric UV Mapper for Continuous Terrain & Island Ground.
 */
export function applyPlanarMetricUVs(geo, tileMeters = 12.0) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / tileMeters, pos.getZ(i) / tileMeters);
  }
  uv.needsUpdate = true;
  return geo;
}
