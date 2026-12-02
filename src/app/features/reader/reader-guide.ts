import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { READER_GUIDE } from '../../data/reader-guide';

/** A short step-by-step guide shown on a playing card. Closes with `done` (finished or skipped). */
@Component({
  selector: 'app-reader-guide',
  imports: [MatButtonModule],
  template: `
    <div class="backdrop" (click)="done.emit()" aria-hidden="true"></div>
    <section
      class="tq-playing-card paper card"
      role="dialog"
      aria-modal="true"
      aria-label="Reader guide"
      (keydown.escape)="done.emit()"
    >
      <div class="tq-card-head">
        <span>Reader guide</span>
        <span aria-live="polite">{{ index() + 1 }} of {{ total }}</span>
      </div>
      <div class="body">
        <h2>{{ step().text }}</h2>
        @if (step().detail; as detail) {
          <p>{{ detail }}</p>
        }
      </div>
      <div class="foot">
        <div class="buttons">
          <button mat-stroked-button type="button" (click)="back()" [disabled]="index() === 0">
            Back
          </button>
          <button mat-flat-button type="button" class="primary" (click)="next()">
            {{ last() ? 'Done' : 'Next' }}
          </button>
        </div>
        @if (!last()) {
          <button type="button" class="skip" (click)="done.emit()">Skip guide</button>
        } @else {
          <span class="skip-gap"></span>
        }
      </div>
    </section>
  `,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      z-index: 1000;
      display: grid;
      place-items: center;
      padding: 16px;
    }
    .backdrop {
      position: absolute;
      inset: 0;
      background: rgba(26, 23, 22, 0.5);
    }
    .card {
      position: relative;
      width: min(330px, 100%);
      max-height: 100%;
    }
    .body {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 12px;
      padding: 8px 0;
    }
    h2 {
      margin: 0;
      font-size: 1.5rem;
      line-height: 1.2;
      font-weight: 800;
      letter-spacing: -0.02em;
    }
    p {
      margin: 0;
      font-size: 1rem;
      line-height: 1.5;
      color: var(--tq-muted);
    }
    .foot {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
    }
    .buttons {
      display: flex;
      gap: 10px;
      width: 100%;
      button {
        flex: 1;
        height: 46px;
      }
    }
    .skip {
      min-height: 44px;
      padding: 0 12px;
      border: 0;
      background: none;
      font: inherit;
      font-size: 0.9rem;
      font-weight: 600;
      color: var(--tq-muted);
      text-decoration: underline;
      cursor: pointer;
    }
    .skip-gap {
      min-height: 44px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReaderGuide {
  readonly done = output<void>();

  protected readonly total = READER_GUIDE.length;
  protected readonly index = signal(0);
  protected readonly step = computed(() => READER_GUIDE[this.index()]);
  protected readonly last = computed(() => this.index() === this.total - 1);

  constructor() {
    // Put keyboard focus on the card so Escape works and screen readers announce it.
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => host.nativeElement.querySelector<HTMLElement>('.primary')?.focus());
  }

  protected back(): void {
    this.index.update((i) => Math.max(0, i - 1));
  }

  protected next(): void {
    if (this.last()) this.done.emit();
    else this.index.update((i) => i + 1);
  }
}
