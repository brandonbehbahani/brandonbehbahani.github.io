/**
 * Custom GLSL shaders for GPU-coupled instanced particle field (10k - 30k+ particles)
 * suspended inside the backlit swirling fluid container.
 * Particles physically ride Navier-Stokes streamlines and reflect ambient fluid hues
 * without lighting up directly under the cursor.
 */

export const PARTICLE_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 position;
  attribute vec3 aWakePos;
  attribute vec3 aNetworkPos;
  attribute vec3 aRandom;
  attribute float aSeed;

  uniform mat4 projectionMatrix;
  uniform mat4 modelViewMatrix;
  uniform float uTime;
  uniform float uDpr;
  uniform float uCurlStrength;
  uniform float uPointerForce;
  uniform float uLightMode;
  uniform float uWeightLattice;
  uniform float uWeightWake;
  uniform float uWeightNetwork;
  uniform vec2 uPointerNdc;
  uniform sampler2D uVelocityTex;
  uniform sampler2D uDyeTex;
  uniform sampler2D uCurlTex;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vEnergy;

  vec4 permute(vec4 x) {
    return mod(((x * 34.0) + 1.0) * x, 289.0);
  }

  vec4 taylorInvSqrt(vec4 r) {
    return 1.79284291400159 - 0.85373472095314 * r;
  }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);

    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);

    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;

    i = mod(i, 289.0);
    vec4 p = permute(
      permute(
        permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) +
        i.y + vec4(0.0, i1.y, i2.y, 1.0)
      ) +
      i.x + vec4(0.0, i1.x, i2.x, 1.0)
    );

    float n_ = 1.0 / 7.0;
    vec3 ns = n_ * D.wyz - D.xzx;

    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);

    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);

    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);

    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));

    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);

    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x;
    p1 *= norm.y;
    p2 *= norm.z;
    p3 *= norm.w;

    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  vec3 curlNoise(vec3 p) {
    const float e = 0.12;
    vec3 dx = vec3(e, 0.0, 0.0);
    vec3 dy = vec3(0.0, e, 0.0);
    vec3 dz = vec3(0.0, 0.0, e);

    float p_x0 = snoise(p - dx);
    float p_x1 = snoise(p + dx);
    float p_y0 = snoise(p - dy);
    float p_y1 = snoise(p + dy);
    float p_z0 = snoise(p - dz);
    float p_z1 = snoise(p + dz);

    float x = p_y1 - p_y0 - p_z1 + p_z0;
    float y = p_z1 - p_z0 - p_x1 + p_x0;
    float z = p_x1 - p_x0 - p_y1 + p_y0;

    return normalize(vec3(x, y, z) + vec3(0.0001));
  }

  void main() {
    // 1. Smoothly blend architectural topologies
    vec3 basePos =
      position * uWeightLattice +
      aWakePos * uWeightWake +
      aNetworkPos * uWeightNetwork;

    // 2. Divergence-free 3D curl drift
    float wakeFlow = uWeightWake * 0.42;
    vec3 samplePos = basePos * 0.42 + vec3(uTime * (0.10 + wakeFlow * 0.18), uTime * 0.07, aSeed * 0.35);
    vec3 curl = curlNoise(samplePos);

    float topoCurlScale = uWeightLattice * 0.20 + uWeightWake * 0.88 + uWeightNetwork * 0.38;
    vec3 displaced = basePos + curl * (uCurlStrength * topoCurlScale * 0.50);

    if (uWeightNetwork > 0.01) {
      float angle = uTime * 0.08 * uWeightNetwork;
      float cs = cos(angle);
      float sn = sin(angle);
      vec2 rot = mat2(cs, -sn, sn, cs) * displaced.xz;
      displaced.xz = mix(displaced.xz, rot, uWeightNetwork * 0.85);
    }

    // 3. Sample live Navier-Stokes container velocity & fluid pigment
    vec4 previewClip = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
    vec2 ndc = previewClip.xy / max(previewClip.w, 0.001);
    vec2 screenUv = clamp(ndc * 0.5 + 0.5, 0.0, 1.0);

    vec2 fluidVel = texture2D(uVelocityTex, screenUv).xy;
    vec3 fluidPigment = texture2D(uDyeTex, screenUv).rgb;
    float fluidCurl = texture2D(uCurlTex, screenUv).x;

    float fluidSpeed = length(fluidVel);

    // Physical hydrodynamic coupling: cursor-stirred fluid sweeps & swirls particles
    vec2 perpSwirl = vec2(-fluidVel.y, fluidVel.x) * clamp(fluidCurl * 0.004, -0.35, 0.35);
    displaced.xy += clamp((fluidVel * 0.022 + perpSwirl) * uPointerForce, vec2(-1.1), vec2(1.1));
    displaced.z += clamp(fluidSpeed * 0.012 * uPointerForce, 0.0, 0.65);

    // Subtle purely physical parting around cursor (zero brightness boost)
    vec2 toPointer = ndc - uPointerNdc;
    float pointerDistSq = dot(toPointer, toPointer);
    float pointerPart = exp(-pointerDistSq * 9.0);
    vec2 pushDir = pointerDistSq > 0.0001 ? normalize(toPointer) : vec2(0.0);
    displaced.xy += pushDir * pointerPart * 0.14 * uPointerForce;

    vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // 4. Particles softly reflect surrounding fluid color (dark vs light studio calibration)
    vec3 slateDust = vec3(0.42, 0.48, 0.60);
    vec3 cyanAccent = vec3(0.0, 0.88, 0.96);
    vec3 emeraldAccent = vec3(0.06, 0.78, 0.64);
    vec3 pinkAccent = vec3(0.94, 0.24, 0.58);

    float pigmentStrength = clamp(length(fluidPigment) * 1.55, 0.0, 1.0);
    vec3 ambientSpark = mix(
      mix(cyanAccent, emeraldAccent, aRandom.z),
      pinkAccent,
      smoothstep(0.55, 0.95, aRandom.x)
    );
    vec3 reflectedFluid = normalize(fluidPigment + vec3(0.04)) * 0.95;

    vec3 darkColor = mix(
      mix(slateDust, ambientSpark, 0.28 + aRandom.y * 0.22),
      mix(reflectedFluid, vec3(0.92, 0.96, 1.0), 0.16),
      pigmentStrength * 0.72
    );

    // In light mode: understated warm-slate & mineral micro-specks (dark mode untouched)
    vec3 lightInk = vec3(0.28, 0.29, 0.34);
    vec3 lightMineral = mix(
      vec3(0.11, 0.48, 0.52),
      vec3(0.68, 0.28, 0.42),
      aRandom.z
    );
    vec3 lightColor = mix(lightInk, lightMineral, 0.28 + pigmentStrength * 0.45);

    vColor = mix(darkColor, lightColor, uLightMode);

    float motionEnergy = clamp(fluidSpeed * 0.014 + pigmentStrength * 0.35, 0.0, 0.85);
    float baseSize = (1.15 + aRandom.y * 1.55 + motionEnergy * 0.75) * uDpr;
    float depthAtten = clamp(7.5 / max(-mvPosition.z, 1.0), 0.5, 2.1);
    gl_PointSize = clamp(baseSize * depthAtten, 1.0, 8.5 * uDpr);

    float depthFade = smoothstep(-10.5, -2.5, mvPosition.z);
    float darkAlpha = (0.18 + aRandom.x * 0.26 + pigmentStrength * 0.28) * depthFade;
    float lightAlpha = (0.07 + aRandom.x * 0.11 + pigmentStrength * 0.15) * depthFade;
    vAlpha = clamp(mix(darkAlpha, lightAlpha, uLightMode), 0.0, 0.82);
    vEnergy = motionEnergy;
  }
`;

export const PARTICLE_FRAG = /* glsl */ `
  precision highp float;

  uniform float uBloomIntensity;
  uniform float uChromaticShift;
  uniform float uFade;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vEnergy;

  void main() {
    vec2 coord = gl_PointCoord - 0.5;
    float dist = length(coord);
    if (dist > 0.5) discard;

    float diamond = abs(coord.x) + abs(coord.y);
    float core = smoothstep(0.30, 0.06, diamond);
    float halo = exp(-dist * dist * 16.0) * (0.35 + uBloomIntensity * 0.45);

    float shift = uChromaticShift * vEnergy * 0.28;
    vec3 chromaTint = vec3(
      1.0 + shift * step(0.0, coord.x),
      1.0,
      1.0 + shift * step(coord.x, 0.0)
    );

    vec3 finalColor = vColor * chromaTint * (core * 1.05 + halo * 0.75);
    float alpha = clamp((core * 0.82 + halo * 0.42) * vAlpha * uFade, 0.0, 1.0);

    gl_FragColor = vec4(finalColor, alpha);
  }
`;
