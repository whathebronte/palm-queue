import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { NavigationError, Router, RouterOutlet } from '@angular/router';
import { environment } from '../environments/environment';
import { isFirebaseConfigured } from '../environments/firebase-config';
import { AppHeader } from './shared/app-header';

/** Root: shows the page, or a friendly card if Firebase is not set up or a page fails to load. */
@Component({
  selector: 'app-root',
  imports: [AppHeader, MatButtonModule, RouterOutlet],
  template: `
    @if (!configured) {
      <div class="tq-page">
        <app-header />
        <div class="tq-card tq-state" role="alert">
          <span class="material-symbols-outlined tq-big-icon" aria-hidden="true">cloud_off</span>
          <h2>Not connected to Firebase yet</h2>
          <p>
            The queue is not switched on yet. Please check back soon, or let the organiser know.
          </p>
        </div>
      </div>
    } @else if (loadFailed()) {
      <div class="tq-page">
        <app-header />
        <div class="tq-card tq-state error" role="alert">
          <span class="material-symbols-outlined tq-big-icon" aria-hidden="true">error</span>
          <h2>This page could not load</h2>
          <p>Check your internet connection and reload the page.</p>
          <button mat-flat-button type="button" (click)="reload()">Reload</button>
        </div>
      </div>
    } @else {
      <router-outlet />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  /** The dev build always works (it uses the emulators); the live build needs the real config. */
  protected readonly configured = environment.useEmulators || isFirebaseConfigured;
  protected readonly loadFailed = signal(false);

  constructor() {
    const sub = inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationError) this.loadFailed.set(true);
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  protected reload(): void {
    location.reload();
  }
}
