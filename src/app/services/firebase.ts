import { InjectionToken, inject } from '@angular/core';
import { FirebaseApp, initializeApp } from 'firebase/app';
import { Auth, connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  Firestore,
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
} from 'firebase/firestore';
import { environment } from '../../environments/environment';

/** One shared Firebase connection for the whole app. Only services use these. */
export const FIREBASE_APP = new InjectionToken<FirebaseApp>('FirebaseApp', {
  providedIn: 'root',
  factory: () => initializeApp(environment.firebase),
});

export const FIREBASE_AUTH = new InjectionToken<Auth>('FirebaseAuth', {
  providedIn: 'root',
  factory: () => {
    const auth = getAuth(inject(FIREBASE_APP));
    if (environment.useEmulators)
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    return auth;
  },
});

/**
 * Plain in-memory cache (no saved copy on the device): the line must always show
 * what the server says. Long polling is picked automatically on networks that block
 * the normal connection (some event Wi-Fi does).
 */
export const FIRESTORE = new InjectionToken<Firestore>('Firestore', {
  providedIn: 'root',
  factory: () => {
    const db = initializeFirestore(inject(FIREBASE_APP), {
      localCache: memoryLocalCache(),
      experimentalAutoDetectLongPolling: true,
    });
    if (environment.useEmulators) connectFirestoreEmulator(db, '127.0.0.1', 8080);
    return db;
  },
});
