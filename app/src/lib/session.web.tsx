// The session of the website. The token is in a cookie that scripts can't read, so ask the server who we are.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, whenSignedOut, type Me } from './api';
import { fromBase64, toBase64 } from './boxes';
import { wipeLocal } from './db';
import { setBadges, setWishCap } from './limits';
import { onNews } from './live';
import { resetNotebookSession, syncDone } from './notebooks';
import { fromPassword, fromRecoveryCode, lock, newRecoveryCode, randomBytes, unlock } from './secrets.web';
import { closeVault, openVault, pull, push, saveKeys, vaultKey } from './vault.web';

type SessionState = { status: 'loading' } | { status: 'out' } | { status: 'in'; me: Me };
/** Gives a token that shows a person is here. See BotCheck.tsx. */
type Check = () => Promise<string | undefined>;

/** Tries without a token first, because signing in needs one only after a few wrong passwords. */
async function ifAsked<T>(check: Check, f: (token?: string) => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'bot_check') throw e;
    return f(await check());
  }
}

type SessionApi = {
  session: SessionState;
  /** Makes an anonymous account. */
  enterAsGuest: (check: Check) => Promise<void>;
  /** Makes a profile. A guest keeps the account and its bottles. Returns the recovery code: show it once. */
  signUp: (username: string, name: string, password: string, check: Check) => Promise<string>;
  signIn: (username: string, password: string, check: Check) => Promise<void>;
  /** Sets a new password with the recovery code, and signs in. */
  recover: (username: string, code: string, password: string, check: Check) => Promise<void>;
  changePassword: (old: string, password: string) => Promise<void>;
  /** Replaces the recovery code. Returns the new one: show it once. */
  newCode: (password: string) => Promise<string>;
  setMe: (me: Me) => void;
  /** Forgets this account in this browser. The server must know already. */
  signOut: () => Promise<void>;
};

const Ctx = createContext<SessionApi | null>(null);

// All tabs of a browser share the cookie and the storage. When the account changes in one tab, the
// others still hold the old one in memory, so they start again.
const tabs = new BroadcastChannel('qpid.account');
tabs.onmessage = () => window.location.replace('/');
const tellOtherTabs = () => tabs.postMessage('changed');

