import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  initializeAuth,
  getAuth,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  indexedDBLocalPersistence,
  inMemoryPersistence,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCustomToken,
  fetchSignInMethodsForEmail,
  signInWithCredential,
  linkWithCredential,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  type User,
  type AuthCredential,
  type Auth,
} from "firebase/auth";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId
);

const firebaseApp = isFirebaseConfigured ? (getApps().length ? getApp() : initializeApp(firebaseConfig)) : null;

function getFirebaseAuth(app: FirebaseApp | null): Auth | null {
  if (!app) return null;
  if (typeof window === "undefined") {
    return getAuth(app);
  }
  try {
    return initializeAuth(app, {
      persistence: [browserLocalPersistence, indexedDBLocalPersistence, inMemoryPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

export const auth = getFirebaseAuth(firebaseApp);
export const googleProvider = auth ? new GoogleAuthProvider() : null;

if (typeof window !== "undefined") {
  // Gracefully handle browser IndexedDB lifecycle closing/hidden events
  window.addEventListener("unhandledrejection", (event) => {
    const msg = String(event?.reason?.message || event?.reason || "");
    if (msg.includes("Database is closing/hidden") || msg.includes("The database is closing")) {
      event.preventDefault();
      console.warn("Firebase Auth database transition handled gracefully.");
    }
  });
}

export { GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword, createUserWithEmailAndPassword, firebaseSignOut, updateProfile, sendEmailVerification, sendPasswordResetEmail, signInWithCustomToken, fetchSignInMethodsForEmail, signInWithCredential, linkWithCredential, EmailAuthProvider, reauthenticateWithCredential, updatePassword };
export type { User, AuthCredential };

