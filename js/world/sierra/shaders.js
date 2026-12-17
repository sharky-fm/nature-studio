// Sierra Water GLSL shaders adapted for Nature Studio's LiDAR creeks, ponds, lighting and AgX tone curve.
// Water optics (caustics bedFocus, screen-space refraction bedRay/bedIntersection/availableRefraction,
// 3-band RGB Beer-Lambert absorption & scattering, polarized dielectric filmFresnel, finite-solar-disk GGX
// + micro-facet directSun glints, dual-phase flow advection with flowGain, and crestLightThrough) ported
// from Sierra Water by Rehan (https://patch.gg/rehan/sierra-water, MIT License, Copyright (c) 2026 Rehan).
import { HIGH, SIDE, SIZE, STEP } from '../creek/wake.js';

export const MAX_RIPPLES = 8;

export const sierraVertexShader = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  #include <shadowmap_pars_vertex>

  attribute vec2 flow;
  attribute vec4 creek;

  uniform sampler2D uWindHeight;
  uniform float uWindForce;

  varying vec3 vWorld;
  varying vec3 vPlane;
  varying vec2 vFlow;
  varying vec4 vCreek;
  varying float vTilt;
  varying vec4 vClip;

  void main() {
    vec3 world = (modelMatrix * vec4(position, 1.0)).xyz;
    vec3 planeN = normalize(mat3(modelMatrix) * normal);
    vTilt = length(planeN.xz) / max(planeN.y, 0.2);

    // Subtle spectral swell displacement away from steep drops so the sheet stays seated on the banks.
    float flatMask = 1.0 - smoothstep(0.10, 0.45, vTilt);
    float swellH = texture2D(uWindHeight, world.xz / 26.4).r;
    world.y += clamp(swellH, -0.15, 0.15) * 0.09 * uWindForce * flatMask;

    vWorld = world;
    vPlane = planeN;
    vFlow = flow;
    vCreek = creek;

    vec4 worldPosition = vec4(world, 1.0);
    vec4 mvPosition = viewMatrix * worldPosition;
    vec3 transformedNormal = mat3(viewMatrix) * planeN;
    vClip = projectionMatrix * mvPosition;
    gl_Position = vClip;

    #include <shadowmap_vertex>
    #include <fog_vertex>
  }
