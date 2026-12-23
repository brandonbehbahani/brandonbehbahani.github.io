/* ==========================================================================
   HEARTH — ZERO-DEPENDENCY WEBGL2 HD-2D 3D PERSPECTIVE WILDERNESS ENGINE
   - High-altitude zoomed-out 3D perspective camera (ALT 735, TILT 35°, no horizon)
   - Infinite GPU 3-tier Geometry Clipmap PBR terrain (hearth_ground.webp)
   - True 3D depth-buffered water with caustics, Fresnel & GGX specular glints
   - Downward-looking translucent 3D volumetric clouds + matched terrain shadows
   - Instanced Y-axis 2D diorama billboards (hearth_atlas.webp) in 1 GPU draw call
   - True 3D sagging mesh cables & glowing white optical communication lasers
   - GPU FBO Post-Processing: Tilt-Shift DoF, Bloom, ACES & Curved-Glass CRT
   - Automatically falls back to Canvas 2D (flyover.js) if WebGL2 is unavailable
   100% local vanilla JS + GLSL ES 3.00, zero external CDNs, CSP-strict.
   ========================================================================== */
(function () {
    'use strict';

    const canvas = document.getElementById('hearth-flyover') || document.getElementById('hearth-gl');
    if (!canvas) return;

    const gl = canvas.getContext('webgl2', {
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
        desynchronized: true,
    });
    if (!gl) {
        // Dynamically lazy-load Canvas 2D fallback ONLY when WebGL2 is unavailable (saves 253 KB on WebGL2 devices!)
        if (!window.__HEARTH_FALLBACK_LOADING__) {
            window.__HEARTH_FALLBACK_LOADING__ = true;
            const s = document.createElement('script');
            s.src = './assets/flyover.min.js';
            s.defer = true;
            document.head.appendChild(s);
        }
        return;
    }

    // Automatic mobile / low-power GPU tiering (keeps every visual effect intact while locking smooth FPS on phones!)
    const isMobile = /Android|iPhone|iPad|iPod|Mobi/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || '')
        || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 && Math.min(window.innerWidth, window.innerHeight) < 920);
    const PERF = {
        isMobile,
        maxDpr: isMobile ? 1.0 : 1.25,
        maxPixels: isMobile ? 960 * 600 : 1920 * 1200,
        terrainRes: isMobile ? 768 : 1024,
        cloudScale: isMobile ? 0.44 : 0.56,
        cloudSteps: isMobile ? 16 : 22,
        maxPtLights: isMobile ? 14 : 24,
        treeAttempts: isMobile ? 104 : 148,
        maxChunksPerFrame: isMobile ? 3 : 6,
        initialChunksBudget: isMobile ? 32 : 52,
    };

    // Signal to flyover.js & style.css that GPU WebGL2 HD-2D is active
    window.__HEARTH_GL_ACTIVE__ = true;
    if (document.body) document.body.classList.add('gl-active');

    function readThemeIsDay() {
        return (document.body && document.body.getAttribute('data-theme')) === 'day';
    }
    function readGlitchScale() {
        const g = (document.body && document.body.getAttribute('data-glitch')) || 'corrupted';
        if (g === 'calm') return 0.55;
        if (g === 'balanced') return 0.78;
        return 1.0;
    }

    const state = {
        isDay: readThemeIsDay(),
        dofEnabled: true,
        tiltDeg: 35,
        altitude: 950,
        paused: false,
    };
    window.__HEARTH_GL_STATE__ = state;

    // ----------------------------------------------------------------------
    // 1. DETERMINISTIC SHARED WORLD MATH (100% IDENTICAL TO GLSL HEIGHTFIELD)
    // ----------------------------------------------------------------------
    function fract(x) { return x - Math.floor(x); }
    function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
    function smoothstep(t) { return t * t * (3 - 2 * t); }
    function lerp(a, b, t) { return a + (b - a) * t; }

    function hash2(ix, iz) {
        const p3x = fract(ix * 0.1031);
        const p3y = fract(iz * 0.1031);
        const p3z = p3x;
        const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
        const a = p3x + d, b = p3y + d, c = p3z + d;
        return fract((a + b) * c);
    }

    function vnoise(x, z) {
        const ix = Math.floor(x), iz = Math.floor(z);
        const fx = x - ix, fz = z - iz;
        const ux = fx * fx * (3 - 2 * fx);
        const uz = fz * fz * (3 - 2 * fz);
        const a = hash2(ix, iz);
        const b = hash2(ix + 1, iz);
        const c = hash2(ix, iz + 1);
        const d = hash2(ix + 1, iz + 1);
        return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
    }

    function fbm3(x, z) {
        let v = 0, amp = 0.5, px = x, pz = z;
        for (let i = 0; i < 3; i++) {
            v += amp * vnoise(px, pz);
            const nx = (0.8 * px + 0.6 * pz) * 2.02;
            const nz = (-0.6 * px + 0.8 * pz) * 2.02;
            px = nx; pz = nz;
            amp *= 0.5;
        }
        return v / 0.875;
    }

    function fbm2(x, z) {
        const nx = (0.8 * x + 0.6 * z) * 2.02;
        const nz = (-0.6 * x + 0.8 * z) * 2.02;
        return (0.5 * vnoise(x, z) + 0.25 * vnoise(nx, nz)) / 0.75;
    }

    // 4-octave rotated ridged multifractal for razor-sharp alpine arêtes & branching dendritic spurs
    function ridged4(x, z) {
        let sum = 0.0, amp = 0.52, weight = 1.0, px = x, pz = z;
        for (let i = 0; i < 4; i++) {
            let n = 1.0 - Math.abs(vnoise(px, pz) * 2.0 - 1.0);
            n = n * n * weight;
            weight = clamp(n * 1.95, 0.16, 1.0);
            sum += n * amp;
            const nx = (0.8 * px + 0.6 * pz) * 2.10 + 1.7;
            const nz = (-0.6 * px + 0.8 * pz) * 2.10 - 2.3;
            px = nx; pz = nz;
            amp *= 0.48;
        }
        return sum;
    }

    function sampleTerrainJS(wx, wz) {
        const sx = wx * 0.00142;
        const sz = wz * 0.00142;
        // Tectonic domain warp bends mountain ranges, valleys & lakes organically
        const warpX = (fbm2(sx * 0.52 + 3.7, sz * 0.52 - 9.4) - 0.5) * 0.72;
        const warpZ = (fbm2(sx * 0.52 - 11.2, sz * 0.52 + 6.8) - 0.5) * 0.72;
        const px = sx + warpX;
        const pz = sz + warpZ;

        const baseElev = fbm3(px + 14.2, pz + 7.6);
        const moist = fbm2(sx * 0.78 + 87.5, sz * 0.78 - 31.2);

        // Glacial kettle lakes & branching coves nestled in lowland valleys (Denali-style)
        const basinN = fbm2(px * 1.48 - 22.4, pz * 1.48 + 31.6);
        const kettle = basinN < 0.34 ? smoothstep((0.34 - basinN) / 0.34) : 0.0;
        const lowMask = 1.0 - smoothstep(clamp((baseElev - 0.38) / 0.18, 0.0, 1.0));
        let elev = clamp(baseElev - kettle * 0.22 * lowMask, 0.0, 1.0);

        // Winding alluvial river with fractal bank variation flowing through a wide U-shaped valley floor
        const rwX = (fbm2(sx * 0.64 - 19.3, sz * 0.64 + 41.7) - 0.5) * 0.46;
        const rwZ = (fbm2(sx * 0.64 + 27.1, sz * 0.64 - 14.5) - 0.5) * 0.46;
        const rRaw = Math.abs(fbm2(sx * 0.76 + rwX - 42.1, sz * 0.76 + rwZ + 19.8) - 0.5);
        const valley = rRaw < 0.145 ? smoothstep((0.145 - rRaw) / 0.145) : 0.0;
        const river = rRaw < 0.043 ? smoothstep((0.043 - rRaw) / 0.043) : 0.0;

        // Broad U-shaped floodplain gently lowers mountains into habitable meadows around rivers
        let h = lerp(elev, Math.min(elev, 0.415), valley * 0.76);
        h = clamp(h - river * 0.24, 0.0, 1.0);

        // Multi-scale domain-warped angular fractal coastline (craggy headlands, V-coves, peninsulas & skerries!)
        const coastZone = 1.0 - smoothstep(clamp(Math.abs(h - 0.365) / 0.16, 0.0, 1.0));
        const cwX = (fbm2(px * 3.6 + 11.4, pz * 3.6 - 7.2) - 0.5) * 0.42;
        const cwZ = (fbm2(px * 3.6 - 5.8, pz * 3.6 + 13.6) - 0.5) * 0.42;
        const cpx = px + cwX, cpz = pz + cwZ;
        const cMacro = (fbm2(cpx * 4.4 + 4.7, cpz * 4.4 - 9.1) - 0.5) * 0.105;
        const cRidge1 = (0.5 - Math.abs(vnoise(cpx * 10.8 - 11.2, cpz * 10.8 + 5.4) - 0.5)) * 2.0 - 0.5;
        const cMeso = cRidge1 * 0.068;
        const cRidge2 = (0.5 - Math.abs(vnoise(cpx * 22.0 - cpz * 16.0 + 6.3, cpx * 16.0 + cpz * 22.0 - 14.8) - 0.5)) * 2.0 - 0.5;
        const cMicro = cRidge2 * 0.036;
        const coastDetail = (cMacro + cMeso + cMicro) * (0.35 + 0.65 * coastZone) * (1.0 - river * 0.30);
        h = Math.max(0.0, h + coastDetail);

        // Sharp Glacier-NP style 4-octave ridged alpine arêtes & branching spurs above foothills
        if (h > 0.455) {
            const mMask = smoothstep(clamp((h - 0.455) / 0.20, 0.0, 1.0)) * (1.0 - valley * 0.78);
            const ridges = ridged4(px * 2.45 + 5.1, pz * 2.45 - 8.3);
            const spur = (1.0 - Math.abs(vnoise(px * 6.8 - 13.2, pz * 6.8 + 19.1) * 2.0 - 1.0)) * 0.045;
            h = Math.max(0.0, h + (ridges * 0.275 + spur - 0.052) * mMask);
            if (h > 0.88) h = 0.88 + (1.0 - Math.exp(-(h - 0.88) * 3.0)) * 0.26;
        }

        let y;
        if (h < 0.365) {
            const wd = (0.365 - h) / 0.365;
            y = -30.0 * Math.pow(wd, 1.25);
        } else {
            const lh = (h - 0.365) / 0.635;
            y = lh * 42.0 + Math.pow(lh, 2.20) * 182.0;
        }
        return { y, h01: h, moist, river };
    }

    function terrainYJS(wx, wz) {
        return sampleTerrainJS(wx, wz).y;
    }

    // ----------------------------------------------------------------------
    // 2. TINY ZERO-DEPENDENCY 4x4 MATRIX MATH
    // ----------------------------------------------------------------------
    function mat4Perspective(fovRad, aspect, near, far) {
        const f = 1.0 / Math.tan(fovRad * 0.5);
        const nf = 1.0 / (near - far);
        const out = new Float32Array(16);
        out[0] = f / aspect;
        out[5] = f;
        out[10] = (far + near) * nf;
        out[11] = -1.0;
        out[14] = (2.0 * far * near) * nf;
        return out;
    }

    function mat4LookAt(ex, ey, ez, tx, ty, tz, ux, uy, uz) {
        let zx = ex - tx, zy = ey - ty, zz = ez - tz;
        let len = Math.hypot(zx, zy, zz) || 1;
        zx /= len; zy /= len; zz /= len;
        let xx = uy * zz - uz * zy;
        let xy = uz * zx - ux * zz;
        let xz = ux * zy - uy * zx;
        len = Math.hypot(xx, xy, xz) || 1;
        xx /= len; xy /= len; xz /= len;
        const yx = zy * xz - zz * xy;
        const yy = zz * xx - zx * xz;
        const yz = zx * xy - zy * xx;
        const out = new Float32Array(16);
        out[0] = xx; out[4] = xy; out[8] = xz;  out[12] = -(xx * ex + xy * ey + xz * ez);
        out[1] = yx; out[5] = yy; out[9] = yz;  out[13] = -(yx * ex + yy * ey + yz * ez);
        out[2] = zx; out[6] = zy; out[10] = zz; out[14] = -(zx * ex + zy * ey + zz * ez);
        out[3] = 0;  out[7] = 0;  out[11] = 0;  out[15] = 1;
        return { mat: out, right: [xx, xy, xz], up: [yx, yy, yz], fwd: [-zx, -zy, -zz] };
    }

    function mat4Mul(a, b) {
        const out = new Float32Array(16);
        for (let c = 0; c < 4; c++) {
            const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
            out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
            out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
            out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
            out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
        }
        return out;
    }

    function mat4Invert(m) {
        const inv = new Float32Array(16);
        inv[0] = m[5]*m[10]*m[15] - m[5]*m[11]*m[14] - m[9]*m[6]*m[15] + m[9]*m[7]*m[14] + m[13]*m[6]*m[11] - m[13]*m[7]*m[10];
        inv[4] = -m[4]*m[10]*m[15] + m[4]*m[11]*m[14] + m[8]*m[6]*m[15] - m[8]*m[7]*m[14] - m[12]*m[6]*m[11] + m[12]*m[7]*m[10];
        inv[8] = m[4]*m[9]*m[15] - m[4]*m[11]*m[13] - m[8]*m[5]*m[15] + m[8]*m[7]*m[13] + m[12]*m[5]*m[11] - m[12]*m[7]*m[9];
        inv[12] = -m[4]*m[9]*m[14] + m[4]*m[10]*m[13] + m[8]*m[5]*m[14] - m[8]*m[6]*m[13] - m[12]*m[5]*m[10] + m[12]*m[6]*m[9];
        inv[1] = -m[1]*m[10]*m[15] + m[1]*m[11]*m[14] + m[9]*m[2]*m[15] - m[9]*m[3]*m[14] - m[13]*m[2]*m[11] + m[13]*m[3]*m[10];
        inv[5] = m[0]*m[10]*m[15] - m[0]*m[11]*m[14] - m[8]*m[2]*m[15] + m[8]*m[3]*m[14] + m[12]*m[2]*m[11] - m[12]*m[3]*m[10];
        inv[9] = -m[0]*m[9]*m[15] + m[0]*m[11]*m[13] + m[8]*m[1]*m[15] - m[8]*m[3]*m[13] - m[12]*m[1]*m[11] + m[12]*m[3]*m[9];
        inv[13] = m[0]*m[9]*m[14] - m[0]*m[10]*m[13] - m[8]*m[1]*m[14] + m[8]*m[2]*m[13] + m[12]*m[1]*m[10] - m[12]*m[2]*m[9];
        inv[2] = m[1]*m[6]*m[15] - m[1]*m[7]*m[14] - m[5]*m[2]*m[15] + m[5]*m[3]*m[14] + m[13]*m[2]*m[7] - m[13]*m[3]*m[6];
        inv[6] = -m[0]*m[6]*m[15] + m[0]*m[7]*m[14] + m[4]*m[2]*m[15] - m[4]*m[3]*m[14] - m[12]*m[2]*m[7] + m[12]*m[3]*m[6];
        inv[10] = m[0]*m[5]*m[15] - m[0]*m[7]*m[13] - m[4]*m[1]*m[15] + m[4]*m[3]*m[13] + m[12]*m[1]*m[7] - m[12]*m[3]*m[5];
        inv[14] = -m[0]*m[5]*m[14] + m[0]*m[6]*m[13] + m[4]*m[1]*m[14] - m[4]*m[2]*m[13] - m[12]*m[1]*m[6] + m[12]*m[2]*m[5];
        inv[3] = -m[1]*m[6]*m[11] + m[1]*m[7]*m[10] + m[5]*m[2]*m[11] - m[5]*m[3]*m[10] - m[9]*m[2]*m[7] + m[9]*m[3]*m[6];
        inv[7] = m[0]*m[6]*m[11] - m[0]*m[7]*m[10] - m[4]*m[2]*m[11] + m[4]*m[3]*m[10] + m[8]*m[2]*m[7] - m[8]*m[3]*m[6];
        inv[11] = -m[0]*m[5]*m[11] + m[0]*m[7]*m[9] + m[4]*m[1]*m[11] - m[4]*m[3]*m[9] - m[8]*m[1]*m[7] + m[8]*m[3]*m[5];
        inv[15] = m[0]*m[5]*m[10] - m[0]*m[6]*m[9] - m[4]*m[1]*m[10] + m[4]*m[2]*m[9] + m[8]*m[1]*m[6] - m[8]*m[2]*m[5];
        let det = m[0]*inv[0] + m[1]*inv[4] + m[2]*inv[8] + m[3]*inv[12];
        if (!det) return inv;
        det = 1.0 / det;
        for (let i = 0; i < 16; i++) inv[i] *= det;
        return inv;
    }

    // ----------------------------------------------------------------------
    // 3. SHARED GLSL CHUNKS (HEIGHTFIELD, SKY/ATMOS, 3D CLOUDS, AERIAL FOG)
    // ----------------------------------------------------------------------
    const GLSL_COMMON = `#version 300 es
precision highp float;

float hash2(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = p - i;
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash2(i);
    float b = hash2(i + vec2(1.0, 0.0));
    float c = hash2(i + vec2(0.0, 1.0));
    float d = hash2(i + vec2(1.0, 1.0));
    return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
}

float fbm3(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
        v += amp * vnoise(p);
        p = vec2(0.8 * p.x + 0.6 * p.y, -0.6 * p.x + 0.8 * p.y) * 2.02;
        amp *= 0.5;
    }
    return v / 0.875;
}

float fbm2(vec2 p) {
    vec2 p2 = vec2(0.8 * p.x + 0.6 * p.y, -0.6 * p.x + 0.8 * p.y) * 2.02;
    return (0.50 * vnoise(p) + 0.25 * vnoise(p2)) / 0.75;
}

// Shared ultra-fast GPU-cached terrain, shadow & cloud-weather lookups (replaces ~360 procedural vnoise/px with 1-2 taps!)
uniform sampler2D u_terrainMap;
uniform sampler2D u_terrainShade;
uniform sampler2D u_cloudWeatherMap;
uniform vec4 u_tMapBounds; // xy = originXZ, z = 1.0 / TMAP_SPAN, w = packed8Flag

vec2 worldToMapUV(vec2 wp) {
    return clamp((wp - u_tMapBounds.xy) * u_tMapBounds.z, vec2(0.002), vec2(0.998));
}

vec4 sampleTerrain(vec2 wp) {
    vec4 t = texture(u_terrainMap, worldToMapUV(wp));
    if (u_tMapBounds.w > 0.5) {
        t.x = t.x * 260.0 - 32.0;
        t.y = t.y * 1.15;
    }
    return t;
}

vec4 sampleTerrainShade(vec2 wp) {
    return texture(u_terrainShade, worldToMapUV(wp));
}

vec2 sampleCloudWeather(vec2 xz, float t) {
    return texture(u_cloudWeatherMap, worldToMapUV(xz)).rg;
}

float sampleCloudDensity3D(vec3 p, float t) {
    return texture(u_cloudWeatherMap, worldToMapUV(p.xz)).a;
}

float sampleCloudShadow(vec3 wp, vec3 sunDir, float t) {
    float distToMid = (212.0 - wp.y) / max(sunDir.y, 0.32);
    if (distToMid < 0.0) return 1.0;
    vec2 hitXZ = wp.xz + sunDir.xz * distToMid;
    return texture(u_cloudWeatherMap, worldToMapUV(hitXZ)).b;
}

// Physical Rayleigh + Mie sky color (for water reflections & distant horizon)
vec3 evalSky(vec3 rd, vec3 sunDir, float isDay, float t) {
    float up = clamp(rd.y, 0.0, 1.0);
    float sunCos = max(dot(rd, sunDir), 0.0);
    if (isDay > 0.5) {
        vec3 zenith = vec3(0.11, 0.28, 0.62);
        vec3 midSky = vec3(0.32, 0.54, 0.78);
        vec3 horizon = vec3(0.86, 0.80, 0.68);
        vec3 col = mix(horizon, midSky, pow(max(up, 1e-4), 0.42));
        col = mix(col, zenith, pow(max(up, 1e-4), 1.15));
        float mie = pow(sunCos, 6.0) * 0.38 + pow(sunCos, 48.0) * 0.65;
        col += vec3(1.15, 0.82, 0.46) * mie * (1.0 - up * 0.55);
        return col;
    } else {
        vec3 zenith = vec3(0.008, 0.016, 0.042);
        vec3 horizon = vec3(0.032, 0.068, 0.112);
        vec3 col = mix(horizon, zenith, pow(max(up, 1e-4), 0.52));
        float moonHalo = pow(sunCos, 10.0) * 0.08 + pow(sunCos, 90.0) * 0.26;
        col += vec3(0.45, 0.68, 0.95) * moonHalo;
        return col;
    }
}

const int MAX_PT_LIGHTS = 24;

// Real 3D physical point lights shared by terrain and 2D-diorama building/tree billboards
vec3 evalPointLights(
    vec3 worldPos, vec3 N, vec3 V, float rough, float specScale,
    int lightCount, vec4 lightPos[MAX_PT_LIGHTS], vec4 lightCol[MAX_PT_LIGHTS]
) {
    vec3 acc = vec3(0.0);
    float shininess = mix(46.0, 7.0, clamp(rough, 0.0, 1.0));
    for (int i = 0; i < MAX_PT_LIGHTS; i++) {
        if (i >= lightCount) break;
        vec3 toL = lightPos[i].xyz - worldPos;
        float rMax = lightPos[i].w;
        float d2 = dot(toL, toL);
        if (d2 >= rMax * rMax) continue;
        float d = sqrt(max(d2, 1.0));
        vec3 L = toL / d;
        float u = d / max(rMax, 1.0);
        float win = clamp(1.0 - u * u, 0.0, 1.0);
        float atten = (win * win) / (1.0 + d2 * 0.0018);
        float nDotL = max(dot(N, L), 0.0);
        // Gentle wrap lets timber walls & hills catch realistic firelight bounce without harsh black cutoffs
        float diff = nDotL * 0.80 + 0.20 * max(0.0, dot(N, L) * 0.5 + 0.5);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), shininess) * specScale * nDotL;
        vec3 radiance = lightCol[i].rgb * (lightCol[i].w * atten);
        acc += radiance * (diff + spec);
    }
    return acc;
}

// Analytical height-integrated exponential fog + wavelength-dependent Rayleigh/Mie aerial perspective
vec3 applyAerialFog(vec3 col, vec3 worldPos, vec3 camPos, vec3 sunDir, float isDay, float t) {
    vec3 toP = worldPos - camPos;
    float dist = length(toP);
    vec3 rd = toP / max(dist, 0.001);

    // Analytical integral of exp(-y / H) along the 3D ray segment from camPos to worldPos
    float dEff = max(dist - 920.0, 0.0);
    float y0 = max(camPos.y, 0.0);
    float y1 = max(worldPos.y, 0.0);
    float dy = (y1 - y0);

    // Low-altitude alpine valley mist layer (H = 85 units) — keeps foreground crisp & vibrant like real alpine aerials!
    float hScaleMist = 85.0;
    float kM0 = exp(-y0 / hScaleMist);
    float kM1 = exp(-y1 / hScaleMist);
    float mistAvg = abs(dy) > 1.0 ? (kM0 - kM1) / (dy / hScaleMist) : kM1;
    float mistTau = dEff * (isDay > 0.5 ? 0.00015 : 0.00016) * clamp(mistAvg, 0.0, 1.0);

    // High-altitude Rayleigh atmospheric haze (H = 480 units)
    float hScaleRay = 480.0;
    float kR0 = exp(-y0 / hScaleRay);
    float kR1 = exp(-y1 / hScaleRay);
    float rayAvg = abs(dy) > 1.0 ? (kR0 - kR1) / (dy / hScaleRay) : kR1;
    float rayTau = dEff * (isDay > 0.5 ? 0.000105 : 0.00010) * clamp(rayAvg, 0.0, 1.0);
    float farCap = smoothstep(6400.0, 9600.0, dist);

    // Wavelength-dependent Beer-Lambert extinction (clean cerulean distant alpine ranges like Banff & Queenstown!)
    vec3 betaR = isDay > 0.5 ? vec3(0.52, 0.84, 1.34) : vec3(0.75, 0.92, 1.18);
    vec3 trans = exp(-rayTau * betaR - vec3(mistTau));
    trans = mix(trans, vec3(0.18), farCap);

    float sunCos = max(dot(rd, sunDir), 0.0);
    vec3 inScatter;
    if (isDay > 0.5) {
        vec3 rayCol = vec3(0.28, 0.52, 0.84);
        vec3 mistCol = vec3(0.46, 0.62, 0.78);
        float mistShare = clamp(mistTau / max(mistTau + rayTau, 1e-4), 0.0, 1.0);
        inScatter = mix(rayCol, mistCol, mistShare * 0.55);
        // Subtle warm golden Mie forward-scattering glow when looking toward the afternoon sun
        inScatter += vec3(0.42, 0.28, 0.13) * pow(sunCos, 5.0) + vec3(0.28, 0.18, 0.09) * pow(sunCos, 24.0);
    } else {
        vec3 nightRay = vec3(0.012, 0.026, 0.058);
        vec3 nightMist = vec3(0.020, 0.038, 0.068);
        float mistShare = clamp(mistTau / max(mistTau + rayTau, 1e-4), 0.0, 1.0);
        inScatter = mix(nightRay, nightMist, mistShare * 0.6);
        inScatter += vec3(0.035, 0.055, 0.088) * pow(sunCos, 7.0);
    }
    return col * trans + inScatter * (vec3(1.0) - trans);
}
`;

    // ----------------------------------------------------------------------
    // 4. SHADER PROGRAMS
    // ----------------------------------------------------------------------
    function compileShader(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
            throw new Error(gl.getShaderInfoLog(s));
        }
        return s;
    }

    function createProgram(vsSrc, fsSrc) {
        const p = gl.createProgram();
        gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc));
        gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
            throw new Error(gl.getProgramInfoLog(p));
        }
        return p;
    }

    // --- CACHE BAKER 0A: ROLLING 2D TERRAIN HEIGHTFIELD MAP (RUNS ONCE ON STARTUP + ONCE PER ~35s OF FLIGHT!) ---
    const FULLSCREEN_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
}`;

    const terrainBakeProg = createProgram(FULLSCREEN_VS, `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec4 u_bakeBounds; // xy = originXZ, z = TMAP_SPAN, w = packed8Flag
out vec4 fragColor;

float hash2(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
    vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
    float a = hash2(i), b = hash2(i + vec2(1.0, 0.0)), c = hash2(i + vec2(0.0, 1.0)), d = hash2(i + vec2(1.0, 1.0));
    return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
}
float fbm3(vec2 p) {
    float v = 0.0, amp = 0.5;
    for (int i = 0; i < 3; i++) {
        v += amp * vnoise(p);
        p = vec2(0.8 * p.x + 0.6 * p.y, -0.6 * p.x + 0.8 * p.y) * 2.02;
        amp *= 0.5;
    }
    return v / 0.875;
}
float fbm2(vec2 p) {
    vec2 p2 = vec2(0.8 * p.x + 0.6 * p.y, -0.6 * p.x + 0.8 * p.y) * 2.02;
    return (0.50 * vnoise(p) + 0.25 * vnoise(p2)) / 0.75;
}
float ridged4(vec2 p) {
    float sum = 0.0, amp = 0.52, weight = 1.0;
    for (int i = 0; i < 4; i++) {
        float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
        n = n * n * weight;
        weight = clamp(n * 1.95, 0.16, 1.0);
        sum += n * amp;
        p = vec2(0.8 * p.x + 0.6 * p.y, -0.6 * p.x + 0.8 * p.y) * 2.10 + vec2(1.7, -2.3);
        amp *= 0.48;
    }
    return sum;
}
void main() {
    vec2 wp = u_bakeBounds.xy + v_uv * u_bakeBounds.z;
    vec2 s = wp * 0.00142;
    vec2 warp = vec2(fbm2(s * 0.52 + vec2(3.7, -9.4)) - 0.5, fbm2(s * 0.52 + vec2(-11.2, 6.8)) - 0.5) * 0.72;
    vec2 p = s + warp;
    float baseElev = fbm3(p + vec2(14.2, 7.6));
    float moist = fbm2(s * 0.78 + vec2(87.5, -31.2));
    float basinN = fbm2(p * 1.48 + vec2(-22.4, 31.6));
    float kettle = basinN < 0.34 ? smoothstep(0.0, 1.0, (0.34 - basinN) / 0.34) : 0.0;
    float lowMask = 1.0 - smoothstep(0.38, 0.56, baseElev);
    float elev = clamp(baseElev - kettle * 0.22 * lowMask, 0.0, 1.0);
    vec2 rw = vec2(fbm2(s * 0.64 + vec2(-19.3, 41.7)) - 0.5, fbm2(s * 0.64 + vec2(27.1, -14.5)) - 0.5) * 0.46;
    float rRaw = abs(fbm2(s * 0.76 + rw + vec2(-42.1, 19.8)) - 0.5);
    float valley = rRaw < 0.145 ? smoothstep(0.0, 1.0, (0.145 - rRaw) / 0.145) : 0.0;
    float river = rRaw < 0.043 ? smoothstep(0.0, 1.0, (0.043 - rRaw) / 0.043) : 0.0;
    float h = mix(elev, min(elev, 0.415), valley * 0.76);
    h = clamp(h - river * 0.24, 0.0, 1.0);
    float coastZone = 1.0 - smoothstep(0.0, 0.16, abs(h - 0.365));
    vec2 cw = vec2(fbm2(p * 3.6 + vec2(11.4, -7.2)) - 0.5, fbm2(p * 3.6 + vec2(-5.8, 13.6)) - 0.5) * 0.42;
    vec2 cp = p + cw;
    float cMacro = (fbm2(cp * 4.4 + vec2(4.7, -9.1)) - 0.5) * 0.105;
    float cRidge1 = (0.5 - abs(vnoise(cp * 10.8 + vec2(-11.2, 5.4)) - 0.5)) * 2.0 - 0.5;
    float cMeso = cRidge1 * 0.068;
    float cRidge2 = (0.5 - abs(vnoise(vec2(cp.x * 22.0 - cp.y * 16.0, cp.x * 16.0 + cp.y * 22.0) + vec2(6.3, -14.8)) - 0.5)) * 2.0 - 0.5;
    float cMicro = cRidge2 * 0.036;
    h = max(0.0, h + (cMacro + cMeso + cMicro) * (0.35 + 0.65 * coastZone) * (1.0 - river * 0.30));
    if (h > 0.455) {
        float mMask = smoothstep(0.455, 0.655, h) * (1.0 - valley * 0.78);
        float ridges = ridged4(p * 2.45 + vec2(5.1, -8.3));
        float spur = (1.0 - abs(vnoise(p * 6.8 + vec2(-13.2, 19.1)) * 2.0 - 1.0)) * 0.045;
        h = max(0.0, h + (ridges * 0.275 + spur - 0.052) * mMask);
        if (h > 0.88) h = 0.88 + (1.0 - exp(-(h - 0.88) * 3.0)) * 0.26;
    }
    float y;
    if (h < 0.365) {
        float wd = max((0.365 - h) / 0.365, 1e-5);
        y = -30.0 * pow(wd, 1.25);
    } else {
        float lh = max((h - 0.365) / 0.635, 1e-5);
        y = lh * 42.0 + pow(lh, 2.20) * 182.0;
    }
    if (u_bakeBounds.w > 0.5) {
        fragColor = vec4(clamp((y + 32.0) / 260.0, 0.0, 1.0), clamp(h / 1.15, 0.0, 1.0), moist, river);
    } else {
        fragColor = vec4(y, h, moist, river);
    }
}`);

    // --- CACHE BAKER 0B: NORMALS + 4-STEP MOUNTAIN SHADOWS + HEMISPHERICAL SKY AO (PRE-BAKED ONCE PER ~35s!) ---
    const terrainShadeBakeProg = createProgram(FULLSCREEN_VS, `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_terrainMap;
uniform vec3 u_sunDir;
uniform vec2 u_shadeMeta; // x = 1.0 / TMAP_SPAN, y = packed8Flag
out vec4 fragColor;

