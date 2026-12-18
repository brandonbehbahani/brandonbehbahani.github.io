/**
 * Custom GLSL shaders for a high-definition 2D Navier-Stokes atmospheric fluid vessel.
 * Uses MacCormack (BFECC) advection on high-resolution pigment FBOs seeded with sparse,
 * asymmetric neon-in-obsidian pockets and pre-mixed via planetary jet-stream shears
 * into an understated, turbulent alien-atmosphere aesthetic.
 */

export const FLUID_BASE_VERT = /* glsl */ `
  precision highp float;

  attribute vec2 position;
  attribute vec2 uv;

  uniform vec2 uTexelSize;

  varying vec2 vUv;
  varying vec2 vL;
  varying vec2 vR;
  varying vec2 vT;
  varying vec2 vB;

  void main() {
    vUv = uv;
    vL = vUv - vec2(uTexelSize.x, 0.0);
    vR = vUv + vec2(uTexelSize.x, 0.0);
    vT = vUv + vec2(0.0, uTexelSize.y);
    vB = vUv - vec2(0.0, uTexelSize.y);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const FLUID_CLEAR_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  uniform sampler2D uTexture;
  uniform float uValue;

  void main() {
    gl_FragColor = uValue * texture2D(uTexture, vUv);
  }
`;

export const FLUID_SPLAT_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  uniform sampler2D uTarget;
  uniform float uAspectRatio;
  uniform vec3 uColor;
  uniform vec2 uPoint;
  uniform float uRadius;
  uniform float uBlendMode;   // 0.0 = additive (velocity), 1.0 = soft pigment mix
  uniform float uMixStrength; // smooth temporal envelope for edge-nozzle jets

  void main() {
    vec2 p = vUv - uPoint;
    p.x *= uAspectRatio;
    float splat = exp(-dot(p, p) / max(uRadius, 0.0001));
    vec3 base = texture2D(uTarget, vUv).xyz;

    vec3 outColor = uBlendMode > 0.5
      ? mix(base, uColor, clamp(splat * uMixStrength, 0.0, 0.65))
      : base + splat * uColor;

    gl_FragColor = vec4(outColor, 1.0);
  }
