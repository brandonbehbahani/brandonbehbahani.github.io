/**
 * Custom GLSL shaders for flat 2D fluid-embedded geometric discs (Pink, Purple, Blue).
 * - SPHERE_ADVECT_FRAG: Smoothly damped GPGPU Lagrangian advection with pairwise PBD
 *   non-overlapping separation. Discs physically drift offscreen when pushed out of bounds
 *   into a reserve pool, and new discs stream back in exclusively through offscreen edge jets.
 * - SPHERE_VERT / SPHERE_FRAG: Pure flat 2D anti-aliased SDF circles (zero 3D shading).
 */

export const SPHERE_QUAD_VERT = /* glsl */ `
  precision highp float;
  attribute vec2 position;
  attribute vec2 uv;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const SPHERE_ADVECT_FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uPosTex;      // xy = live disc UV [0..1] (or -10 if parked offscreen), zw = velocity
  uniform sampler2D uHomeTex;     // xy = lattice UV, zw = network UV
  uniform sampler2D uMetaTex;     // x = radiusNdc, y = colorIdx (0=Pink,1=Purple,2=Blue), z = inertia, w = opacity
  uniform sampler2D uVelocityTex; // live Navier-Stokes velocity FBO
  uniform vec2 uVelTexelSize;
  uniform float uAspectRatio;
  uniform float uDt;
  uniform float uWeightLattice;
  uniform float uWeightWake;
  uniform float uWeightNetwork;

  // Offscreen edge-jet disc injection uniforms
  uniform float uSpawnActive;     // 1.0 when an edge jet wants to inject a new disc this frame
  uniform vec2 uSpawnPos;         // nozzle position right at viewport boundary
  uniform vec2 uSpawnVel;         // inward UV velocity matching the fluid jet
  uniform float uSpawnStartIdx;   // rotating scan start index [0..195] for varied sizes/colors

  const int GRID_SIZE = 12;
  const int TOTAL_SLOTS = 144;

  void main() {
    vec4 state = texture2D(uPosTex, vUv);
    vec4 home = texture2D(uHomeTex, vUv);
    vec4 meta = texture2D(uMetaTex, vUv);

    vec2 pos = state.xy;
    vec2 vel = state.zw;
    float myRadiusUv = meta.x * 0.5;
    float inertia = meta.z;
    float invGrid = 1.0 / float(GRID_SIZE);

    // My deterministic integer slot index [0..195]
    int myX = int(floor(vUv.x * float(GRID_SIZE)));
    int myY = int(floor(vUv.y * float(GRID_SIZE)));
    int myIdx = myY * GRID_SIZE + myX;

    // 0. If this slot is parked offscreen (pos.x < -2.0)
    if (pos.x < -2.0) {
      // If user switches to Lattice or Network formation, gently restore from home
      if (uWeightWake < 0.45 && meta.x > 0.0001) {
        vec2 target = uWeightLattice >= uWeightNetwork ? home.xy : home.zw;
        gl_FragColor = vec4(target, 0.0, 0.0);
        return;
      }

      // Check if an offscreen edge jet is injecting a fresh disc this frame:
      // deterministically pick the FIRST parked offscreen slot starting at uSpawnStartIdx
      if (uSpawnActive > 0.5 && meta.x > 0.0001) {
        int startIdx = int(floor(uSpawnStartIdx));
        int chosenIdx = -1;

        for (int step = 0; step < TOTAL_SLOTS; step++) {
          int idx = startIdx + step;
          if (idx >= TOTAL_SLOTS) {
            idx -= TOTAL_SLOTS;
          }
          int gy = idx / GRID_SIZE;
          int gx = idx - gy * GRID_SIZE;
          vec2 sampleUv = vec2((float(gx) + 0.5) * invGrid, (float(gy) + 0.5) * invGrid);
          vec2 samplePos = texture2D(uPosTex, sampleUv).xy;
          float sampleRad = texture2D(uMetaTex, sampleUv).x;

          if (chosenIdx < 0 && samplePos.x < -2.0 && sampleRad > 0.0001) {
            chosenIdx = idx;
          }
        }

        if (chosenIdx == myIdx) {
          gl_FragColor = vec4(uSpawnPos, uSpawnVel);
          return;
        }
      }

      // Remain parked safely offscreen
      gl_FragColor = vec4(-10.0, -10.0, 0.0, 0.0);
      return;
    }

    // 1. Sample Navier-Stokes liquid velocity right beneath this active disc
    vec2 fluidVel = texture2D(uVelocityTex, clamp(pos, vec2(0.002), vec2(0.998))).xy;
    vec2 targetVel = fluidVel * uVelTexelSize * (0.68 + 0.36 * inertia);

    // Maintain a slight steady westward drift even near the left wall (where fluid pressure
    // slows to zero) so dots carried by the current glide all the way off the left edge
    if (uWeightWake > 0.5) {
      targetVel.x -= 0.014 * (0.7 + 0.4 * inertia);
    }

    // Smooth speed cap so rapid flicks look fluid, never twitchy
    float targetSpeed = length(targetVel);
    if (targetSpeed > 0.48) {
      targetVel *= 0.48 / targetSpeed;
    }

    // Smooth viscous momentum coupling (zero micro-jitter)
    float smoothFactor = clamp(1.0 - exp(-uDt * 2.8), 0.0, 0.28);
    vel = mix(vel, targetVel, smoothFactor);

    // 2. Soft harmonic pull when user explicitly selects Lattice or Network mode
    if (uWeightLattice > 0.02) {
      vec2 toLattice = home.xy - pos;
      vel += toLattice * (1.8 * uWeightLattice) * uDt;
      vel *= (1.0 - 1.4 * uWeightLattice * uDt);
    }
    if (uWeightNetwork > 0.02) {
      vec2 toNetwork = home.zw - pos;
      vel += toNetwork * (1.6 * uWeightNetwork) * uDt;
      vel *= (1.0 - 1.2 * uWeightNetwork * uDt);
    }

    // 3. Integrate position
    pos += vel * uDt;

    // 4. Pairwise PBD non-overlapping separation (ignores parked offscreen discs)
    vec2 sepAccum = vec2(0.0);

    for (int gy = 0; gy < GRID_SIZE; gy++) {
      for (int gx = 0; gx < GRID_SIZE; gx++) {
        vec2 otherUv = vec2((float(gx) + 0.5) * invGrid, (float(gy) + 0.5) * invGrid);
        vec2 diffUv = abs(otherUv - vUv);
        if (diffUv.x < 0.001 && diffUv.y < 0.001) continue;

        vec2 otherPos = texture2D(uPosTex, otherUv).xy;
        if (otherPos.x < -2.0) continue;

        float otherRadiusUv = texture2D(uMetaTex, otherUv).x * 0.5;
        vec2 delta = pos - otherPos;
        delta.x *= uAspectRatio;
        float dist = length(delta);

        float minDist = (myRadiusUv + otherRadiusUv) * 1.35 + 0.004;
        if (dist < minDist) {
          vec2 dir = dist > 0.0001
            ? (delta / dist)
            : normalize(vec2(otherUv.x - vUv.x + 0.001, otherUv.y - vUv.y));
          float overlap = (minDist - dist) * 0.42;
          sepAccum += vec2(dir.x / max(uAspectRatio, 0.1), dir.y) * overlap;
        }
      }
    }

    float sepLen = length(sepAccum);
    if (sepLen > 0.006) {
      sepAccum *= 0.006 / sepLen;
    }
    pos += sepAccum;

    // 5. In Fluid Wake mode, destroy/park any disc once it clears the viewport edge
    //    (especially off the left side from the prevailing current) until re-injected by edge jets
    if (uWeightWake > 0.5) {
      float exitMarginX = myRadiusUv / max(uAspectRatio, 0.1) + 0.006;
      float exitMarginY = myRadiusUv + 0.006;
      if (
        pos.x < -exitMarginX ||
        pos.x > 1.0 + exitMarginX ||
        pos.y < -exitMarginY ||
        pos.y > 1.0 + exitMarginY
      ) {
        gl_FragColor = vec4(-10.0, -10.0, 0.0, 0.0);
        return;
      }
    } else {
      pos = clamp(pos, vec2(0.02), vec2(0.98));
    }

    gl_FragColor = vec4(pos, vel);
  }
`;

