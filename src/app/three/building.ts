import * as THREE from 'three';
import type { PartId } from '../content/parts';
import type { MaterialSet, MatKey } from './materials';
import { Model, box, clip, extrude, rectShape, type Rect } from './kit';
import { seeded } from './textures';

/*
 * Units are metres. X runs along the street front, Y is up, +Z faces the street.
 * Everything below is laid out the way it would be on site: grid first, then levels.
 */
const HALF_X = 4.95;
const HALF_Z = 5.95;
const GRID_X = [-4.835, -2.5, 1.3, 4.835];
const GRID_Z = [5.725, 0, -5.725];
/** Finished level of ground, floors 1-3 and terrace. */
export const LEVEL = [0.06, 3.1, 6.1, 9.1, 12.1];
const FLOOR = 3;
const SLAB = 0.15;
const BEAM = 0.45;
const BEAM_BOTTOM = FLOOR - BEAM;

export const LEVEL_NAME = ['Ground', 'Level 1', 'Level 2', 'Level 3', 'Terrace'];

export interface Piece {
  part: PartId;
  level: number;
  object: THREE.Group;
  home: THREE.Vector3;
  /** Where the piece travels when the building is taken apart. */
  apart: THREE.Vector3;
  /** Construction stage 1-5 (0 is always there) and position in that stage, 0-1. */
  stage: number;
  order: number;
  index: number;
  count: number;
}

export interface Building {
  root: THREE.Group;
  pieces: Piece[];
  dispose(): void;
}

type V3 = [number, number, number];
type Side = 'front' | 'right' | 'back' | 'left';

/** Vertical gap between storeys when apart. */
const GAP = 3.1;
const lift = (level: number) => 1.5 + level * GAP;

