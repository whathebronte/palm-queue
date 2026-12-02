/**
 * Firebase web config. This is NOT secret: it only tells the app which
 * Firebase project to talk to. Access is controlled by firestore.rules.
 * Replace the placeholder values with the real ones from the Firebase console.
 */
export const firebaseConfig = {
  apiKey: 'REPLACE_ME',
  authDomain: 'REPLACE_ME.firebaseapp.com',
  projectId: 'REPLACE_ME',
  storageBucket: 'REPLACE_ME.firebasestorage.app',
  messagingSenderId: 'REPLACE_ME',
  appId: 'REPLACE_ME',
};

/** False until the real config above has been filled in. */
export const isFirebaseConfigured = firebaseConfig.apiKey !== 'REPLACE_ME';
