// The session of the website. The token is in a cookie that scripts can't read, so ask the server who we are.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, whenSignedOut } from './api';
import { wipeLocal } from './db';
import { resetNotebookSession } from './notebooks';

type SessionState = { status: 'loading' } | { status: 'out' } | { status: 'in'; phone: string };
type SessionApi = {
  session: SessionState;
  /** Makes an anonymous account. */
  enterAsGuest: () => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<SessionApi | null>(null);
const IN: SessionState = { status: 'in', phone: '' };

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: 'loading' });

  useEffect(() => {
    whenSignedOut(() => setSession({ status: 'out' }));
    const ask = () =>
      api.me().then(
        () => setSession(IN),
        (e) => {
          // Without a connection we can't know. Try again rather than show the front page to someone who has bottles.
          if (e instanceof ApiError && e.status === 401) setSession({ status: 'out' });
          else timer = setTimeout(ask, 3000);
        },
      );
    let timer: ReturnType<typeof setTimeout> | undefined;
    ask();
    return () => {
      clearTimeout(timer);
      whenSignedOut(null);
    };
  }, []);

  const enterAsGuest = useCallback(async () => {
    await api.guest();
    await wipeLocal(); // what an earlier account left in this browser
    resetNotebookSession();
    setSession(IN);
  }, []);

  const signOut = useCallback(async () => {
    await wipeLocal();
    resetNotebookSession();
    setSession({ status: 'out' });
  }, []);

  const value = useMemo(() => ({ session, enterAsGuest, signOut }), [session, enterAsGuest, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}
