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
  float nearSun(vec2 d) { float a = acos(clamp(dot(normalize(d), uSun), -1.0, 1.0)); return exp(-a * a * 5.0); }
  vec3 horizon(vec2 d) {
    vec3 day = mix(vec3(0.78, 0.47, 0.40), vec3(1.0, 0.69, 0.32), nearSun(d));
    vec3 night = mix(vec3(0.13, 0.13, 0.18), vec3(0.50, 0.25, 0.16), nearSun(d));
    return mix(day, night, uNight);
  }
  void dissolve() {
    if (uShow < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= uShow) discard;
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  varying vec3 vDir;
  uniform float uSunHeight;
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
    day += vec3(1.0, 0.34, 0.08) * (exp(-r * 26.0) * 0.62 + exp(-r * 8.0) * 0.2);
    // Golden at the top, deeper orange towards the horizon.
    vec3 disc = mix(vec3(1.0, 0.70, 0.24), vec3(1.0, 0.86, 0.46), smoothstep(-0.02, 0.02, d.y - uSunHeight));
    day = mix(day, disc, smoothstep(0.0215, 0.0195, r) * (1.0 - cover * 0.3));

    vec3 c = mix(day, night, uNight);
    c += (hash(gl_FragCoord.xy) - 0.5) / 160.0;
    gl_FragColor = vec4(c, uShow);
  }
`;

/** Things standing around us shrink away as they come between the camera and the building. */
const CITY_VERTEX = /* glsl */ `
  uniform vec2 uView;
  varying vec3 vWorld;
  varying vec3 vNormal2;
  varying vec3 vLocal;
  varying float vSeed;
  void main() {
    vec3 centre = instanceMatrix[3].xyz;
    vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    float keep = 1.0 - smoothstep(-2.0, 16.0, dot(uView, centre.xz));
    vec3 w = (instanceMatrix * vec4(position, 1.0)).xyz;
    w = mix(vec3(centre.x, 0.0, centre.z), w, keep);
    vWorld = w;
    vLocal = position * size;
    vNormal2 = normalize(mat3(instanceMatrix) * (normal / (size * size)));
    vSeed = fract(sin(dot(centre.xz, vec2(12.9898, 78.233))) * 43758.5453);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }
`;

const CITY_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal2;
  varying vec3 vLocal;
  varying float vSeed;
  uniform vec2 uView;
  uniform int uKind; // 0 building, 1 foliage, 2 water tank, 3 temple tower
  ${SHARED}
  void main() {
    dissolve();
    vec3 n = normalize(vNormal2);
    float side = dot(n, normalize(vec3(uSun.x, 0.25, uSun.y))) * 0.5 + 0.5;
    vec3 base;
    float lampLight = 0.0;
    if (uKind == 0) {
      vec3 paint = vSeed < 0.3 ? vec3(0.80, 0.72, 0.62) : vSeed < 0.5 ? vec3(0.76, 0.66, 0.57) : vSeed < 0.68 ? vec3(0.68, 0.68, 0.67) : vSeed < 0.84 ? vec3(0.78, 0.69, 0.52) : vec3(0.72, 0.58, 0.50);
      base = paint * (0.9 + 0.16 * fbm(vLocal.xy * 0.7 + vLocal.z * 0.5));
      if (abs(n.y) < 0.5) {
        float u = abs(n.x) > abs(n.z) ? vLocal.z : vLocal.x;
        vec2 cell = vec2(u / 2.6 + 50.0, vLocal.y / 3.1);
        vec2 f = fract(cell);
        float window = step(0.24, f.x) * step(f.x, 0.74) * step(0.32, f.y) * step(f.y, 0.78);
        float slab = step(f.y, 0.07);
        // Pale surround, mullion and a sunshade over each opening.
        float around = step(0.21, f.x) * step(f.x, 0.77) * step(0.28, f.y) * step(f.y, 0.81) - window;
        float shadeOver = step(0.17, f.x) * step(f.x, 0.81) * step(0.83, f.y) * step(f.y, 0.88);
        float bar = window * step(abs(f.x - 0.49), 0.016);
        float on = step(0.66 - uNight * 0.16, hash(floor(cell) + floor(vSeed * 90.0)));
        base = mix(base, base * 0.72, slab);
        base = mix(base, vec3(0.20, 0.20, 0.24), window);
        base = mix(base, paint * 1.12, max(around, bar));
        base = mix(base, paint * 0.55, shadeOver);
        lampLight = window * on * (1.0 - bar) * (0.62 + 0.38 * f.y);
      } else base *= 0.86;
    } else if (uKind == 1) {
      base = mix(vec3(0.22, 0.28, 0.13), vec3(0.36, 0.40, 0.17), vSeed) * (0.72 + 0.5 * noise(vLocal.xy * 3.0 + vLocal.z * 2.0));
    } else if (uKind == 2) base = vec3(0.12, 0.12, 0.14);
    else base = mix(vec3(0.66, 0.46, 0.36), vec3(0.82, 0.62, 0.42), noise(vLocal.xy * 0.9)) * (0.8 + 0.3 * step(0.5, fract(vLocal.y * 0.36)));

    vec3 light = mix(vec3(0.40, 0.35, 0.43), vec3(1.05, 0.70, 0.46), side * side) + max(n.y, 0.0) * vec3(0.12, 0.11, 0.14);
    light = mix(light, vec3(0.15, 0.15, 0.21) + side * vec3(0.10, 0.06, 0.05), uNight);
    vec3 c = base * light;
    c = mix(c, vec3(1.0, 0.72, 0.36), lampLight * 0.86);
    vec3 ray = vWorld - cameraPosition;
    float haze = 1.0 - exp(-max(length(ray) - 48.0, 0.0) / 330.0);
    c = mix(c, horizon(ray.xz) * mix(0.9, 1.0, haze), haze * 0.92);
    gl_FragColor = vec4(c, 1.0);
  }
`;

