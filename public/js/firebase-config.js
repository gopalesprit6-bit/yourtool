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
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.appspot.com',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID',
};