async function newSecrets(password: string, vault: Uint8Array) {
  const salt = randomBytes(16);
  const { auth, wrap } = await fromPassword(password, salt);
  return { salt: toBase64(salt), auth_key: auth, vault_by_password: lock(vault, wrap) };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: 'loading' });

  const setMe = useCallback((me: Me) => {
    setWishCap(me.wish_cap);
    setBadges(me.badges);
    setSession({ status: 'in', me });
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    whenSignedOut(() => setSession({ status: 'out' }));
    const ask = async () => {
      try {
        const me = await api.me();
        // The cookie is here but the vault key is not: this browser lost its data. Only the password brings the key back.
        if (me.profile && !(await openVault())) {
          await api.logout();
          setSession({ status: 'out' });
        } else setMe(me);
      } catch (e) {
        // Without a connection we can't know. Try again rather than show the front page to someone who has an account.
        if (e instanceof ApiError && e.status === 401) setSession({ status: 'out' });
        else timer = setTimeout(ask, 3000);
      }
    };
    ask();
    return () => {
      clearTimeout(timer);
      whenSignedOut(null);
    };
  }, [setMe]);

  // /admin gave or took a badge: ask again, so that it shows at once.
  useEffect(
    () =>
      onNews((events) => {
        if (events.some((e) => e.type === 'badge')) api.me().then(setMe, () => {});
      }),
    [setMe],
  );

  const forget = useCallback(async () => {
    await closeVault();
    await wipeLocal();
    resetNotebookSession();
  }, []);

  const enterAsGuest = useCallback(async (check: Check) => {
    const { new_user } = await api.guest(await check());
    if (new_user) {
      await forget(); // what an earlier account left in this browser
      tellOtherTabs();
    }
    setMe(await api.me());
  }, [forget, setMe]);

  const signUp = useCallback(
    async (username: string, name: string, password: string, check: Check) => {
      const guest = session.status === 'in';
      const vault = randomBytes(32);
      const code = newRecoveryCode();
      const recovery = fromRecoveryCode(code);
      await api.signUp({
        username,
        display_name: name,
        ...(await newSecrets(password, vault)),
        recovery_key: recovery.auth,
        vault_by_recovery: lock(vault, recovery.wrap),
        bot_token: guest ? undefined : await check(), // a guest was checked already
      });
      if (!guest) await forget();
      await openVault(vault);
      // Without this item, another browser would make its own keys. Keep trying: the account exists already.
      for (let i = 0; ; i++) {
        try {
          await saveKeys();
          break;
        } catch (e) {
          if (i === 4) throw e;
          await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
        }
      }
      tellOtherTabs();
      return code;
    },
    [session.status, forget],
  );

  /** After the server let us in: replace what is in this browser with the account's own data. */
  const moveIn = useCallback(
    async (vault: Uint8Array) => {
      await forget();
      await openVault(vault);
      await pull(); // before anything else, because it brings the notebook keys
      tellOtherTabs();
      setMe(await api.me());
    },
    [forget, setMe],
  );

  const signIn = useCallback(
    async (username: string, password: string, check: Check) => {
      const { salt } = await api.salt(username);
      const { auth, wrap } = await fromPassword(password, fromBase64(salt));
      const { vault_by_password } = await ifAsked(check, (token) => api.login(username, auth, token));
      const vault = unlock(vault_by_password, wrap);
      if (!vault) throw new Error('the password opened the account, but not the letters');
      await moveIn(vault);
    },
    [moveIn],
  );

  const recover = useCallback(
    async (username: string, code: string, password: string, check: Check) => {
      const { auth, wrap } = fromRecoveryCode(code);
      const { vault_by_recovery } = await ifAsked(check, (token) => api.startRecovery(username, auth, token));
      const vault = unlock(vault_by_recovery, wrap);
      if (!vault) throw new Error('the code opened the account, but not the letters');
      await api.recover({ username, recovery_key: auth, ...(await newSecrets(password, vault)) });
      await moveIn(vault);
    },
    [moveIn],
  );

  const change = useCallback(
    async (old: string, password: string, recovery?: { recovery_key: string; vault_by_recovery: string }) => {
      const vault = vaultKey();
      if (session.status !== 'in' || !session.me.profile || !vault) throw new Error('not signed in');
      const { salt } = await api.salt(session.me.profile.username);
      const before = await fromPassword(old, fromBase64(salt));
      await api.changePassword({ old_auth_key: before.auth, ...(await newSecrets(password, vault)), ...recovery });
    },
    [session],
  );
  const changePassword = useCallback((old: string, password: string) => change(old, password), [change]);
  const newCode = useCallback(
    async (password: string) => {
      const code = newRecoveryCode();
      const { auth, wrap } = fromRecoveryCode(code);
      await change(password, password, { recovery_key: auth, vault_by_recovery: lock(vaultKey()!, wrap) });
      return code;
    },
    [change],
  );

  const signOut = useCallback(async () => {
    setSession({ status: 'out' }); // closes the live connection, so that no new sync starts
    await syncDone(); // a sync that still runs would make new keys after we delete them
    await forget();
    tellOtherTabs();
  }, [forget]);

  // Send what an earlier visit could not send.
  const member = session.status === 'in' && !!session.me.profile;
  useEffect(() => {
    if (member) push().catch(() => {});
  }, [member]);

  const value = useMemo(
    () => ({ session, enterAsGuest, signUp, signIn, recover, changePassword, newCode, setMe, signOut }),
    [session, enterAsGuest, signUp, signIn, recover, changePassword, newCode, setMe, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionProvider');
  return v;
}

/** The account, or null while signed out. */
export function useMe(): Me | null {
  const { session } = useSession();
  return session.status === 'in' ? session.me : null;
}