export const SPHERE_VERT = /* glsl */ `
  precision highp float;

  attribute vec2 position;
  attribute vec2 aDataUv;

  uniform sampler2D uPosTex;
  uniform sampler2D uMetaTex;
  uniform sampler2D uDyeTex;
  uniform float uAspectRatio;
  uniform float uLightMode;

  varying vec2 vLocalPos;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    vec4 state = texture2D(uPosTex, aDataUv);
    vec4 meta = texture2D(uMetaTex, aDataUv);

    vec2 uv = state.xy;
    float radius = meta.x;

    // Parked offscreen reserve disc -> clip immediately off viewport
    if (uv.x < -2.0 || radius <= 0.0001) {
      gl_Position = vec4(-3.0, -3.0, 0.0, 1.0);
      vLocalPos = vec2(2.0);
      vColor = vec3(0.0);
      vOpacity = 0.0;
      return;
    }

    float colIdx = meta.y;   // 0 = Pink, 1 = Purple, 2 = Blue
    float baseAlpha = meta.w;

    vec3 fluidSample = texture2D(uDyeTex, clamp(uv, vec2(0.002), vec2(0.998))).rgb;
    float fluidDensity = clamp(length(fluidSample), 0.0, 1.0);
    float fMax = max(max(fluidSample.r, fluidSample.g), max(fluidSample.b, 0.001));
    vec3 fluidHue = fluidSample / fMax;

    // Light mode: refined mineral accents (coral-rose, slate-iris, Prussian cerulean)
    // Dark mode: untouched vibrant Pink, Purple, and Blue
    vec3 pinkLight   = vec3(0.76, 0.27, 0.41); // Sunlit Miami coral-rose
    vec3 purpleLight = vec3(0.36, 0.29, 0.58); // Deep smoky slate-iris
    vec3 blueLight   = vec3(0.11, 0.41, 0.62); // Prussian cerulean / coastal teal-blue

    vec3 pinkDark    = vec3(1.00, 0.24, 0.58);
    vec3 purpleDark  = vec3(0.62, 0.34, 1.00);
    vec3 blueDark    = vec3(0.18, 0.54, 1.00);

    vec3 cPink   = mix(pinkDark, pinkLight, uLightMode);
    vec3 cPurple = mix(purpleDark, purpleLight, uLightMode);
    vec3 cBlue   = mix(blueDark, blueLight, uLightMode);

    vec3 baseCol;
    if (colIdx < 0.5) {
      baseCol = cPink;
    } else if (colIdx < 1.5) {
      baseCol = cPurple;
    } else {
      baseCol = cBlue;
    }

    // Subtle local liquid tint in dark mode; calm mineral restraint in light mode
    vec3 darkTint = mix(baseCol, mix(baseCol, fluidHue, 0.25), fluidDensity * 0.45);
    vec3 lightTint = mix(baseCol, baseCol * 0.88, fluidDensity * 0.25);
    vColor = mix(darkTint, lightTint, uLightMode);
    vOpacity = mix(baseAlpha, baseAlpha * 0.86, uLightMode);

    // Pure flat 2D orthographic quad aligned 1:1 with fluid UVs
    vec2 centerNdc = uv * 2.0 - 1.0;
    vec2 quadOffset = vec2(position.x * radius / max(uAspectRatio, 0.1), position.y * radius);

    gl_Position = vec4(centerNdc + quadOffset, 0.0, 1.0);
    vLocalPos = position.xy;
  }
`;

export const SPHERE_FRAG = /* glsl */ `
  precision highp float;

  uniform float uFade;

  varying vec2 vLocalPos;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    float r = length(vLocalPos);
    if (r > 1.0 || vOpacity <= 0.001) discard;

    float edge = 1.0 - smoothstep(0.84, 1.0, r);
    float alpha = edge * vOpacity * uFade;

    gl_FragColor = vec4(vColor, alpha);
  }
`;
