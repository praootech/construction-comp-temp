import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from './textures';

/**
 * Where the setting sun stands: bearing in degrees, and height as a slope above the horizon.
 * Clear of the rooftops, left of the building; on tall screens it sits above the roof line instead.
 */
const SUN_WIDE = { bearing: 159, height: 0.066 };
const SUN_TALL = { bearing: 150, height: 0.05 };
/** Street grid: one block, and where the kerb lines fall around our plot. */
const BLOCK = 27;

/** Colours here are written as they appear on screen, so nothing below is tone mapped. */
const SHARED = /* glsl */ `
  uniform float uShow;
  uniform float uNight;
  /** The visitor's choice of hour: full daylight, or deep night with a moon. Both 0 is sunset. */
  uniform float uNoon;
  uniform float uDeep;
  uniform vec2 uSun;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
    return v;
  }
  /** Coarser and cheaper, for surfaces that fill the screen. */
  float fbm3(vec2 p) {
    float v = 0.0, a = 0.57;
    for (int i = 0; i < 3; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
    return v;
  }
  float nearSun(vec2 d) { float a = acos(clamp(dot(normalize(d), uSun), -1.0, 1.0)); return exp(-a * a * 5.0); }
  vec3 horizon(vec2 d) {
    vec3 day = mix(vec3(0.78, 0.47, 0.40), vec3(1.0, 0.69, 0.32), nearSun(d));
    vec3 night = mix(vec3(0.13, 0.13, 0.18), vec3(0.50, 0.25, 0.16), nearSun(d));
    vec3 c = mix(mix(day, night, uNight), vec3(0.80, 0.88, 0.93), uNoon);
    return mix(c, mix(vec3(0.085, 0.10, 0.17), vec3(0.15, 0.16, 0.24), nearSun(d)), uDeep);
  }
  /** Daylight comes over the viewer's left shoulder, the same as on our own building. */
  const vec3 KEY = vec3(-0.458, 0.573, 0.680);
  /** Light on a surface facing n. The second value is how much sky it can see. */
  vec3 lightOn(vec3 n, float open) {
    float up = n.y * 0.5 + 0.5, key = max(dot(n, KEY), 0.0);
    vec3 sunset = mix(vec3(0.30, 0.24, 0.27), vec3(0.53, 0.46, 0.45), up) * open
      + max(dot(n, normalize(vec3(uSun.x, 0.16, uSun.y))), 0.0) * vec3(1.15, 0.62, 0.32) + key * vec3(0.52, 0.36, 0.26) * open;
    vec3 evening = mix(vec3(0.12, 0.11, 0.15), vec3(0.19, 0.18, 0.25), up) * open + max(dot(n, vec3(uSun.x, 0.0, uSun.y)), 0.0) * vec3(0.12, 0.06, 0.05);
    vec3 noon = mix(vec3(0.34, 0.35, 0.37), vec3(0.54, 0.62, 0.74), up) * open + key * vec3(0.80, 0.73, 0.61) * mix(0.6, 1.0, open);
    vec3 deep = mix(vec3(0.07, 0.08, 0.12), vec3(0.13, 0.155, 0.24), up) * open + key * vec3(0.05, 0.06, 0.09);
    return mix(mix(mix(sunset, evening, uNight), noon, uNoon), deep, uDeep);
  }
  void dissolve() {
    if (uShow < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= uShow) discard;
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  varying vec3 vDir;
  uniform float uSunHeight;
  uniform float uMoonLift;
  ${SHARED}
  void main() {
    vec3 d = normalize(vDir);
    float up = max(d.y, 0.0);
    float near = nearSun(d.xz);
    // The lens is long, so the whole sky is folded into the strip of it that can be seen.
    float h = clamp(up * 3.1, 0.0, 1.0);
    vec3 low = horizon(d.xz);
    vec3 mid = mix(vec3(0.70, 0.40, 0.38), vec3(0.95, 0.46, 0.22), near);
    vec3 high = vec3(0.45, 0.33, 0.40);
    vec3 top = vec3(0.23, 0.23, 0.33);
    vec3 day = mix(low, mid, smoothstep(0.0, 0.26, h));
    day = mix(day, high, smoothstep(0.2, 0.62, h));
    day = mix(day, top, smoothstep(0.55, 1.0, h));
    vec3 night = mix(horizon(d.xz), vec3(0.10, 0.10, 0.15), smoothstep(0.0, 0.34, h));
    night = mix(night, vec3(0.045, 0.05, 0.085), smoothstep(0.3, 1.0, h));

    // Cloud deck, seen in perspective so it draws out into bands near the horizon.
    vec2 q = d.xz / (up + 0.055);
    vec2 across = vec2(-uSun.y, uSun.x);
    q = vec2(dot(q, across) * 0.62, dot(q, uSun) * 0.98);
    vec2 warp = vec2(fbm(q * 0.7 + 3.1), fbm(q * 0.7 + 8.7)) * 1.5;
    float n = fbm(q + warp);
    float toSun = fbm(q + warp + vec2(0.0, 0.32));
    float cover = smoothstep(0.44, 0.72, n) * smoothstep(0.02, 0.2, h);
    float lit = clamp((n - toSun) * 3.6 + 0.36, 0.0, 1.0);
    vec3 shade = mix(vec3(0.34, 0.27, 0.35), vec3(0.52, 0.27, 0.25), near);
    vec3 glow = mix(vec3(0.93, 0.56, 0.44), vec3(1.0, 0.66, 0.34), near);
    glow = mix(glow, vec3(0.80, 0.55, 0.52), smoothstep(0.45, 1.0, h));
    day = mix(day, mix(shade, glow, lit), cover * 0.9);
    night = mix(night, mix(vec3(0.08, 0.08, 0.12), vec3(0.30, 0.17, 0.15), lit * near), cover * 0.75);

    // Sun, just above the rooftops. Thin cloud veils it slightly.
    float az = acos(clamp(dot(normalize(d.xz), uSun), -1.0, 1.0));
    float r = length(vec2(az, d.y - uSunHeight));
    day += vec3(1.0, 0.34, 0.08) * (exp(-r * 26.0) * 0.55 + exp(-r * 8.0) * 0.2) + vec3(0.5, 0.36, 0.16) * exp(-r * 70.0);
    // White-hot in the middle and soft at the rim, the way a lens sees it.
    vec3 disc = mix(vec3(1.0, 0.80, 0.42), vec3(1.0, 0.95, 0.78), smoothstep(0.017, 0.004, r));
    // Gone while the sky is still warm; yellow fading into blue would pass through green.
    float shown = 1.0 - smoothstep(0.0, 0.4, uNoon);
    day = mix(day, disc, smoothstep(0.0175, 0.0135, r) * (1.0 - cover * 0.3) * shown);

    // Full daylight: clear blue with white cloud. The sun is high behind the viewer.
    vec3 noon = mix(low, vec3(0.53, 0.74, 0.91), smoothstep(0.0, 0.4, h));
    noon = mix(noon, vec3(0.27, 0.52, 0.80), smoothstep(0.3, 1.0, h));
    noon = mix(noon, mix(vec3(0.80, 0.86, 0.92), vec3(1.0, 0.99, 0.97), lit), cover * 0.85);

    // Deep night: stars, thin cloud and a moon a little above where the sun went down.
    vec3 deep = mix(low, vec3(0.05, 0.07, 0.135), smoothstep(0.0, 0.4, h));
    deep = mix(deep, vec3(0.022, 0.032, 0.075), smoothstep(0.3, 1.0, h));
    vec2 grid = vec2(atan(d.x, d.z), d.y) * 170.0;
    vec2 cell = floor(grid);
    float pick = hash(cell);
    vec2 spot = vec2(hash(cell + 7.3), hash(cell + 19.1)) * 0.6 + 0.2;
    float star = step(0.9, pick) * smoothstep(0.13, 0.03, length(fract(grid) - spot)) * (0.35 + 0.65 * fract(pick * 91.7));
    deep += vec3(0.85, 0.9, 1.0) * star * smoothstep(0.08, 0.35, h) * (1.0 - cover);
    vec2 toMoon = vec2(az, d.y - uSunHeight - uMoonLift);
    float m = length(toMoon);
    deep = mix(deep, vec3(0.10, 0.12, 0.19) + vec3(0.10, 0.11, 0.14) * lit * near, cover * 0.6);
    deep += vec3(0.50, 0.58, 0.80) * (exp(-m * 32.0) * 0.34 + exp(-m * 9.0) * 0.12);
    vec3 moon = vec3(0.95, 0.94, 0.88) * (0.82 + 0.2 * noise(toMoon * 190.0 + 4.0));
    deep = mix(deep, moon, smoothstep(0.0128, 0.0116, m) * (1.0 - cover * 0.25));

    vec3 c = mix(mix(mix(day, night, uNight), noon, uNoon), deep, uDeep);
    c += (hash(gl_FragCoord.xy) - 0.5) / 160.0;
    gl_FragColor = vec4(c, uShow);
  }
`;

