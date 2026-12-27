import * as THREE from 'three';
import gsap from 'gsap';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { PartId } from '../content/parts';
import { createMaterials, type MaterialSet } from './materials';
import { Surroundings } from './surroundings';
import { createBuilding, LEVEL, LEVEL_NAME, type Building, type Piece } from './building';

/** One camera and model state. The page scrolls from one to the next. */
interface Pose {
  az: number;
  el: number;
  dist: number;
  y: number;
  /** Shifts the model across the screen to clear the text, as a fraction of the viewport. */
  sx: number;
  apart: number;
  build: number;
  dusk: number;
  /** 1 = out in the city at sunset, 0 = on the plain studio ground. */
  city: number;
  /** Vertical field of view. `dist` is always given for the long 15 degree lens and converted. */
  fov: number;
}

const POSES: Pose[] = [
  { az: -30, el: 2.6, dist: 98, y: 6.2, sx: 0.19, apart: 0, build: 5, dusk: 0.42, city: 1, fov: 25 },
  { az: -30, el: 3.4, dist: 108, y: 6.2, sx: -0.075, apart: 0, build: 5, dusk: 0.5, city: 1, fov: 25 },
  { az: -40, el: 15, dist: 172, y: 13.6, sx: 0.2, apart: 1, build: 5, dusk: 0, city: 0, fov: 15 },
  { az: -34, el: 34, dist: 94, y: -0.4, sx: 0.2, apart: 0, build: 1, dusk: 0, city: 0, fov: 15 },
  { az: -52, el: 11, dist: 94, y: 5.6, sx: 0.19, apart: 0, build: 2, dusk: 0, city: 0, fov: 15 },
  { az: -26, el: 8, dist: 90, y: 5.8, sx: 0.19, apart: 0, build: 3, dusk: 0, city: 0, fov: 15 },
  { az: -14, el: 3, dist: 72, y: 6.8, sx: 0.19, apart: 0, build: 4, dusk: 0, city: 0, fov: 15 },
  { az: -24, el: 2.4, dist: 92, y: 6.6, sx: 0.19, apart: 0, build: 5, dusk: 1, city: 1, fov: 25 },
];
/** Hours the visitor can choose for the street, on the scale from full daylight to deep night. */
const HOURS = { day: -1, sunset: 0, night: 1 };
export type TimeOfDay = keyof typeof HOURS;
/** Chapters that need special handling. */
const FLOORS = 1;
const APART = 2;

export interface PieceInfo {
  part: PartId;
  level: string;
  index: number;
  count: number;
  /** Width, height and depth of the modelled piece in metres. */
  size: [number, number, number];
}

export interface StageEvents {
  hover(info: PieceInfo | null, x: number, y: number): void;
  select(info: PieceInfo | null): void;
  /** Screen positions for the three dimension labels, or null to hide them. */
  dimensions(at: { x: number; y: number }[] | null): void;
  /** Current stop in the scroll story, whether the scene is dark enough for light text, and whether it is the street in daylight. */
  chapter(index: number, dusk: boolean, daylight: boolean): void;
  /** The floor being previewed and whether it is lifted open. */
  floor(level: number, open: boolean): void;
  /** Where the previewed floor meets the edge of the building on screen, or null when it should not be pointed at. */
  anchor(at: { x: number; y: number } | null): void;
  lost(): void;
}