`;

/**
 * Seeds sparse, organically scattered, asymmetric pigment pockets suspended in vast
 * deep obsidian space (zero uniform stripes). Pre-advected on boot into a deeply mixed,
 * understated exoplanet atmosphere that stays conserved without random spawning.
 */
export const FLUID_SEED_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  uniform float uSeed;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
      mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = p * 2.04 + vec2(11.7, 6.3);
      a *= 0.5;
    }
    return v;
  }

  // Organic irregular domain-warped paint pocket
  float pocket(vec2 p, vec2 center, vec2 radii, float warpAmt) {
    vec2 d = (p - center) / radii;
    float r = length(d) + (fbm(p * 4.8 + center * 7.1 + uSeed) - 0.5) * warpAmt;
    return 1.0 - smoothstep(0.42, 0.95, r);
  }

  void main() {
    vec2 seedOff = vec2(uSeed * 3.7, uSeed * 5.3);
    vec2 warp1 = vec2(
      fbm(vUv * 3.1 + seedOff + vec2(1.4, 3.8)) - 0.5,
      fbm(vUv * 3.1 + seedOff + vec2(7.9, 2.2)) - 0.5
    );
    // Second domain-swirl octave pre-blends pockets in 1 GPU pass so mount needs minimal warm-up steps
    vec2 q = vUv + warp1 * 0.24;
    vec2 warp2 = vec2(
      fbm(q * 2.4 + seedOff + vec2(4.2, 8.1)) - 0.5,
      fbm(q * 2.4 + seedOff + vec2(9.3, 1.7)) - 0.5
    );
    vec2 p = q + warp2 * 0.14;

    // Understated, deep UV-lit planetary pigment tones
    vec3 uvTeal    = vec3(0.00, 0.72, 0.62);  // Deep bioluminescent aqua-teal
    vec3 uvCobalt  = vec3(0.05, 0.34, 0.88);  // Deep atmospheric cobalt blue
    vec3 uvViolet  = vec3(0.42, 0.12, 0.82);  // Deep ultraviolet indigo-purple
    vec3 uvMagenta = vec3(0.84, 0.12, 0.48);  // Muted sunset neon pink-magenta

    // Balanced full-viewport asymmetric pockets (spans left, center, and right evenly)
    float sA = sin(uSeed * 1.9) * 0.06;
    float cA = cos(uSeed * 2.3) * 0.06;

    float kTealA    = pocket(p, vec2(0.18 + sA, 0.72 + cA), vec2(0.21, 0.14), 0.68);
    float kTealB    = pocket(p, vec2(0.68 - cA, 0.58 + sA), vec2(0.22, 0.14), 0.68);
    float kTealC    = pocket(p, vec2(0.42 + cA, 0.18 - sA), vec2(0.20, 0.12), 0.70);

    float kCobaltA  = pocket(p, vec2(0.24 - cA, 0.28 + sA), vec2(0.22, 0.14), 0.68);
    float kCobaltB  = pocket(p, vec2(0.54 + sA, 0.80 - cA), vec2(0.23, 0.13), 0.66);
    float kCobaltC  = pocket(p, vec2(0.84 - sA, 0.24 + cA), vec2(0.20, 0.14), 0.68);

    float kVioletA  = pocket(p, vec2(0.14 + cA, 0.46 - sA), vec2(0.20, 0.15), 0.70);
    float kVioletB  = pocket(p, vec2(0.48 - sA, 0.48 + cA), vec2(0.22, 0.15), 0.68);
    float kVioletC  = pocket(p, vec2(0.82 + sA, 0.74 - cA), vec2(0.21, 0.14), 0.70);

    float kMagentaA = pocket(p, vec2(0.32 + sA, 0.64 + cA), vec2(0.19, 0.13), 0.72);
    float kMagentaB = pocket(p, vec2(0.76 - cA, 0.44 - sA), vec2(0.20, 0.13), 0.70);
    float kMagentaC = pocket(p, vec2(0.62 + cA, 0.22 + sA), vec2(0.18, 0.12), 0.70);

    vec3 col = vec3(0.0);
    col = mix(col, uvViolet,  clamp(kVioletA + kVioletB * 0.85 + kVioletC * 0.85, 0.0, 1.0) * 0.85);
    col = mix(col, uvCobalt,  clamp(kCobaltA + kCobaltB * 0.85 + kCobaltC * 0.85, 0.0, 1.0) * 0.88);
    col = mix(col, uvTeal,    clamp(kTealA + kTealB * 0.85 + kTealC * 0.8, 0.0, 1.0) * 0.85);
    col = mix(col, uvMagenta, clamp(kMagentaA + kMagentaB * 0.85 + kMagentaC * 0.8, 0.0, 1.0) * 0.82);

    // Carve irregular dark atmospheric rifts across all quadrants so obsidian voids breathe through
    float rifts = smoothstep(0.48, 0.70, fbm(p * 5.2 + seedOff + vec2(4.2, 9.1)));
    col *= (1.0 - rifts * 0.80);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const FLUID_CURL_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vL;
  varying vec2 vR;
  varying vec2 vT;
  varying vec2 vB;
  uniform sampler2D uVelocity;

  void main() {
    float L = texture2D(uVelocity, vL).y;
    float R = texture2D(uVelocity, vR).y;
    float T = texture2D(uVelocity, vT).x;
    float B = texture2D(uVelocity, vB).x;
    float vorticity = R - L - T + B;
    gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
  }
`;

export const FLUID_VORTICITY_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying vec2 vL;
  varying vec2 vR;
  varying vec2 vT;
  varying vec2 vB;
  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform float uCurlStrength;
  uniform float uDt;

  void main() {
    float L = texture2D(uCurl, vL).x;
    float R = texture2D(uCurl, vR).x;
    float T = texture2D(uCurl, vT).x;
    float B = texture2D(uCurl, vB).x;
    float C = texture2D(uCurl, vUv).x;

    vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
    force /= length(force) + 0.0001;
    force *= uCurlStrength * C;
    force.y *= -1.0;

    vec2 velocity = texture2D(uVelocity, vUv).xy;
    velocity += force * uDt;

    // Subtle but apparent right-to-left prevailing planetary current (tapered at walls to prevent streaks)
    float wallTaper = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
    velocity.x -= 3.4 * wallTaper * uDt;

    velocity = clamp(velocity, vec2(-950.0), vec2(950.0));
    gl_FragColor = vec4(velocity, 0.0, 1.0);
  }
