import { initializeApp, getApps } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);

export const db = getFirestore(app);
export const auth = getAuth(app);
export const storage = getStorage(app);

// Firebase Storage retries a failing upload for up to 2 minutes by default,
// which makes a misconfigured bucket look like the UI has simply frozen on
// "Uploading…". Shrink both retry windows so a genuine failure surfaces as
// a real error within a few seconds instead.
storage.maxUploadRetryTime = 15000;
storage.maxOperationRetryTime = 15000;

// True only when the storageBucket env var actually made it into the build.
// Vercel needs NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET set separately from
// .env.local, and without it every upload fails with an opaque error.
export const storageBucketConfigured = Boolean(firebaseConfig.storageBucket);