export function createBuilding(mats: MaterialSet): Building {
  const root = new THREE.Group();
  const pieces: Piece[] = [];
  const cache = new Map<string, Map<MatKey, THREE.BufferGeometry>>();

  function place(
    part: PartId, key: string, make: (m: Model) => void, at: V3, apart: V3,
    o: { stage: number; order: number; level: number; ry?: number },
  ) {
    let geos = cache.get(key);
    if (!geos) {
      const m = new Model();
      make(m);
      cache.set(key, (geos = m.build()));
    }
    const object = new THREE.Group();
    const piece: Piece = {
      part, level: o.level, object, home: new THREE.Vector3(...at), apart: new THREE.Vector3(...apart),
      stage: o.stage, order: o.order, index: 0, count: 0,
    };
    for (const [mat, g] of geos) {
      const mesh = new THREE.Mesh(g, mats.get(mat));
      mesh.castShadow = mat !== 'glass' && mat !== 'lamp';
      mesh.receiveShadow = mat !== 'glass';
      mesh.userData['piece'] = piece;
      object.add(mesh);
    }
    object.position.copy(piece.home);
    object.rotation.y = o.ry ?? 0;
    pieces.push(piece);
    root.add(object);
  }

  /** Puts a wall-plane piece on one side of the building. Local +Z points outwards. */
  const onSide = (side: Side, level: number, out: number, up = 0): { at: V3; ry: number; apart: V3 } => {
    const y = LEVEL[level];
    const a = level === 4 ? lift(4) - 0.3 : lift(level);
    switch (side) {
      case 'front': return { at: [0, y, HALF_Z], ry: 0, apart: [0, a + up, out] };
      case 'right': return { at: [HALF_X, y, 0], ry: Math.PI / 2, apart: [out, a + up, 0] };
      case 'back': return { at: [0, y, -HALF_Z], ry: Math.PI, apart: [0, a + up, -out] };
      case 'left': return { at: [-HALF_X, y, 0], ry: -Math.PI / 2, apart: [-out, a + up, 0] };
    }
  };

  // ---------------------------------------------------------------- Ground

  place('ground', 'ground', (m) => {
    const pit: Rect = [-5.4, 5.4, -6.4, 6.4];
    const layer = (mat: MatKey, top: number, bottom: number) => {
      const g = extrude(rectShape([-7.2, 7.2, -10.6, 7.2], [pit]), top - bottom);
      m.add(mat, g.rotateX(-Math.PI / 2), 0, bottom, 0);
    };
    layer('topsoil', 0, -0.32);
    layer('redsoil', -0.32, -1.05);
    layer('murram', -1.05, -1.6);
    m.span('murram', -7.2, 7.2, -1.95, -1.6, -7.2, 10.6, 0);
  }, [0, 0, 0], [0, -2.4, 0], { stage: 0, order: 0, level: 0 });

  const footing = (m: Model) => {
    m.span('concrete', -0.82, 0.82, -1.6, -1.53, -0.92, 0.92, 0.006);
    m.span('concrete', -0.72, 0.72, -1.53, -1.25, -0.82, 0.82, 0.012);
    // Sloped top: a four-sided frustum squashed to the column's proportions.
    const slope = new THREE.CylinderGeometry(0.27, 0.95, 0.3, 4, 1).rotateY(Math.PI / 4);
    const p = slope.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const top = p.getY(i) > 0;
      p.setX(i, Math.sign(p.getX(i)) * (Math.abs(p.getX(i)) < 1e-4 ? 0 : top ? 0.17 : 0.7));
      p.setZ(i, Math.sign(p.getZ(i)) * (Math.abs(p.getZ(i)) < 1e-4 ? 0 : top ? 0.28 : 0.8));
    }
    const flat = slope.toNonIndexed();
    flat.computeVertexNormals();
    m.add('concrete', flat, 0, -1.1, 0);
    m.span('concrete', -0.115, 0.115, -0.97, -0.3, -0.225, 0.225, 0.01);
    for (const x of [-0.075, 0.075]) for (const z of [-0.18, -0.06, 0.06, 0.18]) m.bar('rebar', [x, -0.4, z], [x, 0.36, z], 0.009);
    for (const y of [-0.2, -0.05, 0.1, 0.25]) tie(m, y);
  };
  GRID_X.forEach((x, i) => GRID_Z.forEach((z, j) =>
    place('footing', 'footing', footing, [x, 0, z], [x * 0.12, 0, z * 0.12], { stage: 1, order: (i + j) * 0.12, level: 0 })));

  place('plinth', 'plinth', (m) => beamGrid(m, -0.32, 0), [0, 0, 0], [0, 0.75, 0], { stage: 1, order: 0.8, level: 0 });

  place('sump', 'sump', (m) => {
    m.span('concrete', -1.2, 1.2, -1.45, -1.3, -0.9, 0.9);
    m.span('concrete', -1.2, 1.2, -1.3, -0.24, 0.76, 0.9);
    m.span('concrete', -1.2, 1.2, -1.3, -0.24, -0.9, -0.76);
    m.span('concrete', -1.2, -1.06, -1.3, -0.24, -0.76, 0.76);
    m.span('concrete', 1.06, 1.2, -1.3, -0.24, -0.76, 0.76);
    m.span('concrete', -1.26, 1.26, -0.24, -0.12, -0.96, 0.96);
    m.span('steel', 0.35, 0.95, -0.12, -0.09, -0.3, 0.3);
    m.bar('steel', [0.55, -0.05, 0], [0.75, -0.05, 0], 0.012);
    m.bar('upvc', [-0.8, -0.2, 0.5], [-0.8, 0.06, 0.5], 0.045, 16);
    m.bar('upvc', [-0.8, 0.02, 0.5], [-0.8, 0.02, 1.2], 0.045, 16);
  }, [-0.6, 0, 2.8], [0, -0.1, 0], { stage: 1, order: 0.55, level: 0 });

  // ---------------------------------------------------------------- Frame

  const column = (height: number) => (m: Model) => {
    m.span('concrete', -0.115, 0.115, 0, height, -0.225, 0.225, 0.012);
    // Starter bars are left standing for the next lift; they sit inside the column above.
    for (const x of [-0.075, 0.075]) for (const z of [-0.18, -0.06, 0.06, 0.18]) m.bar('rebar', [x, height - 0.05, z], [x, height + 0.55, z], 0.009);
    for (const y of [0.12, 0.27, 0.42]) tie(m, height + y);
  };
  for (let f = 0; f < 4; f++) {
    const h = LEVEL[f + 1] - LEVEL[f] - SLAB;
    GRID_X.forEach((x, i) => GRID_Z.forEach((z, j) =>
      // The top lift stops at the terrace slab, so its bars are cut short inside it.
      place('column', f === 0 ? 'column0' : f === 3 ? 'column-top' : 'column', f === 3 ? (m) => { m.span('concrete', -0.115, 0.115, 0, h, -0.225, 0.225, 0.012); } : column(h),
        [x, LEVEL[f], z], [0, lift(f), 0], { stage: 2, order: f * 0.24 + (i + j) * 0.012, level: f })));
    place('beams', 'beams', (m) => beamGrid(m, -BEAM, -SLAB), [0, LEVEL[f + 1], 0], [0, lift(f) + 0.9, 0], { stage: 2, order: f * 0.24 + 0.09, level: f + 1 });
    const roof = f === 3;
    place('slab', roof ? 'slab-roof' : 'slab', (m) => {
      const g = extrude(rectShape([-HALF_X, HALF_X, -HALF_Z, HALF_Z], CORE_HOLES), SLAB);
      m.add('concrete', g.rotateX(-Math.PI / 2), 0, -SLAB, 0);
    }, [0, LEVEL[f + 1], 0], [0, lift(f) + 1.9, 0], { stage: 2, order: f * 0.24 + 0.14, level: f + 1 });
  }

  for (let f = 0; f < 4; f++) {
    const rise = LEVEL[f + 1] - LEVEL[f];
    place('stair', f === 0 ? 'stair0' : 'stair', (m) => stair(m, rise), [0, LEVEL[f], 0], [0, lift(f), -4.2], { stage: 2, order: f * 0.24 + 0.18, level: f });
    place('lift', f === 0 ? 'lift0' : 'lift', (m) => liftCore(m, rise), [0, LEVEL[f], 0], [0, lift(f), 0], { stage: 2, order: f * 0.24 + 0.16, level: f });
  }

  // ---------------------------------------------------------------- Walls

  interface Elevation { side: Side; bays: [number, number][]; extent: [number, number]; holes(f: number): Rect[] }
  const WINDOW: Rect = [1.6, 3.0, 0.9, 2.25];
  const VENT: Rect = [-1.3, -0.75, 1.65, 2.2];
  const JAALI: Rect = [-0.3, 1.0, 0.25, 2.45];
  const DOOR: Rect = [-4.35, -2.95, 0, 2.15];
  const sideWindows = (centres: number[]): Rect[] => centres.map((c) => [c - 0.7, c + 0.7, 0.9, 2.25]);
  const elevations: Elevation[] = [
    { side: 'front', bays: [[-2.385, 1.185], [1.415, 4.72]], extent: [-2.6, HALF_X + 0.025], holes: () => [VENT, JAALI, WINDOW] },
    { side: 'right', bays: [[-5.5, -0.225], [0.225, 5.5]], extent: [-HALF_Z, HALF_Z], holes: () => sideWindows([-2.9, 3]) },
    { side: 'back', bays: [[-4.72, -1.415], [-1.185, 2.385], [2.615, 4.72]], extent: [-HALF_X - 0.025, HALF_X + 0.025], holes: () => [...sideWindows([-2.78, 3.66]), [-0.28, 0.27, 1.65, 2.2]] },
    { side: 'left', bays: [[-5.5, -0.225], [0.225, 4.3]], extent: [-HALF_Z, 4.3], holes: () => sideWindows([-2.9, 2.2]) },
  ];

  for (let f = 1; f <= 3; f++) {
    elevations.forEach((e, k) => {
      const holes = e.holes(f);
      const s = onSide(e.side, f, 2.2);
      place('brick', `brick-${e.side}`, (m) => {
        for (const [u0, u1] of e.bays) {
          const cut = holes.filter((h) => h[0] > u0 && h[1] < u1);
          m.sheet('brick', [u0, u1, 0, BEAM_BOTTOM], cut, 0.2, -0.2);
          for (const h of cut) {
            const top = Math.min(h[3] + 0.15, BEAM_BOTTOM);
            m.span('concrete', Math.max(h[0] - 0.15, u0), Math.min(h[1] + 0.15, u1), h[3] + 0.002, top, -0.206, 0.006, 0.004);
          }
        }
      }, s.at, s.apart, { stage: 3, order: (f - 1) * 0.3 + k * 0.05, level: f, ry: s.ry });

      const p = onSide(e.side, f, 3.9);
      const grey = e.side === 'front' && f === 3;
      place('plaster', `plaster-${e.side}-${f}`, (m) => {
        const bottom = f === 1 ? -BEAM : 0.008;
        const skin: MatKey = grey ? 'grey' : 'white';
                m.sheet(skin, [e.extent[0], e.extent[1], bottom, FLOOR], holes, 0.025);
        if (e.side === 'front') {
          // Raised panel around the ventilator, and the plain ledge below it.
          m.sheet(skin, [-2.1, -0.52, 0.2, 2.5], [VENT], 0.03, 0.025);
          m.span(skin, -1.98, -1.42, 0.62, 1.08, 0.055, 0.085, 0.004);
          if (grey) m.sheet('white', [1.12, 3.08, 0.02, 2.58], [WINDOW], 0.03, 0.025);
        } else {
          for (const w of holes) if (w[1] - w[0] > 1) m.span('white', w[0] - 0.15, w[1] + 0.15, w[3] + 0.06, w[3] + 0.13, 0.025, 0.48, 0.008);
        }
      }, p.at, p.apart, { stage: 4, order: (f - 1) * 0.1 + k * 0.02, level: f, ry: p.ry });

      const w = onSide(e.side, f, 5);
      holes.forEach((h, n) => {
        const cu = (h[0] + h[1]) / 2;
        const at = new THREE.Vector3(cu, h[2], 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), w.ry).add(new THREE.Vector3(...w.at));
        const wide = h[1] - h[0];
        const tall = h[3] - h[2];
        const o = { stage: 4, order: 0.4 + (f - 1) * 0.06 + n * 0.02, level: f, ry: w.ry };
        if (h === JAALI) {
          place('jaali', 'jaali', (m) => jaali(m, 1.42, 2.36), [at.x, at.y - 0.06, at.z + 0.03], [0, w.apart[1], 6.4], { ...o, order: 0.72 + f * 0.03 });
        } else if (wide < 1) {
          place('vent', 'vent', (m) => ventilator(m, wide, tall), at.toArray(), w.apart, o);
        } else {
          place('window', 'window', (m) => windowUnit(m, wide, tall), at.toArray(), w.apart, o);
        }
      });
    });

    // Recessed wall behind the balcony, with its return.
    const back = onSide('front', f, 0);
    place('brick', 'brick-balcony', (m) => {
      m.sheet('brick', [-4.93, -2.7, 0, BEAM_BOTTOM + 0.3], [DOOR], 0.2, -0.2);
      m.sheet('brick', [-2.68, -2.4, 0, BEAM_BOTTOM], [], 1.0, 0.1);
      m.span('concrete', -4.5, -2.8, 2.152, 2.3, -0.206, 0.006, 0.004);
    }, [0, back.at[1], 4.3], [0, back.apart[1], 1.1], { stage: 3, order: (f - 1) * 0.3 + 0.22, level: f });
    place('plaster', 'plaster-balcony', (m) => {
      m.sheet('cream', [-4.93, -2.68, 0, FLOOR - SLAB], [DOOR], 0.02);
      m.span('cream', -2.72, -2.68, 0, FLOOR - SLAB, 0.02, 1.62, 0.004);
      m.span('cream', -4.72, -2.72, FLOOR - SLAB - 0.03, FLOOR - SLAB - 0.004, 0.02, 1.64, 0.002);
      m.add('lamp', new THREE.CylinderGeometry(0.055, 0.055, 0.015, 20), -3.7, FLOOR - SLAB - 0.036, 0.85);
    }, [0, back.at[1], 4.3], [0, back.apart[1], 2.2], { stage: 4, order: (f - 1) * 0.1 + 0.08, level: f });
    place('door', 'door', (m) => slidingDoor(m, 1.4, 2.15), [-3.65, LEVEL[f], 4.3], [-0.2, back.apart[1], 3.3], { stage: 4, order: 0.45 + f * 0.04, level: f });
    place('balcony', `balcony-${f}`, (m) => balcony(m, f), [-3.8, LEVEL[f], HALF_Z], [-1.8, back.apart[1], 5.4], { stage: 4, order: 0.6 + f * 0.05, level: f });
    place('railing', 'railing', railing, [-3.8, LEVEL[f], HALF_Z], [-1.8, back.apart[1], 7.4], { stage: 4, order: 0.82 + f * 0.03, level: f });

    place('partition', 'partition', partitions, [0, LEVEL[f], 0], [0, lift(f), 0], { stage: 3, order: (f - 1) * 0.3 + 0.28, level: f });
    place('tile', 'tile', (m) => {
      const g = extrude(rectShape([-4.74, 4.74, -5.74, 5.74], CORE_HOLES), 0.012);
      m.add('floorTile', g.rotateX(-Math.PI / 2));
    }, [0, LEVEL[f], 0], [0, lift(f - 1) + 2.6, 0], { stage: 4, order: 0.2 + f * 0.03, level: f });
    place('kitchen', 'kitchen', kitchen, [3.2, LEVEL[f] + 0.012, -5.7], [0, lift(f), 0], { stage: 4, order: 0.3 + f * 0.03, level: f });
    place('wardrobe', 'wardrobe', wardrobe, [1.44, LEVEL[f] + 0.012, 2.6], [0, lift(f), 0], { stage: 4, order: 0.31 + f * 0.03, level: f, ry: Math.PI / 2 });
    place('tv', 'tv', tvWall, [-3.1, LEVEL[f] + 0.012, 0.32], [0, lift(f), 0], { stage: 4, order: 0.32 + f * 0.03, level: f });
  }

  // ---------------------------------------------------------------- Face

  for (let f = 1; f <= 2; f++) {
    place('cladding', `cladding-${f}`, (m) => cladding(m, f, WINDOW), [0, LEVEL[f], HALF_Z + 0.025], [0, lift(f), 5.6], { stage: 4, order: 0.5 + f * 0.05, level: f });
  }

  place('frame', 'frame', (m) => {
    const top = FLOOR * 2 + 2.98;
    const pts: [number, number][] = [
      [-0.5, -0.32], [3.52, -0.32], [3.52, top], [-0.78, top], [-0.78, FLOOR * 2 + 0.02], [-0.44, FLOOR * 2 + 0.02],
      [-0.44, top - 0.36], [3.12, top - 0.36], [3.12, 0.02], [-0.5, 0.02],
    ];
    m.add('charcoal', extrude(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), 0.42, 0.008));
  }, [0, LEVEL[1], HALF_Z + 0.035], [1.2, lift(2), 8.2], { stage: 4, order: 0.9, level: 1 });

  place('crown', 'crown', (m) => {
    m.span('charcoal', -2.44, 5.3, 1.05, 1.38, -0.32, 0.85, 0.01);
    m.span('charcoal', 4.98, 5.3, -3.0, 1.05, -0.32, 0.85, 0.01);
    for (const x of [-1.5, 0.3, 2.1, 3.9]) {
      m.add('steel', new THREE.CylinderGeometry(0.085, 0.085, 0.012, 24), x, 1.045, 0.46);
      m.add('lamp', new THREE.CylinderGeometry(0.06, 0.06, 0.014, 24), x, 1.041, 0.46);
    }
  }, [0, LEVEL[4], HALF_Z], [1.8, lift(4) + 0.4, 6.6], { stage: 4, order: 0.96, level: 4 });

  for (let f = 1; f <= 3; f++) for (const x of [-2.66, 4.2]) {
    const tower = x < 0;
    place('light', 'wall-light', (m) => {
      m.add('black', new THREE.CylinderGeometry(0.045, 0.045, 0.24, 20), 0, 0, 0.08);
      m.span('black', -0.03, 0.03, -0.05, 0.05, 0, 0.06, 0.004);
      for (const y of [-0.121, 0.121]) m.add('lamp', new THREE.CylinderGeometry(0.036, 0.036, 0.006, 20), 0, y, 0.08);
    }, [x, LEVEL[f] + 1.7, HALF_Z + (tower ? 0.42 : 0.025)], [tower ? -1.8 : 0.4, lift(f), tower ? 6.6 : 5.4], { stage: 4, order: 0.97, level: f });
  }
  for (const x of [-3.6, -0.6, 3]) for (const z of [3, -2.9]) {
    place('light', 'stilt-light', (m) => {
      m.add('upvc', new THREE.CylinderGeometry(0.13, 0.13, 0.05, 32), 0, -0.026, 0);
      m.add('lamp', new THREE.CylinderGeometry(0.11, 0.11, 0.012, 32), 0, -0.056, 0);
    }, [x, LEVEL[1] - SLAB, z], [0, lift(0) + 1.3, 0], { stage: 4, order: 0.98, level: 0 });
  }

  GRID_X.forEach((x, i) => GRID_Z.forEach((z, j) =>
    place('casing', 'casing', (m) => {
      const g = extrude(rectShape([-0.17, 0.17, -0.28, 0.28], [[-0.118, 0.118, -0.228, 0.228]]), LEVEL[1] - BEAM - LEVEL[0] - 0.02);
      m.add('white', g.rotateX(-Math.PI / 2));
      m.span('charcoal', -0.176, 0.176, 0, 0.1, 0.27, 0.286, 0.002);
      m.span('charcoal', -0.176, 0.176, 0, 0.1, -0.286, -0.27, 0.002);
      m.span('charcoal', 0.16, 0.176, 0, 0.1, -0.286, 0.286, 0.002);
      m.span('charcoal', -0.176, -0.16, 0, 0.1, -0.286, 0.286, 0.002);
    }, [x, LEVEL[0], z], [x * 0.42, 1.5, z * 0.42], { stage: 4, order: 0.02 + (i + j) * 0.02, level: 0 })));

  // ---------------------------------------------------------------- Terrace

  elevations.forEach((e) => {
    const s = onSide(e.side, 4, 2.6, 1.9);
    place('parapet', `parapet-${e.side}`, (m) => {
      const front = e.side === 'front';
      const [u0, u1] = e.side === 'left' ? [-HALF_Z, HALF_Z] : e.side === 'front' ? [-HALF_X, e.extent[1]] : e.extent;
      const top = front ? 1.05 : 1;
      m.sheet(front ? 'grey' : 'white', [u0, u1, 0.008, top], [], 0.15, -0.125);
      if (!front) m.span('charcoal', u0, u1, 1, 1.06, -0.15, 0.05, 0.006);
    }, s.at, s.apart, { stage: 4, order: 0.55, level: 4, ry: s.ry });
  });

  place('cooltile', 'cooltile', (m) => {
    const g = extrude(rectShape([-4.8, 4.8, -5.8, 5.8], CORE_HOLES), 0.02);
    m.add('coolTile', g.rotateX(-Math.PI / 2));
  }, [0, LEVEL[4], 0], [0, lift(3) + 2.7, 0], { stage: 5, order: 0.1, level: 4 });

  place('headroom', 'headroom', (m) => {
    const H = 2.35;
    m.sheet('white', [-1.4, 1.4, 0, H], [[-0.95, -0.05, 0, 2.05]], 0.15, -0.3);
    m.sheet('white', [-1.4, 1.4, 0, H], [], 0.15, -5.75);
    m.span('white', -1.4, -1.25, 0, H, -5.6, -0.3, 0.003);
    m.span('white', 1.25, 1.4, 0, H, -5.6, -0.3, 0.003);
    m.span('charcoal', -1.6, 1.6, H, H + 0.15, -5.85, 0.1);
    m.span('veneer', -0.93, -0.07, 0.02, 2.03, -0.25, -0.2, 0.006, { turn: true });
    m.bar('steel', [-0.18, 0.95, -0.16], [-0.18, 1.12, -0.16], 0.011);
    m.span('concrete', -0.95, 0.95, H + 0.15, H + 0.3, -5.2, -4.95);
    m.span('concrete', -0.95, 0.95, H + 0.15, H + 0.3, -3.95, -3.7);
    m.span('concrete', -0.95, 0.95, H + 0.15, H + 0.3, -2.9, -2.65);
    m.span('concrete', -0.95, 0.95, H + 0.15, H + 0.3, -1.65, -1.4);
  }, [0, LEVEL[4], 0], [0, lift(3) + 4.2, 0], { stage: 5, order: 0, level: 4 });

  const tank = (m: Model) => {
    const pts: [number, number][] = [[0, 0], [0.8, 0], [0.84, 0.03]];
    for (let i = 0; i < 6; i++) {
      const y = 0.08 + i * 0.19;
      pts.push([0.84, y], [0.88, y + 0.03], [0.88, y + 0.1], [0.84, y + 0.13]);
    }
    pts.push([0.84, 1.24], [0.78, 1.33], [0.5, 1.45], [0.32, 1.5], [0.32, 1.54], [0.36, 1.55], [0.36, 1.61], [0.3, 1.64], [0, 1.66]);
    m.add('tank', new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 48));
    m.bar('upvc', [0.86, 0.12, 0], [1.05, 0.12, 0], 0.03, 14);
    m.bar('upvc', [1.05, 0.14, 0], [1.05, -0.28, 0], 0.03, 14);
    m.bar('upvc', [-0.86, 1.18, 0], [-1.0, 1.18, 0], 0.024, 14);
    m.bar('upvc', [-1.0, 1.2, 0], [-1.0, -0.28, 0], 0.024, 14);
  };
  [-4.45, -2.15].forEach((z, i) =>
    place('tank', 'tank', tank, [0, LEVEL[4] + 2.65, z], [0, lift(3) + 6, 0], { stage: 5, order: 0.14 + i * 0.06, level: 4 }));

  // ---------------------------------------------------------------- Site

  place('stiltfloor', 'stiltfloor', (m) => {
    m.span('concrete', -5.4, 5.4, 0, 0.045, -6.4, 6.4, 0);
    m.span('stiltTile', -5.4, 5.4, 0.045, 0.06, -6.4, 6.4, 0);
  }, [0, 0, 0], [0, 1.15, 0], { stage: 5, order: 0.05, level: 0 });

  place('drive', 'drive', (m) => {
    const rnd = seeded(7);
    for (let row = 0; row < 20; row++) {
      const shift = row % 2 ? 0.2 : 0;
      for (let c = 0; c < 14; c++) {
        const x0 = Math.max(-2.1, -2.1 + c * 0.4 - shift);
        const x1 = Math.min(3.5, -2.1 + (c + 1) * 0.4 - shift);
        if (x1 - x0 < 0.05) continue;
        const z0 = 6.42 + row * 0.2;
        m.span('paver', x0 + 0.004, x1 - 0.004, 0.0, 0.056 + rnd() * 0.006, z0 + 0.004, z0 + 0.196, 0.012, { uv: [rnd(), rnd()] });
      }
    }
  }, [0, 0, 0], [0, -1.2, 2.6], { stage: 5, order: 0.2, level: 0 });

  const front = 9.3;
  place('compound', 'compound-left', (m) => {
    m.span('grey', -7.1, -2.75, 0, 1.0, front - 0.1, front + 0.1);
    m.span('charcoal', -7.15, -2.75, 1.0, 1.07, front - 0.14, front + 0.14);
    m.span('charcoal', -2.75, -2.2, 0, 1.55, front - 0.2, front + 0.2, 0.012);
    m.span('charcoal', -2.8, -2.15, 1.55, 1.62, front - 0.25, front + 0.25);
    for (let x = -6.8; x < -3; x += 0.16) m.span('black', x, x + 0.02, 0.35, 0.85, front + 0.1, front + 0.13, 0);
    m.span('lamp', -6.85, -2.95, 0.93, 0.95, front + 0.1, front + 0.13, 0);
  }, [0, 0, 0], [-1, -1.6, 3.4], { stage: 5, order: 0.3, level: 0 });
  place('compound', 'compound-right', (m) => {
    m.span('charcoal', 3.6, 4.15, 0, 1.55, front - 0.2, front + 0.2, 0.012);
    m.span('charcoal', 3.55, 4.2, 1.55, 1.62, front - 0.25, front + 0.25);
    m.span('grey', 4.15, 7.1, 0, 1.0, front - 0.1, front + 0.1);
    m.span('charcoal', 4.15, 7.15, 1.0, 1.07, front - 0.14, front + 0.14);
  }, [0, 0, 0], [1, -1.6, 3.4], { stage: 5, order: 0.33, level: 0 });
  for (const s of [-1, 1]) {
    place('compound', 'compound-side', (m) => {
      m.span('white', -0.08, 0.08, 0, 1.0, -7.1, front - 0.1);
      m.span('charcoal', -0.11, 0.11, 1.0, 1.05, -7.1, front - 0.14);
    }, [7.02 * s, 0, 0], [2.6 * s, -1.6, 0], { stage: 5, order: 0.36, level: 0 });
  }

  const planter = (length: number, seed: number) => (m: Model) => {
    m.span('concrete', 0, length, 0, 0.34, 0.6, 0.68);
    m.span('concrete', 0, length, 0, 0.34, 0, 0.08);
    m.span('concrete', 0, 0.08, 0, 0.34, 0.08, 0.6);
    m.span('concrete', length - 0.08, length, 0, 0.34, 0.08, 0.6);
    m.span('topsoil', 0.08, length - 0.08, 0.02, 0.29, 0.08, 0.6, 0);
    const rnd = seeded(seed);
    for (let x = 0.3; x < length - 0.15; x += 0.3) {
      // Each shrub is a rosette of folded, arching leaves.
      for (let k = 0; k < 26; k++) {
        const a = rnd() * Math.PI * 2;
        const size = 0.2 + rnd() * 0.16;
        m.add(rnd() > 0.45 ? 'leaf' : 'leafDark', leaf(size, size * 0.26), x + (rnd() - 0.5) * 0.1, 0.27, 0.34 + (rnd() - 0.5) * 0.14,
          { rx: -0.15 - rnd() * 1.0, ry: a });
      }
    }
  };
  place('planter', 'planter-left', planter(4.2, 3), [-7.0, 0, front + 0.3], [-1, -1.6, 4.6], { stage: 5, order: 0.42, level: 0 });
  place('planter', 'planter-right', planter(2.8, 5), [4.2, 0, front + 0.3], [1, -1.6, 4.6], { stage: 5, order: 0.45, level: 0 });

  place('tree', 'tree-a', (m) => tree(m, 5.4, 17), [6.0, 0, 8.0], [3.2, -2.2, 1.5], { stage: 5, order: 0.5, level: 0 });
  place('tree', 'tree-b', (m) => tree(m, 4.8, 29), [-6.1, 0, -4.4], [-3.2, -2.2, -1.5], { stage: 5, order: 0.54, level: 0 });
  place('car', 'car', car, [2.95, 0.06, 1.9], [0.4, 0.6, 9.5], { stage: 5, order: 0.6, level: 0 });

  const totals = new Map<PartId, number>();
  for (const p of pieces) totals.set(p.part, (p.index = (totals.get(p.part) ?? 0) + 1));
  for (const p of pieces) p.count = totals.get(p.part) ?? 1;

  return {
    root,
    pieces,
    dispose: () => cache.forEach((geos) => geos.forEach((g) => g.dispose())),
  };
}