float readY(vec2 uv) {
    float r = texture(u_terrainMap, clamp(uv, vec2(0.002), vec2(0.998))).r;
    return u_shadeMeta.y > 0.5 ? (r * 260.0 - 32.0) : r;
}
void main() {
    float invSpan = u_shadeMeta.x;
    float epsW = 5.5;
    float dUv = epsW * invSpan;
    float hC = readY(v_uv);
    float hL = readY(v_uv - vec2(dUv, 0.0));
    float hR = readY(v_uv + vec2(dUv, 0.0));
    float hD = readY(v_uv - vec2(0.0, dUv));
    float hU = readY(v_uv + vec2(0.0, dUv));
    vec3 N = normalize(vec3(hL - hR, 2.0 * epsW, hD - hU));

    // Exact 4-step mountain self-shadow raymarch (clamped to water plane y=0 so lakes/rivers share exact shadows!)
    float baseY = max(hC, 0.0);
    vec2 sunStep = u_sunDir.xz * invSpan;
    float sh1 = readY(v_uv + sunStep * 24.0)  - (baseY + u_sunDir.y * 24.0);
    float sh2 = readY(v_uv + sunStep * 62.0)  - (baseY + u_sunDir.y * 62.0);
    float sh3 = readY(v_uv + sunStep * 130.0) - (baseY + u_sunDir.y * 130.0);
    float sh4 = readY(v_uv + sunStep * 225.0) - (baseY + u_sunDir.y * 225.0);
    float hillShadow = 1.0 - clamp(max(max(sh1, sh2), max(sh3, sh4)) * 0.042, 0.0, 0.82);

    // Wide-radius hemispherical sky AO
    float aoUv = 46.0 * invSpan;
    float avgHoriz = 0.25 * (
        readY(v_uv + vec2(aoUv, 0.0)) + readY(v_uv - vec2(aoUv, 0.0)) +
        readY(v_uv + vec2(0.0, aoUv)) + readY(v_uv - vec2(0.0, aoUv))
    );
    float skyAO = clamp(1.0 - max(avgHoriz - hC, 0.0) * 0.022, 0.44, 1.0);
    fragColor = vec4(N.x * 0.5 + 0.5, N.z * 0.5 + 0.5, hillShadow, skyAO);
}`);

    // --- CACHE BAKER 0C: 2D CLOUD WEATHER + GROUND SHADOW + REFLECTION PROXY (256x256, <0.05ms!) ---
    const cloudWeatherBakeProg = createProgram(FULLSCREEN_VS, `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec4 u_bakeBounds; // xy = originXZ, z = TMAP_SPAN, w = u_time
out vec4 fragColor;

float hash2(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
    vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
    float a = hash2(i), b = hash2(i + vec2(1.0, 0.0)), c = hash2(i + vec2(0.0, 1.0)), d = hash2(i + vec2(1.0, 1.0));
    return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
}
float fbm3(vec2 p) {
    float v = 0.0, amp = 0.5;
    for (int i = 0; i < 3; i++) {
        v += amp * vnoise(p);
        p = vec2(0.8 * p.x + 0.6 * p.y, -0.6 * p.x + 0.8 * p.y) * 2.02;
        amp *= 0.5;
    }
    return v / 0.875;
}
float fbm2(vec2 p) {
    vec2 p2 = vec2(0.8 * p.x + 0.6 * p.y, -0.6 * p.x + 0.8 * p.y) * 2.02;
    return (0.50 * vnoise(p) + 0.25 * vnoise(p2)) / 0.75;
}
void main() {
    vec2 xz = u_bakeBounds.xy + v_uv * u_bakeBounds.z;
    float t = u_bakeBounds.w;
    vec2 wind = vec2(t * 14.0, t * 5.5);
    vec2 q = (xz - wind) * 0.00215;
    vec2 warp = vec2(fbm2(q * 1.45 + vec2(t * 0.007, 4.1)), fbm2(q * 1.45 + vec2(9.2, -t * 0.006))) - 0.5;
    float macro = fbm3(q + warp * 0.46 + vec2(3.1, 1.7));
    float cov = smoothstep(0.628, 0.812, macro);
    float cType = clamp(fbm2(q * 0.90 + vec2(-11.4, 7.8)) * 1.55 - 0.25, 0.0, 1.0);
    float billow = fbm2(q * 3.8 + warp * 0.45);
    float dProxy = smoothstep(0.24, 0.78, cov * 0.92 + billow * 0.36) * smoothstep(0.0, 0.15, cov);
    float shadowT = exp(-dProxy * 1.08);
    fragColor = vec4(cov, cType, shadowT, dProxy);
}`);

    // --- PASS 1: SKY BACKDROP ---
    const skyProg = createProgram(
`#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.9999, 1.0);
}`,
GLSL_COMMON + `
in vec2 v_uv;
uniform mat4 u_invVP;
uniform vec3 u_camPos;
uniform vec3 u_sunDir;
uniform float u_isDay;
uniform float u_time;
out vec4 fragColor;

void main() {
    vec4 ndcFar = vec4(v_uv * 2.0 - 1.0, 1.0, 1.0);
    vec4 wp = u_invVP * ndcFar;
    vec3 rd = normalize(wp.xyz / wp.w - u_camPos);
    vec3 sky = evalSky(rd, u_sunDir, u_isDay, u_time);
    fragColor = vec4(sky, 1.0);
}`);

    // --- PASS 2: INFINITE 3D GEOMETRY CLIPMAP PBR TERRAIN ---
    const terrainProg = createProgram(
GLSL_COMMON + `
in vec2 a_gridPos;
uniform mat4 u_vp;
uniform vec2 u_snapOrigin;
uniform float u_gridStep;
out vec3 v_worldPos;
out vec4 v_tInfo;

void main() {
    vec2 wp = u_snapOrigin + a_gridPos * u_gridStep;
    vec4 tInfo = sampleTerrain(wp);
    v_worldPos = vec3(wp.x, tInfo.x, wp.y);
    v_tInfo = tInfo;
    gl_Position = u_vp * vec4(v_worldPos, 1.0);
}`,
GLSL_COMMON + `
in vec3 v_worldPos;
in vec4 v_tInfo;
uniform sampler2D u_groundTex;
uniform vec3 u_camPos;
uniform vec3 u_sunDir;
uniform float u_isDay;
uniform float u_time;
uniform int u_lightCount;
uniform vec4 u_lightPos[MAX_PT_LIGHTS];
uniform vec4 u_lightCol[MAX_PT_LIGHTS];
out vec4 fragColor;

vec3 sampleGroundMat(int q, vec2 wp) {
    vec2 qOff = vec2(float(q & 1) * 0.5, float((q >> 1) & 1) * 0.5);
    vec2 uv0 = fract(wp * 0.0145) * 0.46 + 0.02 + qOff;
    vec2 rot = vec2(wp.y * 0.0092 + 0.37, -wp.x * 0.0092 + 0.61);
    vec2 uv1 = fract(rot) * 0.46 + 0.02 + qOff;
    float mixW = 0.25 + 0.45 * vnoise(wp * 0.0085);
    vec3 s0 = texture(u_groundTex, uv0).rgb;
    vec3 s1 = texture(u_groundTex, uv1).rgb;
    vec3 c = mix(s0, s1, mixW);
    return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
    vec2 wp = v_worldPos.xz;
    // Per-pixel heightfield lookup gives razor-sharp jagged coastlines & rocky coves even across mid/far clipmap tiers!
    vec4 tPix = sampleTerrain(wp);
    float h = tPix.y;
    float moist = tPix.z;
    float river = tPix.w;

    // Pre-baked GPU terrain normal, 4-step mountain shadow & hemispherical sky AO (replaces 12 full heightfield queries!)
    vec4 tShade = sampleTerrainShade(wp);
    vec2 nXZ = tShade.rg * 2.0 - 1.0;
    vec3 Nbase = normalize(vec3(nXZ.x, sqrt(max(1.0 - dot(nXZ, nXZ), 0.02)), nXZ.y));
    float slope = 1.0 - Nbase.y;
    float hillShadow = tShade.b;
    float skyAO = tShade.a;
    // L1-cached 4-tap texture cavity for natural snow cirque bowls & valley troughs
    float hC = tPix.x;
    float cEps = 7.0;
    float hL = sampleTerrain(wp - vec2(cEps, 0.0)).x;
    float hR = sampleTerrain(wp + vec2(cEps, 0.0)).x;
    float hD = sampleTerrain(wp - vec2(0.0, cEps)).x;
    float hU = sampleTerrain(wp + vec2(0.0, cEps)).x;
    float cavity = clamp(((hL + hR + hD + hU) * 0.25 - hC) * 0.42, -1.0, 1.0);

    // Smooth, organic world-space geological rock variation (NO rotating crossSlope moire or periodic sine zebra lines!)
    vec2 rockWarp = vec2(fbm2(wp * 0.0065 + vec2(7.3, -4.1)), fbm2(wp * 0.0065 + vec2(-9.2, 5.8))) - 0.5;
    float rockPatch = fbm2(wp * 0.012 + rockWarp * 1.4 + vec2(v_worldPos.y * 0.0045));
    float rockDetail = fbm2(wp * 0.036 + rockWarp * 0.8 + vec2(11.4, -6.3));
    float cliffSteep = smoothstep(0.18, 0.36, slope);

    // High-resolution biome weighting modeled on Denali boreal lakes + Glacier NP alpine ranges:
    // 1) Organic ragged water-edge transition (NO uniform cartoon outline ring!) + pale gravel bars ONLY on flat river bends
    float shoreBreak = (fbm2(wp * 0.028 + vec2(7.1, -3.4)) - 0.5) * 0.012;
    float wShore = (1.0 - smoothstep(0.365, 0.376 + shoreBreak, h));
    float wGravelBar = clamp(smoothstep(0.22, 0.56, river) * (1.0 - smoothstep(0.368, 0.402 + shoreBreak, h)) * (1.0 - smoothstep(0.04, 0.14, slope)), 0.0, 0.88);

    // 2) Weathered alpine granite & loose talus scree fans at cliff bases
    float rockNoise = (fbm2(wp * 0.012 + vec2(19.2, -7.4)) - 0.5) * 0.06;
    float wRock = max(
        smoothstep(0.54 + rockNoise, 0.66 + rockNoise, h),
        smoothstep(0.11, 0.245, slope + rockNoise * 0.30)
    );
    float wScree = clamp(
        smoothstep(0.075, 0.18, slope) * (1.0 - smoothstep(0.24, 0.39, slope)) * smoothstep(0.46, 0.60, h),
        0.0, 0.82
    ) * (1.0 - wRock * 0.58);

    // 3) Natural wind-scoured alpine snow driven purely by real 3D terrain bowls (cavity), elevation, slope & soft drift noise!
    float snowNoise = fbm2(wp * 0.012 + vec2(-8.3, 14.7));
    float snowDetail = fbm2(wp * 0.038 + vec2(6.1, -13.4));
    float highGate = smoothstep(0.67, 0.76, h);
    float snowPocket = smoothstep(0.74, 0.90, h + cavity * 0.18 + (snowNoise - 0.5) * 0.13) * (1.0 - smoothstep(0.14, 0.35, slope - cavity * 0.12));
    float bowlSnow = smoothstep(0.70, 0.84, h + (snowDetail - 0.48) * 0.10) * smoothstep(0.02, 0.28, cavity + (snowNoise - 0.5) * 0.16) * (1.0 - smoothstep(0.26, 0.46, slope));
    float wSnow = clamp(max(snowPocket, bowlSnow * 0.88) * highGate, 0.0, 0.92);

    // 4) High-contrast Denali boreal mosaic: sweeping dark spruce-pine timber carpet vs golden-olive wet alpine meadows
    float forestWarp = fbm2(wp * 0.0042 + vec2(4.2, -9.8)) * 0.45;
    float groveMacro = fbm2(wp * 0.0068 + vec2(-12.1 + forestWarp, 24.8 - forestWarp));
    float treeLine = 1.0 - smoothstep(0.535, 0.645, h + (moist - 0.5) * 0.05);
    float wForest = clamp(smoothstep(0.36, 0.54, groveMacro + (moist - 0.48) * 0.28), 0.0, 0.96)
        * treeLine * (1.0 - wRock * 0.92) * (1.0 - wScree * 0.72) * (1.0 - wShore * 0.65) * (1.0 - wGravelBar * 0.85) * (1.0 - wSnow);
    float wMeadow = max(0.0, 1.0 - wShore - wGravelBar - wForest - wScree - wRock - wSnow);
    float wSum = wShore + wGravelBar + wForest + wMeadow + wScree + wRock + wSnow + 1e-4;
    wShore /= wSum; wGravelBar /= wSum; wForest /= wSum; wMeadow /= wSum; wScree /= wSum; wRock /= wSum; wSnow /= wSum;

    // Sample procedural PBR ground atlas & color-calibrate directly to Denali + Glacier NP aerial photography
    vec3 texGrass  = sampleGroundMat(0, wp);
    vec3 texForest = sampleGroundMat(1, wp);
    vec3 texSand   = sampleGroundMat(2, wp);
    vec3 texRock   = sampleGroundMat(3, wp);

    // Real-world calibrated valley meadows & alpine hillsides (Interlaken / Alaska / Queenstown tussock palette!)
    float wetSedge = clamp((1.0 - smoothstep(0.37, 0.45, h)) * 0.70 + moist * 0.42, 0.0, 1.0);
    float alpineTundra = smoothstep(0.48, 0.60, h);
    float macroPatch = vnoise(wp * 0.0048 + vec2(31.4, -17.2));
    float microGrass = 0.88 + 0.24 * vnoise(wp * 0.16);
    vec3 meadowTint = mix(vec3(0.54, 0.76, 0.22), vec3(0.84, 0.82, 0.28), wetSedge * 0.55);
    meadowTint = mix(meadowTint, vec3(0.68, 0.60, 0.34), alpineTundra * 0.68);
    vec3 mMeadow = texGrass * meadowTint * (0.80 + 0.36 * macroPatch) * microGrass;

    // Warm deep conifer forest canopy (Banff / Swiss Alps spruce-pine: dark pine shadow + warm olive-emerald sunlit crowns!)
    float canopyH0 = vnoise(wp * 0.22) * 0.55 + vnoise(wp * 0.48 + vec2(11.3, -6.7)) * 0.45;
    float canopyHS = vnoise((wp + u_sunDir.xz * 2.8) * 0.22) * 0.55 + vnoise((wp + u_sunDir.xz * 2.8) * 0.48 + vec2(11.3, -6.7)) * 0.45;
    float canopySelfSh = clamp(1.0 - max(canopyHS - canopyH0, 0.0) * 1.95, 0.44, 1.0);
    vec3 mForest = mix(vec3(0.015, 0.042, 0.014), vec3(0.092, 0.156, 0.036), canopyH0)
        * (0.68 + 0.52 * dot(texForest, vec3(0.32, 0.56, 0.12))) * canopySelfSh;

    // Natural wet rocky/pebble shoreline & braided pale glacial river cobble (Banff / Queenstown)
    float wetRim = 1.0 - smoothstep(0.365, 0.376, h);
    vec3 mShore = mix(mMeadow * 0.56, vec3(0.075, 0.078, 0.064) * (0.72 + 0.55 * texRock), wetRim);
    vec3 mGravelBar = mix(vec3(0.28, 0.27, 0.24), vec3(0.45, 0.42, 0.36), vnoise(wp * 0.095)) * (0.76 + 0.42 * texSand);

    // Real-world weathered alpine granite & limestone (Banff / Queenstown Remarkables: neutral charcoal-slate & warm sunlit taupe!)
    float ochreRegion = smoothstep(0.24, 0.68, fbm2(wp * 0.0034 + vec2(-24.6, 11.4)));
    float stoneGrain = 0.84 + 0.30 * vnoise(wp * 0.14 + vec2(4.2, -7.8));
    vec3 rockSlate = vec3(0.118, 0.122, 0.126);
    vec3 rockOchre = vec3(0.295, 0.258, 0.202);
    vec3 rockBaseTint = mix(rockSlate, rockOchre, smoothstep(0.24, 0.78, rockPatch) * (0.38 + 0.56 * ochreRegion));
    vec3 mRock = (texRock * 0.45 + vec3(0.55)) * rockBaseTint * stoneGrain * (0.78 + 0.32 * rockDetail);

    // Loose weathered alpine scree rubble below cliffs
    vec3 mScree = (texRock * 0.50 + texSand * 0.50) * mix(vec3(0.20, 0.195, 0.180), vec3(0.31, 0.275, 0.220), rockPatch * 0.48) * stoneGrain;

    // Crisp pure sunlit alpine snowfields (Alaska / Banff) with clean icy-blue shadow tint
    vec3 mSnow = mix(vec3(0.76, 0.84, 0.92), vec3(0.96, 0.97, 0.98), smoothstep(0.15, 0.75, snowNoise));

    vec3 albedo = mShore * wShore + mGravelBar * wGravelBar + mForest * wForest
                + mMeadow * wMeadow + mScree * wScree + mRock * wRock + mSnow * wSnow;

    // Soft real-geometry cavity AO darkens mountain cirque bowls & valley troughs cleanly
    float microAO = clamp(1.0 - max(cavity, 0.0) * 0.32 - (1.0 - rockDetail) * cliffSteep * wRock * 0.14, 0.56, 1.0);
    albedo *= microAO;

    // Smooth isotropic granite micro-relief & boreal canopy grain (ZERO linear streaks!)
    float rEps = 1.6;
    float rGradX = (fbm2((wp + vec2(rEps, 0.0)) * 0.032) - fbm2((wp - vec2(rEps, 0.0)) * 0.032)) * 0.36 * wRock;
    float rGradZ = (fbm2((wp + vec2(0.0, rEps)) * 0.032) - fbm2((wp - vec2(0.0, rEps)) * 0.032)) * 0.36 * wRock;
    float canopyGradX = (vnoise(wp * 0.26 + vec2(0.25, 0.0)) - vnoise(wp * 0.26 - vec2(0.25, 0.0))) * 0.36 * wForest;
    float canopyGradZ = (vnoise(wp * 0.26 + vec2(0.0, 0.25)) - vnoise(wp * 0.26 - vec2(0.0, 0.25))) * 0.36 * wForest;
    vec3 N = normalize(Nbase + vec3(rGradX + canopyGradX, 0.0, rGradZ + canopyGradZ));

    float rough = wShore * mix(0.76, 0.22, wetRim) + wGravelBar * 0.78 + wForest * 0.92
                + wMeadow * 0.86 + wScree * 0.74 + wRock * 0.62 + wSnow * 0.34;

    float cldShadow = sampleCloudShadow(v_worldPos, u_sunDir, u_time);
    float sunVis = hillShadow * cldShadow;

    vec3 V = normalize(u_camPos - v_worldPos);
    vec3 H = normalize(u_sunDir + V);
    float nDotL = max(dot(N, u_sunDir), 0.0);
    float nDotV = max(dot(N, V), 0.001);
    float nDotH = max(dot(N, H), 0.0);
    float vDotH = max(dot(V, H), 0.0);

    float a = rough * rough;
    float a2 = a * a;
    float denom = nDotH * nDotH * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159 * denom * denom + 1e-4);
    float F = 0.04 + 0.96 * pow(1.0 - vDotH, 5.0);
    float kG = (rough + 1.0) * (rough + 1.0) * 0.125;
    float G = (nDotV / (nDotV * (1.0 - kG) + kG)) * (nDotL / (nDotL * (1.0 - kG) + kG));
    float spec = (D * F * G) / (4.0 * nDotV * nDotL + 0.001);

    float skyWrap = 0.5 + 0.5 * N.y;
    float oppSun = max(dot(N, -u_sunDir), 0.0);
    vec3 col;
    if (u_isDay > 0.5) {
        // Natural golden-white alpine sun + clean sky dome (prevents indigo-purple rock tint!) + terrain bounce
        vec3 sunIrr = vec3(2.58, 2.24, 1.72) * nDotL * sunVis;
        vec3 skyIrr = vec3(0.22, 0.38, 0.64) * skyWrap * skyAO * (0.52 + 0.48 * cldShadow);
        vec3 bounceCol = mix(vec3(0.15, 0.17, 0.08), vec3(0.28, 0.30, 0.32), wSnow * 0.6 + wRock * 0.3);
        vec3 bounce = bounceCol * (1.0 - skyWrap * 0.55) * (0.42 + 0.58 * oppSun) * (0.55 + 0.45 * cldShadow);
        col = albedo * (sunIrr + skyIrr + bounce) + vec3(1.26, 1.06, 0.82) * spec * nDotL * sunVis * 0.58;
    } else {
        // Directional silver moonlight + multi-scattering occluded lunar sky dome + subtle valley bounce
        vec3 moonIrr = vec3(0.14, 0.22, 0.37) * nDotL * sunVis;
        vec3 skyIrr = vec3(0.016, 0.036, 0.078) * skyWrap * skyAO;
        vec3 multiScatter = vec3(0.006, 0.012, 0.024) * (0.45 + 0.55 * skyAO);
        col = albedo * (moonIrr + skyIrr + multiScatter) + vec3(0.36, 0.55, 0.78) * spec * nDotL * sunVis * 0.44;
    }

    // Real 3D local settlement, spire, and campfire point lights on hills & streets
    if (u_lightCount > 0) {
        vec3 ptIrr = evalPointLights(v_worldPos, N, V, rough, 0.28, u_lightCount, u_lightPos, u_lightCol);
        col += albedo * ptIrr * (u_isDay > 0.5 ? 0.22 : 1.0);
    }

    col = applyAerialFog(col, v_worldPos, u_camPos, u_sunDir, u_isDay, u_time);
    fragColor = vec4(col, 1.0);
}`);

    // --- PASS 3: TRUE 3D PERSPECTIVE WATER ---
    const waterProg = createProgram(
GLSL_COMMON + `
in vec2 a_gridPos;
uniform mat4 u_vp;
uniform vec2 u_snapOrigin;
uniform float u_gridStep;
out vec3 v_worldPos;

void main() {
    vec2 wp = u_snapOrigin + a_gridPos * u_gridStep;
    v_worldPos = vec3(wp.x, 0.0, wp.y);
    vec4 clip = u_vp * vec4(v_worldPos, 1.0);
    // Subtle depth bias lets per-pixel jagged coves & inlets cut cleanly across coarse mid-tier terrain triangles
    clip.z -= 0.00018 * clip.w;
    gl_Position = clip;
}`,
GLSL_COMMON + `
in vec3 v_worldPos;
uniform vec3 u_camPos;
uniform vec3 u_sunDir;
uniform float u_isDay;
uniform float u_time;
uniform int u_lightCount;
uniform vec4 u_lightPos[MAX_PT_LIGHTS];
uniform vec4 u_lightCol[MAX_PT_LIGHTS];
out vec4 fragColor;

float waveHeight(vec2 p, float t) {
    float w1 = vnoise(p * 0.095 + vec2(t * 0.55, t * 0.72));
    float w2 = vnoise(p * 0.185 + vec2(-t * 0.48, t * 0.64));
    float w3 = vnoise(p * 0.340 + vec2(t * 0.82, -t * 0.52));
    return w1 * 0.52 + w2 * 0.32 + w3 * 0.16;
}

void main() {
    vec4 tBed = sampleTerrain(v_worldPos.xz);
    float bedY = tBed.x;
    float riverMask = tBed.w;
    float depth = -bedY;
    if (depth < -0.25) discard;
    float dClamped = max(depth, 0.0);

    vec2 wp = v_worldPos.xz;
    // Calm wind-gust patches so open lakes alternate smoothly between glassy sky-mirrors and softly rippled water
    float windPatch = 0.42 + 0.58 * vnoise(wp * 0.0045 + vec2(u_time * 0.03, -u_time * 0.02));
    float eps = 0.85;
    float h0 = waveHeight(wp, u_time);
    float hx = waveHeight(wp + vec2(eps, 0.0), u_time);
    float hz = waveHeight(wp + vec2(0.0, eps), u_time);
    float chop = mix(0.36, 0.68, windPatch);
    vec3 N = normalize(vec3((h0 - hx) * chop, 1.0, (h0 - hz) * chop));

    vec3 V = normalize(u_camPos - v_worldPos);
    vec3 R = reflect(-V, N);
    float nDotV = max(dot(N, V), 0.001);
    float fresnel = clamp(0.03 + 0.92 * pow(1.0 - nDotV, 4.6), 0.03, 0.88);

    // Real-world alpine lake & glacial river optics (Lake Wakatipu deep sapphire-teal + jade bays + Interlaken/Banff turquoise rivers!)
    float absorb = 1.0 - exp(-dClamped * 0.24);
    vec3 lakeShallow  = u_isDay > 0.5 ? vec3(0.015, 0.152, 0.164) : vec3(0.004, 0.016, 0.022);
    vec3 lakeDeep     = u_isDay > 0.5 ? vec3(0.003, 0.050, 0.122) : vec3(0.001, 0.008, 0.020);
    vec3 riverGlacial = u_isDay > 0.5 ? vec3(0.022, 0.164, 0.170) : vec3(0.005, 0.018, 0.026);
    vec3 waterCol = mix(lakeShallow, lakeDeep, absorb);
    // Warm sunlit shallow shingle shelf right along marina bays & coves (Lake Wakatipu shoreline!)
    float coveShelf = exp(-dClamped * 0.58) * (1.0 - riverMask * 0.65);
    waterCol = mix(waterCol, u_isDay > 0.5 ? vec3(0.045, 0.195, 0.180) : vec3(0.006, 0.018, 0.024), coveShelf * 0.45);
    waterCol = mix(waterCol, riverGlacial, smoothstep(0.16, 0.62, riverMask) * 0.72);

    // Pre-baked 4-step mountain shadow + 1-tap cloud shadow across alpine lakes & canyon rivers!
    float hillShadow = sampleTerrainShade(wp).b;
    float cldShadow = sampleCloudShadow(v_worldPos, u_sunDir, u_time);
    float sunVis = hillShadow * cldShadow;

    // Fast dual-wave interference caustics (replaces expensive 9-tap Worley loop per water pixel!)
    float cA = 1.0 - abs(vnoise(wp * 0.11 + vec2(u_time * 0.24, -u_time * 0.18)) * 2.0 - 1.0);
    float cB = 1.0 - abs(vnoise(wp * 0.15 + vec2(-u_time * 0.19, u_time * 0.22) + vec2(5.2, -3.7)) * 2.0 - 1.0);
    float caust = pow(cA * cB, 1.7);
    float shallowMask = exp(-dClamped * 0.34);
    waterCol += (u_isDay > 0.5 ? vec3(0.048, 0.118, 0.112) : vec3(0.008, 0.018, 0.026)) * caust * shallowMask * sunVis;

    // Subtle river-bank riffle & rocky-shore foam
    float shoreFoam = (1.0 - smoothstep(0.0, 0.95, dClamped)) * smoothstep(0.55, 0.88, vnoise(wp * 0.24 + vec2(u_time * 0.35, 0.0)));
    waterCol += (u_isDay > 0.5 ? vec3(0.16, 0.22, 0.24) : vec3(0.02, 0.03, 0.05)) * shoreFoam * (0.25 + 0.75 * riverMask);

    vec3 reflSky = evalSky(vec3(R.x, max(R.y, 0.04), R.z), u_sunDir, u_isDay, u_time);
    float reflCloud = sampleCloudDensity3D(v_worldPos + R * (192.0 / max(R.y, 0.22)), u_time);
    vec3 cldTint = u_isDay > 0.5 ? vec3(0.84, 0.86, 0.86) : vec3(0.05, 0.08, 0.14);
    reflSky = mix(reflSky, cldTint, reflCloud * 0.28);

    // True high-angle aerial water optics: lower Fresnel (0.30) lets deep sapphire-teal & jade bays shine cleanly!
    float bankAO = mix(0.68, 1.0, smoothstep(0.0, 4.8, dClamped));
    vec3 col = mix(waterCol * (0.54 + 0.46 * sunVis) * bankAO, reflSky * (0.52 + 0.48 * hillShadow) * mix(0.75, 1.0, bankAO), fresnel * 0.30);

    vec3 H = normalize(u_sunDir + V);
    float nDotH = max(dot(N, H), 0.0);
    float specBroad = pow(nDotH, 52.0) * 0.28;
    float specSharp = pow(nDotH, 340.0) * 2.3;
    vec3 specCol = u_isDay > 0.5 ? vec3(2.4, 2.0, 1.42) : vec3(0.42, 0.68, 1.05);
    col += specCol * (specBroad + specSharp) * sunVis;

    // Real 3D settlement, campfire & emerald spire reflections shimmering across Night lake ripples!
    if (u_lightCount > 0 && u_isDay < 0.5) {
        vec3 reflLights = vec3(0.0);
        for (int i = 0; i < MAX_PT_LIGHTS; i++) {
            if (i >= u_lightCount) break;
            vec3 toL = u_lightPos[i].xyz - v_worldPos;
            float rMax = u_lightPos[i].w * 1.65;
            float d2 = dot(toL, toL);
            if (d2 >= rMax * rMax) continue;
            float d = sqrt(max(d2, 1.0));
            vec3 L = toL / d;
            float u = d / max(rMax, 1.0);
            float win = clamp(1.0 - u * u, 0.0, 1.0);
            float atten = (win * win) / (1.0 + d2 * 0.0010);
            vec3 HL = normalize(L + V);
            float specL = pow(max(dot(N, HL), 0.0), 34.0) * 1.85 + pow(max(dot(N, HL), 0.0), 10.0) * 0.36;
            reflLights += u_lightCol[i].rgb * (u_lightCol[i].w * atten * specL);
        }
        col += reflLights;
    }

    // Ultra-subtle broken riffle glint ONLY on fast shallow river edges (NO cartoon white lake outline!)
    float riffleNoise = smoothstep(0.62, 0.90, vnoise(wp * 0.28 + vec2(u_time * 0.42, -u_time * 0.24)));
    float foam = (1.0 - smoothstep(0.0, 0.65, dClamped)) * riffleNoise * (0.12 + 0.88 * riverMask);
    vec3 foamCol = u_isDay > 0.5 ? vec3(0.55, 0.62, 0.64) : vec3(0.04, 0.07, 0.10);
    col = mix(col, foamCol * (0.55 + 0.45 * sunVis), foam * 0.22);

    col = applyAerialFog(col, v_worldPos, u_camPos, u_sunDir, u_isDay, u_time);
    float edgeAlpha = smoothstep(-0.04, 0.36, depth);
    fragColor = vec4(col, edgeAlpha);
}`);

    // --- PASS 3B: HYDRODYNAMIC CURVED KELVIN V-WAKE & STERN FOAM WASH ---
    const wakeProg = createProgram(
`#version 300 es
precision highp float;
in vec3 a_pos;
in vec2 a_uv;
in vec2 a_meta;
uniform mat4 u_vp;
out vec3 v_worldPos;
out vec2 v_uv;
out vec2 v_meta;
void main() {
    v_worldPos = a_pos;
    v_uv = a_uv;
    v_meta = a_meta;
    gl_Position = u_vp * vec4(a_pos, 1.0);
}`,
GLSL_COMMON + `
in vec3 v_worldPos;
in vec2 v_uv;
in vec2 v_meta;
uniform vec3 u_camPos;
uniform vec3 u_sunDir;
uniform float u_isDay;
uniform float u_time;
out vec4 fragColor;