/** What an instanced box stands for. */
const PART = { wall: 0, far: 1, window: 2, door: 3, trim: 4, rail: 5, shutter: 6, unit: 7, fence: 8, metal: 9, lamp: 10 };

/** Things standing around us shrink away as they come between the camera and the building. */
const CITY_VERTEX = /* glsl */ `
  /** Where the thing belongs (x, z), so a house and its windows leave together; then its seed and its part. */
  attribute vec4 aInfo;
  uniform vec2 uView;
  varying vec3 vWorld;
  varying vec3 vNormal2;
  varying vec3 vLocal;
  varying vec3 vFace;
  varying vec3 vSize;
  varying vec2 vUv;
  flat varying float vSeed;
  flat varying float vPart;
  flat varying vec3 vCentre;
  void main() {
    vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    float keep = 1.0 - smoothstep(-1.0, 9.0, dot(uView, aInfo.xy));
    vec3 w = (instanceMatrix * vec4(position, 1.0)).xyz;
    w = mix(vec3(aInfo.x, 0.0, aInfo.y), w, keep);
    vWorld = w;
    vLocal = position * size;
    vFace = normal;
    vSize = size;
    vUv = uv;
    vNormal2 = normalize(mat3(instanceMatrix) * (normal / (size * size)));
    vSeed = aInfo.z;
    vPart = aInfo.w;
    vCentre = instanceMatrix[3].xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }
`;