// ------------------------------------------------------------------ Pieces

/** Openings for the stair and lift, in slab plan coordinates (V is -Z). */
const CORE_HOLES: Rect[] = [[-1.18, 1.18, 3.0, 5.6], [-1.0, 1.0, 0.36, 1.94]];

function tie(m: Model, y: number) {
  const x = 0.086, z = 0.192;
  m.bar('rebar', [-x, y, -z], [x, y, -z], 0.005, 6).bar('rebar', [-x, y, z], [x, y, z], 0.005, 6);
  m.bar('rebar', [-x, y, -z], [-x, y, z], 0.005, 6).bar('rebar', [x, y, -z], [x, y, z], 0.005, 6);
}

function beamGrid(m: Model, y0: number, y1: number) {
  for (const x of GRID_X) m.span('concrete', x - 0.113, x + 0.113, y0, y1, -HALF_Z + 0.002, HALF_Z - 0.002, 0.008);
  for (const z of GRID_Z) {
    const c = z === 0 ? 0 : Math.sign(z) * (HALF_Z - 0.115);
    for (let i = 0; i < 3; i++) m.span('concrete', GRID_X[i] + 0.113, GRID_X[i + 1] - 0.113, y0, y1, c - 0.113, c + 0.113, 0.008);
  }
}

