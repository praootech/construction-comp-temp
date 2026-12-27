import * as THREE from 'three';
import * as T from './textures';

export type MatKey =
  | 'concrete' | 'brick' | 'block' | 'white' | 'cream' | 'grey' | 'charcoal' | 'wood' | 'veneer' | 'rebar' | 'steel'
  | 'black' | 'upvc' | 'glass' | 'granite' | 'marble' | 'floorTile' | 'coolTile' | 'paver' | 'stiltTile'
  | 'topsoil' | 'redsoil' | 'murram' | 'leaf' | 'leafDark' | 'bark' | 'tank' | 'card' | 'lamp' | 'screen';

type Fade = { value: number };

export interface MaterialSet {
  get(key: MatKey): THREE.MeshStandardMaterial;
  /** A twin that ignores the global fade, for the piece being inspected. */
  solo(material: THREE.Material): THREE.Material;
  /** 1 = everything visible, 0 = everything but the inspected piece dissolved. */
  fade: Fade;
  setLamps(amount: number): void;
  dispose(): void;
}

/** Adds a screen-door dissolve. Clones share the compiled program, so inspecting never stutters. */
function dissolve<M extends THREE.Material>(material: M, fade: Fade): M {
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uFade'] = fade;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uFade;\nvoid main() {')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (uFade < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= uFade) discard;`,
      );
  };
  material.customProgramCacheKey = () => 'dissolve';
  return material;
}

export function createMaterials(): MaterialSet {
  const fade: Fade = { value: 1 };
  const always: Fade = { value: 1 };
  const std = (p: THREE.MeshStandardMaterialParameters) => dissolve(new THREE.MeshStandardMaterial(p), fade);

  const concrete = T.concreteSurface();
  const smooth = T.plasterSurface(false);
  const rough = T.plasterSurface(true);
  const wood = T.woodSurface();
  const soil = T.soilSurface(81, 0.3);
  const rubble = T.soilSurface(91, 0.45);

  const all: Record<MatKey, THREE.MeshStandardMaterial> = {
    concrete: std({ ...concrete, roughness: 0.9 }),
    brick: std({ ...T.brickSurface(), roughness: 0.92 }),
    block: std({ ...T.blockSurface(), roughness: 0.95 }),
    white: std({ ...smooth, color: 0xf6f2e9, roughness: 0.82 }),
    cream: std({ ...smooth, color: 0xf3dfbd, roughness: 0.85 }),
    grey: std({ ...rough, color: 0xb3b0ab, roughness: 0.95 }),
    charcoal: std({ ...smooth, color: 0x474d57, roughness: 0.68 }),
    wood: std({ ...wood, roughness: 0.52 }),
    veneer: std({ ...wood, color: 0x9bb2bd, roughness: 0.36 }),
    rebar: std({ color: 0x8a5a41, roughness: 0.62, metalness: 0.55 }),
    steel: std({ color: 0xd3d6d9, roughness: 0.24, metalness: 1 }),
    black: std({ color: 0x23272c, roughness: 0.42, metalness: 0.55 }),
    upvc: std({ color: 0xf5f6f5, roughness: 0.32 }),
    glass: std({ color: 0x26343a, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.46, envMapIntensity: 1.7, depthWrite: false }),
    granite: std({ ...T.graniteSurface(), roughness: 0.18 }),
    marble: std({ ...T.tileSurface([1.2, 1.2], 2, 1, [226, 222, 214], 0.16, 0.3, 61), roughness: 0.2 }),
    floorTile: std({ ...T.tileSurface([1.2, 1.2], 2, 1, [226, 218, 204], 0.09, 0.4, 62), roughness: 0.22 }),
    coolTile: std({ ...T.tileSurface([1.2, 1.2], 4, 4, [240, 241, 238], 0.06, 1, 63), roughness: 0.55 }),
    paver: std({ ...rough, color: 0x9d9b98, roughness: 0.95 }),
    stiltTile: std({ ...T.tileSurface([1.2, 1.2], 4, 4, [172, 168, 160], 0.16, 1.2, 64), roughness: 0.62 }),
    topsoil: std({ ...soil, color: 0xa39479, roughness: 1 }),
    redsoil: std({ ...soil, color: 0xa87156, roughness: 1 }),
    murram: std({ ...rubble, color: 0xb8aa93, roughness: 1 }),
    leaf: std({ color: 0x64823e, roughness: 0.7, side: THREE.DoubleSide }),
    leafDark: std({ color: 0x3f6034, roughness: 0.7, side: THREE.DoubleSide }),
    bark: std({ ...rubble, color: 0x7d6a58, roughness: 1 }),
    tank: std({ color: 0x1b1d20, roughness: 0.38 }),
    card: std({ color: 0xf1f1ee, roughness: 0.5 }),
    lamp: std({ color: 0xfff3dc, emissive: 0xffb25a, emissiveIntensity: 0.5, roughness: 0.4 }),
    screen: std({ color: 0x0c0e11, roughness: 0.12 }),
  };

  const solos = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const soloOf = (m: THREE.MeshStandardMaterial) => {
    let s = solos.get(m);
    if (!s) solos.set(m, (s = dissolve(m.clone(), always)));
    return s;
  };

  return {
    fade,
    get: (key) => all[key],
    solo: (m) => soloOf(m as THREE.MeshStandardMaterial),
    setLamps(amount) {
      for (const m of [all.lamp, soloOf(all.lamp)]) m.emissiveIntensity = 0.5 + amount * 5;
    },
    dispose() {
      const textures = new Set<THREE.Texture>();
      for (const m of [...Object.values(all), ...solos.values()]) {
        if (m.map) textures.add(m.map);
        if (m.normalMap) textures.add(m.normalMap);
        m.dispose();
      }
      textures.forEach((t) => t.dispose());
    },
  };
}
