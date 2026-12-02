import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The wordmark in handwriting with a small red star, plus an optional label on the right. */
@Component({
  selector: 'app-header',
  template: `
    <header class="header">
      <h1 aria-label="Tarot Queue">
        tarotqueue<svg class="star" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" />
        </svg>
      </h1>
      @if (subtitle(); as text) {
        <p class="sub">{{ text }}</p>
      }
    </header>
  `,
  styles: `
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 4px 2px 0;
    }
    h1 {
      margin: 0;
      font-family: 'Reenie Beanie', 'Inter Variable', cursive;
      font-weight: 400;
      font-size: 2.6rem;
      line-height: 1;
      color: var(--tq-ink);
    }
    .star {
      width: 0.4em;
      height: 0.4em;
      margin-left: 4px;
      vertical-align: super;
      fill: var(--tq-red);
    }
    .sub {
      margin: 0;
      padding: 4px 12px;
      border: 1px solid var(--tq-line);
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--tq-muted);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppHeader {
  readonly subtitle = input('');
}