function stair(m: Model, rise: number) {
  const steps = 9;
  const r = rise / 18;
  const go = 0.25;
  const start = -3.0;
  const turn = start - go * (steps - 1);
  const flight = (x0: number, x1: number, y: number, z: number, dir: number, name: 'up' | 'on') => {
    // Side profile drawn in (distance, height) and extruded across the flight.
    const pts: [number, number][] = [[0, 0]];
    for (let i = 0; i < steps; i++) {
      pts.push([i * go, (i + 1) * r]);
      if (i < steps - 1) pts.push([(i + 1) * go, (i + 1) * r]);
    }
    const run = (steps - 1) * go;
    pts.push([run + 0.12, steps * r], [run + 0.12, steps * r - 0.2], [0.22, name === 'up' ? 0 : -0.06]);
    const g = extrude(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))), x1 - x0);
    g.rotateY(dir < 0 ? Math.PI / 2 : -Math.PI / 2);
    m.add('concrete', g, dir < 0 ? x0 : x1, y, z);
    for (let i = 0; i < steps - 1; i++) {
      const a = z + dir * (i * go - 0.02);
      const b = z + dir * ((i + 1) * go);
      m.span('granite', x0, x1, y + (i + 1) * r, y + (i + 1) * r + 0.022, Math.min(a, b), Math.max(a, b), 0.005);
    }
    const rail = name === 'up' ? x1 - 0.04 : x0 + 0.04;
    for (let i = 0; i < steps - 1; i += 1) {
      const zz = z + dir * (i + 0.5) * go;
      m.bar('steel', [rail, y + (i + 1) * r, zz], [rail, y + (i + 1) * r + 0.9, zz], i % 4 === 0 ? 0.018 : 0.008, 10);
    }
    const z0 = z + dir * 0.5 * go, z1 = z + dir * (steps - 1.5) * go;
    m.bar('steel', [rail, y + r + 0.9, z0], [rail, y + (steps - 1) * r + 0.9, z1], 0.024, 14);
  };
  flight(-1.16, -0.04, 0, start, -1, 'up');
  m.span('concrete', -1.16, 1.16, steps * r - 0.15, steps * r, turn - 0.6, turn - 0.001);
  m.span('granite', -1.16, 1.16, steps * r, steps * r + 0.022, turn - 0.6, turn, 0.005);
  flight(0.04, 1.16, steps * r, turn, 1, 'on');
}