const GROUND_FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  ${SHARED}
  float line(float d, float w) { float a = fwidth(d); return 1.0 - smoothstep(w - a, w + a, d); }
  void main() {
    dissolve();
    vec2 p = vWorld.xz;
    vec2 g = vec2(p.x + ${(BLOCK / 2).toFixed(1)}, p.y - 15.0);
    vec2 toKerb = abs(mod(g + ${(BLOCK / 2).toFixed(1)}, ${BLOCK.toFixed(1)}) - ${(BLOCK / 2).toFixed(1)});
    float n = fbm(p * 0.35), fine = noise(p * 7.0);
    vec3 c = mix(vec3(0.33, 0.27, 0.20), vec3(0.27, 0.29, 0.15), smoothstep(0.38, 0.6, n)) * (0.86 + fine * 0.26);
    float d = min(toKerb.x, toKerb.y);
    c = mix(c, vec3(0.44, 0.40, 0.38) * (0.9 + fine * 0.12), line(d, 3.5));
    c = mix(c, vec3(0.25, 0.23, 0.25) * (0.9 + fine * 0.14), line(d, 2.7));
    float along = toKerb.x < toKerb.y ? p.y : p.x;
    float crossing = step(3.6, max(toKerb.x, toKerb.y));
    c = mix(c, vec3(0.72, 0.64, 0.54), line(d, 0.07) * step(0.5, fract(along / 3.0)) * crossing);
    vec3 light = mix(vec3(1.0, 0.86, 0.78), vec3(0.34, 0.33, 0.44), uNight);
    c *= light;
    // Spill of warm light from the parking floor.
    vec2 b = max(abs(p) - vec2(5.0, 6.5), 0.0);
    c += vec3(0.42, 0.24, 0.09) * exp(-dot(b, b) * 0.05) * mix(0.35, 1.0, uNight);
    vec3 ray = vWorld - cameraPosition;
    float haze = 1.0 - exp(-max(length(ray) - 60.0, 0.0) / 420.0);
    gl_FragColor = vec4(mix(c, horizon(ray.xz), haze), 1.0);
  }
