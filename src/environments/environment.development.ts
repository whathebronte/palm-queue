import { firebaseConfig } from './firebase-config';

/** Local development: uses the Firebase emulator (npm run emulators), never real data. */
export const environment = {
  useEmulators: true,
  firebase: {
    ...firebaseConfig,
    apiKey: 'demo-key',
    projectId: 'demo-tarot-queue',
    authDomain: 'demo-tarot-queue.firebaseapp.com',
  },
};