const CITY_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal2;
  varying vec3 vLocal;
  varying vec3 vFace;
  varying vec3 vSize;
  varying vec2 vUv;
  flat varying float vSeed;
  flat varying float vPart;
  flat varying vec3 vCentre;
  uniform vec2 uView;
  uniform int uKind; // 0 building part, 1 foliage, 2 water tank, 3 temple tower, 4 car
  ${SHARED}
  /** Soft-edged rectangle, so distant detail blurs instead of flickering. */
  float rect(vec2 p, vec2 half_, float soft) {
    vec2 e = smoothstep(half_ + soft, half_ - soft, abs(p));
    return e.x * e.y;
  }
  vec3 paintOf(float s) {
    return s < 0.2 ? vec3(0.76, 0.72, 0.65) : s < 0.36 ? vec3(0.74, 0.66, 0.53) : s < 0.5 ? vec3(0.71, 0.70, 0.66) : s < 0.62 ? vec3(0.72, 0.61, 0.43)
      : s < 0.73 ? vec3(0.66, 0.52, 0.45) : s < 0.83 ? vec3(0.58, 0.64, 0.62) : s < 0.92 ? vec3(0.80, 0.78, 0.74) : vec3(0.56, 0.44, 0.36);
  }
  /** Rain streaks, patchy paint and splashed dirt. */
  vec3 weathered(vec3 paint, float u, float y, float fromTop) {
    float patchy = fbm3(vec2(u, y) * 0.55 + vSeed * 40.0);
    float streak = smoothstep(0.45, 0.95, noise(vec2(u * 1.9 + vSeed * 90.0, y * 0.35)) * 0.7 + noise(vec2(u * 7.0, y * 0.9 + 7.0)) * 0.4);
    vec3 c = paint * (0.92 + 0.26 * patchy);
    c = mix(c, vec3(0.20, 0.18, 0.16), streak * (0.06 + 0.36 * exp(-fromTop * 0.8)) + 0.16 * exp(-fromTop * 3.0) * patchy);
    c = mix(c, vec3(0.33, 0.27, 0.21), exp(-max(vWorld.y, 0.0) * 1.7) * (0.35 + 0.4 * patchy));
    return c * (0.96 + 0.08 * noise(vec2(u, y) * 16.0));
  }
  vec3 skyAt(vec3 d) {
    vec3 top = mix(mix(mix(vec3(0.42, 0.33, 0.40), vec3(0.09, 0.09, 0.14), uNight), vec3(0.42, 0.62, 0.84), uNoon), vec3(0.04, 0.055, 0.11), uDeep);
    return mix(horizon(d.xz + 1e-4), top, smoothstep(0.0, 0.45, d.y));
  }
  /** Lamp light behind a pane: mostly warm bulbs, a few cool tubes, never the same twice. */
  vec4 roomLight(vec2 id, float high) {
    float h = hash(id + floor(vSeed * 97.0));
    float dark = max(uNight, uDeep);
    float on = step(0.78 - dark * 0.33, h) * (1.0 - uNoon);
    vec3 tint = mix(vec3(1.0, 0.66, 0.32), vec3(1.0, 0.80, 0.55), fract(h * 37.0));
    tint = mix(tint, vec3(0.80, 0.90, 0.92), step(0.86, fract(h * 71.0)));
    return vec4(tint * (0.45 + 0.5 * fract(h * 13.0)) * (0.7 + 0.45 * high), on);
  }
  void main() {
    dissolve();
    vec3 n = normalize(vNormal2);
    vec3 ray = vWorld - cameraPosition;
    float far = length(ray);
    ray /= far;
    vec3 base;
    vec3 glow = vec3(0.0);
    float open = 1.0;
    if (uKind == 0) {
      int part = int(vPart + 0.5);
      bool alongX = abs(vFace.x) > 0.5;
      bool flat_ = abs(vFace.y) > 0.5;
      float u = alongX ? vLocal.z : vLocal.x;
      float wide = alongX ? vSize.z : vSize.x;
      float thick = alongX ? vSize.x : vSize.z;
      float y = vLocal.y;
      vec3 paint = paintOf(vSeed);
      vec3 trim = mix(paint * 1.14, fract(vSeed * 7.0) < 0.5 ? vec3(0.80, 0.78, 0.73) : vec3(0.36, 0.31, 0.29), 0.62);
      // Less sky low down in a street, and under the roof edge.
      open = mix(0.52, 1.0, smoothstep(-0.5, 7.0, vWorld.y));
      base = trim;
      if (flat_) {
        // Roofs: grey screed, stained where water stands.
        float pool = fbm3(vWorld.xz * 0.5 + vSeed * 9.0);
        if (part <= 1) base = mix(vec3(0.50, 0.46, 0.42), vec3(0.30, 0.28, 0.27), smoothstep(0.35, 0.65, pool)) * (0.9 + 0.2 * noise(vWorld.xz * 5.0));
        else base = trim * (0.75 + 0.3 * pool);
        if (vFace.y < 0.0) open *= 0.55;
      } else if (part == 0) base = weathered(paint, u, y, vSize.y - y);
      else if (part == 1) {
        base = weathered(paint, u, y, vSize.y - y);
        float bays = max(1.0, floor(wide / 3.1));
        float bay = wide / bays;
        vec2 cell = vec2(floor((u + wide * 0.5) / bay), floor(y / 3.1));
        vec2 p = vec2(u + wide * 0.5 - (cell.x + 0.5) * bay, y - cell.y * 3.1 - 1.62);
        float soft = clamp(max(fwidth(u), fwidth(y)) * 0.7, 0.01, 1.5);
        float kind = hash(vec2(cell.x + (alongX ? 40.0 : 0.0), vSeed * 60.0));
        vec2 half_ = kind < 0.16 ? vec2(0.32, 0.34) : kind < 0.4 ? vec2(1.05, 0.95) : vec2(0.72, 0.66);
        float there = step(0.08, kind) * step(cell.y * 3.1 + 2.7, vSize.y);
        float seen = 1.0 / (1.0 + soft * soft * 2.2);
        float hole = rect(p, half_, soft) * there * seen;
        float shade = rect(p - vec2(0.0, half_.y + 0.10), vec2(half_.x + 0.28, 0.07), soft) * there * seen;
        float below = rect(p - vec2(0.0, half_.y - 0.14), vec2(half_.x + 0.24, 0.2), soft + 0.08) * there * seen;
        vec3 pane = mix(vec3(0.07, 0.07, 0.08), skyAt(reflect(ray, n)), 0.22 + 0.2 * hash(cell + vSeed));
        base *= 1.0 - 0.32 * below;
        base = mix(base, trim * 1.05, shade);
        base = mix(base, trim * 0.7, rect(vec2(0.0, y - floor(y / 3.1 + 0.5) * 3.1), vec2(1.0, 0.07), soft) * seen * 0.6);
        vec4 room = roomLight(cell + (alongX ? 31.0 : 0.0), 0.5 + p.y);
        base = mix(base, pane * 0.8, hole);
        glow = room.rgb * room.a * hole * (1.0 - 0.75 * smoothstep(0.012, 0.0, abs(p.x) - 0.02) * step(soft, 0.1));
      } else if (part == 2 || part == 3) {
        if (thick < 0.4) {
          vec2 q = vec2(u, y - vSize.y * 0.5);
          vec2 half_ = vec2(wide, vSize.y) * 0.5 - 0.09;
          float soft = clamp(fwidth(u) * 0.7, 0.004, 0.2);
          float hole = rect(q, half_, soft);
          // The pane sits back in the wall: look past the edge of the opening to find it.
          vec2 lean = vec2(alongX ? ray.z : ray.x, ray.y) / max(-dot(ray, n), 0.2);
          vec2 g = q + lean * 0.17;
          float pane = rect(g, half_, soft);
          float top = smoothstep(half_.y - 0.55, half_.y, g.y);
          vec3 inside = mix(vec3(0.055, 0.05, 0.05), vec3(0.13, 0.115, 0.10), hash(vec2(vSeed * 50.0, 3.0)));
          // Curtains, drawn to a different place in every room.
          vec2 id = floor(vCentre.xz * 1.3 + 0.5) + floor(vCentre.y / 3.1) * 7.0;
          float r = hash(id);
          vec2 back = q + lean * 0.4;
          float fold = 0.72 + 0.28 * sin(back.x * 34.0 + r * 9.0);
          float drawn = step(half_.x * (0.25 + r * 1.1), abs(back.x)) * step(0.35, fract(r * 9.0));
          vec3 cloth = mix(vec3(0.52, 0.44, 0.34), vec3(0.36, 0.40, 0.42), step(0.6, fract(r * 23.0)));
          inside = mix(inside, cloth * fold * 0.6, drawn);
          float skim = pow(1.0 - max(-dot(ray, n), 0.0), 3.0);
          vec3 glass = mix(inside, skyAt(reflect(ray, n)), 0.16 + 0.6 * skim);
          float frame = 1.0 - rect(g, half_ - 0.05, soft);
          frame = max(frame, smoothstep(0.03 + soft, 0.03 - soft, abs(g.x)));
          float bars = part == 2 ? smoothstep(0.013 + soft, 0.013 - soft * 0.5, abs(fract(g.y / 0.16) - 0.5) * 0.16) * smoothstep(0.05, 0.02, soft) : 0.0;
          vec4 room = roomLight(id, 0.5 + 0.5 * g.y / half_.y);
          vec3 wood = fract(vSeed * 11.0) < 0.45 ? vec3(0.27, 0.17, 0.11) : vec3(0.62, 0.62, 0.60);
          vec3 opening = mix(glass, wood * 0.7, max(frame, bars * 0.7));
          opening *= 1.0 - 0.5 * top;
          opening = mix(trim * 0.42, opening, pane);
          base = mix(trim, opening, hole);
          glow = room.rgb * room.a * hole * pane * (1.0 - max(frame, bars * 0.75)) * mix(1.0, 0.62 * fold, drawn);
        }
      } else if (part == 5) {
        if (thick < 0.2) {
          // Flat steel rails between posts: they stay crisp at a distance where upright bars would flicker.
          float rail = step(fract((vSize.y - y) / 0.23), 0.2);
          float post = step(abs(fract(u / wide * max(1.0, floor(wide / 1.1)) + 0.5 * step(0.5, fract(floor(wide / 1.1) * 0.5))) - 0.5), 0.03);
          if (max(rail, post) < 0.5) discard;
        }
        base = vec3(0.13, 0.12, 0.12);
      } else if (part == 6) {
        base = mix(vec3(0.30, 0.34, 0.38), vec3(0.42, 0.33, 0.26), step(0.5, fract(vSeed * 17.0)));
        base *= (0.78 + 0.22 * smoothstep(0.2, 0.8, fract(y / 0.11))) * (0.75 + 0.4 * fbm3(vec2(u, y)));
      } else if (part == 7) base = vec3(0.62, 0.61, 0.58) * (thick > 0.2 && rect(vec2(u, y - vSize.y * 0.5), vec2(vSize.y * 0.4), 0.02) > 0.5 ? 0.4 : 0.9);
      else if (part == 8) base = weathered(mix(paint, vec3(0.55, 0.52, 0.48), 0.5), u, y, vSize.y - y);
      else if (part == 9) base = vec3(0.17, 0.17, 0.18);
      else if (part == 10) { base = vec3(0.5); glow = vec3(1.0, 0.80, 0.50) * (1.0 - uNoon); }
    } else if (uKind == 1) {
      if (vUv.x < -0.5) {
        base = vec3(0.25, 0.20, 0.16) * (0.7 + 0.5 * noise(vec2(vLocal.x * 9.0 + vLocal.z * 9.0, vLocal.y * 5.0)));
        open = 0.7;
      } else {
        if (vUv.x < 1.5) {
          // Each card is a spray of leaves with a ragged outline.
          vec2 c = vUv - 0.5;
          float leafy = noise(vUv * 7.0 + fract(vLocal.xy) * 0.01 + vSeed * 30.0) * 0.55 + 0.45 - dot(c, c) * 3.1;
          if (leafy < 0.36) discard;
        } else if (vUv.x < 2.5) {
          float rim = abs(dot(n, ray));
          if (rim < 0.6 * noise(vLocal.xy * 4.0 + vLocal.z * 3.0)) discard;
        }
        float clump = noise(vLocal.xz * 1.6 + vLocal.y * 1.3 + vSeed * 20.0);
        base = mix(vec3(0.115, 0.165, 0.065), vec3(0.26, 0.30, 0.12), clump) * mix(0.9, 1.15, vSeed);
        base *= 0.8 + 0.45 * noise(vLocal.xy * 9.0 + vLocal.z * 7.0);
        // Dark within and below, bright on top.
        open = mix(0.36, 1.12, smoothstep(0.45, 1.5, vLocal.y / vSize.y)) * (0.75 + 0.35 * clump);
        // Low sun shining through the leaves.
        glow = vec3(0.34, 0.24, 0.05) * pow(max(dot(ray, vec3(uSun.x, 0.0, uSun.y)), 0.0), 5.0) * clump * (1.0 - max(max(uNight, uDeep), uNoon)) * 0.7;
      }
    } else if (uKind == 2) base = vec3(0.075, 0.075, 0.085) * (0.8 + 0.4 * step(0.5, fract(vLocal.y * 4.0)));
    else if (uKind == 4) {
      vec3 body = vSeed < 0.42 ? vec3(0.74, 0.74, 0.72) : vSeed < 0.6 ? vec3(0.42, 0.43, 0.45) : vSeed < 0.74 ? vec3(0.10, 0.10, 0.12) : vSeed < 0.87 ? vec3(0.36, 0.08, 0.07) : vec3(0.12, 0.20, 0.34);
      float skim = pow(1.0 - abs(dot(ray, n)), 3.0);
      base = vUv.x < 0.5 ? mix(body, skyAt(reflect(ray, n)), 0.08 + 0.35 * skim) : vUv.x < 1.5 ? mix(vec3(0.05), skyAt(reflect(ray, n)), 0.25 + 0.5 * skim) : vec3(0.05);
      open = mix(0.3, 1.0, smoothstep(0.0, 1.0, vLocal.y));
    } else base = mix(vec3(0.60, 0.44, 0.35), vec3(0.74, 0.57, 0.40), noise(vLocal.xy * 0.9)) * (0.8 + 0.3 * step(0.5, fract(vLocal.y * 0.36)));

    vec3 c = base * lightOn(n, open);
    // Street lamps reach the lower walls at night.
    c += base * vec3(0.55, 0.34, 0.15) * exp(-vWorld.y * 0.5) * 0.35 * max(uNight, uDeep) * (1.0 - abs(n.y));
    c = mix(c, glow, clamp(max(glow.r, glow.g) * 1.25, 0.0, 0.94) * (uKind == 1 ? 0.0 : 1.0)) + (uKind == 1 ? glow : vec3(0.0));
    float haze = 1.0 - exp(-max(far - 45.0, 0.0) / 300.0);
    // Haze lies low, so towers stand out of it.
    haze *= mix(1.0, 0.86, smoothstep(10.0, 90.0, vWorld.y));
    c = mix(c, horizon(ray.xz) * mix(0.88, 1.0, haze), haze * 0.93);
    c += (hash(gl_FragCoord.xy) - 0.5) / 90.0;
    gl_FragColor = vec4(c, 1.0);
  }
