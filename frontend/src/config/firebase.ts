import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';

const local = import.meta.env.REACT_APP_USE_EMULATORS === 'true';
if (local && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
  throw new Error('The local Firebase project is available only on localhost.');
}
const config = local ? {
  apiKey: 'demo-api-key', projectId: 'demo-rag-scholar',
  authDomain: 'localhost', appId: '1:123456789:web:0000000000000000',
} : {
  apiKey: import.meta.env.REACT_APP_FIREBASE_API_KEY,
  authDomain: import.meta.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.REACT_APP_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.REACT_APP_FIREBASE_APP_ID,
};

const app = initializeApp(config);
export const auth = getAuth(app);
if (local) {
  connectAuthEmulator(auth, 'http://127.0.0.1:19099', { disableWarnings: true });
}
export default app;
