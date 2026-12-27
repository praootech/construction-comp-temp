import * as THREE from 'three';

/** Deterministic random so the building looks identical on every load. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise, several octaves, in the range 0..1. */
function fbm(size: number, cellsX: number, cellsY: number, octaves: number, seed: number) {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const cx = cellsX << o;
    const cy = cellsY << o;
    const rnd = seeded(seed + o * 101);
    const grid = Float32Array.from({ length: cx * cy }, rnd);
    // Every row crosses the same columns, so work those out once.
    const left = new Uint16Array(size), right = new Uint16Array(size), blend = new Float64Array(size);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cx;
      const x0 = Math.floor(gx);
      const tx = gx - x0;
      left[x] = x0 % cx;
      right[x] = (x0 + 1) % cx;
      blend[x] = tx * tx * (3 - 2 * tx);
    }
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * cy;
      const y0 = Math.floor(gy);
      const ty = gy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % cy) * cx;
      const r1 = ((y0 + 1) % cy) * cx;
      for (let x = 0; x < size; x++) {
        const sx = blend[x];
        const a = left[x];
        const b = right[x];
        const top = grid[r0 + a] + (grid[r0 + b] - grid[r0 + a]) * sx;
        const bottom = grid[r1 + a] + (grid[r1 + b] - grid[r1 + a]) * sx;
        out[y * size + x] += (top + (bottom - top) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

export interface Surface {
  map: THREE.Texture;
  normalMap: THREE.Texture;
}

type Pixel = (x: number, y: number, i: number) => [r: number, g: number, b: number, height: number];

/** Paints a colour map and derives the matching normal map from its height channel. */
function paint(size: number, metres: [number, number], bump: number, pixel: Pixel): Surface {
  const colour = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const [r, g, b, h] = pixel(x, y, i);
      colour[i * 4] = Math.max(0, Math.min(255, r));
      colour[i * 4 + 1] = Math.max(0, Math.min(255, g));
      colour[i * 4 + 2] = Math.max(0, Math.min(255, b));
      colour[i * 4 + 3] = 255;
      height[i] = h;
    }
  }
  const normal = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const up = ((y + 1) % size) * size;
    const down = ((y + size - 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const nx = (height[y * size + ((x + size - 1) % size)] - height[y * size + ((x + 1) % size)]) * bump;
      const ny = (height[down + x] - height[up + x]) * bump;
      const k = 1 / Math.hypot(nx, ny, 1);
      normal[i * 4] = (nx * k * 0.5 + 0.5) * 255;
      normal[i * 4 + 1] = (ny * k * 0.5 + 0.5) * 255;
      normal[i * 4 + 2] = (k * 0.5 + 0.5) * 255;
      normal[i * 4 + 3] = 255;
    }
  }
  const make = (data: Uint8Array<ArrayBuffer>, srgb: boolean) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.repeat.set(1 / metres[0], 1 / metres[1]);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: make(colour, true), normalMap: make(normal, false) };
}

/** Distance in pixels to the nearest edge of a repeating cell. */
const edge = (p: number, cell: number) => Math.min(p % cell, cell - (p % cell));

/** Running-bond masonry; used for red brick and, with other numbers, AAC block. */
function masonry(
  metres: [number, number], cols: number, rows: number, joint: number,
  brick: (tone: number, n: number) => [number, number, number], mortar: [number, number, number], bump: number, seed: number,
): Surface {
  const size = 512;
  const noise = fbm(size, 16, 16, 4, seed);
  const rnd = seeded(seed);
  const tones = Float32Array.from({ length: cols * rows }, rnd);
  const bw = size / cols;
  const bh = size / rows;
  const jx = (joint / metres[0]) * size;
  const jy = (joint / metres[1]) * size;
  return paint(size, metres, bump, (x, y, i) => {
    const row = Math.floor(y / bh);
    const sx = (x + (row % 2) * bw * 0.5) % size;
    const col = Math.floor(sx / bw) % cols;
    const n = noise[i];
    const wobble = (n - 0.5) * 2;
    const d = Math.min((edge(sx, bw) - jx / 2) / 2.5, (edge(y, bh) - jy / 2) / 2.5) + wobble * 0.6;
    const t = Math.max(0, Math.min(1, d));
    const c = brick(tones[row * cols + col], n);
    const m = 0.86 + n * 0.28;
    return [
      mortar[0] * m * (1 - t) + c[0] * t, mortar[1] * m * (1 - t) + c[1] * t, mortar[2] * m * (1 - t) + c[2] * t,
      t * 1.2 + n * 0.55,
    ];
  });
}

export function brickSurface(): Surface {
  // 230 x 75 mm brick with a 10 mm joint.
  return masonry([0.96, 0.68], 4, 8, 0.011,
    (t, n) => { const k = 0.72 + t * 0.34 + (n - 0.5) * 0.4; return [164 * k, 86 * k + t * 8, 66 * k + t * 10]; },
    [176, 168, 156], 2.4, 11);
}