function liftCore(m: Model, rise: number) {
  const h = rise - 0.004;
  m.span('concrete', -0.98, 0.98, 0, h, -0.52, -0.38, 0.006);
  m.span('concrete', -0.98, -0.84, 0, h, -1.92, -0.52, 0.006);
  m.span('concrete', 0.84, 0.98, 0, h, -1.92, -0.52, 0.006);
  m.span('concrete', -0.84, -0.47, 0, h, -1.92, -1.78, 0.006);
  m.span('concrete', 0.47, 0.84, 0, h, -1.92, -1.78, 0.006);
  m.span('concrete', -0.47, 0.47, 2.12, h, -1.92, -1.78, 0.006);
  // Landing doors, jambs and call plate.
  m.span('steel', -0.41, -0.003, 0.01, 2.06, -1.86, -1.83, 0.003);
  m.span('steel', 0.003, 0.41, 0.01, 2.06, -1.86, -1.83, 0.003);
  m.span('steel', -0.47, -0.41, 0, 2.12, -1.95, -1.8, 0.004);
  m.span('steel', 0.41, 0.47, 0, 2.12, -1.95, -1.8, 0.004);
  m.span('steel', -0.41, 0.41, 2.06, 2.12, -1.95, -1.8, 0.004);
  m.span('steel', 0.58, 0.68, 1.02, 1.26, -1.935, -1.92, 0.003);
  m.add('lamp', new THREE.CylinderGeometry(0.018, 0.018, 0.01, 16), 0.63, 1.14, -1.937, { rx: Math.PI / 2 });
  for (const x of [-0.78, 0.78]) m.span('steel', x - 0.03, x + 0.03, 0, h, -1.14, -1.08, 0.004);
}