`;

export const FLUID_DIVERGENCE_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying vec2 vL;
  varying vec2 vR;
  varying vec2 vT;
  varying vec2 vB;
  uniform sampler2D uVelocity;

  void main() {
    float L = texture2D(uVelocity, vL).x;
    float R = texture2D(uVelocity, vR).x;
    float T = texture2D(uVelocity, vT).y;
    float B = texture2D(uVelocity, vB).y;

    vec2 C = texture2D(uVelocity, vUv).xy;
    if (vL.x < 0.0) { L = -C.x; }
    if (vR.x > 1.0) { R = -C.x; }
    if (vT.y > 1.0) { T = -C.y; }
    if (vB.y < 0.0) { B = -C.y; }

    float div = 0.5 * (R - L + T - B);
    gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
  }
`;

export const FLUID_PRESSURE_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying vec2 vL;
  varying vec2 vR;
  varying vec2 vT;
  varying vec2 vB;
  uniform sampler2D uPressure;
  uniform sampler2D uDivergence;

  void main() {
    float L = texture2D(uPressure, vL).x;
    float R = texture2D(uPressure, vR).x;
    float T = texture2D(uPressure, vT).x;
    float B = texture2D(uPressure, vB).x;
    float divergence = texture2D(uDivergence, vUv).x;
    float pressure = (L + R + B + T - divergence) * 0.25;
    gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
  }
`;

export const FLUID_GRADIENT_SUBTRACT_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  varying vec2 vL;
  varying vec2 vR;
  varying vec2 vT;
  varying vec2 vB;
  uniform sampler2D uPressure;
  uniform sampler2D uVelocity;

  void main() {
    float L = texture2D(uPressure, vL).x;
    float R = texture2D(uPressure, vR).x;
    float T = texture2D(uPressure, vT).x;
    float B = texture2D(uPressure, vB).x;
    vec2 velocity = texture2D(uVelocity, vUv).xy;
    velocity -= vec2(R - L, T - B);
    gl_FragColor = vec4(velocity, 0.0, 1.0);
  }
`;

export const FLUID_ADVECTION_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uSource;
  uniform vec2 uVelTexelSize;
  uniform float uDt;
  uniform float uDissipation;

  void main() {
    vec2 coord = vUv - uDt * texture2D(uVelocity, vUv).xy * uVelTexelSize;
    vec4 result = texture2D(uSource, clamp(coord, vec2(0.001), vec2(0.999)));
    float decay = clamp(uDissipation, 0.85, 1.0);
    gl_FragColor = result * decay;
  }
`;

/**
 * Second-order MacCormack (BFECC) advection with neighborhood min/max limiter.
 * Preserves crisp planetary-atmosphere cloud filaments and vortex whorls cleanly.
 */
export const FLUID_MACCORMACK_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uSource;
  uniform sampler2D uPhiHat;
  uniform sampler2D uPhiHatRev;
  uniform vec2 uVelTexelSize;
  uniform vec2 uDyeTexelSize;
  uniform float uDt;
  uniform float uDissipation;

  void main() {
    vec2 vel = texture2D(uVelocity, vUv).xy;
    vec2 backCoord = clamp(vUv - uDt * vel * uVelTexelSize, vec2(0.001), vec2(0.999));

    vec2 halfPx = uDyeTexelSize * 0.5;
    vec3 s00 = texture2D(uSource, clamp(backCoord + vec2(-halfPx.x, -halfPx.y), 0.001, 0.999)).rgb;
    vec3 s10 = texture2D(uSource, clamp(backCoord + vec2( halfPx.x, -halfPx.y), 0.001, 0.999)).rgb;
    vec3 s01 = texture2D(uSource, clamp(backCoord + vec2(-halfPx.x,  halfPx.y), 0.001, 0.999)).rgb;
    vec3 s11 = texture2D(uSource, clamp(backCoord + vec2( halfPx.x,  halfPx.y), 0.001, 0.999)).rgb;

    vec3 minBound = min(min(s00, s10), min(s01, s11));
    vec3 maxBound = max(max(s00, s10), max(s01, s11));

    vec3 phiN = texture2D(uSource, vUv).rgb;
    vec3 phiHat = texture2D(uPhiHat, vUv).rgb;
    vec3 phiHatRev = texture2D(uPhiHatRev, vUv).rgb;

    vec3 corrected = phiHat + 0.5 * (phiN - phiHatRev);
    vec3 finalPigment = clamp(corrected, minBound, maxBound) * clamp(uDissipation, 0.99, 1.0);

    gl_FragColor = vec4(finalPigment, 1.0);
  }
`;

