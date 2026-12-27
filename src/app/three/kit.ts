import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { MatKey } from './materials';

export type Rect = [u0: number, u1: number, v0: number, v1: number];

interface Place {
  rx?: number;
  ry?: number;
  rz?: number;
  /** Slides the texture so neighbouring boards never repeat. */
  uv?: [number, number];
  /** Turns the texture a quarter, for grain that runs upright. */
  turn?: boolean;
}

/** Real-world UVs (1 unit = 1 metre) projected from whichever side each triangle faces. */
function worldUV(g: THREE.BufferGeometry, off: [number, number], turn: boolean) {
  const p = g.getAttribute('position');
  const uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    n.copy(b).sub(a).cross(c.clone().sub(a));
    const x = Math.abs(n.x), y = Math.abs(n.y), z = Math.abs(n.z);
    [a, b, c].forEach((v, k) => {
      let s: number, t: number;
      if (y >= x && y >= z) [s, t] = [v.x, v.z];
      else if (x > z) [s, t] = [v.z, v.y];
      else [s, t] = [v.x, v.y];
      if (turn) [s, t] = [t, s];
      uv[(i + k) * 2] = s + off[0];
      uv[(i + k) * 2 + 1] = t + off[1];
    });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Collects primitives for one physical piece and merges them into one mesh per material. */
export class Model {
  private bins = new Map<MatKey, THREE.BufferGeometry[]>();

  add(mat: MatKey, geometry: THREE.BufferGeometry, x = 0, y = 0, z = 0, place: Place = {}): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    g.clearGroups();
    worldUV(g, place.uv ?? [0, 0], place.turn ?? false);
    if (place.rx) g.rotateX(place.rx);
    if (place.rz) g.rotateZ(place.rz);
    if (place.ry) g.rotateY(place.ry);
    g.translate(x, y, z);
    const bin = this.bins.get(mat);
    if (bin) bin.push(g);
    else this.bins.set(mat, [g]);
    return this;
  }

  /** Box given by its min and max corners, with softly eased edges. */
  span(mat: MatKey, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ease = 0.008, place?: Place): this {
    return this.add(mat, box(x1 - x0, y1 - y0, z1 - z0, ease), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, place);
  }

  /** Straight round bar between two points. */
  bar(mat: MatKey, from: [number, number, number], to: [number, number, number], radius: number, sides = 8): this {
    const a = new THREE.Vector3(...from);
    const d = new THREE.Vector3(...to).sub(a);
    const g = new THREE.CylinderGeometry(radius, radius, d.length(), sides);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    a.addScaledVector(d, 0.5);
    return this.add(mat, g, a.x, a.y, a.z);
  }

  /** Flat sheet in the wall plane with openings cut through it. */
  sheet(mat: MatKey, outline: Rect, holes: Rect[], depth: number, z = 0): this {
    return this.add(mat, extrude(rectShape(outline, holes), depth), 0, 0, z);
  }

  build(): Map<MatKey, THREE.BufferGeometry> {
    const out = new Map<MatKey, THREE.BufferGeometry>();
    for (const [key, list] of this.bins) {
      const merged = mergeGeometries(list);
      if (!merged) throw new Error(`Could not merge geometry for ${key}`);
      list.forEach((g) => g.dispose());
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      out.set(key, merged);
    }
    return out;
  }
}

export function box(w: number, h: number, d: number, ease = 0): THREE.BufferGeometry {
  const r = Math.min(ease, w * 0.45, h * 0.45, d * 0.45);
  return r > 0 ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d);
}

export function rectShape([u0, u1, v0, v1]: Rect, holes: Rect[] = []): THREE.Shape {
  const s = new THREE.Shape([[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const [a, b, c, d] of holes) {
    s.holes.push(new THREE.Path([[a, c], [a, d], [b, d], [b, c]].map(([x, y]) => new THREE.Vector2(x, y))));
  }
  return s;
}

export function extrude(shape: THREE.Shape, depth: number, bevel = 0): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 18,
  });
}

/** Keeps the part of a convex polygon where ax + by <= c. */
export function clip(poly: THREE.Vector2[], a: number, b: number, c: number): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const dp = a * p.x + b * p.y - c;
    const dq = a * q.x + b * q.y - c;
    if (dp <= 0) out.push(p.clone());
    if (dp * dq < 0) out.push(p.clone().lerp(q, dp / (dp - dq)));
  });
  return out;
}