void main() {
    float depth = -sampleTerrain(v_worldPos.xz).x;
    if (depth < 0.08) discard;
    float shoreKeep = smoothstep(0.08, 0.95, depth);

    float u = clamp(v_uv.x, 0.0, 1.0);
    float v = v_uv.y;
    float av = abs(v);
    float seed = v_meta.x;
    float isTug = v_meta.y;

    vec2 wp = v_worldPos.xz;
    // Organic aerated seafoam bubble breakup (two moving turbulence scales)
    float foamN1 = vnoise(wp * 0.24 + vec2(u_time * 0.16, -u_time * 0.12) + seed * 19.0);
    float foamN2 = vnoise(wp * 0.56 - vec2(u_time * 0.22, u_time * 0.18) + seed * 37.0);
    float lacy = smoothstep(mix(0.24, 0.58, u), 0.86, foamN1 * 0.62 + foamN2 * 0.38);

    // 1) Kelvin 19.47-degree divergent V-wave arms with feathered echelon wavelets
    float armPos = mix(0.54, 0.78, smoothstep(0.0, 0.45, u));
    float armWidth = mix(0.13, 0.22, u);
    float dArm = (av - armPos) / armWidth;
    float vArm = exp(-dArm * dArm * 2.4);
    float echelon = 0.60 + 0.40 * sin(u * 30.0 - av * 10.5 - u_time * 2.6 + seed * 12.0);
    float kelvinFoam = vArm * echelon * (0.48 + 0.52 * lacy);

    // 2) Centerline turbulent stern prop-wash / hull foam stream
    float washSharp = mix(24.0, 7.5, u);
    float centerWash = exp(-v * v * washSharp) * mix(0.55, 1.0, isTug) * (0.45 + 0.55 * lacy) * exp(-u * 2.1);

    // 3) Soft transverse swell ripples inside the Kelvin V-angle
    float insideV = 1.0 - smoothstep(armPos - 0.04, armPos + 0.10, av);
    float transWave = pow(0.5 + 0.5 * cos(u * 22.0 - u_time * 2.1 + seed * 8.0), 2.4) * insideV * 0.20 * (0.5 + 0.5 * foamN1);

    // Seamless bow-to-tail dissipation & outer edge feathering (zero hard geometric edges!)
    float bowEnv = smoothstep(0.0, 0.09, u);
    float tailEnv = pow(max(1.0 - u, 0.0), 1.70);
    float outerEdge = 1.0 - smoothstep(0.84, 1.0, av);
    float wakeStrength = (kelvinFoam * 0.78 + centerWash * 0.92 + transWave) * bowEnv * tailEnv * outerEdge * shoreKeep;
    if (wakeStrength < 0.006) discard;

    float cldShadow = sampleCloudShadow(v_worldPos, u_sunDir, u_time);
    vec3 col;
    if (u_isDay > 0.5) {
        vec3 sprayCol = mix(vec3(0.46, 0.62, 0.72), vec3(0.95, 0.98, 1.00), clamp(centerWash + kelvinFoam * 0.75, 0.0, 1.0));
        col = sprayCol * (0.55 + 0.52 * cldShadow);
    } else {
        vec3 moonSpray = mix(vec3(0.04, 0.09, 0.14), vec3(0.18, 0.26, 0.34), clamp(centerWash + kelvinFoam * 0.75, 0.0, 1.0));
        // Subtle warm stern-lantern reflection glittering right in the frothy wash behind the hull!
        vec3 sternGlow = vec3(0.95, 0.56, 0.22) * exp(-u * 5.8) * (centerWash * 0.65 + kelvinFoam * 0.25);
        col = moonSpray * (0.62 + 0.38 * cldShadow) + sternGlow;
    }

    col = applyAerialFog(col, v_worldPos, u_camPos, u_sunDir, u_isDay, u_time);
    float outAlpha = clamp(wakeStrength * (u_isDay > 0.5 ? 0.62 : 0.46), 0.0, 0.76);
    fragColor = vec4(col, outAlpha);
}`);

    // --- PASS 4: INSTANCED GROUND SHADOW & NIGHT HEARTHLIGHT DECALS ---
    const decalProg = createProgram(
GLSL_COMMON + `
in vec2 a_quad;
in vec4 a_posRad;
in vec4 a_colorAmt;
uniform mat4 u_vp;
out vec2 v_uv;
out vec4 v_col;
out vec3 v_worldPos;

void main() {
    vec2 off = a_quad * a_posRad.w;
    vec2 wp = a_posRad.xz + off;
    float wy = max(sampleTerrain(wp).x, 0.0) + 0.55;
    v_worldPos = vec3(wp.x, wy, wp.y);
    v_uv = a_quad;
    v_col = a_colorAmt;
    gl_Position = u_vp * vec4(v_worldPos, 1.0);
}`,
GLSL_COMMON + `
in vec2 v_uv;
in vec4 v_col;
in vec3 v_worldPos;
uniform vec3 u_camPos;
uniform float u_isDay;
out vec4 fragColor;

void main() {
    float r2 = dot(v_uv, v_uv);
    if (r2 > 1.0) discard;
    float dist = length(v_worldPos - u_camPos);
    float fade = 1.0 - smoothstep(3800.0, 5600.0, dist);
    float falloff = pow(1.0 - r2, 1.85) / (1.0 + r2 * 2.2);
    float a = abs(v_col.a) * falloff * fade;
    fragColor = vec4(v_col.rgb * a, a);
}`);

    // --- PASS 4B: 3D ELECTRIFIED RAIL LOOP, RIVER VIADUCTS & MODERN ARTICULATED ELECTRIC TRAINS ---
    const railProg = createProgram(
`#version 300 es
precision highp float;
in vec3 a_pos;
in vec3 a_norm;
in vec2 a_uv;
in vec2 a_mat;
uniform mat4 u_vp;
out vec3 v_worldPos;
out vec3 v_norm;
out vec2 v_uv;
out vec2 v_mat;
void main() {
    v_worldPos = a_pos;
    v_norm = a_norm;
    v_uv = a_uv;
    v_mat = a_mat;
    gl_Position = u_vp * vec4(a_pos, 1.0);
}`,
GLSL_COMMON + `
in vec3 v_worldPos;
in vec3 v_norm;
in vec2 v_uv;
in vec2 v_mat;
uniform vec3 u_camPos;
uniform vec3 u_sunDir;
uniform float u_isDay;
uniform float u_time;
uniform int u_lightCount;
uniform vec4 u_lightPos[MAX_PT_LIGHTS];
uniform vec4 u_lightCol[MAX_PT_LIGHTS];
out vec4 fragColor;

void main() {
    vec3 N = normalize(v_norm);
    float matId = v_mat.x;
    float extra = v_mat.y;
    vec3 albedo = vec3(0.45);
    vec3 emissive = vec3(0.0);
    float rough = 0.72;
    float specBoost = 0.25;

    if (matId < 0.5) {
        // Track bed (linear PBR albedos!): dark crushed basalt ballast / weathered concrete viaduct + sleepers + steel rails!
        float av = abs(v_uv.y);
        float isBridge = extra;
        vec3 bedCol = isBridge > 0.5 ? vec3(0.082, 0.088, 0.092) : vec3(0.036, 0.034, 0.031);
        float grain = 0.82 + 0.36 * vnoise(v_worldPos.xz * 0.65);
        albedo = bedCol * grain;
        // Dark timber/concrete sleepers every ~3.4 world units
        float tie = smoothstep(0.32, 0.72, sin(v_uv.x * 1.85)) * (1.0 - smoothstep(0.56, 0.66, av));
        albedo = mix(albedo, vec3(0.016, 0.014, 0.013), tie * 0.75);
        // Dual polished metallic steel rails at av = 0.36 catching crisp sun/moon specular!
        float railLine = 1.0 - smoothstep(0.04, 0.11, abs(av - 0.36));
        albedo = mix(albedo, vec3(0.30, 0.33, 0.36), railLine);
        rough = mix(0.86, 0.18, railLine);
        specBoost = mix(0.14, 1.45, railLine);
        // Subtle concrete bridge edge parapet curbs
        if (isBridge > 0.5 && av > 0.82) {
            albedo = vec3(0.14, 0.15, 0.16);
            rough = 0.68;
        }
    } else if (matId < 1.5) {
        // Weathered architectural concrete piers (extra=0) & dark galvanized steel catenary masts (extra=1)
        albedo = extra > 0.5 ? vec3(0.14, 0.16, 0.18) : vec3(0.068, 0.072, 0.076);
        rough = extra > 0.5 ? 0.30 : 0.82;
        specBoost = extra > 0.5 ? 0.90 : 0.16;
    } else if (matId < 2.5) {
        // Modern streamlined solarpunk electric train car (crisp ivory-white aluminum + vibrant emerald stripe + panoramic windows!)
        float uCar = v_uv.x;   // 0..1 along car length
        float vCar = v_uv.y;   // 0..1 bottom to roof
        bool isRoof = N.y > 0.72;
        if (isRoof) {
            // Sleek brushed-white/silver roof with dark central solar/pantograph channel
            float centerStrip = 1.0 - smoothstep(0.24, 0.36, abs(vCar - 0.5));
            albedo = mix(vec3(0.68, 0.73, 0.77), vec3(0.04, 0.07, 0.10), centerStrip);
            rough = mix(0.28, 0.20, centerStrip);
            specBoost = 1.05;
        } else {
            // Crisp ivory-white aerodynamic fuselage + solarpunk emerald racing band + panoramic windows
            albedo = vec3(0.78, 0.82, 0.85);
            rough = 0.24;
            specBoost = 0.95;
            float stripe = smoothstep(0.14, 0.19, vCar) * (1.0 - smoothstep(0.32, 0.37, vCar));
            albedo = mix(albedo, vec3(0.04, 0.56, 0.36), stripe);

            // Panoramic window band (4 clean bays per car, or wrap-around cab windshield on nose extra>0.5)
            float winBand = smoothstep(0.41, 0.45, vCar) * (1.0 - smoothstep(0.77, 0.81, vCar));
            float bayMod = fract(uCar * 4.0);
            float winBay = extra > 0.5
                ? smoothstep(0.08, 0.16, uCar) * (1.0 - smoothstep(0.84, 0.92, uCar))
                : smoothstep(0.07, 0.13, bayMod) * (1.0 - smoothstep(0.87, 0.93, bayMod))
                  * smoothstep(0.04, 0.08, uCar) * (1.0 - smoothstep(0.92, 0.96, uCar));
            float isWin = winBand * winBay;
            albedo = mix(albedo, vec3(0.02, 0.04, 0.07), isWin);
            rough = mix(rough, 0.10, isWin);
            specBoost = mix(specBoost, 1.55, isWin);
            if (isWin > 0.15) {
                float cabGlow = u_isDay > 0.5 ? 0.10 : 1.15;
                emissive += vec3(3.35, 1.98, 0.76) * isWin * cabGlow;
            }
            if (u_isDay < 0.5 && stripe > 0.3) {
                emissive += vec3(0.06, 0.58, 0.38) * stripe;
            }
        }
    } else if (matId < 3.5) {
        // Bogies, wheelsets & dark rubber articulated gangways
        albedo = vec3(0.025, 0.028, 0.032);
        rough = 0.65;
        specBoost = 0.20;
    } else if (matId < 4.5) {
        // Marina weathered cedar/teak timber dock planks (extra=0) & dark creosote pilings/bollards (extra=1)
        if (extra < 0.5) {
            float plank = smoothstep(0.15, 0.55, abs(sin(v_uv.y * 2.15)));
            float grain = 0.80 + 0.36 * vnoise(v_worldPos.xz * 0.55);
            vec3 cedar = mix(vec3(0.055, 0.040, 0.028), vec3(0.138, 0.104, 0.072), plank);
            albedo = cedar * grain;
            rough = mix(0.76, 0.52, plank);
            specBoost = 0.42;
        } else {
            // Creosote-soaked dark timber mooring pilings
            float woodN = 0.82 + 0.34 * vnoise(v_worldPos.xz * 1.1 + v_worldPos.y * 0.4);
            albedo = vec3(0.036, 0.026, 0.019) * woodN;
            rough = 0.82;
            specBoost = 0.20;
        }
    } else {
        // Harbor weathered granite/slate seawall quay promenade (extra=0) & dark armored coastal breakwater (extra=1)
        if (extra < 0.5) {
            float blockN = 0.84 + 0.30 * vnoise(v_worldPos.xz * 0.38);
            float seam = smoothstep(0.06, 0.16, abs(sin(v_uv.x * 0.55))) * smoothstep(0.06, 0.16, abs(sin(v_uv.y * 0.55)));
            albedo = mix(vec3(0.052, 0.052, 0.050), vec3(0.098, 0.096, 0.090), seam) * blockN;
            rough = 0.78;
            specBoost = 0.24;
        } else {
            // Wet coastal basalt/granite riprap breakwater boulders
            float rockN = 0.65 + 0.70 * vnoise(v_worldPos.xz * 0.42);
            float wetZone = 1.0 - smoothstep(0.0, 1.8, v_worldPos.y);
            albedo = mix(vec3(0.068, 0.072, 0.075), vec3(0.028, 0.032, 0.036), wetZone) * rockN;
            rough = mix(0.84, 0.32, wetZone);
            specBoost = mix(0.22, 0.88, wetZone);
        }
    }

    vec3 V = normalize(u_camPos - v_worldPos);
    vec3 H = normalize(u_sunDir + V);
    float nDotL = max(dot(N, u_sunDir), 0.0);
    float nDotV = max(dot(N, V), 0.001);
    float nDotH = max(dot(N, H), 0.0);
    float vDotH = max(dot(V, H), 0.0);
    float a = rough * rough;
    float a2 = a * a;
    float denom = nDotH * nDotH * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159 * denom * denom + 1e-4);
    float F = 0.04 + 0.96 * pow(1.0 - vDotH, 5.0);
    float kG = (rough + 1.0) * (rough + 1.0) * 0.125;
    float G = (nDotV / (nDotV * (1.0 - kG) + kG)) * (nDotL / (nDotL * (1.0 - kG) + kG));
    float spec = (D * F * G) / (4.0 * nDotV * nDotL + 0.001);

    float cldShadow = sampleCloudShadow(v_worldPos, u_sunDir, u_time);
    float skyWrap = 0.5 + 0.5 * N.y;
    vec3 col;
    if (u_isDay > 0.5) {
        vec3 sunIrr = vec3(2.55, 2.10, 1.52) * nDotL * cldShadow;
        vec3 skyIrr = vec3(0.24, 0.42, 0.72) * skyWrap * (0.55 + 0.45 * cldShadow);
        vec3 bounce = vec3(0.12, 0.14, 0.09) * (1.0 - skyWrap);
        col = albedo * (sunIrr + skyIrr + bounce) + vec3(1.25, 1.08, 0.88) * spec * nDotL * cldShadow * specBoost;
    } else {
        vec3 moonIrr = vec3(0.14, 0.22, 0.36) * nDotL * cldShadow;
        vec3 skyIrr = vec3(0.022, 0.042, 0.082) * skyWrap;
        col = albedo * (moonIrr + skyIrr) + vec3(0.38, 0.56, 0.78) * spec * nDotL * cldShadow * specBoost * 0.75;
    }

    if (u_lightCount > 0) {
        col += albedo * evalPointLights(v_worldPos, N, V, rough, specBoost * 0.35, u_lightCount, u_lightPos, u_lightCol) * (u_isDay > 0.5 ? 0.18 : 1.0);
    }
    col += emissive;
    col = applyAerialFog(col, v_worldPos, u_camPos, u_sunDir, u_isDay, u_time);
    fragColor = vec4(col, 1.0);
}`);

    // --- PASS 5: INSTANCED 2D DIORAMA SPRITES AS Y-AXIS 3D BILLBOARDS WITH REAL 3D PBR LIGHTING ---
    const spriteProg = createProgram(
GLSL_COMMON + `
in vec2 a_quad;
in vec4 a_posScale;
in vec4 a_uvRect;
in vec4 a_meta;
uniform mat4 u_vp;
uniform vec3 u_camRight;
uniform vec3 u_camUp;
uniform vec3 u_camFwd;
out vec2 v_uv;
out vec2 v_local;
out vec3 v_worldPos;
out vec4 v_meta;
out vec4 v_uvRect;
out vec3 v_right;
out vec3 v_up;
out vec3 v_front;

void main() {
    vec3 upAxis = normalize(mix(vec3(0.0, 1.0, 0.0), u_camUp, 0.24));
    vec3 rightAxis = normalize(vec3(u_camRight.x, 0.0, u_camRight.z));
    bool isBoat = abs(a_meta.y - 3.0) < 0.5;
    vec3 xAxis = rightAxis;
    float yShift = 0.0;
    float wScale = a_posScale.w;
    if (isBoat) {
        // Align boat hull axis directly to its live 3D heading (a_meta.w = radians) while keeping mast/cabin upright!
        vec3 boatFwd = vec3(cos(a_meta.w), 0.0, sin(a_meta.w));
        float sideAmt = dot(boatFwd, rightAxis);
        float sgn = sideAmt >= 0.0 ? 1.0 : -1.0;
        float edgeGuard = 1.0 - smoothstep(0.0, 0.40, abs(sideAmt));
        xAxis = normalize(mix(boatFwd, rightAxis * sgn, edgeGuard * 0.48));
        // Level the painted 3/4-view bow-down keel horizontally onto the 3D water plane
        yShift = (a_quad.x * 0.26 - 0.11) * a_meta.x;
        wScale *= 1.12;
    }
    vec3 frontAxis = normalize(cross(xAxis, upAxis));
    if (dot(frontAxis, -u_camFwd) < 0.0) frontAxis = -frontAxis;
    vec3 worldPos = a_posScale.xyz
        + xAxis  * (a_quad.x * wScale)
        + upAxis * (a_quad.y * a_meta.x + yShift);
    v_worldPos = worldPos;
    v_local = vec2(a_quad.x + 0.5, a_quad.y);
    float flipU = isBoat ? 0.0 : (a_meta.w > 0.5 ? 1.0 : 0.0);
    float u = mix(a_uvRect.x, a_uvRect.z, flipU > 0.5 ? (1.0 - v_local.x) : v_local.x);
    float v = mix(a_uvRect.w, a_uvRect.y, v_local.y);
    v_uv = vec2(u, v);
    v_meta = a_meta;
    v_uvRect = a_uvRect;
    v_right = xAxis;
    v_up = upAxis;
    v_front = frontAxis;
    gl_Position = u_vp * vec4(worldPos, 1.0);
}`,
GLSL_COMMON + `
in vec2 v_uv;
in vec2 v_local;
in vec3 v_worldPos;
in vec4 v_meta;
in vec4 v_uvRect;
in vec3 v_right;
in vec3 v_up;
in vec3 v_front;
uniform sampler2D u_atlasTex;
uniform vec3 u_camPos;
uniform vec3 u_sunDir;
uniform float u_isDay;
uniform float u_time;
uniform int u_lightCount;
uniform vec4 u_lightPos[MAX_PT_LIGHTS];
uniform vec4 u_lightCol[MAX_PT_LIGHTS];
out vec4 fragColor;

void main() {
    vec4 tex = texture(u_atlasTex, v_uv);
    if (tex.a < 0.85) discard;
    vec3 cleanRgb = tex.rgb;
    if (v_meta.y < 0.5) {
        float cMax = max(cleanRgb.r, max(cleanRgb.g, cleanRgb.b));
        float cMin = min(cleanRgb.r, min(cleanRgb.g, cleanRgb.b));
        float sat = cMax - cMin;
        float lumTex = dot(cleanRgb, vec3(0.299, 0.587, 0.114));
        if (sat < 0.16 && lumTex > 0.44) discard;
        if (tex.a < 0.99 && lumTex > 0.42) cleanRgb *= 0.65;
    }

    vec3 albedo = pow(max(cleanRgb, vec3(0.0)), vec3(2.2));
    float varTone = 0.90 + 0.20 * v_meta.z;
    albedo *= varTone;

    // Clamped 2-tap sprite micro-relief gradient (zero atlas bleed) for architectural walls, shingles & bark
    vec2 duv = vec2(0.0022, 0.0032);
    vec2 uvR = vec2(min(v_uv.x + duv.x, v_uvRect.z), v_uv.y);
    vec2 uvU = vec2(v_uv.x, max(v_uv.y - duv.y, v_uvRect.y));
    float lumC = dot(cleanRgb, vec3(0.299, 0.587, 0.114));
    float lumR = dot(texture(u_atlasTex, uvR).rgb, vec3(0.299, 0.587, 0.114));
    float lumU = dot(texture(u_atlasTex, uvU).rgb, vec3(0.299, 0.587, 0.114));
    float flipSign = (abs(v_meta.y - 3.0) < 0.5) ? 1.0 : (v_meta.w > 0.5 ? -1.0 : 1.0);
    float bumpX = clamp((lumC - lumR) * 2.2 * flipSign, -0.45, 0.45);
    float bumpY = clamp((lumC - lumU) * 2.2, -0.45, 0.45);

    // Reconstruct 3D world-space normal N matching each diorama object's physical volume
    vec3 N;
    float rough = 0.84;
    float specBoost = 0.22;
    if (v_meta.y < 0.5) {
        // Trees: rounded/conical botanical crown normal
        float nx = (v_local.x - 0.5) * 1.65 + bumpX * 0.55;
        float ny = (v_local.y - 0.34) * 1.45 + bumpY * 0.45;
        float nz = 0.62;
        N = normalize(v_right * nx + v_up * ny + v_front * nz);
        rough = 0.88;
        specBoost = 0.10;
    } else if (v_meta.y < 1.5) {
        // Buildings: crisp architectural facade left/right planes + pitched upper roof slope + timber/shingle micro-bump
        float roofMask = smoothstep(0.36, 0.72, v_local.y);
        float wallTurn = clamp((v_local.x - 0.5) * 2.1, -0.88, 0.88);
        float nx = mix(wallTurn, wallTurn * 0.55, roofMask) + bumpX * 0.48;
        float ny = mix(-0.06, 0.94, roofMask) + bumpY * 0.42;
        float nz = mix(0.76, 0.52, roofMask);
        N = normalize(v_right * nx + v_up * ny + v_front * nz);

        // Solar-panel roofs & greenhouse glass catch glossy GGX sun/moon glints!
        float coolGlass = clamp((cleanRgb.b * 1.15 + cleanRgb.g * 0.45 - cleanRgb.r * 1.35) * 2.4, 0.0, 1.0);
        float roofGlass = coolGlass * smoothstep(0.24, 0.65, v_local.y);
        rough = mix(0.80, 0.22, roofGlass);
        specBoost = mix(0.24, 1.15, roofGlass);
    } else {
        // Camp props, boats, and flying drones: domed/hull 3D volume
        float nx = (v_local.x - 0.5) * 1.35 + bumpX * 0.40;
        float ny = mix(0.10, 0.82, v_local.y) + bumpY * 0.35;
        float nz = 0.72;
        N = normalize(v_right * nx + v_up * ny + v_front * nz);
        rough = v_meta.y > 3.5 ? 0.36 : 0.68;
        specBoost = v_meta.y > 3.5 ? 0.85 : 0.38;
    }

    // Pre-baked 3D terrain mountain shadow + 1-tap live volumetric cloud shadow!
    vec2 wp = v_worldPos.xz;
    float hillShadow = v_meta.y > 3.5 ? 1.0 : sampleTerrainShade(wp).b;
    float cldShadow = sampleCloudShadow(v_worldPos, u_sunDir, u_time);
    float sunVis = hillShadow * cldShadow;

    float baseAO = mix(0.62, 1.0, smoothstep(0.0, 0.20, v_local.y));
    if (v_meta.y > 3.5) baseAO = 1.0;

    // Cook-Torrance GGX specular + Half-Lambert/Lambertian directional PBR lighting
    vec3 V = normalize(u_camPos - v_worldPos);
    vec3 H = normalize(u_sunDir + V);
    float nDotL = max(dot(N, u_sunDir), 0.0);
    float nDotLWrap = max(0.0, (dot(N, u_sunDir) + 0.16) / 1.16);
    float nDotV = max(dot(N, V), 0.001);
    float nDotH = max(dot(N, H), 0.0);
    float vDotH = max(dot(V, H), 0.0);

    float a = rough * rough;
    float a2 = a * a;
    float denom = nDotH * nDotH * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159 * denom * denom + 1e-4);
    float F = 0.04 + 0.96 * pow(1.0 - vDotH, 5.0);
    float kG = (rough + 1.0) * (rough + 1.0) * 0.125;
    float G = (nDotV / (nDotV * (1.0 - kG) + kG)) * (nDotL / (nDotL * (1.0 - kG) + kG));
    float spec = (D * F * G) / (4.0 * nDotV * nDotL + 0.001);

    float skyWrap = 0.5 + 0.5 * N.y;
    vec3 col;
    if (u_isDay > 0.5) {
        vec3 sunIrr = vec3(2.30, 1.98, 1.54) * mix(nDotL, nDotLWrap, 0.35) * sunVis;
        vec3 skyIrr = vec3(0.32, 0.48, 0.74) * skyWrap * (0.58 + 0.42 * cldShadow);
        vec3 bounce = vec3(0.15, 0.17, 0.11) * (1.0 - skyWrap);
        col = albedo * (sunIrr + skyIrr + bounce) * baseAO
            + vec3(1.22, 1.08, 0.90) * spec * nDotL * sunVis * specBoost;
        if (u_lightCount > 0) {
            col += albedo * evalPointLights(v_worldPos, N, V, rough, specBoost * 0.35, u_lightCount, u_lightPos, u_lightCol) * 0.20;
        }
    } else {
        vec3 moonIrr = vec3(0.15, 0.23, 0.36) * mix(nDotL, nDotLWrap, 0.40) * sunVis;
        vec3 skyIrr = vec3(0.024, 0.045, 0.084) * skyWrap;
        vec3 groundBounce = vec3(0.012, 0.016, 0.022) * (1.0 - skyWrap);
        col = albedo * (moonIrr + skyIrr + groundBounce) * baseAO
            + vec3(0.38, 0.56, 0.78) * spec * nDotL * sunVis * specBoost * 0.72;

        // Real 3D local settlement, campfire, greenhouse, and spire point lights illuminating buildings & trees!
        if (u_lightCount > 0) {
            col += albedo * evalPointLights(v_worldPos, N, V, rough, specBoost * 0.45, u_lightCount, u_lightPos, u_lightCol);
        }

        // Self-emissive warm hearth windows, firepits & greenhouse glow inside the sprite art
        float warmth = max(0.0, tex.r - tex.b * 1.10) * smoothstep(0.30, 0.70, tex.r);
        if (v_meta.y > 0.5 && v_meta.y < 3.5 && warmth > 0.07) {
            float flicker = 0.86 + 0.14 * sin(u_time * 7.5 + v_meta.z * 40.0);
            float wBoost = (v_meta.y > 1.5 && v_meta.y < 2.5) ? 2.5 : 1.75;
            col += vec3(3.0, 1.55, 0.52) * warmth * flicker * wBoost;
        }
        // Self-emissive solarpunk emerald-cyan spire crystals & drone telemetry LEDs
        float cyanGlow = max(0.0, tex.g + tex.b - tex.r * 1.55) * smoothstep(0.42, 0.82, tex.g);
        if ((v_meta.y > 0.5 && v_meta.y < 1.5 || v_meta.y > 3.5) && cyanGlow > 0.14) {
            col += vec3(0.42, 2.15, 1.52) * cyanGlow;
        }
    }

    col = applyAerialFog(col, v_worldPos, u_camPos, u_sunDir, u_isDay, u_time);
    fragColor = vec4(col, 1.0);
}`);

    // --- PASS 5B: INSTANCED 3D FLOATING WISPY CAMPFIRE SMOKE PLUMES ---
    const smokeProg = createProgram(
GLSL_COMMON + `
in vec2 a_quad;
in vec4 a_posRad;   // xyz = 3D world pos, w = puff radius
in vec4 a_smokeMeta; // x = age (0..1), y = seed, z = alphaScale, w = fireGlow
uniform mat4 u_vp;
uniform vec3 u_camRight;
uniform vec3 u_camUp;
out vec2 v_uv;
out vec3 v_worldPos;
out vec4 v_meta;

void main() {
    vec3 worldPos = a_posRad.xyz
        + u_camRight * (a_quad.x * a_posRad.w)
        + u_camUp    * (a_quad.y * a_posRad.w);
    v_worldPos = worldPos;
    v_uv = a_quad;
    v_meta = a_smokeMeta;
    gl_Position = u_vp * vec4(worldPos, 1.0);
}`,
GLSL_COMMON + `
in vec2 v_uv;
in vec3 v_worldPos;
in vec4 v_meta;
uniform vec3 u_camPos;
uniform vec3 u_sunDir;
uniform float u_isDay;
uniform float u_time;
out vec4 fragColor;

void main() {
    float r2 = dot(v_uv, v_uv);
    if (r2 > 1.0) discard;

    float age = v_meta.x;
    float seed = v_meta.y;
    float alphaScale = v_meta.z;
    float fireGlow = v_meta.w;

    // Gentle rotation + 2-octave wispy smoke turbulence so puffs curl organically (zero hard circles!)
    float ang = seed * 6.283 + age * 1.45;
    float cs = cos(ang), sn = sin(ang);
    vec2 ruv = vec2(v_uv.x * cs - v_uv.y * sn, v_uv.x * sn + v_uv.y * cs);
    float n1 = vnoise(ruv * 2.35 + vec2(seed * 13.7, -age * 1.6));
    float n2 = vnoise(ruv * 5.10 + vec2(-age * 2.1, seed * 29.3));
    float wisp = n1 * 0.64 + n2 * 0.36;

    float radial = pow(max(1.0 - r2, 0.0), 1.65);
    float density = radial * smoothstep(0.24, 0.78, wisp + 0.16 * (1.0 - r2));
    if (density < 0.01) discard;

    float fadeIn = smoothstep(0.0, 0.14, age);
    float fadeOut = pow(max(1.0 - age, 0.0), 1.38);
    float dist = length(v_worldPos - u_camPos);
    float distFade = 1.0 - smoothstep(2800.0, 4400.0, dist);
    float alpha = clamp(density * fadeIn * fadeOut * distFade * alphaScale, 0.0, 0.56);
    if (alpha < 0.006) discard;

    float cldShadow = sampleCloudShadow(v_worldPos, u_sunDir, u_time);
    float litTop = clamp(0.55 + 0.45 * v_uv.y, 0.25, 1.0);
    vec3 col;
    if (u_isDay > 0.5) {
        // Pale cool-warm sunlit woodsmoke drifting in crisp mountain air
        vec3 baseSmoke = mix(vec3(0.44, 0.50, 0.58), vec3(0.86, 0.88, 0.90), litTop);
        col = baseSmoke * (0.58 + 0.48 * cldShadow);
    } else {
        // Soft moonlit woodsmoke with warm orange firelight under-glow near the campfire!
        vec3 moonSmoke = mix(vec3(0.055, 0.082, 0.125), vec3(0.14, 0.19, 0.26), litTop) * (0.65 + 0.35 * cldShadow);
        vec3 underFire = vec3(1.45, 0.68, 0.22) * exp(-age * 4.2) * (1.0 - 0.55 * clamp(v_uv.y * 0.5 + 0.5, 0.0, 1.0)) * fireGlow;
        col = moonSmoke + underFire;
    }

    col = applyAerialFog(col, v_worldPos, u_camPos, u_sunDir, u_isDay, u_time);
    fragColor = vec4(col, alpha);
}`);

    // --- PASS 6: TRUE 3D GAUSSIAN ANTI-ALIASED CATENARY MESH CABLES & OPTICAL LASERS ---
    const lineProg = createProgram(
`#version 300 es
precision highp float;
in vec3 a_pos;
in vec4 a_col;
in float a_across;
uniform mat4 u_vp;
out vec4 v_col;
out float v_across;
void main() {
    v_col = a_col;
    v_across = a_across;
    gl_Position = u_vp * vec4(a_pos, 1.0);
}`,
`#version 300 es
precision highp float;
in vec4 v_col;
in float v_across;
out vec4 fragColor;
void main() {
    float g = exp(-v_across * v_across * 5.2);
    float core = exp(-v_across * v_across * 16.0);
    float a = v_col.a * g;
    if (a < 0.004) discard;
    fragColor = vec4(v_col.rgb * (0.65 + 0.55 * core), a);
}`);

    // --- PASS 6A: INSTANCED 3D HDR NAVIGATION LIGHTS & STROBES (DRONES & BOATS!) ---
    const beaconProg = createProgram(
GLSL_COMMON + `
in vec2 a_quad;
in vec4 a_posRad;  // xyz = world pos, w = base radius
in vec4 a_colInt;  // rgb = HDR color, w = intensity
uniform mat4 u_vp;
uniform vec3 u_camPos;
uniform vec3 u_camRight;
uniform vec3 u_camUp;
out vec2 v_uv;
out vec4 v_col;

void main() {
    float dist = length(a_posRad.xyz - u_camPos);
    // Gentle distance compensation keeps pinpoint nav lights readable even from ALT=950!
    float rad = a_posRad.w * (1.0 + dist * 0.00058);
    vec3 worldPos = a_posRad.xyz
        + u_camRight * (a_quad.x * rad)
        + u_camUp    * (a_quad.y * rad);
    v_uv = a_quad;
    v_col = a_colInt;
    gl_Position = u_vp * vec4(worldPos, 1.0);
}`,
`#version 300 es
precision highp float;
in vec2 v_uv;
in vec4 v_col;
out vec4 fragColor;

void main() {
    float r2 = dot(v_uv, v_uv);
    if (r2 > 1.0) discard;
    // Crisp incandescent pinpoint LED core + smooth continuous optical glow (zero bloom ghosting!)
    float core = exp(-r2 * 26.0);
    float halo = pow(1.0 - r2, 2.8) * 0.55;
    vec3 col = (v_col.rgb * halo + mix(v_col.rgb, vec3(1.0, 0.98, 0.95), 0.65) * core * 1.15) * v_col.w;
    float alpha = clamp((halo + core) * v_col.w, 0.0, 1.0);
    fragColor = vec4(col, alpha);
}`);

    // --- PASS 6B: FLIGHT-SIM 3D VOLUMETRIC CLOUDS (NUBIS PERLIN-WORLEY 3D TEXTURES + MULTI-SCATTERING + GOD RAYS + NIGHT DOMES) ---
    const cloudDeckProg = createProgram(
`#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
}`,
GLSL_COMMON + `
in vec2 v_uv;
uniform mat4 u_invVP;
uniform vec3 u_camPos;
uniform vec3 u_sunDir;
uniform float u_isDay;
uniform float u_time;
uniform highp sampler3D u_cloudBase3D;
uniform highp sampler3D u_cloudDetail3D;
uniform int u_cloudSteps;
uniform int u_lightCount;
uniform vec4 u_lightPos[MAX_PT_LIGHTS];
uniform vec4 u_lightCol[MAX_PT_LIGHTS];
out vec4 fragColor;