const DAY = new THREE.Color(0xfaf6ef);
const DUSK = new THREE.Color(0x1f1b15);
const SUN_DAY = new THREE.Color(0xfff4e2);
const SUN_SET = new THREE.Color(0xffc794);
const SUN_DUSK = new THREE.Color(0x9a9cb4);
/** Outline round the piece under the pointer. */
const MARK = 0xef9f27;
/** A long lens keeps verticals upright, as in architectural photography. */
const FOV = 15;
const DROP = 34;
/** Bearing each of these faces, where it differs from the way it moves apart. */
const FACING: Partial<Record<PartId, number>> = { lift: 180, wardrobe: 90, stair: 0 };

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
  private readonly sun = new THREE.DirectionalLight();
  private readonly sky = new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 0.5);
  private readonly lamps: THREE.PointLight[] = [];
  private readonly floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
  private readonly band = new THREE.Group();
  private level = 2;
  private open = false;
  private readonly outline = new THREE.Group();
  private readonly dims: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly mark = new THREE.LineBasicMaterial({ color: MARK, toneMapped: false });
  private readonly edges = new Map<THREE.BufferGeometry, THREE.EdgesGeometry>();
  private readonly ray = new THREE.Raycaster();
  private readonly abort = new AbortController();
  private readonly resize: ResizeObserver;

  private width = 1;
  private height = 1;
  private stops: { top: number; hold: number }[] = [];
  private progress = 0;
  private settled = false;
  private dirty = true;
  private lastLayout = '';
  private chapterKey = '';
  private busy = 0;
  private frame = 16;

  /** Values animated by GSAP. */
  private readonly anim = { intro: 1, apart: 0, hour: 0, focus: 0, open: 0, floorY: LEVEL[2], up0: 0, up1: 0, up2: 0, up3: 0, up4: 0 };
  private readonly spin = { az: 0, el: 0, vaz: 0, vel: 0, zoom: 1 };
  private readonly pose: Pose = { ...POSES[0] };

  private hovered: Piece | null = null;
  private selected: Piece | null = null;
  private readonly focusBox = new THREE.Box3();
  private readonly focusCentre = new THREE.Vector3();
  private focusRadius = 1;
  private focusAz = 0;
  private dimPoints: THREE.Vector3[] = [];

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private pinch = 0;
  private lastMove = 0;
  private pendingHover: { x: number; y: number } | null = null;

  /**
   * Prepares everything, in steps with a pause between them so the loader can move, and resolves once
   * a complete frame has been drawn. Nothing is left to compile or upload when the page is revealed.
   */
  static async create(canvas: HTMLCanvasElement, sections: HTMLElement[], events: StageEvents, calm: boolean, step: (done: number) => void): Promise<Stage> {
    const pause = (done: number) => {
      step(done);
      return new Promise<void>((next) => setTimeout(next, 32));
    };
    await pause(1);
    const mats = createMaterials();
    await pause(2);
    const building = createBuilding(mats);
    await pause(3);
    const stage = new Stage(canvas, sections, events, calm, mats, building, new Surroundings());
    // Lets the graphics driver compile in the background where it can.
    await stage.renderer.compileAsync(stage.scene, stage.camera);
    stage.render();
    await pause(4);
    return stage;
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly sections: HTMLElement[],
    private readonly events: StageEvents,
    private readonly calm: boolean,
    private readonly mats: MaterialSet,
    private readonly building: Building,
    private readonly city: Surroundings,
  ) {
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.75 : 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.background = DAY.clone();

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(small ? 2048 : 4096);
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.radius = 2.5;
    this.scene.add(this.sun, this.sun.target, this.sky);

    // Lamps exist from the start at zero so nothing recompiles when dusk falls.
    for (const [x, y, z, range] of [[-1.2, 2.3, 2.2, 13], [2.6, 2.3, -2.4, 13], [-3.75, 5.3, 5.3, 5], [-3.75, 8.3, 5.3, 5], [-3.75, 11.3, 5.3, 5], [1.3, 12.7, 7.0, 7]]) {
      const lamp = new THREE.PointLight(0xffa850, 0, range, 1.6);
      lamp.position.set(x, y, z);
      this.lamps.push(lamp);
      this.scene.add(lamp);
    }

    this.scene.add(this.building.root);

    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ color: 0x2b1a05, opacity: 0.2 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor, this.outline, this.city.root, this.band);
    this.makeBand();

    const dimGeometry = new THREE.BufferGeometry();
    dimGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9 * 6), 3));
    this.dims = new THREE.LineSegments(dimGeometry, new THREE.LineBasicMaterial({ toneMapped: false }));
    this.dims.visible = false;
    this.dims.frustumCulled = false;
    this.scene.add(this.dims);

    this.listen();
    this.resize = new ResizeObserver(() => this.measure());
    this.resize.observe(document.documentElement);
    sections.forEach((s) => this.resize.observe(s));
    this.measure();

    // The first frame shows the finished building, so that every piece of it is ready.
    this.anim.intro = 5;
  }

  // ------------------------------------------------------------ Public API

  /** Starts drawing. The building goes up piece by piece, unless the visitor prefers less motion. */
  begin() {
    if (!this.calm) gsap.fromTo(this.anim, { intro: 1 }, { intro: 5, duration: 3.4, ease: 'power1.inOut', onUpdate: () => this.touch() });
    this.touch();
    gsap.ticker.add(this.tick);
  }

  /** 0 = standing, 1 = fully taken apart. Only has an effect while the hero is on screen. */
  setApart(value: number, animate = false) {
    gsap.killTweensOf(this.anim, 'apart');
    if (animate && !this.calm) gsap.to(this.anim, { apart: value, duration: 1.6, ease: 'power3.inOut', onUpdate: () => this.touch() });
    else this.anim.apart = value;
    this.touch();
  }

  /** Changes the hour on the street. Day to night passes through sunset on the way. */
  setTime(time: TimeOfDay) {
    const hour = HOURS[time];
    const duration = this.calm ? 0 : 1.3 * Math.abs(hour - this.anim.hour);
    gsap.to(this.anim, { hour, duration, ease: 'sine.inOut', overwrite: 'auto', onUpdate: () => this.touch() });
    this.touch();
  }

  /** Previews a floor; if one is already open, opens this one instead. */
  setFloor(level: number) {
    if (level === this.level) return;
    this.level = level;
    this.moveFloors();
  }

  /** Lifts everything above the chosen floor out of the way, or puts it back. */
  openFloor(open: boolean) {
    if (open === this.open) return;
    this.open = open;
    if (this.hovered) this.hover(null, 0, 0);
    Object.assign(this.spin, { vaz: 0, vel: 0 });
    gsap.to(this.spin, { az: 0, el: 0, duration: this.calm ? 0 : 0.8, ease: 'power2.out', onUpdate: () => this.touch() });
    this.moveFloors();
  }

  private moveFloors() {
    const up = (k: number) => (this.open && k > this.level ? 1 : 0);
    gsap.to(this.anim, {
      floorY: LEVEL[this.level], open: this.open ? 1 : 0, up0: up(0), up1: up(1), up2: up(2), up3: up(3), up4: up(4),
      duration: this.calm ? 0 : this.open || this.anim.open > 0 ? 1.5 : 0.35, ease: this.open || this.anim.open > 0 ? 'power2.inOut' : 'power3.out',
      overwrite: 'auto', onUpdate: () => this.touch(),
    });
    this.events.floor(this.level, this.open);
    this.touch();
  }

  /** A translucent band and outline that wraps the previewed floor. */
  private makeBand() {
    const g = new THREE.BoxGeometry(10.9, 2.96, 13.1).translate(0, 1.5, 0.32);
    const glow = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: MARK, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const line = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, toneMapped: false }));
    this.band.add(glow, line);
  }

  selectPart(part: PartId) {
    const piece = this.building.pieces.find((p) => p.part === part);
    if (piece) this.select(piece);
  }

  /** Next or previous piece in catalogue order. */
  step(direction: 1 | -1, order: readonly PartId[]) {
    if (!this.selected) return;
    const i = order.indexOf(this.selected.part);
    this.selectPart(order[(i + direction + order.length) % order.length]);
  }

  close() {
    if (this.selected) this.select(null);
  }

  dispose() {
    this.abort.abort();
    this.resize.disconnect();
    gsap.ticker.remove(this.tick);
    gsap.killTweensOf([this.anim, this.spin, this.mats.fade]);
    this.city.dispose();
    for (const o of this.band.children as (THREE.Mesh | THREE.LineSegments)[]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.edges.forEach((g) => g.dispose());
    this.building.dispose();
    this.mats.dispose();
    this.scene.environment?.dispose();
    this.floor.geometry.dispose();
    this.floor.material.dispose();
    this.dims.geometry.dispose();
    this.dims.material.dispose();
    this.mark.dispose();
    this.renderer.dispose();
  }

  // ------------------------------------------------------------ Selection

  private select(piece: Piece | null) {
    const previous = this.selected;
    if (previous === piece) return;
    this.hover(null, 0, 0);
    gsap.killTweensOf([this.anim, this.mats.fade], 'focus,value');
    // An unfinished intro would leave the piece in mid-air.
    if (piece && this.anim.intro < 5) {
      gsap.killTweensOf(this.anim, 'intro');
      this.anim.intro = 5;
    }
    if (previous) this.dress(previous, false);
    this.selected = piece;
    Object.assign(this.spin, { az: 0, el: 0, vaz: 0, vel: 0, zoom: 1 });
    this.canvas.style.touchAction = piece ? 'none' : 'pan-y';

    const time = this.calm ? 0 : 1;
    if (piece) {
      this.dress(piece, true);
      this.layout(true);
      this.measurePiece(piece);
      if (!previous) this.showOthers(true);
      gsap.to(this.mats.fade, {
        value: 0, duration: 0.55 * time, ease: 'power2.in', onUpdate: () => this.touch(),
        onComplete: () => { this.showOthers(false); this.placeSun(); this.touch(true); },
      });
      gsap.fromTo(this.anim, { focus: previous ? 0.72 : 0 }, { focus: 1, duration: 1.1 * time, ease: 'power3.inOut', onUpdate: () => this.touch() });
    } else {
      this.dims.visible = false;
      this.events.dimensions(null);
      this.showOthers(true);
      gsap.to(this.mats.fade, { value: 1, duration: 0.7 * time, ease: 'power2.out', onUpdate: () => this.touch() });
      gsap.to(this.anim, { focus: 0, duration: 1.0 * time, ease: 'power3.inOut', onUpdate: () => this.touch() });
    }
    this.touch(true);
    this.events.select(piece && this.info(piece));
  }

  private dress(piece: Piece, solo: boolean) {
    piece.object.visible = true;
    for (const child of piece.object.children as THREE.Mesh[]) {
      child.userData['base'] ??= child.material;
      const base = child.userData['base'] as THREE.Material;
      child.material = solo ? this.mats.solo(base) : base;
    }
    // Stepping from one piece to the next: the old one must leave with the rest.
    if (!solo && this.mats.fade.value === 0) piece.object.visible = false;
  }

  private showOthers(visible: boolean) {
    this.floor.visible = visible;
    for (const p of this.building.pieces) if (p !== this.selected) p.object.visible = visible;
    this.lastLayout = '';
  }

  private measurePiece(piece: Piece) {
    piece.object.updateWorldMatrix(true, true);
    this.focusBox.setFromObject(piece.object);
    this.focusBox.getCenter(this.focusCentre);
    this.focusRadius = this.focusBox.getSize(new THREE.Vector3()).length() / 2;
    // Look from the side the piece faces, a little off-axis.
    const { x, z } = piece.apart;
    this.focusAz = (FACING[piece.part] ?? (Math.abs(x) + Math.abs(z) > 1 ? THREE.MathUtils.radToDeg(Math.atan2(x, z)) : 0)) - 28;

    const b = this.focusBox;
    const g = Math.max(0.05, this.focusRadius * 0.09);
    const t = g * 0.35;
    const azimuth = THREE.MathUtils.degToRad(this.focusAz);
    // Dimension lines sit on the edges nearest the viewer.
    const xs = Math.sin(azimuth) >= 0 ? b.max.x + g : b.min.x - g;
    const zs = Math.cos(azimuth) >= 0 ? b.max.z + g : b.min.z - g;
    const zFar = Math.cos(azimuth) >= 0 ? b.min.z : b.max.z;
    const y = b.min.y - g * 0.4;
    const v = (px: number, py: number, pz: number) => new THREE.Vector3(px, py, pz);
    const lines: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
      [v(b.min.x, y, zs), v(b.max.x, y, zs), v(0, t, 0)],
      [v(xs, b.min.y, zFar), v(xs, b.max.y, zFar), v(t, 0, 0)],
      [v(xs, y, b.min.z), v(xs, y, b.max.z), v(0, t, 0)],
    ];
    const pts: number[] = [];
    this.dimPoints = [];
    for (const [a, c, tick] of lines) {
      pts.push(...a.toArray(), ...c.toArray());
      for (const p of [a, c]) pts.push(...p.clone().add(tick).toArray(), ...p.clone().sub(tick).toArray());
      this.dimPoints.push(a.clone().lerp(c, 0.5));
    }
    // Labels follow the piece's own width and depth, which trade places when it is turned sideways.
    if (Math.abs(Math.sin(piece.object.rotation.y)) > 0.5) this.dimPoints.reverse();
    const attribute = this.dims.geometry.getAttribute('position') as THREE.BufferAttribute;
    attribute.copyArray(pts);
    attribute.needsUpdate = true;
  }

  private info(piece: Piece): PieceInfo {
    const local = new THREE.Box3();
    for (const child of piece.object.children as THREE.Mesh[]) if (child.geometry.boundingBox) local.union(child.geometry.boundingBox);
    const s = local.getSize(new THREE.Vector3());
    return { part: piece.part, level: LEVEL_NAME[piece.level], index: piece.index, count: piece.count, size: [s.x, s.y, s.z] };
  }

  /** Draws an outline round the piece under the pointer. */
  private hover(piece: Piece | null, x: number, y: number) {
    if (piece !== this.hovered) {
      this.hovered = piece;
      this.outline.clear();
      if (piece && piece.part !== 'tree' && piece.part !== 'planter') {
        for (const mesh of piece.object.children as THREE.Mesh[]) {
          let g = this.edges.get(mesh.geometry);
          if (!g) this.edges.set(mesh.geometry, (g = new THREE.EdgesGeometry(mesh.geometry, 40)));
          this.outline.add(new THREE.LineSegments(g, this.mark));
        }
        this.outline.position.copy(piece.object.position);
        this.outline.rotation.copy(piece.object.rotation);
      }
      this.canvas.style.cursor = piece ? 'pointer' : 'grab';
      this.touch();
    }
    this.events.hover(piece && this.info(piece), x, y);
  }

  private cast(x: number, y: number): THREE.Intersection | undefined {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera);
    return this.ray.intersectObjects(this.building.root.children.filter((o) => o.visible), true)[0];
  }

  private pick(x: number, y: number): Piece | null {
    return (this.cast(x, y)?.object.userData['piece'] as Piece | undefined) ?? null;
  }

  /** Which floor is under the pointer, judged by height so any piece will do. */
  private pickFloor(x: number, y: number): number | null {
    const hit = this.cast(x, y);
    if (!hit) return null;
    let level = 0;
    while (level < 4 && hit.point.y >= LEVEL[level + 1]) level++;
    return level;
  }

  /** True while the building is being chosen from floor by floor, rather than piece by piece. */
  private get choosing(): boolean {
    return !this.open && !this.selected && Math.abs(this.progress - FLOORS) < 0.4;
  }

  // ------------------------------------------------------------ Input

  private listen() {
    const { signal } = this.abort;
    const c = this.canvas;
    c.style.touchAction = 'pan-y';
    c.style.cursor = 'grab';

    c.addEventListener('pointerdown', (e) => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) this.moved = 0;
      this.pinch = 0;
      c.setPointerCapture(e.pointerId);
    }, { signal });

    c.addEventListener('pointermove', (e) => {
      const last = this.pointers.get(e.pointerId);
      if (!last) {
        if (e.pointerType === 'mouse' && !this.selected) this.pendingHover = { x: e.clientX, y: e.clientY };
        return;
      }
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      this.moved += Math.abs(dx) + Math.abs(dy);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2 && this.selected) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch) this.zoom(this.pinch / d);
        this.pinch = d;
        return;
      }
      if (this.moved > 6) {
        if (this.hovered) this.hover(null, 0, 0);
        c.style.cursor = 'grabbing';
        this.spin.vaz = -dx * 0.28;
        this.spin.vel = dy * 0.2;
        this.lastMove = performance.now();
        this.turn(1);
      }
    }, { signal });

    const up = (e: PointerEvent, cancelled: boolean) => {
      if (!this.pointers.delete(e.pointerId)) return;
      c.style.cursor = 'grab';
      // Glide on only after a flick, and gently: a paused hand means "stay here".
      const flick = performance.now() - this.lastMove < 60;
      this.spin.vaz = flick ? THREE.MathUtils.clamp(this.spin.vaz, -2.5, 2.5) : 0;
      this.spin.vel = flick ? THREE.MathUtils.clamp(this.spin.vel, -1.5, 1.5) : 0;
      if (!cancelled && this.moved <= 6 && !this.pointers.size && !this.selected) {
        if (this.choosing) {
          const level = this.pickFloor(e.clientX, e.clientY);
          // With a finger there is no hover, so the first tap previews and the second opens.
          if (level === null) return;
          const known = level === this.level;
          this.setFloor(level);
          if (known || e.pointerType === 'mouse') this.openFloor(true);
          return;
        }
        const piece = this.pick(e.clientX, e.clientY);
        if (piece) this.select(piece);
      }
    };
    c.addEventListener('pointerup', (e) => up(e, false), { signal });
    c.addEventListener('pointercancel', (e) => up(e, true), { signal });
    c.addEventListener('pointerleave', () => { this.pendingHover = null; if (this.hovered) this.hover(null, 0, 0); }, { signal });
    c.addEventListener('wheel', (e) => {
      if (!this.selected) return;
      e.preventDefault();
      this.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022));
    }, { signal, passive: false });
    c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.events.lost(); }, { signal });
    window.addEventListener('scroll', () => this.touch(), { signal, passive: true });
  }

  private zoom(factor: number) {
    this.spin.zoom = Math.max(0.35, Math.min(1.8, this.spin.zoom * factor));
    this.touch();
  }

  private turn(scale: number) {
    this.spin.az += this.spin.vaz * scale;
    const el = this.pose.el;
    this.spin.el = Math.max(-el + (this.selected ? -40 : 1), Math.min(80 - el, this.spin.el + this.spin.vel * scale));
    this.touch();
  }

  // ------------------------------------------------------------ Frame

  private touch(shadows = false) {
    this.dirty = true;
    if (shadows) this.renderer.shadowMap.needsUpdate = true;
  }

  private measure() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      this.renderer.setSize(w, h, false);
    }
    const y = window.scrollY;
    this.stops = this.sections.map((s) => {
      const r = s.getBoundingClientRect();
      return { top: r.top + y, hold: Math.max(0, r.height - h) };
    });
    this.touch();
  }

  /** Scroll position as a chapter number: whole while a section is held, fractional in between. */
  private scrollTarget(): number {
    const y = window.scrollY;
    const n = this.stops.length;
    for (let i = n - 1; i > 0; i--) {
      if (y >= this.stops[i].top) return i;
      const leave = this.stops[i - 1].top + this.stops[i - 1].hold;
      if (y > leave) return i - 1 + (y - leave) / Math.max(1, this.stops[i].top - leave);
    }
    return 0;
  }

  private readonly tick = (_time: number, delta: number) => {
    const dt = Math.min(delta, 60) / 1000;
    if (this.pendingHover && !this.pointers.size) {
      const { x, y } = this.pendingHover;
      this.pendingHover = null;
      if (this.choosing) {
        const level = this.pickFloor(x, y);
        this.canvas.style.cursor = level === null ? 'grab' : 'pointer';
        if (level !== null) this.setFloor(level);
      } else if (!this.selected && this.anim.intro >= 5) this.hover(this.pick(x, y), x, y);
    }

    if (!this.selected) {
      const target = this.scrollTarget();
      const gap = target - this.progress;
      if (!this.settled || this.calm) this.progress = target;
      else if (Math.abs(gap) > 0.0005) {
        this.progress += gap * (1 - Math.exp(-dt * 7));
        if (this.hovered) this.hover(null, 0, 0);
        this.touch();
      } else this.progress = target;
      this.settled = true;
      if (this.open && Math.abs(target - FLOORS) > 0.3) this.openFloor(false);
      // Turning the model is a detour: scrolling on brings it back to its place.
      if (Math.abs(gap) > 0.01) {
        const k = Math.exp(-dt * 4);
        this.spin.az *= k;
        this.spin.el *= k;
      }
    }
    if (!this.pointers.size && Math.abs(this.spin.vaz) + Math.abs(this.spin.vel) > 0.01) {
      const k = this.calm ? 0 : Math.exp(-dt * 6);
      this.spin.vaz *= k;
      this.spin.vel *= k;
      // Scaled by time so the glide is the same on 60 Hz and 120 Hz screens.
      this.turn(dt * 60);
    }
    if (!this.dirty) {
      this.busy = 0;
      return;
    }
    this.dirty = false;
    this.pace(delta);
    this.render();
  };

  /** On slower phones, trades a little sharpness for smooth movement. */
  private pace(delta: number) {
    // Only frames that follow one another say anything about speed.
    if (++this.busy < 3 || delta > 250) return;
    this.frame += (delta - this.frame) * 0.08;
    const ratio = this.renderer.getPixelRatio();
    if (this.frame < 27 || this.busy < 24 || ratio <= 1) return;
    this.renderer.setPixelRatio(Math.max(1, ratio * 0.8));
    this.renderer.setSize(this.width, this.height, false);
    this.frame = 16;
    this.busy = 0;
  }

  private render() {
    const i = Math.min(Math.floor(this.progress), POSES.length - 2);
    const t = this.calm ? Math.round(this.progress - i) : ease(clamp01(this.progress - i));
    const a = POSES[i];
    const b = POSES[i + 1];
    const p = this.pose;
    for (const key of Object.keys(p) as (keyof Pose)[]) p[key] = a[key] + (b[key] - a[key]) * t;

    // The chosen hour belongs to the opening street. The last chapter is always the evening the lights come on.
    const hour = this.progress < 3 ? this.anim.hour : 0;
    const duskAt = (k: number) => (k > FLOORS ? POSES[k].dusk : THREE.MathUtils.lerp(POSES[k].dusk, hour > 0 ? 1 : 0, Math.abs(hour)));
    p.dusk = THREE.MathUtils.lerp(duskAt(i), duskAt(i + 1), t);

    // Taken apart by hand: stand further back, and leave room for the slider below.
    const manual = this.anim.apart * clamp01(1 - this.progress * 1.6);
    if (manual > p.apart) {
      const k = clamp01((manual - p.apart) / (1 - p.apart || 1));
      p.city *= 1 - k;
      p.dusk *= 1 - k;
      p.fov += (15 - p.fov) * k;
      p.dist += (208 - p.dist) * k;
      p.y += (10.4 - p.y) * k;
      p.el += (POSES[APART].el - p.el) * k;
      p.apart = manual;
    }
    p.build = Math.min(p.build, this.anim.intro);
    // A single piece is always shown in daylight; dark steel would vanish at dusk.
    p.dusk *= 1 - this.anim.focus;
    p.city *= 1 - this.anim.focus;
    // Looking down into an open floor.
    const o = this.anim.open;
    p.el += (this.level === 4 ? 24 - p.el : 43 - p.el) * o;
    p.y += (this.anim.floorY + 0.6 - p.y) * o;
    p.dist += (92 - p.dist) * o;
    p.dusk *= 1 - o * 0.6;

    if (!this.selected || !this.lastLayout) this.layout();
    this.light(p.dusk, p.city, hour);
    this.aim(p);
    this.city.update(this.camera, p.city, clamp01((p.dusk - 0.5) * 2), hour);
    this.pointAtFloor();
    this.renderer.render(this.scene, this.camera);

    const daylight = p.city > 0.5 && hour < -0.5;
    const dark = !daylight && (p.city > 0.5 || p.dusk > 0.5);
    const key = `${Math.round(this.progress)}${dark}${daylight}`;
    if (key !== this.chapterKey) {
      this.chapterKey = key;
      this.events.chapter(Math.round(this.progress), dark, daylight);
    }
  }

  private pointAtFloor() {
    const near = clamp01(1 - Math.abs(this.progress - FLOORS) * 3) * (1 - this.anim.focus) * (1 - this.anim.open);
    this.band.visible = near > 0.01;
    this.band.position.y = this.anim.floorY;
    const [glow, line] = this.band.children as [THREE.Mesh<THREE.BufferGeometry, THREE.Material>, THREE.LineSegments<THREE.BufferGeometry, THREE.Material>];
    glow.material.opacity = near * 0.2;
    line.material.opacity = near * 0.9;
    if (near < 0.6) {
      this.events.anchor(null);
      return;
    }
    // The rightmost corner of the band, whichever that is from here.
    let best = { x: -Infinity, y: 0 };
    for (const x of [-5.45, 5.45]) for (const z of [-6.23, 6.87]) {
      const n = new THREE.Vector3(x, this.anim.floorY + 1.5, z).project(this.camera);
      const at = { x: (n.x * 0.5 + 0.5) * this.width, y: (0.5 - n.y * 0.5) * this.height };
      if (at.x > best.x) best = at;
    }
    this.events.anchor(best);
  }

  /** Puts every piece where the current mix of "built" and "apart" says it should be. */
  private layout(force = false) {
    const { build, apart } = this.pose;
    const a = this.anim;
    const up = [a.up0, a.up1, a.up2, a.up3, a.up4];
    const key = `${build.toFixed(4)}|${apart.toFixed(4)}|${up.map((u) => u.toFixed(4))}`;
    if (key === this.lastLayout && !force) return;
    this.lastLayout = key;
    const alone = this.alone;
    for (const p of this.building.pieces) {
      const arrive = p.stage === 0 ? 1 : clamp01((build - (p.stage - 1) - p.order * 0.72) / 0.28);
      // Dissolved pieces must be truly hidden, or they would still shade the one being inspected.
      p.object.visible = p === this.selected || (arrive > 0 && !alone);
      const fall = 1 - arrive;
      p.object.position.copy(p.home).addScaledVector(p.apart, apart);
      // The elevation frame spans three floors, and the parking lights hang from the slab above.
      const raised = up[p.part === 'frame' ? 3 : p.part === 'light' && p.level === 0 ? 1 : p.level];
      if (raised > 0.995 && p !== this.selected) p.object.visible = false;
      p.object.position.y += (fall * fall + raised * raised) * DROP;
    }
    this.floor.position.y = -1.96 - 2.4 * apart;
    this.sun.target.position.set(0, 5 + apart * 7, 0);
    const reach = 17 + apart * 13;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -reach;
    cam.right = cam.top = reach;
    cam.near = 10;
    cam.far = 130;
    cam.updateProjectionMatrix();
    this.placeSun();
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** True once everything except the inspected piece has dissolved. */
  private get alone(): boolean {
    return !!this.selected && this.mats.fade.value === 0;
  }

  /** Over the viewer's left shoulder: fixed for the building, following the camera for a single piece. */
  private placeSun() {
    const bearing = THREE.MathUtils.degToRad(this.alone ? this.focusAz - 14 : -34);
    this.sun.position.set(Math.sin(bearing) * 46, 40, Math.cos(bearing) * 46).add(this.sun.target.position);
  }

  private light(dusk: number, city: number, hour: number) {
    (this.scene.background as THREE.Color).copy(DAY).lerp(DUSK, dusk);
    this.scene.environmentIntensity = 0.62 - dusk * 0.47;
    this.sun.color.copy(SUN_DAY).lerp(SUN_SET, city * clamp01(1 + hour)).lerp(SUN_DUSK, clamp01(dusk * 2 - 1));
    this.sun.intensity = 2.7 - dusk * 2.15;
    this.sky.intensity = 0.5 - dusk * 0.32;
    this.floor.visible = city < 0.98 && !this.alone;
    this.floor.material.opacity = (0.2 + dusk * 0.2) * (1 - city);
    // Dimension lines take the colour of the main text, so they read on either background.
    this.dims.material.color.copy(DUSK).lerp(DAY, dusk);
    this.mats.setLamps(dusk);
    this.lamps.forEach((l, i) => (l.intensity = dusk * (i < 2 ? 42 : i < 5 ? 11 : 16)));
  }

  private aim(p: Pose) {
    const aspect = this.width / this.height;
    const narrow = aspect < 1;
    // Keep the whole building in frame on tall screens, above the words.
    const fit = narrow ? Math.max(1.35, 0.76 / aspect) : Math.max(1, 1.3 / aspect);
    const f = this.anim.focus;
    const mix = (from: number, to: number) => from + (to - from) * f;

    const fov = mix(p.fov, FOV);
    const lens = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) / Math.tan(THREE.MathUtils.degToRad(p.fov / 2));
    const half = Math.sin(THREE.MathUtils.degToRad(FOV / 2));
    const focusFit = Math.max(1, (narrow ? 0.9 : 1.25) / aspect);
    const focusDist = Math.max(1.6, (this.focusRadius / half) * 1.22 * focusFit);
    const az = THREE.MathUtils.degToRad(mix(p.az, this.focusAz) + this.spin.az);
    const el = THREE.MathUtils.degToRad(mix(p.el, 16) + this.spin.el);
    // Distances span orders of magnitude, so ease them geometrically.
    const dist = Math.exp(mix(Math.log(p.dist * fit * lens), Math.log(focusDist))) * this.spin.zoom;
    const look = new THREE.Vector3(0, p.y, 0).lerp(this.focusCentre, f);

    this.camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(look);
    this.camera.near = Math.max(0.05, dist * 0.04);
    this.camera.far = dist + (p.city > 0 ? 1700 : 220);
    this.camera.fov = fov;
    this.camera.aspect = aspect;
    const sx = narrow ? 0 : mix(p.sx, 0.13);
    const sy = narrow ? mix(0.17, 0.17) : 0;
    this.camera.setViewOffset(this.width, this.height, -sx * this.width, sy * this.height, this.width, this.height);
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld();

    this.dims.visible = !!this.selected && f > 0.9;
    if (this.dims.visible) {
      this.events.dimensions(this.dimPoints.map((point) => {
        const n = point.clone().project(this.camera);
        return { x: (n.x * 0.5 + 0.5) * this.width, y: (0.5 - n.y * 0.5) * this.height };
      }));
    }
  }
}