`;

export const sierraFragmentShader = /* glsl */ `
  #include <common>
  #include <packing>
  #include <fog_pars_fragment>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>

  uniform sampler2D uTint, uBrim;
  uniform vec4 uRect;
  uniform sampler2D uWake;
  uniform vec4 uWakeAt;

  uniform sampler2D uAtlas, uFroth, uWindMap;
  uniform sampler2D uSceneColor, uSceneDepth;
  uniform vec2 uClipPlanes;
  uniform float uHasScene;
  uniform float uWindForce, uClarity, uEnableSSR, uEnableCaustics;
  uniform vec4 uSunWater;
  uniform vec3 uSunColor;
  uniform vec4 uRipples[${MAX_RIPPLES}];
  uniform float uRippleCount;
  uniform mat4 uProj, uInvProj;

  varying vec3 vWorld;
  varying vec3 vPlane;
  varying vec2 vFlow;
  varying vec4 vCreek;
  varying float vTilt;
  varying vec4 vClip;

  // Approximate inverse of Nature Studio's AgX + contrast + sRGB display curve for blitted sceneColor,
  // bringing submerged bed pixels back into scene-linear radiance before Beer-Lambert absorption & caustics.
  vec3 invNsTone(vec3 srgb) {
    vec3 c = clamp(srgb, 0.0, 0.995);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // Undo gentle warm/cool grade tint from air.js nsTone
    c /= mix(vec3(0.985, 1.0, 1.02), vec3(1.035, 1.0, 0.95), smoothstep(0.1, 0.8, l));
    c = clamp(c, 0.0, 0.995);
    vec3 lin = pow(c, vec3(2.2));
    float mx = max(lin.r, max(lin.g, lin.b));
    // Soft rational shoulder inverse matching AgX compression
    lin /= max(1.0 - 0.62 * mx, 0.24);
    #ifdef TONE_MAPPING
      lin /= max(toneMappingExposure, 0.25);
    #endif
    return max(lin, vec3(0.0));
  }

  // ---- Sierra Water: sun visibility using Nature Studio's shadow map + canopy shade map
  float waterSunVisibility() {
    nsLook(vWorld);
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      DirectionalLightShadow light = directionalLightShadows[0];
      float real = getShadow(
        directionalShadowMap[0],
        light.shadowMapSize,
        light.shadowIntensity,
        light.shadowBias,
        light.shadowRadius,
        vDirectionalShadowCoord[0]
      );
      vec3 coord = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
      return nsSun(real, coord);
    #else
      return nsShadeHere;
    #endif
  }

  // ---- Sierra Water: variance-preserving dual-phase flow blend gain
  float flowGain(float k, float amount) {
    return 1.0 + amount * (0.861892 * inversesqrt(1.0 - 2.0 * k * (1.0 - k)) - 1.0);
  }

  // ---- Sierra Water: two-band spectral wind slopes + crossing capillary ripples
  vec2 surfaceWind(vec2 p, vec2 distortion, float foamZone, float dist, out vec2 longSlope) {
    float nearWater = 1.0 - smoothstep(22.0, 75.0, dist);
    vec2 dp = p * (float(textureSize(uWindMap, 0).x) / 26.4);
    vec2 dx = dFdx(dp), dy = dFdy(dp);
    float lod = max(0.35 * nearWater, 0.5 * log2(max(1.0, max(dot(dx, dx), dot(dy, dy)))));
    vec2 macro = textureLod(uWindMap, p / 26.4, lod).rg - 0.5;
    vec2 q = p + 0.16 * macro + 0.22 * distortion;
    vec2 micro = texture2D(uWindMap, q / 5.82).ba - 0.5;
    mat2 rot = mat2(0.891, 0.454, -0.454, 0.891);
    vec2 fine = texture2D(uWindMap, rot * (q + 0.061 * micro) / 1.35).ba - 0.5;
    if (dist < 35.0) {
      mat2 chop = mat2(0.2079, 0.9781, -0.9781, 0.2079);
      vec4 crossing = texture2D(uWindMap, chop * (q + 0.11 * micro) / 3.2, 0.8) - 0.5;
      micro += 0.52 * transpose(chop) * crossing.ba;
    }

    vec2 air = p - uNsTime * vec2(0.65, 2.15);
    vec4 patchWind = texture2D(uAtlas, (air + 0.65 * macro) * vec2(0.022, 0.018));
    float gust = 0.48 + 0.52 * smoothstep(0.30, 0.74, patchWind.b + 0.40 * (patchWind.g - 0.5));
    float amount = 0.86 * (1.0 - 0.62 * foamZone) * uWindForce;

    macro *= 0.44 * (1.0 + 0.25 * nearWater);
    longSlope = (macro + micro * 0.14) * amount;
    vec2 ripples = 0.48 * micro + transpose(rot) * fine * 0.34;
    float ridges = smoothstep(0.012, 0.034, dot(ripples, ripples));
    ripples += ridges * ripples * vec2(0.14, 0.28);
    return (macro + gust * ripples) * amount;
  }

  // ---- Interactive circular ripple rings from the character/animal moving in water
  vec2 playerRipples(vec2 xz) {
    if (uRippleCount < 0.5) return vec2(0.0);
    vec2 sum = vec2(0.0);
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
      if (float(i) >= uRippleCount) break;
      vec4 rp = uRipples[i];
      if (rp.w <= 0.001) continue;
      float age = uNsTime - rp.z;
      if (age < 0.0 || age > 4.0) continue;
      vec2 d = xz - rp.xy;
      float r2 = dot(d, d);
      float radius = 0.18 + age * 1.45;
      float band = radius + 0.85;
      if (r2 > band * band) continue;
      float r = sqrt(max(r2, 1e-5));
      float delta = r - radius;
      float env = exp(-delta * delta * 6.5) * exp(-age * 1.05);
      float wave = cos(delta * 19.0 - age * 5.0) * env * rp.w * 0.26;
      sum += (d / r) * wave;
    }
    return sum;
  }

  // ---- Sierra Water: screen-space refraction against blitted sceneDepth
  float viewDepthAt(vec2 uv) {
    float raw = textureLod(uSceneDepth, clamp(uv, vec2(0.001), vec2(0.999)), 0.0).r;
    return -perspectiveDepthToViewZ(raw, uClipPlanes.x, uClipPlanes.y);
  }
  float thicknessAt(vec2 uv) {
    return max(0.0, viewDepthAt(uv) - vClip.w);
  }
  float availableRefraction(vec2 uv, vec2 offset) {
    vec2 space = max(vec2(0.00001), 0.5 + (0.5 - uv) * sign(offset));
    vec2 fraction = abs(offset) / space;
    float m = max(fraction.x, fraction.y) / 0.674;
    return inversesqrt(1.0 + m * m);
  }
  vec2 bedIntersection(float first, float last, float w, float dw, float edge) {
    float top = edge * first * (w + last);
    float gap = w * (first - last) + edge * dw * (w + first) * (w + last) / max(0.001, w + dw);
    float ee = edge * edge, border = max(0.0, 1.0 - ee);
    float hi = edge * inversesqrt(sqrt(0.0625 * ee * ee + border * border));
    float t = clamp(top / max(0.000003, gap), 0.04 * edge, 2.0);
    return vec2(min(t, hi), t);
  }
  vec4 bedRay(vec2 screen, vec3 V, vec3 ray, float estDepth) {
    float basePath = thicknessAt(screen);
    float radial = length(cameraPosition - vWorld) / max(0.01, vClip.w);
    float vertical = min(max(estDepth, 0.35), max(0.0, basePath * radial * max(0.21, V.y)));
    float distanceAlongRay = vertical / max(0.52, -ray.y);
    vec3 shift = mat3(viewMatrix) * ray * distanceAlongRay;
    vec4 projected = vClip + uProj * vec4(shift, 0.0);
    vec2 toBed = 0.5 + 0.5 * projected.xy / max(0.001, projected.w) - screen;
    float edgeMask = availableRefraction(screen, toBed);
    float closestT = thicknessAt(screen + toBed * edgeMask);
    // Reject hits on foreground boulders/legs standing in front of the water surface
    float valid = smoothstep(0.009, 0.10, closestT) * step(0.001, projected.w);
    float dw = projected.w - vClip.w;
    vec2 hit = bedIntersection(basePath, closestT, vClip.w, dw, edgeMask);
    vec2 uvBed = screen + toBed * (valid * hit.x);
    // Final foreground guard at the chosen UV
    float finalT = thicknessAt(uvBed);
    if (finalT < 0.005) {
      uvBed = screen;
      valid = 0.0;
    }
    float stepLength = hit.y * vClip.w / max(0.001, vClip.w + (1.0 - hit.y) * dw);
    float section = min(distanceAlongRay, basePath * radial);
    float confidence = valid * smoothstep(0.045, 0.64, edgeMask);
    float path = mix(section, distanceAlongRay * min(1.77, stepLength), confidence);
    return vec4(uvBed, path, basePath);
  }

  // ---- Sierra Water: receiver-space caustics (caustics.js bedFocus)
  vec2 focusProjection(vec2 n, vec2 r) { return n + r * dot(n, r); }
  float bedFocus(sampler2D swellMap, vec2 p, float invPeriod, float h, float force, vec3 L, float direct) {
    float invCos = 0.7502 * inversesqrt(0.43720 + 0.56280 * L.y * L.y);
    vec2 r = L.xz * invCos;
    vec2 px = dFdx(p) * invPeriod, pz = dFdy(p) * invPeriod;
    float hx = dFdx(h) * invPeriod, hz = dFdy(h) * invPeriod;
    vec2 dx = px + hx * r, dz = pz + hz * r;
    float areaXZ = px.x * pz.y - px.y * pz.x;
    float footprint = dx.x * dz.y - dx.y * dz.x;
    vec2 rise = px * hz - pz * hx;
    float cosine = sign(areaXZ) * footprint * inversesqrt(max(1.e-18, areaXZ * areaXZ + dot(rise, rise)));
    float pixel = max(dot(dx, dx), dot(dz, dz));
    float n = float(textureSize(swellMap, 0).x);
    float lod = max(0.0, 0.5 * log2(max(0.001, n * n * pixel)));
    float visible = direct * smoothstep(0.08, 0.72, abs(cosine)) * smoothstep(0.02, 0.24, h)
                  * (1.0 - smoothstep(1.9, 4.8, h)) * (1.0 - smoothstep(0.5, 2.9, lod));
    if (visible < 0.002 || force <= 0.0) return 1.0;
    vec2 still = p + r * h;
    float strength = 0.46 * force;
    float travel = strength * min(h, 1.63) * (1.0 - L.y * invCos);
    vec2 m = textureLod(swellMap, still / 26.4, max(0.0, lod - 1.98)).rg - 0.5;
    vec2 slow = travel * focusProjection(m, r);
    vec2 q = still + slow + 0.16 * m;
    vec2 n0 = textureLod(swellMap, q * invPeriod, lod).ba - 0.5;
    vec2 shift = travel * focusProjection(n0, r);
    vec2 fast = 0.545 * shift * inversesqrt(1.0 + 164.0 * dot(shift, shift));
    q = (q + fast) * invPeriod;
    float span = 0.056 + 0.011 * min(2.0, h);
    vec2 e = vec2(span * invPeriod, 0.0);
    vec2 x = textureLod(swellMap, q + e, lod).ba - textureLod(swellMap, q - e, lod).ba;
    vec2 z = textureLod(swellMap, q + e.yx, lod).ba - textureLod(swellMap, q - e.yx, lod).ba;
    float power = 0.5 * travel / span;
    vec2 a = power * focusProjection(x, r), b = power * focusProjection(z, r);
    vec2 N = 0.425 * strength * (m + n0);
    a -= r * N.x;
    b -= r * N.y;
    float trace = a.x + b.y;
    float J = 1.0 - trace + a.x * b.y - a.y * b.x;
    float flux = 1.0 + clamp(dot(N, L.xz) / max(0.25, L.y), -0.4, 0.47);
    float strain = dot(a, a) + dot(b, b);
    float stretch = 2.0 - 2.0 * trace + strain;
    float scatter = 0.172 + 0.050 * lod;
    float variance = scatter * scatter;
    float fold = variance / (variance * (stretch + variance + 0.42) + J * J)
               - variance / (variance * (2.42 + variance) + 1.0);
    float diffuse = trace * inversesqrt(1.0 + trace * trace);
    float local = 1.0 + 0.54 * diffuse + 2.35 * fold;
    return mix(1.0, flux * local, visible);
  }

  // ---- Sierra Water: 3-band RGB Beer-Lambert optical absorption + water-column scattering
  const vec3 lakeAbsorption = vec3(0.298, 0.058, 0.044);
  const float beamLoss = 0.22;
  const float diffuseLoss = 0.03;
  const vec3 lakeExtinction = lakeAbsorption + vec3(beamLoss);
  vec3 lakeOpticalDepth(float path, float incoming, float drop) {
    return lakeAbsorption * (path + incoming) + beamLoss * path + diffuseLoss * drop;
  }

  vec3 scatterWater(float depthH, float poolness, float sunVis, float openSky, float path, float drop,
                    vec3 bottom, float agitation, vec3 N, vec3 V) {
    float h = clamp(depthH, 0.0, 6.0);
    float clearSun = saturate(sunVis) * uSunWater.w;
    float downPath = min(drop * mix(1.193, uSunWater.x, clearSun), path * 1.95);
    float L = path + downPath;
    // Blend Sierra's clear mountain-lake spectrum in pools with warmer forest-creek river attenuation in riffles
    vec3 riverExt = vec3(0.86, 0.58, 0.64);
    vec3 tau = mix(riverExt * L, lakeOpticalDepth(path, downPath, drop), 0.38 + 0.48 * poolness);
    vec3 transmission = exp(-tau / max(uClarity, 0.25));
    vec3 veil = 1.0 - exp(-mix(riverExt, lakeExtinction, 0.38 + 0.48 * poolness) * path / max(uClarity, 0.25));

    // Upwelling water-column colour: emerald-teal in deep sunlit pools, shadowed mossy olive under closed canopy
    vec3 green = vec3(0.0025, 0.0135, 0.0105) + vec3(0.010, 0.028, 0.019) * exp(-0.85 * h);
    vec3 lightTint = mix(vec3(0.18, 0.27, 0.30) * (0.45 + 0.55 * openSky), vec3(1.0, 1.05, 0.98), sunVis);
    vec3 source = green * lightTint * (0.90 + 0.20 * agitation);

    float escape = smoothstep(0.10, 0.78, dot(V, N));
    float sunward = clamp(0.66 + 1.65 * dot(N.xz, uNsSunDir.xz), 0.22, 1.21);
    vec3 basin = vec3(0.003, 0.020, 0.018) + vec3(0.004, 0.015, 0.011) * sunVis * sunward;
    vec3 skyRet = vec3(0.007, 0.022, 0.044) * openSky;
    source += (basin * (0.30 + 0.80 * escape) + skyRet * poolness * (0.2 + 0.8 * escape)) * smoothstep(0.25, 1.4, h);

    // Light-emergence refraction solid-angle factor softens smoothly from shallow shore to deep pool
    float emerge = mix(1.0, 0.78, smoothstep(0.04, 0.35, min(h, path)));
    return source * veil + bottom * vec3(1.02, 1.015, 0.96) * transmission * emerge;
  }

  // ---- Sierra Water: exact unpolarized dielectric Fresnel (n = 1.333)
  float filmFresnel(vec3 V, vec3 N, float path) {
    float v = saturate(dot(V, N));
    float t = sqrt(0.43722 + 0.56278 * v * v);
    float rs = (v - 1.333 * t) / (v + 1.333 * t);
    float rp = (t - 1.333 * v) / (t + 1.333 * v);
    return 0.5 * (rs * rs + rp * rp) * (0.45 + 0.55 * smoothstep(0.0, 0.12, path));
  }

  // ---- Sierra Water: forward-scattered emerald sunlight through thin ripple crests
  vec3 crestLightThrough(vec3 N, vec3 V, vec2 slope, float riffle, float light, float fresnel) {
    float thin = smoothstep(0.05, 0.36, length(slope) + 0.16 * riffle)
               * (0.32 + 0.68 * smoothstep(0.08, 0.48, dot(N, uNsSunDir)));
    float through = smoothstep(0.12, 0.95, dot(-V, uNsSunDir));
    return vec3(0.028, 0.22, 0.165) * thin * through * light * (1.0 - fresnel);
  }

  // ---- Sierra Water: finite solar disk GGX + micro-facet sparkle glints
  vec3 directSun(vec3 V, vec3 N, vec2 longSlope, float vis, float rough, float dist) {
    float nv = saturate(dot(N, V));
    float nl = saturate(dot(N, uNsSunDir));
    vec3 R = 2.0 * nv * N - V;
    float ldotr = saturate(dot(R, uNsSunDir));
    vec3 toRay = R - uNsSunDir * ldotr;
    float s = 0.00465;
    vec3 closest = normalize(uNsSunDir + toRay * min(1.0, s * inversesqrt(max(1e-6, dot(toRay, toRay)))));
    vec3 H = normalize(V + closest);
    float nh = saturate(dot(N, H));
    float hv = saturate(dot(H, V));
    float fresnel = 0.0204 + 0.9796 * pow(1.0 - hv, 5.0);

    vec3 sx = dFdx(N), sy = dFdy(N);
    float variance = 0.068 * (dot(sx, sx) + dot(sy, sy));
    float a = 0.011 + 0.022 * rough + 0.026 * smoothstep(8.0, 55.0, dist);
    float aa = a * a + min(0.0038, variance);
    float dn = max(0.0, 1.0 - nh * nh) + nh * nh * aa;
    float D = aa / (3.14159265 * dn * dn);
    float mask = smoothstep(0.001, 0.08, nl) * smoothstep(0.0, 0.045, nv);
    float spec = min(22.0, D * fresnel * 0.22 / max(0.18, nv));
    float shoulder = 0.48 * pow(nh, 260.0) * (0.14 + 0.68 * fresnel);

    // Micro-facet discrete glints driven by live spectral short-band facets
    float flashes = 0.0;
    float activity = min(1.0, uWindForce + 0.35 * rough) * (1.0 - smoothstep(0.45, 0.92, rough));
    if (activity > 0.001 && vis > 0.04 && dist < 65.0 && V.y > 0.05 && V.y < 0.78) {
      vec2 px = dFdx(vWorld.xz), py = dFdy(vWorld.xz);
      const mat2 turn = mat2(0.73441, -0.67871, 0.67871, 0.73441);
      const mat2 coord = mat2(0.89365, -0.82587, 0.67694, 0.73250);
      vec4 facets = textureGrad(uWindMap, coord * vWorld.xz / 2.25, coord * px / 2.25, coord * py / 2.25) - 0.5;
      vec2 rip = transpose(turn) * facets.ba;
      vec3 facet = normalize(N + vec3(rip.x * 2.2, 0.0, rip.y * 2.2));
      float align = saturate(dot(facet, H));
      float area = abs(px.x * py.y - px.y * py.x);
      float aa2 = 0.0018 + min(0.006, area * 0.65);
      float spot = aa2 / (aa2 + max(0.0, 1.0 - align * align));
      float exposed = smoothstep(0.01, 0.12, dot(facet, uNsSunDir)) * smoothstep(0.04, 0.16, dot(facet, V));
      flashes = activity * exposed * vis * 0.0011 * min(14.0, 95.0 * fresnel) / aa2 * spot * spot;
    }

    float distFade = 1.0 - 0.75 * smoothstep(45.0, 150.0, dist);
    return uSunColor * ((spec + shoulder) * mask * vis * vis + flashes) * distFade;
  }

  // ---- Canopy-aware forest sky reflection (matches Nature Studio's sky-dome + shade map)
  vec3 forestSkyReflection(vec3 R) {
    vec3 d = normalize(vec3(R.x, max(R.y, 0.01), R.z));
    float h = d.y;
    float s = max(dot(d, uNsSunDir), 0.0);
    vec3 sky = mix(vec3(0.27, 0.53, 0.98), vec3(0.075, 0.215, 0.60), pow(clamp(h, 0.0, 1.0), 0.55));
    sky += vec3(1.0, 0.86, 0.64) * (0.28 * pow(s, 6.0) + 0.65 * pow(s, 48.0)) * smoothstep(0.0, 0.15, h);
    sky = mix(sky, nsHazeColor(d), 0.90 * exp(-max(h, 0.0) * 10.5));
    // Overhanging forest canopy occlusion using Nature Studio's baked canopy height map
    if (uNsShadeRect.z > 0.0) {
      float l = max(length(d.xz), 1e-3), up = d.y / l;
      vec2 dir = d.xz / l;
      vec2 q0 = vec2(atan(dir.y, dir.x) * 9.0, up * 6.0);
      float block = 0.0;
      for (int i = 0; i < 2; i++) {
        float distS = i == 0 ? 9.0 : 24.0;
        vec4 t = texture2D(uNsShadeMap, (vWorld.xz + dir * distS - uNsShadeRect.xy) * uNsShadeRect.zw);
        float top = t.b * 50.0 * smoothstep(0.1, 0.5, t.g) + t.a * uNsShadeGround.y + uNsShadeGround.x - vWorld.y;
        block = max(block, 1.0 - smoothstep(0.55, 1.15, up * distS / max(top, 0.5) + (nsBlob(q0) - 0.5) * 0.5));
      }
      block *= 1.0 - 0.82 * smoothstep(0.60, 0.80, nsBlob(q0 * 3.1 + 7.0)) * smoothstep(0.1, 0.5, up);
      vec3 canopy = mix(
        vec3(0.024, 0.036, 0.018),
        vec3(0.19, 0.26, 0.095),
        smoothstep(0.40, 0.82, nsBlob(q0 * 1.6) * 0.4 + nsBlob(q0 * vec2(5.5, 2.6) + 3.0) * 0.3 + up * 0.42)
      );
      sky = mix(sky, canopy, block * 0.88);
    }
    vec3 nsDim = uNsShadeRect.z > 0.0 ? mix(uNsShade.y * vec3(0.96, 1.06, 0.72), vec3(1.0), nsOpen) : vec3(1.0);
    return sky * nsDim * (1.0 + uNsSkyLight) * 0.88;
  }

  // ---- Fast 8-step screen-space reflection against blitted opaque sceneColor/sceneDepth
  vec4 traceSSR(vec3 R, float rough, float fresnel, float dist) {
    if (uEnableSSR < 0.5 || uHasScene < 0.5 || fresnel < 0.08 || rough > 0.52 || dist > 45.0) return vec4(0.0);
    vec3 vPos = (viewMatrix * vec4(vWorld, 1.0)).xyz;
    vec3 vDir = normalize((viewMatrix * vec4(R, 0.0)).xyz);
    // Rays heading toward camera cannot hit screenspace scenery cleanly
    if (vDir.z > 0.15) return vec4(0.0);
    float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    float stepLen = 0.22;
    float t = 0.10 + jitter * stepLen;
    for (int i = 0; i < 8; i++) {
      vec3 p = vPos + vDir * t;
      if (p.z > -uClipPlanes.x) break;
      vec4 clip = uProj * vec4(p, 1.0);
      vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
      if (uv.x < 0.01 || uv.x > 0.99 || uv.y < 0.01 || uv.y > 0.99) break;
      float sceneZ = viewDepthAt(uv);
      float rayZ = -p.z;
      float diff = rayZ - sceneZ;
      float thick = 0.25 + stepLen * 1.15;
      if (diff > 0.0 && diff < thick && sceneZ < uClipPlanes.y * 0.98) {
        vec2 edge = smoothstep(vec2(0.01), vec2(0.10), uv) * (1.0 - smoothstep(vec2(0.90), vec2(0.99), uv));
        float conf = edge.x * edge.y * (1.0 - smoothstep(0.30, 0.52, rough)) * smoothstep(0.15, -0.05, vDir.z)
                   * (1.0 - smoothstep(28.0, 45.0, dist));
        return vec4(invNsTone(texture2D(uSceneColor, uv).rgb), conf * 0.92);
      }
      stepLen *= 1.48;
      t += stepLen;
    }
    return vec4(0.0);
  }

  void main() {
    // ---- Shoreline & depth from Nature Studio's brim + water SDF tint map
    vec2 wUv = (vWorld.xz - uRect.xy) * uRect.zw;
    float wS = (texture2D(uTint, wUv).a * 255.0 - 128.0) / 8.0;
    float wD = distance(cameraPosition, vWorld);
    float wH0 = texture2D(uBrim, wUv).r * 2.0 - 1.0;
    float wN = nsBlob(vWorld.xz * 3.1) * 0.6 + nsBlob(vWorld.xz * 8.3 + 4.0) * 0.4;
    float wet = wH0 + (wN - 0.5) * 0.07 + (nsBlob(vWorld.xz * 0.9 + 11.0) - 0.5) * 0.09;
    if (wet < 0.0) discard;
    float wEdge = smoothstep(0.0, 0.055, wet);

    // ---- Creek rock-wake map (js/world/creek/wake.js)
    float hasCreek = step(0.5, vCreek.w);
    float cRif = vCreek.z * hasCreek;
    float cBoil = clamp(vCreek.w - 1.0, 0.0, 1.0) * hasCreek;
    float cFall = smoothstep(0.24, 0.78, vTilt) * hasCreek;
    vec2 cUv = (vWorld.xz - uWakeAt.xy) * uWakeAt.z;
    vec2 cEdge = min(cUv, 1.0 - cUv);
    float cIn = uWakeAt.w * smoothstep(0.0, 0.10, min(cEdge.x, cEdge.y));
    vec4 cWake = vec4(0.0);
    if (cIn > 0.0) {
      vec4 k = texture2D(uWake, cUv);
      cWake = vec4((k.rg * 255.0 - 128.0) / 127.0 * vec2(${SIDE.toFixed(2)}, ${HIGH.toFixed(3)}), k.ba) * cIn;
    }

    // ---- Dual-phase flow-map advection + quarter-turn fine layer (Sierra Water shadeRiver)
    vec2 flowDir = length(vFlow) > 1e-4 ? normalize(vFlow) : vec2(1.0, 0.0);
    vec2 acrossDir = vec2(-flowDir.y, flowDir.x);
    float flowSpeed = hasCreek > 0.5 ? (0.28 + 1.15 * cRif + 1.4 * cFall) : (0.12 + 0.55 * length(vFlow));
    vec2 skin = flowDir * flowSpeed + acrossDir * (cWake.x * 0.45);
    vec2 st = vWorld.xz + acrossDir * (cWake.x * 0.35);

    const float rate = 1.45;
    vec2 wavePhase = vec2(dot(st, vec2(0.19, 0.09)), dot(st, vec2(-0.071, 0.17)));
    float phaseOff = 0.112 * sin(wavePhase.x) + 0.063 * sin(wavePhase.y);
    float phase = fract(uNsTime * rate + 0.365 + phaseOff);
    float phaseB = fract(phase + 0.5);
    float kMix = smoothstep(0.0, 1.0, abs(2.0 * phase - 1.0));

    float pFine = fract(phase + 0.25);
    float kFine = smoothstep(0.0, 1.0, abs(2.0 * pFine - 1.0));

    // Stream-aligned coordinates so ripples follow creek bends naturally
    vec2 streamCoord = hasCreek > 0.5 ? vec2(vCreek.x, vCreek.y + cWake.x) : vec2(dot(st, flowDir), dot(st, acrossDir));
    vec2 travel = vec2(flowSpeed / rate, 0.0);
    vec2 aUV = streamCoord - travel * (phase - 0.5);
    vec2 bUV = streamCoord - travel * (phaseB - 0.5);
    vec2 aFine = streamCoord - travel * (pFine - 0.5);
    vec2 bFine = streamCoord - travel * (fract(pFine + 0.5) - 0.5);

    vec4 waves = mix(texture2D(uAtlas, aUV * vec2(0.22, 0.34)), texture2D(uAtlas, bUV * vec2(0.22, 0.34)), kMix);
    vec4 swirls = mix(texture2D(uAtlas, aUV * vec2(0.46, 0.26) + 0.31), texture2D(uAtlas, bUV * vec2(0.46, 0.26) + 0.31), kMix);
    vec4 caps = mix(texture2D(uAtlas, aFine * 0.72 + (swirls.rg - 0.5) * 0.08),
                    texture2D(uAtlas, bFine * 0.72 + (swirls.rg - 0.5) * 0.08), kFine);

    float tke = clamp(cRif * 0.85 + cWake.z * 0.75 + cBoil + cFall, 0.0, 1.0);
    float gain = flowGain(kMix, 0.72 * smoothstep(0.10, 0.65, tke));
    float gainFine = flowGain(kFine, 0.72 * smoothstep(0.10, 0.65, tke));
    waves.rgb = 0.5 + (waves.rgb - 0.5) * gain;
    swirls.rgb = 0.5 + (swirls.rgb - 0.5) * gain;
    caps.rgb = 0.5 + (caps.rgb - 0.5) * gainFine;

    // ---- Surface normal: flow ripples + Sierra spectral wind + rock wake standing waves + player ripples
    float farDamp = 1.0 - 0.75 * smoothstep(28.0, 145.0, wD);
    vec2 flowSlopeLocal = ((waves.rg - 0.5) * 0.65 + (swirls.rg - 0.5) * 0.42 + (caps.rg - 0.5) * 0.36)
                        * (0.14 + 0.48 * tke) * (1.0 - 0.5 * cWake.a) * farDamp;
    vec2 slope = flowDir * flowSlopeLocal.x + acrossDir * flowSlopeLocal.y;

    vec2 longSlope;
    slope += surfaceWind(vWorld.xz, swirls.rg - 0.5, tke * 0.65, wD, longSlope) * (1.0 - 0.45 * cWake.a) * farDamp;

    // Rock-wake standing waves & bow cushions (from wake.js G channel)
    if (cIn > 0.0) {
      float eps = ${(1 / SIZE).toFixed(7)};
      vec2 wGrad = vec2(
        texture2D(uWake, cUv + vec2(eps, 0.0)).g - texture2D(uWake, cUv - vec2(eps, 0.0)).g,
        texture2D(uWake, cUv + vec2(0.0, eps)).g - texture2D(uWake, cUv - vec2(0.0, eps)).g
      );
      slope += wGrad * ${(((255 / 127) * HIGH) / (2 * STEP)).toFixed(4)} * cIn * (0.88 + 0.25 * sin(uNsTime * 4.8 + vCreek.x * 4.0));
    }
    slope += playerRipples(vWorld.xz);

    vec3 V = normalize(cameraPosition - vWorld);
    vec3 N = normalize(vPlane + vec3(-slope.x, 0.0, -slope.y));
    float vis = waterSunVisibility();

    // ---- Screen-space refraction + caustics + 3-band Beer-Lambert absorption
    vec2 screen = 0.5 + 0.5 * vClip.xy / vClip.w;
    float estDepth = max(wH0, 0.0) + max(wS, 0.0) * 0.22;
    float poolness = (1.0 - cRif) * smoothstep(0.15, 0.85, estDepth);
    vec3 water;
    float waterAlpha = wEdge;
    float path = estDepth / max(0.35, V.y);
    float vertical = estDepth;

    if (uHasScene > 0.5) {
      vec3 ray = refract(-V, N, 0.7502);
      vec4 crossing = bedRay(screen, V, ray, max(estDepth, 0.12));
      vec2 uvBed = crossing.xy;
      path = max(crossing.z, estDepth * 0.55);
      vertical = path * max(0.52, -ray.y);
      vec3 bedPoint = vWorld + ray * path;
      vec3 bottom = invNsTone(texture2D(uSceneColor, uvBed).rgb);

      // Receiver-space sun caustics on submerged bed & boulders
      if (uEnableCaustics > 0.5 && vis > 0.04 && wD < 50.0 && vertical > 0.02 && vertical < 3.5) {
        float cForce = max(0.70, uWindForce + 0.50 * cRif);
        float beam = bedFocus(uWindMap, bedPoint.xz, 1.0 / 5.82, max(vertical, 0.08), cForce, uNsSunDir, vis);
        // Enhance shimmering sun-ribbon contrast in shallow sunlit water
        float shallowBoost = smoothstep(0.02, 0.16, vertical) * (1.0 - smoothstep(1.3, 3.0, vertical));
        float creekWeb = (caps.b - 0.48) * 2.4 + (0.44 - caps.a) * 1.4;
        float caustic = mix(1.0, beam * (1.0 + 0.42 * cRif * vis * creekWeb), 0.35 + 0.65 * shallowBoost);
        bottom *= clamp(caustic, 0.50, 3.2);
      }

      water = scatterWater(estDepth, poolness, vis, nsOpen, path, vertical, bottom, waves.b, N, V);
    } else {
      // Graceful fallback when scene color/depth blit is unavailable
      float deep = 1.0 - exp(-(max(wH0, 0.0) * 1.6 + max(wS, 0.0) * 0.34));
      water = mix(vec3(0.018, 0.026, 0.018), vec3(0.008, 0.022, 0.017), deep) * (0.35 + 0.65 * nsOpen);
      waterAlpha = wEdge * mix(0.35, 0.92, deep);
    }

    // ---- Reflection: compute Fresnel first so downward-looking wading pixels skip SSR cleanly
    vec2 mirrorSlope = mix(slope, longSlope, 0.28 * poolness);
    vec3 opticalN = normalize(vPlane + vec3(-mirrorSlope.x, 0.0, -mirrorSlope.y));
    float fresnel = filmFresnel(V, opticalN, path);
    vec3 R = reflect(-V, opticalN);
    vec3 skyRefl = forestSkyReflection(R);
    vec4 ssr = traceSSR(R, tke * 0.75, fresnel, wD);
    vec3 reflected = mix(skyRefl, ssr.rgb, ssr.a);
    water = mix(water, reflected, fresnel);

    // ---- Transmitted crest glow + finite-solar-disk GGX & micro-facet glints
    water += crestLightThrough(N, V, slope, cRif, vis, fresnel);
    water += directSun(V, N, longSlope, vis, tke * 0.85, wD);

    // ---- Multi-scale organic lacy whitewater foam (riffles, rock wakes, waterfalls, plunge boils, shore lap)
    vec2 warp = 0.075 * (waves.rg - 0.5) + 0.055 * (swirls.gr - 0.5);
    vec3 lace = mix(texture2D(uFroth, aUV * vec2(0.28, 0.36) + warp).rgb,
                    texture2D(uFroth, bUV * vec2(0.28, 0.36) + warp).rgb, kMix);
    vec3 grains = mix(texture2D(uFroth, aFine * vec2(0.76, 0.92) + 0.5 * warp).rgb,
                      texture2D(uFroth, bFine * vec2(0.76, 0.92) + 0.5 * warp).rgb, kFine);
    lace = 0.5 + (lace - 0.5) * gain;
    grains = 0.5 + (grains - 0.5) * gainFine;

    float webPattern = 0.44 * lace.g + 0.34 * grains.b + 0.22 * (1.0 - caps.a);
    // Keep foam focused on true fast riffles, rock wakes, falls, and shore lap — leaving glassy water clear between streaks
    float streakPatch = smoothstep(0.38, 0.82, lace.r * 0.72 + swirls.b * 0.45);
    float riffleFoam = smoothstep(0.32, 0.95, cRif) * cRif * smoothstep(0.46, 0.94, webPattern * (0.45 + 0.85 * streakPatch)) * 0.76;
    float wakeFoam = smoothstep(0.10, 0.92, cWake.z) * (0.34 + 0.72 * webPattern);

    float fallFoam = 0.0;
    if (cFall > 0.01) {
      vec2 dFall = vec2(vCreek.x - vWorld.y * 0.9, streamCoord.y);
      float t1 = texture2D(uFroth, dFall * vec2(0.22, 0.95) - vec2(uNsTime * 1.15, 0.0)).g;
      float t2 = texture2D(uFroth, dFall * vec2(0.45, 2.2) - vec2(uNsTime * 1.65, 0.0)).b;
      fallFoam = cFall * smoothstep(0.24, 0.78, t1 * 0.62 + t2 * 0.50);
    }
    if (cBoil > 0.01) {
      float bTex = texture2D(uFroth, streamCoord * 0.55 - vec2(uNsTime * 0.65, sin(uNsTime * 0.7) * 0.15)).g;
      fallFoam = max(fallFoam, cBoil * (0.35 + 0.72 * bTex));
    }

    // Subtle shoreline lap foam along the wet bank edge
    float wLap = wet + 0.012 * sin(uNsTime * 1.3 + vWorld.x * 1.7 + vWorld.z * 2.3);
    float shoreFoam = smoothstep(0.0, 0.010, wLap) * (1.0 - smoothstep(0.014, 0.045, wLap))
                    * smoothstep(0.44, 0.76, lace.g) * 0.34 * (1.0 - smoothstep(14.0, 42.0, wD));

    float foamAmt = clamp(max(max(riffleFoam, wakeFoam), max(fallFoam, shoreFoam)), 0.0, 1.0);
    float foamMask = smoothstep(0.22, 0.76, foamAmt + 0.32 * (webPattern - 0.5)) * smoothstep(0.09, 0.32, foamAmt)
                   * wEdge * (1.0 - 0.55 * smoothstep(65.0, 210.0, wD));
    float foamShade = 0.45 + 0.55 * saturate(dot(N, uNsSunDir) + 0.35);
    vec3 foamLit = (uSunColor * 0.13 * vis + nsSkyOn(vec3(0.0, 1.0, 0.0)) * (0.45 + 0.55 * nsOpen))
                 * vec3(0.86, 0.91, 0.90) * foamShade * (0.68 + 0.48 * grains.b + 0.20 * lace.r);
    // Subtle dark occlusion under thick foam rafts (Sierra Water)
    water *= 1.0 - 0.18 * smoothstep(0.05, 0.55, foamAmt) * (1.0 - lace.r);
    water = mix(water, foamLit, foamMask * (0.76 + 0.22 * grains.r));
    waterAlpha = max(waterAlpha, foamMask * 0.95);

    // ---- Nature Studio atmospheric haze (before tone curve, matching air.js)
    #if defined(USE_FOG) && defined(FOG_EXP2)
      if (uNsFog.w + uNsFog.x > 0.0) {
        water = mix(water, nsHazeColor(normalize(vNsRay)), nsHazeAmount(vNsRay));
      } else {
        water = mix(water, fogColor, 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth));
      }
    #endif

    gl_FragColor = vec4(water, waterAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
