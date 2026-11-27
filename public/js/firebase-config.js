// Firebase web config for the custom ad panel.
//
// These keys are public by design: they only identify the project, they
// are not a password. What keeps the ad safe is the Firestore rules
// (the site/ads document is readable by anyone, writable by nobody —
// only the Firebase console can change it), so the config lives here
// in a plain file, NOT in .env.
//
// Fill it in from the Firebase console: Project settings > Your apps >
// Web app (create one if there isn't one yet). Until the real values
// are pasted in, the custom ad panel stays hidden.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBIa3KkwemSny-opck0Xg7c1tAeuQtA4Yg',
  authDomain: 'pdfkaro-4d9c3.firebaseapp.com',
  projectId: 'pdfkaro-4d9c3',
  storageBucket: 'pdfkaro-4d9c3.firebasestorage.app',
  messagingSenderId: '65425563706',
  appId: '1:65425563706:web:35211175e4838b0f46d503',
};
