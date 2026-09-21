import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  writeBatch,
  Firestore,
} from 'firebase/firestore';
import fs from 'fs';
import path from 'path';

let db: Firestore | null = null;

export function getFirestoreDb(): Firestore | null {
  if (db) return db;

  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      console.warn('[Firebase] firebase-applet-config.json not found.');
      return null;
    }

    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if (!config.projectId) {
      console.warn('[Firebase] No projectId in config.');
      return null;
    }

    const firebaseConfig = {
      apiKey: config.apiKey,
      authDomain: config.authDomain,
      projectId: config.projectId,
      storageBucket: config.storageBucket,
      messagingSenderId: config.messagingSenderId,
      appId: config.appId,
    };

    const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
    const databaseId = config.firestoreDatabaseId || '(default)';

    try {
      db = initializeFirestore(app, { ignoreUndefinedProperties: true }, databaseId);
    } catch {
      db = getFirestore(app);
    }

    console.log(`[Firebase] Initialized Firestore connected to project: ${config.projectId}, db: ${databaseId}`);
    return db;
  } catch (err) {
    console.error('[Firebase] Failed to initialize Firestore:', err);
    return null;
  }
}

export {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  writeBatch,
};
