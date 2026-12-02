import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { READER_GUIDE } from '../../data/reader-guide';

const MARGIN = 16;
const GAP = 14;
const RING_PAD = 4;

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface Placement {
  top: number;
  left: number;
  width: number;
  /** Arrow centre from the bubble's left edge, or null for no arrow. */
  arrowX: number | null;
  arrowSide: 'top' | 'bottom';
  ring: Box | null;
}

/**
 * Coach-mark tour: highlights the real control for each step and shows a small bubble next to it.
 * Positions are computed from getBoundingClientRect and always clamped inside the viewport.
 * Closes with `done` (finished or skipped).
 */
@Component({
  selector: 'app-reader-tour',
  imports: [MatButtonModule],
  template: `
    @if (place().ring; as ring) {
      <div
        class="ring"
        aria-hidden="true"
        [style.top.px]="ring.top"
        [style.left.px]="ring.left"
        [style.width.px]="ring.width"
        [style.height.px]="ring.height"
      ></div>
    } @else {
      <div class="dim" aria-hidden="true"></div>
    }
    <section
      #bubble
      class="bubble"
      role="dialog"
      aria-labelledby="tour-title"
      tabindex="-1"
      [class.arrow-top]="place().arrowX !== null && place().arrowSide === 'top'"
      [class.arrow-bottom]="place().arrowX !== null && place().arrowSide === 'bottom'"
      [style.top.px]="place().top"
      [style.left.px]="place().left"
      [style.width.px]="place().width"
      [style.--arrow-x.px]="place().arrowX"
    >
      <div class="head">
        <span>Reader guide</span>
        <span aria-live="polite">{{ index() + 1 }} of {{ total }}</span>
      </div>
      <h2 id="tour-title">{{ step().text }}</h2>
      @if (step().detail; as detail) {
        <p>{{ detail }}</p>
      }
      <div class="foot">
        <button type="button" class="skip" (click)="done.emit()">Skip</button>
        <span class="spacer"></span>
        <button mat-stroked-button type="button" (click)="back()" [disabled]="index() === 0">
          Back
        </button>
        <button mat-flat-button type="button" class="primary" (click)="next()">
          {{ last() ? 'Done' : 'Next' }}
        </button>
      </div>
    </section>
  `,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      z-index: 1000;
      pointer-events: none;
    }
    .dim {
      position: fixed;
      inset: 0;
      background: rgba(26, 23, 22, 0.45);
    }
    .ring {
      position: fixed;
      border-radius: 14px;
      outline: 3px solid var(--tq-red, #c0392b);
      outline-offset: 0;
      box-shadow: 0 0 0 100vmax rgba(26, 23, 22, 0.45);
      transition:
        top 0.2s,
        left 0.2s,
        width 0.2s,
        height 0.2s;
    }
    .bubble {
      position: fixed;
      box-sizing: border-box;
      max-width: calc(100vw - 32px);
      padding: 14px 16px 10px;
      background: #fffbf5;
      border-radius: 18px;
      box-shadow:
        0 10px 30px rgba(26, 23, 22, 0.28),
        0 2px 6px rgba(26, 23, 22, 0.16);
      pointer-events: auto;
      outline: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
      color: #1a1716;
    }
    .bubble::after {
      content: '';
      position: absolute;
      left: var(--arrow-x, 0px);
      width: 16px;
      height: 16px;
      margin-left: -8px;
      background: #fffbf5;
      transform: rotate(45deg);
      display: none;
    }
    .bubble.arrow-top::after {
      display: block;
      top: -7px;
      border-radius: 4px 0 0 0;
    }
    .bubble.arrow-bottom::after {
      display: block;
      bottom: -7px;
      border-radius: 0 0 4px 0;
    }
    .head {
      display: flex;
      justify-content: space-between;
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--tq-muted, #6b625c);
    }
    h2 {
      margin: 0;
      font-size: 1.15rem;
      line-height: 1.25;
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    p {
      margin: 0;
      font-size: 0.95rem;
      line-height: 1.45;
      color: var(--tq-muted, #6b625c);
    }
    .foot {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 4px;
      button[mat-stroked-button],
      button[mat-flat-button] {
        height: 40px;
        min-width: 0;
        padding: 0 14px;
      }
    }
    .spacer {
      flex: 1;
    }
    .skip {
      min-height: 44px;
      padding: 0 4px;
      border: 0;
      background: none;
      font: inherit;
      font-size: 0.9rem;
      font-weight: 600;
      color: var(--tq-muted, #6b625c);
      text-decoration: underline;
      cursor: pointer;
    }
  `,
  host: {
    '(document:keydown.escape)': 'done.emit()',
    '(document:keydown.arrowright)': 'next()',
    '(document:keydown.arrowleft)': 'back()',
    '(window:resize)': 'schedule()',
    '(window:orientationchange)': 'schedule()',
    '(window:scroll)': 'schedule()',
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReaderTour {
  readonly done = output<void>();

  protected readonly total = READER_GUIDE.length;
  protected readonly index = signal(0);
  protected readonly step = computed(() => READER_GUIDE[this.index()]);
  protected readonly last = computed(() => this.index() === this.total - 1);
  protected readonly place = signal<Placement>({
    top: MARGIN,
    left: MARGIN,
    width: 320,
    arrowX: null,
    arrowSide: 'top',
    ring: null,
  });

  private readonly bubble = viewChild.required<ElementRef<HTMLElement>>('bubble');
  private readonly zone = inject(NgZone);
  private raf = 0;
  private settleUntil = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => cancelAnimationFrame(this.raf));
    // Scrolling inside any container (not only the window) also moves targets.
    const onScroll = () => this.schedule();
    document.addEventListener('scroll', onScroll, true);
    destroyRef.onDestroy(() => document.removeEventListener('scroll', onScroll, true));
    afterNextRender(() => {
      this.bubble().nativeElement.focus({ preventScroll: true });
      this.goTo();
    });
  }

  protected back(): void {
    if (this.index() === 0) return;
    this.index.update((i) => i - 1);
    this.goTo();
  }

  protected next(): void {
    if (this.last()) {
      this.done.emit();
      return;
    }
    this.index.update((i) => i + 1);
    this.goTo();
  }

  /** Scrolls the new step's target into view, then keeps re-placing while the scroll settles. */
  private goTo(): void {
    const target = this.findTarget();
    if (target) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    }
    this.settleUntil = performance.now() + 900;
    this.schedule();
  }

  protected schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.compute();
      if (performance.now() < this.settleUntil) this.schedule();
    });
  }

  private findTarget(): HTMLElement | null {
    for (const selector of this.step().targets) {
      const el = document.querySelector<HTMLElement>(selector);
      if (el) return el;
    }
    return null;
  }

  private compute(): void {
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.max(120, Math.min(320, vw - 2 * MARGIN));
    const bubbleEl = this.bubble().nativeElement;
    // Width is set from the signal; measure the height at that width.
    bubbleEl.style.width = `${width}px`;
    const bh = bubbleEl.offsetHeight;
    const clampLeft = (x: number) => Math.min(Math.max(x, MARGIN), Math.max(MARGIN, vw - MARGIN - width));
    const clampTop = (y: number) => Math.min(Math.max(y, MARGIN), Math.max(MARGIN, vh - MARGIN - bh));

    const target = this.findTarget();
    let next: Placement;
    if (!target) {
      next = {
        top: clampTop((vh - bh) / 2),
        left: clampLeft((vw - width) / 2),
        width,
        arrowX: null,
        arrowSide: 'top',
        ring: null,
      };
    } else {
      const r = target.getBoundingClientRect();
      const ring: Box = {
        top: r.top - RING_PAD,
        left: r.left - RING_PAD,
        width: r.width + 2 * RING_PAD,
        height: r.height + 2 * RING_PAD,
      };
      const below = r.bottom + RING_PAD + GAP;
      const above = r.top - RING_PAD - GAP - bh;
      const left = clampLeft(r.left + r.width / 2 - width / 2);
      const centreX = r.left + r.width / 2;
      const arrowX = Math.min(Math.max(centreX - left, 28), width - 28);
      if (below + bh <= vh - MARGIN) {
        next = { top: below, left, width, arrowX, arrowSide: 'top', ring };
      } else if (above >= MARGIN) {
        next = { top: above, left, width, arrowX, arrowSide: 'bottom', ring };
      } else {
        // Target too tall for either side: dock the bubble at whichever viewport edge has more room.
        const dockBottom = vh - r.bottom <= r.top ? false : true;
        next = {
          top: clampTop(dockBottom ? vh - MARGIN - bh : MARGIN),
          left,
          width,
          arrowX: null,
          arrowSide: 'top',
          ring,
        };
      }
    }
    const prev = this.place();
    if (JSON.stringify(prev) !== JSON.stringify(next)) {
      this.zone.run(() => this.place.set(next));
    }
  }
}