/** Origin at the middle of the sill, on the outer face of the wall. */
function windowUnit(m: Model, w: number, h: number) {
  const x = w / 2;
  m.span('granite', -x - 0.06, x + 0.06, -0.03, 0.004, -0.2, 0.09, 0.006);
  frameRect(m, 'upvc', -x + 0.004, x - 0.004, 0.006, h - 0.004, 0.05, -0.13, -0.03);
  const sash = (x0: number, x1: number, z: number) => {
    frameRect(m, 'upvc', x0, x1, 0.055, h - 0.053, 0.055, z - 0.018, z + 0.018);
    m.span('glass', x0 + 0.05, x1 - 0.05, 0.1, h - 0.1, z - 0.003, z + 0.003, 0);
  };
  sash(-x + 0.052, 0.028, -0.058);
  sash(-0.028, x - 0.052, -0.1);
  m.span('black', -0.012, 0.012, h * 0.42, h * 0.55, -0.042, -0.026, 0.004);
  // Grille: flat uprights with round rails passing behind them.
  for (let i = 0; i <= 4; i++) {
    const gx = -x + 0.09 + ((w - 0.18) * i) / 4;
    m.span('upvc', gx - 0.011, gx + 0.011, 0.05, h - 0.05, 0.0, 0.007, 0.002);
  }
  for (let y = 0.13; y < h - 0.08; y += 0.105) m.bar('upvc', [-x + 0.03, y, -0.006], [x - 0.03, y, -0.006], 0.006, 8);
}

function ventilator(m: Model, w: number, h: number) {
  const x = w / 2;
  frameRect(m, 'upvc', -x + 0.003, x - 0.003, 0.003, h - 0.003, 0.045, -0.1, 0.012);
  m.span('upvc', -0.018, 0.018, 0.045, h - 0.045, -0.09, 0.0, 0.003);
  for (let i = 0; i < 5; i++) m.add('glass', box(w / 2 - 0.066, 0.1, 0.005), -w / 4 + 0.012, 0.09 + i * 0.09, -0.05, { rx: -0.6 });
  m.span('glass', 0.02, x - 0.05, 0.05, h - 0.05, -0.05, -0.045, 0);
}

function slidingDoor(m: Model, w: number, h: number) {
  const x = w / 2;
  frameRect(m, 'upvc', -x + 0.004, x - 0.004, 0.004, h - 0.004, 0.06, -0.15, -0.01);
  const leafAt = (x0: number, x1: number, z: number) => {
    frameRect(m, 'upvc', x0, x1, 0.065, h - 0.065, 0.075, z - 0.02, z + 0.02);
    m.span('glass', x0 + 0.07, x1 - 0.07, 0.135, h - 0.135, z - 0.003, z + 0.003, 0);
  };
  leafAt(-x + 0.065, 0.035, -0.05);
  leafAt(-0.035, x - 0.065, -0.11);
  m.bar('steel', [-0.002, 0.92, -0.008], [-0.002, 1.22, -0.008], 0.009, 12);
  m.span('steel', -x + 0.06, x - 0.06, 0.055, 0.066, -0.13, -0.03, 0.002);
}

function frameRect(m: Model, mat: MatKey, x0: number, x1: number, y0: number, y1: number, t: number, z0: number, z1: number) {
  m.span(mat, x0, x0 + t, y0, y1, z0, z1, 0.005);
  m.span(mat, x1 - t, x1, y0, y1, z0, z1, 0.005);
  m.span(mat, x0 + t, x1 - t, y0, y0 + t, z0, z1, 0.005);
  m.span(mat, x0 + t, x1 - t, y1 - t, y1, z0, z1, 0.005);
}

/** Laser-cut sheet: every cell is slotted on one diagonal or the other, like the screens in the reference. */
function jaali(m: Model, w: number, h: number) {
  const cols = 7;
  const cell = w / cols;
  const rows = Math.round(h / cell);
  const ch = h / rows;
  const sheet = rectShape([-w / 2, w / 2, 0, h]);
  const rnd = seeded(2024);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const g = 0.009;
    const x0 = -w / 2 + c * cell + g, x1 = x0 + cell - 2 * g;
    const y0 = r * ch + g, y1 = y0 + ch - 2 * g;
    const square = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => new THREE.Vector2(x, y));
    const dir = rnd() > 0.5 ? 1 : -1;
    const mid = dir * ((x0 + x1) / 2) + (y0 + y1) / 2;
    const pitch = 0.082;
    for (let k = -2; k <= 2; k++) {
      const lo = mid + k * pitch - 0.029, hi = mid + k * pitch + 0.029;
      const slot = clip(clip(square, dir, 1, hi), -dir, -1, -lo);
      if (slot.length >= 3 && Math.abs(THREE.ShapeUtils.area(slot)) > 0.0004) sheet.holes.push(new THREE.Path(slot));
    }
  }
  m.add('black', extrude(sheet, 0.008), 0, 0, 0.03);
  frameRect(m, 'black', -w / 2 - 0.02, w / 2 + 0.02, -0.02, h + 0.02, 0.05, 0, 0.055);
  m.span('black', -0.02, 0.02, 0.03, h - 0.03, 0, 0.05, 0.004);
  for (const y of [h / 3, (h * 2) / 3]) {
    m.span('black', -w / 2 + 0.03, -0.02, y - 0.018, y + 0.018, 0, 0.05, 0.004);
    m.span('black', 0.02, w / 2 - 0.03, y - 0.018, y + 0.018, 0, 0.05, 0.004);
  }
}

/** Origin at the middle of the balcony, floor level, on the building's front face. */
function balcony(m: Model, f: number) {
  const c: MatKey = 'charcoal';
  const L = -1.36, R = 1.34;
  const deep = 0.42;
  const base = f === 1 ? -BEAM - 0.02 : 0;
  const top = f === 3 ? 2.5 : 2.36;
  // Uprights either side of the opening, then the bands above and below it.
  m.span(c, L, L + 0.42, base, FLOOR, 0, deep, 0.01);
  m.span(c, R - 0.44, R, base, FLOOR, 0, deep, 0.01);
  m.span(c, L + 0.42, R - 0.44, base, 0.2, 0, deep, 0.01);
  m.span(c, L + 0.42, R - 0.44, top, FLOOR, 0, deep, 0.01);
  // Side return facing the neighbour, open in the middle.
  m.span(c, L, L + 0.2, base, 0.2, -1.65, 0, 0.01);
  m.span(c, L, L + 0.2, top, FLOOR, -1.65, 0, 0.01);
  m.span(c, L, L + 0.2, 0.2, top, -1.65, -1.35, 0.01);
  if (f === 2) m.span(c, L - 0.35, R + 0.02, 2.62, 2.8, -1.65, deep + 0.7, 0.01);
  if (f === 3) {
    m.span(c, L - 0.35, R + 0.02, -0.02, 0.16, -1.65, deep + 0.7, 0.01);
    m.span(c, L - 0.35, R + 0.02, FLOOR - 0.1, FLOOR + 1.38, 0.02, deep + 0.6, 0.012);
    m.span(c, L - 0.35, L + 0.2, FLOOR - 0.1, FLOOR + 1.38, -1.65, 0.02, 0.012);
  }
}

