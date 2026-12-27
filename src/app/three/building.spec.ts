import { Mesh } from 'three';
import { PARTS } from '../content/parts';
import { formatSize } from '../landing/landing';
import { createBuilding, type Building } from './building';
import { createMaterials, type MaterialSet } from './materials';

describe('building model', () => {
  let mats: MaterialSet;
  let building: Building;
  beforeAll(() => {
    mats = createMaterials();
    building = createBuilding(mats);
  });
  afterAll(() => {
    building.dispose();
    mats.dispose();
  });

  it('has at least one piece for every catalogue entry', () => {
    const built = new Set(building.pieces.map((p) => p.part));
    expect(PARTS.filter((p) => !built.has(p.id)).map((p) => p.id)).toEqual([]);
  });

  it('numbers repeated pieces 1 to n', () => {
    const columns = building.pieces.filter((p) => p.part === 'column');
    expect(columns.map((p) => p.index)).toEqual(columns.map((_, i) => i + 1));
    expect(columns.every((p) => p.count === columns.length)).toBe(true);
  });

  it('finishes placing every piece within its construction stage', () => {
    for (const p of building.pieces) {
      expect(p.order).toBeGreaterThanOrEqual(0);
      expect(p.order).toBeLessThanOrEqual(1);
    }
  });

  it('contains no broken geometry', () => {
    building.root.traverse((o) => {
      if (o instanceof Mesh) expect(Number.isFinite(o.geometry.boundingSphere?.radius)).toBe(true);
    });
  });
});

describe('formatSize', () => {
  it('uses millimetres below a metre and metres above', () => {
    expect(formatSize(0.23)).toBe('230 mm');
    expect(formatSize(3)).toBe('3 m');
    expect(formatSize(12.45)).toBe('12.45 m');
  });
});