`;

/** Sunset, streets, neighbours and skyline. Everything is generated; there are no image files. */
export class Surroundings {
  readonly root = new THREE.Group();
  private readonly uniforms = {
    uShow: { value: 0 },
    uNight: { value: 0 },
    uSun: { value: new THREE.Vector2(0, -1) },
    uSunHeight: { value: SUN_WIDE.height },
    uView: { value: new THREE.Vector2(0, 1) },
  };
  private readonly sky: THREE.Mesh;
  private readonly shade: THREE.ShadowMaterial;
  private readonly trash: { dispose(): void }[] = [];

  constructor() {
    const sky = new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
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
    const shadow = new THREE.Mesh(plane, this.shade);
    floor.position.y = shadow.position.y = -0.03;
    shadow.receiveShadow = true;
    this.root.add(this.sky, floor, shadow);
    this.trash.push(sky, this.sky.geometry, plane, ground, this.shade);

    this.populate();
  }

  update(camera: THREE.PerspectiveCamera, show: number, night: number) {
    this.root.visible = show > 0.002;
    if (!this.root.visible) return;
    this.uniforms.uShow.value = show;
    this.uniforms.uNight.value = night;
    const sun = camera.aspect < 1 ? SUN_TALL : SUN_WIDE;
    // On tall screens, step aside by a third of the screen width, into the gap beside the water tanks.
    const aside = camera.aspect < 1 ? Math.atan(0.66 * camera.aspect * Math.tan(THREE.MathUtils.degToRad(12.5))) : 0;
    const bearing = THREE.MathUtils.degToRad(sun.bearing) + aside;
    this.uniforms.uSun.value.set(Math.sin(bearing), Math.cos(bearing));
    this.uniforms.uSunHeight.value = sun.height;
    this.uniforms.uView.value.set(camera.position.x, camera.position.z).normalize();
    this.shade.opacity = 0.42 * show * (1 - night * 0.6);
    this.sky.position.copy(camera.position);
  }

  dispose() {
    this.trash.forEach((t) => t.dispose());
  }

  private scatter(geometry: THREE.BufferGeometry, kind: number, list: THREE.Matrix4[]) {
    const material = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uKind: { value: kind } }, vertexShader: CITY_VERTEX, fragmentShader: CITY_FRAGMENT,
      side: kind === 1 ? THREE.DoubleSide : THREE.FrontSide,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.frustumCulled = false;
    this.root.add(mesh);
    this.trash.push(geometry, material, mesh);
  }

  private populate() {
    const rnd = seeded(77);
    const blocks: THREE.Matrix4[] = [];
    const tanks: THREE.Matrix4[] = [];
    const trees: THREE.Matrix4[] = [];
    const palms: THREE.Matrix4[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const put = (list: THREE.Matrix4[], x: number, y: number, z: number, w: number, h: number, d: number, turn = 0) =>
      list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, turn), new THREE.Vector3(w, h, d)));

    // Flat-roofed neighbours, each with a stair head and a water tank, as on any Indian street.
    for (let i = -13; i <= 13; i++) for (let j = -13; j <= 13; j++) {
      if (i === 0 && j === 0) continue;
      const cx = i * BLOCK, cz = 1.5 + j * BLOCK;
      const far = Math.hypot(cx, cz);
      if (far > 360) continue;
      const plots = rnd() > 0.45 ? 2 : 1;
      for (let k = 0; k < plots; k++) {
        if (rnd() < 0.1) continue;
        const w = plots === 2 ? 7 + rnd() * 1.6 : 11 + rnd() * 5;
        const d = 10 + rnd() * 6;
        const floors = far < 62 ? 1 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 4) + (rnd() > 0.93 ? 4 : 0);
        const h = floors * 3.1 + 0.9;
        const x = cx + (plots === 2 ? (k ? 5 : -5) : 0) + (rnd() - 0.5);
        const z = cz + (rnd() - 0.5) * 2;
        put(blocks, x, 0, z, w, h, d);
        if (rnd() > 0.3) put(blocks, x - w * 0.2, h - 0.9, z - d * 0.2, 2.8, 3.1, 3.4);
        if (rnd() > 0.35) put(tanks, x + w * 0.22, h - 0.4, z - d * 0.26, 0.9, 1.7, 0.9);
      }
      for (let k = 0; k < 4; k++) {
        const s = 2.0 + rnd() * 2.1;
        put(rnd() > 0.8 ? palms : trees, cx + (rnd() > 0.5 ? 1 : -1) * (9.4 + rnd() * 0.8), 0, cz + (rnd() - 0.5) * 21, s, s * (0.9 + rnd() * 0.4), s, rnd() * 6.3);
      }
    }
    // Beyond them the city thickens towards a centre on the skyline.
    for (let k = 0; k < 620; k++) {
      const a = rnd() * Math.PI * 2, r = 370 + rnd() * 700;
      put(blocks, Math.sin(a) * r, 0, Math.cos(a) * r, 14 + rnd() * 26, 9 + rnd() * rnd() * 34, 14 + rnd() * 22, rnd());
      if (k % 2) put(trees, Math.sin(a + 0.02) * r, 0, Math.cos(a + 0.02) * r, 7 + rnd() * 6, 6 + rnd() * 4, 7 + rnd() * 6, rnd());
    }
    for (const [bearing, spread, count] of [[172, 15, 30], [129, 10, 20], [20, 18, 26], [-80, 16, 22]]) {
      for (let k = 0; k < count; k++) {
        const off = (rnd() + rnd() - 1) * spread;
        const a = THREE.MathUtils.degToRad(bearing + off), r = 760 + rnd() * 260;
        put(blocks, Math.sin(a) * r, 0, Math.cos(a) * r, 11 + rnd() * 10, 24 + rnd() * rnd() * 95 * (1 - Math.abs(off) / spread), 11 + rnd() * 10, rnd());
      }
    }
    this.scatter(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), 0, blocks);
    this.scatter(new THREE.CylinderGeometry(0.92, 1, 1, 14).translate(0, 0.5, 0), 2, tanks);
    this.scatter(crown(), 1, trees);
    this.scatter(palm(), 1, palms);

    // A temple tower on the horizon places the city in the south.
    const towers: THREE.Matrix4[] = [];
    for (const [bearing, r, s] of [[143, 430, 1], [139.6, 470, 0.72], [-150, 520, 1]]) {
      const a = THREE.MathUtils.degToRad(bearing);
      put(towers, Math.sin(a) * r, 0, Math.cos(a) * r, s, s, s, a);
    }
    this.scatter(gopuram(), 3, towers);
  }
}

const plain = (g: THREE.BufferGeometry) => {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute('uv');
  return out;
};

/** Rounded tree of about one unit, built from a trunk and lumpy crowns. */
function crown(): THREE.BufferGeometry {
  const rnd = seeded(9);
  const parts = [plain(new THREE.CylinderGeometry(0.05, 0.08, 0.7, 5).translate(0, 0.35, 0))];
  for (const [x, y, z, r] of [[0, 1.12, 0, 0.5], [0.36, 0.92, 0.1, 0.38], [-0.34, 0.95, 0.14, 0.4], [0.06, 0.9, -0.36, 0.38], [-0.05, 0.86, 0.38, 0.34]]) {
    const g = new THREE.IcosahedronGeometry(r, 2);
    const p = g.getAttribute('position');
    const seen = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join();
      let k = seen.get(key);
      if (k === undefined) seen.set(key, (k = 0.8 + rnd() * 0.36));
      p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.86 + y, p.getZ(i) * k + z);
    }
    g.computeVertexNormals();
    parts.push(plain(g));
  }
  return mergeGeometries(parts);
}

function palm(): THREE.BufferGeometry {
  const parts = [plain(new THREE.CylinderGeometry(0.03, 0.05, 2.3, 6).translate(0, 1.15, 0))];
  for (let i = 0; i < 13; i++) {
    // Each frond is a narrow strip that rises, then hangs.
    const g = new THREE.PlaneGeometry(0.17, 1, 1, 5).translate(0, 0.5, 0);
    const p = g.getAttribute('position');
    const droop = 0.5 + (i % 3) * 0.3;
    for (let v = 0; v < p.count; v++) {
      const t = p.getY(v);
      p.setXYZ(v, p.getX(v) * (1.15 - t), 2.28 + t * 0.4 - t * t * droop, t * 0.95);
    }
    g.computeVertexNormals();
    parts.push(plain(g.rotateY((i / 13) * Math.PI * 2)));
  }
  return mergeGeometries(parts);
}

function gopuram(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [plain(new THREE.BoxGeometry(24, 9, 16).translate(0, 4.5, 0))];
  const tiers = 9;
  for (let i = 0; i < tiers; i++) {
    const k = 1 - (i / tiers) * 0.6;
    const y = 9 + i * 4;
    parts.push(plain(new THREE.BoxGeometry(22 * k, 3.1, 14 * k).translate(0, y + 1.55, 0)));
    parts.push(plain(new THREE.BoxGeometry(23.2 * k, 0.9, 15.2 * k).translate(0, y + 3.5, 0)));
  }
  parts.push(plain(new THREE.CylinderGeometry(2.7, 2.7, 9.6, 14).rotateZ(Math.PI / 2).translate(0, 47, 0)));
  for (let i = 0; i < 7; i++) parts.push(plain(new THREE.ConeGeometry(0.35, 1.8, 6).translate(-3.9 + i * 1.3, 50.4, 0)));
  return mergeGeometries(parts);
}