function railing(m: Model) {
  const x0 = -0.93, x1 = 0.89, z = 0.2;
  for (const x of [x0 + 0.03, (x0 + x1) / 2, x1 - 0.03]) {
    m.span('steel', x - 0.02, x + 0.02, 0.2, 1.1, z - 0.02, z + 0.02, 0.005);
    m.add('steel', new THREE.CylinderGeometry(0.045, 0.045, 0.01, 24), x, 0.206, z);
  }
  const mid = (x0 + x1) / 2;
  for (const [a, b] of [[x0 + 0.07, mid - 0.04], [mid + 0.04, x1 - 0.07]]) {
    m.span('glass', a, b, 0.29, 1.0, z - 0.005, z + 0.005, 0);
    for (const y of [0.42, 0.88]) for (const x of [a, b]) m.span('steel', x - 0.028, x + 0.028, y - 0.025, y + 0.025, z - 0.014, z + 0.014, 0.004);
  }
  m.bar('steel', [x0, 1.12, z], [x1, 1.12, z], 0.025, 20);
  // Side panel
  m.span('glass', -1.27, -1.26, 0.29, 1.0, -1.27, -0.05, 0);
  m.bar('steel', [-1.265, 1.12, -1.34], [-1.265, 1.12, 0], 0.025, 20);
  for (const zz of [-1.31, -0.03]) m.span('steel', -1.285, -1.245, 0.2, 1.1, zz - 0.02, zz + 0.02, 0.005);
}

function partitions(m: Model) {
  const h = BEAM_BOTTOM;
  const t = 0.05;
  const alongX = (z: number, x0: number, x1: number, door?: number) => {
    m.sheet('block', [x0, x1, 0, h], door === undefined ? [] : [[door, door + 0.9, 0.001, 2.1]], t * 2, z - t);
  };
  const alongZ = (x: number, z0: number, z1: number, door?: number) => {
    const s = extrude(rectShape([z0, z1, 0, h], door === undefined ? [] : [[door, door + 0.9, 0.001, 2.1]]), t * 2);
    m.add('block', s.rotateY(-Math.PI / 2), x + t, 0, 0);
  };
  alongX(0.2, -4.74, -0.62, -1.8);
  alongX(0.2, 1.35, 4.74, 1.6);
  alongZ(-0.56, 0.3, 5.5);
  alongZ(1.3, 0.3, 5.45, 0.7);
  alongZ(-1.3, -5.45, 0.1, -2.95);
  alongZ(1.3, -5.45, 0.1, -2.95);
  alongX(-2.9, -4.74, -1.4, -2.5);
  alongX(2.4, -2.3, -0.66);
  alongZ(-2.35, 2.35, 4.1, 2.6);
}

/** Runs along X, front facing +Z. */
function kitchen(m: Model) {
  const x0 = -1.5, x1 = 1.4;
  m.span('black', x0, x1, 0, 0.1, 0.05, 0.52, 0);
  const n = 5;
  const w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w;
    m.span('card', a, a + w, 0.1, 0.82, 0, 0.55, 0);
    const front: MatKey = i === 1 || i === 3 ? 'card' : 'veneer';
    if (i === 2) {
      for (const [b, t] of [[0.1, 0.34], [0.34, 0.58], [0.58, 0.82]]) {
        m.span(front, a + 0.004, a + w - 0.004, b + 0.004, t - 0.004, 0.55, 0.572, 0.004);
        m.span('steel', a + 0.12, a + w - 0.12, t - 0.05, t - 0.038, 0.572, 0.59, 0.003);
      }
    } else {
      m.span(front, a + 0.004, a + w - 0.004, 0.104, 0.816, 0.55, 0.572, 0.004, { turn: true });
      m.span('steel', a + w - 0.06, a + w - 0.048, 0.55, 0.74, 0.572, 0.59, 0.003);
    }
  }
  m.span('granite', x0, x1, 0.82, 0.86, 0, 0.61, 0.008);
  // Splashback stops either side of the window above the sink.
  m.span('marble', x0, -1.12, 0.86, 1.42, 0, 0.012, 0);
  m.span('marble', 0.28, x1, 0.86, 1.42, 0, 0.012, 0);
  // Sink and tap
  m.span('steel', -0.98, -0.42, 0.861, 0.866, 0.12, 0.5, 0.002);
  m.span('black', -0.94, -0.46, 0.866, 0.868, 0.16, 0.46, 0);
  m.bar('steel', [-0.7, 0.86, 0.09], [-0.7, 1.12, 0.09], 0.013, 14).bar('steel', [-0.7, 1.12, 0.09], [-0.7, 1.12, 0.27], 0.011, 14);
  m.bar('steel', [-0.7, 1.12, 0.27], [-0.7, 1.07, 0.27], 0.012, 14);
  // Hob
  m.span('screen', 0.3, 0.9, 0.861, 0.872, 0.1, 0.52, 0.004);
  for (const x of [0.46, 0.74]) for (const z of [0.22, 0.4]) m.add('black', new THREE.TorusGeometry(0.055, 0.008, 8, 24), x, 0.878, z, { rx: Math.PI / 2 });
  // Wall units
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w;
    if (i > 0 && i < 4) continue;
    m.span('card', a, a + w, 1.42, 2.12, 0, 0.31, 0);
    m.span('veneer', a + 0.004, a + w - 0.004, 1.424, 2.116, 0.31, 0.33, 0.004, { turn: true });
  }
  m.span('lamp', x0 + 4 * w + 0.02, x1 - 0.02, 1.408, 1.42, 0.2, 0.23, 0);
  // Chimney over the hob
  m.span('steel', x0 + 3 * w + 0.02, x0 + 4 * w - 0.02, 1.45, 1.52, 0, 0.45, 0.005);
  m.span('steel', x0 + 3.3 * w, x0 + 3.7 * w, 1.52, 2.12, 0, 0.26, 0.005);
}

function wardrobe(m: Model) {
  const w = 2.2, h = 2.1;
  m.span('veneer', -w / 2, w / 2, 0.08, h, 0, 0.55, 0.004);
  m.span('black', -w / 2 + 0.02, w / 2 - 0.02, 0, 0.08, 0.02, 0.5, 0);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = -w / 2 + (i * w) / n;
    const b = a + w / n;
    m.span('veneer', a + 0.004, b - 0.004, 0.085, h - 0.004, 0.55, 0.573, 0.004, { turn: true, uv: [i * 0.31, 0] });
    m.span('veneer', a + 0.004, b - 0.004, h + 0.006, h + 0.42, 0.55, 0.573, 0.004, { turn: true, uv: [i * 0.23, 0.4] });
    const hx = i % 2 ? a + 0.05 : b - 0.05;
    m.bar('steel', [hx, 0.95, 0.598], [hx, 1.25, 0.598], 0.008, 12);
    for (const y of [0.97, 1.23]) m.bar('steel', [hx, y, 0.57], [hx, y, 0.6], 0.006, 10);
  }
  m.span('veneer', -w / 2, w / 2, h, h + 0.425, 0, 0.55, 0.004);
}

