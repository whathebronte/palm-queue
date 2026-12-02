import { Injectable, computed, inject, signal } from '@angular/core';
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import { FIREBASE_AUTH } from './firebase';

/**
 * Keeps everyone signed in invisibly ("anonymous"). Needed to talk to the database.
 * Firebase remembers it in the browser, so the same phone keeps the same spot.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly auth = inject(FIREBASE_AUTH);

  /** The signed-in user's id, or null until sign-in finishes. */
  readonly uid = signal<string | null>(null);
  readonly ready = computed(() => this.uid() !== null);
  readonly error = signal<string | null>(null);

  constructor() {
    onAuthStateChanged(this.auth, (user) => {
      if (user) {
        this.error.set(null);
        this.uid.set(user.uid);
      } else {
        this.uid.set(null);
        signInAnonymously(this.auth).catch(() =>
          this.error.set('Could not connect. Check your internet connection and reload the page.'),
        );
      }
    });
  }
}