`;

/** Half the side of the square of ground that has baked shadows, in metres. */
const SHADED = 130;
/** Where the street lamp stands in each block, measured from the block's centre. */
const LAMP: [number, number] = [10.35, 0];

const GROUND_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  uniform sampler2D uShade; // r: closed in by walls, g: shadow at sunset, b: shadow by day
  uniform vec2 uView;
  ${SHARED}
  float line(float d, float w) { float a = fwidth(d); return 1.0 - smoothstep(w - a, w + a, d); }
  void main() {
    dissolve();
    vec2 p = vWorld.xz;
    vec3 ray = vWorld - cameraPosition;
    float far = length(ray);
    float close = smoothstep(150.0, 40.0, far);
    vec2 g = vec2(p.x + ${(BLOCK / 2).toFixed(1)}, p.y - 15.0);
    vec2 toKerb = abs(mod(g + ${(BLOCK / 2).toFixed(1)}, ${BLOCK.toFixed(1)}) - ${(BLOCK / 2).toFixed(1)});
    float n = fbm3(p * 0.35), fine = mix(0.5, noise(p * 9.0), close), grit = mix(0.5, noise(p * 31.0), smoothstep(90.0, 30.0, far));
    // Yards: packed earth with grass that has crept in unevenly.
    vec3 earth = mix(vec3(0.40, 0.31, 0.22), vec3(0.31, 0.25, 0.19), n) * (0.82 + fine * 0.2 + grit * 0.16);
    vec3 grass = mix(vec3(0.15, 0.18, 0.075), vec3(0.27, 0.27, 0.12), noise(p * 1.7)) * (0.62 + fine * 0.42 + grit * 0.36);
    vec3 c = mix(earth, grass, smoothstep(0.42, 0.56, n + (fine - 0.5) * 0.22));
    float d = min(toKerb.x, toKerb.y);
    float along = toKerb.x < toKerb.y ? p.y : p.x;
    // Footpath of concrete slabs, with a kerb and a dark joint at its foot.
    vec2 slab = abs(fract(p / 0.9) - 0.5);
    vec3 path = vec3(0.41, 0.385, 0.36) * (0.8 + 0.22 * hash(floor(p / 0.9)) + (grit - 0.5) * 0.16 - 0.2 * step(0.47, max(slab.x, slab.y)) * close);
    path = mix(path, vec3(0.30, 0.24, 0.18), smoothstep(0.5, 0.75, fbm3(p * 0.9 + 4.0)) * 0.6);
    c = mix(c, path, line(d, 3.5));
    c = mix(c, vec3(0.50, 0.48, 0.45) * (0.85 + 0.2 * fine), line(d, 2.86));
    // Asphalt: worn pale by tyres, patched, dusty along the edges.
    float worn = exp(-pow((d - 1.25) * 2.2, 2.0));
    vec3 road = vec3(0.185, 0.18, 0.185) * (0.82 + 0.3 * fbm3(p * 0.8 + 11.0) + (grit - 0.5) * 0.34) + worn * 0.022;
    vec2 at = floor(vec2(along / 4.7, 0.0) + floor(p / ${BLOCK.toFixed(1)}));
    float patch_ = step(0.72, hash(at)) * step(abs(fract(along / 4.7) - 0.5), 0.3) * step(d, 1.9) * step(0.3, d);
    road = mix(road, vec3(0.115, 0.113, 0.12) * (0.85 + grit * 0.3), patch_ * 0.75);
    float crack = abs(fbm3(p * 1.1 + 20.0) - 0.5);
    road *= 1.0 - 0.45 * smoothstep(0.012, 0.0, crack) * close;
    road = mix(road, vec3(0.36, 0.30, 0.24), smoothstep(1.7, 2.7, d + (fbm3(p * 1.4) - 0.5) * 1.5) * 0.62);
    c = mix(c, road, line(d, 2.7));
    float crossing = step(3.6, max(toKerb.x, toKerb.y));
    c = mix(c, vec3(0.56, 0.53, 0.47), line(d, 0.055) * step(0.55, fract(along / 3.0)) * crossing * smoothstep(0.25, 0.6, fbm3(p * 2.3 + 2.0) + 0.12) * 0.8);

    // Houses that have stepped aside for the camera take their shadows with them.
    float stays = 1.0 - smoothstep(-6.0, 12.0, dot(uView, p));
    vec2 uv = p / ${(SHADED * 2).toFixed(1)} + 0.5;
    vec3 shade = texture2D(uShade, uv).rgb * stays * smoothstep(0.5, 0.46, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
    float open = 1.0 - shade.r * 0.62;
    float dark = max(uNight, uDeep);
    vec3 sunset = vec3(0.70, 0.56, 0.54) * open + vec3(0.62, 0.36, 0.17) * (1.0 - shade.g);
    vec3 noon = vec3(0.50, 0.57, 0.68) * open + vec3(1.02, 0.94, 0.78) * (1.0 - shade.b);
    vec3 light = mix(mix(sunset, vec3(0.30, 0.29, 0.39) * open, uNight), noon, uNoon);
    light = mix(light, vec3(0.22, 0.25, 0.38) * open, uDeep);
    // Pools of light under the street lamps.
    vec2 lamp = mod(p - vec2(${(LAMP[0] + 1.3).toFixed(2)}, ${(1.5 + LAMP[1]).toFixed(1)}) + ${(BLOCK / 2).toFixed(1)}, ${BLOCK.toFixed(1)}) - ${(BLOCK / 2).toFixed(1)};
    light += vec3(1.7, 1.08, 0.52) * exp(-dot(lamp, lamp) * 0.045) * dark * smoothstep(200.0, 60.0, far);
    c *= light;
    // Spill of warm light from the parking floor.
    vec2 b = max(abs(p) - vec2(5.0, 6.5), 0.0);
    c += vec3(0.42, 0.24, 0.09) * exp(-dot(b, b) * 0.05) * mix(0.3, 0.8, dark) * (1.0 - uNoon) * (0.6 + 0.5 * fine);
    float haze = 1.0 - exp(-max(far - 55.0, 0.0) / 380.0);
    c = mix(c, horizon(ray.xz), haze);
    c += (hash(gl_FragCoord.xy) - 0.5) / 90.0;
    gl_FragColor = vec4(c, 1.0);
  }
`;