const float CLOUD_BOT = 165.0;
const float CLOUD_TOP = 285.0;
const float CLOUD_H   = CLOUD_TOP - CLOUD_BOT;

float remap01(float v, float lo, float hi) {
    return clamp((v - lo) / max(hi - lo, 1e-4), 0.0, 1.0);
}

// True Henyey-Greenstein phase function + Flight-Sim Dual-Lobe blend (forward silver-lining + top-down creamy lobe)
float hgPhaseFn(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.02), 1.5));
}

float dualLobeHG(float cosTheta, float eccScale) {
    float fwd = hgPhaseFn(cosTheta, 0.76 * eccScale);
    float bck = hgPhaseFn(cosTheta, -0.25 * eccScale);
    return mix(bck, fwd, 0.54) * 2.85;
}

// Nubis / MSFS 3D Volumetric Cloud Density: Crisp 3D Cauliflower Cumulus Domes + 3D Detail Edge Erosion!
float sampleCloudVol(vec3 p, float t, bool withDetail) {
    float hNorm = (p.y - CLOUD_BOT) / CLOUD_H;
    if (hNorm <= 0.001 || hNorm >= 0.999) return 0.0;

    // Wind drift & altitude wind shear tilt cumulus towers organically downwind
    vec2 wind = vec2(t * 14.0, t * 5.5);
    vec2 shear = vec2(hNorm * 22.0, hNorm * 8.5);
    vec2 xz = p.xz - wind + shear;
    vec2 wth = sampleCloudWeather(p.xz + shear, t);
    float cov = wth.x;
    if (cov <= 0.004) return 0.0;
    float cType = wth.y;

    // Cloud-type vertical silhouette: flat condensation base + rounded cumulus humilis / congestus domes
    float topH = mix(0.58, 1.0, cType);
    float hGrad = smoothstep(0.0, 0.14, hNorm) * (1.0 - smoothstep(topH * 0.42, topH, hNorm));
    if (hGrad <= 0.002) return 0.0;

    // Hardware trilinear 3D Perlin-Worley cauliflower volume (sculpted multi-turret tops, never flat plateaus!)
    vec3 uvwBase = vec3(xz.x * 0.0028, hNorm * 1.10, xz.y * 0.0028);
    vec4 baseS = texture(u_cloudBase3D, uvwBase);
    float worley3 = dot(baseS.gba, vec3(0.56, 0.28, 0.16));
    float billow3D = mix(baseS.r, worley3, 0.58);
    float hCarve = mix(0.24, 0.80, hNorm);
    float baseCloud = smoothstep(hCarve, hCarve + 0.22, cov * 0.74 + billow3D * 0.68) * hGrad;
    if (baseCloud <= 0.003) return 0.0;

    if (!withDetail) return baseCloud;

    // High-frequency 3D Worley + curl turbulence erosion (carves bumpy cauliflower florets even across thick cloud tops!)
    vec3 uvwDet = vec3(xz.x * 0.0084, hNorm * 2.75 - t * 0.006, xz.y * 0.0084);
    vec4 detS = texture(u_cloudDetail3D, uvwDet);
    vec3 curlShift = vec3(detS.a - 0.5, (detS.r - 0.5) * 0.35, detS.g - 0.5) * 0.15 * (1.0 - hNorm * 0.30);
    vec3 detErode = texture(u_cloudDetail3D, uvwDet + curlShift).rgb;
    float highFbm = dot(detErode, vec3(0.56, 0.28, 0.16));
    float erodeAmt = (1.0 - highFbm) * mix(0.36, 0.30, hNorm) * (1.0 - baseCloud * 0.28);
    return remap01(baseCloud, erodeAmt, 0.94);
}

void main() {
    vec4 ndcFar = vec4(v_uv * 2.0 - 1.0, 1.0, 1.0);
    vec4 wp = u_invVP * ndcFar;
    vec3 rd = normalize(wp.xyz / wp.w - u_camPos);
    if (rd.y >= -0.02 || u_camPos.y < 190.0) discard;

    float tTop = max((CLOUD_TOP - u_camPos.y) / rd.y, 0.0);
    float tBot = min((CLOUD_BOT - u_camPos.y) / rd.y, 5600.0);
    if (tBot <= tTop) discard;

    // Interleaved Gradient Noise (IGN) eliminates volumetric raymarch slicing
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy + vec2(fract(u_time) * 7.0), vec2(0.06711056, 0.00583715))));
    int maxSteps = max(u_cloudSteps, 12);
    float baseDt = (tBot - tTop) / float(maxSteps);
    float tRay = tTop + baseDt * jitter;
    float trans = 1.0;
    vec3 acc = vec3(0.0);
    float cosTheta = dot(rd, u_sunDir);

    // Pre-compute Night cloud underbelly city skyglow ONCE per pixel!
    vec3 cloudUnderGlow = vec3(0.0);
    if (u_isDay < 0.5 && u_lightCount > 0) {
        vec3 pCloudMid = u_camPos + rd * ((tTop + tBot) * 0.5);
        for (int li = 0; li < MAX_PT_LIGHTS; li++) {
            if (li >= u_lightCount) break;
            vec3 toL = u_lightPos[li].xyz - pCloudMid;
            float rMax = u_lightPos[li].w * 2.35;
            float d2 = dot(toL, toL);
            if (d2 >= rMax * rMax) continue;
            float uL = sqrt(d2) / max(rMax, 1.0);
            float win = clamp(1.0 - uL * uL, 0.0, 1.0);
            cloudUnderGlow += u_lightCol[li].rgb * (u_lightCol[li].w * win * win * 0.14);
        }
    }

    // Subtle high-altitude wispy ice-crystal cirrus layer (y = 395) for authentic flight-sim altitude depth!
    vec3 cirrusPremul = vec3(0.0);
    float cirrusA = 0.0;
    if (u_camPos.y > 410.0) {
        float tCir = (395.0 - u_camPos.y) / rd.y;
        if (tCir > 0.0 && tCir < 4800.0) {
            vec3 pCir = u_camPos + rd * tCir;
            vec2 cWind = vec2(u_time * 20.0, u_time * 7.0);
            vec2 cq = (pCir.xz - cWind) * vec2(0.00072, 0.00185);
            vec2 cw = vec2(fbm2(cq * 2.1 + vec2(4.2, -1.9)), fbm2(cq * 2.1 + vec2(-6.3, 8.1))) - 0.5;
            float cStr = smoothstep(0.65, 0.90, fbm3(cq + cw * 0.65));
            float cFade = 1.0 - smoothstep(2600.0, 4800.0, tCir);
            cirrusA = cStr * cFade * (u_isDay > 0.5 ? 0.048 : 0.022);
            vec3 cCol = u_isDay > 0.5 ? vec3(1.18, 1.14, 1.08) : vec3(0.05, 0.08, 0.14);
            cirrusPremul = cCol * cirrusA;
        }
    }

    // Adaptive coarse-to-fine 3D volumetric raymarch integrated at FULL physical density for crisp 3D volume lighting!
    bool inCloud = false;
    int zeroRun = 0;
    for (int i = 0; i < 24; i++) {
        if (i >= maxSteps || tRay >= tBot || trans < 0.04) break;
        float stepDt = inCloud ? baseDt : baseDt * 1.8;
        vec3 p = u_camPos + rd * tRay;
        float d = sampleCloudVol(p, u_time, inCloud);
        if (d > 0.005) {
            if (!inCloud) {
                tRay = max(tTop, tRay - baseDt * 0.85);
                p = u_camPos + rd * tRay;
                d = sampleCloudVol(p, u_time, true);
                inCloud = true;
                zeroRun = 0;
                stepDt = baseDt;
            }
            if (d > 0.005) {
                zeroRun = 0;
                // 4-step exponentially-spaced sun cone-march for dramatic 3D cauliflower self-shadowing!
                float tau = 0.0;
                tau += sampleCloudVol(p + u_sunDir * 7.0,   u_time, true)  * 8.0;
                tau += sampleCloudVol(p + u_sunDir * 19.0,  u_time, false) * 14.0;
                tau += sampleCloudVol(p + u_sunDir * 38.0,  u_time, false) * 22.0;
                tau += sampleCloudVol(p + u_sunDir * 72.0,  u_time, false) * 34.0;
                tau *= 0.095;

                // Top-down crevice ambient occlusion (sculpts rich cool-blue shadows between cauliflower turrets!)
                float dAbove = sampleCloudVol(p + vec3(0.0, 16.0, 0.0), u_time, false);
                float hNorm = clamp((p.y - CLOUD_BOT) / CLOUD_H, 0.0, 1.0);
                float skyAO = clamp(1.0 - dAbove * 0.65, 0.34, 1.0) * mix(0.30, 1.0, smoothstep(0.0, 0.55, hNorm));

                // Wrenninge / Hillaire 3-Octave Multi-Scattering + Dual-Lobe Henyey-Greenstein (unrolled for fast HLSL compile!)
                float multiScatter = exp(-tau) * dualLobeHG(cosTheta, 1.0)
                    + 0.42 * exp(-tau * 0.40) * dualLobeHG(cosTheta, 0.52)
                    + 0.176 * exp(-tau * 0.16) * dualLobeHG(cosTheta, 0.27);
                // Nubis "Powder Sugar" bright billow rim + crisp sunlit silver edge
                float powder = 1.0 - 0.48 * exp(-d * 4.5);
                float silverRim = (1.0 - d) * d * 2.8 * exp(-tau * 1.8);
                float sunEnergy = multiScatter * powder;

                vec3 rad;
                if (u_isDay > 0.5) {
                    // Bright creamy sunlit cauliflower tops + deep cool slate-blue shadowed undersides & crevices!
                    vec3 sunCol = vec3(1.95, 1.70, 1.38) * sunEnergy + vec3(0.85, 0.74, 0.58) * silverRim;
                    vec3 skyAmb = mix(vec3(0.055, 0.125, 0.295), vec3(0.28, 0.46, 0.76), hNorm) * skyAO;
                    vec3 gndBounce = vec3(0.07, 0.10, 0.06) * (1.0 - hNorm) * 0.35;
                    rad = sunCol + skyAmb + gndBounce;
                } else {
                    vec3 moonCol = vec3(0.085, 0.135, 0.230) * sunEnergy + vec3(0.035, 0.055, 0.085) * silverRim;
                    vec3 skyAmb = mix(vec3(0.004, 0.010, 0.026), vec3(0.016, 0.035, 0.072), hNorm) * skyAO;
                    rad = moonCol + skyAmb + cloudUnderGlow * (1.0 - hNorm * 0.72);
                }

                // Full physical Beer-Lambert step integration (zero grain + crisp 3D depth!)
                float ext = exp(-d * stepDt * 0.078);
                acc += trans * (1.0 - ext) * rad;
                trans *= ext;
            }
        } else if (inCloud) {
            zeroRun++;
            if (zeroRun >= 3) inCloud = false;
        }
        tRay += stepDt;
    }

    float cov = 1.0 - trans;
    float farFade = 1.0 - smoothstep(3200.0, 5600.0, tTop);
    // Clean composite-time translucency: keeps 100% crisp 3D flight-sim cauliflower shading while staying airy & see-through!
    float cloudA = smoothstep(0.02, 0.95, cov) * farFade * (u_isDay > 0.5 ? 0.34 : 0.18);
    vec3 cloudPremul = cov > 0.004 ? (acc / cov) * cloudA : vec3(0.0);

    // Combine subtle high-altitude cirrus over the 3D cumulus deck
    vec3 finalCloudPremul = cirrusPremul + cloudPremul * (1.0 - cirrusA);
    float finalCloudA = cirrusA + cloudA * (1.0 - cirrusA);

    // Sub-cloud volumetric atmosphere pass (luminous Day crepuscular sunbeams OR analytical Night city skyglow domes!)
    vec3 volAdd = vec3(0.0);
    float tSubStart = tBot;
    float tSubEnd = min((8.0 - u_camPos.y) / rd.y, 4600.0);
    if (tSubEnd > tSubStart) {
        if (u_isDay > 0.5) {
            const int GSTEPS = 5;
            float gdt = (tSubEnd - tSubStart) / float(GSTEPS);
            float tG = tSubStart + gdt * jitter;
            float gPhase = 0.42 + 0.58 * pow(max(cosTheta * 0.5 + 0.5, 0.0), 4.0);
            float shaftAcc = 0.0;
            for (int i = 0; i < GSTEPS; i++) {
                vec3 p = u_camPos + rd * tG;
                float gY = sampleTerrain(p.xz).x;
                if (p.y <= gY) break;
                float mist = exp(-max(p.y, 0.0) * 0.015);
                float cVis = sampleCloudShadow(p, u_sunDir, u_time);
                float mVis = sampleTerrainShade(p.xz).b;
                shaftAcc += mist * cVis * mVis;
                tG += gdt;
            }
            float subFade = 1.0 - smoothstep(2600.0, 4600.0, tSubStart);
            volAdd = vec3(0.36, 0.27, 0.14) * (shaftAcc / float(GSTEPS)) * gPhase * subFade * (1.0 - finalCloudA) * 0.32;
        } else if (u_lightCount > 0) {
            vec3 domeAcc = vec3(0.0);
            for (int li = 0; li < MAX_PT_LIGHTS; li++) {
                if (li >= u_lightCount) break;
                vec3 lp = u_lightPos[li].xyz + vec3(0.0, 14.0, 0.0);
                float rMax = u_lightPos[li].w * 1.18;
                float tClose = clamp(dot(lp - u_camPos, rd), tSubStart, tSubEnd);
                vec3 pClose = u_camPos + rd * tClose;
                vec3 diff = lp - pClose;
                float d2 = dot(diff, diff);
                if (d2 >= rMax * rMax) continue;
                float uL = sqrt(d2) / max(rMax, 1.0);
                float win = clamp(1.0 - uL * uL, 0.0, 1.0);
                domeAcc += u_lightCol[li].rgb * (u_lightCol[li].w * (win * win * win) * 0.034);
            }
            volAdd = domeAcc * (1.0 - finalCloudA);
        }
    }

    if (finalCloudA <= 0.002 && dot(volAdd, volAdd) <= 0.00001) {
        fragColor = vec4(0.0);
        return;
    }
    fragColor = vec4(finalCloudPremul + volAdd, finalCloudA);
}`);

    // --- PASS 6C: SMOOTH HALF-RES VOLUMETRIC CLOUD COMPOSITE BLIT ---
    const cloudBlitProg = createProgram(
`#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
}`,
`#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_cloudTex;
uniform vec2 u_invCloudRes;
out vec4 fragColor;
void main() {
    // 5-tap soft tent filter upsamples the half-res volumetric cloud buffer seamlessly (zero raymarch dither grain!)
    vec4 c0 = texture(u_cloudTex, v_uv);
    vec4 c1 = texture(u_cloudTex, v_uv + vec2( u_invCloudRes.x,  u_invCloudRes.y) * 0.55);
    vec4 c2 = texture(u_cloudTex, v_uv + vec2(-u_invCloudRes.x,  u_invCloudRes.y) * 0.55);
    vec4 c3 = texture(u_cloudTex, v_uv + vec2( u_invCloudRes.x, -u_invCloudRes.y) * 0.55);
    vec4 c4 = texture(u_cloudTex, v_uv + vec2(-u_invCloudRes.x, -u_invCloudRes.y) * 0.55);
    fragColor = c0 * 0.40 + (c1 + c2 + c3 + c4) * 0.15;
}`);

    // --- PASS 7: CINEMA GPU POST-PROCESSING (TILT-SHIFT DoF, SILKY OPTICAL BLOOM, ACES FILMIC) ---
    const postProg = createProgram(
`#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
}`,
`#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_sceneTex;
uniform vec2 u_resolution;
uniform float u_isDay;
uniform float u_dofEnabled;
out vec4 fragColor;

vec3 acesToneMap(vec3 x) {
    const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
    vec2 uv = v_uv;
    vec2 px = 1.0 / u_resolution;

    float blurRad = 0.0;
    if (u_dofEnabled > 0.5) {
        float focusDist = abs(uv.y - 0.50);
        blurRad = smoothstep(0.24, 0.55, focusDist) * 1.45;
    }

    vec3 col = texture(u_sceneTex, uv).rgb;
    if (blurRad > 0.12) {
        const vec2 K[8] = vec2[8](
            vec2( 1.0,  0.0), vec2(-1.0,  0.0), vec2( 0.0,  1.0), vec2( 0.0, -1.0),
            vec2( 0.7,  0.7), vec2(-0.7,  0.7), vec2( 0.7, -0.7), vec2(-0.7, -0.7)
        );
        col *= 0.28;
        for (int i = 0; i < 8; i++) {
            vec2 o = K[i] * px * blurRad;
            col += texture(u_sceneTex, uv + o).rgb * 0.09;
        }
    }

    // Dual-ring silky optical bloom (tight core + soft atmospheric veiling halo)
    vec3 bloomTight = vec3(0.0);
    vec3 bloomWide = vec3(0.0);
    const vec2 BK[8] = vec2[8](
        vec2( 1.4,  0.0), vec2(-1.4,  0.0), vec2( 0.0,  1.4), vec2( 0.0, -1.4),
        vec2( 2.2,  2.2), vec2(-2.2,  2.2), vec2( 2.2, -2.2), vec2(-2.2, -2.2)
    );
    for (int i = 0; i < 8; i++) {
        vec3 s1 = texture(u_sceneTex, uv + BK[i] * px * 1.35).rgb;
        bloomTight += max(s1 - vec3(0.88), vec3(0.0));
        vec3 s2 = texture(u_sceneTex, uv + BK[i] * px * 3.80).rgb;
        bloomWide += max(s2 - vec3(1.12), vec3(0.0));
    }
    col += bloomTight * (u_isDay > 0.5 ? 0.040 : 0.080) + bloomWide * (u_isDay > 0.5 ? 0.020 : 0.042);

    col = pow(acesToneMap(col), vec3(1.0 / 2.2));
    // Subtle cinematic aerial split-tone grade (cool azure shadows + warm sunlit golden highlights)
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 grade = mix(vec3(0.96, 0.99, 1.04), vec3(1.03, 1.01, 0.96), smoothstep(0.18, 0.78, luma));
    col = clamp(col * (u_isDay > 0.5 ? grade : mix(vec3(0.94, 0.98, 1.05), vec3(1.04, 1.00, 0.94), smoothstep(0.15, 0.70, luma))), 0.0, 1.0);

    // Subtle natural camera-lens vignette
    vec2 vc = (uv - 0.5) * 2.0;
    col *= clamp(1.0 - dot(vc, vc) * 0.11, 0.72, 1.0);

    fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`);

    // ----------------------------------------------------------------------
    // 5. GEOMETRY BUFFERS: 3-TIER CLIPMAP + INSTANCED BILLBOARDS & DECALS
    // ----------------------------------------------------------------------
    function buildGridRing(N, holeHalf) {
        const half = N >> 1;
        const verts = new Float32Array((N + 1) * (N + 1) * 2);
        let vi = 0;
        for (let z = 0; z <= N; z++) {
            for (let x = 0; x <= N; x++) {
                verts[vi++] = x - half;
                verts[vi++] = z - half;
            }
        }
        const idx = [];
        const stride = N + 1;
        for (let z = 0; z < N; z++) {
            const cz = z - half + 0.5;
            for (let x = 0; x < N; x++) {
                const cx = x - half + 0.5;
                if (holeHalf > 0 && Math.abs(cx) < holeHalf && Math.abs(cz) < holeHalf) continue;
                const i0 = z * stride + x;
                const i1 = i0 + 1;
                const i2 = i0 + stride;
                const i3 = i2 + 1;
                idx.push(i0, i1, i2, i1, i3, i2);
            }
        }
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        const vbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const ebo = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        return { vao, count: idx.length };
    }

    // Adaptive 3-tier concentric LOD rings (normals & shadows come from 1024^2 GPU cache -> 45% fewer vertices, identical look!)
    const clipTiers = PERF.isMobile ? [
        { mesh: buildGridRing(108, 0),  step: 16.5 },
        { mesh: buildGridRing(96, 16),  step: 52.0 },
        { mesh: buildGridRing(84, 14),  step: 165.0 },
    ] : [
        { mesh: buildGridRing(148, 0),  step: 12.5 },  // Inner: ±925 world units
        { mesh: buildGridRing(136, 20), step: 37.5 },  // Mid:   hole ±750, outer ±2550
        { mesh: buildGridRing(124, 18), step: 112.0 }, // Far:   hole ±2016, outer ±6944
    ];

    const waterTiers = PERF.isMobile ? [
        { mesh: buildGridRing(28, 0),  step: 58.0 },
        { mesh: buildGridRing(26, 3),  step: 192.0 },
        { mesh: buildGridRing(24, 3),  step: 560.0 },
    ] : [
        { mesh: buildGridRing(44, 0),  step: 38.0 },   // ±836 (flat y=0 plane -> 3x fewer tris, 100% pixel-identical!)
        { mesh: buildGridRing(42, 4),  step: 124.0 },  // hole ±496 (340u overlap > 124u snap!), outer ±2604
        { mesh: buildGridRing(38, 4),  step: 380.0 },  // hole ±1520 (1084u overlap > 380u snap!), outer ±7220
    ];

    // Curved hydrodynamic boat Kelvin wake mesh VAO (pos3 + uv2 + meta2 = 7 floats/vert)
    const MAX_WAKE_VERTS = 16000;
    const wakeVerts = new Float32Array(MAX_WAKE_VERTS * 7);
    const wakeVao = gl.createVertexArray();
    gl.bindVertexArray(wakeVao);
    const wakeBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, wakeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, wakeVerts.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 28, 20);
    gl.bindVertexArray(null);

    // 3D Electrified Rail Loop + Viaduct Bridges + 2 Articulated 5-Car Trains + Waterfront City Marinas VAO (10 floats/vert)
    const MAX_RAIL_VERTS = 68000;
    const railVerts = new Float32Array(MAX_RAIL_VERTS * 10);
    const railVao = gl.createVertexArray();
    gl.bindVertexArray(railVao);
    const railBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, railBuf);
    gl.bufferData(gl.ARRAY_BUFFER, railVerts.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 40, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 40, 32);
    gl.bindVertexArray(null);

    const MAX_DECALS = 22000;
    const decalData = new Float32Array(MAX_DECALS * 8);
    const decalVao = gl.createVertexArray();
    gl.bindVertexArray(decalVao);
    const decalQuadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, decalQuadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,-1, 1,1, -1,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const decalInstBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, decalInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, decalData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    const MAX_SPRITES = 52000;
    const spriteData = new Float32Array(MAX_SPRITES * 12);
    const spriteVao = gl.createVertexArray();
    gl.bindVertexArray(spriteVao);
    const spriteQuadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, spriteQuadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5,0, 0.5,0, -0.5,1, 0.5,0, 0.5,1, -0.5,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const spriteInstBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, spriteInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, spriteData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 48, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 48, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 48, 32);
    gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);

    // Instanced 3D Floating Campfire Smoke Puff VAO
    const MAX_SMOKE_PUFFS = 2400;
    const smokeData = new Float32Array(MAX_SMOKE_PUFFS * 8);
    const smokeVao = gl.createVertexArray();
    gl.bindVertexArray(smokeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, decalQuadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const smokeInstBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, smokeInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, smokeData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    const MAX_LINE_VERTS = 24000;
    const lineVerts = new Float32Array(MAX_LINE_VERTS * 8);
    const lineVao = gl.createVertexArray();
    gl.bindVertexArray(lineVao);
    const lineBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, lineVerts.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);
    gl.bindVertexArray(null);

    // Instanced 3D HDR Navigation Light / Structure Light Billboard VAO (drones, boats, spires & buildings!)
    const MAX_BEACONS = 2800;
    const beaconData = new Float32Array(MAX_BEACONS * 8);
    const beaconVao = gl.createVertexArray();
    gl.bindVertexArray(beaconVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, decalQuadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const beaconInstBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, beaconInstBuf);
    gl.bufferData(gl.ARRAY_BUFFER, beaconData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    const emptyVao = gl.createVertexArray();

    // ----------------------------------------------------------------------
    // 6. HDR OFFSCREEN FBO + HALF-RES CLOUD FBO + GPU-BAKED 3D CLOUD NOISE TEXTURES
    // ----------------------------------------------------------------------
    let fbo = null, fboTex = null, fboDepth = null, fboW = 0, fboH = 0;
    let cloudFbo = null, cloudFboTex = null, cloudW = 0, cloudH = 0;
    const hasFloatFbo = !!gl.getExtension('EXT_color_buffer_float');

    function rebuildFBO(w, h) {
        if (fboW === w && fboH === h && fbo) return;
        fboW = w; fboH = h;
        if (fbo) gl.deleteFramebuffer(fbo);
        if (fboTex) gl.deleteTexture(fboTex);
        if (fboDepth) gl.deleteRenderbuffer(fboDepth);
        if (cloudFbo) gl.deleteFramebuffer(cloudFbo);
        if (cloudFboTex) gl.deleteTexture(cloudFboTex);

        fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        fboTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, fboTex);
        if (hasFloatFbo) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
        } else {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);

        fboDepth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, fboDepth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fboDepth);

        // Half-resolution HDR FBO for flight-sim 3D volumetric cloud raymarching (~3x-5x faster + smooth upsampling!)
        cloudW = Math.max(144, Math.round(w * PERF.cloudScale));
        cloudH = Math.max(90, Math.round(h * PERF.cloudScale));
        cloudFbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, cloudFbo);
        cloudFboTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, cloudFboTex);
        if (hasFloatFbo) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, cloudW, cloudH, 0, gl.RGBA, gl.HALF_FLOAT, null);
        } else {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cloudW, cloudH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cloudFboTex, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    // One-time GPU baker for seamless tileable 3D Perlin-Worley base (64^3) & 3D Worley/Curl erosion (32^3) textures!
    function bakeCloudNoise3DTextures() {
        const bakeProg = createProgram(
`#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 v_uv;
void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
}`,
`#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_zSlice;
uniform float u_mode; // 0 = 64^3 Perlin-Worley Base, 1 = 32^3 Detail/Curl Erosion
out vec4 fragColor;

vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
}

// Seamless periodic 3D gradient Perlin noise
float perlin3DTile(vec3 uvw, float freq) {
    vec3 p = uvw * freq;
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float n000 = dot(hash33(mod(i + vec3(0,0,0), freq)) * 2.0 - 1.0, f - vec3(0,0,0));
    float n100 = dot(hash33(mod(i + vec3(1,0,0), freq)) * 2.0 - 1.0, f - vec3(1,0,0));
    float n010 = dot(hash33(mod(i + vec3(0,1,0), freq)) * 2.0 - 1.0, f - vec3(0,1,0));
    float n110 = dot(hash33(mod(i + vec3(1,1,0), freq)) * 2.0 - 1.0, f - vec3(1,1,0));
    float n001 = dot(hash33(mod(i + vec3(0,0,1), freq)) * 2.0 - 1.0, f - vec3(0,0,1));
    float n101 = dot(hash33(mod(i + vec3(1,0,1), freq)) * 2.0 - 1.0, f - vec3(1,0,1));
    float n011 = dot(hash33(mod(i + vec3(0,1,1), freq)) * 2.0 - 1.0, f - vec3(0,1,1));
    float n111 = dot(hash33(mod(i + vec3(1,1,1), freq)) * 2.0 - 1.0, f - vec3(1,1,1));
    float nx00 = mix(n000, n100, u.x);
    float nx10 = mix(n010, n110, u.x);
    float nx01 = mix(n001, n101, u.x);
    float nx11 = mix(n011, n111, u.x);
    float nxy0 = mix(nx00, nx10, u.y);
    float nxy1 = mix(nx01, nx11, u.y);
    return clamp(mix(nxy0, nxy1, u.z) * 0.72 + 0.5, 0.0, 1.0);
}

// Seamless periodic 3D inverted Worley cellular noise (fluffy 3D cauliflower bubbles!)
float worley3DTile(vec3 uvw, float freq) {
    vec3 p = uvw * freq;
    vec3 id = floor(p);
    vec3 f = fract(p);
    float minD2 = 1.0;
    for (int z = -1; z <= 1; z++) {
        for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
                vec3 off = vec3(float(x), float(y), float(z));
                vec3 cell = mod(id + off + freq, freq);
                vec3 r = off + hash33(cell) - f;
                minD2 = min(minD2, dot(r, r));
            }
        }
    }
    return clamp(1.0 - sqrt(minD2), 0.0, 1.0);
}

