/**
 * Firebase web config. This is NOT secret: it only tells the app which
 * Firebase project to talk to. Access is controlled by firestore.rules.
 * Project: tarot-queue-2719f (Firebase console, Spark free plan).
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyATgwa2sJ7RV9pkkyTmgBWMeqst1eDr6AY',
  authDomain: 'tarot-queue-2719f.firebaseapp.com',
  projectId: 'tarot-queue-2719f',
  storageBucket: 'tarot-queue-2719f.firebasestorage.app',
  messagingSenderId: '162396928333',
  appId: '1:162396928333:web:60a19b3f4da44981715f04',
};

/** False until the real config above has been filled in. */
export const isFirebaseConfigured = firebaseConfig.apiKey !== 'REPLACE_ME';
