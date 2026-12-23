/* ==========================================================================
   HEARTH — REALISTIC OBLIQUE 2.5D WILDERNESS FLYOVER & MESH BACKGROUND
   - Smooth, unpixelated hillshaded multi-biome terrain with micro-texture
     (deep lakes, winding rivers, wet/dry shores, mossy valleys, pine & autumn
     forests, rocky ridges, snow-dusted peaks) cached in seamless 2D chunks.
   - Slight oblique aerial camera angle with smooth diagonal panning.
   - Simple 3D extruded buildings (cabins, villages with sunlit/shaded gable
     roofs, glowing windows, solar relay roofs, A-frame tents, layered 3D trees).
   - Subtle wispy curving smoke trails from campfires, cabins, and boats.
   - Boats on water with wakes, lights, and subtle smoke + flying relay drones.
   - Brief, less-frequent optical communication laser pulses across the mesh.
   - Synchronized Night (Dark) and Day (Light) modes + Glitch intensity.
   100% pure Canvas 2D, zero external dependencies, CSP-strict.
   ========================================================================== */

(function () {
    'use strict';
    if (window.__HEARTH_GL_ACTIVE__) return;

    const TILE_WORLD = 160;   // World size per cached terrain tile (px)
    const TILE_RES = 64;      // Fast crisp PBR tile resolution (2.25x faster bake than 96x96!)
    const COARSE_RES = 32;    // Exact 2x coarse sampling grid (bit-shift bilinear interpolation!)
    const COARSE_STRIDE = COARSE_RES + 3; // Includes 1-cell border apron for 100% seamless C1 tile slopes!
    const TILT_Y = 0.62;      // Steeper ~38° oblique aerial tilt for strong 3D depth
    const CAM_VX = 6.2;       // Gentle diagonal eastward drift (world px/s)
    const CAM_VY = -15.0;     // Calm scenic northward glide (world px/s, scaled by TILT_Y on screen)
    const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x11223344]).buffer)[0] === 0x44;

    // Precomputed trig & Beer-Lambert absorption LUTs for ultra-fast 60 FPS water physics
    const LUT_BITS = 1024;
    const LUT_MASK = LUT_BITS - 1;
    const LUT_SCALE = LUT_BITS / (Math.PI * 2);
    const SIN_LUT = new Float32Array(LUT_BITS);
    const COS_LUT = new Float32Array(LUT_BITS);
    for (let i = 0; i < LUT_BITS; i++) {
        const a = (i / LUT_BITS) * Math.PI * 2;
        SIN_LUT[i] = Math.sin(a);
        COS_LUT[i] = Math.cos(a);
    }
    const ABSORB_LUT = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
        ABSORB_LUT[i] = Math.exp(-(i / 255) * 3.1);
    }

    // Linear-space PBR & Narkowicz ACES Filmic Tone Mapping LUTs (zero per-pixel Math.pow!)
    const SRGB_TO_LIN = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
        SRGB_TO_LIN[i] = Math.pow(i / 255, 2.2);
    }
    const ACES_LUT_SIZE = 1024;
    const ACES_MAX_HDR = 3.0;
    const ACES_SCALE = (ACES_LUT_SIZE - 1) / ACES_MAX_HDR;
    const ACES_SRGB_LUT = new Uint8Array(ACES_LUT_SIZE);
    for (let i = 0; i < ACES_LUT_SIZE; i++) {
        const v = (i / (ACES_LUT_SIZE - 1)) * ACES_MAX_HDR;
        const aces = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
        const srgb = Math.pow(aces < 0 ? 0 : aces > 1 ? 1 : aces, 1 / 2.2);
        ACES_SRGB_LUT[i] = Math.round(srgb * 255);
    }
    function linToAcesByte(v) {
        if (v <= 0) return 0;
        if (v >= ACES_MAX_HDR) return ACES_SRGB_LUT[ACES_LUT_SIZE - 1];
        return ACES_SRGB_LUT[(v * ACES_SCALE) | 0];
    }

    // Shared physical camera view vector & NW directional sun/moon vectors + halfway vectors
    const PBR_VX = 0;
    const PBR_VY = Math.sqrt(1 - TILT_Y * TILT_Y);
    const PBR_VZ = TILT_Y;
    const SUN_LEN = Math.hypot(-0.54, -0.56, 0.63);
    const SUN_LX = -0.54 / SUN_LEN, SUN_LY = -0.56 / SUN_LEN, SUN_LZ = 0.63 / SUN_LEN;
    const SUN_HL = Math.hypot(SUN_LX + PBR_VX, SUN_LY + PBR_VY, SUN_LZ + PBR_VZ);
    const SUN_HX = (SUN_LX + PBR_VX) / SUN_HL, SUN_HY = (SUN_LY + PBR_VY) / SUN_HL, SUN_HZ = (SUN_LZ + PBR_VZ) / SUN_HL;
    const MOON_LEN = Math.hypot(-0.48, -0.62, 0.62);
    const MOON_LX = -0.48 / MOON_LEN, MOON_LY = -0.62 / MOON_LEN, MOON_LZ = 0.62 / MOON_LEN;
    const MOON_HL = Math.hypot(MOON_LX + PBR_VX, MOON_LY + PBR_VY, MOON_LZ + PBR_VZ);
    const MOON_HX = (MOON_LX + PBR_VX) / MOON_HL, MOON_HY = (MOON_LY + PBR_VY) / MOON_HL, MOON_HZ = (MOON_LZ + PBR_VZ) / MOON_HL;

    // Reusable per-tile coarse terrain scratch grids (3.9x fewer sampleTerrain calls + zero GC!)
    const coarseH = new Float32Array(COARSE_STRIDE * COARSE_STRIDE);
    const coarseM = new Float32Array(COARSE_STRIDE * COARSE_STRIDE);
    const coarseR = new Float32Array(COARSE_STRIDE * COARSE_STRIDE);
    const coarsePatch = new Float32Array(COARSE_STRIDE * COARSE_STRIDE);
    const coarseGrove = new Float32Array(COARSE_STRIDE * COARSE_STRIDE);
    const coarseHx = new Float32Array(COARSE_STRIDE * COARSE_STRIDE);
    const coarseHy = new Float32Array(COARSE_STRIDE * COARSE_STRIDE);
    const coarseSh = new Float32Array(COARSE_STRIDE * COARSE_STRIDE);

    // Fast deterministic 2D hash [0, 1)
    function hash2(ix, iy) {
        let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
        n = (n ^ (n >>> 13)) >>> 0;
        n = Math.imul(n, 1274126177) >>> 0;
        return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
    }

    // Precomputed 256-entry permutation & value LUT (makes valueNoise/fbm/periodicNoise 3-4x faster!)
    const NOISE_PERM = new Uint8Array(512);
    const NOISE_VAL = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
        NOISE_PERM[i] = i;
        NOISE_VAL[i] = hash2(i * 17 + 3, i * 31 + 19);
    }
    for (let i = 255; i > 0; i--) {
        const j = Math.floor(hash2(i * 13 + 7, i * 29 + 5) * (i + 1));
        const tmp = NOISE_PERM[i];
        NOISE_PERM[i] = NOISE_PERM[j];
        NOISE_PERM[j] = tmp;
    }
    for (let i = 0; i < 256; i++) NOISE_PERM[i + 256] = NOISE_PERM[i];

    function smoothstep(t) {
        return t * t * (3 - 2 * t);
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function lerpRGB(c1, c2, t) {
        const k = clamp(t, 0, 1);
        return [
            c1[0] + (c2[0] - c1[0]) * k,
            c1[1] + (c2[1] - c1[1]) * k,
            c1[2] + (c2[2] - c1[2]) * k,
        ];
    }

    function valueNoise(x, y) {
        const ix = Math.floor(x);
        const iy = Math.floor(y);
        const ux = x - ix;
        const uy = y - iy;
        const fx = ux * ux * (3 - 2 * ux);
        const fy = uy * uy * (3 - 2 * uy);
        const xi = ix & 255;
        const yi = iy & 255;
        const p0 = NOISE_PERM[xi];
        const p1 = NOISE_PERM[xi + 1];
        const a = NOISE_VAL[NOISE_PERM[p0 + yi]];
        const b = NOISE_VAL[NOISE_PERM[p1 + yi]];
        const c = NOISE_VAL[NOISE_PERM[p0 + yi + 1]];
        const d = NOISE_VAL[NOISE_PERM[p1 + yi + 1]];
        return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
    }

    function fbm(x, y, octaves) {
        let sum = 0;
        let amp = 0.5;
        let freq = 1;
        let norm = 0;
        for (let i = 0; i < octaves; i++) {
            sum += valueNoise(x * freq, y * freq) * amp;
            norm += amp;
            amp *= 0.5;
            freq *= 2.02;
        }
        return sum / norm;
    }

    // Tileable periodic value noise & fBm for seamless volumetric clouds (period P, power-of-2 LUT fast path)
    function periodicNoise(x, y, p) {
        const fx0 = Math.floor(x);
        const fy0 = Math.floor(y);
        const mask = p - 1;
        const ix0 = fx0 & mask;
        const iy0 = fy0 & mask;
        const ix1 = (ix0 + 1) & mask;
        const iy1 = (iy0 + 1) & mask;
        const ux = x - fx0;
        const uy = y - fy0;
        const fx = ux * ux * (3 - 2 * ux);
        const fy = uy * uy * (3 - 2 * uy);
        const p0 = NOISE_PERM[(ix0 + 131) & 255];
        const p1 = NOISE_PERM[(ix1 + 131) & 255];
        const y0 = (iy0 + 57) & 255;
        const y1 = (iy1 + 57) & 255;
        const a = NOISE_VAL[NOISE_PERM[p0 + y0]];
        const b = NOISE_VAL[NOISE_PERM[p1 + y0]];
        const c = NOISE_VAL[NOISE_PERM[p0 + y1]];
        const d = NOISE_VAL[NOISE_PERM[p1 + y1]];
        return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
    }

    function periodicFbm(u, v, basePeriod, octaves) {
        let sum = 0;
        let amp = 0.5;
        let norm = 0;
        let p = basePeriod;
        for (let i = 0; i < octaves; i++) {
            sum += periodicNoise(u * p, v * p, p) * amp;
            norm += amp;
            amp *= 0.5;
            p *= 2;
        }
        return sum / norm;
    }

    // Continuous multi-biome terrain height + moisture + ridged alpine crags (fast octave budget!)
    function sampleTerrain(wx, wy) {
        const sx = wx * 0.0019;
        const sy = wy * 0.0019;
        const elev = fbm(sx + 14.2, sy + 7.6, 3);
        const moist = fbm(sx * 0.78 + 87.5, sy * 0.78 - 31.2, 2);
        const riverWarp = valueNoise(sx * 0.65 - 19.3, sy * 0.65 + 41.7) * 0.25;
        const riverRaw = Math.abs(fbm(sx * 0.8 + riverWarp - 42.1, sy * 0.8 + 19.8, 2) - 0.5);
        const riverDepth = riverRaw < 0.038 ? smoothstep((0.038 - riverRaw) / 0.038) : 0;
        let height = clamp(elev - riverDepth * 0.36, 0, 1);
        if (height > 0.56) {
            const ridgeW = smoothstep(clamp((height - 0.56) / 0.16, 0, 1));
            const r1 = 1.0 - Math.abs(valueNoise(sx * 4.2 + 5.1, sy * 4.2 - 8.3) * 2.0 - 1.0);
            height = clamp(height + (r1 * r1 * 0.065 - 0.020) * ridgeW, 0, 1);
        }
        return { height, moist, riverDepth };
    }

    // Zero-allocation coarse-grid terrain sampler (fills typed arrays directly for ultra-fast tile builds!)
    function sampleTerrainInto(wx, wy, idx) {
        const sx = wx * 0.0019;
        const sy = wy * 0.0019;
        const elev = fbm(sx + 14.2, sy + 7.6, 3);
        const moist = fbm(sx * 0.78 + 87.5, sy * 0.78 - 31.2, 2);
        const riverWarp = valueNoise(sx * 0.65 - 19.3, sy * 0.65 + 41.7) * 0.25;
        const riverRaw = Math.abs(fbm(sx * 0.8 + riverWarp - 42.1, sy * 0.8 + 19.8, 2) - 0.5);
        const riverDepth = riverRaw < 0.038 ? smoothstep((0.038 - riverRaw) / 0.038) : 0;
        let height = clamp(elev - riverDepth * 0.36, 0, 1);
        if (height > 0.56) {
            const ridgeW = smoothstep(clamp((height - 0.56) / 0.16, 0, 1));
            const r1 = 1.0 - Math.abs(valueNoise(sx * 4.2 + 5.1, sy * 4.2 - 8.3) * 2.0 - 1.0);
            height = clamp(height + (r1 * r1 * 0.065 - 0.020) * ridgeW, 0, 1);
        }
        coarseH[idx] = height;
        coarseM[idx] = moist;
        coarseR[idx] = riverDepth;
        coarsePatch[idx] = valueNoise(wx * 0.016 + 31.4, wy * 0.016 - 17.2) - 0.5;
        coarseGrove[idx] = valueNoise(wx * 0.009 - 12.1, wy * 0.009 + 24.8);
    }

    // Pre-extracted 128x128 seamless PBR ground material swatches (0=grass, 1=forest, 2=sand, 3=rock)
    // Populated asynchronously when hearth_ground.webp loads (28 KB), with instant procedural fallback!
    const GMAT_SIZE = 128;
    const GMAT_MASK = GMAT_SIZE - 1;
    let groundReady = false;
    const gMatR = [new Uint8Array(GMAT_SIZE * GMAT_SIZE), new Uint8Array(GMAT_SIZE * GMAT_SIZE), new Uint8Array(GMAT_SIZE * GMAT_SIZE), new Uint8Array(GMAT_SIZE * GMAT_SIZE)];
    const gMatG = [new Uint8Array(GMAT_SIZE * GMAT_SIZE), new Uint8Array(GMAT_SIZE * GMAT_SIZE), new Uint8Array(GMAT_SIZE * GMAT_SIZE), new Uint8Array(GMAT_SIZE * GMAT_SIZE)];
    const gMatB = [new Uint8Array(GMAT_SIZE * GMAT_SIZE), new Uint8Array(GMAT_SIZE * GMAT_SIZE), new Uint8Array(GMAT_SIZE * GMAT_SIZE), new Uint8Array(GMAT_SIZE * GMAT_SIZE)];
    const gMatH = [new Float32Array(GMAT_SIZE * GMAT_SIZE), new Float32Array(GMAT_SIZE * GMAT_SIZE), new Float32Array(GMAT_SIZE * GMAT_SIZE), new Float32Array(GMAT_SIZE * GMAT_SIZE)];
    const gMatNx = [new Float32Array(GMAT_SIZE * GMAT_SIZE), new Float32Array(GMAT_SIZE * GMAT_SIZE), new Float32Array(GMAT_SIZE * GMAT_SIZE), new Float32Array(GMAT_SIZE * GMAT_SIZE)];
    const gMatNy = [new Float32Array(GMAT_SIZE * GMAT_SIZE), new Float32Array(GMAT_SIZE * GMAT_SIZE), new Float32Array(GMAT_SIZE * GMAT_SIZE), new Float32Array(GMAT_SIZE * GMAT_SIZE)];

    function extractGroundMaterials(img) {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 256;
        const gCtx = c.getContext('2d');
        gCtx.drawImage(img, 0, 0, 256, 256);
        let pxData;
        try {
            pxData = gCtx.getImageData(0, 0, 256, 256).data;
        } catch (_) {
            return false;
        }
        // Quadrants: 0=grass (0,0), 1=forest (128,0), 2=sand (0,128), 3=rock (128,128)
        const offsets = [[0, 0], [128, 0], [0, 128], [128, 128]];
        for (let m = 0; m < 4; m++) {
            const ox = offsets[m][0];
            const oy = offsets[m][1];
            const rArr = gMatR[m], gArr = gMatG[m], bArr = gMatB[m], hArr = gMatH[m];
            let minL = 255, maxL = 0;
            for (let y = 0; y < GMAT_SIZE; y++) {
                const srcRow = (oy + y) * 256 + ox;
                const dstRow = y * GMAT_SIZE;
                for (let x = 0; x < GMAT_SIZE; x++) {
                    const si = (srcRow + x) * 4;
                    const r = pxData[si], g = pxData[si + 1], b = pxData[si + 2];
                    const di = dstRow + x;
                    rArr[di] = r;
                    gArr[di] = g;
                    bArr[di] = b;
                    const lum = r * 0.299 + g * 0.587 + b * 0.114;
                    hArr[di] = lum;
                    if (lum < minL) minL = lum;
                    if (lum > maxL) maxL = lum;
                }
            }
            const invRange = 1 / Math.max(1, maxL - minL);
            for (let i = 0; i < hArr.length; i++) {
                hArr[i] = (hArr[i] - minL) * invRange;
            }
            // Compute periodic central-difference micro-normal slopes for crisp NW sunlit surface relief!
            const nxArr = gMatNx[m], nyArr = gMatNy[m];
            for (let y = 0; y < GMAT_SIZE; y++) {
                const row = y * GMAT_SIZE;
                const rowM = ((y - 1) & GMAT_MASK) * GMAT_SIZE;
                const rowP = ((y + 1) & GMAT_MASK) * GMAT_SIZE;
                for (let x = 0; x < GMAT_SIZE; x++) {
                    const xm = (x - 1) & GMAT_MASK;
                    const xp = (x + 1) & GMAT_MASK;
                    nxArr[row + x] = (hArr[row + xp] - hArr[row + xm]) * 0.5;
                    nyArr[row + x] = (hArr[rowP + x] - hArr[rowM + x]) * 0.5;
                }
            }
        }
        groundReady = true;
        return true;
    }

    // AAA Isometric Ground Shader: Height-based PBR material splatmapping (Manor Lords / Anno 1800 style!)
    // Combines 4 seamless photogrammetric ground swatches with dual-scale stochastic anti-tiling,
    // height-lerp transitions, micro-normal relief lighting, hydraulic slope erosion & macro-noise harmony.
    function shadeTerrainCell(wx, wy, h, m, rv, hx, hy, patch, grove, relShadow, isDay, out) {
        if (h < 0.365) {
            // Subtle warm sandy/pebbly riverbed visible through translucent shallow littoral water!
            const t = clamp((h - 0.18) / 0.185, 0, 1);
            const k = t * t * (3 - 2 * t);
            if (groundReady) {
                const si = (Math.floor(wy * 0.9) & GMAT_MASK) * GMAT_SIZE + (Math.floor(wx * 0.9) & GMAT_MASK);
                const sr = gMatR[2][si], sg = gMatG[2][si], sb = gMatB[2][si];
                const bedR = isDay ? sr * 0.72 : sr * 0.14;
                const bedG = isDay ? sg * 0.78 : sg * 0.19;
                const bedB = isDay ? sb * 0.70 : sb * 0.20;
                out[0] = clamp((isDay ? 20 : 5) + (bedR - (isDay ? 20 : 5)) * k, 0, 255);
                out[1] = clamp((isDay ? 60 : 15) + (bedG - (isDay ? 60 : 15)) * k, 0, 255);
                out[2] = clamp((isDay ? 84 : 23) + (bedB - (isDay ? 84 : 23)) * k, 0, 255);
            } else {
                const bedGrain = (valueNoise(wx * 0.24, wy * 0.24) - 0.5) * (isDay ? 18 : 6);
                out[0] = clamp((isDay ? 22 : 6) + ((isDay ? 114 : 20) - (isDay ? 22 : 6)) * k + bedGrain, 0, 255);
                out[1] = clamp((isDay ? 62 : 16) + ((isDay ? 118 : 28) - (isDay ? 62 : 16)) * k + bedGrain, 0, 255);
                out[2] = clamp((isDay ? 86 : 24) + ((isDay ? 98 : 26) - (isDay ? 86 : 24)) * k + bedGrain * 0.7, 0, 255);
            }
            out[3] = Math.max(1, Math.min(255, Math.round(((0.365 - h) / 0.24) * 255)));
            return;
        }

        const slopeMag = Math.sqrt(hx * hx + hy * hy);

        if (groundReady) {
            // Dual-scale rotated stochastic UVs eliminate visible repeating texture grids!
            const u0 = Math.floor(wx * 0.92) & GMAT_MASK;
            const v0 = Math.floor(wy * 0.92) & GMAT_MASK;
            const i0 = v0 * GMAT_SIZE + u0;
            const u1 = Math.floor(wy * 0.58 + 47) & GMAT_MASK;
            const v1 = Math.floor(-wx * 0.58 + 83) & GMAT_MASK;
            const i1 = v1 * GMAT_SIZE + u1;
            const sMix = clamp(0.32 + patch * 0.36, 0.14, 0.52);
            const sKeep = 1 - sMix;

            // Compute biome splat weights: Sand (2), Grass (0), Forest Floor (1), Alpine Rock (3), Snow (4)
            let wSand = 0, wGrass = 0, wForest = 0, wRock = 0, wSnow = 0;

            if (h < 0.415) {
                const shoreT = clamp((h - 0.365) / 0.050, 0, 1);
                wSand = (1 - smoothstep(shoreT)) * (1 - clamp(rv * 0.75, 0, 0.55));
                wGrass = 1 - wSand;
            } else if (h < 0.64) {
                wGrass = 1.0;
            } else {
                const alpT = smoothstep(clamp((h - 0.62) / 0.10, 0, 1));
                wRock = alpT;
                wGrass = 1 - alpT;
            }

            // Lush woodland moss & leaf-litter floor beneath forest groves and moist river valleys
            if (wGrass > 0.02) {
                const fMask = clamp((grove - 0.44) * 1.9 + (m - 0.46) * 1.15 + rv * 0.65, 0, 0.92);
                wForest = wGrass * fMask;
                wGrass -= wForest;
            }

            // Steep hillsides & mountain crags expose fractured cliff strata (Manor Lords / Anno slope splat)
            if (slopeMag > 0.0082) {
                const slopeRock = clamp((slopeMag - 0.0082) / 0.0115, 0, 0.92);
                wRock = Math.max(wRock, slopeRock);
                const rem = 1 - slopeRock;
                wGrass *= rem;
                wForest *= rem;
                wSand *= rem;
            }

            // High alpine snow settles into gentler hollows & rock crevices while jagged granite crags punch through!
            if (h > 0.742) {
                wSnow = clamp(smoothstep(clamp((h - 0.742) / 0.11, 0, 1)) - slopeMag * 21.0, 0, 0.92);
                const rem = 1 - wSnow;
                wRock *= rem;
                wGrass *= rem;
                wForest *= rem;
            }

            // Sample active PBR material swatches & perform true height-based blending (hard rocks/pebbles break through!)
            let e0 = -1, e1 = -1, e2 = -1, e3 = -1, e4 = -1;
            let r0 = 0, g0 = 0, b0 = 0, nx0 = 0, ny0 = 0;
            let r1 = 0, g1 = 0, b1 = 0, nx1 = 0, ny1 = 0;
            let r2 = 0, g2 = 0, b2 = 0, nx2 = 0, ny2 = 0;
            let r3 = 0, g3 = 0, b3 = 0, nx3 = 0, ny3 = 0;

            if (wGrass > 0.01) {
                r0 = gMatR[0][i0] * sKeep + gMatR[0][i1] * sMix;
                g0 = gMatG[0][i0] * sKeep + gMatG[0][i1] * sMix;
                b0 = gMatB[0][i0] * sKeep + gMatB[0][i1] * sMix;
                nx0 = gMatNx[0][i0] * sKeep + gMatNx[0][i1] * sMix;
                ny0 = gMatNy[0][i0] * sKeep + gMatNy[0][i1] * sMix;
                const mh = gMatH[0][i0] * sKeep + gMatH[0][i1] * sMix;
                e0 = wGrass + (mh - 0.5) * 0.28;
            }
            if (wForest > 0.01) {
                r1 = gMatR[1][i0] * sKeep + gMatR[1][i1] * sMix;
                g1 = gMatG[1][i0] * sKeep + gMatG[1][i1] * sMix;
                b1 = gMatB[1][i0] * sKeep + gMatB[1][i1] * sMix;
                nx1 = gMatNx[1][i0] * sKeep + gMatNx[1][i1] * sMix;
                ny1 = gMatNy[1][i0] * sKeep + gMatNy[1][i1] * sMix;
                const mh = gMatH[1][i0] * sKeep + gMatH[1][i1] * sMix;
                e1 = wForest + (mh - 0.5) * 0.30;
            }
            if (wSand > 0.01) {
                r2 = gMatR[2][i0] * sKeep + gMatR[2][i1] * sMix;
                g2 = gMatG[2][i0] * sKeep + gMatG[2][i1] * sMix;
                b2 = gMatB[2][i0] * sKeep + gMatB[2][i1] * sMix;
                nx2 = gMatNx[2][i0] * sKeep + gMatNx[2][i1] * sMix;
                ny2 = gMatNy[2][i0] * sKeep + gMatNy[2][i1] * sMix;
                const mh = gMatH[2][i0] * sKeep + gMatH[2][i1] * sMix;
                e2 = wSand + (mh - 0.5) * 0.34;
            }
            if (wRock > 0.01) {
                r3 = gMatR[3][i0] * sKeep + gMatR[3][i1] * sMix;
                g3 = gMatG[3][i0] * sKeep + gMatG[3][i1] * sMix;
                b3 = gMatB[3][i0] * sKeep + gMatB[3][i1] * sMix;
                nx3 = gMatNx[3][i0] * sKeep + gMatNx[3][i1] * sMix;
                ny3 = gMatNy[3][i0] * sKeep + gMatNy[3][i1] * sMix;
                const mh = gMatH[3][i0] * sKeep + gMatH[3][i1] * sMix;
                // Rocks break crisply through grass & snow along raised fracture ridges!
                e3 = wRock + (mh - 0.45) * 0.44;
            }
            if (wSnow > 0.01) {
                const rockCrevice = 1 - (gMatH[3][i0] * sKeep + gMatH[3][i1] * sMix);
                e4 = wSnow + (rockCrevice - 0.5) * 0.38;
            }

            let maxE = e0;
            if (e1 > maxE) maxE = e1;
            if (e2 > maxE) maxE = e2;
            if (e3 > maxE) maxE = e3;
            if (e4 > maxE) maxE = e4;
            const depthWin = 0.24;
            const bW0 = e0 > maxE - depthWin ? e0 - (maxE - depthWin) : 0;
            const bW1 = e1 > maxE - depthWin ? e1 - (maxE - depthWin) : 0;
            const bW2 = e2 > maxE - depthWin ? e2 - (maxE - depthWin) : 0;
            const bW3 = e3 > maxE - depthWin ? e3 - (maxE - depthWin) : 0;
            const bW4 = e4 > maxE - depthWin ? e4 - (maxE - depthWin) : 0;
            const wSum = bW0 + bW1 + bW2 + bW3 + bW4 + 1e-5;
            const invW = 1 / wSum;

            // Wind-sculpted alpine snowdrift grain (toned naturally so Day snow never blows out to flat white!)
            const snowDrift = (gMatH[2][i0] * sKeep + gMatH[2][i1] * sMix) - 0.5;
            const snowR = 194 + snowDrift * 26;
            const snowG = 202 + snowDrift * 24;
            const snowB = 212 + snowDrift * 20;
            const snx = (gMatNx[2][i0] * sKeep + gMatNx[2][i1] * sMix) * 0.85;
            const sny = (gMatNy[2][i0] * sKeep + gMatNy[2][i1] * sMix) * 0.85;
            let r = (r0 * bW0 + r1 * bW1 + r2 * bW2 + r3 * bW3 + snowR * bW4) * invW;
            let g = (g0 * bW0 + g1 * bW1 + g2 * bW2 + g3 * bW3 + snowG * bW4) * invW;
            let b = (b0 * bW0 + b1 * bW1 + b2 * bW2 + b3 * bW3 + snowB * bW4) * invW;
            const mNx = (nx0 * bW0 + nx1 * bW1 + nx2 * bW2 + nx3 * bW3 + snx * bW4) * invW;
            const mNy = (ny0 * bW0 + ny1 * bW1 + ny2 * bW2 + ny3 * bW3 + sny * bW4) * invW;

            // Macro-noise natural meadow warmth / highland coolness modulation (breaks any large-scale uniformity!)
            const macroShift = patch * 0.22 + (m - 0.5) * -0.14;
            if (bW0 > 0) {
                const gm = bW0 * invW;
                r *= 1 + macroShift * 0.55 * gm;
                g *= 1 + (0.06 + macroShift * 0.24) * gm;
                b *= 1 - 0.06 * gm;
            }

            // Damp wet-sand / wet-earth shoreline rim right at the water's edge (darkens albedo + drops roughness!)
            let wetK = 0;
            if (h < 0.378) {
                wetK = 1 - (h - 0.365) / 0.013;
                const dark = 1 - wetK * 0.42;
                r *= dark;
                g *= dark * 0.98;
                b *= dark * 0.92;
            }

            // Subtle sedimentary cliff strata & hydraulic erosion scree streaks on steep alpine flanks
            if (h > 0.58 && bW3 > 0) {
                const strata = SIN_LUT[((h * 115 + patch * 3.5) * LUT_SCALE) & LUT_MASK] * 0.11 * (bW3 * invW);
                const erode = slopeMag > 0.012 ? clamp((slopeMag - 0.012) * 18, 0, 0.24) : 0;
                const rk = 1 + strata - erode;
                r *= rk;
                g *= rk;
                b *= rk * 1.02;
            }

            // === LINEAR-SPACE PHYSICALLY-BASED TERRAIN LIGHTING ===
            // 1. Convert blended material albedo from sRGB -> Linear Radiance
            const albR = SRGB_TO_LIN[r > 255 ? 255 : r < 0 ? 0 : (r | 0)];
            const albG = SRGB_TO_LIN[g > 255 ? 255 : g < 0 ? 0 : (g | 0)];
            const albB = SRGB_TO_LIN[b > 255 ? 255 : b < 0 ? 0 : (b | 0)];

            // 2. Construct true 3D surface normal from macro terrain slope + PBR micro-normal map
            const rawNx = -(hx * 42.0 + mNx * 0.58);
            const rawNy = -(hy * 42.0 + mNy * 0.58);
            const invN = 1 / Math.sqrt(rawNx * rawNx + rawNy * rawNy + 1.0);
            const nx = rawNx * invN;
            const ny = rawNy * invN;
            const nz = invN;

            // 3. Per-material physical roughness (wet sand: 0.22, snow: 0.34, granite: 0.58, forest: 0.86, grass: 0.90)
            const sandRough = 0.76 - wetK * 0.54;
            const rough = (0.90 * bW0 + 0.86 * bW1 + sandRough * bW2 + 0.58 * bW3 + 0.34 * bW4) * invW;

            // 4. Split-temperature two-source physical irradiance:
            //    Direct warm golden NW Sun (or cool silver Moon) + Cool Rayleigh Sky Hemisphere + Earth Bounce
            const lx = isDay ? SUN_LX : MOON_LX;
            const ly = isDay ? SUN_LY : MOON_LY;
            const lz = isDay ? SUN_LZ : MOON_LZ;
            const hxV = isDay ? SUN_HX : MOON_HX;
            const hyV = isDay ? SUN_HY : MOON_HY;
            const hzV = isDay ? SUN_HZ : MOON_HZ;

            let ndl = nx * lx + ny * ly + nz * lz;
            if (ndl < 0) ndl = 0;
            const sunVis = 1.0 - relShadow * (isDay ? 0.82 : 0.72);
            const direct = ndl * sunVis;
            const cavityAO = clamp(1.0 - slopeMag * 8.5, 0.58, 1.0);
            const hemi = (0.42 + 0.58 * nz) * cavityAO;

            let radR, radG, radB;
            if (isDay) {
                // Warm afternoon 5100K Sun vs. Cool Rayleigh Blue Sky Hemisphere + Mossy Earth Bounce!
                const bounce = (0.5 - 0.5 * ny) * (1.0 - ndl * 0.55) * cavityAO;
                const irrR = direct * 1.08 + hemi * 0.17 + bounce * 0.08;
                const irrG = direct * 0.92 + hemi * 0.25 + bounce * 0.10;
                const irrB = direct * 0.68 + hemi * 0.39 + bounce * 0.05;
                radR = albR * irrR;
                radG = albG * irrG;
                radB = albB * irrB;
            } else {
                // Cool silver-cyan Moonlight vs. Deep Indigo Night-Sky Hemisphere!
                const irrR = direct * 0.11 + hemi * 0.020;
                const irrG = direct * 0.18 + hemi * 0.042;
                const irrB = direct * 0.29 + hemi * 0.078;
                radR = albR * irrR;
                radG = albG * irrG;
                radB = albB * irrB;
            }

            // 5. Cook-Torrance GGX Microfacet Specular + Schlick Fresnel (glistening wet sand, snow & granite facets!)
            if (direct > 0.01 && rough < 0.72) {
                let ndh = nx * hxV + ny * hyV + nz * hzV;
                if (ndh > 0) {
                    const a = rough * rough;
                    const a2 = a * a;
                    const denom = ndh * ndh * (a2 - 1.0) + 1.0;
                    const D = a2 / (3.14159 * denom * denom);
                    let ndv = nx * PBR_VX + ny * PBR_VY + nz * PBR_VZ;
                    if (ndv < 0) ndv = 0; else if (ndv > 1) ndv = 1;
                    const om = 1 - ndv;
                    const om2 = om * om;
                    const F = 0.04 + 0.96 * (om2 * om2 * om);
                    const spec = Math.min(0.42, D * F * direct * (isDay ? 0.22 : 0.09));
                    if (isDay) {
                        radR += spec * 1.10;
                        radG += spec * 0.98;
                        radB += spec * 0.80;
                    } else {
                        radR += spec * 0.55;
                        radG += spec * 0.78;
                        radB += spec * 1.00;
                    }
                }
            }

            // 6. Beer-Lambert Wavelength-Dependent Rayleigh Aerial Perspective (low valleys sit in soft depth haze!)
            const airDepth = clamp((0.76 - h) * 0.44, 0, 0.20);
            if (airDepth > 0.005) {
                const tR = 1.0 - airDepth * 0.36;
                const tG = 1.0 - airDepth * 0.54;
                const tB = 1.0 - airDepth * 0.84;
                const fogR = isDay ? 0.14 : 0.008;
                const fogG = isDay ? 0.21 : 0.022;
                const fogB = isDay ? 0.30 : 0.040;
                radR = radR * tR + fogR * (1.0 - tR);
                radG = radG * tG + fogG * (1.0 - tG);
                radB = radB * tB + fogB * (1.0 - tB);
            }

            // 7. ACES Filmic Tone Mapping + Gamma 2.2 Encode (zero harsh clipping, velvety filmic shadows!)
            out[0] = linToAcesByte(radR);
            out[1] = linToAcesByte(radG);
            out[2] = linToAcesByte(radB);
            out[3] = 0;
            return;
        }

        const grain1 = valueNoise(wx * 0.16, wy * 0.19) - 0.5;
        const grain2 = valueNoise(wx * 0.42, wy * 0.46) - 0.5;
        const tex = grain1 * 0.62 + grain2 * 0.38;

        let r, g, b;
        if (h < 0.402) {
            const t = (h - 0.365) / 0.037;
            if (t < 0.26) {
                // Darkened damp wet-sand / wet-earth shoreline rim (Manor Lords / AoE2 DE realism!)
                const k = t / 0.26;
                r = isDay ? 76 + 68 * k : 11 + 12 * k;
                g = isDay ? 70 + 60 * k : 16 + 13 * k;
                b = isDay ? 54 + 46 * k : 15 + 11 * k;
            } else if (t < 0.62) {
                const k = (t - 0.26) / 0.36;
                r = isDay ? 144 + 38 * k : 23 + 12 * k;
                g = isDay ? 130 + 36 * k : 29 + 10 * k;
                b = isDay ? 100 + 30 * k : 26 + 7 * k;
            } else {
                const k = (t - 0.62) / 0.38;
                r = isDay ? 182 - 86 * k : 35 - 18 * k;
                g = isDay ? 166 - 44 * k : 39 - 6 * k;
                b = isDay ? 130 - 58 * k : 33 - 10 * k;
            }
            if (rv > 0.05) {
                const rk = clamp(rv * 1.4, 0, 0.72);
                r += ((isDay ? 104 : 18) - r) * rk;
                g += ((isDay ? 112 : 30) - g) * rk;
                b += ((isDay ? 74 : 22) - b) * rk;
            }
        } else if (h < 0.64) {
            if (m > 0.48) {
                const k = clamp((m - 0.48) / 0.26, 0, 1);
                r = isDay ? 102 - 42 * k : 18 - 5 * k;
                g = isDay ? 128 - 32 * k : 36 - 7 * k;
                b = isDay ? 70 - 12 * k : 24 - 4 * k;
            } else {
                const k = clamp((m - 0.24) / 0.24, 0, 1);
                r = isDay ? 138 - 36 * k : 27 - 9 * k;
                g = isDay ? 128 : 32 + 4 * k;
                b = isDay ? 80 - 10 * k : 23 + 1 * k;
            }
            if (grove > 0.52 && m > 0.42) {
                const gk = clamp((grove - 0.52) * 1.6, 0, 0.58);
                r += ((isDay ? 44 : 9) - r) * gk;
                g += ((isDay ? 78 : 23) - g) * gk;
                b += ((isDay ? 48 : 16) - b) * gk;
            }
            const hk = clamp(patch * 0.6 + 0.12, 0, 0.30);
            r += ((isDay ? 116 : 21) - r) * hk;
            g += ((isDay ? 108 : 28) - g) * hk;
            b += ((isDay ? 70 : 22) - b) * hk;

            if (slopeMag > 0.0095) {
                const sk = clamp((slopeMag - 0.0095) / 0.013, 0, 0.72);
                r += ((isDay ? 108 : 25) - r) * sk;
                g += ((isDay ? 104 : 31) - g) * sk;
                b += ((isDay ? 96 : 31) - b) * sk;
            }
            if (h > 0.56) {
                const ek = clamp((h - 0.56) / 0.08, 0, 1) * 0.60;
                r += ((isDay ? 76 : 15) - r) * ek;
                g += ((isDay ? 90 : 25) - g) * ek;
                b += ((isDay ? 66 : 21) - b) * ek;
            }
        } else if (h < 0.76) {
            const k = smoothstep((h - 0.64) / 0.12);
            const strata = SIN_LUT[((h * 110 + grain1 * 4.0) * LUT_SCALE) & LUT_MASK] * 0.5;
            r = (isDay ? 78 + 40 * k : 16 + 12 * k) + strata * (isDay ? 12 : 5);
            g = (isDay ? 88 + 27 * k : 25 + 10 * k) + strata * (isDay ? 11 : 5);
            b = (isDay ? 68 + 40 * k : 22 + 14 * k) + strata * (isDay ? 10 : 5);
        } else {
            const snowCover = clamp(smoothstep(clamp((h - 0.76) / 0.11, 0, 1)) - slopeMag * 14, 0, 1);
            r = isDay ? 122 + 100 * snowCover : 30 + 30 * snowCover;
            g = isDay ? 122 + 107 * snowCover : 39 + 37 * snowCover;
            b = isDay ? 116 + 114 * snowCover : 41 + 43 * snowCover;
        }

        const slopeShade = clamp((-hx * 44.0 - hy * 36.0), -0.44, 0.44);
        const shadeFactor = 1.0 + slopeShade * (isDay ? 0.98 : 0.86);
        const texAmp = h > 0.64 ? (isDay ? 28 : 15) : (isDay ? 18 : 9);

        out[0] = clamp(r * shadeFactor + tex * texAmp + patch * (isDay ? 9 : 4), 0, 255);
        out[1] = clamp(g * shadeFactor + tex * texAmp + patch * (isDay ? 10 : 5), 0, 255);
        out[2] = clamp(b * shadeFactor + tex * texAmp * 0.9 + patch * (isDay ? 6 : 4), 0, 255);
        out[3] = 0;
    }

    function initFlyover() {
        const canvas = document.getElementById('hearth-flyover');
        if (!canvas) return;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;

        const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        let width = 0;
        let height = 0;
        let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        let camX = 4200;
        let camY = 9800;
        let currentThemeMode = document.body.getAttribute('data-theme') || 'night';

        // 2D tile cache: key "tx,ty" -> { canvas, waterDepth, hasWater, tx, ty, isDay, trees, settlements }
        const tileCache = new Map();
        const cableFlashes = new Map();
        const boats = [];
        const drones = [];
        const smokePuffs = [];
        const lasers = [];
        const pings = [];
        const birds = [];
        const spawnedWaterTiles = new Set();

        // Dynamic physics-based 5-layer 3D volumetric cloud simulation
        // (Schneider-Vos Perlin-Worley cumulus + curl advection + front-to-back Beer-Lambert multi-scattering + ACES)
        const CLOUD_LUT_SIZE = 128;
        const CLOUD_LUT_MASK = CLOUD_LUT_SIZE - 1;
        const CLOUD_SIM_W = 352;
        const CLOUD_SIM_H = 220;
        const CLOUD_PAD = 22;
        const CLOUD_WIND_X = 13.0;
        const CLOUD_WIND_Y = 4.6;
        let cloudLutsReady = false;
        let cloudMacroLUT = null;
        let cloudBillowLUT = null;
        let cloudDetailLUT = null;
        let cloudCurlXLUT = null;
        let cloudCurlYLUT = null;
        let cloudCirrusLUT = null;

        const cloudTopCanvas = document.createElement('canvas');
        cloudTopCanvas.width = CLOUD_SIM_W;
        cloudTopCanvas.height = CLOUD_SIM_H;
        const cloudTopCtx = cloudTopCanvas.getContext('2d');
        const cloudTopImg = cloudTopCtx.createImageData(CLOUD_SIM_W, CLOUD_SIM_H);
        const cloudTopBuf32 = new Uint32Array(cloudTopImg.data.buffer);

        const cloudShadowCanvas = document.createElement('canvas');
        cloudShadowCanvas.width = CLOUD_SIM_W;
        cloudShadowCanvas.height = CLOUD_SIM_H;
        const cloudShadowCtx = cloudShadowCanvas.getContext('2d');
        const cloudShadowImg = cloudShadowCtx.createImageData(CLOUD_SIM_W, CLOUD_SIM_H);
        const cloudShadowBuf32 = new Uint32Array(cloudShadowImg.data.buffer);

        const CLOUD_SIM_N = CLOUD_SIM_W * CLOUD_SIM_H;
        const cloudSimDens = new Float32Array(CLOUD_SIM_N);
        const cloudSlice0 = new Float32Array(CLOUD_SIM_N);
        const cloudSlice1 = new Float32Array(CLOUD_SIM_N);
        const cloudSlice2 = new Float32Array(CLOUD_SIM_N);
        const cloudSlice3 = new Float32Array(CLOUD_SIM_N);
        const cloudSlice4 = new Float32Array(CLOUD_SIM_N);
        let cloudSimDirty = true;
        let cloudSimFrameIdx = 0;
        let lastCloudCamX = 0;
        let lastCloudCamY = 0;
        let lastCloudT = 0;
        let lastCloudW = 1280;
        let lastCloudH = 800;

        // Photorealistic 2.5D aerial sprite atlas (128 KB WebP, 20 hand-extracted diorama assets!)
        // Automatically pre-bakes moonlit Night + horizontally flipped atlases on load for zero-cost 60 FPS blits.
        const ATLAS_W = 720;
        const ATLAS_H = 464;
        const ATLAS_RECTS = {
            bld_townhouse:   [4,   4,   142, 144],
            bld_spire:       [150, 4,   64,  144],
            bld_greenhouse:  [218, 4,   144, 133],
            bld_workshop:    [366, 4,   144, 129],
            bld_cabin:       [514, 4,   144, 126],
            bld_longhouse:   [4,   152, 144, 116],
            tree_spruce:     [152, 152, 73,  112],
            tree_birch:      [229, 152, 78,  112],
            tree_autumn:     [311, 152, 109, 112],
            boat_sail:       [424, 152, 105, 112],
            tree_pine:       [533, 152, 112, 110],
            tree_willow:     [4,   272, 112, 106],
            tree_oak:        [120, 272, 112, 100],
            camp_flag:       [236, 272, 65,  96],
            camp_tent_bell:  [305, 272, 96,  79],
            drone_quad:      [405, 272, 112, 79],
            drone_solar:     [521, 272, 112, 79],
            camp_tent_ridge: [4,   382, 96,  78],
            camp_firepit:    [104, 382, 96,  73],
            boat_tug:        [204, 382, 112, 73],
        };
        let atlasReady = false;
        let atlasRawImg = null;
        let atlasDay = null;
        let atlasNight = null;
        let atlasDayFlip = null;
        let atlasNightFlip = null;

        function ensureAtlasTheme(isDay) {
            if (!atlasRawImg) return;
            if (isDay) {
                if (atlasDay) return;
                const dc = document.createElement('canvas');
                dc.width = ATLAS_W;
                dc.height = ATLAS_H;
                const dCtx = dc.getContext('2d');
                dCtx.drawImage(atlasRawImg, 0, 0);
                try {
                    // Unified Linear-PBR split-temperature Day grade + ACES Filmic tone mapping!
                    // Warm golden NW highlights, cool Rayleigh sky-tinted shadows — 100% matched to terrain!
                    const dImg = dCtx.getImageData(0, 0, ATLAS_W, ATLAS_H);
                    const dd = dImg.data;
                    for (let i = 0; i < dd.length; i += 4) {
                        if (dd[i + 3] === 0) continue;
                        const lr = SRGB_TO_LIN[dd[i]];
                        const lg = SRGB_TO_LIN[dd[i + 1]];
                        const lb = SRGB_TO_LIN[dd[i + 2]];
                        const lum = lr * 0.3 + lg * 0.59 + lb * 0.11;
                        // Bright sunlit facets get warm golden sun; darker shaded facets pick up cool azure sky fill
                        const sunW = clamp(lum * 2.4, 0, 1);
                        const skyW = 1.0 - sunW;
                        dd[i]     = linToAcesByte(lr * (0.98 * sunW + 0.64 * skyW) + 0.005 * skyW);
                        dd[i + 1] = linToAcesByte(lg * (0.92 * sunW + 0.78 * skyW) + 0.009 * skyW);
                        dd[i + 2] = linToAcesByte(lb * (0.78 * sunW + 1.04 * skyW) + 0.016 * skyW);
                    }
                    dCtx.putImageData(dImg, 0, 0);
                } catch (_) {}
                atlasDay = dc;
                const df = document.createElement('canvas');
                df.width = ATLAS_W;
                df.height = ATLAS_H;
                const dfCtx = df.getContext('2d');
                dfCtx.translate(ATLAS_W, 0);
                dfCtx.scale(-1, 1);
                dfCtx.drawImage(dc, 0, 0);
                atlasDayFlip = df;
            } else {
                if (atlasNight) return;
                const nc = document.createElement('canvas');
                nc.width = ATLAS_W;
                nc.height = ATLAS_H;
                const nCtx = nc.getContext('2d');
                nCtx.drawImage(atlasRawImg, 0, 0);
                try {
                    // Unified Linear-PBR silver-cyan Moonlight + Indigo Night-Sky ACES grade!
                    const nImg = nCtx.getImageData(0, 0, ATLAS_W, ATLAS_H);
                    const d = nImg.data;
                    const fp = ATLAS_RECTS.camp_firepit;
                    const fpX0 = fp[0], fpY0 = fp[1], fpX1 = fp[0] + fp[2], fpY1 = fp[1] + fp[3];
                    for (let y = 0; y < ATLAS_H; y++) {
                        const inFireY = y >= fpY0 && y < fpY1;
                        for (let x = 0; x < ATLAS_W; x++) {
                            const i = (y * ATLAS_W + x) * 4;
                            if (d[i + 3] === 0) continue;
                            const r = d[i], g = d[i + 1], b = d[i + 2];
                            if (inFireY && x >= fpX0 && x < fpX1 && r > 175 && g > 85 && b < 110) {
                                d[i] = Math.min(255, (r * 1.08) | 0);
                                d[i + 1] = Math.min(255, (g * 1.02) | 0);
                                d[i + 2] = (b * 0.72) | 0;
                            } else {
                                const lr = SRGB_TO_LIN[r], lg = SRGB_TO_LIN[g], lb = SRGB_TO_LIN[b];
                                d[i]     = linToAcesByte(lr * 0.095 + 0.002);
                                d[i + 1] = linToAcesByte(lg * 0.165 + 0.005);
                                d[i + 2] = linToAcesByte(lb * 0.275 + 0.011);
                            }
                        }
                    }
                    nCtx.putImageData(nImg, 0, 0);
                } catch (_) {}
                atlasNight = nc;
                const nf = document.createElement('canvas');
                nf.width = ATLAS_W;
                nf.height = ATLAS_H;
                const nfCtx = nf.getContext('2d');
                nfCtx.translate(ATLAS_W, 0);
                nfCtx.scale(-1, 1);
                nfCtx.drawImage(nc, 0, 0);
                atlasNightFlip = nf;
            }
        }

        function buildDerivedAtlases(img) {
            atlasRawImg = img;
            ensureAtlasTheme(isDayMode());
            atlasReady = true;
            treeAtlas.day = null;
            treeAtlas.night = null;
            // Invalidate cached tile forest/settlement bakes so they immediately upgrade to diorama sprites
            for (const tile of tileCache.values()) {
                tile.forestCanvas = null;
                for (let i = 0; i < tile.settlements.length; i++) tile.settlements[i].staticCanvas = null;
            }
            if (groundReady && typeof startLoop === 'function') startLoop();
            if (reducedMotion) frame(performance.now());
        }

        function drawAtlasSprite(targetCtx, name, cx, baseY, drawH, isDay, flipX) {
            const rect = ATLAS_RECTS[name];
            if (!rect || !atlasReady) return false;
            ensureAtlasTheme(isDay);
            const src = flipX ? (isDay ? atlasDayFlip : atlasNightFlip) : (isDay ? atlasDay : atlasNight);
            const sx = flipX ? (ATLAS_W - rect[0] - rect[2]) : rect[0];
            const sy = rect[1];
            const sw = rect[2];
            const sh = rect[3];
            const drawW = drawH * (sw / sh);
            targetCtx.drawImage(src, sx, sy, sw, sh, cx - drawW * 0.5, baseY - drawH, drawW, drawH);
            return true;
        }

        if (typeof Image !== 'undefined') {
            const atlasImg = new Image();
            atlasImg.decoding = 'async';
            atlasImg.onload = () => buildDerivedAtlases(atlasImg);
            atlasImg.src = window.__HEARTH_ATLAS_URI__ || './assets/sprites/hearth_atlas.webp';

            const groundImg = new Image();
            groundImg.decoding = 'async';
            groundImg.onload = () => {
                if (extractGroundMaterials(groundImg)) {
                    // Progressive upgrade instead of synchronous full-viewport freeze!
                    for (const tile of tileCache.values()) tile.needsPbr = true;
                    waterDirty = true;
                    if (atlasReady && typeof startLoop === 'function') startLoop();
                    if (reducedMotion) {
                        tileCache.clear();
                        frame(performance.now());
                    }
                }
            };
            groundImg.src = window.__HEARTH_GROUND_URI__ || './assets/sprites/hearth_ground.webp';
        }

        // Physically-fitted inverse-square radiance glow sprites: I(r) = 1 / (1 + (r / r0)^2)
        // Gives authentic hot incandescent cores + smooth long atmospheric scatter tails!
        function makeInverseSquareGlow(cr, cg, cb, hr, hg, hb, r0) {
            const c = document.createElement('canvas');
            c.width = 64;
            c.height = 64;
            const gCtx = c.getContext('2d');
            const img = gCtx.createImageData(64, 64);
            const d = img.data;
            const invR0Sq = 1 / (r0 * r0);
            for (let y = 0; y < 64; y++) {
                const dy = (y - 31.5) / 31.5;
                for (let x = 0; x < 64; x++) {
                    const dx = (x - 31.5) / 31.5;
                    const r2 = dx * dx + dy * dy;
                    if (r2 >= 1.0) continue;
                    // Smooth window to 0 at r = 1 multiplied by true inverse-square falloff
                    const win = 1.0 - r2;
                    const att = (win * win) / (1.0 + r2 * invR0Sq);
                    const coreMix = att * att;
                    const idx = (y * 64 + x) * 4;
                    d[idx]     = Math.min(255, (hr + (cr - hr) * coreMix) | 0);
                    d[idx + 1] = Math.min(255, (hg + (cg - hg) * coreMix) | 0);
                    d[idx + 2] = Math.min(255, (hb + (cb - hb) * coreMix) | 0);
                    d[idx + 3] = Math.min(255, (att * 255) | 0);
                }
            }
            gCtx.putImageData(img, 0, 0);
            return c;
        }
        function makeGlowSprite(stops) {
            const c = document.createElement('canvas');
            c.width = 64;
            c.height = 64;
            const gCtx = c.getContext('2d');
            const g = gCtx.createRadialGradient(32, 32, 0.5, 32, 32, 32);
            for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
            gCtx.fillStyle = g;
            gCtx.fillRect(0, 0, 64, 64);
            return c;
        }
        const spriteGlowAmber = makeInverseSquareGlow(255, 246, 206, 238, 128, 38, 0.28);
        const spriteGlowWhite = makeInverseSquareGlow(255, 255, 255, 224, 240, 255, 0.30);
        const spriteGlowEmerald = makeInverseSquareGlow(232, 255, 242, 48, 212, 148, 0.28);
        const spriteGlowRed = makeInverseSquareGlow(255, 226, 226, 245, 36, 46, 0.28);
        const spriteSmokeDay = makeGlowSprite([
            [0, 'rgba(242, 238, 228, 1)'],
            [1, 'rgba(242, 238, 228, 0)'],
        ]);
        const spriteSmokeNight = makeGlowSprite([
            [0, 'rgba(155, 185, 174, 1)'],
            [1, 'rgba(155, 185, 174, 0)'],
        ]);

        // Cached full-screen physical atmosphere overlay (Rayleigh horizon scatter + NW Mie sun sheen + optical vignette!)
        const atmoCanvas = document.createElement('canvas');
        const atmoCtx = atmoCanvas.getContext('2d');
        let atmoTheme = '';
        function rebuildAtmosphereCache(isDay) {
            atmoCanvas.width = Math.max(1, width);
            atmoCanvas.height = Math.max(1, height);
            atmoCtx.clearRect(0, 0, width, height);
            const hz = atmoCtx.createLinearGradient(0, 0, 0, height);
            if (isDay) {
                // Cool Rayleigh aerial perspective depth along distant northern horizon
                hz.addColorStop(0, 'rgba(118, 152, 184, 0.24)');
                hz.addColorStop(0.32, 'rgba(98, 128, 152, 0.06)');
                hz.addColorStop(1, 'rgba(14, 22, 20, 0.05)');
            } else {
                hz.addColorStop(0, 'rgba(12, 28, 42, 0.34)');
                hz.addColorStop(0.42, 'rgba(6, 16, 24, 0.14)');
                hz.addColorStop(1, 'rgba(4, 10, 12, 0.06)');
            }
            atmoCtx.fillStyle = hz;
            atmoCtx.fillRect(0, 0, width, height);

            // Physical Mie forward-scattering golden-hour glow from NW Sun (or cool silver Moon)
            const dl = atmoCtx.createRadialGradient(width * 0.04, height * 0.02, 8, width * 0.14, height * 0.10, Math.max(width, height) * 0.78);
            if (isDay) {
                dl.addColorStop(0, 'rgba(255, 222, 162, 0.16)');
                dl.addColorStop(0.35, 'rgba(255, 206, 138, 0.05)');
                dl.addColorStop(1, 'rgba(255, 200, 130, 0)');
            } else {
                dl.addColorStop(0, 'rgba(138, 202, 238, 0.13)');
                dl.addColorStop(0.45, 'rgba(68, 132, 172, 0.04)');
                dl.addColorStop(1, 'rgba(36, 86, 122, 0)');
            }
            atmoCtx.fillStyle = dl;
            atmoCtx.fillRect(0, 0, width, height);

            const vig = atmoCtx.createRadialGradient(
                width * 0.5, height * 0.5, Math.min(width, height) * 0.34,
                width * 0.5, height * 0.5, Math.hypot(width, height) * 0.58
            );
            vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
            vig.addColorStop(1, isDay ? 'rgba(8, 16, 20, 0.30)' : 'rgba(0, 4, 8, 0.40)');
            atmoCtx.fillStyle = vig;
            atmoCtx.fillRect(0, 0, width, height);
            atmoTheme = isDay ? 'day' : 'night';
        }

        // Pre-baked 128x128 analog CRT RF phosphor grain tile (0 per-frame allocation, subtle living film/tube static)
        const crtGrainCanvas = document.createElement('canvas');
        crtGrainCanvas.width = 128;
        crtGrainCanvas.height = 128;
        const crtGrainCtx = crtGrainCanvas.getContext('2d');
        {
            const img = crtGrainCtx.createImageData(128, 128);
            const d = img.data;
            for (let y = 0; y < 128; y++) {
                const lineBias = (y % 3 === 0) ? -14 : 6;
                for (let x = 0; x < 128; x++) {
                    const idx = (y * 128 + x) * 4;
                    const n1 = hash2(x * 13 + 7, y * 19 + 3);
                    const n2 = hash2((x >> 1) * 29 + 11, (y >> 1) * 31 + 5);
                    const v = clamp(Math.round((n1 * 0.65 + n2 * 0.35) * 255 + lineBias), 0, 255);
                    // Subtle warm-green phosphor bias on monochrome RF snow
                    d[idx] = clamp(v - 6, 0, 255);
                    d[idx + 1] = clamp(v + 4, 0, 255);
                    d[idx + 2] = clamp(v - 2, 0, 255);
                    d[idx + 3] = 255;
                }
            }
            crtGrainCtx.putImageData(img, 0, 0);
        }
        const crtGrainPattern = ctx.createPattern(crtGrainCanvas, 'repeat');

        function drawCrtAnalogGrain(t, isDay) {
            if (!crtGrainPattern) return;
            const step = reducedMotion ? 0 : Math.floor(t * 15);
            const ox = (step * 47) & 127;
            const oy = (step * 73) & 127;
            ctx.save();
            ctx.globalAlpha = isDay ? 0.055 : 0.068;
            ctx.translate(-ox, -oy);
            ctx.fillStyle = crtGrainPattern;
            ctx.fillRect(ox, oy, width, height);
            ctx.restore();
        }

        // Precompute seamless 128x128 physical atmospheric basis LUTs ONCE (<3ms):
        //  1) 3-octave inverted Worley cellular domes (puffy cauliflower cumulus turrets)
        //  2) Macro synoptic Perlin humidity/weather field (clear corridors & active cloud streets)
        //  3) Divergence-free 2D curl-noise turbulence field (swirling fluid wind shear)
        //  4) High-altitude wind-sheared cirrus ice-crystal filament field
        function periodicWorley(u, v, period, seedOff) {
            const gx = u * period;
            const gy = v * period;
            const ix = Math.floor(gx);
            const iy = Math.floor(gy);
            const fx = gx - ix;
            const fy = gy - iy;
            let minD2 = 9.0;
            for (let dy = -1; dy <= 1; dy++) {
                const ny = ((iy + dy) % period + period) % period;
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = ((ix + dx) % period + period) % period;
                    const px = dx + 0.14 + hash2(nx * 19 + seedOff, ny * 37 + seedOff * 3) * 0.72;
                    const py = dy + 0.14 + hash2(nx * 41 + seedOff * 5, ny * 23 + seedOff * 7) * 0.72;
                    const rx = px - fx;
                    const ry = py - fy;
                    const d2 = rx * rx + ry * ry;
                    if (d2 < minD2) minD2 = d2;
                }
            }
            const dist = Math.sqrt(minD2);
            return clamp(1.0 - dist * 1.12, 0, 1);
        }

        function ensureCloudPhysicsLUTs() {
            if (cloudLutsReady) return;
            const S = CLOUD_LUT_SIZE;
            const N = S * S;
            cloudMacroLUT = new Float32Array(N);
            cloudBillowLUT = new Float32Array(N);
            cloudDetailLUT = new Float32Array(N);
            cloudCurlXLUT = new Float32Array(N);
            cloudCurlYLUT = new Float32Array(N);
            cloudCirrusLUT = new Float32Array(N);
            const psi = new Float32Array(N);

            for (let y = 0; y < S; y++) {
                const v = y / S;
                const row = y * S;
                for (let x = 0; x < S; x++) {
                    const u = x / S;
                    const idx = row + x;

                    // 1. Macro coherent cumulus formations (Perlin-Worley hybrid: distinct cloud islands + clear sky corridors)
                    const pMacro = periodicFbm(u + 0.17, v + 0.31, 2, 3);
                    const wMacro = periodicWorley(u, v, 2, 13) * 0.58 + periodicWorley(u, v, 4, 29) * 0.42;
                    cloudMacroLUT[idx] = pMacro * 0.54 + wMacro * 0.46;

                    // 2. Smooth bulbous cauliflower convective towers (broad rounded 3D domes, zero harsh noise)
                    const wMid1 = periodicWorley(u, v, 4, 47);
                    const wMid2 = periodicWorley(u, v, 8, 73);
                    const rawMid = wMid1 * 0.66 + wMid2 * 0.34;
                    cloudBillowLUT[idx] = smoothstep(clamp((rawMid - 0.10) * 1.24, 0, 1));

                    // 3. Delicate boiling cumulus puffs & wispy evaporative vapor fringe detail
                    const wFine1 = periodicWorley(u, v, 8, 97);
                    const wFine2 = periodicWorley(u, v, 16, 131);
                    const fFine = periodicFbm(u * 2 + 0.61, v * 2 + 0.19, 8, 2);
                    const rawFine = wFine1 * 0.48 + wFine2 * 0.30 + fFine * 0.22;
                    cloudDetailLUT[idx] = clamp((rawFine - 0.08) * 1.22, 0, 1);

                    // 4. Streamfunction for divergence-free curl turbulence
                    psi[idx] = periodicFbm(u + 0.47, v + 0.71, 2, 2);

                    // 5. High-altitude wind-sheared ice-crystal cirrus streaks
                    const sh = periodicFbm(u + 0.31, v + 0.19, 2, 2) * 0.16;
                    const s1 = periodicFbm(u + sh, (v * 2 + u * 0.55) % 1, 2, 3);
                    const s2 = periodicFbm((u * 2 + sh * 0.5) % 1, (v * 4) % 1, 4, 2);
                    const cd = smoothstep(clamp((s1 * 0.68 + s2 * 0.32 - 0.58) / 0.22, 0, 1));
                    cloudCirrusLUT[idx] = cd * cd;
                }
            }

            // Central-difference curl of streamfunction: vx = dPsi/dv, vy = -dPsi/du
            for (let y = 0; y < S; y++) {
                const ym = ((y - 1) & CLOUD_LUT_MASK) * S;
                const yp = ((y + 1) & CLOUD_LUT_MASK) * S;
                const row = y * S;
                for (let x = 0; x < S; x++) {
                    const xm = (x - 1) & CLOUD_LUT_MASK;
                    const xp = (x + 1) & CLOUD_LUT_MASK;
                    const idx = row + x;
                    cloudCurlXLUT[idx] = (psi[yp + x] - psi[ym + x]) * 22.0;
                    cloudCurlYLUT[idx] = -(psi[row + xp] - psi[row + xm]) * 22.0;
                }
            }
            cloudLutsReady = true;
        }

        function sampleCloudLUT(lut, fx, fy) {
            const m = CLOUD_LUT_MASK;
            const ix0 = Math.floor(fx);
            const iy0 = Math.floor(fy);
            const tx = fx - ix0;
            const ty = fy - iy0;
            const x0 = ix0 & m;
            const x1 = (ix0 + 1) & m;
            const y0 = (iy0 & m) * CLOUD_LUT_SIZE;
            const y1 = ((iy0 + 1) & m) * CLOUD_LUT_SIZE;
            const a = lut[y0 + x0] + (lut[y0 + x1] - lut[y0 + x0]) * tx;
            const b = lut[y1 + x0] + (lut[y1 + x1] - lut[y1 + x0]) * tx;
            return a + (b - a) * ty;
        }

        // Dynamic physics-based 5-Layer True 3D Volumetric Raymarched Cumulus & Cirrus Engine!
        // Computes 5 true 3D altitude density slabs (flat shadowed LCL base -> bulbous billowing mid-body
        // -> towering sunlit cauliflower crowns) with curl turbulence, vertical wind shear, front-to-back
        // volumetric Beer-Lambert radiative transfer, 3-octave multi-scattering (Frostbite/UE5),
        // 3D inter-slice self-shadowing, Henyey-Greenstein silver lining & unmultiplied ACES tone mapping!
        function stepCloudPhysics(t, isDay) {
            ensureCloudPhysicsLUTs();
            const shouldStep = cloudSimDirty || ((cloudSimFrameIdx++ % 6) === 0);
            if (!shouldStep) return;

            cloudSimDirty = false;
            lastCloudCamX = camX;
            lastCloudCamY = camY;
            lastCloudT = t;
            lastCloudW = width;
            lastCloudH = height;

            const W = CLOUD_SIM_W;
            const H = CLOUD_SIM_H;
            const innerW = W - CLOUD_PAD * 2;
            const innerH = H - CLOUD_PAD * 2;
            const cellW = width / innerW;
            const cellH = height / innerH;
            const invTilt = 1 / TILT_Y;

            // Tropospheric wind advection + divergence-free curl swirl + upper-level vertical wind shear
            const baseCamX = camX * 1.16 - t * CLOUD_WIND_X;
            const baseCamY = camY * 1.16 - t * CLOUD_WIND_Y;
            const curlShiftX = t * 0.95;
            const curlShiftY = t * 0.34;
            const shearX = -t * 4.8;
            const shearY = -t * 1.8;
            const weatherEvoX = t * 0.68;
            const weatherEvoY = -t * 0.42;
            const cirrusCamX = camX * 1.38 - t * 22.5;
            const cirrusCamY = camY * 1.38 - t * 8.2;

            const S = CLOUD_LUT_SIZE;
            const kMacro = S / 1180;
            const kCurl = S / 560;
            const kBillow = S / 410;
            const kDetail = S / 195;
            const kCirrus = S / 960;

            // PASS 1: Populate 5 true 3D altitude density slices (s0=base 0.10 .. s4=crown 0.90)
            for (let gy = 0; gy < H; gy++) {
                const sy = (gy - CLOUD_PAD + 0.5) * cellH;
                const wy = baseCamY + sy * invTilt;
                const row = gy * W;
                const mv = (wy + weatherEvoY) * kMacro;
                const cv = (wy + curlShiftY) * kCurl;
                const bv0 = wy * kBillow;
                const dv0 = (wy + shearY) * kDetail;
                for (let gx = 0; gx < W; gx++) {
                    const sx = (gx - CLOUD_PAD + 0.5) * cellW;
                    const wx = baseCamX + sx;

                    const cu = (wx + curlShiftX) * kCurl;
                    const curlX = sampleCloudLUT(cloudCurlXLUT, cu, cv);
                    const curlY = sampleCloudLUT(cloudCurlYLUT, cu, cv);

                    const macro = sampleCloudLUT(cloudMacroLUT, (wx + weatherEvoX) * kMacro + curlX * 0.40, mv + curlY * 0.40);
                    const idx = row + gx;
                    if (macro < 0.475) {
                        cloudSlice0[idx] = 0;
                        cloudSlice1[idx] = 0;
                        cloudSlice2[idx] = 0;
                        cloudSlice3[idx] = 0;
                        cloudSlice4[idx] = 0;
                        cloudSimDens[idx] = 0;
                        continue;
                    }

                    // Smooth bulbous convective domes + wind-sheared boiling cumulus tufts (2 altitude phases!)
                    const bx = wx * kBillow + curlX * 0.65;
                    const by = bv0 + curlY * 0.65;
                    const billowLow = sampleCloudLUT(cloudBillowLUT, bx, by);
                    const billowHigh = sampleCloudLUT(cloudBillowLUT, bx * 1.12 + 19.3, by * 1.12 + 11.7);
                    const detail = sampleCloudLUT(cloudDetailLUT, (wx + shearX) * kDetail - curlY * 0.52, dv0 + curlX * 0.52);

                    const baseCov = clamp((macro - 0.485) / 0.275, 0, 1);
                    const coreBody = baseCov * 0.74 + billowLow * 0.44 - 0.385;
                    if (coreBody <= 0.002) {
                        cloudSlice0[idx] = 0;
                        cloudSlice1[idx] = 0;
                        cloudSlice2[idx] = 0;
                        cloudSlice3[idx] = 0;
                        cloudSlice4[idx] = 0;
                        cloudSimDens[idx] = 0;
                        continue;
                    }

                    // Delicate wispy erosion at outer edges, solid billowing density inside cores
                    const edgeW = 1.0 - clamp(coreBody * 1.8, 0, 1);
                    const erode = (1.0 - detail) * edgeW * 0.22;

                    // Slice 0 (z=0.10): Flat shadowed cumulus condensation base (broad footprint)
                    const d0 = smoothstep(clamp((coreBody - erode * 0.85) * 2.25, 0, 1)) * 0.88;
                    // Slice 1 (z=0.30): Dense wide billowing lower belly
                    const d1 = smoothstep(clamp((coreBody + billowLow * 0.08 - erode) * 2.45, 0, 1));
                    // Slice 2 (z=0.50): Sculpted mid-altitude cauliflower lobes
                    const midSig = baseCov * 0.68 + (billowLow * 0.55 + billowHigh * 0.45) * 0.52 - 0.46 - erode * 1.1;
                    const d2 = smoothstep(clamp(midSig * 2.55, 0, 1));
                    // Slice 3 (z=0.72): Towering sunlit convective domes with clear gaps between puffs!
                    const hiSig = baseCov * 0.60 + billowHigh * 0.56 + detail * 0.14 - 0.62 - erode * 1.15;
                    const d3 = smoothstep(clamp(hiSig * 2.75, 0, 1));
                    // Slice 4 (z=0.90): Highest sunlit cumulus anvil/cauliflower peaks
                    const peakSig = baseCov * 0.54 + billowHigh * 0.58 + detail * 0.18 - 0.75 - erode * 1.1;
                    const d4 = smoothstep(clamp(peakSig * 2.95, 0, 1));

                    cloudSlice0[idx] = d0;
                    cloudSlice1[idx] = d1;
                    cloudSlice2[idx] = d2;
                    cloudSlice3[idx] = d3;
                    cloudSlice4[idx] = d4;
                    cloudSimDens[idx] = clamp(d0 * 0.24 + d1 * 0.26 + d2 * 0.22 + d3 * 0.16 + d4 * 0.12, 0, 1);
                }
            }

            // PASS 2: True Oblique Front-to-Back 5-Layer 3D Volumetric Raymarch + Multi-Octave Beer-Lambert
            //         + 3D Inter-Slice NW Self-Shadowing + Unmultiplied ACES Filmic + Ground Shadow Map!
            cloudTopBuf32.fill(0);
            cloudShadowBuf32.fill(0);
            const topD = cloudTopImg.data;
            const shD = cloudShadowImg.data;

            const shR = isDay ? 6 : 1;
            const shG = isDay ? 14 : 4;
            const shB = isDay ? 24 : 9;
            const shMaxA = isDay ? 144 : 94;
            const sigmaSlice = isDay ? 1.48 : 1.08;

            // Oblique camera vertical projection offsets (taller upper slices rise smoothly northward & shear subtly E)
            // s=4 (top crown) .. s=0 (flat base)
            const shiftY4 = 8, shiftX4 = -2;
            const shiftY3 = 6, shiftX3 = -1;
            const shiftY2 = 4, shiftX2 = -1;
            const shiftY1 = 2, shiftX1 = 0;

            for (let gy = 2; gy < H - 10; gy++) {
                const row = gy * W;
                const sy = (gy - CLOUD_PAD + 0.5) * cellH;
                const cirV = (cirrusCamY + sy * invTilt) * kCirrus;
                const r0 = row;
                const r1 = (gy + shiftY1) * W;
                const r2 = (gy + shiftY2) * W;
                const r3 = (gy + shiftY3) * W;
                const r4 = (gy + shiftY4) * W;

                for (let gx = 4; gx < W - 4; gx++) {
                    const idx = row + gx;
                    const pIdx = idx * 4;

                    // Real integrated vertical liquid-water-path ground shadow
                    const lwp = cloudSimDens[idx];
                    if (lwp > 0.008) {
                        const shA = Math.round((1.0 - Math.exp(-lwp * 2.55)) * shMaxA);
                        if (shA > 1) {
                            shD[pIdx] = shR;
                            shD[pIdx + 1] = shG;
                            shD[pIdx + 2] = shB;
                            shD[pIdx + 3] = shA;
                        }
                    }

                    // Sample the 5 true 3D slices along the oblique camera ray (front-to-back: s4 top -> s0 base)
                    const x4 = gx + shiftX4, x3 = gx + shiftX3, x2 = gx + shiftX2, x1 = gx + shiftX1;
                    const d4 = cloudSlice4[r4 + x4];
                    const d3 = cloudSlice3[r3 + x3];
                    const d2 = cloudSlice2[r2 + x2];
                    const d1 = cloudSlice1[r1 + x1];
                    const d0 = cloudSlice0[r0 + gx];

                    const sx = (gx - CLOUD_PAD + 0.5) * cellW;
                    const cirVal = sampleCloudLUT(cloudCirrusLUT, (cirrusCamX + sx) * kCirrus, cirV);

                    if (d4 <= 0.004 && d3 <= 0.004 && d2 <= 0.004 && d1 <= 0.004 && d0 <= 0.004) {
                        if (cirVal > 0.02) {
                            if (isDay) {
                                topD[pIdx] = 222; topD[pIdx + 1] = 228; topD[pIdx + 2] = 236;
                                topD[pIdx + 3] = Math.round(cirVal * 48);
                            } else {
                                topD[pIdx] = 44; topD[pIdx + 1] = 72; topD[pIdx + 2] = 104;
                                topD[pIdx + 3] = Math.round(cirVal * 34);
                            }
                        }
                        continue;
                    }

                    let trans = 1.0;
                    let accR = 0.0, accG = 0.0, accB = 0.0;

                    // --- SLICE 4 (z=0.90, Towering Sunlit Cauliflower Crowns) ---
                    if (d4 > 0.004) {
                        let tau = 0.0;
                        if (x4 >= 3 && gy + shiftY4 >= 3) {
                            tau += cloudSlice4[(gy + shiftY4 - 2) * W + (x4 - 2)] * 0.68;
                            if (x4 >= 6 && gy + shiftY4 >= 6) tau += cloudSlice4[(gy + shiftY4 - 5) * W + (x4 - 5)] * 0.44;
                        }
                        const oct0 = Math.exp(-tau * 1.95);
                        const oct1 = 0.54 * Math.exp(-tau * 0.55);
                        const oct2 = 0.24 * Math.exp(-tau * 0.16);
                        const powder = 1.0 - 0.42 * Math.exp(-d4 * 3.8);
                        const sunE = (oct0 * 0.64 + oct1 * 0.25 + oct2 * 0.11) * powder;
                        const silver = (1.0 - d4) * d4 * 2.8 * oct0;
                        const sliceExt = Math.exp(-d4 * sigmaSlice);
                        const w = trans * (1.0 - sliceExt);
                        if (isDay) {
                            accR += w * (2.35 * sunE + 0.30 + 0.72 * silver);
                            accG += w * (2.18 * sunE + 0.42 + 0.66 * silver);
                            accB += w * (1.92 * sunE + 0.68 + 0.58 * silver);
                        } else {
                            accR += w * (0.115 * sunE + 0.012 + 0.048 * silver);
                            accG += w * (0.178 * sunE + 0.025 + 0.072 * silver);
                            accB += w * (0.285 * sunE + 0.052 + 0.105 * silver);
                        }
                        trans *= sliceExt;
                    }

                    // --- SLICE 3 (z=0.72, Upper Convective Domes — shadowed by Slice 4 NW towers!) ---
                    if (d3 > 0.004 && trans > 0.025) {
                        let tau = 0.0;
                        const y3 = gy + shiftY3;
                        if (x3 >= 4 && y3 >= 4) {
                            tau += cloudSlice4[(y3 - 2) * W + (x3 - 2)] * 1.35;
                            tau += cloudSlice3[(y3 - 3) * W + (x3 - 2)] * 0.64;
                            if (x3 >= 8 && y3 >= 8) tau += cloudSlice4[(y3 - 6) * W + (x3 - 5)] * 0.95;
                        }
                        const oct0 = Math.exp(-tau * 1.95);
                        const oct1 = 0.54 * Math.exp(-tau * 0.55);
                        const oct2 = 0.24 * Math.exp(-tau * 0.16);
                        const powder = 1.0 - 0.45 * Math.exp(-d3 * 3.6);
                        const sunE = (oct0 * 0.62 + oct1 * 0.26 + oct2 * 0.12) * powder;
                        const silver = (1.0 - d3) * d3 * 2.6 * oct0;
                        const sliceExt = Math.exp(-d3 * sigmaSlice);
                        const w = trans * (1.0 - sliceExt);
                        if (isDay) {
                            accR += w * (2.12 * sunE + 0.25 + 0.60 * silver);
                            accG += w * (1.96 * sunE + 0.36 + 0.55 * silver);
                            accB += w * (1.72 * sunE + 0.62 + 0.48 * silver);
                        } else {
                            accR += w * (0.098 * sunE + 0.010 + 0.042 * silver);
                            accG += w * (0.152 * sunE + 0.021 + 0.062 * silver);
                            accB += w * (0.246 * sunE + 0.046 + 0.092 * silver);
                        }
                        trans *= sliceExt;
                    }

                    // --- SLICE 2 (z=0.50, Mid-Altitude Billowing Body — shadowed by Slices 3 & 4 NW!) ---
                    if (d2 > 0.004 && trans > 0.025) {
                        let tau = 0.22 * d2;
                        const y2 = gy + shiftY2;
                        if (x2 >= 5 && y2 >= 5) {
                            tau += cloudSlice3[(y2 - 2) * W + (x2 - 2)] * 1.15;
                            tau += cloudSlice4[(y2 - 4) * W + (x2 - 4)] * 1.20;
                            tau += cloudSlice2[(y2 - 3) * W + (x2 - 2)] * 0.55;
                            if (x2 >= 10 && y2 >= 10) tau += cloudSlice3[(y2 - 7) * W + (x2 - 6)] * 0.80;
                        }
                        const oct0 = Math.exp(-tau * 1.95);
                        const oct1 = 0.54 * Math.exp(-tau * 0.55);
                        const oct2 = 0.24 * Math.exp(-tau * 0.16);
                        const powder = 1.0 - 0.48 * Math.exp(-d2 * 3.4);
                        const sunE = (oct0 * 0.60 + oct1 * 0.27 + oct2 * 0.13) * powder;
                        const silver = (1.0 - d2) * d2 * 2.2 * oct0;
                        const sliceExt = Math.exp(-d2 * sigmaSlice);
                        const w = trans * (1.0 - sliceExt);
                        if (isDay) {
                            accR += w * (1.78 * sunE + 0.18 + 0.46 * silver);
                            accG += w * (1.64 * sunE + 0.28 + 0.42 * silver);
                            accB += w * (1.44 * sunE + 0.52 + 0.36 * silver);
                        } else {
                            accR += w * (0.078 * sunE + 0.008 + 0.032 * silver);
                            accG += w * (0.122 * sunE + 0.017 + 0.048 * silver);
                            accB += w * (0.200 * sunE + 0.038 + 0.072 * silver);
                        }
                        trans *= sliceExt;
                    }

                    // --- SLICE 1 (z=0.30, Lower Billowing Belly — rich cool Rayleigh shadows!) ---
                    if (d1 > 0.004 && trans > 0.025) {
                        let tau = 0.52 * d1;
                        const y1 = gy + shiftY1;
                        if (x1 >= 6 && y1 >= 6) {
                            tau += cloudSlice2[(y1 - 2) * W + (x1 - 2)] * 1.10;
                            tau += cloudSlice3[(y1 - 5) * W + (x1 - 4)] * 1.15;
                            tau += cloudSlice4[(y1 - 8) * W + (x1 - 7)] * 1.05;
                            tau += cloudSlice1[(y1 - 3) * W + (x1 - 3)] * 0.50;
                        }
                        const oct0 = Math.exp(-tau * 1.95);
                        const oct1 = 0.52 * Math.exp(-tau * 0.55);
                        const oct2 = 0.22 * Math.exp(-tau * 0.16);
                        const sunE = oct0 * 0.58 + oct1 * 0.28 + oct2 * 0.14;
                        const sliceExt = Math.exp(-d1 * sigmaSlice);
                        const w = trans * (1.0 - sliceExt);
                        if (isDay) {
                            // Cool Rayleigh sky fill + subtle mossy wilderness bounce from terrain below!
                            accR += w * (1.32 * sunE + 0.13 + 0.045);
                            accG += w * (1.22 * sunE + 0.20 + 0.062);
                            accB += w * (1.08 * sunE + 0.40 + 0.042);
                        } else {
                            accR += w * (0.052 * sunE + 0.006);
                            accG += w * (0.084 * sunE + 0.013);
                            accB += w * (0.142 * sunE + 0.031);
                        }
                        trans *= sliceExt;
                    }

                    // --- SLICE 0 (z=0.10, Flat Condensation Base — deep velvety shadowed cloud undersides!) ---
                    if (d0 > 0.004 && trans > 0.025) {
                        let tau = 0.88 * d0;
                        if (gx >= 8 && gy >= 8) {
                            tau += cloudSlice1[(gy - 2) * W + (gx - 2)] * 1.10;
                            tau += cloudSlice2[(gy - 5) * W + (gx - 4)] * 1.15;
                            tau += cloudSlice3[(gy - 8) * W + (gx - 7)] * 1.00;
                        }
                        const oct0 = Math.exp(-tau * 1.95);
                        const oct1 = 0.50 * Math.exp(-tau * 0.55);
                        const oct2 = 0.20 * Math.exp(-tau * 0.16);
                        const sunE = oct0 * 0.55 + oct1 * 0.30 + oct2 * 0.15;
                        const sliceExt = Math.exp(-d0 * sigmaSlice * 0.92);
                        const w = trans * (1.0 - sliceExt);
                        if (isDay) {
                            accR += w * (0.94 * sunE + 0.095 + 0.055);
                            accG += w * (0.88 * sunE + 0.155 + 0.075);
                            accB += w * (0.80 * sunE + 0.320 + 0.048);
                        } else {
                            accR += w * (0.034 * sunE + 0.0045);
                            accG += w * (0.056 * sunE + 0.010);
                            accB += w * (0.098 * sunE + 0.024);
                        }
                        trans *= sliceExt;
                    }

                    const cov = 1.0 - trans;
                    if (cov <= 0.005) continue;

                    // Un-premultiply radiance before ACES tone mapping so thin wispy vapor fringes stay bright & luminous!
                    const invCov = 1.0 / cov;
                    topD[pIdx] = linToAcesByte(accR * invCov);
                    topD[pIdx + 1] = linToAcesByte(accG * invCov);
                    topD[pIdx + 2] = linToAcesByte(accB * invCov);
                    const cloudA = cov * (isDay ? 242 : 204);
                    const mergedA = cirVal > 0.02 ? Math.max(cloudA, cirVal * (isDay ? 48 : 34)) : cloudA;
                    topD[pIdx + 3] = mergedA > 255 ? 255 : (mergedA | 0);
                }
            }

            cloudTopCtx.putImageData(cloudTopImg, 0, 0);
            cloudShadowCtx.putImageData(cloudShadowImg, 0, 0);
        }

        // Offscreen dynamic PBR water buffer (30 Hz sim + 60 FPS camera-locked reprojection!)
        const waterCanvas = document.createElement('canvas');
        const waterCtx = waterCanvas.getContext('2d');
        let waterW = 0;
        let waterH = 0;
        let waterScale = 4;
        let waterImg = null;
        let waterBuf32 = null;
        let waterFrameIdx = 0;
        let waterDirty = true;
        let lastWaterCamX = 0;
        let lastWaterCamY = 0;

        function isDayMode() {
            return (document.body.getAttribute('data-theme') || 'night') === 'day';
        }

        function toScreenX(wx) {
            return wx - camX;
        }

        function toScreenY(wy) {
            return (wy - camY) * TILT_Y;
        }

        function getGlitchLevel() {
            const g = document.body.getAttribute('data-glitch') || 'corrupted';
            if (g === 'calm') return 0.25;
            if (g === 'balanced') return 0.6;
            return 1.0;
        }

        function resize() {
            width = window.innerWidth;
            height = window.innerHeight;
            dpr = Math.min(window.devicePixelRatio || 1, 1.25);
            canvas.width = Math.floor(width * dpr);
            canvas.height = Math.floor(height * dpr);
            canvas.style.width = width + 'px';
            canvas.style.height = height + 'px';
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.imageSmoothingEnabled = true;
            // Crisper water resolution (dual LUT normal + Voronoi lookups keep 60 FPS fast!)
            waterScale = Math.max(3, Math.ceil(Math.max(width, height) / 480));
            waterW = Math.max(64, Math.ceil(width / waterScale));
            waterH = Math.max(48, Math.ceil(height / waterScale));
            waterCanvas.width = waterW;
            waterCanvas.height = waterH;
            waterImg = waterCtx.createImageData(waterW, waterH);
            waterBuf32 = new Uint32Array(waterImg.data.buffer);
            waterDirty = true;
            cloudSimDirty = true;
            rebuildAtmosphereCache(isDayMode());
            seedDrones();
            seedBirds();
        }

        function seedBirds() {
            birds.length = 0;
            const flocks = 2;
            for (let f = 0; f < flocks; f++) {
                const bx = Math.random() * width;
                const by = Math.random() * height;
                const a = -0.35 + f * 0.72;
                const spd = 20 + f * 6;
                const count = 4 + (f % 2);
                for (let k = 0; k < count; k++) {
                    const side = k % 2 === 0 ? 1 : -1;
                    const rank = Math.ceil(k / 2);
                    birds.push({
                        x: bx - rank * 9,
                        y: by + side * rank * 5.5,
                        vx: Math.cos(a) * spd,
                        vy: Math.sin(a) * spd * TILT_Y,
                        phase: k * 0.9 + f * 2.1,
                    });
                }
            }
        }

        function seedDrones() {
            drones.length = 0;
            const count = Math.max(1, Math.min(2, Math.floor(width / 640)));
            for (let i = 0; i < count; i++) {
                const angle = 0.25 + (i * 0.94) % (Math.PI * 1.85);
                const speed = 28 + (i % 3) * 11;
                drones.push({
                    x: Math.random() * width,
                    y: Math.random() * height,
                    yaw: angle,
                    speed,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed * TILT_Y,
                    alt: 24 + (i % 3) * 9,
                    phase: Math.random() * Math.PI * 2,
                    kind: i % 2 === 0 ? 'quad' : 'solar',
                    color: i % 2 === 0 ? '#ffffff' : '#4ef2a1',
                });
            }
        }

        function buildTile(tx, ty, isDay) {
            const off = document.createElement('canvas');
            off.width = TILE_RES;
            off.height = TILE_RES;
            const oCtx = off.getContext('2d');
            const img = oCtx.createImageData(TILE_RES, TILE_RES);
            const data = img.data;
            const wx0 = tx * TILE_WORLD;
            const wy0 = ty * TILE_WORLD;
            const coarseStep = TILE_WORLD / COARSE_RES;

            // Single-pass coarse sampling with 1-cell apron (-1..COARSE_RES+1) for 100% seamless C1 tile slopes!
            let gIdx = 0;
            for (let cy = -1; cy <= COARSE_RES + 1; cy++) {
                const wy = wy0 + cy * coarseStep;
                for (let cx = -1; cx <= COARSE_RES + 1; cx++) {
                    sampleTerrainInto(wx0 + cx * coarseStep, wy, gIdx++);
                }
            }

            const waterDepth = new Uint8Array(TILE_RES * TILE_RES);
            const cellOut = [0, 0, 0, 0];
            const halfSlopeScale = 1.9 / coarseStep;
            const step = TILE_WORLD / TILE_RES;

            // Exact symmetric central-difference slopes + fast 1-octave world-continuous NW mountain ridge cast shadow!
            for (let cy = 0; cy <= COARSE_RES; cy++) {
                const row = (cy + 1) * COARSE_STRIDE;
                const rowUp = cy * COARSE_STRIDE;
                const rowDn = (cy + 2) * COARSE_STRIDE;
                const cWy = wy0 + cy * coarseStep;
                for (let cx = 0; cx <= COARSE_RES; cx++) {
                    const col = cx + 1;
                    const idxC = row + col;
                    coarseHx[idxC] = (coarseH[idxC + 1] - coarseH[idxC - 1]) * halfSlopeScale;
                    coarseHy[idxC] = (coarseH[rowDn + col] - coarseH[rowUp + col]) * halfSlopeScale;
                    // Seamless world-space NW horizon occlusion check (1 fast LUT valueNoise lookup!)
                    const cWx = wx0 + cx * coarseStep;
                    const nwElev = valueNoise((cWx - 56) * 0.0019 + 14.2, (cWy - 44) * 0.0019 + 7.6);
                    coarseSh[idxC] = clamp((nwElev - coarseH[idxC] - 0.045) * 7.2, 0, 1);
                }
            }

            const imgBuf32 = IS_LITTLE_ENDIAN ? new Uint32Array(img.data.buffer) : null;
            let hasWater = false;
            let idx = 0;
            let dIdx = 0;
            for (let py = 0; py < TILE_RES; py++) {
                const wy = wy0 + py * step;
                const cy = (py >> 1) + 1;
                const fy = (py & 1) * 0.5;
                const r0 = cy * COARSE_STRIDE;
                const r1 = r0 + COARSE_STRIDE;
                for (let px = 0; px < TILE_RES; px++) {
                    const wx = wx0 + px * step;
                    const cx = (px >> 1) + 1;
                    const fx = (px & 1) * 0.5;
                    const c00 = r0 + cx;
                    const c10 = c00 + 1;
                    const c01 = r1 + cx;
                    const c11 = c01 + 1;

                    let h, m, rv, patch, grove, hx, hy, relShadow;
                    if (fx === 0 && fy === 0) {
                        h = coarseH[c00]; m = coarseM[c00]; rv = coarseR[c00];
                        patch = coarsePatch[c00]; grove = coarseGrove[c00];
                        hx = coarseHx[c00]; hy = coarseHy[c00]; relShadow = coarseSh[c00];
                    } else if (fy === 0) {
                        h = (coarseH[c00] + coarseH[c10]) * 0.5;
                        m = (coarseM[c00] + coarseM[c10]) * 0.5;
                        rv = (coarseR[c00] + coarseR[c10]) * 0.5;
                        patch = (coarsePatch[c00] + coarsePatch[c10]) * 0.5;
                        grove = (coarseGrove[c00] + coarseGrove[c10]) * 0.5;
                        hx = (coarseHx[c00] + coarseHx[c10]) * 0.5;
                        hy = (coarseHy[c00] + coarseHy[c10]) * 0.5;
                        relShadow = (coarseSh[c00] + coarseSh[c10]) * 0.5;
                    } else if (fx === 0) {
                        h = (coarseH[c00] + coarseH[c01]) * 0.5;
                        m = (coarseM[c00] + coarseM[c01]) * 0.5;
                        rv = (coarseR[c00] + coarseR[c01]) * 0.5;
                        patch = (coarsePatch[c00] + coarsePatch[c01]) * 0.5;
                        grove = (coarseGrove[c00] + coarseGrove[c01]) * 0.5;
                        hx = (coarseHx[c00] + coarseHx[c01]) * 0.5;
                        hy = (coarseHy[c00] + coarseHy[c01]) * 0.5;
                        relShadow = (coarseSh[c00] + coarseSh[c01]) * 0.5;
                    } else {
                        h = (coarseH[c00] + coarseH[c10] + coarseH[c01] + coarseH[c11]) * 0.25;
                        m = (coarseM[c00] + coarseM[c10] + coarseM[c01] + coarseM[c11]) * 0.25;
                        rv = (coarseR[c00] + coarseR[c10] + coarseR[c01] + coarseR[c11]) * 0.25;
                        patch = (coarsePatch[c00] + coarsePatch[c10] + coarsePatch[c01] + coarsePatch[c11]) * 0.25;
                        grove = (coarseGrove[c00] + coarseGrove[c10] + coarseGrove[c01] + coarseGrove[c11]) * 0.25;
                        hx = (coarseHx[c00] + coarseHx[c10] + coarseHx[c01] + coarseHx[c11]) * 0.25;
                        hy = (coarseHy[c00] + coarseHy[c10] + coarseHy[c01] + coarseHy[c11]) * 0.25;
                        relShadow = (coarseSh[c00] + coarseSh[c10] + coarseSh[c01] + coarseSh[c11]) * 0.25;
                    }

                    shadeTerrainCell(wx, wy, h, m, rv, hx, hy, patch, grove, relShadow, isDay, cellOut);
                    if (imgBuf32) {
                        imgBuf32[dIdx] = 0xff000000 | ((cellOut[2] | 0) << 16) | ((cellOut[1] | 0) << 8) | (cellOut[0] | 0);
                    } else {
                        data[idx] = cellOut[0];
                        data[idx + 1] = cellOut[1];
                        data[idx + 2] = cellOut[2];
                        data[idx + 3] = 255;
                        idx += 4;
                    }
                    const dByte = cellOut[3];
                    waterDepth[dIdx++] = dByte;
                    if (dByte > 0) hasWater = true;
                }
            }
            oCtx.putImageData(img, 0, 0);

            // Deterministic 2.5D settlements for this tile (richly populated wilderness: cities, villages, camps & homesteads!)
            const settlements = [];
            const flagPalette = ['#f5b95b', '#4ef2a1', '#e85d75', '#2cf6ff', '#ff8c42'];
            const sRoll = hash2(tx * 29 + 11, ty * 43 + 7);
            const srx = 0.20 + hash2(tx + 3, ty + 19) * 0.60;
            const sry = 0.20 + hash2(tx + 17, ty + 5) * 0.60;
            const swx = wx0 + srx * TILE_WORLD;
            const swy = wy0 + sry * TILE_WORLD;
            const sHeight = coarseH[(Math.floor(sry * COARSE_RES) + 1) * COARSE_STRIDE + Math.floor(srx * COARSE_RES) + 1];

            if (sHeight >= 0.405 && sHeight <= 0.67 && sRoll < 0.50) {
                const kindRoll = hash2(tx * 7 + 53, ty * 13 + 31);
                const type = kindRoll < 0.33
                    ? 'camp'
                    : kindRoll < 0.65
                    ? 'village'
                    : kindRoll < 0.83
                    ? 'city'
                    : 'cabin';
                const flagColor = flagPalette[Math.floor(hash2(tx + 2, ty + 9) * flagPalette.length)];
                const buildings = [];
                const streetLights = [];

                if (type === 'city') {
                    // Complex multi-district rustic Solarpunk timber-and-stone city:
                    // Central stone & timber Lantern belfry spire, botanical glass greenhouses,
                    // half-timbered stone townhouses, solar-slate longhouses, workshops & cozy cabins.
                    buildings.push({
                        kind: 'spire',
                        ox: 2,
                        oy: -8,
                        w: 14,
                        d: 13,
                        h: 26,
                        roofStyle: 'copper',
                        variant: 0,
                        seed: hash2(tx + 1, ty + 1) * 100,
                    });

                    // Inner ring: 8 rustic landmarks (greenhouses, townhouses & workshops) with airy cobblestone spacing
                    const innerCount = 8;
                    for (let i = 0; i < innerCount; i++) {
                        const a = (i / innerCount) * Math.PI * 2 + hash2(i + tx, ty + 2) * 0.20;
                        const r = 32 + hash2(i * 7 + tx, ty + 5) * 11;
                        const ox = Math.cos(a) * r;
                        const oy = Math.sin(a) * r;
                        const kind = (i === 1 || i === 5) ? 'dome' : (i === 3 || i === 7) ? 'workshop' : 'tower';
                        const vHash = hash2(tx * 3 + i, ty * 7 + 2);
                        buildings.push({
                            kind,
                            ox,
                            oy,
                            w: kind === 'dome' ? 21 : 15 + (i % 2) * 3,
                            d: kind === 'dome' ? 16 : 11 + (i % 2) * 3,
                            h: kind === 'dome' ? 12 : 14 + (i % 3) * 3,
                            roofStyle: vHash < 0.4 ? 'slate' : vHash < 0.75 ? 'cedar' : 'terracotta',
                            variant: i % 3,
                            hasPorch: i % 2 === 0,
                            seed: vHash * 100,
                        });
                        streetLights.push({ ox: ox * 0.62, oy: oy * 0.62 });
                    }

                    // Outer district ring: 14-18 rustic longhouses, workshops, townhouses & cabins
                    const outerCount = 14 + Math.floor(hash2(tx + 19, ty + 11) * 5);
                    for (let i = 0; i < outerCount; i++) {
                        const a = (i / outerCount) * Math.PI * 2 + hash2(i * 3 + tx, ty + 13) * 0.22;
                        const r = 58 + hash2(i * 11 + tx, ty + 7) * 26;
                        const ox = Math.cos(a) * r;
                        const oy = Math.sin(a) * r;
                        if (sampleTerrain(swx + ox, swy + oy).height < 0.412) continue;
                        const kind = i % 4 === 0 ? 'solar_hall' : (i % 4 === 1 ? 'workshop' : (i % 5 === 0 ? 'tower' : (i % 7 === 0 ? 'dome' : 'cabin')));
                        const vHash = hash2(tx * 5 + i * 3, ty * 11 + i);
                        buildings.push({
                            kind,
                            ox,
                            oy,
                            w: kind === 'tower' ? 15 : (kind === 'solar_hall' ? 19 : 13 + (i % 3) * 2),
                            d: kind === 'solar_hall' ? 13 : 9 + (i % 2) * 2,
                            h: kind === 'tower' ? 14 : (kind === 'solar_hall' ? 10 : 8 + (i % 2) * 2),
                            roofStyle: vHash < 0.38 ? 'cedar' : vHash < 0.68 ? 'slate' : vHash < 0.88 ? 'rust_tin' : 'thatch',
                            variant: Math.floor(vHash * 3),
                            hasPorch: vHash > 0.42,
                            seed: vHash * 100,
                        });
                        if (i % 2 === 0) {
                            streetLights.push({ ox: ox * 0.78, oy: oy * 0.78 });
                        }
                    }
                    buildings.sort((a, b) => a.oy - b.oy);
                } else if (type === 'village') {
                    const count = 6 + Math.floor(hash2(tx + 8, ty + 1) * 4);
                    for (let i = 0; i < count; i++) {
                        const a = (i / count) * Math.PI * 2 + hash2(i + tx, ty) * 0.34;
                        const r = 23 + hash2(i * 5 + tx, ty + 3) * 22;
                        const ox = Math.cos(a) * r;
                        const oy = Math.sin(a) * r;
                        const vHash = hash2(tx * 9 + i, ty * 4 + 7);
                        const kind = i === 0 ? 'solar_hall'
                            : i === 1 ? 'workshop'
                            : (i === 2 && vHash > 0.4) ? 'dome'
                            : (i === 3 && vHash > 0.55) ? 'tower'
                            : 'cabin';
                        buildings.push({
                            kind,
                            ox,
                            oy,
                            w: kind === 'solar_hall' ? 19 : kind === 'dome' ? 18 : 13 + (i % 3) * 2,
                            d: kind === 'solar_hall' ? 13 : 9 + (i % 2) * 2,
                            h: kind === 'tower' ? 13 : kind === 'solar_hall' ? 10 : 8 + (i % 2) * 2,
                            roofStyle: vHash < 0.45 ? 'cedar' : vHash < 0.75 ? 'thatch' : 'slate',
                            variant: Math.floor(vHash * 3),
                            hasPorch: i > 0 && vHash > 0.35,
                            seed: vHash * 100,
                        });
                    }
                    buildings.sort((a, b) => a.oy - b.oy);
                } else if (type === 'camp') {
                    const count = 3 + Math.floor(hash2(tx + 14, ty + 6) * 3);
                    for (let i = 0; i < count; i++) {
                        const a = (i / count) * Math.PI * 2 + 0.4 + hash2(tx + i, ty) * 0.3;
                        const r = 14 + hash2(tx + i * 3, ty + i * 9) * 8;
                        const vHash = hash2(tx + i * 7, ty + i * 13);
                        buildings.push({
                            kind: (i % 2 === 1 || vHash > 0.55) ? 'tent_bell' : 'tent',
                            ox: Math.cos(a) * r,
                            oy: Math.sin(a) * r,
                            w: 12,
                            d: 9,
                            h: 7.5,
                            variant: Math.floor(vHash * 3),
                            seed: vHash * 100,
                        });
                    }
                    buildings.sort((a, b) => a.oy - b.oy);
                } else {
                    const vHash = hash2(tx + 3, ty + 17);
                    buildings.push({
                        kind: 'cabin',
                        ox: -6,
                        oy: -2,
                        w: 15,
                        d: 10.5,
                        h: 8.5,
                        roofStyle: vHash < 0.55 ? 'cedar' : 'slate',
                        variant: Math.floor(vHash * 3),
                        hasPorch: true,
                        seed: vHash * 100,
                    });
                    if (vHash > 0.35) {
                        buildings.push({
                            kind: vHash > 0.70 ? 'dome' : 'workshop',
                            ox: 14,
                            oy: 6,
                            w: 14,
                            d: 10,
                            h: 8,
                            roofStyle: 'cedar',
                            variant: 1,
                            hasPorch: false,
                            seed: vHash * 73,
                        });
                    }
                }

                settlements.push({
                    id: tx + ':' + ty,
                    type,
                    wx: swx,
                    wy: swy,
                    seed: sRoll * 1000,
                    flagColor,
                    buildings,
                    streetLights,
                    smokeTimer: Math.random() * 0.7,
                });
            }

            // Secondary trailside camp or riverside homestead outpost so the wilderness feels richly inhabited
            const hasBigHub = settlements.length > 0 && (settlements[0].type === 'city' || settlements[0].type === 'village');
            const s2Roll = hash2(tx * 59 + 19, ty * 71 + 3);
            if (!hasBigHub && s2Roll < 0.28) {
                const r2x = 0.14 + hash2(tx * 11 + 5, ty * 3 + 29) * 0.72;
                const r2y = 0.14 + hash2(tx * 7 + 31, ty * 13 + 11) * 0.72;
                const s2wx = wx0 + r2x * TILE_WORLD;
                const s2wy = wy0 + r2y * TILE_WORLD;
                const s2h = coarseH[(Math.floor(r2y * COARSE_RES) + 1) * COARSE_STRIDE + Math.floor(r2x * COARSE_RES) + 1];
                const tooClose = settlements.length > 0 && Math.hypot(s2wx - settlements[0].wx, s2wy - settlements[0].wy) < 58;
                if (!tooClose && s2h >= 0.405 && s2h <= 0.66) {
                    const isCamp2 = hash2(tx + 91, ty + 47) < 0.62;
                    const blds2 = [];
                    if (isCamp2) {
                        const tc = 2 + Math.floor(hash2(tx + 33, ty + 19) * 2);
                        for (let i = 0; i < tc; i++) {
                            const a = (i / tc) * Math.PI * 2 + 0.7;
                            blds2.push({
                                kind: i % 2 === 0 ? 'tent' : 'tent_bell',
                                ox: Math.cos(a) * 14,
                                oy: Math.sin(a) * 14,
                                w: 11.5,
                                d: 8.5,
                                h: 7,
                                variant: i % 3,
                                seed: (tx * 7 + i * 19) & 127,
                            });
                        }
                    } else {
                        blds2.push({
                            kind: hash2(tx + 12, ty + 8) < 0.55 ? 'cabin' : 'workshop',
                            ox: 0,
                            oy: 0,
                            w: 14,
                            d: 10,
                            h: 8,
                            roofStyle: 'cedar',
                            variant: 0,
                            hasPorch: true,
                            seed: (tx * 13 + ty) & 127,
                        });
                    }
                    settlements.push({
                        id: tx + ':' + ty + ':b',
                        type: isCamp2 ? 'camp' : 'cabin',
                        wx: s2wx,
                        wy: s2wy,
                        seed: s2Roll * 1000 + 77,
                        flagColor: flagPalette[Math.floor(hash2(tx + 17, ty + 41) * flagPalette.length)],
                        buildings: blds2,
                        streetLights: [],
                        smokeTimer: Math.random() * 0.7,
                    });
                }
            }

            // Deterministic realistic 3D trees clustered into lush wilderness forest stands (O(1) coarse lookup!)
            const trees = [];
            const treeAttempts = 72;
            for (let i = 0; i < treeAttempts; i++) {
                const rx = hash2(tx * 37 + i * 11, ty * 19 + 3);
                const ry = hash2(tx * 17 + i * 7, ty * 29 + 13);
                const gIdx0 = (Math.floor(ry * COARSE_RES) + 1) * COARSE_STRIDE + Math.floor(rx * COARSE_RES) + 1;
                const h = coarseH[gIdx0];
                if (h < 0.408 || h > 0.66) continue;
                const twx = wx0 + rx * TILE_WORLD;
                const twy = wy0 + ry * TILE_WORLD;
                const m = coarseM[gIdx0];
                // Strong natural forest clustering (thick overlapping woodland stands, clear open meadows)
                const grove = coarseGrove[gIdx0];
                const prob = clamp((m > 0.45 ? 0.56 : 0.14) + (grove - 0.44) * 1.15, 0.04, 0.94);
                if (hash2(tx + i * 23, ty + i * 5) > prob) continue;

                // Keep clearings around all settlements on this tile open
                let inClearing = false;
                for (let sIdx = 0; sIdx < settlements.length; sIdx++) {
                    const s = settlements[sIdx];
                    const clearR = s.type === 'city' ? 88 : s.type === 'village' ? 52 : s.type === 'camp' ? 30 : 25;
                    if (Math.hypot(twx - s.wx, twy - s.wy) < clearR) {
                        inClearing = true;
                        break;
                    }
                }
                if (inClearing) continue;

                const spRoll = hash2(tx * 5 + i * 13, ty * 11 + i * 7);
                let kind;
                if (h < 0.455 && m > 0.52 && spRoll < 0.42) {
                    kind = 'willow';
                } else if (h > 0.56) {
                    kind = spRoll < 0.72 ? 'spruce' : spRoll < 0.92 ? 'pine' : 'autumn';
                } else if (spRoll < 0.34) {
                    kind = 'spruce';
                } else if (spRoll < 0.60) {
                    kind = 'pine';
                } else if (spRoll < 0.80) {
                    kind = 'oak';
                } else if (spRoll < 0.91) {
                    kind = 'birch';
                } else {
                    kind = 'autumn';
                }

                const sizeVar = hash2(i + tx * 3, ty + 41);
                const hVar = hash2(i * 5 + 9, ty + tx * 2);
                const trR = (kind === 'oak' || kind === 'willow' ? 4.8 : kind === 'birch' ? 3.4 : 4.0) + sizeVar * 3.8;
                const trH = (kind === 'spruce' ? 14 : kind === 'pine' ? 12 : kind === 'birch' ? 11 : 9.5) + hVar * 7.5;
                const trSeed = hash2(tx * 13 + i, ty * 17 + i) * 100;
                const scX = trR * (1 / TREE_SPR_BASE_R);
                const scY = trH * (1 / TREE_SPR_BASE_H);
                trees.push({
                    wx: twx,
                    wy: twy,
                    r: trR,
                    h: trH,
                    variant: (trSeed | 0) % 3,
                    sprOx: TREE_SPR_AX * scX,
                    sprOy: TREE_SPR_AY * scY,
                    sprW: TREE_SPR_W * scX,
                    sprH: TREE_SPR_H * scY,
                    kind,
                });
            }
            trees.sort((a, b) => a.wy - b.wy);

            // Deterministic 2.5D highland granite boulders & calm-bank shoreline reeds (O(1) coarse lookup!)
            const props = [];
            for (let i = 0; i < 12; i++) {
                const prx = hash2(tx * 47 + i * 13, ty * 23 + 9);
                const pry = hash2(tx * 29 + i * 5, ty * 41 + 17);
                const gIdx0 = (Math.floor(pry * COARSE_RES) + 1) * COARSE_STRIDE + Math.floor(prx * COARSE_RES) + 1;
                const ph = coarseH[gIdx0];
                const pm = coarseM[gIdx0];
                if (ph >= 0.62 && ph <= 0.77) {
                    props.push({
                        kind: 'rock',
                        wx: wx0 + prx * TILE_WORLD,
                        wy: wy0 + pry * TILE_WORLD,
                        r: 2.2 + hash2(tx + i * 11, ty + i * 3) * 3.2,
                        seed: hash2(tx * 3 + i, ty * 7 + i) * 100,
                    });
                } else if (ph >= 0.370 && ph <= 0.405 && pm > 0.46) {
                    props.push({
                        kind: 'reeds',
                        wx: wx0 + prx * TILE_WORLD,
                        wy: wy0 + pry * TILE_WORLD,
                        r: 2.5 + hash2(tx + i * 7, ty + i * 19) * 2.2,
                        seed: hash2(tx * 9 + i, ty * 5 + i) * 100,
                    });
                }
            }

            // Spawn slow-moving 3D wooden boats (tugboats & sailboats) once per water tile
            const tileKey = tx + ',' + ty;
            if (hasWater && !spawnedWaterTiles.has(tileKey) && boats.length < 4) {
                spawnedWaterTiles.add(tileKey);
                if (spawnedWaterTiles.size > 400) spawnedWaterTiles.clear();
                const brx = hash2(tx + 61, ty + 12);
                const bry = hash2(tx + 24, ty + 73);
                const bh = coarseH[(Math.floor(bry * COARSE_RES) + 1) * COARSE_STRIDE + Math.floor(brx * COARSE_RES) + 1];
                if (bh < 0.33 && hash2(tx * 19, ty * 23) < 0.48) {
                    const bwx = wx0 + brx * TILE_WORLD;
                    const bwy = wy0 + bry * TILE_WORLD;
                    const angle = hash2(tx + 5, ty + 88) * Math.PI * 2;
                    const spd = 2.4 + hash2(tx + 9, ty + 4) * 2.6;
                    boats.push({
                        wx: bwx,
                        wy: bwy,
                        vx: Math.cos(angle) * spd,
                        vy: Math.sin(angle) * spd,
                        angle,
                        kind: hash2(tx + 31, ty + 17) < 0.56 ? 'tug' : 'sail',
                        seed: hash2(tx, ty) * 1000,
                        wake: [],
                        smokeTimer: Math.random() * 0.8,
                    });
                }
            }

            return { canvas: off, waterDepth, hasWater, tx, ty, isDay, trees, settlements, props };
        }

        // Draw subtle 2.5D faceted highland granite boulders or wind-swaying shoreline reeds
        function drawNaturalProp(sx, sy, p, t, isDay) {
            if (p.kind === 'rock') {
                const r = p.r;
                // Grounded SE cast shadow
                ctx.fillStyle = isDay ? 'rgba(10, 18, 12, 0.42)' : 'rgba(0, 0, 0, 0.58)';
                ctx.beginPath();
                ctx.ellipse(sx + r * 0.72, sy + r * 0.30, r * 1.25, r * 0.62, 0.22, 0, Math.PI * 2);
                ctx.fill();
                // Shaded granite body
                ctx.fillStyle = isDay ? '#73726c' : '#252c2d';
                ctx.beginPath();
                ctx.moveTo(sx - r, sy + r * 0.2);
                ctx.lineTo(sx - r * 0.45, sy - r * 0.72);
                ctx.lineTo(sx + r * 0.4, sy - r * 0.62);
                ctx.lineTo(sx + r * 1.0, sy + r * 0.18);
                ctx.lineTo(sx + r * 0.2, sy + r * 0.48);
                ctx.closePath();
                ctx.fill();
                // Sunlit NW facet
                ctx.fillStyle = isDay ? '#a3a198' : '#3a4547';
                ctx.beginPath();
                ctx.moveTo(sx - r, sy + r * 0.2);
                ctx.lineTo(sx - r * 0.45, sy - r * 0.72);
                ctx.lineTo(sx + r * 0.22, sy - r * 0.35);
                ctx.lineTo(sx - r * 0.15, sy + r * 0.28);
                ctx.closePath();
                ctx.fill();
            } else {
                // Shoreline reed & cattail cluster swaying gently in the lake breeze
                const sway = Math.sin(t * 1.8 + p.seed) * 1.2;
                ctx.strokeStyle = isDay ? '#6d8242' : '#1c3824';
                ctx.lineWidth = 0.8;
                for (let b = -2; b <= 2; b++) {
                    const bx = sx + b * 1.25;
                    const bh = p.r * (1.2 + ((Math.abs(b) + Math.floor(p.seed)) % 2) * 0.4);
                    ctx.beginPath();
                    ctx.moveTo(bx, sy);
                    ctx.quadraticCurveTo(bx + b * 0.3 + sway * 0.5, sy - bh * 0.55, bx + b * 0.5 + sway, sy - bh);
                    ctx.stroke();
                }
            }
        }

        // Real-time physically projected terrain shadows cast SE by the live volumetric cloud slab!
        function drawCloudShadows(t, isDay) {
            const innerW = CLOUD_SIM_W - CLOUD_PAD * 2;
            const innerH = CLOUD_SIM_H - CLOUD_PAD * 2;
            const cellW = lastCloudW / innerW;
            const cellH = lastCloudH / innerH;
            const padPxX = CLOUD_PAD * cellW;
            const padPxY = CLOUD_PAD * cellH;
            const drawW = lastCloudW + padPxX * 2;
            const drawH = lastCloudH + padPxY * 2;
            const dCamX = camX - lastCloudCamX;
            const dCamY = camY - lastCloudCamY;
            const dtSim = t - lastCloudT;
            const shShiftX = -dCamX * 1.08 + dtSim * CLOUD_WIND_X + 86;
            const shShiftY = (-dCamY * 1.08 + dtSim * CLOUD_WIND_Y) * TILT_Y + 56;
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(cloudShadowCanvas, -padPxX + shShiftX, -padPxY + shShiftY, drawW, drawH);
            ctx.restore();
        }

        // Dynamic 3D volumetric cumulus & cirrus cloud deck gliding overhead with 60 FPS sub-pixel reprojection!
        function drawCloudOverlay(t, isDay) {
            const innerW = CLOUD_SIM_W - CLOUD_PAD * 2;
            const innerH = CLOUD_SIM_H - CLOUD_PAD * 2;
            const cellW = lastCloudW / innerW;
            const cellH = lastCloudH / innerH;
            const padPxX = CLOUD_PAD * cellW;
            const padPxY = CLOUD_PAD * cellH;
            const drawW = lastCloudW + padPxX * 2;
            const drawH = lastCloudH + padPxY * 2;
            const dCamX = camX - lastCloudCamX;
            const dCamY = camY - lastCloudCamY;
            const dtSim = t - lastCloudT;
            const shiftX = -dCamX * 1.16 + dtSim * CLOUD_WIND_X;
            const shiftY = (-dCamY * 1.16 + dtSim * CLOUD_WIND_Y) * TILT_Y;
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(cloudTopCanvas, -padPxX + shiftX, -padPxY + shiftY, drawW, drawH);
            ctx.restore();
        }

        // Distant soaring wilderness bird V-flocks (Day) for scale & living atmosphere
        function drawBirds(dt, t, isDay) {
            if (!isDay) return;
            ctx.save();
            ctx.strokeStyle = 'rgba(34, 42, 36, 0.58)';
            ctx.lineWidth = 1.05;
            for (let i = 0; i < birds.length; i++) {
                const b = birds[i];
                b.x += b.vx * dt;
                b.y += b.vy * dt;
                if (b.x < -30) b.x = width + 25;
                if (b.x > width + 30) b.x = -25;
                if (b.y < -30) b.y = height + 25;
                if (b.y > height + 30) b.y = -25;

                const flap = Math.sin(t * 7.5 + b.phase) * 1.9;
                // Tiny high-altitude ground shadow
                ctx.fillStyle = 'rgba(18, 30, 20, 0.10)';
                ctx.beginPath();
                ctx.arc(b.x + 14, b.y + 16, 1.5, 0, Math.PI * 2);
                ctx.fill();

                ctx.beginPath();
                ctx.moveTo(b.x - 3.2, b.y - flap);
                ctx.quadraticCurveTo(b.x - 1.2, b.y - 1.2, b.x, b.y);
                ctx.quadraticCurveTo(b.x + 1.2, b.y - 1.2, b.x + 3.2, b.y - flap);
                ctx.stroke();
            }
            ctx.restore();
        }

        // Pre-baked 64x64 seamless tileable isometric water normal map + squared-distance Voronoi caustic map (8x faster startup!)
        const WMAP_SIZE = 64;
        const WMAP_MASK = WMAP_SIZE - 1;
        let waterMapsReady = false;
        const waterNormX = new Float32Array(WMAP_SIZE * WMAP_SIZE);
        const waterNormY = new Float32Array(WMAP_SIZE * WMAP_SIZE);
        const waterWaveH = new Float32Array(WMAP_SIZE * WMAP_SIZE);
        const waterVoronoi = new Float32Array(WMAP_SIZE * WMAP_SIZE);

        function ensureWaterMaps() {
            if (waterMapsReady) return;
            waterMapsReady = true;

            for (let y = 0; y < WMAP_SIZE; y++) {
                const v = y / WMAP_SIZE;
                for (let x = 0; x < WMAP_SIZE; x++) {
                    const u = x / WMAP_SIZE;
                    const warp = periodicFbm(u + 0.13, v + 0.27, 4, 2) * 0.14;
                    const h1 = periodicFbm(u + warp, v * 2 + warp * 0.5, 4, 3);
                    const h2 = periodicFbm(u * 2 - warp * 0.4 + 0.37, v * 4 + 0.19, 8, 2);
                    waterWaveH[y * WMAP_SIZE + x] = (h1 * 0.68 + h2 * 0.32) - 0.5;
                }
            }
            for (let y = 0; y < WMAP_SIZE; y++) {
                const ym = (y - 1) & WMAP_MASK;
                const yp = (y + 1) & WMAP_MASK;
                const row = y * WMAP_SIZE;
                const rowM = ym * WMAP_SIZE;
                const rowP = yp * WMAP_SIZE;
                for (let x = 0; x < WMAP_SIZE; x++) {
                    const xm = (x - 1) & WMAP_MASK;
                    const xp = (x + 1) & WMAP_MASK;
                    waterNormX[row + x] = (waterWaveH[row + xp] - waterWaveH[row + xm]) * 1.15;
                    waterNormY[row + x] = (waterWaveH[rowP + x] - waterWaveH[rowM + x]) * 1.65;
                }
            }

            // Squared-distance 9-neighbor Voronoi (1 sqrt instead of 9 per pixel!)
            const cellGrid = 8;
            const ptsX = new Float32Array(cellGrid * cellGrid);
            const ptsY = new Float32Array(cellGrid * cellGrid);
            for (let cy = 0; cy < cellGrid; cy++) {
                for (let cx = 0; cx < cellGrid; cx++) {
                    const idx = cy * cellGrid + cx;
                    ptsX[idx] = cx + 0.12 + hash2(cx * 17 + 5, cy * 29 + 11) * 0.76;
                    ptsY[idx] = cy + 0.12 + hash2(cx * 31 + 19, cy * 13 + 7) * 0.76;
                }
            }
            for (let y = 0; y < WMAP_SIZE; y++) {
                const fy = (y / WMAP_SIZE) * cellGrid;
                const cy0 = Math.floor(fy);
                for (let x = 0; x < WMAP_SIZE; x++) {
                    const fx = (x / WMAP_SIZE) * cellGrid;
                    const cx0 = Math.floor(fx);
                    let d1sq = 99.0, d2sq = 99.0;
                    for (let oy = -1; oy <= 1; oy++) {
                        const ncy = (cy0 + oy + cellGrid) % cellGrid;
                        const dyShift = cy0 + oy - ncy;
                        const pRow = ncy * cellGrid;
                        for (let ox = -1; ox <= 1; ox++) {
                            const ncx = (cx0 + ox + cellGrid) % cellGrid;
                            const pIdx = pRow + ncx;
                            const ddx = fx - (ptsX[pIdx] + (cx0 + ox - ncx));
                            const ddy = fy - (ptsY[pIdx] + dyShift);
                            const dsq = ddx * ddx + ddy * ddy;
                            if (dsq < d1sq) { d2sq = d1sq; d1sq = dsq; }
                            else if (dsq < d2sq) { d2sq = dsq; }
                        }
                    }
                    const edge = clamp(1.0 - (Math.sqrt(d2sq) - Math.sqrt(d1sq)) * 4.2, 0, 1);
                    waterVoronoi[y * WMAP_SIZE + x] = edge * edge;
                }
            }
        }

        // Realistic isometric water shader (Anno 1800 / AoE2 DE / Manor Lords inspired):
        // - Dual cross-scrolling normal maps + Kelvin boat-wake interference
        // - 3-stop Beer-Lambert depth palette with translucent sandy littoral edge
        // - Dual-scrolling cellular Voronoi underwater caustics in shallow zones
        // - Two-layer shoreline foam: organic contact lace + rolling inward beach swash waves
        // - Live Fresnel sky & passing cumulus cloud reflections + calm microfacet sun/moon glints
        const activeBoatData = new Float32Array(64); // [wx, wy, cosA, sinA] x 16
        const glintData = new Float32Array(84);      // [x, y, intensity] x 28
        let glintCount = 0;
        function drawWaterPhysics(t, isDay, hasAnyWater) {
            if (!hasAnyWater || !waterImg || !waterBuf32) return;
            ensureWaterMaps();

            // 20 Hz calm water simulation + 60 FPS sub-pixel camera-locked reprojection!
            const shouldSimulate = waterDirty || ((waterFrameIdx++ % 3) === 0);
            if (shouldSimulate) {
                waterDirty = false;
                lastWaterCamX = camX;
                lastWaterCamY = camY;
                waterBuf32.fill(0);
                const data = waterImg.data;

                const vx = 0;
                const vy = Math.sqrt(1 - TILT_Y * TILT_Y);
                const vz = TILT_Y;
                const lx = isDay ? -0.360 : -0.321;
                const ly = isDay ? -0.679 : -0.723;
                const lz = isDay ? 0.639 : 0.612;
                const hx0 = lx + vx;
                const hy0 = ly + vy;
                const hz0 = lz + vz;
                const hLen = Math.hypot(hx0, hy0, hz0);
                const hx = hx0 / hLen;
                const hy = hy0 / hLen;
                const hz = hz0 / hLen;

                // 3-stop realistic isometric water depth palette (calmer, deeper filmic Day tones!)
                const shalR = isDay ? 48 : 16,  shalG = isDay ? 114 : 44, shalB = isDay ? 108 : 52;
                const midR  = isDay ? 20 : 9,   midG  = isDay ? 76 : 28,  midB  = isDay ? 96 : 42;
                const deepR = isDay ? 9 : 3,    deepG = isDay ? 35 : 11,  deepB = isDay ? 60 : 21;

                const skyR = isDay ? 120 : 20,  skyG = isDay ? 148 : 42,  skyB = isDay ? 166 : 58;
                const cldR = isDay ? 196 : 58,  cldG = isDay ? 204 : 86,  cldB = isDay ? 212 : 108;
                const specR = isDay ? 236 : 186, specG = isDay ? 230 : 218, specB = isDay ? 204 : 238;
                const sssR = isDay ? 30 : 12,   sssG = isDay ? 124 : 62,  sssB = isDay ? 110 : 60;
                const fR = isDay ? 204 : 92,    fG = isDay ? 214 : 128,   fB = isDay ? 216 : 136;

                const causticMul = isDay ? 22 : 11;
                const sssMul = isDay ? 0.13 : 0.09;
                const fresMul = isDay ? 0.84 : 0.72;
                const broadMul = isDay ? 0.11 : 0.09;
                const sharpMul = isDay ? 0.48 : 0.44;
                const contactFoamMul = isDay ? 0.52 : 0.26;
                const swashFoamMul = isDay ? 0.28 : 0.14;

                let boatCount = 0;
                for (let i = 0; i < boats.length && boatCount < 16; i++) {
                    const b = boats[i];
                    const sx = toScreenX(b.wx);
                    const sy = toScreenY(b.wy);
                    if (sx > -90 && sx < width + 90 && sy > -90 && sy < height + 90) {
                        const bi = boatCount * 4;
                        activeBoatData[bi] = b.wx;
                        activeBoatData[bi + 1] = b.wy;
                        activeBoatData[bi + 2] = Math.cos(b.angle);
                        activeBoatData[bi + 3] = Math.sin(b.angle);
                        boatCount++;
                    }
                }

                // Dual cross-scrolling UV offsets (scaled for 64x64 water map: identical physical wave size!)
                const u1Off = t * 0.72;
                const v1Off = t * 1.05;
                const u2Off = -t * 0.58;
                const v2Off = t * 0.82;
                const c1Off = t * 1.2;
                const c2Off = -t * 0.9;
                const swashPhase = t * 0.24;
                const cldInnerW = CLOUD_SIM_W - CLOUD_PAD * 2;
                const cldInnerH = CLOUD_SIM_H - CLOUD_PAD * 2;
                const cldSxScale = cldInnerW / Math.max(1, width);
                const cldSyScale = cldInnerH / Math.max(1, height);

                const resOverWorld = TILE_RES / TILE_WORLD;
                const invTilt = 1 / TILT_Y;
                const invWaterScale = 1 / waterScale;
                glintCount = 0;

                for (let py = 0; py < waterH; py++) {
                    const screenY = (py + 0.5) * waterScale;
                    const wy = camY + screenY * invTilt;
                    const ty = Math.floor(wy / TILE_WORLD);
                    let localPy = Math.floor((wy - ty * TILE_WORLD) * resOverWorld);
                    if (localPy < 0) localPy = 0; else if (localPy >= TILE_RES) localPy = TILE_RES - 1;
                    const rowOffset = localPy * TILE_RES;
                    const wRowOff = py * waterW;

                    // Precompute row coordinates in dual 64x64 water maps & cloud reflection map
                    const v1Row = (Math.floor(wy * 0.31 + v1Off) & WMAP_MASK) * WMAP_SIZE;
                    const v2Row = (Math.floor(wy * 0.52 + v2Off) & WMAP_MASK) * WMAP_SIZE;
                    const cv1Row = (Math.floor(wy * 0.46 + c1Off) & WMAP_MASK) * WMAP_SIZE;
                    const cv2Row = (Math.floor(wy * 0.69 + c2Off) & WMAP_MASK) * WMAP_SIZE;
                    const cldBaseY = CLOUD_PAD + screenY * cldSyScale;

                    let cachedTx = 1e9;
                    let cachedTile = null;

                    for (let px = 0; px < waterW; px++) {
                        const screenX = (px + 0.5) * waterScale;
                        const wx = camX + screenX;
                        const tx = Math.floor(wx / TILE_WORLD);
                        if (tx !== cachedTx) {
                            cachedTx = tx;
                            cachedTile = tileCache.get(tx + ',' + ty) || null;
                        }
                        if (!cachedTile || !cachedTile.hasWater) {
                            const nextTileScreenX = (tx + 1) * TILE_WORLD - camX;
                            const jumpPx = Math.floor(nextTileScreenX * invWaterScale) - 1;
                            if (jumpPx > px) px = jumpPx;
                            continue;
                        }

                        let localPx = Math.floor((wx - tx * TILE_WORLD) * resOverWorld);
                        if (localPx < 0) localPx = 0; else if (localPx >= TILE_RES) localPx = TILE_RES - 1;
                        const depthByte = cachedTile.waterDepth[rowOffset + localPx];
                        if (depthByte === 0) continue;

                        const depth = depthByte * (1 / 255);
                        const shoreDamp = depth < 0.24 ? 0.30 + (depth / 0.24) * 0.70 : 1.0;

                        // Dual cross-scrolling organic water normal map sampling (Anno 1800 / AoE2 DE technique!)
                        const idx1 = v1Row + (Math.floor(wx * 0.29 + u1Off) & WMAP_MASK);
                        const idx2 = v2Row + (Math.floor(wx * 0.48 + u2Off) & WMAP_MASK);
                        let dhx = (waterNormX[idx1] * 0.62 + waterNormX[idx2] * 0.38) * shoreDamp;
                        let dhy = (waterNormY[idx1] * 0.62 + waterNormY[idx2] * 0.38) * shoreDamp;
                        const waveH = (waterWaveH[idx1] * 0.62 + waterWaveH[idx2] * 0.38) * 1.8 * shoreDamp;

                        // Physical 19.47° Kelvin V-wake wave interference behind slow-moving boats
                        if (boatCount > 0) {
                            for (let b = 0; b < boatCount; b++) {
                                const bi = b * 4;
                                const dx = wx - activeBoatData[bi];
                                if (dx > 64 || dx < -64) continue;
                                const dy = wy - activeBoatData[bi + 1];
                                if (dy > 64 || dy < -64) continue;
                                const cosA = activeBoatData[bi + 2];
                                const sinA = activeBoatData[bi + 3];
                                const along = dx * cosA + dy * sinA;
                                if (along < 4 && along > -58) {
                                    const across = -dx * sinA + dy * cosA;
                                    const absAcross = across < 0 ? -across : across;
                                    const wedge = (-along) * 0.38 + 3.5;
                                    if (absAcross < wedge + 5) {
                                        const edgeDist = absAcross > wedge ? absAcross - wedge : wedge - absAcross;
                                        const env = Math.exp(-edgeDist * 0.28 + along * 0.038);
                                        const wi = (((-along) * 0.38 - absAcross * 0.56 - t * 1.4) * LUT_SCALE) & LUT_MASK;
                                        const wakeSlope = COS_LUT[wi] * 0.16 * env;
                                        const sign = across >= 0 ? 1 : -1;
                                        dhx += (-sinA * sign) * wakeSlope;
                                        dhy += (cosA * sign) * wakeSlope;
                                    }
                                }
                            }
                        }

                        const invN = 1 / Math.sqrt(dhx * dhx + dhy * dhy + 1);
                        const nx = -dhx * invN;
                        const ny = -dhy * invN;
                        const nz = invN;

                        // 3-stop Beer-Lambert depth color column (shallow emerald-sand -> mid alpine teal -> deep navy)
                        const absorb = ABSORB_LUT[depthByte];
                        let r, g, bCol;
                        if (absorb > 0.45) {
                            const kt = (absorb - 0.45) * (1 / 0.55);
                            r = midR + (shalR - midR) * kt;
                            g = midG + (shalG - midG) * kt;
                            bCol = midB + (shalB - midB) * kt;
                        } else {
                            const kt = absorb * (1 / 0.45);
                            r = deepR + (midR - deepR) * kt;
                            g = deepG + (midG - deepG) * kt;
                            bCol = deepB + (midB - deepB) * kt;
                        }

                        // Dual-scrolling cellular Voronoi caustics projected onto shallow river/lake beds!
                        const vIdx1 = cv1Row + (Math.floor(wx * 0.44 + c1Off + dhx * 5) & WMAP_MASK);
                        const vIdx2 = cv2Row + (Math.floor(wx * 0.66 - c2Off + dhy * 5) & WMAP_MASK);
                        const vorVal = waterVoronoi[vIdx1] * 0.62 + waterVoronoi[vIdx2] * 0.58;
                        if (depth < 0.48) {
                            const shallowFade = 1 - depth * (1 / 0.48);
                            const cBoost = vorVal * shallowFade * shallowFade * causticMul;
                            r += cBoost * 0.82;
                            g += cBoost * 1.06;
                            bCol += cBoost * 0.94;
                        }

                        // Subtle emerald subsurface scattering through sunlit wave crests
                        if (waveH > 0.14) {
                            const sss = (waveH - 0.14) * sssMul;
                            r += sssR * sss;
                            g += sssG * sss;
                            bCol += sssB * sss;
                        }

                        // Schlick Fresnel sky + live perturbed passing cloud reflection!
                        let ndv = nx * vx + ny * vy + nz * vz;
                        if (ndv < 0) ndv = 0; else if (ndv > 1) ndv = 1;
                        const om = 1 - ndv;
                        const om2 = om * om;
                        let reflAmt = (0.03 + 0.97 * (om2 * om2 * om)) * fresMul + 0.05;
                        if (reflAmt > 0.46) reflAmt = 0.46;

                        let refR = skyR, refG = skyG, refB = skyB;
                        // Reflect live dynamic volumetric clouds overhead perturbed by real-time wave normals!
                        let cxC = Math.floor(CLOUD_PAD + screenX * cldSxScale + nx * 8);
                        let cyC = Math.floor(cldBaseY + ny * 8);
                        if (cxC < 0) cxC = 0; else if (cxC >= CLOUD_SIM_W) cxC = CLOUD_SIM_W - 1;
                        if (cyC < 0) cyC = 0; else if (cyC >= CLOUD_SIM_H) cyC = CLOUD_SIM_H - 1;
                        const cd = cloudSimDens[cyC * CLOUD_SIM_W + cxC];
                        if (cd > 0.02) {
                            const ck = cd * (isDay ? 0.68 : 0.48);
                            refR += (cldR - refR) * ck;
                            refG += (cldG - refG) * ck;
                            refB += (cldB - refB) * ck;
                        }
                        r += (refR - r) * reflAmt;
                        g += (refG - g) * reflAmt;
                        bCol += (refB - bCol) * reflAmt;

                        // Calm dual-lobe Blinn-Phong microfacet specular sun/moon glints
                        let ndh = nx * hx + ny * hy + nz * hz;
                        if (ndh > 0.5) {
                            if (ndh > 1) ndh = 1;
                            const ndh2 = ndh * ndh;
                            const ndh4 = ndh2 * ndh2;
                            const ndh8 = ndh4 * ndh4;
                            const ndh16 = ndh8 * ndh8;
                            const ndh32 = ndh16 * ndh16;
                            const specTotal = ndh16 * ndh8 * broadMul + (ndh32 * ndh32 * ndh32) * sharpMul;
                            r += specR * specTotal;
                            g += specG * specTotal;
                            bCol += specB * specTotal;

                            if (ndh > 0.986 && glintCount < 28 && ((px * 17 + py * 31) & 3) === 0) {
                                const gi = glintCount * 3;
                                glintData[gi] = screenX;
                                glintData[gi + 1] = screenY;
                                glintData[gi + 2] = Math.min(1, (ndh - 0.986) * 70);
                                glintCount++;
                            }
                        }

                        // Two-layer isometric shoreline foam (AoE2 DE / Anno 1800):
                        // 1) Organic lacy contact foam hugging the exact waterline
                        // 2) Slow rolling inward beach swash waves that dissolve on wet sand
                        if (depth < 0.22) {
                            let foam = 0;
                            if (depth < 0.075) {
                                const edgeT = 1 - depth * (1 / 0.075);
                                const lace = clamp(edgeT * 1.15 + vorVal * 0.45 + waveH * 0.22 - 0.42, 0, 1);
                                foam = lace * lace * contactFoamMul;
                            }
                            if (depth > 0.022) {
                                const bandRaw = depth * 7.2 + swashPhase + waveH * 0.32;
                                const bandFrac = bandRaw - Math.floor(bandRaw);
                                if (bandFrac < 0.24) {
                                    const bt = 1 - Math.abs(bandFrac - 0.12) * (1 / 0.12);
                                    const fadeOut = (1 - depth * (1 / 0.22)) * clamp((depth - 0.022) * 28, 0, 1);
                                    const swash = bt * bt * fadeOut * (0.55 + vorVal * 0.45) * swashFoamMul;
                                    if (swash > foam) foam = swash;
                                }
                            }
                            if (foam > 0.01) {
                                r += (fR - r) * foam;
                                g += (fG - g) * foam;
                                bCol += (fB - bCol) * foam;
                            }
                        }

                        const ri = r > 255 ? 255 : r < 0 ? 0 : (r | 0);
                        const gi = g > 255 ? 255 : g < 0 ? 0 : (g | 0);
                        const bi = bCol > 255 ? 255 : bCol < 0 ? 0 : (bCol | 0);
                        // Smooth translucent littoral alpha letting sandy riverbed peek through at the water's edge!
                        const ai = depth < 0.13 ? Math.min(244, (62 + depth * 1400) | 0) : 246;
                        if (IS_LITTLE_ENDIAN) {
                            waterBuf32[wRowOff + px] = (ai << 24) | (bi << 16) | (gi << 8) | ri;
                        } else {
                            const offIdx = (wRowOff + px) * 4;
                            data[offIdx] = ri;
                            data[offIdx + 1] = gi;
                            data[offIdx + 2] = bi;
                            data[offIdx + 3] = ai;
                        }
                    }
                }
                waterCtx.putImageData(waterImg, 0, 0);
            }

            // Camera-locked sub-pixel reprojection keeps 30 Hz water 100% glued to shorelines at 60 FPS!
            const shiftX = -(camX - lastWaterCamX);
            const shiftY = -(camY - lastWaterCamY) * TILT_Y;
            ctx.save();
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(waterCanvas, shiftX, shiftY, width, height);

            if (glintCount > 0) {
                ctx.globalCompositeOperation = 'lighter';
                const alphaMul = isDay ? 0.42 : 0.32;
                for (let i = 0; i < glintCount; i++) {
                    const gi = i * 3;
                    const intensity = glintData[gi + 2];
                    ctx.globalAlpha = intensity * alphaMul;
                    const rad = 1.4 + intensity * 1.6;
                    ctx.drawImage(spriteGlowWhite, glintData[gi] + shiftX - rad, glintData[gi + 1] + shiftY - rad, rad * 2, rad * 2);
                }
            }
            ctx.restore();
        }

        // Pre-rendered 2x oversampled 2.5D botanical tree sprite atlas (6 species x 3 variants per theme).
        // Replaces ~20,000 Canvas 2D path commands/frame with 1 GPU drawImage blit per tree!
        const TREE_SPR_W = 48;
        const TREE_SPR_H = 44;
        const TREE_SPR_AX = 18;
        const TREE_SPR_AY = 34;
        const TREE_SPR_BASE_R = 6.0;
        const TREE_SPR_BASE_H = 16.0;
        const treeAtlas = { day: null, night: null };

        function paintTreeGeometry(tCtx, sx, sy, tr, isDay) {
            const h = tr.h;
            const r = tr.r;
            const tipX = sx + tr.lean;

            // Angled SE directional ground shadow (elongated for steeper 3D camera tilt)
            tCtx.fillStyle = isDay ? 'rgba(14, 28, 16, 0.25)' : 'rgba(2, 5, 4, 0.48)';
            tCtx.beginPath();
            tCtx.ellipse(
                sx + h * 0.56,
                sy + h * 0.22,
                r * 1.15 + h * 0.24,
                r * 0.52,
                0.28,
                0,
                Math.PI * 2
            );
            tCtx.fill();

            if (tr.kind === 'spruce') {
                tCtx.fillStyle = isDay ? '#4d3523' : '#1b140f';
                tCtx.fillRect(sx - 1.0, sy - h * 0.26, 2.0, h * 0.28);

                const tiers = 4;
                for (let k = 0; k < tiers; k++) {
                    const frac = k / tiers;
                    const yBase = sy - h * (0.18 + frac * 0.66);
                    const yPeak = sy - h * (0.48 + frac * 0.56);
                    const wTier = r * (1.12 - frac * 0.68);
                    const cx = sx + (tipX - sx) * (frac + 0.15);

                    tCtx.fillStyle = isDay ? '#1b4129' : '#091b12';
                    tCtx.beginPath();
                    tCtx.moveTo(cx, yPeak);
                    tCtx.lineTo(cx + wTier, yBase + 0.6);
                    tCtx.lineTo(cx + wTier * 0.32, yBase + 1.4);
                    tCtx.lineTo(cx, yBase + 0.4);
                    tCtx.closePath();
                    tCtx.fill();

                    tCtx.fillStyle = k === tiers - 1
                        ? (isDay ? '#3d7a47' : '#19402b')
                        : (isDay ? '#2b5e38' : '#112e1f');
                    tCtx.beginPath();
                    tCtx.moveTo(cx, yPeak);
                    tCtx.lineTo(cx - wTier, yBase + 0.5);
                    tCtx.lineTo(cx - wTier * 0.28, yBase + 1.3);
                    tCtx.lineTo(cx, yBase + 0.4);
                    tCtx.closePath();
                    tCtx.fill();
                }
                return;
            }

            if (tr.kind === 'pine') {
                tCtx.strokeStyle = isDay ? '#5e3c26' : '#241811';
                tCtx.lineWidth = Math.max(1.5, r * 0.28);
                tCtx.beginPath();
                tCtx.moveTo(sx, sy);
                tCtx.lineTo(tipX, sy - h * 0.72);
                tCtx.stroke();

                const dark = isDay ? '#1e4a2d' : '#0b2116';
                const mid = isDay ? '#2f6b3e' : '#143724';
                const lit = isDay ? '#4c8e51' : '#1f4f34';
                const tufts = [
                    { dx: -r * 0.48, dy: -h * 0.56, rx: r * 0.68, ry: r * 0.42 },
                    { dx: r * 0.45, dy: -h * 0.62, rx: r * 0.64, ry: r * 0.40 },
                    { dx: 0, dy: -h * 0.78, rx: r * 0.78, ry: r * 0.48 },
                    { dx: -r * 0.18, dy: -h * 0.94, rx: r * 0.54, ry: r * 0.36 },
                ];
                for (let k = 0; k < tufts.length; k++) {
                    const tf = tufts[k];
                    const cx = sx + (tipX - sx) * (0.55 + k * 0.14) + tf.dx;
                    const cy = sy + tf.dy;
                    tCtx.fillStyle = dark;
                    tCtx.beginPath();
                    tCtx.ellipse(cx + 0.9, cy + 1.1, tf.rx, tf.ry, 0, 0, Math.PI * 2);
                    tCtx.fill();
                    tCtx.fillStyle = mid;
                    tCtx.beginPath();
                    tCtx.ellipse(cx, cy, tf.rx * 0.92, tf.ry * 0.9, 0, 0, Math.PI * 2);
                    tCtx.fill();
                    tCtx.fillStyle = lit;
                    tCtx.beginPath();
                    tCtx.ellipse(cx - tf.rx * 0.26, cy - tf.ry * 0.26, tf.rx * 0.52, tf.ry * 0.48, 0, 0, Math.PI * 2);
                    tCtx.fill();
                }
                return;
            }

            if (tr.kind === 'birch') {
                const twin = (Math.floor(tr.seed) % 2) === 0;
                tCtx.strokeStyle = isDay ? '#d8d2c5' : '#6c7a74';
                tCtx.lineWidth = 1.35;
                tCtx.beginPath();
                tCtx.moveTo(sx, sy);
                tCtx.lineTo(tipX, sy - h * 0.78);
                if (twin) {
                    tCtx.moveTo(sx + 1.4, sy);
                    tCtx.lineTo(tipX + 3.0, sy - h * 0.68);
                }
                tCtx.stroke();

                tCtx.fillStyle = isDay ? '#3c3832' : '#1b201e';
                tCtx.fillRect(sx - 0.6, sy - h * 0.25, 1.4, 0.7);
                tCtx.fillRect(sx - 0.2, sy - h * 0.46, 1.3, 0.7);

                const dark = isDay ? '#5c853a' : '#193b21';
                const mid = isDay ? '#84b049' : '#295730';
                const lit = isDay ? '#b9d464' : '#3d7841';
                const puffs = [
                    { dx: -r * 0.42, dy: -h * 0.62, rr: r * 0.58 },
                    { dx: r * 0.44, dy: -h * 0.66, rr: r * 0.56 },
                    { dx: 0, dy: -h * 0.82, rr: r * 0.66 },
                    { dx: -r * 0.2, dy: -h * 0.98, rr: r * 0.48 },
                ];
                for (let k = 0; k < puffs.length; k++) {
                    const pf = puffs[k];
                    const cx = tipX + pf.dx;
                    const cy = sy + pf.dy;
                    tCtx.fillStyle = dark;
                    tCtx.beginPath(); tCtx.ellipse(cx + 0.7, cy + 0.8, pf.rr, pf.rr * 0.74, 0, 0, Math.PI * 2); tCtx.fill();
                    tCtx.fillStyle = mid;
                    tCtx.beginPath(); tCtx.ellipse(cx, cy, pf.rr * 0.9, pf.rr * 0.68, 0, 0, Math.PI * 2); tCtx.fill();
                    tCtx.fillStyle = lit;
                    tCtx.beginPath(); tCtx.ellipse(cx - pf.rr * 0.25, cy - pf.rr * 0.2, pf.rr * 0.48, pf.rr * 0.38, 0, 0, Math.PI * 2); tCtx.fill();
                }
                return;
            }

            if (tr.kind === 'willow') {
                tCtx.strokeStyle = isDay ? '#57422e' : '#211b14';
                tCtx.lineWidth = 2.0;
                tCtx.beginPath();
                tCtx.moveTo(sx, sy);
                tCtx.quadraticCurveTo(sx + tr.lean * 0.4, sy - h * 0.35, tipX, sy - h * 0.64);
                tCtx.stroke();

                const crownY = sy - h * 0.66;
                tCtx.strokeStyle = isDay ? 'rgba(86, 126, 62, 0.78)' : 'rgba(28, 68, 42, 0.82)';
                tCtx.lineWidth = 1.05;
                for (let f = -3; f <= 3; f++) {
                    const fx = tipX + f * (r * 0.34);
                    const fyTop = crownY - Math.cos(f * 0.4) * r * 0.25;
                    const droop = h * (0.42 + (3 - Math.abs(f)) * 0.06);
                    tCtx.beginPath();
                    tCtx.moveTo(fx, fyTop);
                    tCtx.quadraticCurveTo(fx + f * 0.4, fyTop + droop * 0.55, fx + f * 0.25, fyTop + droop);
                    tCtx.stroke();
                }
                tCtx.fillStyle = isDay ? '#537f43' : '#183d25';
                tCtx.beginPath(); tCtx.ellipse(tipX + 0.6, crownY + 0.8, r * 1.05, r * 0.66, 0, 0, Math.PI * 2); tCtx.fill();
                tCtx.fillStyle = isDay ? '#76a656' : '#275c37';
                tCtx.beginPath(); tCtx.ellipse(tipX - 0.6, crownY - 0.5, r * 0.84, r * 0.54, 0, 0, Math.PI * 2); tCtx.fill();
                tCtx.fillStyle = isDay ? '#a2c973' : '#3a7a4b';
                tCtx.beginPath(); tCtx.ellipse(tipX - r * 0.28, crownY - r * 0.18, r * 0.45, r * 0.30, 0, 0, Math.PI * 2); tCtx.fill();
                return;
            }

            const isAutumn = tr.kind === 'autumn';
            tCtx.strokeStyle = isDay ? '#523a26' : '#1f1812';
            tCtx.lineWidth = Math.max(1.8, r * 0.32);
            tCtx.beginPath();
            tCtx.moveTo(sx, sy);
            tCtx.lineTo(sx + tr.lean * 0.5, sy - h * 0.52);
            tCtx.stroke();

            const crimson = (Math.floor(tr.seed) % 3) === 0;
            const darkCol = isAutumn
                ? (isDay ? (crimson ? '#6b3222' : '#7a4b22') : '#241a12')
                : (isDay ? '#264f2c' : '#0d2416');
            const midCol = isAutumn
                ? (isDay ? (crimson ? '#99462d' : '#a86c2c') : '#382718')
                : (isDay ? '#3e6f3a' : '#163822');
            const litCol = isAutumn
                ? (isDay ? (crimson ? '#bf663e' : '#cc9442') : '#4f3a20')
                : (isDay ? '#62944c' : '#245432');

            const lobes = [
                { dx: -r * 0.58, dy: -h * 0.56, rx: r * 0.66, ry: r * 0.52 },
                { dx: r * 0.56, dy: -h * 0.54, rx: r * 0.64, ry: r * 0.50 },
                { dx: 0, dy: -h * 0.62, rx: r * 0.80, ry: r * 0.60 },
                { dx: -r * 0.34, dy: -h * 0.82, rx: r * 0.62, ry: r * 0.48 },
                { dx: r * 0.32, dy: -h * 0.78, rx: r * 0.56, ry: r * 0.44 },
                { dx: -r * 0.08, dy: -h * 0.94, rx: r * 0.50, ry: r * 0.38 },
            ];
            for (let k = 0; k < lobes.length; k++) {
                const lb = lobes[k];
                const cx = tipX + lb.dx;
                const cy = sy + lb.dy;
                tCtx.fillStyle = darkCol;
                tCtx.beginPath(); tCtx.ellipse(cx + 1.0, cy + 1.2, lb.rx, lb.ry, 0, 0, Math.PI * 2); tCtx.fill();
                tCtx.fillStyle = midCol;
                tCtx.beginPath(); tCtx.ellipse(cx, cy, lb.rx * 0.92, lb.ry * 0.90, 0, 0, Math.PI * 2); tCtx.fill();
                if (k >= 2) {
                    tCtx.fillStyle = litCol;
                    tCtx.beginPath(); tCtx.ellipse(cx - lb.rx * 0.25, cy - lb.ry * 0.24, lb.rx * 0.52, lb.ry * 0.46, 0, 0, Math.PI * 2); tCtx.fill();
                }
            }
        }

        function ensureTreeSprites(isDay) {
            const key = isDay ? 'day' : 'night';
            if (treeAtlas[key]) return treeAtlas[key];
            const kinds = ['spruce', 'pine', 'birch', 'willow', 'oak', 'autumn'];
            const map = {};
            const leans = [-0.9, 0.0, 0.9];
            for (let i = 0; i < kinds.length; i++) {
                const kind = kinds[i];
                const arr = [];
                for (let v = 0; v < 3; v++) {
                    const c = document.createElement('canvas');
                    c.width = TREE_SPR_W * 2;
                    c.height = TREE_SPR_H * 2;
                    const tCtx = c.getContext('2d');
                    tCtx.scale(2, 2);
                    if (atlasReady) {
                        // Two-layer realistic tree shadow: tight dark trunk AO + elongated SE directional cast shadow!
                        const drawH = kind === 'spruce' ? 28 : kind === 'birch' ? 26 : 24;
                        tCtx.fillStyle = isDay ? 'rgba(8, 18, 10, 0.38)' : 'rgba(1, 4, 3, 0.58)';
                        tCtx.beginPath();
                        tCtx.ellipse(TREE_SPR_AX + 10.5, TREE_SPR_AY + 3.0, 12.2, 4.8, 0.26, 0, Math.PI * 2);
                        tCtx.fill();
                        tCtx.fillStyle = isDay ? 'rgba(6, 14, 8, 0.48)' : 'rgba(0, 3, 2, 0.68)';
                        tCtx.beginPath();
                        tCtx.ellipse(TREE_SPR_AX + 2.2, TREE_SPR_AY + 1.0, 6.2, 2.8, 0.14, 0, Math.PI * 2);
                        tCtx.fill();
                        drawAtlasSprite(tCtx, 'tree_' + kind, TREE_SPR_AX, TREE_SPR_AY + 1.5, drawH, isDay, v === 1);
                    } else {
                        paintTreeGeometry(tCtx, TREE_SPR_AX, TREE_SPR_AY, {
                            kind,
                            r: TREE_SPR_BASE_R,
                            h: TREE_SPR_BASE_H,
                            lean: leans[v],
                            seed: v,
                        }, isDay);
                    }
                    arr.push(c);
                }
                map[kind] = arr;
            }
            treeAtlas[key] = map;
            return map;
        }

        // Ultra-fast 2.5D tree blit using pre-rendered 2x botanical sprites
        function drawTree25D(sx, sy, tr, t, isDay) {
            const atlas = ensureTreeSprites(isDay);
            const variants = atlas[tr.kind] || atlas.oak;
            const spr = variants[(tr.seed | 0) % 3];
            const scaleX = tr.r * (1 / TREE_SPR_BASE_R);
            const scaleY = tr.h * (1 / TREE_SPR_BASE_H);
            ctx.drawImage(
                spr,
                sx - TREE_SPR_AX * scaleX,
                sy - TREE_SPR_AY * scaleY,
                TREE_SPR_W * scaleX,
                TREE_SPR_H * scaleY
            );
        }

        // Helper: rustic roof palette by style & lighting
        function getRoofPalette(style, isDay) {
            if (style === 'slate') {
                return isDay
                    ? { lit: '#5b6669', mid: '#485256', shade: '#353e42', ridge: '#737f82', line: 'rgba(28, 34, 38, 0.34)' }
                    : { lit: '#2c363b', mid: '#21292e', shade: '#161c20', ridge: '#425056', line: 'rgba(10, 14, 16, 0.48)' };
            }
            if (style === 'thatch') {
                return isDay
                    ? { lit: '#b59a66', mid: '#997f4e', shade: '#735e37', ridge: '#cbb27e', line: 'rgba(72, 54, 24, 0.32)' }
                    : { lit: '#4a412d', mid: '#3a3222', shade: '#282217', ridge: '#5e533b', line: 'rgba(18, 15, 10, 0.45)' };
            }
            if (style === 'rust_tin') {
                return isDay
                    ? { lit: '#9e5c40', mid: '#804730', shade: '#5c3120', ridge: '#b87658', line: 'rgba(46, 22, 14, 0.30)' }
                    : { lit: '#472c21', mid: '#362018', shade: '#24150f', ridge: '#5e3c2e', line: 'rgba(16, 10, 8, 0.46)' };
            }
            if (style === 'terracotta') {
                return isDay
                    ? { lit: '#ad5a3b', mid: '#8f462c', shade: '#68301d', ridge: '#c77554', line: 'rgba(54, 24, 14, 0.30)' }
                    : { lit: '#4c2c20', mid: '#3a2017', shade: '#26140f', ridge: '#633c2e', line: 'rgba(18, 9, 6, 0.46)' };
            }
            if (style === 'copper') {
                return isDay
                    ? { lit: '#538a78', mid: '#3e6e5f', shade: '#2a4f44', ridge: '#76ab98', line: 'rgba(20, 42, 36, 0.32)' }
                    : { lit: '#24473d', mid: '#1a362e', shade: '#10241e', ridge: '#3d6e5f', line: 'rgba(8, 20, 16, 0.50)' };
            }
            // Default: weathered cedar wood shingles
            return isDay
                ? { lit: '#8d5b3c', mid: '#72472d', shade: '#51311f', ridge: '#a87452', line: 'rgba(42, 24, 14, 0.34)' }
                : { lit: '#443023', mid: '#332319', shade: '#221710', ridge: '#5c4232', line: 'rgba(14, 9, 6, 0.48)' };
        }

        // Helper: draw a warm mullioned window with timber casing & optional night spill
        function drawRusticWindow(wx, wy, ww, wh, isDay, litAtNight) {
            // Dark timber outer frame
            ctx.fillStyle = isDay ? '#3d2c20' : '#18130f';
            ctx.fillRect(wx - 0.5, wy - 0.5, ww + 1, wh + 1);

            if (!isDay && litAtNight) {
                // Warm candlelight/hearth glass glow (pre-rendered sprite)
                const gr = ww * 2.4;
                ctx.save();
                ctx.globalAlpha = 0.42;
                ctx.drawImage(spriteGlowAmber, wx + ww * 0.5 - gr, wy + wh * 0.5 - gr, gr * 2, gr * 2);
                ctx.restore();

                ctx.fillStyle = '#ffcf7d';
                ctx.fillRect(wx, wy, ww, wh);
                ctx.fillStyle = '#fff0c4';
                ctx.fillRect(wx + 0.3, wy + 0.3, ww * 0.55, wh * 0.55);
            } else {
                // Daylight glazed reflection or unlit night glass
                ctx.fillStyle = isDay ? '#33484d' : '#1b2626';
                ctx.fillRect(wx, wy, ww, wh);
                if (isDay) {
                    ctx.fillStyle = 'rgba(195, 224, 228, 0.35)';
                    ctx.fillRect(wx + 0.25, wy + 0.25, ww * 0.45, wh * 0.45);
                }
            }

            // Fine cross-mullion bars + sill
            ctx.fillStyle = isDay ? '#4a3628' : '#241c16';
            ctx.fillRect(wx + ww * 0.5 - 0.25, wy, 0.5, wh);
            ctx.fillRect(wx, wy + wh * 0.5 - 0.25, ww, 0.5);
            ctx.fillStyle = isDay ? '#6d5540' : '#2e251e';
            ctx.fillRect(wx - 0.7, wy + wh + 0.2, ww + 1.4, 0.7);
        }

        // Helper: 3D fieldstone chimney with mortar & capstone
        function drawStoneChimney(cx, cy, ch, isDay) {
            const cw = 2.8;
            // Front sunlit stone face
            ctx.fillStyle = isDay ? '#7d776d' : '#3a3936';
            ctx.fillRect(cx, cy - ch, cw, ch);
            // Shaded right face
            ctx.fillStyle = isDay ? '#59544c' : '#262523';
            ctx.fillRect(cx + cw, cy - ch + 0.5, 1.3, ch - 0.3);
            // Subtle stone course lines
            ctx.fillStyle = isDay ? 'rgba(42, 38, 34, 0.35)' : 'rgba(12, 12, 10, 0.45)';
            for (let y = cy - ch + 1.4; y < cy; y += 1.5) {
                ctx.fillRect(cx, y, cw + 1.2, 0.4);
            }
            // Flat stone cap + dark flue opening
            ctx.fillStyle = isDay ? '#968f84' : '#4e4c48';
            ctx.fillRect(cx - 0.4, cy - ch - 0.7, cw + 2.0, 0.8);
            ctx.fillStyle = '#191614';
            ctx.fillRect(cx + 0.5, cy - ch - 0.55, 1.8, 0.4);
        }

        // Draw realistic, rustic 3D oblique buildings using photorealistic diorama sprites (supports offscreen baking!)
        function drawBuilding3D(sx, sy, b, isDay, tCtx) {
            const bc = tCtx || ctx;
            const w = b.w;
            const d = b.d;
            const h = b.h * 1.28;
            const hw = w * 0.5;
            const hd = d * 0.5 * TILT_Y;
            const sideDx = 4.6;
            const sideDy = -d * TILT_Y * 0.56;
            const seed = b.seed || 0;

            if (atlasReady) {
                let sprName = 'bld_cabin';
                let drawH = 22 + (w - 12) * 0.85;
                if (b.kind === 'spire') { sprName = 'bld_spire'; drawH = 44; }
                else if (b.kind === 'tower') { sprName = 'bld_townhouse'; drawH = 28 + (h - 14) * 0.45; }
                else if (b.kind === 'dome') { sprName = 'bld_greenhouse'; drawH = 27; }
                else if (b.kind === 'solar_hall') { sprName = 'bld_longhouse'; drawH = 27; }
                else if (b.kind === 'workshop') { sprName = 'bld_workshop'; drawH = 25; }
                else if (b.kind === 'tent') { sprName = 'camp_tent_ridge'; drawH = 16; }
                else if (b.kind === 'tent_bell') { sprName = 'camp_tent_bell'; drawH = 17; }
                else { sprName = 'bld_cabin'; drawH = 22 + (w - 12) * 0.7; }

                const flipX = ((seed | 0) & 1) === 1 && b.kind !== 'spire';
                const shRx = drawH * (b.kind === 'spire' ? 0.36 : 0.62);
                const shRy = shRx * TILT_Y * 0.72;

                // Two-layer realistic building shadow: elongated SE sun-cast shadow + grounded dark contact AO!
                bc.fillStyle = isDay ? 'rgba(8, 16, 10, 0.40)' : 'rgba(0, 0, 0, 0.62)';
                bc.beginPath();
                if (b.kind === 'spire') {
                    bc.ellipse(sx + drawH * 0.44, sy + hd * 0.45 + 3.2, drawH * 0.54, drawH * 0.20, 0.28, 0, Math.PI * 2);
                } else {
                    bc.ellipse(sx + drawH * 0.36, sy + hd * 0.42 + 2.2, shRx * 1.16, shRy * 1.08, 0.22, 0, Math.PI * 2);
                }
                bc.fill();
                bc.fillStyle = isDay ? 'rgba(6, 12, 8, 0.48)' : 'rgba(0, 0, 0, 0.68)';
                bc.beginPath();
                bc.ellipse(sx + 1.2, sy + hd * 0.35 + 1.2, shRx * 0.86, shRy * 0.80, 0.08, 0, Math.PI * 2);
                bc.fill();

                // Night warm ground light spill in front of inhabited buildings
                if (!isDay) {
                    bc.save();
                    bc.globalCompositeOperation = 'lighter';
                    const spillR = b.kind === 'spire' ? 18 : (b.kind === 'tent' || b.kind === 'tent_bell') ? 11 : 17;
                    bc.globalAlpha = b.kind === 'dome' ? 0.36 : 0.42;
                    bc.drawImage(
                        b.kind === 'dome' ? spriteGlowEmerald : spriteGlowAmber,
                        sx - spillR, sy + 1.5 - spillR * TILT_Y, spillR * 2, spillR * 2 * TILT_Y
                    );
                    bc.restore();
                }

                // Draw crisp photorealistic diorama sprite
                drawAtlasSprite(bc, sprName, sx, sy + hd * 0.65 + 2.5, drawH, isDay, flipX);

                // Night glowing hearth windows, warm conservatory interior & Lantern spire emerald beacon
                if (!isDay) {
                    bc.save();
                    bc.globalCompositeOperation = 'lighter';
                    if (b.kind === 'spire') {
                        const apexY = sy + hd * 0.65 + 2.5 - drawH + 3.5;
                        bc.globalAlpha = 0.96;
                        bc.drawImage(spriteGlowEmerald, sx - 20, apexY - 20, 40, 40);
                        bc.globalAlpha = 0.75;
                        bc.drawImage(spriteGlowAmber, sx - 7, apexY + 13 - 7, 14, 14);
                        bc.globalAlpha = 1;
                        bc.fillStyle = '#ffffff';
                        bc.beginPath();
                        bc.arc(sx, apexY, 1.35, 0, Math.PI * 2);
                        bc.fill();
                    } else if (b.kind === 'dome') {
                        bc.globalAlpha = 0.55;
                        bc.drawImage(spriteGlowAmber, sx - 12, sy - 9 - 8, 24, 18);
                        bc.globalAlpha = 0.32;
                        bc.drawImage(spriteGlowEmerald, sx - 13, sy - 11 - 9, 26, 18);
                    } else if (b.kind === 'tent' || b.kind === 'tent_bell') {
                        bc.globalAlpha = 0.65;
                        bc.drawImage(spriteGlowAmber, sx - 7, sy - 2 - 7, 14, 14);
                    } else {
                        const wxOff = flipX ? -drawH * 0.16 : drawH * 0.16;
                        bc.globalAlpha = 0.68;
                        bc.drawImage(spriteGlowAmber, sx - wxOff - 6.5, sy - drawH * 0.26 - 6.5, 13, 13);
                        bc.globalAlpha = 0.55;
                        bc.drawImage(spriteGlowAmber, sx + wxOff * 0.75 - 5.5, sy - drawH * 0.22 - 5.5, 11, 11);
                        if (b.kind === 'tower') {
                            bc.globalAlpha = 0.60;
                            bc.drawImage(spriteGlowAmber, sx - 5.5, sy - drawH * 0.52 - 5.5, 11, 11);
                        }
                    }
                    bc.restore();
                } else if (b.kind === 'spire') {
                    const apexY = sy + hd * 0.65 + 2.5 - drawH + 3.5;
                    bc.save();
                    bc.globalAlpha = 0.72;
                    bc.drawImage(spriteGlowWhite, sx - 6, apexY - 6, 12, 12);
                    bc.restore();
                }
                return;
            }

            // Soft ground ambient occlusion + elongated SE cast shadow
            ctx.fillStyle = isDay ? 'rgba(18, 28, 16, 0.18)' : 'rgba(0, 0, 0, 0.42)';
            ctx.beginPath();
            ctx.ellipse(sx + 1, sy + hd * 0.35, hw * 1.2, hd * 1.05, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = isDay ? 'rgba(16, 26, 18, 0.30)' : 'rgba(0, 0, 0, 0.56)';
            ctx.beginPath();
            ctx.moveTo(sx - hw + 2, sy + hd + 1);
            ctx.lineTo(sx + hw + h * 0.66 + 2, sy + hd + h * 0.28);
            ctx.lineTo(sx + hw + h * 0.66 + sideDx, sy + hd + sideDy + h * 0.28);
            ctx.lineTo(sx + hw + sideDx, sy + hd + sideDy);
            ctx.lineTo(sx - hw, sy + hd);
            ctx.closePath();
            ctx.fill();

            if (b.kind === 'tent') {
                // Rustic waxed-canvas A-frame ridge tent with timber poles, guy-lines & glowing entrance
                const v = b.variant || 0;
                const litCanvas = isDay
                    ? (v === 0 ? '#dfd2b5' : v === 1 ? '#cbb68e' : '#969c78')
                    : (v === 0 ? '#4f5444' : v === 1 ? '#4a4334' : '#324236');
                const shadeCanvas = isDay
                    ? (v === 0 ? '#b0a07f' : v === 1 ? '#998460' : '#6f7556')
                    : (v === 0 ? '#31362b' : v === 1 ? '#2e2920' : '#1f2b22');

                const ridgeTopY = sy - hd - h + 1;
                const ridgeFrontY = sy + hd - h + 1;

                // Subtle guy-lines staked into ground
                ctx.strokeStyle = isDay ? 'rgba(72, 58, 42, 0.45)' : 'rgba(130, 140, 125, 0.25)';
                ctx.lineWidth = 0.55;
                ctx.beginPath();
                ctx.moveTo(sx - hw, sy + hd); ctx.lineTo(sx - hw - 2.6, sy + hd + 1.8);
                ctx.moveTo(sx + hw, sy + hd); ctx.lineTo(sx + hw + 2.6, sy + hd + 1.8);
                ctx.moveTo(sx, ridgeFrontY); ctx.lineTo(sx, sy + hd + 3.2);
                ctx.stroke();

                // Shaded right canvas slope
                ctx.fillStyle = shadeCanvas;
                ctx.beginPath();
                ctx.moveTo(sx + 1.4, ridgeTopY);
                ctx.lineTo(sx + hw + 1.4, sy - hd);
                ctx.lineTo(sx + hw, sy + hd);
                ctx.lineTo(sx, ridgeFrontY);
                ctx.closePath();
                ctx.fill();

                // Sunlit left canvas slope
                ctx.fillStyle = litCanvas;
                ctx.beginPath();
                ctx.moveTo(sx + 1.4, ridgeTopY);
                ctx.lineTo(sx - hw + 1.4, sy - hd);
                ctx.lineTo(sx - hw, sy + hd);
                ctx.lineTo(sx, ridgeFrontY);
                ctx.closePath();
                ctx.fill();

                // Front gable canvas + dark interior doorway
                ctx.fillStyle = isDay ? '#7a684d' : '#24211b';
                ctx.beginPath();
                ctx.moveTo(sx - hw, sy + hd);
                ctx.lineTo(sx + hw, sy + hd);
                ctx.lineTo(sx, ridgeFrontY);
                ctx.closePath();
                ctx.fill();

                // Rolled-back entrance opening + warm lantern glow inside at night (cached glow sprite!)
                if (!isDay) {
                    ctx.save();
                    ctx.globalAlpha = 0.68;
                    ctx.drawImage(spriteGlowAmber, sx - 7.5, sy + hd - 7.0, 15, 15);
                    ctx.restore();
                }
                ctx.fillStyle = isDay ? '#362a1e' : '#ffcf7a';
                ctx.beginPath();
                ctx.moveTo(sx - 2.1, sy + hd);
                ctx.lineTo(sx + 2.1, sy + hd);
                ctx.lineTo(sx, sy + hd - h * 0.58);
                ctx.closePath();
                ctx.fill();

                // Wooden ridge pole & upright entrance pole
                ctx.strokeStyle = isDay ? '#4e3926' : '#2b2016';
                ctx.lineWidth = 1.1;
                ctx.beginPath();
                ctx.moveTo(sx + 1.6, ridgeTopY - 0.6);
                ctx.lineTo(sx - 0.4, ridgeFrontY + 0.4);
                ctx.stroke();
                return;
            }

            if (b.kind === 'dome') {
                // Rustic fieldstone-walled botanical greenhouse with dark oak arched ribs & warm interior
                const rx = hw * 0.96;
                const ry = hd * 0.72;

                // Fieldstone dwarf wall base around greenhouse perimeter
                ctx.fillStyle = isDay ? '#8a8274' : '#353732';
                ctx.beginPath();
                ctx.ellipse(sx, sy + 1.8, rx, ry, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = isDay ? '#6b6458' : '#242622';
                ctx.beginPath();
                ctx.ellipse(sx, sy + 2.6, rx, ry * 0.92, 0, 0, Math.PI);
                ctx.fill();

                // Warm lush foliage visible inside the glasshouse
                ctx.fillStyle = isDay ? '#3e7346' : '#264d36';
                ctx.beginPath();
                ctx.ellipse(sx - rx * 0.25, sy - 1.2, rx * 0.42, ry * 0.5, 0, 0, Math.PI * 2);
                ctx.ellipse(sx + rx * 0.24, sy - 0.6, rx * 0.36, ry * 0.45, 0, 0, Math.PI * 2);
                ctx.fill();

                // Curved glass dome with warm amber+emerald interior glow at night
                const domeGrad = ctx.createRadialGradient(sx - rx * 0.28, sy - h * 0.68, 1.2, sx, sy - h * 0.15, rx * 1.12);
                if (isDay) {
                    domeGrad.addColorStop(0, 'rgba(235, 248, 240, 0.80)');
                    domeGrad.addColorStop(0.55, 'rgba(138, 184, 166, 0.56)');
                    domeGrad.addColorStop(1, 'rgba(64, 96, 82, 0.72)');
                } else {
                    domeGrad.addColorStop(0, 'rgba(255, 224, 148, 0.76)');
                    domeGrad.addColorStop(0.42, 'rgba(116, 206, 152, 0.54)');
                    domeGrad.addColorStop(1, 'rgba(24, 48, 38, 0.86)');
                }
                ctx.fillStyle = domeGrad;
                ctx.beginPath();
                ctx.arc(sx, sy + 0.5, rx * 0.95, Math.PI, 0, false);
                ctx.ellipse(sx, sy + 0.5, rx * 0.95, ry * 0.78, 0, 0, Math.PI, false);
                ctx.closePath();
                ctx.fill();

                // Weathered dark-timber & wrought-iron greenhouse ribs
                ctx.strokeStyle = isDay ? '#4d3c2d' : '#222b25';
                ctx.lineWidth = 0.95;
                ctx.beginPath();
                ctx.arc(sx, sy + 0.5, rx * 0.95, Math.PI, 0, false);
                ctx.moveTo(sx, sy + 0.5 - rx * 0.95);
                ctx.quadraticCurveTo(sx - rx * 0.42, sy - rx * 0.35, sx - rx * 0.55, sy + ry * 0.55);
                ctx.moveTo(sx, sy + 0.5 - rx * 0.95);
                ctx.quadraticCurveTo(sx + rx * 0.42, sy - rx * 0.35, sx + rx * 0.55, sy + ry * 0.55);
                ctx.moveTo(sx - rx * 0.85, sy - rx * 0.35);
                ctx.quadraticCurveTo(sx, sy - rx * 0.12, sx + rx * 0.85, sy - rx * 0.35);
                ctx.stroke();

                // Small timber gabled entrance porch on front
                ctx.fillStyle = isDay ? '#73573d' : '#2d231b';
                ctx.fillRect(sx - 2.6, sy + ry * 0.35, 5.2, 3.6);
                ctx.fillStyle = isDay ? '#4a3524' : '#ffcf7a';
                ctx.fillRect(sx - 1.1, sy + ry * 0.45, 2.2, 2.8);
                return;
            }

            if (b.kind === 'spire') {
                // Grand rustic dressed-stone & timber watchtower / Lantern belfry
                const baseY = sy + hd;
                const stoneH = h * 0.68;
                const belfryH = h * 0.32;
                const topW = w * 0.84;
                const htw = topW * 0.5;

                // Tapered stone tower front face with vertical stone gradient
                const stGrad = ctx.createLinearGradient(sx - hw, baseY - stoneH, sx + hw, baseY);
                if (isDay) {
                    stGrad.addColorStop(0, '#9e9584');
                    stGrad.addColorStop(1, '#7c7465');
                } else {
                    stGrad.addColorStop(0, '#3e3d38');
                    stGrad.addColorStop(1, '#282724');
                }
                ctx.fillStyle = stGrad;
                ctx.beginPath();
                ctx.moveTo(sx - hw, baseY);
                ctx.lineTo(sx + hw, baseY);
                ctx.lineTo(sx + htw, baseY - stoneH);
                ctx.lineTo(sx - htw, baseY - stoneH);
                ctx.closePath();
                ctx.fill();

                // Shaded right stone face
                ctx.fillStyle = isDay ? '#686154' : '#1d1d1b';
                ctx.beginPath();
                ctx.moveTo(sx + hw, baseY);
                ctx.lineTo(sx + hw + sideDx, baseY + sideDy);
                ctx.lineTo(sx + htw + sideDx * 0.85, baseY - stoneH + sideDy);
                ctx.lineTo(sx + htw, baseY - stoneH);
                ctx.closePath();
                ctx.fill();

                // Masonry stone courses & corner quoins
                ctx.strokeStyle = isDay ? 'rgba(54, 48, 40, 0.32)' : 'rgba(10, 12, 10, 0.45)';
                ctx.lineWidth = 0.55;
                for (let y = baseY - 3; y > baseY - stoneH + 1; y -= 3.2) {
                    const frac = (baseY - y) / stoneH;
                    const half = hw - (hw - htw) * frac;
                    ctx.beginPath();
                    ctx.moveTo(sx - half, y);
                    ctx.lineTo(sx + half, y);
                    ctx.stroke();
                }

                // Arched oak entrance door + slit windows
                ctx.fillStyle = isDay ? '#4c3523' : '#20160f';
                ctx.fillRect(sx - 1.8, baseY - 4.2, 3.6, 4.2);
                drawRusticWindow(sx - 1.2, baseY - stoneH * 0.62, 2.4, 3.0, isDay, true);

                // Timber-framed overhanging belfry / lantern gallery
                const belTop = baseY - h;
                const belW = topW + 2.2;
                const hbw = belW * 0.5;
                ctx.fillStyle = isDay ? '#6e5138' : '#2e241b';
                ctx.fillRect(sx - hbw, belTop, belW, belfryH);
                ctx.fillStyle = isDay ? '#4d3826' : '#1e1812';
                ctx.beginPath();
                ctx.moveTo(sx + hbw, belTop);
                ctx.lineTo(sx + hbw + sideDx * 0.85, belTop + sideDy * 0.85);
                ctx.lineTo(sx + hbw + sideDx * 0.85, baseY - stoneH + sideDy * 0.85);
                ctx.lineTo(sx + hbw, baseY - stoneH);
                ctx.closePath();
                ctx.fill();

                // Warm lantern gallery windows glowing amber + Hearth green
                const galleryGlow = isDay ? '#2e494d' : '#ffdb8a';
                ctx.fillStyle = galleryGlow;
                ctx.fillRect(sx - hbw + 1.6, belTop + 1.5, 2.4, belfryH - 3);
                ctx.fillRect(sx - 1.2, belTop + 1.5, 2.4, belfryH - 3);
                ctx.fillRect(sx + hbw - 4.0, belTop + 1.5, 2.4, belfryH - 3);

                // Steep weathered copper pyramidal spire roof
                const roofPal = getRoofPalette('copper', isDay);
                const apexX = sx + 1.2;
                const apexY = belTop - 10;
                ctx.fillStyle = roofPal.lit;
                ctx.beginPath();
                ctx.moveTo(sx - hbw - 1.5, belTop + 0.5);
                ctx.lineTo(sx + hbw + 1.0, belTop + 0.5);
                ctx.lineTo(apexX, apexY);
                ctx.closePath();
                ctx.fill();

                ctx.fillStyle = roofPal.shade;
                ctx.beginPath();
                ctx.moveTo(sx + hbw + 1.0, belTop + 0.5);
                ctx.lineTo(sx + hbw + sideDx * 0.9 + 0.8, belTop + sideDy * 0.85);
                ctx.lineTo(apexX, apexY);
                ctx.closePath();
                ctx.fill();

                // Wrought-iron optical relay mast & layered volumetric Hearth Lantern beacon
                ctx.strokeStyle = isDay ? '#3c4540' : '#96c9b8';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.moveTo(apexX, apexY);
                ctx.lineTo(apexX, apexY - 8.5);
                ctx.stroke();

                ctx.save();
                if (!isDay) ctx.globalCompositeOperation = 'lighter';
                const bRad = isDay ? 7 : 22;
                ctx.globalAlpha = isDay ? 0.72 : 0.96;
                ctx.drawImage(isDay ? spriteGlowAmber : spriteGlowEmerald, apexX - bRad, apexY - 8.5 - bRad, bRad * 2, bRad * 2);
                ctx.globalAlpha = 1;
                ctx.fillStyle = '#ffffff';
                ctx.beginPath();
                ctx.arc(apexX, apexY - 8.5, 1.2, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
                return;
            }

            if (b.kind === 'tower') {
                // Realistic rustic multi-story stone & half-timbered townhouse / inn
                const baseY = sy + hd;
                const groundH = h * 0.44;
                const upperH = h - groundH;
                const v = b.variant || 0;

                // Ground floor: dressed fieldstone masonry
                ctx.fillStyle = isDay ? '#968d7e' : '#3a3833';
                ctx.fillRect(sx - hw, baseY - groundH, w, groundH);
                ctx.fillStyle = isDay ? '#6d665a' : '#252420';
                ctx.beginPath();
                ctx.moveTo(sx + hw, baseY - groundH);
                ctx.lineTo(sx + hw + sideDx, baseY - groundH + sideDy);
                ctx.lineTo(sx + hw + sideDx, baseY + sideDy);
                ctx.lineTo(sx + hw, baseY);
                ctx.closePath();
                ctx.fill();

                // Upper story: slightly jettied half-timbered lime plaster or cedar clapboard
                const jet = 0.8;
                const upperTop = baseY - h;
                const upperCol = isDay
                    ? (v === 0 ? '#dfd2bc' : v === 1 ? '#cbb597' : '#d6c6a8')
                    : (v === 0 ? '#4b453b' : v === 1 ? '#42382e' : '#463f35');
                const upperShade = isDay
                    ? (v === 0 ? '#b3a48c' : v === 1 ? '#99846a' : '#a8967a')
                    : (v === 0 ? '#302c25' : v === 1 ? '#29231d' : '#2c2720');

                ctx.fillStyle = upperCol;
                ctx.fillRect(sx - hw - jet, upperTop, w + jet * 2, upperH);
                ctx.fillStyle = upperShade;
                ctx.beginPath();
                ctx.moveTo(sx + hw + jet, upperTop);
                ctx.lineTo(sx + hw + jet + sideDx, upperTop + sideDy);
                ctx.lineTo(sx + hw + jet + sideDx, baseY - groundH + sideDy);
                ctx.lineTo(sx + hw + jet, baseY - groundH);
                ctx.closePath();
                ctx.fill();

                // Dark oak half-timber framing beams (posts, sill beam, cross-bracing)
                ctx.strokeStyle = isDay ? '#523b28' : '#211912';
                ctx.lineWidth = 0.9;
                ctx.beginPath();
                ctx.moveTo(sx - hw - jet, baseY - groundH);
                ctx.lineTo(sx + hw + jet, baseY - groundH);
                ctx.moveTo(sx - hw - jet, upperTop + upperH * 0.48);
                ctx.lineTo(sx + hw + jet, upperTop + upperH * 0.48);
                ctx.moveTo(sx - hw - jet + 0.5, upperTop);
                ctx.lineTo(sx - hw - jet + 0.5, baseY - groundH);
                ctx.moveTo(sx, upperTop);
                ctx.lineTo(sx, baseY - groundH);
                ctx.moveTo(sx + hw + jet - 0.5, upperTop);
                ctx.lineTo(sx + hw + jet - 0.5, baseY - groundH);
                ctx.stroke();

                // Ground-floor wooden door + glowing shop/tavern window
                ctx.fillStyle = isDay ? '#4d3522' : '#23180f';
                ctx.fillRect(sx - hw + 2.2, baseY - 4.0, 2.5, 4.0);
                drawRusticWindow(sx + 1.2, baseY - groundH + 1.8, 3.0, 2.6, isDay, true);

                // Upper-floor mullioned windows (natural lit/unlit variation)
                const winCols = w >= 16 ? 3 : 2;
                const spacing = (w + jet * 2) / (winCols + 1);
                for (let c = 1; c <= winCols; c++) {
                    const wx = sx - hw - jet + c * spacing - 1.3;
                    const lit = ((Math.floor(seed) + c) % 3) !== 0;
                    drawRusticWindow(wx, upperTop + 2.0, 2.5, 2.6, isDay, lit);
                }

                // Hanging greenery / window-box vines along upper sill
                ctx.fillStyle = isDay ? '#4d7d44' : '#1e4229';
                ctx.fillRect(sx - hw + 1.5, baseY - groundH - 0.7, w - 3, 1.3);

                // Crisp eave shadow right under roof
                ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
                ctx.fillRect(sx - hw - jet, upperTop, w + jet * 2, 1.2);

                // Steep pitched shingled/slate gable roof with ridge beam & dormer
                const roofPal = getRoofPalette(b.roofStyle || 'slate', isDay);
                const over = 1.6;
                const peakY = upperTop - 4.8;

                // Back slope
                ctx.fillStyle = roofPal.shade;
                ctx.beginPath();
                ctx.moveTo(sx - hw - over, upperTop + sideDy);
                ctx.lineTo(sx + hw + sideDx + over, upperTop + sideDy);
                ctx.lineTo(sx + hw + sideDx * 0.5 + over, peakY);
                ctx.lineTo(sx - hw + sideDx * 0.5 - over, peakY);
                ctx.closePath();
                ctx.fill();

                // Sunlit front roof slope with gradient & shingle rows
                const rGrad = ctx.createLinearGradient(sx, peakY, sx, upperTop + 1);
                rGrad.addColorStop(0, roofPal.lit);
                rGrad.addColorStop(1, roofPal.mid);
                ctx.fillStyle = rGrad;
                ctx.beginPath();
                ctx.moveTo(sx - hw + sideDx * 0.5 - over, peakY);
                ctx.lineTo(sx + hw + sideDx * 0.5 + over, peakY);
                ctx.lineTo(sx + hw + over, upperTop + 1.0);
                ctx.lineTo(sx - hw - over, upperTop + 1.0);
                ctx.closePath();
                ctx.fill();

                // Shingle course lines
                ctx.strokeStyle = roofPal.line;
                ctx.lineWidth = 0.55;
                for (let row = 1; row <= 3; row++) {
                    const frac = row / 4;
                    const ry = peakY + (upperTop + 1.0 - peakY) * frac;
                    const rxOff = (1 - frac) * sideDx * 0.5;
                    ctx.beginPath();
                    ctx.moveTo(sx - hw + rxOff - over + 0.6, ry);
                    ctx.lineTo(sx + hw + rxOff + over - 0.6, ry);
                    ctx.stroke();
                }

                // Ridge cap beam
                ctx.strokeStyle = roofPal.ridge;
                ctx.lineWidth = 1.0;
                ctx.beginPath();
                ctx.moveTo(sx - hw + sideDx * 0.5 - over, peakY);
                ctx.lineTo(sx + hw + sideDx * 0.5 + over, peakY);
                ctx.stroke();

                // Right gable triangle infill
                ctx.fillStyle = upperShade;
                ctx.beginPath();
                ctx.moveTo(sx + hw + jet, upperTop);
                ctx.lineTo(sx + hw + jet + sideDx, upperTop + sideDy);
                ctx.lineTo(sx + hw + sideDx * 0.5, peakY + 0.6);
                ctx.closePath();
                ctx.fill();

                // Stone chimney
                drawStoneChimney(sx + hw * 0.35, peakY + 2.0, 4.4, isDay);
                return;
            }

            // Realistic Rustic Log Cabin / Stone Cottage / Timber Longhouse (solar_hall)
            const baseY = sy + hd;
            const wallTop = baseY - h;
            const isHall = b.kind === 'solar_hall';
            const v = b.variant || 0;

            // Wall color palettes: weathered hand-hewn logs, warm stone cottage, or half-timbered plaster
            let frontCol, sideCol, grainCol;
            if (isHall) {
                frontCol = isDay ? '#8d6442' : '#3a2b1f';
                sideCol = isDay ? '#65462c' : '#261c14';
                grainCol = isDay ? 'rgba(54, 34, 18, 0.32)' : 'rgba(12, 8, 5, 0.45)';
            } else if (v === 0) {
                // Weathered cedar log cabin
                frontCol = isDay ? '#9a6e48' : '#3d2c20';
                sideCol = isDay ? '#6f4d30' : '#281d15';
                grainCol = isDay ? 'rgba(58, 36, 18, 0.38)' : 'rgba(14, 9, 6, 0.50)';
            } else if (v === 1) {
                // Warm fieldstone & mortar cottage
                frontCol = isDay ? '#b4a892' : '#423f38';
                sideCol = isDay ? '#857b69' : '#2b2924';
                grainCol = isDay ? 'rgba(66, 58, 46, 0.28)' : 'rgba(16, 15, 12, 0.42)';
            } else {
                // Warm cream-plaster & timber cottage
                frontCol = isDay ? '#d6c5a7' : '#4a4337';
                sideCol = isDay ? '#a39378' : '#302b23';
                grainCol = isDay ? 'rgba(78, 56, 36, 0.35)' : 'rgba(18, 14, 10, 0.45)';
            }

            // Front wall
            ctx.fillStyle = frontCol;
            ctx.fillRect(sx - hw, wallTop, w, h);

            // Shaded 3D right wall
            ctx.fillStyle = sideCol;
            ctx.beginPath();
            ctx.moveTo(sx + hw, wallTop);
            ctx.lineTo(sx + hw + sideDx, wallTop + sideDy);
            ctx.lineTo(sx + hw + sideDx, baseY + sideDy);
            ctx.lineTo(sx + hw, baseY);
            ctx.closePath();
            ctx.fill();

            // Fieldstone foundation plinth along bottom
            ctx.fillStyle = isDay ? '#706a5f' : '#2b2a26';
            ctx.fillRect(sx - hw - 0.3, baseY - 1.6, w + 0.6, 1.7);

            // Surface material texture: horizontal logs, vertical barn boards, or timber beams
            ctx.strokeStyle = grainCol;
            ctx.lineWidth = 0.55;
            if (isHall) {
                // Vertical board-and-batten timber siding
                for (let x = sx - hw + 2; x < sx + hw; x += 2.2) {
                    ctx.beginPath();
                    ctx.moveTo(x, wallTop);
                    ctx.lineTo(x, baseY - 1.5);
                    ctx.stroke();
                }
            } else if (v === 0) {
                // Horizontal notched cedar logs
                for (let y = wallTop + 1.5; y < baseY - 1.6; y += 1.5) {
                    ctx.beginPath();
                    ctx.moveTo(sx - hw - 0.6, y);
                    ctx.lineTo(sx + hw + 0.6, y);
                    ctx.stroke();
                }
            } else if (v === 2) {
                // Timber corner posts & mid-beam
                ctx.lineWidth = 0.85;
                ctx.beginPath();
                ctx.moveTo(sx - hw + 0.5, wallTop); ctx.lineTo(sx - hw + 0.5, baseY - 1.5);
                ctx.moveTo(sx + hw - 0.5, wallTop); ctx.lineTo(sx + hw - 0.5, baseY - 1.5);
                ctx.moveTo(sx - hw, wallTop + h * 0.45); ctx.lineTo(sx + hw, wallTop + h * 0.45);
                ctx.stroke();
            } else {
                // Stone courses
                for (let y = wallTop + 2.0; y < baseY - 1.6; y += 2.0) {
                    ctx.beginPath();
                    ctx.moveTo(sx - hw, y);
                    ctx.lineTo(sx + hw, y);
                    ctx.stroke();
                }
            }

            // Wooden plank door (with warm threshold lantern glow at night)
            const doorW = isHall ? 3.4 : 2.3;
            const doorH = Math.min(h * 0.58, 4.4);
            const doorX = sx - doorW * 0.5;
            ctx.fillStyle = isDay ? '#4c3420' : '#24180e';
            ctx.fillRect(doorX, baseY - doorH - 0.5, doorW, doorH);
            if (!isDay) {
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = 0.40;
                const drx = w * 0.78;
                const dry = drx * TILT_Y;
                ctx.drawImage(spriteGlowAmber, sx - drx, baseY + 1.2 - dry, drx * 2, dry * 2);
                ctx.restore();
            }

            // Warm mullioned windows flanking the door
            const wy = wallTop + h * 0.32;
            drawRusticWindow(sx - hw + 2.0, wy, 2.5, 2.5, isDay, true);
            drawRusticWindow(sx + hw - 4.5, wy, 2.5, 2.5, isDay, true);
            if (isHall) {
                drawRusticWindow(sx - 1.3, wallTop + 1.4, 2.6, 1.8, isDay, true);
            }

            // Optional rustic wooden front porch deck & posts on cabins
            if (b.hasPorch && !isHall) {
                ctx.fillStyle = isDay ? '#8a6846' : '#33271c';
                ctx.fillRect(sx - hw + 1.2, baseY + 0.1, w - 2.4, 2.2);
                ctx.strokeStyle = isDay ? '#4f3925' : '#1f1710';
                ctx.lineWidth = 0.7;
                ctx.beginPath();
                ctx.moveTo(sx - hw + 2.0, baseY + 2.0); ctx.lineTo(sx - hw + 2.0, baseY - 2.6);
                ctx.moveTo(sx + hw - 2.0, baseY + 2.0); ctx.lineTo(sx + hw - 2.0, baseY - 2.6);
                ctx.stroke();
            }

            // Crisp eave shadow cast onto upper wall
            ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
            ctx.fillRect(sx - hw, wallTop, w, 1.3);

            // Pitched 3D rustic gable roof with overhang, shingle texture, ridge beam & moss
            const roofPal = getRoofPalette(b.roofStyle || 'cedar', isDay);
            const over = 1.6;
            const peakY = wallTop - (isHall ? 5.2 : 4.2);

            // Back shaded roof slope
            ctx.fillStyle = roofPal.shade;
            ctx.beginPath();
            ctx.moveTo(sx - hw - over, wallTop + sideDy);
            ctx.lineTo(sx + hw + sideDx + over, wallTop + sideDy);
            ctx.lineTo(sx + hw + sideDx * 0.5 + over, peakY);
            ctx.lineTo(sx - hw + sideDx * 0.5 - over, peakY);
            ctx.closePath();
            ctx.fill();

            // Sunlit front roof slope (fast crisp 2-tone fill instead of per-frame linear gradient!)
            ctx.fillStyle = roofPal.lit;
            ctx.beginPath();
            ctx.moveTo(sx - hw + sideDx * 0.5 - over, peakY);
            ctx.lineTo(sx + hw + sideDx * 0.5 + over, peakY);
            ctx.lineTo(sx + hw + over, wallTop + 1.2);
            ctx.lineTo(sx - hw - over, wallTop + 1.2);
            ctx.closePath();
            ctx.fill();
            // Lower weathered eave band
            ctx.fillStyle = roofPal.mid;
            const midRoofY = peakY + (wallTop + 1.2 - peakY) * 0.55;
            const midOff = 0.45 * sideDx * 0.5;
            ctx.beginPath();
            ctx.moveTo(sx - hw + midOff - over, midRoofY);
            ctx.lineTo(sx + hw + midOff + over, midRoofY);
            ctx.lineTo(sx + hw + over, wallTop + 1.2);
            ctx.lineTo(sx - hw - over, wallTop + 1.2);
            ctx.closePath();
            ctx.fill();

            // Horizontal roof shingle / thatch courses
            ctx.strokeStyle = roofPal.line;
            ctx.lineWidth = 0.55;
            const courses = isHall ? 4 : 3;
            for (let c = 1; c < courses; c++) {
                const frac = c / courses;
                const ry = peakY + (wallTop + 1.2 - peakY) * frac;
                const rxOff = (1 - frac) * sideDx * 0.5;
                ctx.beginPath();
                ctx.moveTo(sx - hw + rxOff - over + 0.6, ry);
                ctx.lineTo(sx + hw + rxOff + over - 0.6, ry);
                ctx.stroke();
            }

            // Subtle natural moss patch on older cabin roofs
            if (!isHall && (Math.floor(seed) % 3 === 0)) {
                ctx.fillStyle = isDay ? 'rgba(72, 114, 58, 0.38)' : 'rgba(28, 62, 36, 0.35)';
                ctx.beginPath();
                ctx.ellipse(sx - hw * 0.35, (peakY + wallTop) * 0.5 + 0.4, 2.4, 1.1, 0.2, 0, Math.PI * 2);
                ctx.fill();
            }

            // Timber-framed solar slate array inset seamlessly into rustic longhouse roof
            if (isHall) {
                const pTop = peakY + 1.1;
                const pBot = wallTop - 0.1;
                ctx.fillStyle = isDay ? '#223e4a' : '#132833';
                ctx.beginPath();
                ctx.moveTo(sx - hw * 0.62 + 0.9, pTop);
                ctx.lineTo(sx + hw * 0.62 + 0.9, pTop);
                ctx.lineTo(sx + hw * 0.62, pBot);
                ctx.lineTo(sx - hw * 0.62, pBot);
                ctx.closePath();
                ctx.fill();

                ctx.strokeStyle = isDay ? 'rgba(165, 220, 232, 0.45)' : 'rgba(78, 242, 161, 0.38)';
                ctx.lineWidth = 0.55;
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(sx - hw * 0.62 + 0.45, (pTop + pBot) * 0.5);
                ctx.lineTo(sx + hw * 0.62 + 0.45, (pTop + pBot) * 0.5);
                ctx.moveTo(sx + 0.45, pTop);
                ctx.lineTo(sx, pBot);
                ctx.stroke();
            }

            // Timber ridge beam cap
            ctx.strokeStyle = roofPal.ridge;
            ctx.lineWidth = 1.0;
            ctx.beginPath();
            ctx.moveTo(sx - hw + sideDx * 0.5 - over, peakY);
            ctx.lineTo(sx + hw + sideDx * 0.5 + over, peakY);
            ctx.stroke();

            // Right gable end triangle infill + bargeboard fascia
            ctx.fillStyle = sideCol;
            ctx.beginPath();
            ctx.moveTo(sx + hw, wallTop);
            ctx.lineTo(sx + hw + sideDx, wallTop + sideDy);
            ctx.lineTo(sx + hw + sideDx * 0.5, peakY + 0.7);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = isDay ? '#4c3422' : '#1f160f';
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.moveTo(sx + hw + over, wallTop + 1.2);
            ctx.lineTo(sx + hw + sideDx * 0.5 + over, peakY);
            ctx.lineTo(sx + hw + sideDx + over, wallTop + sideDy);
            ctx.stroke();

            // Realistic 3D fieldstone chimney
            drawStoneChimney(sx + hw * 0.32, peakY + 1.8, isHall ? 4.4 : 3.8, isDay);
        }

        function drawFlag(x, y, color, t, seed, isDay) {
            if (atlasReady) {
                // Deep grounded shadow + realistic staked timber flagpole sprite + subtle animated banner wave glint
                ctx.fillStyle = isDay ? 'rgba(8, 16, 10, 0.42)' : 'rgba(0, 0, 0, 0.58)';
                ctx.beginPath();
                ctx.ellipse(x + 6.5, y + 1.8, 7.2, 2.5, 0.24, 0, Math.PI * 2);
                ctx.fill();
                drawAtlasSprite(ctx, 'camp_flag', x + 3.5, y + 1.5, 19, isDay, false);
                // Subtle settlement Circle color pennant overlay waving softly (zero save/restore!)
                const w1 = Math.sin(t * 4.5 + seed) * 1.2;
                ctx.globalAlpha = isDay ? 0.55 : 0.72;
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.moveTo(x + 1.5, y - 16.2);
                ctx.quadraticCurveTo(x + 6.5, y - 15.8 + w1, x + 11.2, y - 14.2 + w1 * 0.7);
                ctx.lineTo(x + 9.2, y - 12.6 + w1 * 0.7);
                ctx.quadraticCurveTo(x + 5.5, y - 13.4 + w1, x + 1.5, y - 12.8);
                ctx.closePath();
                ctx.fill();
                ctx.globalAlpha = 1;
                return;
            }
            ctx.strokeStyle = isDay ? '#3d3024' : '#bed4c7';
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y - 13);
            ctx.stroke();

            const w1 = Math.sin(t * 4.8 + seed) * 2.0;
            const w2 = Math.cos(t * 4.1 + seed) * 2.4;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.moveTo(x, y - 13);
            ctx.quadraticCurveTo(x + 5.5, y - 13 + w1, x + 11, y - 11.2 + w2);
            ctx.lineTo(x + 9.2, y - 8 + w2);
            ctx.quadraticCurveTo(x + 4.5, y - 9.2 + w1, x, y - 8);
            ctx.closePath();
            ctx.fill();
        }

        function drawCampfire(x, y, t, seed, isDay, scale) {
            const flicker = 0.90 + Math.sin(t * 11 + seed) * 0.08 + Math.cos(t * 19 + seed * 2) * 0.05;
            const groundRx = (isDay ? 12 : 34) * scale * flicker;
            const groundRy = groundRx * TILT_Y;

            // Grounded inverse-square warm firelight pool illuminating earth/cobbles (pre-rendered sprite!)
            if (!isDay) {
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = 0.50;
                ctx.drawImage(spriteGlowAmber, x - groundRx, y - groundRy, groundRx * 2, groundRy * 2);
                ctx.globalAlpha = 1;
                ctx.globalCompositeOperation = 'source-over';
            }

            if (atlasReady) {
                const pitH = 10.5 * scale;
                drawAtlasSprite(ctx, 'camp_firepit', x, y + pitH * 0.42, pitH, isDay, false);
            } else {
                ctx.fillStyle = isDay ? 'rgba(42, 34, 28, 0.7)' : 'rgba(18, 14, 12, 0.85)';
                ctx.beginPath();
                ctx.ellipse(x, y, 4.4, 4.4 * TILT_Y, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = isDay ? 'rgba(98, 92, 82, 0.82)' : 'rgba(72, 66, 58, 0.85)';
                ctx.lineWidth = 1.25;
                ctx.stroke();

                ctx.fillStyle = isDay ? '#d95b20' : '#ff6a26';
                ctx.beginPath();
                ctx.ellipse(x, y, 2.4 * scale, 2.4 * TILT_Y * scale, 0, 0, Math.PI * 2);
                ctx.fill();
            }

            // Soft volumetric air bloom right above flames (pre-rendered sprite!)
            const airR = (isDay ? 9 : 19) * scale * flicker;
            ctx.globalAlpha = isDay ? 0.52 : 0.86;
            ctx.drawImage(spriteGlowAmber, x - airR, y - 2.8 - airR, airR * 2, airR * 2);
            ctx.globalAlpha = 1;

            // Organic dancing flame tongue accent
            const sway = Math.sin(t * 9 + seed) * 1.1;
            const fh = 4.6 * scale * flicker;
            ctx.fillStyle = '#ff9838';
            ctx.beginPath();
            ctx.moveTo(x - 1.8 * scale, y - 0.5);
            ctx.quadraticCurveTo(x - 1.2, y - fh * 0.65, x + sway, y - fh);
            ctx.quadraticCurveTo(x + 1.4, y - fh * 0.55, x + 1.8 * scale, y - 0.5);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#fff5cc';
            ctx.beginPath();
            ctx.moveTo(x - 0.95 * scale, y - 0.6);
            ctx.quadraticCurveTo(x - 0.45, y - fh * 0.45, x + sway * 0.6, y - fh * 0.68);
            ctx.quadraticCurveTo(x + 0.5, y - fh * 0.40, x + 0.95 * scale, y - 0.6);
            ctx.closePath();
            ctx.fill();

            // Tiny rising glowing embers at night
            if (!isDay) {
                for (let e = 0; e < 2; e++) {
                    const phase = ((t * 0.85 + seed * 0.37 + e * 0.5) % 1 + 1) % 1;
                    const ex = x + Math.sin(t * 3.5 + seed + e * 4) * 3.2 + phase * 3.5;
                    const ey = y - 3 - phase * 14 * scale;
                    const ea = (1 - phase) * 0.85;
                    ctx.fillStyle = `rgba(255, 206, 112, ${ea.toFixed(3)})`;
                    ctx.beginPath();
                    ctx.arc(ex, ey, 0.7, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        // Subtle wispy drifting smoke ribbon right above campsites & cabin chimneys (zero save/restore, zero gradients!)
        function drawSubtleSmokeTrail(x, y, t, seed, isDay, scale) {
            ctx.lineCap = 'round';
            const baseCol = isDay ? 'rgba(235, 232, 224, 0.16)' : 'rgba(165, 195, 184, 0.12)';
            const tipCol = isDay ? 'rgba(235, 232, 224, 0.07)' : 'rgba(145, 175, 165, 0.05)';
            for (let layer = 0; layer < 2; layer++) {
                const len = (24 + layer * 10) * scale;
                const sway1 = Math.sin(t * 1.4 + seed + layer) * 5;
                const sway2 = Math.cos(t * 1.1 + seed * 1.3 + layer) * 8;
                const mx = x + len * 0.42 + sway1 * 0.4;
                const my = y - len * 0.52;
                ctx.strokeStyle = baseCol;
                ctx.lineWidth = (2.4 + layer * 1.6) * scale;
                ctx.beginPath();
                ctx.moveTo(x, y - 2);
                ctx.quadraticCurveTo(x + len * 0.22 + sway1, y - len * 0.30, mx, my);
                ctx.stroke();
                ctx.strokeStyle = tipCol;
                ctx.lineWidth = (3.4 + layer * 2.0) * scale;
                ctx.beginPath();
                ctx.moveTo(mx, my);
                ctx.quadraticCurveTo(x + len * 0.58 - sway1 * 0.4, y - len * 0.78, x + len * 0.78 + sway2, y - len);
                ctx.stroke();
            }
            ctx.lineCap = 'butt';
        }

        // Cached inter-settlement cable topology graph (rebuilt ONLY when visible settlements change: 8x faster!)
        let cableTopologySig = '';
        let cableLinksCache = [];

        function drawVillageCables(allSettlements, dt, t, isDay) {
            const count = allSettlements.length;
            if (count < 2) return;

            let sig = '' + count;
            for (let i = 0; i < count; i++) sig += '|' + allSettlements[i].id;

            if (sig !== cableTopologySig) {
                cableTopologySig = sig;
                const links = [];
                const drawnPairs = new Set();
                for (let i = 0; i < count; i++) {
                    const a = allSettlements[i];
                    const isMajorA = a.type === 'city' || a.type === 'village';
                    const maxDist = a.type === 'city' ? 620 : a.type === 'village' ? 520 : 340;
                    const maxLinks = a.type === 'city' ? 4 : a.type === 'village' ? 3 : 1;

                    const neighbors = [];
                    for (let j = 0; j < count; j++) {
                        if (i === j) continue;
                        const b = allSettlements[j];
                        const dist = Math.hypot(b.wx - a.wx, b.wy - a.wy);
                        if (dist > 64 && dist < maxDist) {
                            const weight = (b.type === 'city' || b.type === 'village') ? dist * 0.72 : dist;
                            neighbors.push({ b, dist, weight });
                        }
                    }
                    neighbors.sort((u, v) => u.weight - v.weight);

                    for (let k = 0; k < Math.min(maxLinks, neighbors.length); k++) {
                        const b = neighbors[k].b;
                        const pairKey = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
                        if (drawnPairs.has(pairKey)) continue;
                        drawnPairs.add(pairKey);
                        let st = cableFlashes.get(pairKey);
                        if (!st) {
                            st = { cooldown: 1.2 + Math.random() * 9.0, flashLeft: 0, flashDur: 0.12 };
                            cableFlashes.set(pairKey, st);
                        }
                        links.push({
                            a,
                            b,
                            st,
                            isCityLink: a.type === 'city' || b.type === 'city',
                            isFeeder: !isMajorA && (b.type === 'camp' || b.type === 'cabin'),
                            pylons: Math.max(2, Math.floor(neighbors[k].dist / 95)),
                        });
                    }
                }
                cableLinksCache = links;
                if (cableFlashes.size > 260) {
                    for (const key of cableFlashes.keys()) {
                        if (!drawnPairs.has(key)) cableFlashes.delete(key);
                    }
                }
            }

            const poleCol = isDay ? '#4c3a2a' : '#2a332d';
            const restInsCol = isDay ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.55)';
            for (let i = 0; i < cableLinksCache.length; i++) {
                const ln = cableLinksCache[i];
                const x1 = ln.a.wx - camX;
                const y1 = (ln.a.wy - camY) * TILT_Y - 4;
                const x2 = ln.b.wx - camX;
                const y2 = (ln.b.wy - camY) * TILT_Y - 4;
                if (
                    Math.max(x1, x2) < -60 || Math.min(x1, x2) > width + 60 ||
                    Math.max(y1, y2) < -60 || Math.min(y1, y2) > height + 60
                ) {
                    continue;
                }

                const st = ln.st;
                let flashAmp = 0;
                if (st.flashLeft > 0) {
                    st.flashLeft = Math.max(0, st.flashLeft - dt);
                    const p = 1 - (st.flashLeft / Math.max(st.flashDur, 0.01));
                    const env = p < 0.22 ? (p / 0.22) : Math.pow(Math.max(0, 1 - (p - 0.22) / 0.78), 1.65);
                    flashAmp = env * (st.peakAmp || 1);
                } else {
                    st.cooldown -= dt;
                    if (st.cooldown <= 0) {
                        st.flashDur = 0.065 + Math.random() * 0.145;
                        st.flashLeft = st.flashDur;
                        st.peakAmp = 0.58 + Math.random() * 0.55;
                        if (st.burstLeft > 0) {
                            st.burstLeft--;
                            st.cooldown = 0.06 + Math.random() * 0.18;
                        } else if (Math.random() < (ln.isCityLink ? 0.18 : 0.11)) {
                            st.burstLeft = 1 + Math.floor(Math.random() * 2);
                            st.cooldown = 0.06 + Math.random() * 0.18;
                        } else {
                            const mean = ln.isCityLink ? 7.5 : 14.0;
                            st.cooldown = Math.min(26.0, Math.max(1.4, -Math.log(1 - Math.random() * 0.985) * mean));
                        }
                        flashAmp = st.peakAmp * 0.75;
                    }
                }

                const mx = (x1 + x2) * 0.5;
                const my = (y1 + y2) * 0.5 + 14;
                const isCityLink = ln.isCityLink;
                const isFeeder = ln.isFeeder;

                if (isDay) {
                    ctx.strokeStyle = 'rgba(20, 32, 24, 0.22)';
                    ctx.lineWidth = isCityLink ? 2.6 : isFeeder ? 1.5 : 2.0;
                    ctx.beginPath();
                    ctx.moveTo(x1, y1 + 1.0);
                    ctx.quadraticCurveTo(mx, my + 1.0, x2, y2 + 1.0);
                    ctx.stroke();
                }

                const glowAlpha = (isDay ? 0.11 : 0.10) + flashAmp * (isDay ? 0.32 : 0.42);
                ctx.strokeStyle = `rgba(255, 255, 255, ${glowAlpha.toFixed(3)})`;
                ctx.lineWidth = (isCityLink ? 2.6 : isFeeder ? 1.6 : 2.1) + flashAmp * 2.2;
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.quadraticCurveTo(mx, my, x2, y2);
                ctx.stroke();

                const coreAlpha = (isDay ? 0.50 : 0.34) + flashAmp * (isDay ? 0.50 : 0.66);
                ctx.strokeStyle = `rgba(255, 255, 255, ${coreAlpha.toFixed(3)})`;
                ctx.lineWidth = (isCityLink ? 1.15 : isFeeder ? 0.75 : 0.95) + flashAmp * 0.75;
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.quadraticCurveTo(mx, my, x2, y2);
                ctx.stroke();

                const pylons = ln.pylons;
                ctx.strokeStyle = poleCol;
                ctx.lineWidth = 1.1;
                ctx.beginPath();
                for (let p = 1; p < pylons; p++) {
                    const u = p / pylons;
                    const inv = 1 - u;
                    const px = inv * inv * x1 + 2 * inv * u * mx + u * u * x2;
                    const py = inv * inv * y1 + 2 * inv * u * my + u * u * y2;
                    ctx.moveTo(px, py);
                    ctx.lineTo(px, py + 6.5);
                }
                ctx.stroke();

                ctx.fillStyle = flashAmp > 0.2 ? '#ffffff' : restInsCol;
                const insR = 1.3 + flashAmp * 0.8;
                ctx.beginPath();
                for (let p = 1; p < pylons; p++) {
                    const u = p / pylons;
                    const inv = 1 - u;
                    const px = inv * inv * x1 + 2 * inv * u * mx + u * u * x2;
                    const py = inv * inv * y1 + 2 * inv * u * my + u * u * y2;
                    ctx.moveTo(px + insR, py);
                    ctx.arc(px, py, insR, 0, Math.PI * 2);
                }
                ctx.fill();
            }
        }

        function spawnCommunicationLaser(visibleSettlements, isDay) {
            const nodes = [];
            for (let i = 0; i < visibleSettlements.length; i++) {
                const s = visibleSettlements[i];
                const sx = toScreenX(s.wx);
                const sy = toScreenY(s.wy);
                if (sx > 20 && sx < width - 20 && sy > 20 && sy < height - 20) {
                    nodes.push({ x: sx, y: sy - (s.type === 'city' ? 28 : s.type === 'village' ? 14 : 9) });
                }
            }
            for (let i = 0; i < boats.length; i++) {
                const b = boats[i];
                const sx = toScreenX(b.wx);
                const sy = toScreenY(b.wy);
                if (sx > 20 && sx < width - 20 && sy > 20 && sy < height - 20) {
                    nodes.push({ x: sx, y: sy - 6 });
                }
            }
            for (let i = 0; i < drones.length; i++) {
                const d = drones[i];
                if (d.x > 16 && d.x < width - 16 && d.y > 16 && d.y < height - 16) {
                    nodes.push({ x: d.x, y: d.y });
                }
            }

            if (nodes.length < 2) return;
            const fireHop = (startNode) => {
                const candidates = [];
                for (let i = 0; i < nodes.length; i++) {
                    const n = nodes[i];
                    if (n === startNode) continue;
                    const dist = Math.hypot(n.x - startNode.x, n.y - startNode.y);
                    if (dist > 55 && dist < 480) candidates.push(n);
                }
                if (candidates.length === 0) return null;
                const dest = candidates[Math.floor(Math.random() * candidates.length)];
                lasers.push({
                    x1: startNode.x,
                    y1: startNode.y,
                    x2: dest.x,
                    y2: dest.y,
                    life: 0,
                    maxLife: 0.17 + Math.random() * 0.10,
                    color: '#ffffff',
                });
                pings.push({
                    x: dest.x,
                    y: dest.y,
                    r: 2,
                    maxR: 14 + Math.random() * 6,
                    alpha: 0.92,
                    color: '#ffffff',
                });
                return dest;
            };

            const firstA = nodes[Math.floor(Math.random() * nodes.length)];
            const firstB = fireHop(firstA);
            // 42% of transmissions trigger a simultaneous multi-hop mesh relay (e.g. village -> drone -> boat!)
            if (firstB && Math.random() < 0.42) {
                fireHop(firstB);
            }
        }

        function drawBoats(dt, t, isDay) {
            for (let i = boats.length - 1; i >= 0; i--) {
                const b = boats[i];
                const nextWx = b.wx + b.vx * dt;
                const nextWy = b.wy + b.vy * dt;
                if (sampleTerrain(nextWx, nextWy).height < 0.355) {
                    b.wx = nextWx;
                    b.wy = nextWy;
                } else {
                    b.angle += 0.95 + Math.random() * 0.55;
                    const spd = Math.hypot(b.vx, b.vy);
                    b.vx = Math.cos(b.angle) * spd;
                    b.vy = Math.sin(b.angle) * spd;
                }

                const sx = toScreenX(b.wx);
                const sy = toScreenY(b.wy);
                if (sx < -180 || sx > width + 180 || sy < -180 || sy > height + 180) {
                    boats.splice(i, 1);
                    continue;
                }

                b.wake.push({ wx: b.wx, wy: b.wy });
                if (b.wake.length > 26) b.wake.shift();

                // Soft V-foam wake trailing gently behind slow-moving boat
                if (b.wake.length > 2) {
                    ctx.strokeStyle = isDay ? 'rgba(235, 248, 250, 0.42)' : 'rgba(135, 215, 210, 0.18)';
                    ctx.lineWidth = 1.25;
                    ctx.beginPath();
                    for (let w = 0; w < b.wake.length; w++) {
                        const px = toScreenX(b.wake[w].wx);
                        const py = toScreenY(b.wake[w].wy);
                        if (w === 0) ctx.moveTo(px, py);
                        else ctx.lineTo(px, py);
                    }
                    ctx.stroke();
                }

                // True 3D oblique wooden boat (photorealistic diorama sprite with procedural fallback!)
                const screenAngle = Math.atan2(b.vy * TILT_Y, b.vx);
                const cosA = Math.cos(screenAngle);
                const sinA = Math.sin(screenAngle);
                const bob = Math.sin(t * 2.2 + b.seed) * 0.55;
                const by = sy + bob;

                if (atlasReady) {
                    const isSail = b.kind === 'sail';
                    const sprName = isSail ? 'boat_sail' : 'boat_tug';
                    const drawH = isSail ? 28 : 21;
                    const flipX = b.vx < 0;
                    const bowDir = flipX ? -1 : 1;

                    // Grounded dark water reflection/shadow under hull
                    ctx.fillStyle = isDay ? 'rgba(6, 20, 28, 0.44)' : 'rgba(0, 0, 0, 0.62)';
                    ctx.beginPath();
                    ctx.ellipse(sx + 3.2, by + 3.8, isSail ? 12.5 : 14.5, 5.0, 0.16 * bowDir, 0, Math.PI * 2);
                    ctx.fill();

                    // Gentle heading bank (clamped so 3D oblique hull & sail stay upright!)
                    ctx.save();
                    ctx.translate(sx, by + 4.5);
                    ctx.rotate(clamp(sinA * 0.22 * bowDir, -0.22, 0.22));
                    drawAtlasSprite(ctx, sprName, 0, 0, drawH, isDay, flipX);
                    ctx.restore();

                    // Bow lantern glow + shimmering golden water reflection at night
                    const bowX = sx + bowDir * 10.5;
                    const bowY = by + 1.5;
                    ctx.save();
                    if (!isDay) {
                        ctx.globalCompositeOperation = 'lighter';
                        for (let r = 0; r < 3; r++) {
                            const rw = (3.4 - r * 0.7) + Math.sin(t * 1.4 + b.seed + r * 1.7) * 0.8;
                            const ry = bowY + 2.4 + r * 2.1;
                            ctx.fillStyle = `rgba(255, 204, 108, ${(0.34 - r * 0.09).toFixed(3)})`;
                            ctx.beginPath();
                            ctx.ellipse(bowX + Math.sin(t * 1.1 + r) * 0.6, ry, rw, 0.9, 0, 0, Math.PI * 2);
                            ctx.fill();
                        }
                        // Warm wheelhouse cabin glow on tugboat at night
                        if (!isSail) {
                            ctx.globalAlpha = 0.55;
                            ctx.drawImage(spriteGlowAmber, sx - 6.5, by - 7.5 - 6.5, 13, 13);
                        }
                    }
                    const lanternR = isDay ? 4.5 : 13.5;
                    ctx.globalAlpha = isDay ? 0.55 : 0.92;
                    ctx.drawImage(spriteGlowAmber, bowX - lanternR, bowY - 3.2 - lanternR, lanternR * 2, lanternR * 2);
                    ctx.globalAlpha = 1;
                    ctx.fillStyle = '#fff9df';
                    ctx.beginPath();
                    ctx.arc(bowX, bowY - 3.2, 1.0, 0, Math.PI * 2);
                    ctx.fill();

                    // Maritime navigation lights: Port (red) & Starboard (green) + blinking masthead beacon!
                    ctx.globalCompositeOperation = 'lighter';
                    const bPhase = ((t + b.seed * 3.1) % 2.1) / 2.1;
                    const portOn = (isDay ? 0.22 : 0.52) + (bPhase < 0.34 ? Math.sin((bPhase / 0.34) * Math.PI) * 0.48 : 0);
                    const sPhase = ((t + b.seed * 3.1 + 1.05) % 2.1) / 2.1;
                    const stbdOn = (isDay ? 0.22 : 0.52) + (sPhase < 0.34 ? Math.sin((sPhase / 0.34) * Math.PI) * 0.48 : 0);
                    const navR = isDay ? 3.4 : 6.2;
                    ctx.globalAlpha = portOn * (isDay ? 0.55 : 0.92);
                    ctx.drawImage(spriteGlowRed, sx + bowDir * 5.2 - navR, by - 4.2 - navR, navR * 2, navR * 2);
                    ctx.globalAlpha = stbdOn * (isDay ? 0.55 : 0.92);
                    ctx.drawImage(spriteGlowEmerald, sx + bowDir * 5.2 - navR, by + 1.4 - navR, navR * 2, navR * 2);

                    const mPhase = ((t + b.seed * 5.7) % (isSail ? 2.3 : 1.75)) / (isSail ? 2.3 : 1.75);
                    if (mPhase < 0.26) {
                        const mEnv = Math.sin((mPhase / 0.26) * Math.PI);
                        const mr = isDay ? 4.2 : 8.0;
                        const mastY = by - (isSail ? 19.5 : 11.5);
                        ctx.globalAlpha = mEnv * (isDay ? 0.72 : 0.96);
                        ctx.drawImage(isSail ? spriteGlowWhite : spriteGlowAmber, sx - mr, mastY - mr, mr * 2, mr * 2);
                    }
                    ctx.restore();

                    // Tugboat emits subtle drifting chimney smoke puffs
                    if (!isSail) {
                        b.smokeTimer -= dt;
                        if (b.smokeTimer <= 0) {
                            b.smokeTimer = 0.75 + Math.random() * 0.65;
                            smokePuffs.push({
                                wx: b.wx - bowDir * 2.5,
                                wy: b.wy - 1,
                                alt: 11.5,
                                r: 1.7,
                                alpha: isDay ? 0.20 : 0.12,
                                vx: 6.5 - b.vx * 0.1,
                                vy: -3.5 - b.vy * 0.1,
                                vz: 11,
                            });
                        }
                    }
                    continue;
                }

                // Helper to trace boat hull shape in rotated local space
                const drawHullLayer = (offsetX, offsetY, scale, fill) => {
                    ctx.save();
                    ctx.translate(sx + offsetX, by + offsetY);
                    ctx.rotate(screenAngle);
                    ctx.fillStyle = fill;
                    ctx.beginPath();
                    ctx.moveTo(11.5 * scale, 0);
                    ctx.quadraticCurveTo(3.5 * scale, 4.9 * scale, -9.0 * scale, 3.6 * scale);
                    ctx.lineTo(-9.0 * scale, -3.6 * scale);
                    ctx.quadraticCurveTo(3.5 * scale, -4.9 * scale, 11.5 * scale, 0);
                    ctx.closePath();
                    ctx.fill();
                    ctx.restore();
                };

                // Soft cast shadow on water + subtle ripple ring around hull
                drawHullLayer(2.6, 4.2, 1.04, isDay ? 'rgba(8, 26, 34, 0.28)' : 'rgba(0, 0, 0, 0.48)');

                // Stacked 3D vertical wooden hull freeboard (bottom keel -> mid plank -> gunwale rim -> sunlit deck)
                drawHullLayer(0, 2.7, 0.98, isDay ? '#472f1c' : '#1b262e');
                drawHullLayer(0, 1.4, 1.0, isDay ? '#6d492d' : '#2a3a45');
                drawHullLayer(0, 0, 1.0, isDay ? '#8a5e3b' : '#3d4f5c');
                drawHullLayer(0, -0.3, 0.82, isDay ? '#d9c39a' : '#586c75');

                // True vertical 3D wheelhouse cabin rising straight UP in screen -Y
                const cabX = sx - cosA * 3.0;
                const cabY = by - sinA * 3.0;
                const cabW = 6.2;
                const cabH = 4.6;

                // Cabin front wall
                ctx.fillStyle = isDay ? '#e3d5ba' : '#4a575e';
                ctx.fillRect(cabX - cabW * 0.5, cabY - cabH, cabW, cabH);
                // Shaded 3D right cabin wall
                ctx.fillStyle = isDay ? '#b3a387' : '#2e383d';
                ctx.beginPath();
                ctx.moveTo(cabX + cabW * 0.5, cabY - cabH);
                ctx.lineTo(cabX + cabW * 0.5 + 2.2, cabY - cabH - 1.4);
                ctx.lineTo(cabX + cabW * 0.5 + 2.2, cabY - 1.4);
                ctx.lineTo(cabX + cabW * 0.5, cabY);
                ctx.closePath();
                ctx.fill();

                // Tiny cabin windows (warm glowing portholes at night)
                ctx.fillStyle = isDay ? '#2e4c54' : '#ffcf78';
                ctx.fillRect(cabX - 2.2, cabY - cabH + 1.3, 1.8, 1.6);
                ctx.fillRect(cabX + 0.5, cabY - cabH + 1.3, 1.8, 1.6);

                // Weathered timber pitched wheelhouse roof
                ctx.fillStyle = isDay ? '#78482c' : '#2d231b';
                ctx.beginPath();
                ctx.moveTo(cabX - cabW * 0.5 - 0.8, cabY - cabH + 0.3);
                ctx.lineTo(cabX + cabW * 0.5 + 0.8, cabY - cabH + 0.3);
                ctx.lineTo(cabX + cabW * 0.5 + 2.6, cabY - cabH - 1.5);
                ctx.lineTo(cabX - cabW * 0.5 + 1.4, cabY - cabH - 1.5);
                ctx.closePath();
                ctx.fill();

                // Small vertical iron smokestack pipe on cabin roof
                const stackX = cabX - 1.2;
                const stackY = cabY - cabH - 1.2;
                ctx.fillStyle = isDay ? '#47433e' : '#2b2d2e';
                ctx.fillRect(stackX - 0.7, stackY - 3.4, 1.4, 3.6);

                // Slender vertical wooden mast & gently fluttering pennant near midship
                const mastX = sx + cosA * 2.2;
                const mastY = by + sinA * 2.2;
                ctx.strokeStyle = isDay ? '#5e4128' : '#3a332a';
                ctx.lineWidth = 1.05;
                ctx.beginPath();
                ctx.moveTo(mastX, mastY);
                ctx.lineTo(mastX, mastY - 10.5);
                ctx.stroke();

                // Tiny canvas sail / furled rig accent
                ctx.fillStyle = isDay ? 'rgba(242, 234, 214, 0.86)' : 'rgba(130, 148, 142, 0.55)';
                ctx.beginPath();
                ctx.moveTo(mastX, mastY - 10.0);
                ctx.quadraticCurveTo(mastX + 4.2, mastY - 6.8, mastX + 3.4, mastY - 3.0);
                ctx.lineTo(mastX, mastY - 3.4);
                ctx.closePath();
                ctx.fill();

                // Tiny upright person on foredeck
                const figX = sx + cosA * 4.8;
                const figY = by + sinA * 4.8;
                ctx.fillStyle = isDay ? '#3d2a1e' : '#c8e0d4';
                ctx.fillRect(figX - 0.7, figY - 2.5, 1.4, 2.3);
                ctx.beginPath();
                ctx.arc(figX, figY - 3.2, 1.0, 0, Math.PI * 2);
                ctx.fill();

                // Raised 3D bow lantern stanchion + realistic shimmering golden water reflection
                const bowX = sx + cosA * 9.0;
                const bowY = by + sinA * 9.0;
                ctx.strokeStyle = isDay ? '#4a3522' : '#2b2620';
                ctx.lineWidth = 0.85;
                ctx.beginPath();
                ctx.moveTo(bowX, bowY);
                ctx.lineTo(bowX, bowY - 3.6);
                ctx.stroke();

                ctx.save();
                if (!isDay) {
                    ctx.globalCompositeOperation = 'lighter';
                    // Shimmering elongated lantern reflection rippling on water surface below bow
                    for (let r = 0; r < 3; r++) {
                        const rw = (3.4 - r * 0.7) + Math.sin(t * 1.4 + b.seed + r * 1.7) * 0.8;
                        const ry = bowY + 2.0 + r * 2.2;
                        ctx.fillStyle = `rgba(255, 204, 108, ${(0.34 - r * 0.09).toFixed(3)})`;
                        ctx.beginPath();
                        ctx.ellipse(bowX + Math.sin(t * 1.1 + r) * 0.6, ry, rw, 0.9, 0, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
                const lanternR = isDay ? 5.5 : 14;
                ctx.globalAlpha = isDay ? 0.65 : 0.92;
                ctx.drawImage(spriteGlowAmber, bowX - lanternR, bowY - 3.6 - lanternR, lanternR * 2, lanternR * 2);
                ctx.globalAlpha = 1;
                // Crisp lantern filament bulb
                ctx.fillStyle = '#fff9df';
                ctx.beginPath();
                ctx.arc(bowX, bowY - 3.6, 1.05, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();

                // Subtle boat smoke puffs drifting from the 3D smokestack
                b.smokeTimer -= dt;
                if (b.smokeTimer <= 0) {
                    b.smokeTimer = 0.75 + Math.random() * 0.65;
                    smokePuffs.push({
                        wx: b.wx - Math.cos(b.angle) * 3,
                        wy: b.wy - Math.sin(b.angle) * 3,
                        alt: 9.5,
                        r: 1.7,
                        alpha: isDay ? 0.21 : 0.13,
                        vx: 6.5 - b.vx * 0.1,
                        vy: -3.5 - b.vy * 0.1,
                        vz: 11,
                    });
                }
            }
        }

        function drawSmokePuffs(dt, isDay) {
            if (smokePuffs.length === 0) return;
            const sprite = isDay ? spriteSmokeDay : spriteSmokeNight;
            ctx.save();
            for (let i = smokePuffs.length - 1; i >= 0; i--) {
                const p = smokePuffs[i];
                p.wx += p.vx * dt;
                p.wy += p.vy * dt;
                p.alt = (p.alt || 0) + (p.vz || 14) * dt;
                p.r += 4.6 * dt;
                p.alpha -= 0.085 * dt;
                const sx = toScreenX(p.wx);
                const sy = toScreenY(p.wy) - p.alt;
                if (p.alpha <= 0 || sx < -50 || sx > width + 50 || sy < -50 || sy > height + 50) {
                    smokePuffs.splice(i, 1);
                    continue;
                }
                ctx.globalAlpha = p.alpha;
                ctx.drawImage(sprite, sx - p.r, sy - p.r, p.r * 2, p.r * 2);
            }
            ctx.restore();
        }

        function drawDrones(dt, t, isDay) {
            const pitch = 0.24; // ~14 deg forward nose-down flight pitch
            const cosP = Math.cos(pitch);
            const sinP = Math.sin(pitch);

            for (let i = 0; i < drones.length; i++) {
                const d = drones[i];
                d.x += d.vx * dt;
                d.y += d.vy * dt;
                if (d.x < -40) d.x = width + 35;
                if (d.x > width + 40) d.x = -35;
                if (d.y < -40) d.y = height + 35;
                if (d.y > height + 40) d.y = -35;

                const cosY = Math.cos(d.yaw);
                const sinY = Math.sin(d.yaw);
                const bob = Math.sin(t * 2.9 + d.phase) * 1.1;
                const strobe = Math.sin(t * 8 + d.phase) > 0.55;

                // Helper: project 3D drone-local coordinates (lx=forward, ly=right, lz=up) to screen
                const proj = (lx, ly, lz) => {
                    const px = lx * cosP + lz * sinP;
                    const pz = -lx * sinP + lz * cosP;
                    const wx = px * cosY - ly * sinY;
                    const wy = px * sinY + ly * cosY;
                    return { x: d.x + wx, y: d.y + bob + wy * TILT_Y - pz, depth: wy };
                };

                // Deep foreshortened ground shadow offset SE according to drone altitude
                const shX = d.x + d.alt * 0.78;
                const shY = d.y + d.alt * 0.72;
                ctx.save();
                ctx.fillStyle = isDay ? 'rgba(8, 18, 10, 0.36)' : 'rgba(0, 0, 0, 0.50)';
                ctx.beginPath();
                ctx.ellipse(shX, shY, 6.8, 6.8 * TILT_Y, 0, 0, Math.PI * 2);
                ctx.fill();

                if (atlasReady) {
                    const sprName = d.kind === 'solar' ? 'drone_solar' : 'drone_quad';
                    const flipX = d.vx < 0;
                    const dir = flipX ? -1 : 1;
                    const bank = clamp((d.vy / Math.max(1, d.speed)) * 0.24 * dir, -0.22, 0.22);
                    const drawH = 12.5;

                    ctx.save();
                    ctx.translate(d.x, d.y + bob);
                    ctx.rotate(bank);
                    drawAtlasSprite(ctx, sprName, 0, drawH * 0.5, drawH, isDay, flipX);
                    ctx.restore();

                    // Realistic aviation navigation lights: alternating Port (Red) & Starboard (Green) + White Double-Strobe!
                    ctx.globalCompositeOperation = 'lighter';
                    const pRed = ((t + d.phase) % 1.15) / 1.15;
                    const pGrn = ((t + d.phase + 0.575) % 1.15) / 1.15;
                    const redEnv = 0.25 + (pRed < 0.36 ? Math.sin((pRed / 0.36) * Math.PI) * 0.75 : 0);
                    const grnEnv = 0.25 + (pGrn < 0.36 ? Math.sin((pGrn / 0.36) * Math.PI) * 0.75 : 0);
                    const wingR = isDay ? 4.2 : 7.2;
                    const dyBody = d.y + bob - 1.2;
                    ctx.globalAlpha = redEnv * (isDay ? 0.75 : 0.96);
                    ctx.drawImage(spriteGlowRed, d.x - dir * 5.8 - wingR, dyBody - wingR, wingR * 2, wingR * 2);
                    ctx.globalAlpha = grnEnv * (isDay ? 0.75 : 0.96);
                    ctx.drawImage(spriteGlowEmerald, d.x + dir * 5.8 - wingR, dyBody - wingR, wingR * 2, wingR * 2);

                    const pStr = ((t + d.phase * 1.7) % 1.35) / 1.35;
                    const strEnv = (pStr < 0.065) ? Math.sin((pStr / 0.065) * Math.PI)
                        : (pStr > 0.13 && pStr < 0.195) ? Math.sin(((pStr - 0.13) / 0.065) * Math.PI) : 0;
                    if (strEnv > 0.04) {
                        const br = isDay ? 4.4 : 9.0;
                        ctx.globalAlpha = strEnv * (isDay ? 0.80 : 0.96);
                        ctx.drawImage(spriteGlowWhite, d.x - br, dyBody - br, br * 2, br * 2);
                    }
                    ctx.restore();
                    continue;
                }

                // 3D landing skids underneath fuselage
                const skids = [
                    [proj(-4.2, -3.0, -3.4), proj(4.2, -3.0, -3.4), proj(-1.8, -2.6, -0.8), proj(1.8, -2.6, -0.8)],
                    [proj(-4.2, 3.0, -3.4), proj(4.2, 3.0, -3.4), proj(-1.8, 2.6, -0.8), proj(1.8, 2.6, -0.8)],
                ];
                ctx.strokeStyle = isDay ? '#2d3632' : '#4a5c55';
                ctx.lineWidth = 0.9;
                for (let s = 0; s < skids.length; s++) {
                    const sk = skids[s];
                    ctx.beginPath();
                    ctx.moveTo(sk[0].x, sk[0].y); ctx.lineTo(sk[1].x, sk[1].y);
                    ctx.moveTo(sk[2].x, sk[2].y); ctx.lineTo((sk[0].x + sk[1].x) * 0.5 - 1.5, (sk[0].y + sk[1].y) * 0.5);
                    ctx.moveTo(sk[3].x, sk[3].y); ctx.lineTo((sk[0].x + sk[1].x) * 0.5 + 1.5, (sk[0].y + sk[1].y) * 0.5);
                    ctx.stroke();
                }

                // 4 angled arms + upright motor pods + foreshortened spinning rotor discs, sorted back-to-front
                const armDefs = [
                    { lx: 6.8, ly: -6.4, front: true },
                    { lx: 6.8, ly: 6.4, front: true },
                    { lx: -6.8, ly: -6.4, front: false },
                    { lx: -6.8, ly: 6.4, front: false },
                ].map((a) => ({
                    ...a,
                    root: proj(a.lx * 0.25, a.ly * 0.25, 0.2),
                    podBot: proj(a.lx, a.ly, -0.4),
                    podTop: proj(a.lx, a.ly, 1.5),
                }));
                armDefs.sort((a, b) => a.podTop.depth - b.podTop.depth);

                const drawArmAndRotor = (arm) => {
                    // Angled strut arm
                    ctx.strokeStyle = isDay ? '#2e3a33' : '#6c877c';
                    ctx.lineWidth = 1.5;
                    ctx.beginPath();
                    ctx.moveTo(arm.root.x, arm.root.y);
                    ctx.lineTo(arm.podBot.x, arm.podBot.y);
                    ctx.stroke();

                    // Vertical 3D motor pod cylinder
                    ctx.strokeStyle = isDay ? '#1b2620' : '#96b8ab';
                    ctx.lineWidth = 2.2;
                    ctx.beginPath();
                    ctx.moveTo(arm.podBot.x, arm.podBot.y);
                    ctx.lineTo(arm.podTop.x, arm.podTop.y);
                    ctx.stroke();

                    // Foreshortened elliptical spinning rotor disc matching camera tilt
                    const rx = 4.0;
                    const ry = 4.0 * TILT_Y;
                    ctx.fillStyle = isDay ? 'rgba(40, 60, 52, 0.16)' : 'rgba(180, 230, 220, 0.14)';
                    ctx.strokeStyle = isDay ? 'rgba(28, 46, 38, 0.45)' : 'rgba(215, 248, 240, 0.46)';
                    ctx.lineWidth = 0.75;
                    ctx.beginPath();
                    ctx.ellipse(arm.podTop.x, arm.podTop.y, rx, ry, 0, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();

                    // Fast-spinning rotor blade glint
                    const bladeA = t * 28 + d.phase + (arm.front ? 0 : 1.4);
                    const bx = Math.cos(bladeA) * rx * 0.9;
                    const by = Math.sin(bladeA) * ry * 0.9;
                    ctx.strokeStyle = isDay ? 'rgba(255, 255, 255, 0.48)' : 'rgba(255, 255, 255, 0.55)';
                    ctx.lineWidth = 0.7;
                    ctx.beginPath();
                    ctx.moveTo(arm.podTop.x - bx, arm.podTop.y - by);
                    ctx.lineTo(arm.podTop.x + bx, arm.podTop.y + by);
                    ctx.stroke();

                    // Subtle motor-tip nav LED (warm amber rear, bright white front)
                    if (!isDay) {
                        ctx.fillStyle = arm.front ? '#ffffff' : '#ff9f4a';
                        ctx.beginPath();
                        ctx.arc(arm.podBot.x, arm.podBot.y, 0.9, 0, Math.PI * 2);
                        ctx.fill();
                    }
                };

                // Draw back 2 arms first
                drawArmAndRotor(armDefs[0]);
                drawArmAndRotor(armDefs[1]);

                // 3D Fuselage body (shaded underbelly + vertical side hull + sunlit tapered top shell)
                const botPts = [
                    proj(5.2, 0, -1.5),
                    proj(1.2, 3.0, -1.5),
                    proj(-4.6, 2.2, -1.2),
                    proj(-4.6, -2.2, -1.2),
                    proj(1.2, -3.0, -1.5),
                ];
                const topPts = [
                    proj(4.4, 0, 1.3),
                    proj(0.8, 2.5, 1.4),
                    proj(-4.0, 1.8, 1.2),
                    proj(-4.0, -1.8, 1.2),
                    proj(0.8, -2.5, 1.4),
                ];

                // Underbelly optical relay gimbal sphere
                const gim = proj(2.2, 0, -2.5);
                ctx.fillStyle = isDay ? '#1b2b2e' : '#0f1c1e';
                ctx.beginPath();
                ctx.arc(gim.x, gim.y, 1.5, 0, Math.PI * 2);
                ctx.fill();

                // Lower/side chassis shell (shaded)
                ctx.fillStyle = isDay ? '#3d4c42' : '#263832';
                ctx.beginPath();
                ctx.moveTo(botPts[0].x, botPts[0].y);
                for (let p = 1; p < botPts.length; p++) ctx.lineTo(botPts[p].x, botPts[p].y);
                ctx.closePath();
                ctx.fill();

                // Vertical side skirt connecting bottom hull to top shell
                ctx.fillStyle = isDay ? '#56695d' : '#395249';
                ctx.beginPath();
                ctx.moveTo(topPts[0].x, topPts[0].y);
                ctx.lineTo(topPts[1].x, topPts[1].y);
                ctx.lineTo(topPts[2].x, topPts[2].y);
                ctx.lineTo(botPts[2].x, botPts[2].y);
                ctx.lineTo(botPts[1].x, botPts[1].y);
                ctx.lineTo(botPts[0].x, botPts[0].y);
                ctx.closePath();
                ctx.fill();

                // Sunlit top aerodynamic canopy
                ctx.fillStyle = isDay ? '#c7bfae' : '#6c877c';
                ctx.beginPath();
                ctx.moveTo(topPts[0].x, topPts[0].y);
                for (let p = 1; p < topPts.length; p++) ctx.lineTo(topPts[p].x, topPts[p].y);
                ctx.closePath();
                ctx.fill();
                ctx.strokeStyle = isDay ? 'rgba(42, 52, 46, 0.5)' : 'rgba(210, 240, 228, 0.4)';
                ctx.lineWidth = 0.6;
                ctx.stroke();

                // Draw front 2 arms overlapping fuselage naturally
                drawArmAndRotor(armDefs[2]);
                drawArmAndRotor(armDefs[3]);

                // Top relay strobe beacon (pre-rendered sprite)
                const beacon = proj(-1.2, 0, 2.0);
                if (strobe) {
                    const br = isDay ? 6 : 12;
                    ctx.drawImage(spriteGlowWhite, beacon.x - br, beacon.y - br, br * 2, br * 2);
                }
                ctx.restore();
            }
        }

        function drawLasersAndPings(dt, isDay) {
            if (lasers.length === 0 && pings.length === 0) return;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            for (let i = lasers.length - 1; i >= 0; i--) {
                const l = lasers[i];
                l.life += dt;
                if (l.life >= l.maxLife) {
                    lasers.splice(i, 1);
                    continue;
                }
                const progress = l.life / l.maxLife;
                const alpha = Math.sin(progress * Math.PI);

                // Soft wide atmospheric halo (replaces slow shadowBlur!)
                ctx.globalAlpha = alpha * (isDay ? 0.20 : 0.24);
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = isDay ? 7.5 : 9.0;
                ctx.beginPath();
                ctx.moveTo(l.x1, l.y1);
                ctx.lineTo(l.x2, l.y2);
                ctx.stroke();

                // Mid bloom halo
                ctx.globalAlpha = alpha * (isDay ? 0.42 : 0.50);
                ctx.lineWidth = isDay ? 3.8 : 4.4;
                ctx.beginPath();
                ctx.moveTo(l.x1, l.y1);
                ctx.lineTo(l.x2, l.y2);
                ctx.stroke();

                // Pure bright white laser beam core
                ctx.globalAlpha = alpha * 0.98;
                ctx.lineWidth = isDay ? 1.8 : 2.0;
                ctx.beginPath();
                ctx.moveTo(l.x1, l.y1);
                ctx.lineTo(l.x2, l.y2);
                ctx.stroke();

                // Bright white traveling packet head flare (pre-rendered sprite!)
                const px = l.x1 + (l.x2 - l.x1) * progress;
                const py = l.y1 + (l.y2 - l.y1) * progress;
                ctx.drawImage(spriteGlowWhite, px - 6.5, py - 6.5, 13, 13);
            }

            for (let i = pings.length - 1; i >= 0; i--) {
                const p = pings[i];
                p.r += 42 * dt;
                p.alpha -= 2.4 * dt;
                if (p.alpha <= 0 || p.r >= p.maxR) {
                    pings.splice(i, 1);
                    continue;
                }
                ctx.globalAlpha = Math.max(0, p.alpha * 0.35);
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 3.5;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                ctx.stroke();

                ctx.globalAlpha = Math.max(0, p.alpha);
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.restore();
        }

        // Per-tile baked static forest & boulder layer (replaces ~1,550 tree + 120 boulder calls/frame with ~75 blits!)
        const FOREST_PAD_X = 36;
        const FOREST_PAD_TOP = 44;
        const FOREST_PAD_BOT = 24;
        const FOREST_CW = TILE_WORLD + FOREST_PAD_X * 2;
        const FOREST_CH = Math.ceil(TILE_WORLD * TILT_Y) + FOREST_PAD_TOP + FOREST_PAD_BOT;

        function getTileForestCanvas(tile, isDay, curTreeAtlas) {
            if (tile.forestCanvas) return tile.forestCanvas;
            const hasRocks = tile.props && tile.props.some((p) => p.kind === 'rock');
            if (tile.trees.length === 0 && !hasRocks) {
                tile.forestCanvas = 'empty';
                return 'empty';
            }
            const fc = document.createElement('canvas');
            fc.width = FOREST_CW;
            fc.height = FOREST_CH;
            const fCtx = fc.getContext('2d');
            const wx0 = tile.tx * TILE_WORLD;
            const wy0 = tile.ty * TILE_WORLD;

            // Draw static highland granite boulders first
            if (hasRocks) {
                for (let k = 0; k < tile.props.length; k++) {
                    const p = tile.props[k];
                    if (p.kind !== 'rock') continue;
                    const sx = (p.wx - wx0) + FOREST_PAD_X;
                    const sy = (p.wy - wy0) * TILT_Y + FOREST_PAD_TOP;
                    const r = p.r;
                    fCtx.fillStyle = isDay ? 'rgba(10, 18, 12, 0.42)' : 'rgba(0, 0, 0, 0.58)';
                    fCtx.beginPath();
                    fCtx.ellipse(sx + r * 0.72, sy + r * 0.30, r * 1.25, r * 0.62, 0.22, 0, Math.PI * 2);
                    fCtx.fill();
                    fCtx.fillStyle = isDay ? '#73726c' : '#252c2d';
                    fCtx.beginPath();
                    fCtx.moveTo(sx - r, sy + r * 0.2);
                    fCtx.lineTo(sx - r * 0.45, sy - r * 0.72);
                    fCtx.lineTo(sx + r * 0.4, sy - r * 0.62);
                    fCtx.lineTo(sx + r * 1.0, sy + r * 0.18);
                    fCtx.lineTo(sx + r * 0.2, sy + r * 0.48);
                    fCtx.closePath();
                    fCtx.fill();
                    fCtx.fillStyle = isDay ? '#a3a198' : '#3a4547';
                    fCtx.beginPath();
                    fCtx.moveTo(sx - r, sy + r * 0.2);
                    fCtx.lineTo(sx - r * 0.45, sy - r * 0.72);
                    fCtx.lineTo(sx + r * 0.22, sy - r * 0.35);
                    fCtx.lineTo(sx - r * 0.15, sy + r * 0.28);
                    fCtx.closePath();
                    fCtx.fill();
                }
            }

            // Trees are already sorted by wy in buildTile — bake them in exact 2.5D depth order!
            for (let k = 0; k < tile.trees.length; k++) {
                const tr = tile.trees[k];
                const sx = (tr.wx - wx0) + FOREST_PAD_X;
                const sy = (tr.wy - wy0) * TILT_Y + FOREST_PAD_TOP;
                fCtx.drawImage(
                    curTreeAtlas[tr.kind][tr.variant],
                    sx - tr.sprOx,
                    sy - tr.sprOy,
                    tr.sprW,
                    tr.sprH
                );
            }
            tile.forestCanvas = fc;
            return fc;
        }

        // Per-settlement baked static architecture layer (plazas, roads, lantern posts, shadows, buildings & window glows!)
        // Replaces ~266 building draws + ~532 shadows + ~400 night glows/frame with ~28 GPU blits!
        function getSettlementStaticCanvas(s, isDay) {
            if (s.staticCanvas) return s.staticCanvas;
            const halfW = s.type === 'city' ? 124 : s.type === 'village' ? 80 : 54;
            const halfH = s.type === 'city' ? 98 : s.type === 'village' ? 66 : 48;
            const sc = document.createElement('canvas');
            sc.width = halfW * 2;
            sc.height = halfH * 2;
            const sCtx = sc.getContext('2d');
            const sx = halfW;
            const sy = halfH;

            // Foreshortened elliptical packed-earth clearing / cobblestone city square
            const rx = s.type === 'city' ? 74 : s.type === 'village' ? 42 : s.type === 'camp' ? 24 : 18;
            sCtx.fillStyle = s.type === 'city'
                ? (isDay ? 'rgba(168, 152, 122, 0.54)' : 'rgba(32, 34, 28, 0.66)')
                : (isDay ? 'rgba(166, 148, 114, 0.38)' : 'rgba(26, 30, 24, 0.48)');
            sCtx.beginPath();
            sCtx.ellipse(sx, sy, rx, rx * TILT_Y, 0, 0, Math.PI * 2);
            sCtx.fill();

            if (s.type === 'city') {
                sCtx.fillStyle = isDay ? 'rgba(154, 146, 130, 0.62)' : 'rgba(46, 48, 42, 0.65)';
                sCtx.beginPath();
                sCtx.ellipse(sx, sy, 20, 20 * TILT_Y, 0, 0, Math.PI * 2);
                sCtx.fill();

                sCtx.strokeStyle = isDay ? 'rgba(132, 114, 86, 0.62)' : 'rgba(72, 68, 54, 0.58)';
                sCtx.lineWidth = 3.2;
                sCtx.beginPath();
                sCtx.ellipse(sx, sy, 36, 36 * TILT_Y, 0, 0, Math.PI * 2);
                sCtx.stroke();
                sCtx.lineWidth = 2.4;
                sCtx.beginPath();
                sCtx.ellipse(sx, sy, 60, 60 * TILT_Y, 0, 0, Math.PI * 2);
                sCtx.stroke();

                sCtx.lineWidth = 2.2;
                sCtx.beginPath();
                for (let r = 0; r < 6; r++) {
                    const a = (r / 6) * Math.PI * 2;
                    sCtx.moveTo(sx, sy);
                    sCtx.lineTo(sx + Math.cos(a) * 66, sy + Math.sin(a) * 66 * TILT_Y);
                }
                sCtx.stroke();

                if (s.streetLights) {
                    for (let l = 0; l < s.streetLights.length; l++) {
                        const sl = s.streetLights[l];
                        const lx = sx + sl.ox;
                        const ly = sy + sl.oy * TILT_Y;
                        if (!isDay) {
                            sCtx.save();
                            sCtx.globalCompositeOperation = 'lighter';
                            sCtx.globalAlpha = 0.42;
                            sCtx.drawImage(spriteGlowAmber, lx - 14, ly - 14 * TILT_Y, 28, 28 * TILT_Y);
                            sCtx.restore();
                        }
                        sCtx.strokeStyle = isDay ? '#3d362e' : '#2a2622';
                        sCtx.lineWidth = 0.85;
                        sCtx.beginPath();
                        sCtx.moveTo(lx, ly);
                        sCtx.lineTo(lx, ly - 5.8);
                        sCtx.stroke();
                        if (!isDay) {
                            sCtx.save();
                            sCtx.globalCompositeOperation = 'lighter';
                            sCtx.globalAlpha = 0.88;
                            sCtx.drawImage(spriteGlowAmber, lx - 7.5, ly - 5.8 - 7.5, 15, 15);
                            sCtx.fillStyle = '#fff9df';
                            sCtx.beginPath();
                            sCtx.arc(lx, ly - 5.8, 1.0, 0, Math.PI * 2);
                            sCtx.fill();
                            sCtx.restore();
                        }
                    }
                }
            } else if (s.type === 'village') {
                sCtx.strokeStyle = isDay ? 'rgba(138, 118, 86, 0.44)' : 'rgba(54, 50, 40, 0.42)';
                sCtx.lineWidth = 1.8;
                sCtx.beginPath();
                for (let b = 0; b < s.buildings.length; b++) {
                    const bld = s.buildings[b];
                    sCtx.moveTo(sx, sy);
                    sCtx.lineTo(sx + bld.ox, sy + bld.oy * TILT_Y + 2);
                }
                sCtx.stroke();
            }

            for (let b = 0; b < s.buildings.length; b++) {
                const bld = s.buildings[b];
                drawBuilding3D(sx + bld.ox, sy + bld.oy * TILT_Y, bld, isDay, sCtx);
            }

            // Physically-fitted inverse-square Night hearthlight ambient bounce across city & village plazas
            if (!isDay && (s.type === 'city' || s.type === 'village')) {
                const glowR = rx * 1.45;
                sCtx.save();
                sCtx.globalCompositeOperation = 'lighter';
                sCtx.globalAlpha = s.type === 'city' ? 0.30 : 0.20;
                sCtx.drawImage(spriteGlowAmber, sx - glowR, sy - glowR * TILT_Y, glowR * 2, glowR * 2 * TILT_Y);
                sCtx.restore();
            }

            s.staticHalfW = halfW;
            s.staticHalfH = halfH;
            s.staticCanvas = sc;
            return sc;
        }

        let lastTs = performance.now();
        let laserCooldown = 0.2;
        const visibleTilesBuf = [];
        const renderablesBuf = [];
        const renderablesPool = [];
        const visibleSettlementsBuf = [];

        function frame(now) {
            const dt = Math.min((now - lastTs) / 1000, 0.05);
            lastTs = now;
            const t = now / 1000;
            const isDay = isDayMode();

            const modeAttr = isDay ? 'day' : 'night';
            if (modeAttr !== currentThemeMode) {
                currentThemeMode = modeAttr;
                tileCache.clear();
                cableTopologySig = '';
                waterDirty = true;
                cloudSimDirty = true;
                rebuildAtmosphereCache(isDay);
            } else if (atmoTheme !== modeAttr) {
                rebuildAtmosphereCache(isDay);
            }

            if (!reducedMotion) {
                camX += CAM_VX * dt;
                camY += CAM_VY * dt;
            }

            // Compute visible 2D tile bounds (tight viewport bounds on initial startup frame for instant load!)
            const isStartup = tileCache.size < 8;
            const padX = isStartup ? 0 : 1;
            const padYTop = isStartup ? 0 : 1;
            const padYBot = isStartup ? 1 : 2;
            const minTx = Math.floor(camX / TILE_WORLD) - padX;
            const maxTx = Math.floor((camX + width) / TILE_WORLD) + padX;
            const minTy = Math.floor(camY / TILE_WORLD) - padYTop;
            const maxTy = Math.floor((camY + height / TILT_Y) / TILE_WORLD) + padYBot;

            // Prune off-screen cached tiles to keep memory tiny
            for (const [key, tile] of tileCache.entries()) {
                if (tile.tx < minTx - 2 || tile.tx > maxTx + 2 || tile.ty < minTy - 2 || tile.ty > maxTy + 2) {
                    tileCache.delete(key);
                }
            }

            // Clear base backdrop color in case a tile is lazily generating
            ctx.fillStyle = isDay ? '#567052' : '#0b1812';
            ctx.fillRect(0, 0, width, height);

            // Render visible terrain tiles (instant viewport fill on Frame 1; 1 new tile or 3 PBR upgrades/frame!)
            visibleTilesBuf.length = 0;
            const tileScreenH = Math.ceil(TILE_WORLD * TILT_Y) + 1;
            let builtThisFrame = 0;
            let upgradedThisFrame = 0;
            let hasAnyWater = false;
            const maxBuild = isStartup ? 120 : 1;
            // Progressive zero-stutter PBR upgrade (fast 10 tiles/frame if ground atlas arrives after 60ms!)
            const maxPbrUpgrade = 10;
            for (let ty = minTy; ty <= maxTy; ty++) {
                for (let tx = minTx; tx <= maxTx; tx++) {
                    const key = tx + ',' + ty;
                    let tile = tileCache.get(key);
                    if (!tile && builtThisFrame < maxBuild) {
                        tile = buildTile(tx, ty, isDay);
                        tileCache.set(key, tile);
                        builtThisFrame++;
                    } else if (tile && tile.needsPbr && upgradedThisFrame < maxPbrUpgrade) {
                        const fresh = buildTile(tx, ty, isDay);
                        tile.canvas = fresh.canvas;
                        tile.waterDepth = fresh.waterDepth;
                        tile.hasWater = fresh.hasWater;
                        tile.needsPbr = false;
                        upgradedThisFrame++;
                    }
                    if (tile) {
                        const dx = Math.floor(tx * TILE_WORLD - camX);
                        const dy = Math.floor((ty * TILE_WORLD - camY) * TILT_Y);
                        ctx.drawImage(tile.canvas, dx, dy, TILE_WORLD + 1, tileScreenH);
                        visibleTilesBuf.push(tile);
                        if (tile.hasWater) hasAnyWater = true;
                    }
                }
            }

            // Step live dynamic volumetric cloud physics (~12 Hz sim + 60 FPS reprojection!)
            // Runs before water so lakes & rivers mirror the live morphing clouds overhead.
            stepCloudPhysics(t, isDay);

            // Physically-based isometric water simulation (20 Hz sim + 60 FPS camera-locked reprojection!)
            drawWaterPhysics(t, isDay, hasAnyWater);

            // Draw slow-moving 3D water boats before elevated land trees/buildings
            drawBoats(dt, t, isDay);

            // Collect visible settlements (for cables & sorting) and animated shoreline reeds
            renderablesBuf.length = 0;
            visibleSettlementsBuf.length = 0;
            let poolIdx = 0;
            for (let i = 0; i < visibleTilesBuf.length; i++) {
                const tile = visibleTilesBuf[i];
                if (tile.props) {
                    for (let k = 0; k < tile.props.length; k++) {
                        const p = tile.props[k];
                        if (p.kind !== 'reeds') continue;
                        const sx = p.wx - camX;
                        if (sx < -20 || sx > width + 20) continue;
                        const sy = (p.wy - camY) * TILT_Y;
                        if (sy < -20 || sy > height + 20) continue;
                        drawNaturalProp(sx, sy, p, t, isDay);
                    }
                }
                for (let k = 0; k < tile.settlements.length; k++) {
                    const s = tile.settlements[k];
                    visibleSettlementsBuf.push(s);
                    const sx = s.wx - camX;
                    if (sx < -130 || sx > width + 130) continue;
                    const sy = (s.wy - camY) * TILT_Y;
                    if (sy < -130 || sy > height + 130) continue;
                    let slot = renderablesPool[poolIdx];
                    if (!slot) {
                        slot = { wy: 0, sx: 0, sy: 0, data: null };
                        renderablesPool[poolIdx] = slot;
                    }
                    slot.wy = s.wy;
                    slot.sx = sx;
                    slot.sy = sy;
                    slot.data = s;
                    renderablesBuf.push(slot);
                    poolIdx++;
                }
            }

            // Draw white randomly-flashing inter-settlement data cables (cached topology graph!)
            drawVillageCables(visibleSettlementsBuf, dt, t, isDay);

            // Blit pre-baked per-tile static forest & granite boulder layers in exact back-to-front row order!
            // Replaces ~1,550 individual tree blits + 1,700-item sort with ~75 fast GPU drawImage calls!
            const curTreeAtlas = ensureTreeSprites(isDay);
            for (let i = 0; i < visibleTilesBuf.length; i++) {
                const tile = visibleTilesBuf[i];
                const fc = getTileForestCanvas(tile, isDay, curTreeAtlas);
                if (fc && fc !== 'empty') {
                    const dx = Math.floor(tile.tx * TILE_WORLD - camX) - FOREST_PAD_X;
                    const dy = Math.floor((tile.ty * TILE_WORLD - camY) * TILT_Y) - FOREST_PAD_TOP;
                    if (dx < width && dx + FOREST_CW > 0 && dy < height && dy + FOREST_CH > 0) {
                        ctx.drawImage(fc, dx, dy);
                    }
                }
            }

            // Sort only the ~25-35 visible settlements back-to-front & blit their cached static architecture + live animations!
            renderablesBuf.sort((a, b) => a.wy - b.wy);
            for (let i = 0; i < renderablesBuf.length; i++) {
                const item = renderablesBuf[i];
                const sx = item.sx;
                const sy = item.sy;
                const s = item.data;

                if (atlasReady) {
                    const sc = getSettlementStaticCanvas(s, isDay);
                    ctx.drawImage(sc, Math.floor(sx - s.staticHalfW), Math.floor(sy - s.staticHalfH));
                } else {
                    const rx = s.type === 'city' ? 74 : s.type === 'village' ? 42 : s.type === 'camp' ? 24 : 18;
                    ctx.fillStyle = s.type === 'city'
                        ? (isDay ? 'rgba(168, 152, 122, 0.54)' : 'rgba(32, 34, 28, 0.66)')
                        : (isDay ? 'rgba(166, 148, 114, 0.38)' : 'rgba(26, 30, 24, 0.48)');
                    ctx.beginPath();
                    ctx.ellipse(sx, sy, rx, rx * TILT_Y, 0, 0, Math.PI * 2);
                    ctx.fill();
                    for (let b = 0; b < s.buildings.length; b++) {
                        const bld = s.buildings[b];
                        drawBuilding3D(sx + bld.ox, sy + bld.oy * TILT_Y, bld, isDay);
                    }
                }

                // Live animated central hearth campfire + subtle drifting smoke trail
                const fireX = s.type === 'cabin' ? sx + 4.5 : (s.type === 'city' ? sx - 9 : sx);
                const fireY = s.type === 'cabin' ? sy - 14 : (s.type === 'city' ? sy + 4 : sy + 1);
                if (s.type !== 'cabin') {
                    drawCampfire(
                        fireX,
                        fireY,
                        t,
                        s.seed,
                        isDay,
                        s.type === 'city' ? 1.35 : s.type === 'village' ? 1.2 : 0.95
                    );
                }
                drawSubtleSmokeTrail(
                    fireX,
                    fireY,
                    t,
                    s.seed,
                    isDay,
                    s.type === 'city' ? 1.25 : s.type === 'village' ? 1.15 : 0.9
                );

                // Subtle drifting ambient smoke wisps rising in 3D altitude
                s.smokeTimer -= dt;
                if (s.smokeTimer <= 0) {
                    s.smokeTimer = 0.65 + Math.random() * 0.65;
                    smokePuffs.push({
                        wx: s.wx + (s.type === 'cabin' ? 4.5 : (s.type === 'city' ? -9 : 0)) + (Math.random() - 0.5) * 2,
                        wy: s.wy + (s.type === 'city' ? 6 : 0),
                        alt: s.type === 'cabin' ? 14 : 3,
                        r: 2.0,
                        alpha: isDay ? 0.17 : 0.11,
                        vx: 9 + Math.random() * 4,
                        vy: -5 - Math.random() * 3,
                        vz: 14 + Math.random() * 5,
                    });
                }

                // Live waving flag(s) on camps, villages, and cities
                if (s.type === 'camp' || s.type === 'village') {
                    drawFlag(sx + (s.type === 'village' ? 14 : 8), sy - 3, s.flagColor, t, s.seed, isDay);
                } else if (s.type === 'city') {
                    drawFlag(sx - 18, sy - 5, s.flagColor, t, s.seed, isDay);
                    drawFlag(sx + 20, sy + 3, '#4ef2a1', t, s.seed + 3.1, isDay);
                }
            }

            // Drifting cloud shadows across terrain, lakes, forests & settlements
            drawCloudShadows(t, isDay);

            // Subtle rising smoke puffs + soaring birds + overhead drones
            drawSmokePuffs(dt, isDay);
            drawBirds(dt, t, isDay);
            drawDrones(dt, t, isDay);

            // Livelier bright-white optical mesh lasers & multi-hop relays (0.35s - 0.95s between pulses)
            laserCooldown -= dt;
            if (laserCooldown <= 0) {
                laserCooldown = 0.35 + Math.random() * 0.60;
                spawnCommunicationLaser(visibleSettlementsBuf, isDay);
            }
            drawLasersAndPings(dt, isDay);

            // High-altitude parallax volumetric cloud overlay + cached atmosphere
            drawCloudOverlay(t, isDay);
            ctx.drawImage(atmoCanvas, 0, 0, width, height);

            if (!reducedMotion) {
                requestAnimationFrame(frame);
            }
        }

        window.addEventListener('resize', resize);
        window.addEventListener('hearth-theme-change', () => {
            currentThemeMode = isDayMode() ? 'day' : 'night';
            tileCache.clear();
            cableTopologySig = '';
            waterDirty = true;
            cloudSimDirty = true;
            if (groundReady && typeof startLoop === 'function') startLoop();
            if (reducedMotion) frame(performance.now());
        });

        let loopStarted = false;
        function startLoop() {
            if (loopStarted) return;
            loopStarted = true;
            requestAnimationFrame(frame);
        }

        resize();
        // Give local 28 KB ground/sprite WebPs a brief 60ms head-start so Frame 1 renders full PBR on the first paint (zero double-build!)
        if (typeof Image !== 'undefined' && typeof setTimeout !== 'undefined') {
            setTimeout(startLoop, 60);
        } else {
            startLoop();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initFlyover);
    } else {
        initFlyover();
    }
})();
