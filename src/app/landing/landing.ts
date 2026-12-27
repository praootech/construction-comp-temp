import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal, viewChild, viewChildren,
} from '@angular/core';
import { SITE } from '../content/site';
import { PARTS, PART_BY_ID, PART_GROUPS, type PartId } from '../content/parts';
import { FLOORS } from '../content/floors';
import type { PieceInfo, Stage, TimeOfDay } from '../three/stage';

const ORDER = PARTS.map((p) => p.id);

/** 0.23 -> "230 mm", 12.4 -> "12.4 m", the way sizes are read out on site. */
export function formatSize(metres: number): string {
  return metres < 1 ? `${Math.max(1, Math.round(metres * 1000))} mm` : `${metres.toFixed(2).replace(/\.?0+$/, '')} m`;
}

/** The loader lives in index.html. Each finished step adds a storey to it. */
function loaderStep(step: number) {
  document.getElementById('loader')?.setAttribute('data-step', String(step));
}

function liftLoader() {
  const loader = document.getElementById('loader');
  if (!loader) return;
  loader.classList.add('done');
  setTimeout(() => loader.remove(), 550);
}

@Component({
  selector: 'app-landing',
  templateUrl: './landing.html',
  styleUrl: './landing.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.dusk]': 'dusk()', '[class.daylight]': 'daylight()', '[class.inspecting]': '!!selected()', '(document:keydown)': 'onKey($event)' },
})
export class Landing {
  protected readonly site = SITE;
  protected readonly groups = PART_GROUPS.map((name) => ({ name, parts: PARTS.filter((p) => p.group === name) }));

  protected readonly floors = [...FLOORS].reverse();
  protected readonly level = signal(2);
  protected readonly floorOpen = signal(false);
  protected readonly anchor = signal<{ x: number; y: number } | null>(null);
  protected readonly floor = computed(() => FLOORS[this.level()]);

  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly apart = signal(0);
  protected readonly dusk = signal(false);
  protected readonly daylight = signal(false);
  protected readonly times: { id: TimeOfDay; name: string }[] = [{ id: 'day', name: 'Day' }, { id: 'sunset', name: 'Sunset' }, { id: 'night', name: 'Night' }];
  protected readonly time = signal<TimeOfDay>('sunset');
  /** Far enough down the page for a way back up to be useful. */
  protected readonly scrolled = signal(false);
  protected readonly selected = signal<PieceInfo | null>(null);
  protected readonly hovered = signal<{ name: string; level: string; x: number; y: number } | null>(null);
  protected readonly dimensions = signal<{ x: number; y: number }[] | null>(null);

  protected readonly detail = computed(() => {
    const s = this.selected();
    if (!s) return null;
    return {
      ...PART_BY_ID[s.part],
      size: s.size.map(formatSize),
      where: s.count > 1 ? `${s.level}, ${s.index} of ${s.count}` : s.level,
    };
  });

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  private readonly chapters = viewChildren<ElementRef<HTMLElement>>('chapter');
  private readonly destroyRef = inject(DestroyRef);
  private stage: Stage | null = null;
  private opener: HTMLElement | null = null;

  constructor() {
    afterNextRender(() => {
      this.watchScroll();
      void this.start();
    });
  }

  private watchScroll() {
    // Listens directly, so scrolling only refreshes the page when the answer changes.
    const check = () => this.scrolled.set(window.scrollY > window.innerHeight * 0.6);
    window.addEventListener('scroll', check, { passive: true });
    this.destroyRef.onDestroy(() => window.removeEventListener('scroll', check));
    check();
  }

  private async start() {
    let destroyed = false;
    this.destroyRef.onDestroy(() => {
      destroyed = true;
      this.stage?.dispose();
      document.documentElement.classList.remove('locked');
    });
    try {
      // three.js is only fetched here, so the words are readable before the model arrives.
      loaderStep(1);
      const { Stage } = await import('../three/stage');
      if (destroyed) return;
      const stage = await Stage.create(
        this.canvas().nativeElement,
        this.chapters().map((c) => c.nativeElement),
        {
          hover: (info, x, y) => this.hovered.set(info && { name: PART_BY_ID[info.part].name, level: info.level, x, y }),
          select: (info) => this.onSelect(info),
          dimensions: (at) => this.dimensions.set(at),
          chapter: (_index, dusk, daylight) => {
            this.dusk.set(dusk);
            this.daylight.set(daylight);
          },
          floor: (level, open) => {
            this.level.set(level);
            this.floorOpen.set(open);
          },
          anchor: (at) => {
            if (at || this.anchor()) this.anchor.set(at);
          },
          lost: () => this.state.set('failed'),
        },
        matchMedia('(prefers-reduced-motion: reduce)').matches,
        // Its four steps follow the download, which was the first.
        (step) => loaderStep(step + 1),
      );
      if (destroyed) {
        stage.dispose();
        return;
      }
      this.stage = stage;
      this.state.set('ready');
      stage.begin();
    } catch (error) {
      console.error('The 3D model could not start.', error);
      this.state.set('failed');
    } finally {
      liftLoader();
    }
  }

  private onSelect(info: PieceInfo | null) {
    const wasOpen = !!this.selected();
    if (info && !wasOpen) this.opener = document.activeElement as HTMLElement | null;
    this.selected.set(info);
    document.documentElement.classList.toggle('locked', !!info);
    // Wait for the panel to appear, or for the page to stop being inert.
    setTimeout(() => {
      if (info) {
        if (!wasOpen) this.panel()?.nativeElement.focus({ preventScroll: true });
      } else this.opener?.focus({ preventScroll: true });
    });
  }

  protected slide(event: Event) {
    const value = Number((event.target as HTMLInputElement).value) / 100;
    this.apart.set(value);
    this.stage?.setApart(value);
  }

  protected toggleApart() {
    const value = this.apart() > 0.5 ? 0 : 1;
    this.apart.set(value);
    this.stage?.setApart(value, true);
  }

  protected pickTime(time: TimeOfDay) {
    this.time.set(time);
    this.stage?.setTime(time);
  }

  protected pickFloor(level: number) {
    if (level >= 0 && level < FLOORS.length) this.stage?.setFloor(level);
  }

  protected toggleFloor() {
    this.stage?.openFloor(!this.floorOpen());
  }

  protected open(part: string) {
    if (part) this.stage?.selectPart(part as PartId);
  }

  protected choose(event: Event) {
    const select = event.target as HTMLSelectElement;
    this.open(select.value);
    select.value = '';
  }

  protected step(direction: 1 | -1) {
    this.stage?.step(direction, ORDER);
  }

  protected close() {
    this.stage?.close();
  }

  protected onKey(event: KeyboardEvent) {
    if (!this.selected()) {
      if (event.key === 'Escape' && this.floorOpen()) this.stage?.openFloor(false);
      return;
    }
    if (event.key === 'Escape') this.close();
    else if (event.key === 'ArrowRight') this.step(1);
    else if (event.key === 'ArrowLeft') this.step(-1);
  }
}
