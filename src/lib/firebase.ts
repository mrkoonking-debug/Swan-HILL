import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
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

// Detect iOS / iPadOS standalone PWA (single-tab) to avoid WebKit IndexedDB multi-tab lease hangs
const isAppleStandalonePwa = (): boolean => {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  const isAppleTouch =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone =
    Boolean(window.matchMedia?.("(display-mode: standalone)").matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return isAppleTouch && isStandalone;
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(app, {
    // Crucial for iPadOS / iOS Safari & Wi-Fi roaming so Firestore WebChannel never stalls silently
    experimentalAutoDetectLongPolling: true,
    localCache: persistentLocalCache({
      tabManager: isAppleStandalonePwa()
        ? persistentSingleTabManager({ forceOwnership: true })
        : persistentMultipleTabManager(),
    }),
  });
} catch {
  dbInstance = getFirestore(app);
}
export const db = dbInstance;

// Auth providers
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