/** One instance: its placement, then the values described in the vertex shader. */
interface Item { at: THREE.Matrix4; info: [number, number, number, number] }
/** Something that throws a shadow: centre, half width, half depth, height. */
type Mass = [x: number, z: number, w: number, d: number, h: number];

/** Sunset, streets, neighbours and skyline. Everything is generated; there are no image files. */
export class Surroundings {
  readonly root = new THREE.Group();
  private readonly uniforms = {
    uShow: { value: 0 },
    uNight: { value: 0 },
    uNoon: { value: 0 },
    uDeep: { value: 0 },
    uSun: { value: new THREE.Vector2(0, -1) },
    uSunHeight: { value: SUN_WIDE.height },
    uMoonLift: { value: 0 },
    uView: { value: new THREE.Vector2(0, 1) },
    uShade: { value: null as THREE.Texture | null },
  };
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly shade: THREE.ShadowMaterial;
  private readonly trash: { dispose(): void }[] = [];

  constructor() {
    const sky = new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.999999; }',
      fragmentShader: SKY_FRAGMENT,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), sky);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    // Drawn with the solid objects, so everything else lands on top of it.
    sky.transparent = false;
    sky.blending = THREE.CustomBlending;
    sky.blendSrc = THREE.SrcAlphaFactor;
    sky.blendDst = THREE.OneMinusSrcAlphaFactor;

    // The street level, with a hole where our own plot sits.
    const disc = new THREE.Shape().absarc(0, 0, 1500, 0, Math.PI * 2, false);
    disc.holes.push(new THREE.Path([[-7.2, -10.6], [-7.2, 7.2], [7.2, 7.2], [7.2, -10.6]].map(([x, y]) => new THREE.Vector2(x, y))));
    const plane = new THREE.ShapeGeometry(disc, 64).rotateX(-Math.PI / 2);
    const ground = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: 'varying vec3 vWorld; void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }',
      fragmentShader: GROUND_FRAGMENT,
    });
    this.shade = new THREE.ShadowMaterial({ color: 0x140c0a, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const floor = new THREE.Mesh(plane, ground);
    // After the houses, so ground hidden behind them is never shaded.
    floor.renderOrder = 1;
    const shadow = new THREE.Mesh(plane, this.shade);
    shadow.renderOrder = 2;
    floor.position.y = shadow.position.y = -0.03;
    shadow.receiveShadow = true;
    this.root.add(this.sky, floor, shadow);
    this.trash.push(sky, this.sky.geometry, plane, ground, this.shade);

    this.populate();
  }

  /** `hour` runs from -1 (full daylight) through 0 (sunset) to 1 (deep night). */
  update(camera: THREE.PerspectiveCamera, show: number, night: number, hour: number) {
    this.root.visible = show > 0.002;
    if (!this.root.visible) return;
    this.uniforms.uShow.value = show;
    this.uniforms.uNight.value = night;
    this.uniforms.uNoon.value = Math.max(0, -hour);
    this.uniforms.uDeep.value = Math.max(0, hour);
    const sun = camera.aspect < 1 ? SUN_TALL : SUN_WIDE;
    // On tall screens, step aside by a third of the screen width, into the gap beside the water tanks.
    const aside = camera.aspect < 1 ? Math.atan(0.66 * camera.aspect * Math.tan(THREE.MathUtils.degToRad(12.5))) : 0;
    const bearing = THREE.MathUtils.degToRad(sun.bearing) + aside;
    this.uniforms.uSun.value.set(Math.sin(bearing), Math.cos(bearing));
    this.uniforms.uSunHeight.value = sun.height;
    // Any higher on a tall screen and the moon would sit behind the logo.
    this.uniforms.uMoonLift.value = camera.aspect < 1 ? 0 : 0.045;
    this.uniforms.uView.value.set(camera.position.x, camera.position.z).normalize();
    this.shade.opacity = 0.42 * show * (1 - Math.max(night, hour) * 0.6);
    this.sky.position.copy(camera.position);
    // Once fully faded in, the sky is drawn last and only where nothing stands in front of it.
    const solid = show > 0.999;
    this.sky.material.depthTest = solid;
    this.sky.renderOrder = solid ? 3 : -10;
  }

  dispose() {
    this.trash.forEach((t) => t.dispose());
  }

  private scatter(geometry: THREE.BufferGeometry, kind: number, list: Item[]) {
    geometry.setAttribute('aInfo', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((i) => i.info)), 4));
    const material = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uKind: { value: kind } }, vertexShader: CITY_VERTEX, fragmentShader: CITY_FRAGMENT,
      side: kind === 1 ? THREE.DoubleSide : THREE.FrontSide,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((item, i) => mesh.setMatrixAt(i, item.at));
    mesh.frustumCulled = false;
    this.root.add(mesh);
    this.trash.push(geometry, material, mesh);
  }

  private populate() {
    const rnd = seeded(77);
    const boxes: Item[] = [];
    const tanks: Item[] = [];
    const trees: Item[] = [];
    const midTrees: Item[] = [];
    const farTrees: Item[] = [];
    const palms: Item[] = [];
    const farPalms: Item[] = [];
    const cars: Item[] = [];
    const masses: Mass[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const put = (list: Item[], x: number, y: number, z: number, w: number, h: number, d: number, part = 0, seed = rnd(), home: [number, number] = [x, z], turn = 0) =>
      list.push({
        at: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, turn), new THREE.Vector3(w, h, d)),
        info: [home[0], home[1], seed, part],
      });

    /** A house close enough to be looked at: real openings, sunshades, balconies and roof edges. */
    const house = (x: number, z: number, w: number, d: number, floors: number) => {
      const seed = rnd();
      const home: [number, number] = [x, z];
      const add = (part: number, cx: number, y: number, cz: number, sx: number, sy: number, sz: number) => put(boxes, cx, y, cz, sx, sy, sz, part, seed, home);
      const top = floors * 3.1 + 0.25;
      add(PART.wall, x, 0, z, w, top, d);
      add(PART.trim, x, 0, z, w + 0.12, 0.45, d + 0.12);
      for (let f = 1; f <= floors; f++) add(PART.trim, x, f * 3.1 - 0.02, z, w + 0.1, 0.16, d + 0.1);
      // Parapet, with a coping that catches the light.
      for (const s of [-1, 1]) {
        add(PART.wall, x + s * (w / 2 - 0.08), top, z, 0.16, 0.85, d);
        add(PART.wall, x, top, z + s * (d / 2 - 0.08), w, 0.85, 0.16);
        add(PART.trim, x + s * (w / 2 - 0.08), top + 0.85, z, 0.26, 0.07, d + 0.1);
        add(PART.trim, x, top + 0.85, z + s * (d / 2 - 0.08), w + 0.1, 0.07, 0.26);
      }
      // Stair head, sometimes with a room beside it, and the water tank on its stand.
      const hx = x + (rnd() - 0.5) * (w - 4), hz = z + (rnd() - 0.5) * (d - 5);
      if (rnd() > 0.2) {
        const hw = rnd() > 0.65 ? 4.6 : 2.7;
        add(PART.wall, hx, top, hz, Math.min(hw, w - 1), 2.5, 3.3);
        add(PART.trim, hx, top + 2.5, hz, Math.min(hw, w - 1) + 0.5, 0.14, 3.8);
        add(PART.door, hx, top, hz + 1.66, 0.95, 2.05, 0.06);
      }
      if (rnd() > 0.3) {
        const tx = x + (rnd() > 0.5 ? 1 : -1) * (w / 2 - 1.3), tz = z + (rnd() > 0.5 ? 1 : -1) * (d / 2 - 1.5);
        add(PART.trim, tx, top, tz, 1.5, 0.9, 1.5);
        put(tanks, tx, top + 0.9, tz, 0.62, 1.35, 0.62, 0, seed, home);
      }
      const ww = 1.25 + rnd() * 0.5;
      const shop = rnd() > 0.72;
      const solid = rnd() > 0.55;
      const balconies = Math.floor(rnd() * 4);
      for (let side = 0; side < 4; side++) {
        const alongX = side < 2;
        const s = side % 2 ? -1 : 1;
        const length = alongX ? w : d;
        const face = (alongX ? d : w) / 2;
        const bays = Math.max(2, Math.floor((length - 0.6) / 3));
        const bay = (length - 0.6) / bays;
        /** Places a box on this wall: `u` along it, `out` from it. */
        const on = (part: number, u: number, y: number, out: number, sx: number, sy: number, deep: number) =>
          alongX ? add(part, x + u, y, z + s * (face + out), sx, sy, deep) : add(part, x + s * (face + out), y, z + u, deep, sy, sx);
        for (let b = 0; b < bays; b++) {
          const u = -length / 2 + 0.3 + (b + 0.5) * bay;
          const kind = rnd();
          const balcony = side === balconies || side === (balconies + 2) % 4 ? kind < 0.45 : false;
          for (let f = 0; f < floors; f++) {
            const y = f * 3.1 + 0.2;
            if (f === 0 && shop && alongX) {
              on(PART.shutter, u, 0.15, 0.03, bay * 0.82, 2.45, 0.08);
              on(PART.trim, u, 2.7, 0.55, bay * 0.98, 0.08, 1.1);
            } else if (balcony && f > 0) {
              const span = bay * 0.94;
              on(PART.door, u, y, 0.02, 1.7, 2.15, 0.08);
              on(PART.trim, u, y - 0.2, 0.55, span, 0.15, 1.1);
              on(PART.trim, u, y + 2.62, 0.5, span, 0.1, 1.0);
              const part = solid ? PART.wall : PART.rail;
              on(part, u, y - 0.05, 1.07, span, 0.95, solid ? 0.1 : 0.04);
              for (const e of [-1, 1]) on(part, u + e * (span / 2 - 0.04), y - 0.05, 0.55, solid ? 0.1 : 0.04, 0.95, 1.05);
            } else if (kind > 0.88) {
              on(PART.window, u, y + 1.55, 0.02, 0.75, 0.75, 0.08);
              on(PART.trim, u, y + 2.36, 0.17, 0.95, 0.06, 0.34);
            } else if (kind < 0.85) {
              on(PART.window, u, y + 0.78, 0.02, ww + 0.18, 1.5, 0.08);
              on(PART.trim, u, y + 2.36, 0.27, ww + 0.55, 0.08, 0.54);
              on(PART.trim, u, y + 0.72, 0.07, ww + 0.3, 0.06, 0.18);
              if (rnd() > 0.86) on(PART.unit, u + 0.1, y + 0.05, 0.2, 0.82, 0.56, 0.32);
            }
          }
        }
        if (!alongX) on(PART.unit, length / 2 - 0.35, 0, 0.07, 0.11, top + 0.3, 0.11);
      }
      masses.push([x, z, w / 2, d / 2, top + 0.9]);
    };

    // Our own street: flat-roofed neighbours, each behind a compound wall.
    for (let i = -13; i <= 13; i++) for (let j = -13; j <= 13; j++) {
      if (i === 0 && j === 0) continue;
      const cx = i * BLOCK, cz = 1.5 + j * BLOCK;
      const far = Math.hypot(cx, cz);
      if (far > 360) continue;
      const near = far < 118;
      const plots = rnd() > 0.4 ? 2 : 1;
      for (let k = 0; k < plots; k++) {
        if (rnd() < 0.07) continue;
        const w = plots === 2 ? 6.8 + rnd() * 1.4 : 11 + rnd() * 5;
        const d = 10 + rnd() * 6;
        // Low roofs along the line of sight to the sun, as seen from where the page opens.
        const bearing = THREE.MathUtils.radToDeg(Math.atan2(cx + 29, cz - 50));
        const sunward = Math.abs(bearing - SUN_WIDE.bearing) < 9;
        const tall = 1 + Math.floor(rnd() * (near ? 3 : 4)) + (rnd() > 0.93 ? 4 : 0);
        const floors = far < 62 ? 1 + Math.floor(rnd() * 2.3) : sunward ? Math.min(tall, far < 150 ? 2 : 3) : tall;
        const x = cx + (plots === 2 ? (k ? 5 : -5) : 0) + (rnd() - 0.5) * 0.5;
        const z = cz + (rnd() - 0.5) * 2;
        if (near) {
          house(x, z, w, d, floors);
          continue;
        }
        const seed = rnd();
        const h = floors * 3.1 + 0.9;
        put(boxes, x, 0, z, w, h, d, PART.far, seed);
        put(boxes, x, h - 0.16, z, w + 0.3, 0.16, d + 0.3, PART.trim, seed);
        if (rnd() > 0.3) put(boxes, x - w * 0.2, h, z - d * 0.2, 2.8, 2.5, 3.4, PART.wall, seed);
        if (rnd() > 0.35) put(tanks, x + w * 0.22, h, z - d * 0.26, 0.7, 1.7, 0.7);
      }
      if (near) {
        const seed = rnd();
        const home: [number, number] = [cx, cz];
        for (const s of [-1, 1]) {
          put(boxes, cx + s * 9.8, 0, cz, 0.16, 1.35, 19.6, PART.fence, seed, home);
          // A gate in each street wall.
          const gate = (rnd() - 0.5) * 9;
          const a = 9.8 + gate - 1.6, b = 9.8 - gate - 1.6;
          put(boxes, cx - 9.8 + a / 2, 0, cz + s * 9.8, a, 1.35, 0.16, PART.fence, seed, home);
          put(boxes, cx + 9.8 - b / 2, 0, cz + s * 9.8, b, 1.35, 0.16, PART.fence, seed, home);
          put(boxes, cx + gate, 0.05, cz + s * 9.8, 3.1, 1.45, 0.05, PART.rail, seed, home);
          for (const e of [-1.7, 1.7]) put(boxes, cx + gate + e, 0, cz + s * 9.8, 0.34, 1.7, 0.34, PART.fence, seed, home);
        }
        // Street lamp on the footpath, wires overhead, and whoever has parked for the evening.
        const lx = cx + LAMP[0], lz = cz + LAMP[1];
        put(boxes, lx, 0, lz, 0.13, 6.6, 0.13, PART.metal, seed);
        put(boxes, lx + 0.65, 6.5, lz, 1.4, 0.07, 0.07, PART.metal, seed, [lx, lz]);
        put(boxes, lx + 1.3, 6.4, lz, 0.55, 0.09, 0.2, PART.lamp, seed, [lx, lz]);
        for (let k = 0; k < 3; k++) if (far < 80) put(boxes, lx - 0.3 + k * 0.3, 6.05 - k * 0.12, lz + BLOCK / 2, 0.025, 0.025, BLOCK, PART.metal, seed);
        for (let k = 0; k < 2; k++) {
          if (rnd() > 0.55) continue;
          const s = rnd() > 0.5 ? 1 : -1;
          const len = 0.92 + rnd() * 0.16;
          if (k) put(cars, cx + s * 11.75, 0, cz + (rnd() - 0.5) * 15, 1, len, len, 0, rnd(), undefined, s > 0 ? 0 : Math.PI);
          else put(cars, cx + (rnd() - 0.5) * 15, 0, cz + s * 11.75, 1, len, len, 0, rnd(), undefined, (s * Math.PI) / 2);
        }
      }
      for (let k = 0; k < 4; k++) {
        const s = 2.2 + rnd() * 1.9;
        const x = cx + (rnd() > 0.5 ? 1 : -1) * (near ? 10.35 : 9.4 + rnd() * 0.8), z = cz + (rnd() - 0.5) * 21;
        const palm = rnd() > 0.82;
        const close = far < 90;
        // Further out most trees stand hidden behind houses.
        if (far > 200 && k > 1) continue;
        put(palm ? (close ? palms : farPalms) : close ? trees : far < 170 ? midTrees : farTrees, x, 0, z, s, s * (0.9 + rnd() * 0.4), s, 0, rnd(), undefined, rnd() * 6.3);
        if (near) masses.push([x, z, palm ? 0.3 : -s * 0.72, 0.3, palm ? 4 : s * 1.3]);
      }
    }
    // Beyond them the city thickens towards a centre on the skyline.
    for (let k = 0; k < 620; k++) {
      const a = rnd() * Math.PI * 2, r = 370 + rnd() * 700;
      const x = Math.sin(a) * r, z = Math.cos(a) * r, w = 14 + rnd() * 22, h = 9 + rnd() * rnd() * 34, d = 14 + rnd() * 18, turn = rnd(), seed = rnd();
      put(boxes, x, 0, z, w, h, d, PART.far, seed, undefined, turn);
      put(boxes, x, h, z, w * 0.35, 2.8, d * 0.4, PART.wall, seed, undefined, turn);
      if (k % 2) put(farTrees, Math.sin(a + 0.02) * r, 0, Math.cos(a + 0.02) * r, 7 + rnd() * 6, 6 + rnd() * 4, 7 + rnd() * 6, 0, rnd(), undefined, rnd());
    }
    for (const [bearing, spread, count] of [[172, 15, 30], [129, 10, 20], [20, 18, 26], [-80, 16, 22]]) {
      for (let k = 0; k < count; k++) {
        const off = (rnd() + rnd() - 1) * spread * 1.25;
        const a = THREE.MathUtils.degToRad(bearing + off), r = 760 + rnd() * 260;
        const x = Math.sin(a) * r, z = Math.cos(a) * r, w = 12 + rnd() * 10, h = 24 + rnd() * rnd() * 100 * Math.max(0.1, 1.05 - Math.abs(off) / spread) ** 0.5, d = 12 + rnd() * 10, turn = rnd(), seed = rnd();
        // Some towers step in towards the top; a few carry masts.
        const step = seed > 0.6 ? 0.7 + rnd() * 0.2 : 1;
        put(boxes, x, 0, z, w, h * step, d, PART.far, seed, undefined, turn);
        if (step < 1) put(boxes, x, h * step, z, w * 0.72, h * (1 - step), d * 0.72, PART.far, seed, undefined, turn);
        put(boxes, x, h, z, w * 0.3, 3.4, d * 0.3, PART.wall, seed, undefined, turn);
        if (h > 60 && seed > 0.75) put(boxes, x, h + 3, z, 0.7, 13, 0.7, PART.metal, seed, undefined, turn);
      }
    }
    // Nearest first, as seen from the opening view: walls hidden behind others then cost almost nothing.
    const reach = ({ info: [x, z] }: Item) => Math.hypot(x + 29, z - 50);
    boxes.sort((a, b) => reach(a) - reach(b));
    this.scatter(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), 0, boxes);
    this.scatter(new THREE.CylinderGeometry(0.92, 1, 1, 14).translate(0, 0.5, 0), 2, tanks);
    this.scatter(leafyTree(), 1, trees);
    this.scatter(crown(5), 1, midTrees);
    this.scatter(crown(2), 1, farTrees);
    this.scatter(palm(true), 1, palms);
    this.scatter(palm(false), 1, farPalms);
    this.scatter(car(), 4, cars);
    this.uniforms.uShade.value = bakeShade(masses);
    this.trash.push(this.uniforms.uShade.value);

    // A temple tower on the horizon places the city in the south.
    const towers: Item[] = [];
    for (const [bearing, r, s] of [[143, 430, 1], [139.6, 470, 0.72], [-150, 520, 1]]) {
      const a = THREE.MathUtils.degToRad(bearing);
      put(towers, Math.sin(a) * r, 0, Math.cos(a) * r, s, s, s, 0, rnd(), undefined, a);
    }
    this.scatter(gopuram(), 3, towers);
  }
}

