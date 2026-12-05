import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, testConnection } from '../firebase';
import {
  signInWithGooglePopup,
  signOutFirebase,
  syncFirebaseUserProfile,
} from '../services/firebaseSync';

interface FirebaseContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  firestoreOnline: boolean | null;
  connectingGoogle: boolean;
  firebaseAuthError: string | null;
  connectGoogle: () => Promise<void>;
  disconnectGoogle: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firestoreOnline, setFirestoreOnline] = useState<boolean | null>(null);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [firebaseAuthError, setFirebaseAuthError] = useState<string | null>(null);

  useEffect(() => {
    void testConnection().then(setFirestoreOnline);
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setFirebaseUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void syncFirebaseUserProfile(nextUser).catch((err) => {
          setFirebaseAuthError(err instanceof Error ? err.message : 'Gagal sinkronisasi profil Firebase.');
        });
      }
    });
    return () => unsub();
  }, []);

  async function connectGoogle() {
    setFirebaseAuthError(null);
    setConnectingGoogle(true);
    try {
      const signedIn = await signInWithGooglePopup();
      await syncFirebaseUserProfile(signedIn);
    } catch (err) {
      setFirebaseAuthError(
        err instanceof Error ? err.message : 'Gagal menghubungkan akun Google Firebase.'
      );
    } finally {
      setConnectingGoogle(false);
    }
  }

  async function disconnectGoogle() {
    setFirebaseAuthError(null);
    await signOutFirebase();
  }

  return (
    <FirebaseContext.Provider
      value={{
        authReady,
        firebaseUser,
        firestoreOnline,
        connectingGoogle,
        firebaseAuthError,
        connectGoogle,
        disconnectGoogle,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase harus dipanggil di dalam FirebaseProvider.');
  }
  return ctx;
}
