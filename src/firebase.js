import { getApps, initializeApp } from 'firebase/app';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAuth, getReactNativePersistence, initializeAuth } from 'firebase/auth';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: 'AIzaSyDlQohWgGylmQLyWlxeHMKNZWJngff0J9w',
  authDomain: 'smart-home-mr-vanluan.firebaseapp.com',
  databaseURL:
    'https://smart-home-mr-vanluan-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'smart-home-mr-vanluan',
  storageBucket: 'smart-home-mr-vanluan.firebasestorage.app',
  messagingSenderId: '62980977536',
  appId: '1:62980977536:web:7c5322407cb1c4cb5f0765',
  measurementId: 'G-5H4ZDRZ7S0',
};

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
let auth;
try {
  auth = initializeAuth(app, {
    persistence: getReactNativePersistence(AsyncStorage),
  });
} catch (error) {
  if (error?.code !== 'auth/already-initialized') throw error;
  auth = getAuth(app);
}
const realtimeDatabase = getDatabase(app);

export { app, auth, firebaseConfig, realtimeDatabase };