/**
 * Draws the shadows of the neighbours on a plan of the streets. They never move, so three fixed pictures,
 * one per colour channel, cost far less than a shadow map wide enough for the whole view.
 */
function bakeShade(masses: Mass[]): THREE.Texture {
  const size = 1024;
  const k = size / (SHADED * 2);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const draw = (paint: () => void) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.setTransform(k, 0, 0, k, size / 2, size / 2);
    paint();
    return ctx.getImageData(0, 0, size, size).data;
  };
  const poly = (points: [number, number][]) => {
    ctx.beginPath();
    points.forEach(([x, z]) => ctx.lineTo(x, z));
    ctx.fill();
  };
  /** A footprint dragged along the ground. Trees are given a negative width and are drawn round. */
  const drag = ([x, z, w, d]: Mass, dx: number, dz: number) => {
    if (w < 0) {
      ctx.beginPath();
      ctx.arc(x + dx, z + dz, -w, 0, 7);
      ctx.fill();
      return;
    }
    const c: [number, number][] = [[x - w, z - d], [x + w, z - d], [x + w, z + d], [x - w, z + d]];
    c.forEach((a, i) => {
      const b = c[(i + 1) % 4];
      poly([a, b, [b[0] + dx, b[1] + dz], [a[0] + dx, a[1] + dz]]);
    });
    poly(c);
    poly(c.map(([a, b]) => [a + dx, b + dz]));
  };
  const closed = draw(() => {
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    for (const [x, z, w, d] of masses) {
      for (let r = 0.2; r < 3.4; r *= 1.6) {
        if (w < 0) drag([x, z, w - r * 0.3, d, 0], 0, 0);
        else ctx.fillRect(x - w - r, z - d - r, (w + r) * 2, (d + r) * 2);
      }
    }
  });
  const cast = (reach: (h: number) => number, x: number, z: number) => draw(() => {
    // Drawn a few times with slightly different reach, for an edge that softens with distance.
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    for (const t of [0.86, 0.93, 1, 1.07]) for (const m of masses) drag(m, x * reach(m[4]) * t, z * reach(m[4]) * t);
  });
  const evening = cast((h) => Math.min(h * 3.2, 24), -0.358, 0.934);
  const midday = cast((h) => h * 1.15, 0.559, -0.829);
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = closed[i];
    out[i + 1] = evening[i];
    out[i + 2] = midday[i];
    out[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(out, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Marks a whole shape through its uv: the shaders read the number to tell bark from leaf, or glass from paint. */
const plain = (g: THREE.BufferGeometry, mark: number) => {
  const out = g.index ? g.toNonIndexed() : g;
  const uv = new Float32Array(out.getAttribute('position').count * 2).fill(mark);
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
};
const BARK = -1, MASS = 2, FROND = 3;

/** Broadleaf tree of about one unit: a forked trunk carrying sprays of leaves. */
function leafyTree(): THREE.BufferGeometry {
  const rnd = seeded(31);
  const parts: THREE.BufferGeometry[] = [];
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => {
    const d = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(r1, r0, d.length(), 6).translate(0, d.length() / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z);
    parts.push(plain(g, BARK));
  };
  const fork = new THREE.Vector3(0.02, 0.52, 0);
  limb(new THREE.Vector3(), fork, 0.062, 0.042);
  for (let c = 0; c < 11; c++) {
    const a = c * 2.4, out = c ? 0.2 + rnd() * 0.3 : 0;
    const centre = new THREE.Vector3(Math.sin(a) * out, 0.84 + rnd() * 0.42 - out * 0.25, Math.cos(a) * out);
    const reach = 0.2 + rnd() * 0.12;
    if (c < 7) limb(fork, centre, 0.03, 0.01);
    for (let i = 0; i < 62; i++) {
      const dir = new THREE.Vector3(rnd() - 0.5, rnd() - 0.42, rnd() - 0.5).normalize();
      const at = centre.clone().addScaledVector(dir, reach * (0.55 + 0.5 * rnd()));
      const size = 0.1 + rnd() * 0.08;
      const g = new THREE.PlaneGeometry(size, size).rotateX(rnd() * 6.3).rotateY(rnd() * 6.3).rotateZ(rnd() * 6.3).translate(at.x, at.y, at.z).toNonIndexed();
      // Lit as part of the round crown, not as loose cards.
      const n = at.clone().sub(new THREE.Vector3(0, 0.85, 0)).normalize().lerp(dir, 0.45).normalize();
      const normal = g.getAttribute('normal');
      for (let v = 0; v < normal.count; v++) normal.setXYZ(v, n.x, n.y, n.z);
      parts.push(g);
    }
  }
  return mergeGeometries(parts);
}

/** Small car, nose along +Z, in metres. The mark is 0 for paint, 1 for glass, 2 for tyres. */
function car(): THREE.BufferGeometry {
  const side = (points: [number, number][], width: number, mark: number) => {
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: width - 0.12, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.06, bevelSegments: 2 });
    return plain(g.translate(0, 0, -(width - 0.12) / 2).rotateY(-Math.PI / 2), mark);
  };
  const parts = [
    side([[-1.9, 0.3], [1.86, 0.3], [1.92, 0.62], [1.72, 0.8], [0.85, 0.92], [-1.75, 0.96], [-1.95, 0.75]], 1.66, 0),
    side([[0.9, 0.9], [0.22, 1.36], [-1.2, 1.38], [-1.72, 0.92]], 1.44, 1),
    side([[0.2, 1.36], [0.1, 1.43], [-1.12, 1.45], [-1.24, 1.38]], 1.34, 0),
  ];
  for (const x of [-0.76, 0.76]) for (const z of [-1.2, 1.2]) parts.push(plain(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 14).rotateZ(Math.PI / 2).translate(x, 0.31, z), 2));
  return mergeGeometries(parts);
}

