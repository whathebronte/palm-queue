import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type IconName =
  | 'up'
  | 'down'
  | 'lock'
  | 'next'
  | 'help'
  | 'plus'
  | 'alert'
  | 'star'
  | 'heart'
  | 'clock'
  | 'qr';

/** Small line icons drawn inline, so nothing has to be downloaded from another site. */
const PATHS: Record<IconName, string> = {
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M19 12l-7 7-7-7',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  next: 'M6 5l10 7-10 7zM19 5v14',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 17h.01',
  plus: 'M12 5v14M5 12h14',
  alert: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5v5M12 16h.01',
  star: 'M12 3l2.6 6 6.4.6-4.9 4.2 1.5 6.3L12 16.7 6.4 20.1l1.5-6.3L3 9.6 9.4 9z',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM19 14h1M14 19h1M18 18h2v2h-2z',
};

@Component({
  selector: 'app-icon',
  template: `
    <svg
      viewBox="0 0 24 24"
      [attr.fill]="solid() ? 'currentColor' : 'none'"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path [attr.d]="path()" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      width: 1.25em;
      height: 1.25em;
      vertical-align: middle;
      flex: none;
    }
    svg {
      width: 100%;
      height: 100%;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppIcon {
  readonly name = input.required<IconName>();
  /** Filled in instead of drawn as a line. */
  readonly solid = input(false);
  protected readonly path = computed(() => PATHS[this.name()]);
}
