import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import { loadServer, setToken, whenSignedOut } from './api';
import { resetNotebookSession } from './notebooks';

const TOKEN = 'qpid.token';
const PHONE = 'qpid.phone';
const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

type SessionState =
  | { status: 'loading' }
  | { status: 'out' }
  | { status: 'in'; phone: string };

type SessionApi = {
  session: SessionState;
  signIn: (phone: string, token: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<SessionApi | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: 'loading' });

  useEffect(() => {
    (async () => {
      try {
        await loadServer();
        const [token, phone] = await Promise.all([SecureStore.getItemAsync(TOKEN), SecureStore.getItemAsync(PHONE)]);
        if (token && phone) {
          setToken(token);
          setSession({ status: 'in', phone });
          return;
        }
      } catch (e) {
        // A keychain failure must not leave the app stuck on loading: treat it as signed out.
        console.warn('qpid: could not read the saved session', e);
      }
      setSession({ status: 'out' });
    })();
  }, []);

  const signIn = useCallback(async (phone: string, token: string) => {
    await SecureStore.setItemAsync(TOKEN, token, opts);
    await SecureStore.setItemAsync(PHONE, phone, opts);
    setToken(token);
    resetNotebookSession();
    setSession({ status: 'in', phone });
  }, []);

  const signOut = useCallback(async () => {
    await SecureStore.deleteItemAsync(TOKEN);
    await SecureStore.deleteItemAsync(PHONE);
    setToken(null);
    setSession({ status: 'out' });
  }, []);

  useEffect(() => {
    whenSignedOut(() => {
      signOut();
    });
    return () => whenSignedOut(null);
  }, [signOut]);

  const value = useMemo(() => ({ session, signIn, signOut }), [session, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

/** The signed-in phone number. Only call this on screens behind sign-in. */
export function useMyPhone(): string {
  const { session } = useSession();
  return session.status === 'in' ? session.phone : '';
}