/** The same tree from far away: a trunk and lumpy crowns. */
function crown(lumps: number): THREE.BufferGeometry {
  const rnd = seeded(9);
  const parts = [plain(new THREE.CylinderGeometry(0.05, 0.08, 0.7, 5).translate(0, 0.35, 0), BARK)];
  for (const [x, y, z, r] of [[0, 1.12, 0, 0.5], [0.36, 0.92, 0.1, 0.38], [-0.34, 0.95, 0.14, 0.4], [0.06, 0.9, -0.36, 0.38], [-0.05, 0.86, 0.38, 0.34]].slice(0, lumps)) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.getAttribute('position');
    const seen = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join();
      let k = seen.get(key);
      if (k === undefined) seen.set(key, (k = 0.8 + rnd() * 0.36));
      p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.86 + y, p.getZ(i) * k + z);
    }
    g.computeVertexNormals();
    parts.push(plain(g, MASS));
  }
  return mergeGeometries(parts);
}

/** Coconut palm. Up close every frond is split into leaflets. */
function palm(close: boolean): THREE.BufferGeometry {
  const parts = [plain(new THREE.CylinderGeometry(0.022, 0.042, 2.3, 7).translate(0, 1.15, 0), BARK)];
  const fronds = close ? 19 : 13;
  for (let i = 0; i < fronds; i++) {
    const droop = 0.35 + (i % 4) * 0.27;
    const spine = (t: number) => [2.28 + t * 0.42 - t * t * droop, t * 0.92];
    if (!close) {
      const g = new THREE.PlaneGeometry(0.17, 1, 1, 5).translate(0, 0.5, 0);
      const p = g.getAttribute('position');
      for (let v = 0; v < p.count; v++) p.setXYZ(v, p.getX(v) * (1.15 - p.getY(v)), ...(spine(p.getY(v)) as [number, number]));
      g.computeVertexNormals();
      parts.push(plain(g.rotateY((i / fronds) * Math.PI * 2), FROND));
      continue;
    }
    const at: number[] = [];
    const n = 22;
    for (let l = 1; l <= n; l++) {
      const t = l / n;
      const [y, z] = spine(t);
      const [y0, z0] = spine(t - 0.028);
      const long = 0.2 * Math.sin(Math.PI * (0.12 + t * 0.8)) + 0.03;
      for (const s of [-1, 1]) at.push(0, y0, z0, 0, y, z, s * long, y - long * 0.55, z + long * 0.55);
      // The rib they hang from.
      at.push(-0.006, y0, z0, 0.006, y0, z0, 0, y + 0.004, z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.computeVertexNormals();
    parts.push(plain(g.rotateY((i / fronds) * Math.PI * 2 + (i % 3) * 0.12), FROND));
  }
  return mergeGeometries(parts);
}

function gopuram(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [plain(new THREE.BoxGeometry(24, 9, 16).translate(0, 4.5, 0), 0)];
  const tiers = 9;
  for (let i = 0; i < tiers; i++) {
    const k = 1 - (i / tiers) * 0.6;
    const y = 9 + i * 4;
    parts.push(plain(new THREE.BoxGeometry(22 * k, 3.1, 14 * k).translate(0, y + 1.55, 0), 0));
    parts.push(plain(new THREE.BoxGeometry(23.2 * k, 0.9, 15.2 * k).translate(0, y + 3.5, 0), 0));
  }
  parts.push(plain(new THREE.CylinderGeometry(2.7, 2.7, 9.6, 14).rotateZ(Math.PI / 2).translate(0, 47, 0), 0));
  for (let i = 0; i < 7; i++) parts.push(plain(new THREE.ConeGeometry(0.35, 1.8, 6).translate(-3.9 + i * 1.3, 50.4, 0), 0));
  return mergeGeometries(parts);
}