void main() {
    vec3 uvw = vec3(v_uv, u_zSlice);
    // Compute 3 periodic Worley octaves in a single loop so ANGLE/HLSL compiles in <1s instead of unrolling 6x27!
    float w[3];
    float f = 4.0;
    for (int k = 0; k < 3; k++) {
        w[k] = worley3DTile(uvw, f);
        f *= 2.0;
    }
    if (u_mode < 0.5) {
        float wFbm = w[0] * 0.625 + w[1] * 0.25 + w[2] * 0.125;
        float pFbm = perlin3DTile(uvw, 4.0) * 0.58 + perlin3DTile(uvw, 8.0) * 0.28 + perlin3DTile(uvw, 16.0) * 0.14;
        float pw = clamp(mix(pFbm, wFbm, 0.48), 0.0, 1.0);
        fragColor = vec4(pw, w[0], w[1], w[2]);
    } else {
        float curlP = perlin3DTile(uvw, 6.0);
        fragColor = vec4(w[0], w[1], w[2], curlP);
    }
}`);
        const uZ = gl.getUniformLocation(bakeProg, 'u_zSlice');
        const uM = gl.getUniformLocation(bakeProg, 'u_mode');
        const tmpFbo = gl.createFramebuffer();
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.useProgram(bakeProg);
        gl.bindVertexArray(emptyVao);

        const make3D = (size, mode) => {
            const tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_3D, tex);
            gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, size, size, size);
            gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.REPEAT);
            gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.REPEAT);
            gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.REPEAT);

            gl.bindFramebuffer(gl.FRAMEBUFFER, tmpFbo);
            gl.viewport(0, 0, size, size);
            gl.uniform1f(uM, mode);
            for (let z = 0; z < size; z++) {
                gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
                gl.uniform1f(uZ, (z + 0.5) / size);
                gl.drawArrays(gl.TRIANGLES, 0, 3);
            }
            return tex;
        };

        const baseTex = make3D(32, 0.0);
        const detailTex = make3D(24, 1.0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(tmpFbo);
        gl.deleteProgram(bakeProg);
        return { baseTex, detailTex };
    }
    const cloudNoise3D = bakeCloudNoise3DTextures();

    // Rolling GPU cache textures: Terrain Height/Biome (1024^2), Terrain Normal/Shadow/AO (1024^2), Cloud Weather/Shadow (256^2)
    const TMAP_SPAN = 6400.0;
    const TMAP_RES = PERF.terrainRes;
    const WMAP_RES = 256;
    const tMapPacked = hasFloatFbo ? 0.0 : 1.0;

    function createCacheTarget(size, useHalfFloat) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        if (useHalfFloat && hasFloatFbo) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, size, size, 0, gl.RGBA, gl.HALF_FLOAT, null);
        } else {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const cfbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, cfbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { tex, fbo: cfbo, size };
    }
    const terrainMapA = createCacheTarget(TMAP_RES, true);
    const terrainMapB = createCacheTarget(TMAP_RES, false);
    const cloudWeatherMap = createCacheTarget(WMAP_RES, false);

    let tMapCenterX = 1e9, tMapCenterZ = 1e9;
    let tMapOriginX = 0, tMapOriginZ = 0;
    let lastShadeDay = -1;
    let weatherFrameTick = -1;

    const uTBake = getUniforms(terrainBakeProg, ['u_bakeBounds']);
    const uTSBake = getUniforms(terrainShadeBakeProg, ['u_terrainMap', 'u_sunDir', 'u_shadeMeta']);
    const uCWBake = getUniforms(cloudWeatherBakeProg, ['u_bakeBounds']);

    function updateWorldCaches(focusX, focusZ, sunDir, isDay, t) {
        const moved = Math.hypot(focusX - tMapCenterX, focusZ - tMapCenterZ);
        const needTerrain = moved > 420.0;
        const needShade = needTerrain || (isDay !== lastShadeDay);
        if (needTerrain || needShade) {
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.BLEND);
            gl.depthMask(false);
            gl.bindVertexArray(emptyVao);
            if (needTerrain) {
                const texStep = TMAP_SPAN / TMAP_RES;
                tMapCenterX = Math.round(focusX / texStep) * texStep;
                tMapCenterZ = Math.round(focusZ / texStep) * texStep;
                tMapOriginX = tMapCenterX - TMAP_SPAN * 0.5;
                tMapOriginZ = tMapCenterZ - TMAP_SPAN * 0.5;

                gl.bindFramebuffer(gl.FRAMEBUFFER, terrainMapA.fbo);
                gl.viewport(0, 0, TMAP_RES, TMAP_RES);
                gl.useProgram(terrainBakeProg);
                gl.uniform4f(uTBake.u_bakeBounds, tMapOriginX, tMapOriginZ, TMAP_SPAN, tMapPacked);
                gl.drawArrays(gl.TRIANGLES, 0, 3);
            }
            gl.bindFramebuffer(gl.FRAMEBUFFER, terrainMapB.fbo);
            gl.viewport(0, 0, TMAP_RES, TMAP_RES);
            gl.useProgram(terrainShadeBakeProg);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, terrainMapA.tex);
            gl.uniform1i(uTSBake.u_terrainMap, 0);
            gl.uniform3f(uTSBake.u_sunDir, sunDir[0], sunDir[1], sunDir[2]);
            gl.uniform2f(uTSBake.u_shadeMeta, 1.0 / TMAP_SPAN, tMapPacked);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            lastShadeDay = isDay;
        }
        weatherFrameTick++;
        if (needTerrain || weatherFrameTick === 0 || (weatherFrameTick & 1) === 0) {
            gl.disable(gl.DEPTH_TEST);
            gl.disable(gl.BLEND);
            gl.depthMask(false);
            gl.bindFramebuffer(gl.FRAMEBUFFER, cloudWeatherMap.fbo);
            gl.viewport(0, 0, WMAP_RES, WMAP_RES);
            gl.useProgram(cloudWeatherBakeProg);
            gl.bindVertexArray(emptyVao);
            gl.uniform4f(uCWBake.u_bakeBounds, tMapOriginX, tMapOriginZ, TMAP_SPAN, t);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, terrainMapA.tex);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, terrainMapB.tex);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, cloudWeatherMap.tex);
    }

    function createPlaceholderTex(r, g, b, a) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, a]));
        return tex;
    }

    const groundTex = createPlaceholderTex(92, 118, 72, 255);
    const atlasTex = createPlaceholderTex(0, 0, 0, 0);
    let assetsLoaded = 0;

    function loadTex(src, tex, clampEdge) {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
            gl.generateMipmap(gl.TEXTURE_2D);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            const wrap = clampEdge ? gl.CLAMP_TO_EDGE : gl.REPEAT;
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
            assetsLoaded++;
            if (assetsLoaded >= 2 && reducedMotion) frame(performance.now());
        };
        img.src = src;
    }

    loadTex(window.__HEARTH_GROUND_URI__ || './assets/sprites/hearth_ground.webp', groundTex, false);
    loadTex(window.__HEARTH_ATLAS_URI__  || './assets/sprites/hearth_atlas.webp',  atlasTex,  true);

    // ----------------------------------------------------------------------
    // 7. FRUSTUM-CULLED WORLD CHUNK STREAMING (FAST EVEN AT ALT=735!)
    // ----------------------------------------------------------------------
    const ATLAS_W = 720, ATLAS_H = 464;
    const RAW_RECTS = {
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
    const UV = {};
    for (const k in RAW_RECTS) {
        const r = RAW_RECTS[k];
        UV[k] = [
            (r[0] + 0.5) / ATLAS_W,
            (r[1] + 0.5) / ATLAS_H,
            (r[0] + r[2] - 0.5) / ATLAS_W,
            (r[1] + r[3] - 0.5) / ATLAS_H,
            r[2] / r[3],
        ];
    }

    const CHUNK_SIZE = 260;
    const chunkCache = new Map();

    function buildChunk(cx, cz) {
        const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE;
        const sprites = [];
        const settlements = [];
        const boats = [];
        const marinaArr = [];
        const marinaLights = [];

        const sRoll = hash2(cx * 31 + 17, cz * 47 + 23);
        if (sRoll < 0.68) {
            const sx = x0 + (0.20 + hash2(cx * 13 + 7, cz * 19 + 5) * 0.60) * CHUNK_SIZE;
            const sz = z0 + (0.20 + hash2(cx * 23 + 3, cz * 11 + 17) * 0.60) * CHUNK_SIZE;
            const st = sampleTerrainJS(sx, sz);
            if (st.h01 > 0.395 && st.h01 < 0.64) {
                const typeRoll = hash2(cx * 53 + 9, cz * 29 + 11);
                const type = typeRoll < 0.16 ? 'city' : typeRoll < 0.48 ? 'village' : typeRoll < 0.80 ? 'camp' : 'cabin';
                const hub = { id: cx + ':' + cz, type, x: sx, y: st.y, z: sz, seed: sRoll * 100, isWaterfront: false };

                // Detect coastal / lakeside / riverfront major cities and locate exact open-water shoreline!
                if (type === 'city' && st.y < 26.5) {
                    let bestD = 999, bestAng = 0;
                    for (let a = 0; a < 24; a++) {
                        const ang = (a / 24) * Math.PI * 2;
                        const ca = Math.cos(ang), sa = Math.sin(ang);
                        const paX = -sa, paZ = ca;
                        for (let d = 30; d <= 178; d += 12) {
                            const t0 = sampleTerrainJS(sx + ca * d, sz + sa * d);
                            if (t0.h01 < 0.354) {
                                // Require genuine open water extending outward & laterally for a real marina basin
                                const t1 = sampleTerrainJS(sx + ca * (d + 28), sz + sa * (d + 28));
                                const t2 = sampleTerrainJS(sx + ca * (d + 54), sz + sa * (d + 54));
                                const tL = sampleTerrainJS(sx + ca * (d + 32) - paX * 22, sz + sa * (d + 32) - paZ * 22);
                                const tR = sampleTerrainJS(sx + ca * (d + 32) + paX * 22, sz + sa * (d + 32) + paZ * 22);
                                if (t1.h01 < 0.348 && t2.h01 < 0.346 && (tL.h01 < 0.354 || tR.h01 < 0.354) && d < bestD) {
                                    bestD = d;
                                    bestAng = ang;
                                }
                                break;
                            }
                        }
                    }
                    if (bestD < 999) {
                        const wx = Math.cos(bestAng), wz = Math.sin(bestAng);
                        // Binary search exact waterline between land (lo) and water (hi)
                        let lo = Math.max(12, bestD - 14), hi = bestD + 6;
                        for (let bi = 0; bi < 6; bi++) {
                            const mid = (lo + hi) * 0.5;
                            if (terrainYJS(sx + wx * mid, sz + wz * mid) > 0.15) lo = mid;
                            else hi = mid;
                        }
                        const shoreD = (lo + hi) * 0.5;
                        hub.isWaterfront = true;
                        hub.shoreX = sx + wx * shoreD;
                        hub.shoreZ = sz + wz * shoreD;
                        hub.wx = wx;
                        hub.wz = wz;
                    }
                }
                settlements.push(hub);

                const pushBld = (key, ox, oz, hSize, kind, flip) => {
                    const bx = sx + ox, bz = sz + oz;
                    const bt = sampleTerrainJS(bx, bz);
                    if (bt.h01 < 0.376) return;
                    const uv = UV[key];
                    sprites.push({
                        x: bx, y: bt.y - 0.6, z: bz,
                        w: hSize * uv[4], h: hSize,
                        uv, kind, tag: key, seed: hash2(bx * 0.3, bz * 0.3), flip: flip ? 1 : 0,
                        shadowR: hSize * 0.55,
                    });
                };

                const hasFire = hash2(cx * 61 + 13, cz * 37 + 29) < 0.50;
                if (type === 'city') {
                    const wf = hub.isWaterfront;
                    pushBld('bld_spire', 0, 0, wf ? 39 : 34, 1, false);
                    const ring1 = wf ? 9 : 7;
                    const kinds1 = ['bld_townhouse', 'bld_greenhouse', 'bld_workshop', 'bld_longhouse'];
                    for (let i = 0; i < ring1; i++) {
                        const a = (i / ring1) * Math.PI * 2 + sRoll * 6;
                        const rad = (wf ? 26 : 28) + hash2(cx + i * 7, cz + i * 3) * 15;
                        pushBld(kinds1[i % kinds1.length], Math.cos(a) * rad, Math.sin(a) * rad, (wf ? 20.5 : 19) + (i % 3) * 2.5, 1, i & 1);
                    }
                    const ring2 = wf ? 14 : 10;
                    const kinds2 = ['bld_cabin', 'bld_townhouse', 'bld_workshop', 'bld_greenhouse', 'bld_longhouse'];
                    for (let i = 0; i < ring2; i++) {
                        const a = (i / ring2) * Math.PI * 2 + 0.4;
                        const rad = (wf ? 52 : 54) + hash2(cx * 3 + i * 11, cz + i * 5) * 24;
                        pushBld(kinds2[i % kinds2.length], Math.cos(a) * rad, Math.sin(a) * rad, (wf ? 18.5 : 17) + (i % 3) * 2.2, 1, i & 1);
                    }
                    if (wf) {
                        // Expanded outer port-city district (ring3) + waterfront harbor promenade row!
                        const ring3 = 16;
                        const kinds3 = ['bld_townhouse', 'bld_workshop', 'bld_longhouse', 'bld_greenhouse', 'bld_cabin'];
                        for (let i = 0; i < ring3; i++) {
                            const a = (i / ring3) * Math.PI * 2 + 0.18;
                            const rad = 84 + hash2(cx * 5 + i * 13, cz * 3 + i * 7) * 34;
                            pushBld(kinds3[i % kinds3.length], Math.cos(a) * rad, Math.sin(a) * rad, 16.5 + (i % 3) * 2.4, 1, i & 1);
                        }

                        // Build harborfront promenade buildings, 3D stone seawall quay, timber piers, finger slips, breakwater & moored boats!
                        const shX = hub.shoreX, shZ = hub.shoreZ;
                        const wx = hub.wx, wz = hub.wz;     // Unit vector pointing out into water
                        const px = -wz, pz = wx;            // Unit vector along shoreline
                        const waterAng = Math.atan2(wz, wx);

                        // Secondary Harbor Beacon Spire overlooking the marina quay!
                        const spOx = (shX - wx * 12 + px * 22) - sx;
                        const spOz = (shZ - wz * 12 + pz * 22) - sz;
                        pushBld('bld_spire', spOx, spOz, 28, 1, false);

                        // Waterfront promenade row (warehouses, townhouses & greenhouses hugging the seawall!)
                        const promKinds = ['bld_workshop', 'bld_townhouse', 'bld_longhouse', 'bld_greenhouse', 'bld_townhouse', 'bld_workshop'];
                        for (let i = 0; i < promKinds.length; i++) {
                            const along = -42 + i * 16.8 + (hash2(cx + i * 19, cz + 3) - 0.5) * 3.5;
                            const back = 9 + hash2(cx * 2 + i * 7, cz + 11) * 7;
                            const qx = shX + px * along - wx * back;
                            const qz = shZ + pz * along - wz * back;
                            pushBld(promKinds[i], qx - sx, qz - sz, 19.0 + (i % 2) * 3.0, 1, i & 1);
                        }

                        // 1. Stone / Concrete Waterfront Seawall Quay Promenade (5 shoreline-conforming bays!)
                        const QUAY_Y = 2.45;
                        for (let b = -2; b <= 2; b++) {
                            const alongC = b * 18.0;
                            // Nudge each bay forward/back to hug the natural bay shoreline curve!
                            let bayShift = -2.5;
                            for (let sh = -14; sh <= 12; sh += 3) {
                                const tx = shX + px * alongC + wx * sh;
                                const tz = shZ + pz * alongC + wz * sh;
                                if (terrainYJS(tx, tz) < 0.20) { bayShift = sh - 4.0; break; }
                            }
                            const bx = shX + px * alongC + wx * bayShift;
                            const bz = shZ + pz * alongC + wz * bayShift;
                            if (terrainYJS(bx, bz) > 10.5 || terrainYJS(bx - wx * 6.0, bz - wz * 6.0) < -1.8) continue;
                            pushDockBoxArr(marinaArr, bx, (QUAY_Y - 4.5) * 0.5, bz, px, pz, 9.4, (QUAY_Y + 4.5) * 0.5, 5.8, 5.0, 0.0);
                            // Warm golden quay promenade bollard lamp
                            marinaLights.push({
                                x: bx + wx * 4.4, y: QUAY_Y + 2.0, z: bz + wz * 4.4,
                                kind: 'bollard', seed: hash2(bx * 0.1, bz * 0.1),
                            });
                        }

                        // Helper to place a moored boat neatly inside a marina finger slip (zero wake, leveled 3D heading!)
                        const pushMooredBoat = (bx, bz, heading, isSail, bSeed) => {
                            if (terrainYJS(bx, bz) > -0.25) return;
                            const hSize = isSail ? 15.2 : 11.0;
                            const uv = UV[isSail ? 'boat_sail' : 'boat_tug'];
                            sprites.push({
                                x: bx, y: 0.18, z: bz,
                                w: hSize * uv[4], h: hSize,
                                uv, kind: 3, tag: null, seed: bSeed, flip: heading,
                                shadowR: 0,
                            });
                            if (bSeed < 0.48) {
                                marinaLights.push({ x: bx, y: hSize * 0.42 + 1.2, z: bz, kind: 'anchor', seed: bSeed });
                            }
                        };

                        // 2. Main Timber Marina Pier + Secondary Parallel Wharf + Comb Finger Slips + Dark Pilings!
                        const PIER_Y = 1.95;
                        const pierOffsets = [-16, 28]; // Primary central marina pier + parallel ferry/yacht pier
                        for (let pi = 0; pi < pierOffsets.length; pi++) {
                            const pAlong = pierOffsets[pi];
                            const maxLen = pi === 0 ? 68 : 48;
                            const rootX = shX + px * pAlong + wx * 3.5;
                            const rootZ = shZ + pz * pAlong + wz * 3.5;
                            // Measure safe open-water extent so pier never collides with an opposite shore
                            let safeLen = 0;
                            for (let d = 8; d <= maxLen; d += 6) {
                                if (terrainYJS(rootX + wx * d, rootZ + wz * d) < -0.25) safeLen = d;
                                else break;
                            }
                            if (safeLen < 22) continue;

                            const midX = rootX + wx * (safeLen * 0.5);
                            const midZ = rootZ + wz * (safeLen * 0.5);
                            const pierHW = pi === 0 ? 2.5 : 2.1;
                            // Timber pier deck (matId=4, extra=0)
                            pushDockBoxArr(marinaArr, midX, PIER_Y - 0.35, midZ, px, pz, pierHW, 0.45, safeLen * 0.5, 4.0, 0.0);

                            // Dark creosote pilings + mooring bollards + dock lamps along both edges of pier
                            for (let d = 6; d <= safeLen; d += 12) {
                                const dx = rootX + wx * d, dz = rootZ + wz * d;
                                pushBoxArr(marinaArr, dx - px * (pierHW + 0.25), -1.1, dz - pz * (pierHW + 0.25), px, 0, pz, 0.45, 4.3, 0.45, 4.0, 1.0);
                                pushBoxArr(marinaArr, dx + px * (pierHW + 0.25), -1.1, dz + pz * (pierHW + 0.25), px, 0, pz, 0.45, 4.3, 0.45, 4.0, 1.0);
                                if (d % 24 === 6 || d + 12 > safeLen) {
                                    marinaLights.push({
                                        x: dx, y: PIER_Y + 1.8, z: dz,
                                        kind: 'bollard', seed: hash2(dx * 0.2, dz * 0.2),
                                    });
                                }
                            }

                            // Comb-shaped Timber Finger Slips + Moored Sailboats & Tugs!
                            for (let d = 14; d <= safeLen - 8; d += 15) {
                                for (let side = -1; side <= 1; side += 2) {
                                    // Keep inner channel open between the two piers on the secondary pier
                                    if (pi === 1 && side === -1 && d < 24) continue;
                                    const slipLen = pi === 0 ? 15.5 : 13.0;
                                    const sx0 = rootX + wx * d + px * side * (pierHW + slipLen * 0.5);
                                    const sz0 = rootZ + wz * d + pz * side * (pierHW + slipLen * 0.5);
                                    const tipX = rootX + wx * d + px * side * (pierHW + slipLen);
                                    const tipZ = rootZ + wz * d + pz * side * (pierHW + slipLen);
                                    if (terrainYJS(tipX, tipZ) > -0.25) continue;
                                    // Finger slip timber pontoon (aligned perpendicular to main pier!)
                                    pushDockBoxArr(marinaArr, sx0, PIER_Y - 0.50, sz0, -wx * side, -wz * side, 0.95, 0.35, slipLen * 0.5, 4.0, 0.0);
                                    // End mooring piling dolphin
                                    pushBoxArr(marinaArr, tipX, -1.2, tipZ, px, 0, pz, 0.42, 4.1, 0.42, 4.0, 1.0);

                                    // Park a moored sailboat or tug cleanly inside ~78% of berths!
                                    const mSeed = hash2(sx0 * 0.37 + pi * 11, sz0 * 0.41 + d);
                                    if (mSeed < 0.78) {
                                        const bx = rootX + wx * (d - 6.8) + px * side * (pierHW + slipLen * 0.54);
                                        const bz = rootZ + wz * (d - 6.8) + pz * side * (pierHW + slipLen * 0.54);
                                        const slipHead = waterAng + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
                                        pushMooredBoat(bx, bz, slipHead, mSeed < 0.56, mSeed);
                                    }
                                }
                            }

                            // Seaward L-headwalk dock + Green Starboard harbor-mouth navigation beacon on primary pier!
                            const tipX = rootX + wx * safeLen, tipZ = rootZ + wz * safeLen;
                            if (pi === 0) {
                                const headLen = 22;
                                const hx = tipX + px * (headLen * 0.5 - pierHW), hz = tipZ + pz * (headLen * 0.5 - pierHW);
                                if (terrainYJS(tipX + px * headLen, tipZ + pz * headLen) < -0.25) {
                                    pushDockBoxArr(marinaArr, hx, PIER_Y - 0.35, hz, -wx, -wz, 2.0, 0.45, headLen * 0.5, 4.0, 0.0);
                                    pushBoxArr(marinaArr, tipX + px * headLen, -0.9, tipZ + pz * headLen, px, 0, pz, 0.55, 4.8, 0.55, 4.0, 1.0);
                                    marinaLights.push({
                                        x: tipX + px * headLen, y: PIER_Y + 3.4, z: tipZ + pz * headLen,
                                        kind: 'starboard', seed: sRoll + 0.17,
                                    });
                                } else {
                                    marinaLights.push({ x: tipX, y: PIER_Y + 3.4, z: tipZ, kind: 'starboard', seed: sRoll + 0.17 });
                                }
                            } else {
                                // Secondary wharf head beacon
                                marinaLights.push({ x: tipX, y: PIER_Y + 3.0, z: tipZ, kind: 'bollard', seed: sRoll + 0.53 });
                            }
                        }

                        // 3. Protective Armored Stone Breakwater Arm + Red Port Harbor-Mouth Beacon!
                        const bwRootX = shX - px * 44 + wx * 3.0;
                        const bwRootZ = shZ - pz * 44 + wz * 3.0;
                        let bwLen = 0;
                        for (let d = 10; d <= 72; d += 8) {
                            if (terrainYJS(bwRootX + wx * d, bwRootZ + wz * d) < -0.15) bwLen = d;
                            else break;
                        }
                        if (bwLen >= 24) {
                            const bwMidX = bwRootX + wx * (bwLen * 0.5);
                            const bwMidZ = bwRootZ + wz * (bwLen * 0.5);
                            pushDockBoxArr(marinaArr, bwMidX, -1.0, bwMidZ, px, pz, 3.6, 4.2, bwLen * 0.5, 5.0, 1.0);
                            // Hooked outer breakwater spur sheltering the marina basin
                            const bwTipX = bwRootX + wx * bwLen, bwTipZ = bwRootZ + wz * bwLen;
                            const spurLen = 22;
                            const spurEndX = bwTipX + px * spurLen, spurEndZ = bwTipZ + pz * spurLen;
                            if (terrainYJS(spurEndX, spurEndZ) < -0.25) {
                                pushDockBoxArr(marinaArr, bwTipX + px * (spurLen * 0.5), -1.0, bwTipZ + pz * (spurLen * 0.5), -wx, -wz, 3.2, 4.1, spurLen * 0.5, 5.0, 1.0);
                                pushBoxArr(marinaArr, spurEndX, 3.6, spurEndZ, px, 0, pz, 0.9, 2.2, 0.9, 5.0, 0.0);
                                marinaLights.push({ x: spurEndX, y: 6.4, z: spurEndZ, kind: 'port', seed: sRoll + 0.61 });
                            } else {
                                pushBoxArr(marinaArr, bwTipX, 3.6, bwTipZ, px, 0, pz, 0.9, 2.2, 0.9, 5.0, 0.0);
                                marinaLights.push({ x: bwTipX, y: 6.4, z: bwTipZ, kind: 'port', seed: sRoll + 0.61 });
                            }
                        }
                    }
                    pushBld('camp_flag', 16, -12, 15, 2, false);
                    if (hasFire) pushBld('camp_firepit', -11, 10, 11, 2, false);
                } else if (type === 'village') {
                    if (hasFire) pushBld('camp_firepit', 0, 0, 10.5, 2, false);
                    pushBld('camp_flag', 11, -8, 13.5, 2, false);
                    const cnt = 5 + Math.floor(hash2(cx + 3, cz + 19) * 4);
                    const kinds = ['bld_cabin', 'bld_longhouse', 'bld_workshop', 'bld_greenhouse', 'bld_townhouse'];
                    for (let i = 0; i < cnt; i++) {
                        const a = (i / cnt) * Math.PI * 2 + sRoll * 4;
                        const rad = 21 + hash2(cx + i * 13, cz + i * 7) * 16;
                        pushBld(kinds[i % kinds.length], Math.cos(a) * rad, Math.sin(a) * rad, 16 + (i % 2) * 3, 1, i & 1);
                    }
                } else if (type === 'camp') {
                    if (hasFire) pushBld('camp_firepit', 0, 0, 10, 2, false);
                    pushBld('camp_flag', 8, -5, 12.5, 2, false);
                    const tc = 3 + Math.floor(hash2(cx + 9, cz + 11) * 2);
                    for (let i = 0; i < tc; i++) {
                        const a = (i / tc) * Math.PI * 2 + 0.5;
                        pushBld(i % 2 === 0 ? 'camp_tent_bell' : 'camp_tent_ridge', Math.cos(a) * 16, Math.sin(a) * 16, 11, 2, i & 1);
                    }
                } else {
                    pushBld('bld_cabin', 0, 0, 17, 1, false);
                    if (hasFire) pushBld('camp_firepit', 12, 7, 9, 2, false);
                }
            }
        }

        // Dense, organically clumped boreal conifer groves matching terrainProg's forest mosaic (adaptive on mobile!)
        const treeAttempts = PERF.treeAttempts;
        for (let i = 0; i < treeAttempts; i++) {
            const tx = x0 + hash2(cx * 37 + i * 11, cz * 19 + 3) * CHUNK_SIZE;
            const tz = z0 + hash2(cx * 17 + i * 7, cz * 29 + 13) * CHUNK_SIZE;
            const tr = sampleTerrainJS(tx, tz);
            if (tr.h01 < 0.382 || tr.h01 > 0.635) continue;
            const fWarp = fbm2(tx * 0.0042 + 4.2, tz * 0.0042 - 9.8) * 0.45;
            const grove = fbm2(tx * 0.0068 - 12.1 + fWarp, tz * 0.0068 + 24.8 - fWarp);
            const denseForest = clamp((grove + (tr.moist - 0.48) * 0.28 - 0.38) / 0.22, 0.0, 1.0);
            const treeLine = 1.0 - clamp((tr.h01 - 0.54) / 0.10, 0.0, 1.0);
            const prob = clamp((0.035 + denseForest * 0.92) * treeLine, 0.02, 0.95);
            if (hash2(cx * 5 + i * 23, cz * 7 + i * 5) > prob) continue;

            let inClearing = false;
            for (let s = 0; s < settlements.length; s++) {
                const st = settlements[s];
                const cr = st.type === 'city' ? (st.isWaterfront ? 132 : 88) : st.type === 'village' ? 48 : 26;
                if (Math.hypot(tx - st.x, tz - st.z) < cr) { inClearing = true; break; }
                if (st.isWaterfront && Math.hypot(tx - st.shoreX, tz - st.shoreZ) < 56) { inClearing = true; break; }
            }
            if (inClearing) continue;

            const spRoll = hash2(cx * 11 + i * 13, cz * 13 + i * 7);
            let key;
            if (tr.h01 < 0.43 && tr.moist > 0.52 && spRoll < 0.28) key = 'tree_willow';
            else if (tr.h01 > 0.51) key = spRoll < 0.62 ? 'tree_spruce' : spRoll < 0.96 ? 'tree_pine' : 'tree_birch';
            else if (spRoll < 0.42) key = 'tree_spruce';
            else if (spRoll < 0.74) key = 'tree_pine';
            else if (spRoll < 0.88) key = 'tree_oak';
            else if (spRoll < 0.965) key = 'tree_birch';
            else key = 'tree_autumn';

            const uv = UV[key];
            const hSize = 13.5 + hash2(i * 19 + cx, cz * 3 + i) * 13.5;
            sprites.push({
                x: tx, y: tr.y - 0.5, z: tz,
                w: hSize * uv[4], h: hSize,
                uv, kind: 0, seed: hash2(tx * 0.2, tz * 0.2), flip: (i & 1),
                shadowR: hSize * 0.42,
            });
        }

        // Boats on water with smooth open-water initial heading & curved wake trail buffer
        for (let b = 0; b < 3; b++) {
            const bx = x0 + hash2(cx * 41 + b * 17, cz * 59 + 5) * CHUNK_SIZE;
            const bz = z0 + hash2(cx * 23 + b * 13, cz * 71 + 9) * CHUNK_SIZE;
            const bt = sampleTerrainJS(bx, bz);
            if (bt.h01 < 0.330 && hash2(cx + b * 31, cz + 7) < 0.13) {
                const isSail = hash2(cx * 7 + b, cz * 11) < 0.55;
                const seed = hash2(bx, bz);
                // Probe 8 bearings to align initial heading along the deepest open-water channel
                let bestAng = seed * Math.PI * 2;
                let bestDepth = 1.0;
                for (let k = 0; k < 8; k++) {
                    const ang = (k / 8) * Math.PI * 2 + seed * 0.78;
                    const d1 = sampleTerrainJS(bx + Math.cos(ang) * 34, bz + Math.sin(ang) * 34).h01;
                    const d2 = sampleTerrainJS(bx + Math.cos(ang) * 68, bz + Math.sin(ang) * 68).h01;
                    const score = d1 * 0.55 + d2 * 0.45;
                    if (score < bestDepth) { bestDepth = score; bestAng = ang; }
                }
                const hx = Math.cos(bestAng), hz = Math.sin(bestAng);
                const segStep = isSail ? 4.4 : 5.0;
                const trail = [];
                for (let k = 0; k < 12; k++) {
                    trail.push({ x: bx - hx * k * segStep, z: bz - hz * k * segStep });
                }
                boats.push({
                    x: bx, z: bz,
                    heading: bestAng,
                    turnVel: 0,
                    speed: isSail ? (4.6 + seed * 2.0) : (5.8 + seed * 2.2),
                    uv: UV[isSail ? 'boat_sail' : 'boat_tug'],
                    isSail,
                    h: isSail ? 16.0 : 11.5,
                    seed,
                    trail,
                    lastStepT: -1,
                });
            }
        }

        const chunk = {
            cx, cz, sprites, settlements, boats,
            marinaVerts: marinaArr.length > 0 ? new Float32Array(marinaArr) : null,
            marinaVertCount: marinaArr.length / 10,
            marinaLights,
        };
        chunkCache.set(cx + ',' + cz, chunk);
        if (chunkCache.size > 1500) {
            const firstKey = chunkCache.keys().next().value;
            chunkCache.delete(firstKey);
        }
        return chunk;
    }

    // --- REGIONAL WIDE-RADIUS ELECTRIC RAIL LOOP (LARGEST CITIES ONLY) + 2 ARTICULATED 5-CAR TRAINS ---
    const RAIL_SECTOR = 1920;
    const RAIL_OFF_X = -520;
    const RAIL_OFF_Z = -1880;
    const railLoopCache = new Map();

    function pushRailQuadArr(arr, p0, p1, p2, p3, nx, ny, nz, u0, v0, u1, v1, matId, extra) {
        // Two triangles: (p0, p1, p2) and (p1, p3, p2)
        arr.push(
            p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, matId, extra,
            p1[0], p1[1], p1[2], nx, ny, nz, u1, v0, matId, extra,
            p2[0], p2[1], p2[2], nx, ny, nz, u0, v1, matId, extra,
            p1[0], p1[1], p1[2], nx, ny, nz, u1, v0, matId, extra,
            p3[0], p3[1], p3[2], nx, ny, nz, u1, v1, matId, extra,
            p2[0], p2[1], p2[2], nx, ny, nz, u0, v1, matId, extra
        );
    }

    function pushRailQuadBuf(buf, vCount, p0, p1, p2, p3, nx, ny, nz, u0, v0, u1, v1, matId, extra) {
        if (vCount + 6 > MAX_RAIL_VERTS) return vCount;
        let o = vCount * 10;
        buf[o++]=p0[0]; buf[o++]=p0[1]; buf[o++]=p0[2]; buf[o++]=nx; buf[o++]=ny; buf[o++]=nz; buf[o++]=u0; buf[o++]=v0; buf[o++]=matId; buf[o++]=extra;
        buf[o++]=p1[0]; buf[o++]=p1[1]; buf[o++]=p1[2]; buf[o++]=nx; buf[o++]=ny; buf[o++]=nz; buf[o++]=u1; buf[o++]=v0; buf[o++]=matId; buf[o++]=extra;
        buf[o++]=p2[0]; buf[o++]=p2[1]; buf[o++]=p2[2]; buf[o++]=nx; buf[o++]=ny; buf[o++]=nz; buf[o++]=u0; buf[o++]=v1; buf[o++]=matId; buf[o++]=extra;
        buf[o++]=p1[0]; buf[o++]=p1[1]; buf[o++]=p1[2]; buf[o++]=nx; buf[o++]=ny; buf[o++]=nz; buf[o++]=u1; buf[o++]=v0; buf[o++]=matId; buf[o++]=extra;
        buf[o++]=p3[0]; buf[o++]=p3[1]; buf[o++]=p3[2]; buf[o++]=nx; buf[o++]=ny; buf[o++]=nz; buf[o++]=u1; buf[o++]=v1; buf[o++]=matId; buf[o++]=extra;
        buf[o++]=p2[0]; buf[o++]=p2[1]; buf[o++]=p2[2]; buf[o++]=nx; buf[o++]=ny; buf[o++]=nz; buf[o++]=u0; buf[o++]=v1; buf[o++]=matId; buf[o++]=extra;
        return vCount + 6;
    }

    function pushBoxArr(arr, cx, cy, cz, rx, ry, rz, hw, hh, hd, matId, extra) {
        // Simple upright pillar/mast box centered at (cx, cy, cz) with half-extents (hw, hh, hd) aligned along (rx, rz)
        const fx = -rz, fz = rx;
        const dxW = rx * hw, dzW = rz * hw;
        const dxD = fx * hd, dzD = fz * hd;
        const yB = cy - hh, yT = cy + hh;
        const b0 = [cx - dxW - dxD, yB, cz - dzW - dzD];
        const b1 = [cx + dxW - dxD, yB, cz + dzW - dzD];
        const b2 = [cx - dxW + dxD, yB, cz - dzW + dzD];
        const b3 = [cx + dxW + dxD, yB, cz + dzW + dzD];
        const t0 = [b0[0], yT, b0[2]], t1 = [b1[0], yT, b1[2]], t2 = [b2[0], yT, b2[2]], t3 = [b3[0], yT, b3[2]];
        pushRailQuadArr(arr, b0, b1, t0, t1, -fx, 0, -fz, 0, 0, 1, 1, matId, extra);
        pushRailQuadArr(arr, b3, b2, t3, t2,  fx, 0,  fz, 0, 0, 1, 1, matId, extra);
        pushRailQuadArr(arr, b2, b0, t2, t0, -rx, 0, -rz, 0, 0, 1, 1, matId, extra);
        pushRailQuadArr(arr, b1, b3, t1, t3,  rx, 0,  rz, 0, 0, 1, 1, matId, extra);
        pushRailQuadArr(arr, t0, t1, t2, t3,   0, 1,   0, 0, 0, 1, 1, matId, extra);
    }

    function pushDockBoxArr(arr, cx, cy, cz, rx, rz, hw, hh, hd, matId, extra) {
        // Oriented 3D dock/quay/breakwater box with world-scaled plank/stone UVs along width (hw) & length (hd)
        const fx = -rz, fz = rx;
        const dxW = rx * hw, dzW = rz * hw;
        const dxD = fx * hd, dzD = fz * hd;
        const yB = cy - hh, yT = cy + hh;
        const b0 = [cx - dxW - dxD, yB, cz - dzW - dzD];
        const b1 = [cx + dxW - dxD, yB, cz + dzW - dzD];
        const b2 = [cx - dxW + dxD, yB, cz - dzW + dzD];
        const b3 = [cx + dxW + dxD, yB, cz + dzW + dzD];
        const t0 = [b0[0], yT, b0[2]], t1 = [b1[0], yT, b1[2]], t2 = [b2[0], yT, b2[2]], t3 = [b3[0], yT, b3[2]];
        const uLen = hw * 2.0, vLen = hd * 2.0, hLen = hh * 2.0;
        pushRailQuadArr(arr, b0, b1, t0, t1, -fx, 0, -fz, 0, 0, uLen, hLen, matId, extra);
        pushRailQuadArr(arr, b3, b2, t3, t2,  fx, 0,  fz, 0, 0, uLen, hLen, matId, extra);
        pushRailQuadArr(arr, b2, b0, t2, t0, -rx, 0, -rz, 0, 0, vLen, hLen, matId, extra);
        pushRailQuadArr(arr, b1, b3, t1, t3,  rx, 0,  rz, 0, 0, vLen, hLen, matId, extra);
        pushRailQuadArr(arr, t0, t1, t2, t3,   0, 1,   0, 0, 0, uLen, vLen, matId, extra);
    }

    function getRailLoop(rx, rz) {
        const key = rx + ',' + rz;
        if (railLoopCache.has(key)) return railLoopCache.get(key);

        const x0 = rx * RAIL_SECTOR + RAIL_OFF_X;
        const z0 = rz * RAIL_SECTOR + RAIL_OFF_Z;
        const midX = x0 + RAIL_SECTOR * 0.5;
        const midZ = z0 + RAIL_SECTOR * 0.5;
        const pad = 180;
        const cMinX = Math.floor((x0 - pad) / CHUNK_SIZE);
        const cMaxX = Math.floor((x0 + RAIL_SECTOR + pad) / CHUNK_SIZE);
        const cMinZ = Math.floor((z0 - pad) / CHUNK_SIZE);
        const cMaxZ = Math.floor((z0 + RAIL_SECTOR + pad) / CHUNK_SIZE);

        // Collect ONLY the largest cities (type === 'city') across the regional catchment!
        const cityHubs = [];
        for (let cz = cMinZ; cz <= cMaxZ; cz++) {
            for (let cx = cMinX; cx <= cMaxX; cx++) {
                let ch = chunkCache.get(cx + ',' + cz);
                if (!ch) ch = buildChunk(cx, cz);
                for (let s = 0; s < ch.settlements.length; s++) {
                    const h = ch.settlements[s];
                    if (h.type !== 'city') continue;
                    if (h.x < x0 - 60 || h.x > x0 + RAIL_SECTOR + 60 || h.z < z0 - 60 || h.z > z0 + RAIL_SECTOR + 60) continue;
                    cityHubs.push(h);
                }
            }
        }

        // Prefer central, well-spaced largest cities (min spacing >= 420 -> sweeping Shinkansen-radius curves!)
        cityHubs.sort((a, b) => Math.hypot(a.x - midX, a.z - midZ) - Math.hypot(b.x - midX, b.z - midZ));
        const picked = [];
        for (let i = 0; i < cityHubs.length && picked.length < 5; i++) {
            const h = cityHubs[i];
            let tooClose = false;
            for (let j = 0; j < picked.length; j++) {
                if (Math.hypot(h.x - picked[j].x, h.z - picked[j].z) < 420) { tooClose = true; break; }
            }
            if (!tooClose) picked.push(h);
        }
        if (picked.length < 3) {
            railLoopCache.set(key, null);
            return null;
        }

        // Order counter-clockwise around centroid and prune any inward reflex bend or acute hairpin (< 60 deg)
        let meanX = 0, meanZ = 0;
        for (let i = 0; i < picked.length; i++) { meanX += picked[i].x; meanZ += picked[i].z; }
        meanX /= picked.length; meanZ /= picked.length;
        const poly = picked.slice().sort((a, b) => Math.atan2(a.z - meanZ, a.x - meanX) - Math.atan2(b.z - meanZ, b.x - meanX));

        for (let guard = 0; guard < 4 && poly.length > 3; guard++) {
            let worstIdx = -1, worstPen = 0;
            for (let i = 0; i < poly.length; i++) {
                const prev = poly[(i - 1 + poly.length) % poly.length];
                const curr = poly[i];
                const next = poly[(i + 1) % poly.length];
                const ax = prev.x - curr.x, az = prev.z - curr.z;
                const bx = next.x - curr.x, bz = next.z - curr.z;
                const cross = (curr.x - prev.x) * (next.z - curr.z) - (curr.z - prev.z) * (next.x - curr.x);
                const ang = Math.acos(clamp((ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) + 1e-6), -1, 1)) * 180 / Math.PI;
                if (cross < 0 || ang < 60) {
                    const pen = (cross < 0 ? 180 : 0) + (180 - ang);
                    if (pen > worstPen) { worstPen = pen; worstIdx = i; }
                }
            }
            if (worstIdx === -1) break;
            poly.splice(worstIdx, 1);
        }

        const stations = poly;
        meanX = 0; meanZ = 0;
        for (let i = 0; i < stations.length; i++) { meanX += stations[i].x; meanZ += stations[i].z; }
        meanX /= stations.length; meanZ /= stations.length;

        // Build waypoint ring; if cities are nearly collinear, bulge a wide scenic non-stop arc on the longest edge!
        const waypoints = stations.map(p => ({ x: p.x, z: p.z, y: p.y, isCity: true }));
        let area2 = 0, perim = 0;
        for (let i = 0; i < waypoints.length; i++) {
            const a = waypoints[i], b = waypoints[(i + 1) % waypoints.length];
            area2 += a.x * b.z - b.x * a.z;
            perim += Math.hypot(b.x - a.x, b.z - a.z);
        }
        const isoQ = (4 * Math.PI * Math.abs(area2) * 0.5) / Math.max(perim * perim, 1);
        if (isoQ < 0.52) {
            let bestI = 0, bestL = 0;
            for (let i = 0; i < waypoints.length; i++) {
                const a = waypoints[i], b = waypoints[(i + 1) % waypoints.length];
                const L = Math.hypot(b.x - a.x, b.z - a.z);
                if (L > bestL) { bestL = L; bestI = i; }
            }
            const a = waypoints[bestI], b = waypoints[(bestI + 1) % waypoints.length];
            const ex = (b.x - a.x) / bestL, ez = (b.z - a.z) / bestL;
            const bulge = Math.max(360, bestL * 0.34);
            waypoints.splice(bestI + 1, 0, {
                x: 0.5 * (a.x + b.x) + ez * bulge,
                z: 0.5 * (a.z + b.z) - ex * bulge,
                y: 12,
                isCity: false,
            });
            meanX = 0; meanZ = 0;
            for (let i = 0; i < waypoints.length; i++) { meanX += waypoints[i].x; meanZ += waypoints[i].z; }
            meanX /= waypoints.length; meanZ /= waypoints.length;
        }

        // Exact circular-arc cubic Hermite spline (m = 2*L/(1+cos(alpha))): ultra-wide smooth curves & zero kinks!
        const M = waypoints.length;
        const tangents = [];
        for (let i = 0; i < M; i++) {
            const prev = waypoints[(i - 1 + M) % M];
            const curr = waypoints[i];
            const next = waypoints[(i + 1) % M];
            let u1x = curr.x - prev.x, u1z = curr.z - prev.z;
            const l1 = Math.hypot(u1x, u1z) || 1; u1x /= l1; u1z /= l1;
            let u2x = next.x - curr.x, u2z = next.z - curr.z;
            const l2 = Math.hypot(u2x, u2z) || 1; u2x /= l2; u2z /= l2;
            let tx = u1x + u2x, tz = u1z + u2z;
            if (Math.hypot(tx, tz) < 0.01) { tx = -(curr.z - meanZ); tz = (curr.x - meanX); }
            const tl = Math.hypot(tx, tz) || 1;
            tangents.push({ x: tx / tl, z: tz / tl });
        }

        const RAW_N = 360;
        const rawPts = [];
        const rawCum = [0];
        for (let i = 0; i < RAW_N; i++) {
            const f = (i / RAW_N) * M;
            const seg = Math.floor(f) % M;
            const u = f - Math.floor(f);
            const p0 = waypoints[seg];
            const p1 = waypoints[(seg + 1) % M];
            const t0 = tangents[seg];
            const t1 = tangents[(seg + 1) % M];
            const dx = p1.x - p0.x, dz = p1.z - p0.z;
            const chord = Math.hypot(dx, dz) || 1;
            const chX = dx / chord, chZ = dz / chord;
            const cosA0 = clamp(t0.x * chX + t0.z * chZ, 0.25, 1.0);
            const cosA1 = clamp(t1.x * chX + t1.z * chZ, 0.25, 1.0);
            const m0 = clamp(2.0 / (1.0 + cosA0), 1.0, 1.48) * chord;
            const m1 = clamp(2.0 / (1.0 + cosA1), 1.0, 1.48) * chord;
            const u2 = u * u, u3 = u2 * u;
            const h00 = 2 * u3 - 3 * u2 + 1;
            const h10 = u3 - 2 * u2 + u;
            const h01 = -2 * u3 + 3 * u2;
            const h11 = u3 - u2;
            const px = h00 * p0.x + h10 * (t0.x * m0) + h01 * p1.x + h11 * (t1.x * m1);
            const pz = h00 * p0.z + h10 * (t0.z * m0) + h01 * p1.z + h11 * (t1.z * m1);
            rawPts.push({ x: px, z: pz });
            if (i > 0) rawCum.push(rawCum[i - 1] + Math.hypot(px - rawPts[i - 1].x, pz - rawPts[i - 1].z));
        }
        const closeStep = Math.hypot(rawPts[0].x - rawPts[RAW_N - 1].x, rawPts[0].z - rawPts[RAW_N - 1].z);
        const totalLen0 = rawCum[RAW_N - 1] + closeStep;

        const N = 260;
        const pts = [];
        let ri = 0;
        for (let i = 0; i < N; i++) {
            const targetS = (i / N) * totalLen0;
            while (ri < RAW_N - 1 && rawCum[ri + 1] < targetS) ri++;
            const s0 = rawCum[ri];
            const s1 = ri < RAW_N - 1 ? rawCum[ri + 1] : totalLen0;
            const pA = rawPts[ri];
            const pB = rawPts[(ri + 1) % RAW_N];
            const frac = s1 > s0 ? (targetS - s0) / (s1 - s0) : 0;
            pts.push({ x: lerp(pA.x, pB.x, frac), y: 0, z: lerp(pA.z, pB.z, frac), gY: 0, isBridge: false, s: 0 });
        }

        // 4 gentle curvature-polish passes for silky C2 transitions without drifting away from city stations
        for (let it = 0; it < 4; it++) {
            const nxArr = new Float32Array(N);
            const nzArr = new Float32Array(N);
            for (let i = 0; i < N; i++) {
                const prev = pts[(i - 1 + N) % N];
                const curr = pts[i];
                const next = pts[(i + 1) % N];
                nxArr[i] = curr.x * 0.50 + (prev.x + next.x) * 0.25;
                nzArr[i] = curr.z * 0.50 + (prev.z + next.z) * 0.25;
            }
            for (let i = 0; i < N; i++) { pts[i].x = nxArr[i]; pts[i].z = nzArr[i]; }
        }

        // Locate exact nearest track index for ONLY the largest city stations!
        const anchors = [];
        for (let wi = 0; wi < waypoints.length; wi++) {
            if (!waypoints[wi].isCity) continue;
            let bestI = 0, bestD = 1e9;
            for (let i = 0; i < N; i++) {
                const d = Math.hypot(pts[i].x - waypoints[wi].x, pts[i].z - waypoints[wi].z);
                if (d < bestD) { bestD = d; bestI = i; }
            }
            anchors.push({ idx: bestI, isCity: true });
        }

        // Recompute uniform arc-length, smooth vertical grades, viaducts & alpine mountain tunnels!
        let cumS = 0;
        let maxStationY = 18;
        for (let si = 0; si < stations.length; si++) maxStationY = Math.max(maxStationY, stations[si].y);
        const tunnelCeiling = maxStationY + 16.0;
        for (let i = 0; i < N; i++) {
            const p = pts[i];
            if (i > 0) cumS += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
            p.s = cumS;
            p.gY = terrainYJS(p.x, p.z);
            p.isBridge = p.gY < 2.2;
            p.y = p.isBridge ? Math.max(9.5, p.gY + 10.5) : Math.min(p.gY + 2.0, tunnelCeiling);
        }
        const finalTotalLen = cumS + Math.hypot(pts[0].x - pts[N - 1].x, pts[0].z - pts[N - 1].z);

        // Record exact arc-length stop positions ONLY at the largest cities (type === 'city')!
        const stationStops = [];
        for (let ai = 0; ai < anchors.length; ai++) {
            if (!anchors[ai].isCity) continue;
            stationStops.push({ s: pts[anchors[ai].idx].s, idx: anchors[ai].idx });
        }

        // Smooth vertical grades over 18 circular passes for silky high-speed rail gradients
        for (let pass = 0; pass < 18; pass++) {
            const nextY = new Float32Array(N);
            for (let i = 0; i < N; i++) {
                const yAvg = 0.25 * pts[(i - 1 + N) % N].y + 0.50 * pts[i].y + 0.25 * pts[(i + 1) % N].y;
                if (pts[i].gY < 1.8) {
                    nextY[i] = Math.max(yAvg, 9.2);
                } else if (pts[i].gY > tunnelCeiling) {
                    nextY[i] = Math.min(yAvg, tunnelCeiling);
                } else {
                    nextY[i] = Math.max(yAvg, pts[i].gY + 1.7);
                }
            }
            for (let i = 0; i < N; i++) pts[i].y = nextY[i];
        }

        // Pre-bake static 3D track deck, viaduct concrete sides, bridge piers, catenary masts & major-city platforms!
        const arr = [];
        const halfW = 3.9;
        let lastPierS = -999;
        let lastMastS = -999;
        for (let i = 0; i < N; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % N];
            const prev = pts[(i - 1 + N) % N];
            const next = pts[(i + 2) % N];
            let taX = b.x - prev.x, taZ = b.z - prev.z;
            const taL = Math.hypot(taX, taZ) || 1; taX /= taL; taZ /= taL;
            let tbX = next.x - a.x, tbZ = next.z - a.z;
            const tbL = Math.hypot(tbX, tbZ) || 1; tbX /= tbL; tbZ /= tbL;
            const raX = -taZ, raZ = taX;
            const rbX = -tbZ, rbZ = tbX;

            const isBr = (a.y - a.gY > 4.2 || b.y - b.gY > 4.2) ? 1.0 : 0.0;
            const aL = [a.x - raX * halfW, a.y, a.z - raZ * halfW];
            const aR = [a.x + raX * halfW, a.y, a.z + raZ * halfW];
            const bL = [b.x - rbX * halfW, b.y, b.z - rbZ * halfW];
            const bR = [b.x + rbX * halfW, b.y, b.z + rbZ * halfW];
            const sNext = i < N - 1 ? b.s : finalTotalLen;
            pushRailQuadArr(arr, aL, bL, aR, bR, 0, 1, 0, a.s, -1.0, sNext, 1.0, 0.0, isBr);

            const skirtA = isBr > 0.5 ? 2.6 : 3.2;
            const skirtB = isBr > 0.5 ? 2.6 : 3.2;
            const flare = isBr > 0.5 ? 0.35 : 2.2;
            const aLB = [a.x - raX * (halfW + flare), a.y - skirtA, a.z - raZ * (halfW + flare)];
            const bLB = [b.x - rbX * (halfW + flare), b.y - skirtB, b.z - rbZ * (halfW + flare)];
            const aRB = [a.x + raX * (halfW + flare), a.y - skirtA, a.z + raZ * (halfW + flare)];
            const bRB = [b.x + rbX * (halfW + flare), b.y - skirtB, b.z + rbZ * (halfW + flare)];
            pushRailQuadArr(arr, aLB, bLB, aL, bL, -raX, 0.25, -raZ, a.s, 0, sNext, 1, 1.0, 0.0);
            pushRailQuadArr(arr, aR, bR, aRB, bRB,  raX, 0.25,  raZ, a.s, 0, sNext, 1, 1.0, 0.0);

            if (isBr > 0.5 && a.s - lastPierS >= 48.0) {
                lastPierS = a.s;
                const pTop = a.y - 2.4;
                const pBot = Math.min(a.gY - 3.0, -4.0);
                const pMid = (pTop + pBot) * 0.5;
                const pHalfH = Math.max(2.0, (pTop - pBot) * 0.5);
                pushBoxArr(arr, a.x, pMid, a.z, raX, 0, raZ, 2.5, pHalfH, 1.4, 1.0, 0.0);
            }

            if (a.y >= a.gY - 0.5 && a.s - lastMastS >= 78.0) {
                lastMastS = a.s;
                const mx = a.x + raX * (halfW + 0.55);
                const mz = a.z + raZ * (halfW + 0.55);
                pushBoxArr(arr, mx, a.y + 5.0, mz, raX, 0, raZ, 0.36, 5.0, 0.36, 1.0, 1.0);
                pushBoxArr(arr, a.x + raX * (halfW * 0.45), a.y + 9.2, a.z + raZ * (halfW * 0.45), raX, 0, raZ, halfW * 0.62, 0.24, 0.24, 1.0, 1.0);
            }
        }

        // Sleek modern passenger boarding platforms ONLY at the largest city stations!
        for (let si = 0; si < stationStops.length; si++) {
            const p = pts[stationStops[si].idx];
            const prev = pts[(stationStops[si].idx - 1 + N) % N];
            const next = pts[(stationStops[si].idx + 1) % N];
            let tx = next.x - prev.x, tz = next.z - prev.z;
            const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
            const rxP = -tz, rzP = tx;
            // Side boarding platform slab + minimalist glass/steel canopy roof
            const px = p.x - rxP * (halfW + 3.2), pz = p.z - rzP * (halfW + 3.2);
            pushBoxArr(arr, px, p.y + 0.4, pz, rxP, 0, rzP, 2.6, 1.4, 28.0, 1.0, 0.0);
            pushBoxArr(arr, px, p.y + 6.8, pz, rxP, 0, rzP, 2.8, 0.35, 22.0, 1.0, 1.0);
        }

        const seed = hash2(rx * 19 + 7, rz * 29 + 13);
        const startS0 = (seed * finalTotalLen) % finalTotalLen;
        const loop = {
            cx: meanX, cz: meanZ,
            pts, N, totalLen: finalTotalLen, stations, stationStops,
            trackVerts: new Float32Array(arr),
            trackVertCount: arr.length / 10,
            seed,
            // 2 independent modern electric trains spaced 180 deg apart with smooth city-station braking & dwell!
            trains: [
                { s: startS0, speed: 36.0, dwell: 0.0, lastStopIdx: -1 },
                { s: (startS0 + finalTotalLen * 0.5) % finalTotalLen, speed: 36.0, dwell: 0.0, lastStopIdx: -1 },
            ],
        };
        railLoopCache.set(key, loop);
        if (railLoopCache.size > 16) {
            const firstKey = railLoopCache.keys().next().value;
            railLoopCache.delete(firstKey);
        }
        return loop;
    }

    function sampleLoopAtS(loop, sRaw) {
        const s = ((sRaw % loop.totalLen) + loop.totalLen) % loop.totalLen;
        const f = (s / loop.totalLen) * loop.N;
        const i0 = Math.floor(f) % loop.N;
        const i1 = (i0 + 1) % loop.N;
        const t = f - Math.floor(f);
        const a = loop.pts[i0], b = loop.pts[i1];
        return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
    }

    function emitModernTrainCar(buf, vCount, pFront, pRear, halfW, carH, noseMode, isTail) {
        // Compute local right-handed frame (F = forward, R = right, U = up) along curved 3D rails
        let fx = pFront.x - pRear.x, fy = pFront.y - pRear.y, fz = pFront.z - pRear.z;
        const fLen = Math.hypot(fx, fy, fz) || 1;
        fx /= fLen; fy /= fLen; fz /= fLen;
        let rx = -fz, ry = 0, rz = fx;
        const rLen = Math.hypot(rx, rz) || 1;
        rx /= rLen; rz /= rLen;
        const ux = ry * fz - rz * fy;
        const uy = rz * fx - rx * fz;
        const uz = rx * fy - ry * fx;

        const cx = (pFront.x + pRear.x) * 0.5;
        const cy = (pFront.y + pRear.y) * 0.5 + 0.65;
        const cz = (pFront.z + pRear.z) * 0.5;
        const halfL = fLen * 0.55;

        const pt = (lf, lr, lu) => [
            cx + fx * lf + rx * lr + ux * lu,
            cy + fy * lf + ry * lr + uy * lu,
            cz + fz * lf + rz * lr + uz * lu,
        ];

        // Undercarriage dark bogie skirt
        const bH = 1.05;
        const wBot = halfW * 0.88;
        const wTop = halfW * 0.96;
        const fTaper = noseMode === 1 ? 0.56 : 1.0;
        const rTaper = noseMode === -1 ? 0.56 : 1.0;
        const fRoof = noseMode === 1 ? halfL * 0.72 : halfL;
        const rRoof = noseMode === -1 ? -halfL * 0.72 : -halfL;
        const extra = noseMode !== 0 ? 1.0 : 0.0;

        const flB = pt( halfL, -wBot * fTaper, bH);
        const frB = pt( halfL,  wBot * fTaper, bH);
        const rlB = pt(-halfL, -wBot * rTaper, bH);
        const rrB = pt(-halfL,  wBot * rTaper, bH);

        const flT = pt( fRoof, -wTop * (noseMode === 1 ? 0.72 : 1.0), carH);
        const frT = pt( fRoof,  wTop * (noseMode === 1 ? 0.72 : 1.0), carH);
        const rlT = pt( rRoof, -wTop * (noseMode === -1 ? 0.72 : 1.0), carH);
        const rrT = pt( rRoof,  wTop * (noseMode === -1 ? 0.72 : 1.0), carH);

        // Dark recessed bogie undercarriage (matId = 3)
        const uFL = pt( halfL * 0.88, -wBot * 0.85, 0.0), uFR = pt( halfL * 0.88, wBot * 0.85, 0.0);
        const uRL = pt(-halfL * 0.88, -wBot * 0.85, 0.0), uRR = pt(-halfL * 0.88, wBot * 0.85, 0.0);
        vCount = pushRailQuadBuf(buf, vCount, uRL, uFL, rlB, flB, -rx, -ry, -rz, 0, 0, 1, 1, 3.0, 0.0);
        vCount = pushRailQuadBuf(buf, vCount, uFR, uRR, frB, rrB,  rx,  ry,  rz, 0, 0, 1, 1, 3.0, 0.0);

        // Left & right panoramic-window passenger fuselage walls (matId = 2)
        vCount = pushRailQuadBuf(buf, vCount, rlB, flB, rlT, flT, -rx, 0.12, -rz, 0.0, 0.0, 1.0, 1.0, 2.0, extra);
        vCount = pushRailQuadBuf(buf, vCount, frB, rrB, frT, rrT,  rx, 0.12,  rz, 0.0, 0.0, 1.0, 1.0, 2.0, extra);
        // Sleek brushed-silver roof with solar/pantograph center strip
        vCount = pushRailQuadBuf(buf, vCount, rlT, flT, rrT, frT, ux, uy, uz, 0.0, 0.0, 1.0, 1.0, 2.0, 0.0);
        // Aerodynamic sloped front windshield/nose & rear end
        vCount = pushRailQuadBuf(buf, vCount, flB, frB, flT, frT, fx * 0.8 + ux * 0.6, fy * 0.8 + uy * 0.6, fz * 0.8 + uz * 0.6, 0.1, 0.0, 0.9, 1.0, 2.0, noseMode === 1 ? 1.0 : 0.0);
        vCount = pushRailQuadBuf(buf, vCount, rrB, rlB, rrT, rlT, -fx * 0.8 + ux * 0.6, -fy * 0.8 + uy * 0.6, -fz * 0.8 + uz * 0.6, 0.1, 0.0, 0.9, 1.0, 2.0, noseMode === -1 ? 1.0 : 0.0);

        // Dark rubber accordion gangway connector trailing behind non-tail cars
        if (!isTail) {
            const gL0 = pt(-halfL, -halfW * 0.68, bH + 0.2), gR0 = pt(-halfL, halfW * 0.68, bH + 0.2);
            const gL1 = pt(-halfL - 2.2, -halfW * 0.68, bH + 0.2), gR1 = pt(-halfL - 2.2, halfW * 0.68, bH + 0.2);
            const gLT0 = pt(-halfL, -halfW * 0.68, carH - 0.35), gRT0 = pt(-halfL, halfW * 0.68, carH - 0.35);
            const gLT1 = pt(-halfL - 2.2, -halfW * 0.68, carH - 0.35), gRT1 = pt(-halfL - 2.2, halfW * 0.68, carH - 0.35);
            vCount = pushRailQuadBuf(buf, vCount, gL1, gL0, gLT1, gLT0, -rx, 0, -rz, 0, 0, 1, 1, 3.0, 0.0);
            vCount = pushRailQuadBuf(buf, vCount, gR0, gR1, gRT0, gRT1,  rx, 0,  rz, 0, 0, 1, 1, 3.0, 0.0);
            vCount = pushRailQuadBuf(buf, vCount, gLT1, gLT0, gRT1, gRT0, ux, uy, uz, 0, 0, 1, 1, 3.0, 0.0);
        }

        return {
            vCount,
            nosePos: pt(halfL + 0.5, 0, 2.4),
            tailPos: pt(-halfL - 0.5, 0, 2.4),
            roofPos: pt(0, 0, carH + 0.6),
            fwd: [fx, fy, fz],
            right: [rx, ry, rz],
        };
    }

    const drones = [];
    for (let i = 0; i < 4; i++) {
        drones.push({
            ox: (hash2(i * 17, 3) - 0.5) * 1600,
            oz: -260 - hash2(i * 29, 7) * 1700,
            alt: 65 + hash2(i * 11, 19) * 75,
            vx: (hash2(i * 5, 13) - 0.5) * 28,
            vz: -12 - hash2(i * 7, 23) * 20,
            uv: UV[i % 2 === 0 ? 'drone_quad' : 'drone_solar'],
            h: 10.0,
            seed: i * 0.13,
        });
    }

    const lasers = [];
    const cableFlashes = new Map();
    let laserTimer = 0.35 + Math.random() * 0.8;
    function expRand(mean, minVal, maxVal) {
        return clamp(-Math.log(1.0 - Math.random() * 0.985) * mean, minVal, maxVal);
    }

    // ----------------------------------------------------------------------
    // 8. UNIFORM LOCATIONS & REACTIVE THEME/GLITCH SYNC
    // ----------------------------------------------------------------------
    function getUniforms(prog, names) {
        const u = {};
        for (let i = 0; i < names.length; i++) u[names[i]] = gl.getUniformLocation(prog, names[i]);
        return u;
    }
    const MAX_PT_LIGHTS = 24;
    const ptLightPosBuf = new Float32Array(MAX_PT_LIGHTS * 4);
    const ptLightColBuf = new Float32Array(MAX_PT_LIGHTS * 4);
    function bindMapSamplers(prog) {
        gl.useProgram(prog);
        const l1 = gl.getUniformLocation(prog, 'u_terrainMap');
        const l2 = gl.getUniformLocation(prog, 'u_terrainShade');
        const l3 = gl.getUniformLocation(prog, 'u_cloudWeatherMap');
        if (l1) gl.uniform1i(l1, 1);
        if (l2) gl.uniform1i(l2, 2);
        if (l3) gl.uniform1i(l3, 3);
    }
    [terrainProg, waterProg, wakeProg, decalProg, railProg, spriteProg, smokeProg, cloudDeckProg].forEach(bindMapSamplers);
    const uSky       = getUniforms(skyProg,       ['u_invVP', 'u_camPos', 'u_sunDir', 'u_isDay', 'u_time']);
    const uTerrain   = getUniforms(terrainProg,   ['u_vp', 'u_snapOrigin', 'u_gridStep', 'u_groundTex', 'u_camPos', 'u_sunDir', 'u_isDay', 'u_time', 'u_lightCount', 'u_lightPos', 'u_lightCol', 'u_tMapBounds']);
    const uWater     = getUniforms(waterProg,     ['u_vp', 'u_snapOrigin', 'u_gridStep', 'u_camPos', 'u_sunDir', 'u_isDay', 'u_time', 'u_lightCount', 'u_lightPos', 'u_lightCol', 'u_tMapBounds']);
    const uWake      = getUniforms(wakeProg,      ['u_vp', 'u_camPos', 'u_sunDir', 'u_isDay', 'u_time', 'u_tMapBounds']);
    const uDecal     = getUniforms(decalProg,     ['u_vp', 'u_camPos', 'u_isDay', 'u_tMapBounds']);
    const uRail      = getUniforms(railProg,      ['u_vp', 'u_camPos', 'u_sunDir', 'u_isDay', 'u_time', 'u_lightCount', 'u_lightPos', 'u_lightCol', 'u_tMapBounds']);
    const uSprite    = getUniforms(spriteProg,    ['u_vp', 'u_camRight', 'u_camUp', 'u_camFwd', 'u_atlasTex', 'u_camPos', 'u_sunDir', 'u_isDay', 'u_time', 'u_lightCount', 'u_lightPos', 'u_lightCol', 'u_tMapBounds']);
    const uSmoke     = getUniforms(smokeProg,     ['u_vp', 'u_camRight', 'u_camUp', 'u_camPos', 'u_sunDir', 'u_isDay', 'u_time', 'u_tMapBounds']);
    const uLine      = getUniforms(lineProg,      ['u_vp']);
    const uBeacon    = getUniforms(beaconProg,    ['u_vp', 'u_camPos', 'u_camRight', 'u_camUp']);
    const uCloudDk   = getUniforms(cloudDeckProg, ['u_invVP', 'u_camPos', 'u_sunDir', 'u_isDay', 'u_time', 'u_cloudBase3D', 'u_cloudDetail3D', 'u_cloudSteps', 'u_lightCount', 'u_lightPos', 'u_lightCol', 'u_tMapBounds']);
    const uCloudBlit = getUniforms(cloudBlitProg, ['u_cloudTex', 'u_invCloudRes']);
    const uPost      = getUniforms(postProg,      ['u_sceneTex', 'u_resolution', 'u_isDay', 'u_dofEnabled']);

    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.addEventListener('hearth-theme-change', () => {
        state.isDay = readThemeIsDay();
        if (reducedMotion) frame(performance.now());
    });
    if (typeof MutationObserver !== 'undefined' && document.body) {
        new MutationObserver(() => {
            state.isDay = readThemeIsDay();
            if (reducedMotion) frame(performance.now());
        }).observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'data-glitch'] });
    }

    // ----------------------------------------------------------------------
    // 9. MAIN RENDER LOOP
    // ----------------------------------------------------------------------
    let camX = 120, camZ = 420;
    let width = 1280, height = 800;
    let lastTs = performance.now();
    let smokeTime = 12.0;
    let adaptScale = 1.0;
    let emaFrameMs = 16.6;
    let frameCounter = 0;
    let pageHidden = typeof document !== 'undefined' && document.hidden;

    // Pre-allocated frame pools (eliminates per-frame GC allocation spikes!)
    const glowDecals = [];
    const visibleHubs = [];
    const visibleWakes = [];
    const wirelessGround = [];
    const ptLightCandidates = [];
    const dronePositions = [];
    const missingChunks = [];
    const activeLinkKeys = new Set();
    const camPosReuse = [0, 0, 0];

    function resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, PERF.maxDpr) * adaptScale;
        let w = Math.max(320, Math.floor(window.innerWidth * dpr));
        let h = Math.max(200, Math.floor(window.innerHeight * dpr));
        const px = w * h;
        if (px > PERF.maxPixels) {
            const s = Math.sqrt(PERF.maxPixels / px);
            w = Math.max(320, Math.floor(w * s));
            h = Math.max(200, Math.floor(h * s));
        }
        width = w; height = h;
        canvas.width = width;
        canvas.height = height;
        rebuildFBO(width, height);
        if (reducedMotion) frame(performance.now());
    }
    window.addEventListener('resize', resize);
    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
            pageHidden = document.hidden;
            if (!pageHidden && !reducedMotion && started) {
                lastTs = performance.now();
                requestAnimationFrame(frame);
            }
        });
    }
    resize();

    function pushRibbon3D(buf, count, ax, ay, az, bx, by, bz, camPos, camRight, halfW, r, g, b, alpha) {
        if (count + 6 > MAX_LINE_VERTS) return count;
        // Distance-compensated minimum ribbon radius prevents sub-pixel dotted aliasing on distant cables!
        const mx = (ax + bx) * 0.5 - camPos[0];
        const my = (ay + by) * 0.5 - camPos[1];
        const mz = (az + bz) * 0.5 - camPos[2];
        const dist = Math.hypot(mx, my, mz);
        const effW = Math.max(halfW, dist * 0.00145);
        const rx = camRight[0] * effW, ry = camRight[1] * effW, rz = camRight[2] * effW;
        const pts = [
            ax - rx, ay - ry, az - rz, -1.0,
            ax + rx, ay + ry, az + rz,  1.0,
            bx - rx, by - ry, bz - rz, -1.0,
            ax + rx, ay + ry, az + rz,  1.0,
            bx + rx, by + ry, bz + rz,  1.0,
            bx - rx, by - ry, bz - rz, -1.0,
        ];
        let o = count * 8;
        for (let i = 0; i < 6; i++) {
            buf[o++] = pts[i * 4];
            buf[o++] = pts[i * 4 + 1];
            buf[o++] = pts[i * 4 + 2];
            buf[o++] = r; buf[o++] = g; buf[o++] = b; buf[o++] = alpha;
            buf[o++] = pts[i * 4 + 3];
        }
        return count + 6;
    }

    function frame(now) {
        if (pageHidden && !reducedMotion) return;
        const rawDeltaMs = now - lastTs;
        const dt = Math.min(Math.max(rawDeltaMs, 0) / 1000, 0.05);
        lastTs = now;
        frameCounter++;
        // Smooth adaptive resolution governor keeps mobile & low-power GPUs locked at fluid frame rates!
        if (!reducedMotion && !window.__HEARTH_SYNC_CHUNKS__ && frameCounter > 12 && rawDeltaMs > 0 && rawDeltaMs < 250) {
            emaFrameMs = emaFrameMs * 0.90 + rawDeltaMs * 0.10;
            if (frameCounter % 30 === 0) {
                if (emaFrameMs > 25.0 && adaptScale > 0.72) {
                    adaptScale = Math.max(0.72, adaptScale - 0.08);
                    resize();
                } else if (emaFrameMs < 15.0 && adaptScale < 1.0) {
                    adaptScale = Math.min(1.0, adaptScale + 0.06);
                    resize();
                }
            }
        }
        const t = now * 0.001;
        const isDay = state.isDay ? 1.0 : 0.0;

        if (!reducedMotion && !state.paused) {
            camX += 11.5 * dt;
            camZ -= 24.0 * dt;
        }

        const groundUnderCam = terrainYJS(camX, camZ);
        const camY = Math.max(groundUnderCam + state.altitude * 0.72, state.altitude) + Math.sin(t * 0.25) * 3.5;
        const pitchRad = (state.tiltDeg + Math.sin(t * 0.31) * 0.30) * (Math.PI / 180);
        const yawRad = 0.22 + Math.sin(t * 0.19) * 0.018;
        const lookDist = 520.0;
        const tx = camX + Math.sin(yawRad) * Math.cos(pitchRad) * lookDist;
        const ty = camY - Math.sin(pitchRad) * lookDist;
        const tz = camZ - Math.cos(yawRad) * Math.cos(pitchRad) * lookDist;
        const roll = Math.sin(t * 0.27) * 0.007;

        const proj = mat4Perspective(42 * Math.PI / 180, width / height, 22.0, 10500.0);
        const cam = mat4LookAt(camX, camY, camZ, tx, ty, tz, Math.sin(roll), Math.cos(roll), 0);
        const vp = mat4Mul(proj, cam.mat);
        const invVP = mat4Invert(vp);

        // Golden late-afternoon raking sunlight (~23 deg elevation) carves dramatic alpine ridges, strata & forest shadows!
        const sunLen = Math.hypot(-0.58, 0.38, -0.72);
        const sunDir = [-0.58 / sunLen, 0.38 / sunLen, -0.72 / sunLen];

        const focusDist = camY / Math.max(Math.sin(pitchRad), 0.28);
        const focusX = camX + Math.sin(yawRad) * focusDist * 0.92;
        const focusZ = camZ - Math.cos(yawRad) * focusDist * 0.92;

        // Update GPU rolling Terrain Height, Normal/Shadow/AO & 2D Cloud Weather caches (1-tap lookups for all passes!)
        updateWorldCaches(focusX, focusZ, sunDir, isDay, t);
        const invTM = 1.0 / TMAP_SPAN;

        // --- BIND HDR OFFSCREEN FBO ---
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, width, height);
        gl.depthMask(true);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        // 1. SKY BACKDROP
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.useProgram(skyProg);
        gl.bindVertexArray(emptyVao);
        gl.uniformMatrix4fv(uSky.u_invVP, false, invVP);
        gl.uniform3f(uSky.u_camPos, camX, camY, camZ);
        gl.uniform3f(uSky.u_sunDir, sunDir[0], sunDir[1], sunDir[2]);
        gl.uniform1f(uSky.u_isDay, isDay);
        gl.uniform1f(uSky.u_time, t);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        // --- FRUSTUM-CULLED PROGRESSIVE CHUNK STREAMING & 3D LIGHT COLLECTION ---
        const streamSpan = Math.min(4400, Math.max(2200, focusDist * 2.65));
        const cMinX = Math.floor((focusX - streamSpan) / CHUNK_SIZE);
        const cMaxX = Math.floor((focusX + streamSpan) / CHUNK_SIZE);
        const cMinZ = Math.floor((focusZ - streamSpan * 1.25) / CHUNK_SIZE);
        const cMaxZ = Math.floor((focusZ + streamSpan * 0.78) / CHUNK_SIZE);

        const animDt = (!reducedMotion && !state.paused) ? dt : 0;
        smokeTime += animDt;
        let sprCount = 0;
        let shDecalCount = 0;
        let beaconCount = 0;
        let smokeCount = 0;
        let railVertCount = 0;
        glowDecals.length = 0;
        visibleHubs.length = 0;
        visibleWakes.length = 0;
        wirelessGround.length = 0;
        ptLightCandidates.length = 0;
        dronePositions.length = 0;
        missingChunks.length = 0;
        camPosReuse[0] = camX; camPosReuse[1] = camY; camPosReuse[2] = camZ;

        function emitSmokePlume(bx, by, bz, seed, strength, fireGlow) {
            // 12 soft overlapping wisps floating upward and curling gently downwind (matching cloud wind)
            const PUFFS = 12;
            if (smokeCount + PUFFS > MAX_SMOKE_PUFFS) return;
            const rate = 0.062 + seed * 0.020;
            const basePhase = seed * 11.7;
            const windX = 0.93, windZ = 0.36;
            const perpX = -windZ, perpZ = windX;
            for (let k = 0; k < PUFFS; k++) {
                const age = fract(smokeTime * rate + basePhase + k / PUFFS);
                const rise = age * 52.0 + Math.pow(age, 1.38) * 26.0;
                const drift = Math.pow(age, 1.48) * 48.0;
                const curl = Math.sin(age * 5.8 + seed * 27.0 + smokeTime * 0.42) * (2.8 + age * 11.0);
                const px = bx + windX * drift + perpX * curl;
                const py = by + rise;
                const pz = bz + windZ * drift + perpZ * curl;
                const rad = (4.6 + age * 19.5) * (0.85 + 0.30 * strength);
                const o = smokeCount * 8;
                smokeData[o]     = px;
                smokeData[o + 1] = py;
                smokeData[o + 2] = pz;
                smokeData[o + 3] = rad;
                smokeData[o + 4] = age;
                smokeData[o + 5] = seed + k * 0.137;
                smokeData[o + 6] = strength;
                smokeData[o + 7] = fireGlow;
                smokeCount++;
            }
        }

        function pushBeacon(x, y, z, rad, r, g, b, intensity) {
            if (beaconCount >= MAX_BEACONS || intensity <= 0.02) return;
            const o = beaconCount * 8;
            beaconData[o] = x; beaconData[o + 1] = y; beaconData[o + 2] = z; beaconData[o + 3] = rad;
            beaconData[o + 4] = r; beaconData[o + 5] = g; beaconData[o + 6] = b; beaconData[o + 7] = intensity;
            beaconCount++;
        }

        function pushPointLight(x, y, z, rad, r, g, b, intensity, priority) {
            if (intensity <= 0.02) return;
            const dFocus = Math.hypot(x - focusX, z - focusZ);
            ptLightCandidates.push({
                x, y, z, rad, r, g, b, intensity,
                score: dFocus - priority * 180.0,
            });
        }

        // Crisp FAA double-flash aviation strobe waveform (blink-blink ... pause)
        function aviationStrobe(time, phase) {
            const p = fract((time + phase * 3.7) / 1.35);
            if (p < 0.065) return Math.sin((p / 0.065) * Math.PI);
            if (p > 0.13 && p < 0.195) return Math.sin(((p - 0.13) / 0.065) * Math.PI);
            return 0.0;
        }

        // Smooth realistic LED nav-light blink waveform
        function navBlink(time, phase, period, duty) {
            const p = fract((time + phase * 5.3) / period);
            if (p < duty) {
                const u = p / duty;
                return Math.sin(u * Math.PI);
            }
            return 0.0;
        }

        const fwdXZLen = Math.hypot(cam.fwd[0], cam.fwd[2]) || 1;
        const fxN = cam.fwd[0] / fwdXZLen, fzN = cam.fwd[2] / fwdXZLen;
        const rxN = cam.right[0], rzN = cam.right[2];
        // Match spriteProg upAxis tilt so structure lights align tightly to windows, roofs & spire tips
        const spUpRawX = cam.up[0] * 0.24, spUpRawY = 0.76 + cam.up[1] * 0.24, spUpRawZ = cam.up[2] * 0.24;
        const spUpLen = Math.hypot(spUpRawX, spUpRawY, spUpRawZ) || 1;
        const spUpX = spUpRawX / spUpLen, spUpY = spUpRawY / spUpLen, spUpZ = spUpRawZ / spUpLen;
        const spRtLen = Math.hypot(cam.right[0], cam.right[2]) || 1;
        const spRtX = cam.right[0] / spRtLen, spRtZ = cam.right[2] / spRtLen;
        const halfChunk = CHUNK_SIZE * 0.5;
        const padChunk = CHUNK_SIZE * 0.95;

        // Progressive chunk budget: builds nearest foreground chunks first so Frame 1 & panning never stutter!
        const chunkBudget = (window.__HEARTH_SYNC_CHUNKS__ || reducedMotion)
            ? 999
            : (frameCounter <= 1 ? PERF.initialChunksBudget : PERF.maxChunksPerFrame);
        for (let cz = cMinZ; cz <= cMaxZ; cz++) {
            const cMidZ = cz * CHUNK_SIZE + halfChunk;
            for (let cx = cMinX; cx <= cMaxX; cx++) {
                const cMidX = cx * CHUNK_SIZE + halfChunk;
                const cdx = cMidX - camX, cdz = cMidZ - camZ;
                const cFwd = cdx * fxN + cdz * fzN;
                if (cFwd < -padChunk || cFwd > 5650) continue;
                const cRight = Math.abs(cdx * rxN + cdz * rzN);
                if (cRight > cFwd * 0.95 + 560) continue;
                if (!chunkCache.has(cx + ',' + cz)) {
                    const df = (cMidX - focusX) * (cMidX - focusX) + (cMidZ - focusZ) * (cMidZ - focusZ);
                    missingChunks.push({ cx, cz, df });
                }
            }
        }
        if (missingChunks.length > 0) {
            if (missingChunks.length > chunkBudget) missingChunks.sort((a, b) => a.df - b.df);
            const toBuild = Math.min(missingChunks.length, chunkBudget);
            for (let bi = 0; bi < toBuild; bi++) buildChunk(missingChunks[bi].cx, missingChunks[bi].cz);
        }

        for (let cz = cMinZ; cz <= cMaxZ; cz++) {
            const cMidZ = cz * CHUNK_SIZE + halfChunk;
            for (let cx = cMinX; cx <= cMaxX; cx++) {
                // Early 2D frustum cone cull before visiting chunk (~70% faster startup & panning!)
                const cMidX = cx * CHUNK_SIZE + halfChunk;
                const cdx = cMidX - camX, cdz = cMidZ - camZ;
                const cFwd = cdx * fxN + cdz * fzN;
                if (cFwd < -padChunk || cFwd > 5650) continue;
                const cRight = Math.abs(cdx * rxN + cdz * rzN);
                if (cRight > cFwd * 0.95 + 560) continue;

                const ch = chunkCache.get(cx + ',' + cz);
                if (!ch) continue;

                // Copy pre-baked 3D waterfront city marinas (seawalls, timber piers, finger slips, pilings & breakwaters!)
                if (ch.marinaVertCount > 0 && railVertCount + ch.marinaVertCount <= MAX_RAIL_VERTS) {
                    railVerts.set(ch.marinaVerts, railVertCount * 10);
                    railVertCount += ch.marinaVertCount;
                }
                if (ch.marinaLights && ch.marinaLights.length > 0 && cFwd < 4200) {
                    for (let ml = 0; ml < ch.marinaLights.length; ml++) {
                        const m = ch.marinaLights[ml];
                        if (m.kind === 'port') {
                            const blk = 0.25 + 0.90 * navBlink(t, m.seed, 2.2, 0.44);
                            pushBeacon(m.x, m.y, m.z, 5.2, 2.9, 0.16, 0.12, blk * (isDay > 0.5 ? 0.56 : 1.15));
                        } else if (m.kind === 'starboard') {
                            const blk = 0.25 + 0.90 * navBlink(t, m.seed + 0.5, 2.2, 0.44);
                            pushBeacon(m.x, m.y, m.z, 5.2, 0.14, 2.85, 0.44, blk * (isDay > 0.5 ? 0.56 : 1.15));
                        } else if (isDay < 0.5) {
                            if (m.kind === 'bollard') {
                                const warm = 0.88 + 0.12 * Math.sin(t * 3.1 + m.seed * 19.0);
                                pushBeacon(m.x, m.y, m.z, 3.6, 2.65, 1.62, 0.52, 0.88 * warm);
                            } else {
                                // Gentle moored boat cabin / masthead anchor light
                                pushBeacon(m.x, m.y, m.z, 3.1, 2.55, 2.10, 1.25, 0.72);
                            }
                        }
                    }
                }

                for (let s = 0; s < ch.settlements.length; s++) {
                    const hub = ch.settlements[s];
                    const dx = hub.x - camX, dz = hub.z - camZ;
                    const fwdDot = dx * fxN + dz * fzN;
                    if (fwdDot < 120 || fwdDot > 5500) continue;
                    visibleHubs.push(hub);
                    if (isDay < 0.5) {
                        // Subtle ground hearth bounce decal (real 3D point lights handle directional hills & buildings!)
                        const gr = hub.type === 'city' ? (hub.isWaterfront ? 165 : 120) : hub.type === 'village' ? 76 : 44;
                        glowDecals.push([hub.x, hub.y, hub.z, gr, 1.35, 0.72, 0.26, hub.type === 'city' ? (hub.isWaterfront ? 0.28 : 0.22) : 0.16]);
                        const hubFlicker = 0.90 + 0.10 * Math.sin(t * 4.8 + hub.seed);
                        if (hub.type === 'city') {
                            pushPointLight(hub.x, hub.y + 18.0, hub.z, hub.isWaterfront ? 255.0 : 210.0, 2.35, 1.32, 0.54, (hub.isWaterfront ? 1.85 : 1.55) * hubFlicker, hub.isWaterfront ? 3.1 : 2.6);
                            if (hub.isWaterfront) {
                                // Dedicated warm harbor quay point light reflecting across the marina & docked boats!
                                pushPointLight(
                                    hub.shoreX + hub.wx * 18.0, 12.0, hub.shoreZ + hub.wz * 18.0,
                                    195.0, 2.50, 1.48, 0.58, 1.65 * hubFlicker, 2.8
                                );
                            }
                        } else if (hub.type === 'village') {
                            pushPointLight(hub.x, hub.y + 13.0, hub.z, 145.0, 2.40, 1.28, 0.46, 1.35 * hubFlicker, 1.9);
                        } else {
                            pushPointLight(hub.x, hub.y + 9.0, hub.z, 92.0, 2.45, 1.18, 0.36, 1.18 * hubFlicker, 1.2);
                        }
                    }
                }

                for (let i = 0; i < ch.sprites.length && sprCount < MAX_SPRITES; i++) {
                    const sp = ch.sprites[i];
                    const dx = sp.x - camX, dz = sp.z - camZ;
                    const fwdDot = dx * fxN + dz * fzN;
                    if (fwdDot < 60 || fwdDot > 5450) continue;
                    const rightDot = Math.abs(dx * rxN + dz * rzN);
                    if (rightDot > fwdDot * 0.92 + 440) continue;

                    const o = sprCount * 12;
                    spriteData[o]     = sp.x;
                    spriteData[o + 1] = sp.y;
                    spriteData[o + 2] = sp.z;
                    spriteData[o + 3] = sp.w;
                    spriteData[o + 4] = sp.uv[0];
                    spriteData[o + 5] = sp.uv[1];
                    spriteData[o + 6] = sp.uv[2];
                    spriteData[o + 7] = sp.uv[3];
                    spriteData[o + 8] = sp.h;
                    spriteData[o + 9] = sp.kind;
                    spriteData[o + 10] = sp.seed;
                    spriteData[o + 11] = sp.flip;
                    sprCount++;

                    if (sp.shadowR > 0 && shDecalCount < MAX_DECALS && fwdDot < 4300) {
                        const dO = shDecalCount * 8;
                        decalData[dO]     = sp.x + sp.shadowR * 0.52;
                        decalData[dO + 1] = sp.y;
                        decalData[dO + 2] = sp.z + sp.shadowR * 0.45;
                        decalData[dO + 3] = sp.shadowR * 1.15;
                        decalData[dO + 4] = isDay > 0.5 ? 0.04 : 0.01;
                        decalData[dO + 5] = isDay > 0.5 ? 0.08 : 0.02;
                        decalData[dO + 6] = isDay > 0.5 ? 0.14 : 0.04;
                        decalData[dO + 7] = isDay > 0.5 ? 0.52 : 0.38;
                        shDecalCount++;
                    }

                    // Dedicated architectural structure lights + local 3D point lights!
                    if (sp.tag && fwdDot < 4200) {
                        // Collect wireless optical transceiver nodes (buildings, spires, camps & cabins) inside mid-view
                        if (fwdDot > 120 && fwdDot < 3400 && (
                            sp.tag === 'bld_spire' || sp.tag === 'camp_firepit' || sp.tag === 'camp_flag'
                            || (sp.kind === 1 && sp.seed < 0.36)
                        )) {
                            const hFrac = sp.tag === 'bld_spire' ? 0.78 : (sp.kind === 1 ? 0.72 : 0.85);
                            wirelessGround.push({
                                x: sp.x, y: sp.y + sp.h * hFrac, z: sp.z,
                                kind: sp.kind === 1 ? 'bld' : 'camp',
                            });
                        }
                        const pushBldLight = (hFrac, xFrac, rad, r, g, b, intensity) => {
                            const hOff = sp.h * hFrac;
                            const xOff = sp.w * xFrac * (sp.flip ? -1 : 1);
                            const lx = sp.x + spUpX * hOff + spRtX * xOff - cam.fwd[0] * 3.8;
                            const ly = sp.y + spUpY * hOff - cam.fwd[1] * 3.8;
                            const lz = sp.z + spUpZ * hOff + spRtZ * xOff - cam.fwd[2] * 3.8;
                            pushBeacon(lx, ly, lz, rad, r, g, b, intensity);
                        };

                        if (sp.tag === 'bld_spire') {
                            // Blinking FAA/ICAO red aviation obstruction beacon at spire apex (visible Day & Night!)
                            const obsBlink = 0.28 + 0.88 * navBlink(t, sp.seed, 1.85, 0.44);
                            pushBldLight(1.05, 0.0, 5.0, 2.95, 0.14, 0.10, obsBlink * (isDay > 0.5 ? 0.58 : 1.12));
                            // Pulsing solarpunk emerald-cyan optical relay crystal + real 3D emerald city point light
                            const relayPulse = 0.70 + 0.30 * Math.sin(t * 2.6 + sp.seed * 19.0);
                            pushBldLight(0.70, 0.0, 5.6, 0.32, 2.45, 1.85, relayPulse * (isDay > 0.5 ? 0.32 : 0.94));
                            if (isDay < 0.5) {
                                pushBldLight(0.24, 0.0, 5.2, 2.55, 1.55, 0.55, 0.85);
                                pushPointLight(sp.x, sp.y + sp.h * 0.78, sp.z, 138.0, 0.55, 2.25, 1.75, 1.45 * relayPulse, 2.5);
                            }
                        } else if (sp.tag === 'camp_firepit') {
                            const flk = 0.78 + 0.22 * Math.sin(t * 9.5 + sp.seed * 37.0) * Math.cos(t * 5.7 + sp.seed * 13.0);
                            pushBldLight(0.38, 0.0, 5.6, 2.75, 1.25, 0.32, flk * (isDay > 0.5 ? 0.32 : 1.05));
                            pushPointLight(sp.x, sp.y + 6.5, sp.z, 78.0, 2.70, 1.18, 0.34, (isDay > 0.5 ? 0.55 : 1.45) * flk, 1.6);
                            // ~58% of campfires emit soft floating woodsmoke rising high into the mountain air!
                            if (sp.seed < 0.58 && fwdDot < 3600) {
                                emitSmokePlume(sp.x, sp.y + sp.h * 0.55, sp.z, sp.seed, isDay > 0.5 ? 0.40 : 0.44, 1.0);
                            }
                        } else if (isDay < 0.5) {
                            if (sp.tag === 'bld_greenhouse') {
                                // Warm botanical grow-light glowing softly through greenhouse glass + local warm 3D light
                                const grow = 0.86 + 0.14 * Math.sin(t * 1.9 + sp.seed * 23.0);
                                pushBldLight(0.42, 0.02, 6.2, 2.45, 1.72, 0.68, 0.82 * grow);
                                if (sp.seed < 0.65) {
                                    pushPointLight(sp.x, sp.y + 9.0, sp.z, 68.0, 2.15, 1.50, 0.65, 0.92 * grow, 0.9);
                                }
                            } else if (sp.tag === 'bld_workshop') {
                                // Warm forge/porch lantern + blinking amber rooftop relay LED on ~52% of workshops
                                const flk = 0.88 + 0.12 * Math.sin(t * 6.4 + sp.seed * 29.0);
                                pushBldLight(0.32, 0.12, 4.8, 2.65, 1.45, 0.44, 0.86 * flk);
                                if (sp.seed > 0.48) {
                                    const led = 0.15 + 0.90 * navBlink(t, sp.seed + 0.31, 2.45, 0.28);
                                    pushBldLight(0.86, -0.06, 3.8, 2.65, 1.68, 0.32, led * 0.92);
                                }
                            } else if (sp.tag === 'bld_townhouse' || sp.tag === 'bld_longhouse' || sp.tag === 'bld_cabin') {
                                // Cozy lit hearth windows & porch lanterns on ~64% of dwellings
                                if (sp.seed < 0.64) {
                                    const flk = 0.90 + 0.10 * Math.sin(t * 5.2 + sp.seed * 41.0);
                                    const wxOff = (sp.seed - 0.32) * 0.42;
                                    pushBldLight(0.36, wxOff, 4.4, 2.55, 1.52, 0.52, 0.82 * flk);
                                    if (sp.tag === 'bld_townhouse' && sp.seed < 0.34) {
                                        // Second-story warm window lamp on taller townhouses
                                        pushBldLight(0.60, -wxOff * 0.7, 3.8, 2.45, 1.48, 0.56, 0.74 * flk);
                                    }
                                }
                            }
                        }
                    }
                }

                for (let b = 0; b < ch.boats.length && sprCount < MAX_SPRITES; b++) {
                    const bt = ch.boats[b];
                    // Smooth inertial maritime navigation with bathymetry shoreline lookahead!
                    if (animDt > 0 && bt.lastStepT !== t) {
                        bt.lastStepT = t;
                        const ang = bt.heading;
                        const hL = sampleTerrainJS(bt.x + Math.cos(ang + 0.55) * 42, bt.z + Math.sin(ang + 0.55) * 42).h01;
                        const hR = sampleTerrainJS(bt.x + Math.cos(ang - 0.55) * 42, bt.z + Math.sin(ang - 0.55) * 42).h01;
                        const hC = sampleTerrainJS(bt.x + Math.cos(ang) * 34, bt.z + Math.sin(ang) * 34).h01;
                        const hFar = sampleTerrainJS(bt.x + Math.cos(ang) * 68, bt.z + Math.sin(ang) * 68).h01;

                        // Gentle organic helm wander in open water, smooth rudder turn away from approaching banks
                        let targetTurn = Math.sin(t * 0.13 + bt.seed * 19.3) * 0.065;
                        const hazard = Math.max(hC, hFar * 0.96);
                        if (hazard > 0.328 || hL > 0.338 || hR > 0.338) {
                            const steerDir = hL < hR ? 1.0 : -1.0;
                            const urgency = clamp((Math.max(hazard, hL, hR) - 0.320) / 0.055, 0.25, 1.0);
                            targetTurn = steerDir * (0.42 + urgency * 0.72);
                        }
                        bt.turnVel += (targetTurn - bt.turnVel) * Math.min(1.0, animDt * 2.1);
                        bt.heading += bt.turnVel * animDt;

                        const hxStep = Math.cos(bt.heading), hzStep = Math.sin(bt.heading);
                        const speedMul = hC > 0.346 ? 0.28 : (hC > 0.334 ? 0.65 : 1.0);
                        const nx = bt.x + hxStep * bt.speed * speedMul * animDt;
                        const nz = bt.z + hzStep * bt.speed * speedMul * animDt;
                        if (sampleTerrainJS(nx, nz).h01 < 0.352) {
                            bt.x = nx;
                            bt.z = nz;
                        }
                        // Update curved wake spline ring-buffer along exact path
                        const tr = bt.trail;
                        tr[0].x = bt.x;
                        tr[0].z = bt.z;
                        const segTarget = bt.isSail ? 4.4 : 5.0;
                        if (Math.hypot(tr[0].x - tr[1].x, tr[0].z - tr[1].z) >= segTarget) {
                            tr.pop();
                            tr.unshift({ x: bt.x, z: bt.z });
                        }
                    }

                    const bx = bt.x, bz = bt.z;
                    const dx = bx - camX, dz = bz - camZ;
                    const fwdDot = dx * fxN + dz * fzN;
                    if (fwdDot < 60 || fwdDot > 5300) continue;

                    const hx = Math.cos(bt.heading), hz = Math.sin(bt.heading);
                    const o = sprCount * 12;
                    spriteData[o] = bx; spriteData[o + 1] = 0.22 + Math.sin(t * 1.45 + bt.seed * 11.0) * 0.12; spriteData[o + 2] = bz;
                    spriteData[o + 3] = bt.h * bt.uv[4];
                    spriteData[o + 4] = bt.uv[0]; spriteData[o + 5] = bt.uv[1]; spriteData[o + 6] = bt.uv[2]; spriteData[o + 7] = bt.uv[3];
                    spriteData[o + 8] = bt.h; spriteData[o + 9] = 3; spriteData[o + 10] = bt.seed; spriteData[o + 11] = bt.heading;
                    sprCount++;
                    if (isDay < 0.5) glowDecals.push([bx, 0.2, bz, 20, 1.25, 0.78, 0.32, 0.19]);
                    if (fwdDot < 3800) {
                        visibleWakes.push(bt);
                    }

                    // Real maritime COLREGs boat navigation lights aligned 100% with live smooth heading (hx, hz)!
                    const stbdX = -hz, stbdZ = hx;
                    const halfBeam = bt.isSail ? 4.8 : 5.4;
                    const bowOff = bt.isSail ? 3.6 : 4.2;
                    const navY = bt.isSail ? 3.2 : 4.0;
                    const dayMul = isDay > 0.5 ? 0.42 : 1.0;

                    // Port (left) bow red navigation light + Starboard (right) bow green navigation light
                    const portPulse = (isDay > 0.5 ? 0.14 : 0.45) + 0.55 * navBlink(t, bt.seed, 2.2, 0.34);
                    const stbdPulse = (isDay > 0.5 ? 0.14 : 0.45) + 0.55 * navBlink(t, bt.seed + 0.5, 2.2, 0.34);
                    pushBeacon(
                        bx + hx * bowOff - stbdX * halfBeam, navY, bz + hz * bowOff - stbdZ * halfBeam,
                        4.2, 2.4, 0.14, 0.12, portPulse * dayMul
                    );
                    pushBeacon(
                        bx + hx * bowOff + stbdX * halfBeam, navY, bz + hz * bowOff + stbdZ * halfBeam,
                        4.2, 0.12, 2.4, 0.42, stbdPulse * dayMul
                    );

                    // Masthead / wheelhouse blinking maritime beacon (amber-white on tugboats, crisp white on sailboats!)
                    if (bt.isSail) {
                        const mastBlink = navBlink(t, bt.seed + 0.23, 2.35, 0.22);
                        const mastBase = isDay > 0.5 ? 0.0 : 0.18;
                        pushBeacon(bx, 15.8, bz, 4.6, 2.3, 2.4, 2.6, (mastBase + mastBlink * 1.05) * (isDay > 0.5 ? 0.55 : 1.0));
                    } else {
                        const tugBlink = navBlink(t, bt.seed + 0.71, 1.75, 0.28);
                        const tugBase = isDay > 0.5 ? 0.0 : 0.22;
                        pushBeacon(bx, 11.4, bz, 5.0, 2.6, 1.55, 0.38, (tugBase + tugBlink * 1.12) * (isDay > 0.5 ? 0.58 : 1.0));
                    }
                }
            }
        }

        // Autonomous flying 3D relay drones (reuses pooled array!)
        for (let i = 0; i < drones.length && sprCount < MAX_SPRITES; i++) {
            const dr = drones[i];
            if (!reducedMotion && !state.paused) {
                dr.ox += dr.vx * dt;
                dr.oz += dr.vz * dt;
            }
            if (dr.oz < -2200) dr.oz += 1950;
            if (dr.oz > -180) dr.oz -= 1950;
            if (dr.ox < -950) dr.ox += 1900;
            if (dr.ox > 950) dr.ox -= 1900;
            const wx = camX + dr.ox;
            const wz = camZ + dr.oz;
            const wy = Math.max(terrainYJS(wx, wz), 0) + dr.alt + Math.sin(t * 1.4 + i) * 3.5;
            dronePositions.push({ x: wx, y: wy, z: wz });
            const o = sprCount * 12;
            spriteData[o] = wx; spriteData[o + 1] = wy; spriteData[o + 2] = wz;
            spriteData[o + 3] = dr.h * dr.uv[4];
            spriteData[o + 4] = dr.uv[0]; spriteData[o + 5] = dr.uv[1]; spriteData[o + 6] = dr.uv[2]; spriteData[o + 7] = dr.uv[3];
            spriteData[o + 8] = dr.h; spriteData[o + 9] = 4; spriteData[o + 10] = dr.seed; spriteData[o + 11] = dr.vx < 0 ? 1 : 0;
            sprCount++;

            // Real FAA/ICAO aviation drone lights: blinking Port (Red) + Starboard (Green) wingtips + White Double-Strobe!
            const dLen = Math.hypot(dr.vx, dr.vz) || 1;
            const dhx = dr.vx / dLen, dhz = dr.vz / dLen;
            const dRightX = -dhz, dRightZ = dhx;
            const wingHalf = 7.4;
            const navDayMul = isDay > 0.5 ? 0.55 : 1.05;
            const redBlink = 0.20 + 0.95 * navBlink(t, dr.seed, 1.12, 0.36);
            const greenBlink = 0.20 + 0.95 * navBlink(t, dr.seed + 0.56, 1.12, 0.36);
            const whiteStrobe = aviationStrobe(t, dr.seed * 1.9);

            // Port wingtip (Red)
            pushBeacon(wx - dRightX * wingHalf, wy + 4.8, wz - dRightZ * wingHalf, 5.4, 2.7, 0.14, 0.12, redBlink * navDayMul);
            // Starboard wingtip (Green)
            pushBeacon(wx + dRightX * wingHalf, wy + 4.8, wz + dRightZ * wingHalf, 5.4, 0.12, 2.7, 0.38, greenBlink * navDayMul);
            // Belly/tail crisp double-flash white anti-collision strobe
            if (whiteStrobe > 0.04) {
                pushBeacon(wx - dhx * 3.5, wy + 3.6, wz - dhz * 3.5, 6.2, 2.8, 2.9, 3.1, whiteStrobe * (isDay > 0.5 ? 0.75 : 1.15));
            }
        }

        // Collect active regional closed electric rail loop(s) & animate 2 modern 5-car electric trains per loop!
        const activeRx = Math.floor((focusX - RAIL_OFF_X) / RAIL_SECTOR);
        const activeRz = Math.floor((focusZ - RAIL_OFF_Z) / RAIL_SECTOR);
        const railLoop = getRailLoop(activeRx, activeRz);
        if (railLoop) {
            // Copy pre-baked static track + viaduct bridges + piers + catenary masts
            if (railVertCount + railLoop.trackVertCount <= MAX_RAIL_VERTS) {
                railVerts.set(railLoop.trackVerts, railVertCount * 10);
                railVertCount += railLoop.trackVertCount;
            }
            // Animate 2 sleek 5-car articulated modern electric trains making realistic stops ONLY at the largest cities!
            const CRUISE_SPEED = 44.0;
            const CAR_COUNT = 5;
            const CAR_LEN = 18.0;
            const CAR_STEP = 19.6;
            const TRAIN_HALF_LEN = (CAR_COUNT - 1) * CAR_STEP * 0.5;
            const stops = railLoop.stationStops;
            const L = railLoop.totalLen;

            for (let tr = 0; tr < 2; tr++) {
                const tst = railLoop.trains[tr];
                if (animDt > 0) {
                    if (tst.dwell > 0) {
                        tst.dwell = Math.max(0, tst.dwell - animDt);
                        tst.speed = 0;
                    } else {
                        // Compute forward distance from center of train to the next largest-city station
                        const sMid = ((tst.s - TRAIN_HALF_LEN) % L + L) % L;
                        let bestDist = 1e9;
                        let bestStop = -1;
                        for (let si = 0; si < stops.length; si++) {
                            let d = (stops[si].s - sMid + L) % L;
                            if (si === tst.lastStopIdx && d < 90.0) continue;
                            if (si === tst.lastStopIdx && d > L - 90.0) continue;
                            if (d < bestDist) { bestDist = d; bestStop = si; }
                        }
                        // Clear lastStopIdx once well past the station
                        if (tst.lastStopIdx >= 0) {
                            const dPrev = Math.min((sMid - stops[tst.lastStopIdx].s + L) % L, (stops[tst.lastStopIdx].s - sMid + L) % L);
                            if (dPrev > 120.0) tst.lastStopIdx = -1;
                        }

                        if (bestStop >= 0 && bestDist < 5.0) {
                            // Come to a smooth complete passenger stop at this major city!
                            tst.dwell = 3.8;
                            tst.speed = 0;
                            tst.lastStopIdx = bestStop;
                        } else {
                            let vTarget = CRUISE_SPEED;
                            if (bestStop >= 0 && bestDist < 180.0) {
                                // Smooth kinematic braking curve v = sqrt(2 * a * d)
                                vTarget = clamp(Math.sqrt(2.0 * 5.8 * bestDist), 3.5, CRUISE_SPEED);
                            }
                            const dv = vTarget - tst.speed;
                            const maxStep = (dv >= 0 ? 11.0 : 15.0) * animDt;
                            tst.speed += clamp(dv, -maxStep, maxStep);
                            tst.s = (tst.s + tst.speed * animDt) % L;
                        }
                    }
                }
                const sHead = tst.s;
                for (let c = 0; c < CAR_COUNT; c++) {
                    const sCar = sHead - c * CAR_STEP;
                    const pF = sampleLoopAtS(railLoop, sCar + CAR_LEN * 0.44);
                    const pR = sampleLoopAtS(railLoop, sCar - CAR_LEN * 0.44);
                    const noseMode = c === 0 ? 1 : (c === CAR_COUNT - 1 ? -1 : 0);
                    const res = emitModernTrainCar(railVerts, railVertCount, pF, pR, 3.15, 5.9, noseMode, c === CAR_COUNT - 1);
                    railVertCount = res.vCount;

                    // Skip external headlight/taillight beacons while car is inside an alpine mountain tunnel!
                    const inTunnel = pF.y < terrainYJS(pF.x, pF.z) - 1.5;
                    if (c === 0 && !inTunnel) {
                        // Dual crisp cool-white LED headlights + real 3D forward headlight beam on tracks & villages!
                        const np = res.nosePos, nr = res.right, nf = res.fwd;
                        const hlMul = isDay > 0.5 ? 0.58 : 1.15;
                        pushBeacon(np[0] - nr[0] * 1.15, np[1], np[2] - nr[2] * 1.15, 4.6, 2.5, 2.7, 3.0, hlMul);
                        pushBeacon(np[0] + nr[0] * 1.15, np[1], np[2] + nr[2] * 1.15, 4.6, 2.5, 2.7, 3.0, hlMul);
                        if (isDay < 0.5) {
                            // Forward headlight point light illuminating tracks, bridge & buildings right ahead!
                            pushPointLight(
                                np[0] + nf[0] * 26.0, np[1] + 5.0, np[2] + nf[2] * 26.0,
                                115.0, 2.1, 2.35, 2.75, 1.35, 2.3
                            );
                            // Warm glowing passenger-coach spill along the moving train!
                            pushPointLight(
                                pR.x - nf[0] * 24.0, pR.y + 6.0, pR.z - nf[2] * 24.0,
                                88.0, 2.45, 1.55, 0.62, 1.05, 1.7
                            );
                        }
                        // Occasional subtle blue-white overhead electric pantograph contact spark!
                        const arcSpark = aviationStrobe(t, railLoop.seed + tr * 0.61);
                        if (arcSpark > 0.42 && hash2(Math.floor(t * 1.3) + tr * 17, 9) > 0.68) {
                            pushBeacon(res.roofPos[0], res.roofPos[1] + 2.8, res.roofPos[2], 4.8, 1.4, 2.5, 3.2, (arcSpark - 0.35) * 1.35);
                        }
                    } else if (c === CAR_COUNT - 1 && !inTunnel) {
                        // Dual crisp red LED taillights on the trailing power car!
                        const tp = res.tailPos, trR = res.right;
                        const tlMul = isDay > 0.5 ? 0.48 : 1.05;
                        pushBeacon(tp[0] - trR[0] * 1.15, tp[1], tp[2] - trR[2] * 1.15, 4.0, 2.85, 0.14, 0.12, tlMul);
                        pushBeacon(tp[0] + trR[0] * 1.15, tp[1], tp[2] + trR[2] * 1.15, 4.0, 2.85, 0.14, 0.12, tlMul);
                    }
                }
            }
        }

        // Pack the top nearest/highest-priority 3D point lights (adaptive mobile cap: 14 mobile / 24 desktop!)
        ptLightCandidates.sort((a, b) => a.score - b.score);
        const ptLightCount = Math.min(ptLightCandidates.length, PERF.maxPtLights);
        for (let i = 0; i < ptLightCount; i++) {
            const L = ptLightCandidates[i];
            const o = i * 4;
            ptLightPosBuf[o] = L.x; ptLightPosBuf[o + 1] = L.y; ptLightPosBuf[o + 2] = L.z; ptLightPosBuf[o + 3] = L.rad;
            ptLightColBuf[o] = L.r; ptLightColBuf[o + 1] = L.g; ptLightColBuf[o + 2] = L.b; ptLightColBuf[o + 3] = L.intensity;
        }

        // 2. INFINITE 3D PERSPECTIVE GEOMETRY CLIPMAP TERRAIN (LIT BY SUN/MOON + 24 REAL 3D POINT LIGHTS!)
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.disable(gl.CULL_FACE);
        gl.useProgram(terrainProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, groundTex);
        gl.uniform1i(uTerrain.u_groundTex, 0);
        gl.uniformMatrix4fv(uTerrain.u_vp, false, vp);
        gl.uniform3f(uTerrain.u_camPos, camX, camY, camZ);
        gl.uniform3f(uTerrain.u_sunDir, sunDir[0], sunDir[1], sunDir[2]);
        gl.uniform1f(uTerrain.u_isDay, isDay);
        gl.uniform1f(uTerrain.u_time, t);
        gl.uniform4f(uTerrain.u_tMapBounds, tMapOriginX, tMapOriginZ, invTM, tMapPacked);
        gl.uniform1i(uTerrain.u_lightCount, ptLightCount);
        if (ptLightCount > 0) {
            gl.uniform4fv(uTerrain.u_lightPos, ptLightPosBuf);
            gl.uniform4fv(uTerrain.u_lightCol, ptLightColBuf);
        }

        for (let i = 0; i < clipTiers.length; i++) {
            const tier = clipTiers[i];
            const sx = Math.floor(focusX / tier.step) * tier.step;
            const sz = Math.floor(focusZ / tier.step) * tier.step;
            gl.uniform2f(uTerrain.u_snapOrigin, sx, sz);
            gl.uniform1f(uTerrain.u_gridStep, tier.step);
            gl.bindVertexArray(tier.mesh.vao);
            gl.drawElements(gl.TRIANGLES, tier.mesh.count, gl.UNSIGNED_INT, 0);
        }

        // 3. TRUE 3D PERSPECTIVE WATER PLANE (WITH REAL NIGHT SETTLEMENT & SPIRE REFLECTIONS!)
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.useProgram(waterProg);
        gl.uniformMatrix4fv(uWater.u_vp, false, vp);
        gl.uniform3f(uWater.u_camPos, camX, camY, camZ);
        gl.uniform3f(uWater.u_sunDir, sunDir[0], sunDir[1], sunDir[2]);
        gl.uniform1f(uWater.u_isDay, isDay);
        gl.uniform1f(uWater.u_time, t);
        gl.uniform4f(uWater.u_tMapBounds, tMapOriginX, tMapOriginZ, invTM, tMapPacked);
        gl.uniform1i(uWater.u_lightCount, ptLightCount);
        if (ptLightCount > 0) {
            gl.uniform4fv(uWater.u_lightPos, ptLightPosBuf);
            gl.uniform4fv(uWater.u_lightCol, ptLightColBuf);
        }
        for (let i = 0; i < waterTiers.length; i++) {
            const tier = waterTiers[i];
            const sx = Math.floor(focusX / tier.step) * tier.step;
            const sz = Math.floor(focusZ / tier.step) * tier.step;
            gl.uniform2f(uWater.u_snapOrigin, sx, sz);
            gl.uniform1f(uWater.u_gridStep, tier.step);
            gl.bindVertexArray(tier.mesh.vao);
            gl.drawElements(gl.TRIANGLES, tier.mesh.count, gl.UNSIGNED_INT, 0);
        }

        // 3B. CURVED HYDRODYNAMIC KELVIN V-WAKES & STERN FOAM WASH (ON WATER UNDER BOATS!)
        if (visibleWakes.length > 0) {
            let wvCount = 0;
            for (let i = 0; i < visibleWakes.length; i++) {
                const bt = visibleWakes[i];
                const tr = bt.trail;
                const nPts = tr.length;
                if (nPts < 2 || wvCount + (nPts - 1) * 6 > MAX_WAKE_VERTS) continue;
                const isTug = bt.isSail ? 0.0 : 1.0;
                const maxHalfW = bt.isSail ? 15.5 : 19.5;
                let prevLx = 0, prevLz = 0, prevRx = 0, prevRz = 0, prevU = 0;
                for (let k = 0; k < nPts; k++) {
                    const p = tr[k];
                    const pPrev = k > 0 ? tr[k - 1] : tr[0];
                    const pNext = k < nPts - 1 ? tr[k + 1] : tr[nPts - 1];
                    let tx = pPrev.x - pNext.x, tz = pPrev.z - pNext.z;
                    const tl = Math.hypot(tx, tz) || 1;
                    tx /= tl; tz /= tl;
                    const nx = -tz, nz = tx;
                    const u = k / (nPts - 1);
                    const hw = 2.6 + u * maxHalfW;
                    const lx = p.x - nx * hw, lz = p.z - nz * hw;
                    const rx = p.x + nx * hw, rz = p.z + nz * hw;
                    if (k > 0) {
                        let o = wvCount * 7;
                        // Tri 1: prevL, prevR, currL
                        wakeVerts[o++] = prevLx; wakeVerts[o++] = 0.20; wakeVerts[o++] = prevLz; wakeVerts[o++] = prevU; wakeVerts[o++] = -1.0; wakeVerts[o++] = bt.seed; wakeVerts[o++] = isTug;
                        wakeVerts[o++] = prevRx; wakeVerts[o++] = 0.20; wakeVerts[o++] = prevRz; wakeVerts[o++] = prevU; wakeVerts[o++] =  1.0; wakeVerts[o++] = bt.seed; wakeVerts[o++] = isTug;
                        wakeVerts[o++] = lx;     wakeVerts[o++] = 0.20; wakeVerts[o++] = lz;     wakeVerts[o++] = u;     wakeVerts[o++] = -1.0; wakeVerts[o++] = bt.seed; wakeVerts[o++] = isTug;
                        // Tri 2: prevR, currR, currL
                        wakeVerts[o++] = prevRx; wakeVerts[o++] = 0.20; wakeVerts[o++] = prevRz; wakeVerts[o++] = prevU; wakeVerts[o++] =  1.0; wakeVerts[o++] = bt.seed; wakeVerts[o++] = isTug;
                        wakeVerts[o++] = rx;     wakeVerts[o++] = 0.20; wakeVerts[o++] = rz;     wakeVerts[o++] = u;     wakeVerts[o++] =  1.0; wakeVerts[o++] = bt.seed; wakeVerts[o++] = isTug;
                        wakeVerts[o++] = lx;     wakeVerts[o++] = 0.20; wakeVerts[o++] = lz;     wakeVerts[o++] = u;     wakeVerts[o++] = -1.0; wakeVerts[o++] = bt.seed; wakeVerts[o++] = isTug;
                        wvCount += 6;
                    }
                    prevLx = lx; prevLz = lz; prevRx = rx; prevRz = rz; prevU = u;
                }
            }
            if (wvCount > 0) {
                gl.useProgram(wakeProg);
                gl.uniformMatrix4fv(uWake.u_vp, false, vp);
                gl.uniform3f(uWake.u_camPos, camX, camY, camZ);
                gl.uniform3f(uWake.u_sunDir, sunDir[0], sunDir[1], sunDir[2]);
                gl.uniform1f(uWake.u_isDay, isDay);
                gl.uniform1f(uWake.u_time, t);
                gl.uniform4f(uWake.u_tMapBounds, tMapOriginX, tMapOriginZ, invTM, tMapPacked);
                gl.bindVertexArray(wakeVao);
                gl.bindBuffer(gl.ARRAY_BUFFER, wakeBuf);
                gl.bufferSubData(gl.ARRAY_BUFFER, 0, wakeVerts.subarray(0, wvCount * 7));
                gl.drawArrays(gl.TRIANGLES, 0, wvCount);
            }
        }

        // 4. DRAW GROUND SHADOWS & SUBTLE NIGHT HEARTHLIGHT BOUNCE
        gl.useProgram(decalProg);
        gl.uniformMatrix4fv(uDecal.u_vp, false, vp);
        gl.uniform3f(uDecal.u_camPos, camX, camY, camZ);
        gl.uniform1f(uDecal.u_isDay, isDay);
        gl.uniform4f(uDecal.u_tMapBounds, tMapOriginX, tMapOriginZ, invTM, tMapPacked);
        gl.bindVertexArray(decalVao);
        if (shDecalCount > 0) {
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            gl.bindBuffer(gl.ARRAY_BUFFER, decalInstBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, decalData.subarray(0, shDecalCount * 8));
            gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, shDecalCount);
        }
        if (glowDecals.length > 0) {
            const gc = Math.min(glowDecals.length, MAX_DECALS);
            for (let i = 0; i < gc; i++) {
                const g = glowDecals[i];
                const dO = i * 8;
                decalData[dO] = g[0]; decalData[dO+1] = g[1]; decalData[dO+2] = g[2]; decalData[dO+3] = g[3];
                decalData[dO+4] = g[4]; decalData[dO+5] = g[5]; decalData[dO+6] = g[6]; decalData[dO+7] = g[7];
            }
            gl.blendFunc(gl.ONE, gl.ONE);
            gl.bindBuffer(gl.ARRAY_BUFFER, decalInstBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, decalData.subarray(0, gc * 8));
            gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, gc);
        }

        // 4B. DRAW 3D ELECTRIFIED RAIL LOOP, RIVER VIADUCTS & 2 ARTICULATED MODERN ELECTRIC TRAINS!
        if (railVertCount > 0) {
            gl.enable(gl.DEPTH_TEST);
            gl.disable(gl.BLEND);
            gl.depthMask(true);
            gl.useProgram(railProg);
            gl.uniformMatrix4fv(uRail.u_vp, false, vp);
            gl.uniform3f(uRail.u_camPos, camX, camY, camZ);
            gl.uniform3f(uRail.u_sunDir, sunDir[0], sunDir[1], sunDir[2]);
            gl.uniform1f(uRail.u_isDay, isDay);
            gl.uniform1f(uRail.u_time, t);
            gl.uniform4f(uRail.u_tMapBounds, tMapOriginX, tMapOriginZ, invTM, tMapPacked);
            gl.uniform1i(uRail.u_lightCount, ptLightCount);
            if (ptLightCount > 0) {
                gl.uniform4fv(uRail.u_lightPos, ptLightPosBuf);
                gl.uniform4fv(uRail.u_lightCol, ptLightColBuf);
            }
            gl.bindVertexArray(railVao);
            gl.bindBuffer(gl.ARRAY_BUFFER, railBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, railVerts.subarray(0, railVertCount * 10));
            gl.drawArrays(gl.TRIANGLES, 0, railVertCount);
        }

        // 5. DRAW ALL 2D DIORAMA SPRITES AS INSTANCED Y-AXIS 3D BILLBOARDS WITH REAL 3D PBR + POINT LIGHTS!
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        gl.useProgram(spriteProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        gl.uniform1i(uSprite.u_atlasTex, 0);
        gl.uniformMatrix4fv(uSprite.u_vp, false, vp);
        gl.uniform3f(uSprite.u_camRight, cam.right[0], cam.right[1], cam.right[2]);
        gl.uniform3f(uSprite.u_camUp, cam.up[0], cam.up[1], cam.up[2]);
        gl.uniform3f(uSprite.u_camFwd, cam.fwd[0], cam.fwd[1], cam.fwd[2]);
        gl.uniform3f(uSprite.u_camPos, camX, camY, camZ);
        gl.uniform3f(uSprite.u_sunDir, sunDir[0], sunDir[1], sunDir[2]);
        gl.uniform1f(uSprite.u_isDay, isDay);
        gl.uniform1f(uSprite.u_time, t);
        gl.uniform4f(uSprite.u_tMapBounds, tMapOriginX, tMapOriginZ, invTM, tMapPacked);
        gl.uniform1i(uSprite.u_lightCount, ptLightCount);
        if (ptLightCount > 0) {
            gl.uniform4fv(uSprite.u_lightPos, ptLightPosBuf);
            gl.uniform4fv(uSprite.u_lightCol, ptLightColBuf);
        }
        gl.bindVertexArray(spriteVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, spriteInstBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, spriteData.subarray(0, sprCount * 12));
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, sprCount);

        // 5B. DRAW 3D FLOATING WISPY CAMPFIRE SMOKE PLUMES
        if (smokeCount > 0) {
            gl.enable(gl.DEPTH_TEST);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            gl.depthMask(false);
            gl.useProgram(smokeProg);
            gl.uniformMatrix4fv(uSmoke.u_vp, false, vp);
            gl.uniform3f(uSmoke.u_camRight, cam.right[0], cam.right[1], cam.right[2]);
            gl.uniform3f(uSmoke.u_camUp, cam.up[0], cam.up[1], cam.up[2]);
            gl.uniform3f(uSmoke.u_camPos, camX, camY, camZ);
            gl.uniform3f(uSmoke.u_sunDir, sunDir[0], sunDir[1], sunDir[2]);
            gl.uniform1f(uSmoke.u_isDay, isDay);
            gl.uniform1f(uSmoke.u_time, t);
            gl.uniform4f(uSmoke.u_tMapBounds, tMapOriginX, tMapOriginZ, invTM, tMapPacked);
            gl.bindVertexArray(smokeVao);
            gl.bindBuffer(gl.ARRAY_BUFFER, smokeInstBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, smokeData.subarray(0, smokeCount * 8));
            gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, smokeCount);
        }

        // 6. TRUE 3D GAUSSIAN ANTI-ALIASED SAGGING MESH CABLES & OPTICAL LASERS (CACHED POLYLINES = 0 terrainYJS/FRAME!)
        let lvCount = 0;
        activeLinkKeys.clear();
        for (let i = 0; i < visibleHubs.length; i++) {
            const a = visibleHubs[i];
            let links = 0;
            for (let j = i + 1; j < visibleHubs.length && links < 2; j++) {
                const b = visibleHubs[j];
                const d = Math.hypot(a.x - b.x, a.z - b.z);
                if (d < 70 || d > 540) continue;
                links++;

                const pairKey = a.id < b.id ? (a.id + '|' + b.id) : (b.id + '|' + a.id);
                activeLinkKeys.add(pairKey);
                const isMajor = (a.type === 'city' || b.type === 'city');
                let st = cableFlashes.get(pairKey);
                if (!st) {
                    // Pre-bake 8-segment 3D sagging cable polyline ONCE per pair (eliminates ~700 terrainYJS calls/frame!)
                    const segs = 8;
                    const pts = new Float32Array((segs + 1) * 3);
                    for (let k = 0; k <= segs; k++) {
                        const u = k / segs;
                        const px = lerp(a.x, b.x, u), pz = lerp(a.z, b.z, u);
                        const py = Math.max(lerp(a.y + 10, b.y + 10, u) - Math.sin(u * Math.PI) * 4, terrainYJS(px, pz) + 6);
                        pts[k * 3] = px; pts[k * 3 + 1] = py; pts[k * 3 + 2] = pz;
                    }
                    st = {
                        cooldown: expRand(isMajor ? 5.5 : 10.0, 0.8, 20.0),
                        flashLeft: 0,
                        flashDur: 0.12,
                        peakAmp: 1.0,
                        burstLeft: 0,
                        pts,
                        segs,
                    };
                    cableFlashes.set(pairKey, st);
                }

                let flashAmp = 0.0;
                if (st.flashLeft > 0) {
                    if (animDt > 0) st.flashLeft = Math.max(0, st.flashLeft - animDt);
                    const p = 1.0 - (st.flashLeft / Math.max(st.flashDur, 0.01));
                    // Snappy optical packet rise + smooth exponential-feel decay
                    const env = p < 0.22 ? (p / 0.22) : Math.pow(Math.max(0.0, 1.0 - (p - 0.22) / 0.78), 1.65);
                    flashAmp = env * st.peakAmp;
                } else if (animDt > 0) {
                    st.cooldown -= animDt;
                    if (st.cooldown <= 0) {
                        st.flashDur = 0.065 + Math.random() * 0.145;
                        st.flashLeft = st.flashDur;
                        st.peakAmp = 0.58 + Math.random() * 0.58;
                        if (st.burstLeft > 0) {
                            st.burstLeft--;
                            st.cooldown = 0.06 + Math.random() * 0.18;
                        } else if (Math.random() < (isMajor ? 0.18 : 0.11)) {
                            st.burstLeft = 1 + Math.floor(Math.random() * 2);
                            st.cooldown = 0.06 + Math.random() * 0.18;
                        } else {
                            st.cooldown = expRand(isMajor ? 7.5 : 14.0, 1.4, 26.0);
                        }
                        flashAmp = st.peakAmp * 0.75;
                    }
                }

                const restCol = isDay > 0.5 ? 0.52 : 0.34;
                const peakCol = isDay > 0.5 ? 2.65 : 3.45;
                const colV = lerp(restCol, peakCol, flashAmp);
                const alpha = lerp(isDay > 0.5 ? 0.22 : 0.17, 0.92, Math.min(1.0, flashAmp));
                const w = lerp(0.95, 2.25, Math.min(1.0, flashAmp));
                const pts = st.pts;
                const segs = st.segs;
                for (let k = 0; k < segs; k++) {
                    const o0 = k * 3, o1 = o0 + 3;
                    lvCount = pushRibbon3D(lineVerts, lvCount, pts[o0], pts[o0 + 1], pts[o0 + 2], pts[o1], pts[o1 + 1], pts[o1 + 2], camPosReuse, cam.right, w, colV, colV, colV, alpha);
                }
            }
        }
        if (cableFlashes.size > 380) {
            for (const key of cableFlashes.keys()) {
                if (!activeLinkKeys.has(key)) cableFlashes.delete(key);
            }
        }

        if (animDt > 0) laserTimer -= animDt;
        if (laserTimer <= 0 && (wirelessGround.length + dronePositions.length) >= 2) {
            // Organic Poisson cadence for crisp wireless optical relays (camp/building <-> drone <-> building)
            laserTimer = Math.random() < 0.18
                ? (0.09 + Math.random() * 0.16)
                : expRand(0.95, 0.28, 2.8);

            // Include visible boats as occasional maritime wireless nodes too
            const inViewDrones = [];
            for (let i = 0; i < dronePositions.length; i++) {
                const d = dronePositions[i];
                const df = (d.x - camX) * fxN + (d.z - camZ) * fzN;
                if (df > 120 && df < 3200) inViewDrones.push({ x: d.x, y: d.y + 3.5, z: d.z, kind: 'drone' });
            }

            const pickDroneSource = inViewDrones.length > 0 && Math.random() < 0.44;
            const srcPool = pickDroneSource ? inViewDrones : wirelessGround;
            if (srcPool.length > 0) {
                const a = srcPool[Math.floor(Math.random() * srcPool.length)];
                // Find real nearby line-of-sight neighbors (prevents dropping 90% of attempts across the huge map!)
                const candidates = [];
                if (a.kind !== 'drone') {
                    for (let i = 0; i < inViewDrones.length; i++) {
                        const b = inViewDrones[i];
                        const dist = Math.hypot(a.x - b.x, a.z - b.z);
                        if (dist > 70 && dist < 1180) { candidates.push(b); candidates.push(b); } // Favor drone relays
                    }
                }
                for (let i = 0; i < wirelessGround.length; i++) {
                    const b = wirelessGround[i];
                    if (b === a) continue;
                    const dist = Math.hypot(a.x - b.x, a.z - b.z);
                    if (dist > 85 && dist < 1050) candidates.push(b);
                }
                for (let i = 0; i < visibleWakes.length; i++) {
                    const bt = visibleWakes[i];
                    const dist = Math.hypot(a.x - bt.x, a.z - bt.z);
                    if (dist > 85 && dist < 950) candidates.push({ x: bt.x, y: bt.isSail ? 12 : 9, z: bt.z, kind: 'boat' });
                }

                if (candidates.length > 0) {
                    const b = candidates[Math.floor(Math.random() * candidates.length)];
                    lasers.push({
                        ax: a.x, ay: a.y, az: a.z,
                        bx: b.x, by: b.y, bz: b.z,
                        life: 0, maxLife: 0.16 + Math.random() * 0.18,
                        amp: 0.85 + Math.random() * 0.35,
                    });
                }
            }
        }
        const camPosLaser = [camX, camY, camZ];
        for (let i = lasers.length - 1; i >= 0; i--) {
            const l = lasers[i];
            if (animDt > 0) l.life += animDt;
            if (l.life >= l.maxLife) { lasers.splice(i, 1); continue; }
            const env = Math.sin((l.life / l.maxLife) * Math.PI);
            const bright = (isDay > 0.5 ? 3.8 : 4.8) * env * (l.amp || 1.0);
            lvCount = pushRibbon3D(lineVerts, lvCount, l.ax, l.ay, l.az, l.bx, l.by, l.bz, camPosLaser, cam.right, 2.35 * (0.45 + 0.55 * env), bright, bright, bright, Math.min(1.0, env * 1.15));
            // Crisp white optical transceiver flash at both ends of the wireless laser!
            pushBeacon(l.ax, l.ay, l.az, 5.2, 2.8, 2.9, 3.0, env * (isDay > 0.5 ? 0.72 : 1.05));
            pushBeacon(l.bx, l.by, l.bz, 5.2, 2.8, 2.9, 3.0, env * (isDay > 0.5 ? 0.72 : 1.05));
        }

        if (lvCount > 0) {
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
            gl.depthMask(false);
            gl.useProgram(lineProg);
            gl.uniformMatrix4fv(uLine.u_vp, false, vp);
            gl.bindVertexArray(lineVao);
            gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, lineVerts.subarray(0, lvCount * 8));
            gl.drawArrays(gl.TRIANGLES, 0, lvCount);
        }

        // 6A. INSTANCED 3D HDR NAVIGATION LIGHTS & STROBES (DRONES & BOATS!)
        if (beaconCount > 0) {
            gl.enable(gl.DEPTH_TEST);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
            gl.depthMask(false);
            gl.useProgram(beaconProg);
            gl.uniformMatrix4fv(uBeacon.u_vp, false, vp);
            gl.uniform3f(uBeacon.u_camPos, camX, camY, camZ);
            gl.uniform3f(uBeacon.u_camRight, cam.right[0], cam.right[1], cam.right[2]);
            gl.uniform3f(uBeacon.u_camUp, cam.up[0], cam.up[1], cam.up[2]);
            gl.bindVertexArray(beaconVao);
            gl.bindBuffer(gl.ARRAY_BUFFER, beaconInstBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, beaconData.subarray(0, beaconCount * 8));
            gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, beaconCount);
        }

        // 6B. FLIGHT-SIM 3D VOLUMETRIC CLOUDS + GOD RAYS + NIGHT DOMES INTO HALF-RES FBO (~3x-5x FASTER + SMOOTH!)
        gl.bindFramebuffer(gl.FRAMEBUFFER, cloudFbo);
        gl.viewport(0, 0, cloudW, cloudH);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.depthMask(false);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(cloudDeckProg);
        gl.bindVertexArray(emptyVao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_3D, cloudNoise3D.baseTex);
        gl.uniform1i(uCloudDk.u_cloudBase3D, 0);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_3D, cloudNoise3D.detailTex);
        gl.uniform1i(uCloudDk.u_cloudDetail3D, 4);
        gl.uniformMatrix4fv(uCloudDk.u_invVP, false, invVP);
        gl.uniform3f(uCloudDk.u_camPos, camX, camY, camZ);
        gl.uniform3f(uCloudDk.u_sunDir, sunDir[0], sunDir[1], sunDir[2]);
        gl.uniform1f(uCloudDk.u_isDay, isDay);
        gl.uniform1f(uCloudDk.u_time, t);
        gl.uniform1i(uCloudDk.u_cloudSteps, PERF.cloudSteps);
        gl.uniform4f(uCloudDk.u_tMapBounds, tMapOriginX, tMapOriginZ, invTM, tMapPacked);
        gl.uniform1i(uCloudDk.u_lightCount, ptLightCount);
        if (ptLightCount > 0) {
            gl.uniform4fv(uCloudDk.u_lightPos, ptLightPosBuf);
            gl.uniform4fv(uCloudDk.u_lightCol, ptLightColBuf);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        // 6C. SOFT UPSAMPLE & PREMULTIPLIED-ALPHA COMPOSITE OVER MAIN HDR SCENE FBO
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, width, height);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(cloudBlitProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, cloudFboTex);
        gl.uniform1i(uCloudBlit.u_cloudTex, 0);
        gl.uniform2f(uCloudBlit.u_invCloudRes, 1.0 / cloudW, 1.0 / cloudH);
        gl.bindVertexArray(emptyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        // 7. FULLSCREEN GPU POST-PROCESSING (TILT-SHIFT DoF, SILKY OPTICAL BLOOM, ACES FILMIC)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.useProgram(postProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, fboTex);
        gl.uniform1i(uPost.u_sceneTex, 0);
        gl.uniform2f(uPost.u_resolution, width, height);
        gl.uniform1f(uPost.u_isDay, isDay);
        gl.uniform1f(uPost.u_dofEnabled, state.dofEnabled ? 1.0 : 0.0);
        gl.bindVertexArray(emptyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        if (!reducedMotion) requestAnimationFrame(frame);
    }

    let started = false;
    function boot() {
        if (started) return;
        started = true;
        requestAnimationFrame(frame);
    }
    const poll = setInterval(() => {
        if (assetsLoaded >= 2) { clearInterval(poll); boot(); }
    }, 8);
    setTimeout(() => { clearInterval(poll); boot(); }, 80);
})();
