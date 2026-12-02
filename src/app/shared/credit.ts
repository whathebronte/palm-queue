import { ChangeDetectionStrategy, Component } from '@angular/core';

/** A quiet signature at the bottom of the guest and reader pages. */
@Component({
  selector: 'app-credit',
  template: `
    <p class="credit">
      by
      <a href="https://danilpalma.com/" rel="noopener">danil palma</a>
    </p>
  `,
  styles: `
    :host {
      display: block;
      margin-top: 32px;
    }
    .credit {
      margin: 0;
      text-align: center;
      font-size: 14px;
      font-weight: 400;
      color: var(--tq-muted);
    }
    a {
      color: var(--tq-ink);
      text-decoration: underline;
      text-decoration-color: var(--tq-line);
      text-underline-offset: 3px;
    }
    a:hover,
    a:focus-visible {
      text-decoration-color: currentColor;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppCredit {}