export function blockSurface(): Surface {
  return masonry([1.2, 0.8], 2, 4, 0.006,
    (t, n) => { const k = 0.93 + t * 0.07 + (n - 0.5) * 0.12; return [214 * k, 215 * k, 210 * k]; },
    [165, 164, 160], 1.4, 23);
}

export function concreteSurface(): Surface {
  const size = 512;
  const broad = fbm(size, 3, 3, 4, 31);
  const fine = fbm(size, 48, 48, 3, 32);
  const rnd = seeded(33);
  const pits = new Float32Array(size * size);
  for (let k = 0; k < 170; k++) {
    const px = Math.floor(rnd() * size);
    const py = Math.floor(rnd() * size);
    const r = 1 + rnd() * 2.2;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const f = 1 - Math.hypot(dx, dy) / r;
      if (f > 0) pits[((py + dy + size) % size) * size + ((px + dx + size) % size)] = f;
    }
  }
  return paint(size, [1.2, 1.2], 1.6, (_x, y, i) => {
    // Shuttering boards leave a faint line every 300 mm.
    const board = Math.max(0, 1 - edge(y, size / 4) / 1.6);
    const k = 0.91 + broad[i] * 0.17 + (fine[i] - 0.5) * 0.1 - pits[i] * 0.3 - board * 0.03;
    return [164 * k, 163 * k, 158 * k, fine[i] * 0.4 - pits[i] * 1.5 + board * 0.3];
  });
}

export function plasterSurface(rough: boolean): Surface {
  const size = 256;
  const fine = fbm(size, rough ? 34 : 60, rough ? 34 : 60, 3, rough ? 41 : 42);
  const broad = fbm(size, 3, 3, 3, 43);
  return paint(size, [0.9, 0.9], rough ? 4.2 : 0.6, (_x, _y, i) => {
    const k = (rough ? 218 : 244) + (broad[i] - 0.5) * 3 + (fine[i] - 0.5) * (rough ? 54 : 6);
    return [k, k, k, fine[i]];
  });
}

/** Wood grain running along U. */
export function woodSurface(): Surface {
  const size = 512;
  const long = fbm(size, 2, 28, 4, 51);
  const pores = fbm(size, 6, 128, 2, 52);
  const warp = fbm(size, 2, 4, 3, 53);
  return paint(size, [1.4, 0.7], 0.9, (_x, y, i) => {
    const ring = Math.sin((y / size) * Math.PI * 18 + warp[i] * 15) * 0.5 + 0.5;
    const k = 0.66 + long[i] * 0.42 + ring * 0.15 - (pores[i] > 0.66 ? 0.13 : 0);
    return [146 * k, 94 * k, 66 * k, long[i] * 0.8 + pores[i] * 0.7];
  });
}

/** Square or rectangular tiles with a fine joint. */
export function tileSurface(
  metres: [number, number], nx: number, ny: number, base: [number, number, number], variation: number, joint: number, seed: number,
): Surface {
  const size = 512;
  const veins = fbm(size, 4, 4, 5, seed);
  const fine = fbm(size, 40, 40, 2, seed + 1);
  const rnd = seeded(seed);
  const tones = Float32Array.from({ length: nx * ny }, rnd);
  return paint(size, metres, 1.5, (x, y, i) => {
    const cx = size / nx;
    const cy = size / ny;
    const tone = tones[(Math.floor(y / cy) % ny) * nx + (Math.floor(x / cx) % nx)];
    const d = Math.min(1, Math.max(0, (Math.min(edge(x, cx), edge(y, cy)) - joint) / 1.5));
    const k = (1 + (tone - 0.5) * variation + (veins[i] - 0.5) * variation * 1.6 + (fine[i] - 0.5) * variation * 0.7) * (0.6 + d * 0.4);
    return [base[0] * k, base[1] * k, base[2] * k, d * 1.6 + fine[i] * variation * 2];
  });
}

export function graniteSurface(): Surface {
  const size = 256;
  const a = fbm(size, 70, 70, 2, 71);
  const b = fbm(size, 40, 40, 2, 72);
  return paint(size, [0.5, 0.5], 0.1, (_x, _y, i) => {
    const k = 30 + (a[i] > 0.68 ? 70 : 0) + (b[i] > 0.66 ? 30 : 0) + a[i] * 14;
    return [k, k, k * 1.04, a[i]];
  });
}

export function soilSurface(seed: number, stones: number): Surface {
  const size = 256;
  const a = fbm(size, 5, 5, 5, seed);
  const b = fbm(size, 22, 22, 3, seed + 1);
  return paint(size, [2.6, 2.6], 2.4, (_x, _y, i) => {
    const stone = b[i] > 1 - stones ? 1 : 0;
    const k = 196 + a[i] * 40 + (b[i] - 0.5) * 26 + stone * 14;
    return [k, k, k, a[i] + b[i] * 0.8 + stone * 0.35];
  });
}