/**
 * Dual-Theme Optical Render Pass:
 * - Dark mode (uLightMode = 0.0): Understated exoplanet atmosphere in pitch-obsidian space.
 * - Light mode (uLightMode = 1.0): Translucent neon pigments mixed with crystal-clear water
 *   over a crisp white studio lightbox, with liquid refraction, Beer-Lambert depth, and sheen.
 */
export const FLUID_DISPLAY_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  uniform sampler2D uDye;
  uniform sampler2D uVelocity;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uBloomIntensity;
  uniform float uChromaticShift;
  uniform float uLightMode;
  uniform float uFastMode;

  vec3 filmicToneMap(vec3 x) {
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 vel = texture2D(uVelocity, vUv).xy;
    float speed = length(vel);

    // Subtle optical dispersion strictly along fast-shearing fluid currents
    vec2 dispDir = speed > 0.0001 ? normalize(vel) : vec2(1.0, 0.0);
    float dispAmt = uChromaticShift * min(speed * 0.00015, 0.0042);
    vec2 uvOffset = dispDir * dispAmt;

    float r = texture2D(uDye, clamp(vUv + uvOffset, 0.0, 1.0)).r;
    float g = texture2D(uDye, vUv).g;
    float b = texture2D(uDye, clamp(vUv - uvOffset, 0.0, 1.0)).b;
    vec3 rawFluid = vec3(r, g, b);

    // Fine gradient taps for liquid-film filament relief & clear-water refraction
    // On mobile fast mode (uFastMode > 0.5), skip multi-tap scatter & shadow blur loops
    // to cut fragment texture fetches from 21/px down to 4/px!
    vec2 px = 1.8 / max(uResolution, vec2(1.0));
    float gradMag = 0.0;
    float filamentCrest = 0.0;
    vec2 grad = vec2(0.0);
    vec3 scatter = rawFluid;

    if (uFastMode < 0.5) {
      vec3 pL = texture2D(uDye, clamp(vUv - vec2(px.x, 0.0), 0.0, 1.0)).rgb;
      vec3 pR = texture2D(uDye, clamp(vUv + vec2(px.x, 0.0), 0.0, 1.0)).rgb;
      vec3 pT = texture2D(uDye, clamp(vUv + vec2(0.0, px.y), 0.0, 1.0)).rgb;
      vec3 pB = texture2D(uDye, clamp(vUv - vec2(0.0, px.y), 0.0, 1.0)).rgb;

      vec2 scatterPx = 5.0 / max(uResolution, vec2(1.0));
      scatter = (
        texture2D(uDye, clamp(vUv + vec2(scatterPx.x, 0.0), 0.0, 1.0)).rgb +
        texture2D(uDye, clamp(vUv - vec2(scatterPx.x, 0.0), 0.0, 1.0)).rgb +
        texture2D(uDye, clamp(vUv + vec2(0.0, scatterPx.y), 0.0, 1.0)).rgb +
        texture2D(uDye, clamp(vUv - vec2(0.0, scatterPx.y), 0.0, 1.0)).rgb +
        texture2D(uDye, clamp(vUv + scatterPx * 1.4, 0.0, 1.0)).rgb +
        texture2D(uDye, clamp(vUv - scatterPx * 1.4, 0.0, 1.0)).rgb
      ) / 6.0;

      float hL = length(pL);
      float hR = length(pR);
      float hT = length(pT);
      float hB = length(pB);
      grad = vec2(hR - hL, hT - hB);
      gradMag = length(grad);
      filamentCrest = smoothstep(0.015, 0.18, gradMag);
    }

    float density = length(rawFluid);
    float presence = smoothstep(0.02, 0.65, density);

    // Subtle velocity-refracted architectural coordinate grid
    vec2 gridUv = vUv * uResolution / 72.0;
    vec2 warpedUv = gridUv - vel * 0.0055;
    vec2 gridCell = abs(fract(warpedUv - 0.5) - 0.5) / vec2(1.0 / 72.0);
    float gridLine = 1.0 - min(min(gridCell.x, gridCell.y), 1.0);

    float dither = (hash12(gl_FragCoord.xy + fract(uTime) * 60.0) - 0.5) / 255.0;

    if (uLightMode > 0.5) {
      // --- LIGHT MODE: Translucent Coastal & Mineral Ink in Clear Water over Warm Alabaster ---
      // 1. Warm architectural alabaster-stone distant floor (editorial, sunlit, zero cold gray)
      vec3 floorCenter = vec3(0.945, 0.937, 0.918); // #F1EFEA warm gallery alabaster
      vec3 floorOuter  = vec3(0.894, 0.878, 0.847); // #E4E0D8 warm limestone vignette
      float radialDist = length((vUv - 0.5) * vec2(1.32, 1.0));
      vec3 distantFloor = mix(floorCenter, floorOuter, smoothstep(0.18, 1.08, radialDist));

      // 2. Liquid surface slope (skip 4 extra velocity lookups on mobile fast mode)
      vec2 waterSlope = vec2(0.0);
      if (uFastMode < 0.5) {
        vec2 velL = texture2D(uVelocity, clamp(vUv - vec2(px.x * 2.4, 0.0), 0.0, 1.0)).xy;
        vec2 velR = texture2D(uVelocity, clamp(vUv + vec2(px.x * 2.4, 0.0), 0.0, 1.0)).xy;
        vec2 velT = texture2D(uVelocity, clamp(vUv + vec2(0.0, px.y * 2.4), 0.0, 1.0)).xy;
        vec2 velB = texture2D(uVelocity, clamp(vUv - vec2(0.0, px.y * 2.4), 0.0, 1.0)).xy;
        waterSlope = vec2(length(velR) - length(velL), length(velT) - length(velB)) * 0.016;
      }
      vec3 surfaceNormal = normalize(vec3(-grad.x * 4.4 - waterSlope.x, -grad.y * 4.4 - waterSlope.y, 1.0));

      // 3. Refract distant warm architectural floor grid & micro-dots through clear water
      vec2 refractOffset = surfaceNormal.xy * (0.013 + min(speed * 0.00022, 0.010));
      vec2 distantUv = (vUv - 0.5) * 1.04 + 0.5 + refractOffset;
      vec2 distantGridUv = distantUv * uResolution / 64.0;
      vec2 distantGridCell = abs(fract(distantGridUv - 0.5) - 0.5) / vec2(1.0 / 64.0);
      float distantGrid = 1.0 - min(min(distantGridCell.x, distantGridCell.y), 1.0);

      vec2 dotPos = fract(distantGridUv) - 0.5;
      float floorDots = 1.0 - smoothstep(0.03, 0.07, length(dotPos));
      distantFloor -= vec3(0.052, 0.048, 0.044) * (distantGrid * 0.36 + floorDots * 0.30);

      // 4. Remap raw dark-mode neon channels into refined editorial translucent mineral inks
      //    (controlled chroma: Prussian cerulean, sea-glass teal, smoky iris, Miami coral-rose)
      vec3 inkTeal   = vec3(0.10, 0.54, 0.56); // Sea-glass viridian teal
      vec3 inkCobalt = vec3(0.14, 0.37, 0.67); // Prussian cerulean blue
      vec3 inkIris   = vec3(0.41, 0.31, 0.64); // Smoky slate-amethyst iris
      vec3 inkCoral  = vec3(0.80, 0.30, 0.44); // Sunlit Miami coral-rose

      // Extract clean channel weights from the live Navier-Stokes pigment FBO
      float wTeal   = max(rawFluid.g - rawFluid.r * 0.5, 0.0);
      float wCobalt = max(rawFluid.b - rawFluid.r * 0.85 - rawFluid.g * 0.65, 0.0);
      float wCoral  = max(rawFluid.r - rawFluid.b * 0.35, 0.0);
      float wIris   = min(rawFluid.r, rawFluid.b) * 1.35;
      float wSum = wTeal + wCobalt + wCoral + wIris + 0.0001;

      vec3 mineralHue = (
        inkTeal   * wTeal +
        inkCobalt * wCobalt +
        inkIris   * wIris +
        inkCoral  * wCoral
      ) / wSum;

      // Slight warm-neutral Payne's-gray chroma discipline so inks feel gallery-grade, never candy
      float hueLuma = dot(mineralHue, vec3(0.299, 0.587, 0.114));
      mineralHue = mix(vec3(hueLuma), mineralHue, 0.84);

      // 5. Soft offset caustic shadow cast onto the distant warm limestone floor
      vec2 shadowOffset = vec2(-0.015, 0.020);
      vec2 sUv = clamp(vUv + shadowOffset, 0.0, 1.0);
      vec3 shadowSample = texture2D(uDye, sUv).rgb;
      if (uFastMode < 0.5) {
        vec2 sBlur = 8.0 / max(uResolution, vec2(1.0));
        shadowSample = (
          shadowSample * 2.0 +
          texture2D(uDye, clamp(sUv + vec2(sBlur.x, 0.0), 0.0, 1.0)).rgb +
          texture2D(uDye, clamp(sUv - vec2(sBlur.x, 0.0), 0.0, 1.0)).rgb +
          texture2D(uDye, clamp(sUv + vec2(0.0, sBlur.y), 0.0, 1.0)).rgb +
          texture2D(uDye, clamp(sUv - vec2(0.0, sBlur.y), 0.0, 1.0)).rgb
        ) / 6.0;
      }
      float shadowDensity = smoothstep(0.04, 0.78, length(shadowSample));
      vec3 floorShadowFilter = mix(vec3(1.0), vec3(0.84, 0.83, 0.85), shadowDensity * 0.28);
      vec3 litFloor = distantFloor * floorShadowFilter;

      // 6. Beer-Lambert Exponential Transparency (glazing over warm alabaster paper)
      //    Light passes smoothly through diluted washes; folded veins deepen into rich jewel tone
      vec3 absorption = (vec3(1.0) - mineralHue) * 0.92;
      float opticalDepth = smoothstep(0.03, 0.86, density) * 1.18;
      vec3 transmission = exp(-absorption * opticalDepth);

      // Delicate watercolor edge bloom around active currents
      float scatterDepth = smoothstep(0.05, 0.78, length(scatter)) * (0.18 + uBloomIntensity * 0.16);
      vec3 scatterTrans = exp(-absorption * scatterDepth);

      vec3 color = litFloor * mix(vec3(1.0), scatterTrans, 0.55) * transmission;

      // Subtle glossy water specular sheen & delicate translucent meniscus rim
      vec3 studioLight = normalize(vec3(-0.34, 0.50, 0.80));
      float specular = pow(max(dot(surfaceNormal, studioLight), 0.0), 36.0);
      float rimFresnel = smoothstep(0.025, 0.22, gradMag + length(waterSlope));
      color += vec3(0.99, 0.985, 0.97) * specular * (0.24 + presence * 0.18);
      color += mix(vec3(0.97, 0.96, 0.94), mineralHue, 0.25) * rimFresnel * 0.045;

      color = clamp(color + dither, 0.0, 1.0);
      gl_FragColor = vec4(color, 1.0);
      return;
    }

    // --- DARK MODE: Understated Exoplanet Atmosphere in Deep Obsidian Space ---
    vec3 atmoColor = pow(max(rawFluid, vec3(0.0)), vec3(0.92)) * (0.42 + 0.62 * presence);
    vec3 filamentRim = atmoColor * filamentCrest * 0.44;
    vec3 softGlow = scatter * smoothstep(0.06, 0.65, length(scatter)) * uBloomIntensity * 0.48;

    vec3 deepVoid = vec3(0.019, 0.022, 0.043);
    vec3 subtleDepth = vec3(0.024, 0.018, 0.052) * (1.0 - smoothstep(0.0, 1.1, length(vUv - 0.5) * 1.4));

    vec3 submergedGrid = mix(vec3(0.11, 0.15, 0.24), atmoColor * 1.35, presence * 0.5) * gridLine * 0.024;

    vec3 color = deepVoid + subtleDepth + atmoColor * 0.72 + filamentRim + softGlow + submergedGrid;

    float horizon = smoothstep(0.42, 1.02, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)) * 1.98);
    color = mix(color, deepVoid * 0.72, horizon * 0.56);

    color = filmicToneMap(color);
    color += dither;

    gl_FragColor = vec4(color, 1.0);
  }
`;