function tvWall(m: Model) {
  const w = 2.6;
  m.span('marble', -0.75, 0.95, 0.5, 2.3, 0, 0.03, 0.004);
  m.span('lamp', -0.79, -0.76, 0.5, 2.3, 0, 0.02, 0);
  m.span('lamp', 0.96, 0.99, 0.5, 2.3, 0, 0.02, 0);
  m.span('veneer', -w / 2, -0.8, 0, 2.4, 0, 0.012, 0);
  for (let x = -w / 2 + 0.01; x < -0.82; x += 0.058) m.span('wood', x, x + 0.032, 0, 2.4, 0.012, 0.05, 0.004, { turn: true, uv: [x * 3, 0] });
  m.span('veneer', -0.95, 1.25, 0.18, 0.46, 0, 0.4, 0.006);
  m.span('marble', -0.97, 1.27, 0.46, 0.485, 0, 0.42, 0.005);
  for (let i = 0; i < 3; i++) m.span('card', -0.94 + i * 0.73, -0.22 + i * 0.73, 0.19, 0.45, 0.4, 0.418, 0.004);
  m.span('screen', -0.55, 0.75, 0.98, 1.72, 0.05, 0.085, 0.006);
  for (const y of [0.7, 1.1, 1.5, 1.9]) m.span('veneer', 1.02, 1.3, y, y + 0.025, 0, 0.22, 0.004);
}

/** Boards at a true 150 mm module, broken around the window. */
function cladding(m: Model, f: number, win: Rect) {
  const rnd = seeded(500 + f);
  const row = 0.15;
  const course = (y: number, x0: number, x1: number) => {
    let x = x0;
    while (x < x1 - 0.01) {
      let len = 0.7 + rnd() * 0.9;
      if (x1 - (x + len) < 0.35) len = x1 - x;
      m.span('wood', x + 0.002, x + len - 0.002, y + 0.003, y + row - 0.003, 0.008, 0.03, 0.004, { uv: [rnd() * 7, rnd() * 7] });
      x += len;
    }
  };
  for (let i = 0; i < 20; i++) {
    const y = i * row;
    const opening = y + 0.01 >= win[2] && y + row - 0.01 <= win[3];
    if (y < 0.0) continue;
    if (opening) {
      course(y, 1.1, win[0]);
      course(y, win[1], 3.12);
    } else course(y, f === 2 && y >= 2.54 ? -2.44 : 1.1, 3.12);
  }
  // Aluminium rails the boards are fixed to.
  for (const x of [1.18, 1.5, 3.04]) m.span('steel', x - 0.015, x + 0.015, 0.02, 2.98, 0, 0.009, 0);
}

function leaf(length: number, width: number): THREE.BufferGeometry {
  // Two folded halves with a drooping tip; reads as a leaf without a texture.
  const w = width / 2, d = length * 0.12;
  const v = [
    [0, 0, 0], [w, length * 0.45, -d * 0.4], [0, length * 0.5, d * 0.5],
    [w, length * 0.45, -d * 0.4], [0, length, -d], [0, length * 0.5, d * 0.5],
    [0, 0, 0], [0, length * 0.5, d * 0.5], [-w, length * 0.45, -d * 0.4],
    [-w, length * 0.45, -d * 0.4], [0, length * 0.5, d * 0.5], [0, length, -d],
  ].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

function tree(m: Model, height: number, seed: number) {
  const rnd = seeded(seed);
  const tips: THREE.Vector3[] = [];
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, depth: number) => {
    const bend = from.clone().addScaledVector(dir, length * 0.5).add(new THREE.Vector3((rnd() - 0.5) * length * 0.16, 0, (rnd() - 0.5) * length * 0.16));
    const to = from.clone().addScaledVector(dir, length);
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([from, bend, to]), 5, radius, depth > 1 ? 9 : 5);
    m.add('bark', g);
    if (depth <= 1) tips.push(to, bend);
    if (depth === 0) return;
    const n = depth === 3 ? 4 : 3;
    const turn = rnd() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.7;
      const spread = 0.5 + rnd() * 0.4;
      const next = dir.clone().multiplyScalar(0.72).add(new THREE.Vector3(Math.cos(a) * spread, 0.16, Math.sin(a) * spread)).normalize();
      grow(to, next, length * (0.6 + rnd() * 0.16), radius * 0.6, depth - 1);
    }
  };
  grow(new THREE.Vector3(0, -0.05, 0), new THREE.Vector3((rnd() - 0.5) * 0.1, 1, (rnd() - 0.5) * 0.1).normalize(), height * 0.36, 0.1, 3);
  const spin = new THREE.Euler();
  for (const tip of tips) {
    for (let i = 0; i < 34; i++) {
      const p = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(0.12 + rnd() * 0.5);
      const g = leaf(0.15 + rnd() * 0.09, 0.06 + rnd() * 0.03);
      spin.set(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28);
      g.applyQuaternion(new THREE.Quaternion().setFromEuler(spin));
      m.add(rnd() > 0.42 ? 'leaf' : 'leafDark', g, tip.x + p.x, tip.y + p.y * 0.8, tip.z + p.z);
    }
  }
}

/** Plain white card car, nose towards the street. Origin on the floor at its centre. */
function car(m: Model) {
  const poly = (pts: [number, number][]) => {
    const s = new THREE.Shape();
    s.moveTo(...pts[0]);
    // Rounded silhouette through the control points.
    s.splineThru(pts.slice(1).map(([x, y]) => new THREE.Vector2(x, y)));
    s.closePath();
    return s;
  };
  const W = 1.62;
  const body = poly([[-1.9, 0.34], [-1.95, 0.6], [-1.86, 0.86], [-1.2, 0.93], [0.6, 0.92], [1.5, 0.82], [1.88, 0.66], [1.92, 0.42], [1.84, 0.27], [0, 0.24], [-1.8, 0.26]]);
  m.add('card', extrude(body, W - 0.1, 0.05).translate(0, 0, -(W - 0.1) / 2), 0, 0, 0, { ry: -Math.PI / 2 });
  const cabin = poly([[-1.72, 0.88], [-1.5, 1.24], [-1.1, 1.42], [-0.3, 1.46], [0.25, 1.36], [0.72, 1.06], [0.95, 0.88]]);
  m.add('card', extrude(cabin, W - 0.4, 0.07).translate(0, 0, -(W - 0.4) / 2), 0, 0, 0, { ry: -Math.PI / 2 });
  const side = poly([[-1.38, 0.95], [-1.24, 1.22], [-0.95, 1.34], [-0.3, 1.37], [0.18, 1.28], [0.52, 1.06], [0.66, 0.95]]);
  m.add('screen', extrude(side, W - 0.24).translate(0, 0, -(W - 0.24) / 2), 0, 0, 0, { ry: -Math.PI / 2 });
  for (const x of [-0.72, 0.72]) for (const z of [-1.18, 1.2]) {
    m.add('black', new THREE.CylinderGeometry(0.31, 0.31, 0.2, 36), x, 0.31, z, { rz: Math.PI / 2 });
    m.add('card', new THREE.CylinderGeometry(0.19, 0.19, 0.215, 28), x, 0.31, z, { rz: Math.PI / 2 });
  }
}
