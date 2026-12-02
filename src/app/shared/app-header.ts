import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Title bar: "tarotqueue" with a gold dot, plus an optional small line of text. */
@Component({
  selector: 'app-header',
  template: `
    <header class="tq-card header">
      <h1 aria-label="Tarot Queue">tarotqueue<span class="dot" aria-hidden="true">.</span></h1>
      @if (subtitle(); as text) {
        <p class="sub">{{ text }}</p>
      }
    </header>
  `,
  styles: `
    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px 12px;
    }
    h1 {
      margin: 0;
      font-size: clamp(1.5rem, 5vw, 2.25rem);
      font-weight: 700;
      letter-spacing: -0.035em;
      color: var(--tq-text);
    }
    .dot {
      color: var(--tq-gold);
    }
    .sub {
      margin: 0;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--tq-primary-dark);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppHeader {
  readonly subtitle = input('');
}
