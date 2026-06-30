import { initializeApp, getApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Fallback or import local configuration
let firebaseConfig: any = {
  apiKey: "***REMOVED***",
  authDomain: "luminous-idea-bgxqk.firebaseapp.com",
  projectId: "luminous-idea-bgxqk",
  storageBucket: "luminous-idea-bgxqk.firebasestorage.app",
  messagingSenderId: "907803668437",
  appId: "1:907803668437:web:523b298b2d8e5efb65d75c",
  databaseId: "ai-studio-ae1d65b0-3b9f-4a4a-9d92-cc7a85ebfaa1"
};

export const FIREBASE_CONFIG_STORAGE_KEY = 'PANIC_PILOT_FIREBASE_CONFIG';

// Check if there is an override in localStorage
try {
  const customConfigStr = localStorage.getItem(FIREBASE_CONFIG_STORAGE_KEY);
  if (customConfigStr) {
    const parsed = JSON.parse(customConfigStr);
    if (parsed && parsed.apiKey) {
      firebaseConfig = parsed;
    }
  }
} catch (e) {
  console.warn("Could not load dynamic firebase config from localStorage", e);
}

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);
const dbId = firebaseConfig.databaseId || firebaseConfig.firestoreDatabaseId;
export const db = dbId ? getFirestore(app, dbId) : getFirestore(app);
export default app;

