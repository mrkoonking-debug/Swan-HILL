import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";

// Use the Hosting domain on production so Standalone PWA / Safari / Chrome stay same-origin for OAuth redirect
const resolvedAuthDomain =
  typeof window !== "undefined" &&
  (window.location.hostname === "swanhill.web.app" ||
    window.location.hostname === "swanhill.firebaseapp.com")
    ? window.location.hostname
    : "swan-hill-0474.firebaseapp.com";

const firebaseConfig = {
  projectId: "swan-hill-0474",
  appId: "1:957462872673:web:485245c444d697c460e020",
  storageBucket: "swan-hill-0474.firebasestorage.app",
  apiKey: "AIzaSyBoEmO55NGaqg6GSI_Nr2E3JB2_lUnYZU0",
  authDomain: resolvedAuthDomain,
  messagingSenderId: "957462872673",
};

// Detect ALL iOS / iPadOS WebKit browsers (Safari, Chrome CriOS, Edge, Standalone PWA)
// WebKit has well-known Firestore IndexedDB multi-tab lease deadlocks + WebChannel stalls
const isAppleMobileWebKit = (): boolean => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

let dbInstance: Firestore;
try {
  if (isAppleMobileWebKit()) {
    // On iPadOS / iOS (Safari & Chrome): use memoryLocalCache + forced long-polling
    // Eliminates WebKit IndexedDB deadlocks & WebChannel hangs completely -> instant <1s cloud sync!
    dbInstance = initializeFirestore(app, {
      experimentalForceLongPolling: true,
      localCache: memoryLocalCache(),
    });
  } else {
    dbInstance = initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  }
} catch {
  dbInstance = getFirestore(app);
}
export const db = dbInstance;

// Auth providers
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
