// A thin client for the qpid server. Phone numbers are sent only when needed:
// at sign-in, and as the targets of a wish or a block. The server hashes them
// with a secret key and never stores them.
import { Platform } from 'react-native';
import { getKept, keep } from './keep';
import type { Person, Wish } from './types';
import { LAB } from './variant';

// The server address can be changed in the lab app. It is kept on the device.
const SERVER_KEY = 'qpid.server';
// The website has the same address as the API.
const WEB = Platform.OS === 'web';
export const DEFAULT_SERVER = WEB ? '' : (process.env.EXPO_PUBLIC_API_URL ?? 'http://172.20.10.4:8787');
let BASE = DEFAULT_SERVER;

export async function loadServer(): Promise<string> {
  if (LAB && !WEB) BASE = (await getKept(SERVER_KEY)) ?? DEFAULT_SERVER;
  return BASE;
}

export async function setServer(url: string): Promise<void> {
  BASE = url.trim().replace(/\/+$/, '');
  await keep(SERVER_KEY, BASE);
}

export const currentServer = () => BASE;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

let token: string | null = null;
export function setToken(t: string | null) {
  token = t;
}

/** Called when the server no longer knows this session, for example after the app moved to another server. */
let onSignedOut: (() => void) | null = null;
export function whenSignedOut(f: (() => void) | null) {
  onSignedOut = f;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: {
        'Content-Type': body instanceof Blob ? body.type : 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'offline', "couldn't reach qpid. check your connection?");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.error === 'unauthorized' && (token || WEB)) onSignedOut?.();
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'unknown', data.message ?? 'something went wrong');
  return data as T;
}

type ServerWish = { person_ref: string; status: Wish['status']; created_at: string; refreshed_at: string; expires_at: string };
export const fromServerWish = (w: ServerWish): Wish => ({
  personRef: w.person_ref,
  status: w.status,
  createdAt: w.created_at,
  refreshedAt: w.refreshed_at,
  expiresAt: w.expires_at,
});

export type ServerNotebook = {
  id: string;
  kind: 'bottle' | 'match';
  match_id: string | null;
  entry_count: number;
  read_seq: number;
  last_mine: boolean;
  ended: boolean;
  thrown?: boolean;
  peer_key: string | null;
  /** Only for open bottles: the other person has qpid open now. */
  peer_here?: boolean;
  created_at: string;
  updated_at: string;
};
/** `box` is encrypted. The server can't read it. */
/** `photos`: the writer wears the crown, so a bottle may show their photos. */
export type ServerEntry = { seq: number; mine: boolean; peer_key: string; my_key: string; box: string; created_at: string; photos?: boolean };
type NewEntry = { client_id: string; sender_key: string; recipient_key: string; box: string };

export type MyProfile = { username: string; display_name: string; bio: string; visibility: 'everyone' | 'link' | 'hidden'; picture: string | null; badges?: string[] };
export type Me = {
  user_id: string;
  level: 'guest' | 'profile' | 'verified';
  profile: MyProfile | null;
  match_window_days: number;
  wish_cap: number;
  active_wishes: number;
  /** crown, captain. Older servers leave it out. */
  badges?: string[];
};
export type FoundProfile = { id: string; username: string; display_name: string; bio: string; picture: string | null; badges?: string[] };
type Secrets = { salt: string; auth_key: string; vault_by_password: string };

/** Who a wish or a block is for. */
const target = (p: Person) => ({ ...(p.phones.length && { phones: p.phones }), ...(p.profile && { profile: p.profile.id }) });
export type ServerMatch = { id: string; person_ref: string; matched_at: string; seen_at: string | null };

export type ServerNotification = { id: number; kind: 'match' | 'bottle' | 'notebook' | 'captain'; ref: string | null; created_at: string; read: boolean };

export const api = {
  /** An anonymous account, for the website, or the account that this browser already has. The session comes as a cookie. */
  guest: (bot_token?: string) => call<{ user_id: string; new_user: boolean }>('POST', '/v1/auth/guest', { platform: 'web', bot_token }),
  // Accounts with a password, for the website. secrets.web.ts makes the keys: the password is never sent.
  signUp: (x: Secrets & { username: string; display_name: string; recovery_key: string; vault_by_recovery: string; bot_token?: string }) =>
    call<{ user_id: string }>('POST', '/v1/auth/signup', { ...x, platform: 'web' }),
  salt: (username: string) => call<{ salt: string }>('POST', '/v1/auth/salt', { username }),
  /** After a few wrong passwords this fails with `bot_check`: then it needs a token from BotCheck.tsx. */
  login: (username: string, authKey: string, bot_token?: string) =>
    call<{ vault_by_password: string }>('POST', '/v1/auth/login', { username, auth_key: authKey, platform: 'web', bot_token }),
  startRecovery: (username: string, recoveryKey: string, bot_token?: string) =>
    call<{ vault_by_recovery: string }>('POST', '/v1/auth/recover/start', { username, recovery_key: recoveryKey, bot_token }),
  recover: (x: Secrets & { username: string; recovery_key: string }) => call<void>('POST', '/v1/auth/recover', { ...x, platform: 'web' }),
  changePassword: (x: Secrets & { old_auth_key: string; recovery_key?: string; vault_by_recovery?: string }) => call<void>('POST', '/v1/auth/password', { ...x, platform: 'web' }),

  /** Sends a code to this address. The server forgets the address right after. */
  startEmail: (email: string) => call<void>('POST', '/v1/me/email/start', { email }),
  verifyEmail: (code: string) => call<Me>('POST', '/v1/me/email/verify', { code }),

  patchMe: (x: Partial<Pick<MyProfile, 'display_name' | 'bio' | 'visibility'>>) => call<Me>('PATCH', '/v1/me', x),
  putPicture: (jpeg: Blob) => call<Me>('PUT', '/v1/me/picture', jpeg),
  removePicture: () => call<Me>('DELETE', '/v1/me/picture'),
  searchProfiles: (q: string) => call<{ profiles: FoundProfile[] }>('GET', `/v1/profiles?q=${encodeURIComponent(q)}`),
  /** Profiles as they are now, for people you saved. */
  lookProfiles: (ids: string[]) => call<{ profiles: FoundProfile[] }>('POST', '/v1/profiles/look', { ids }),
  reportProfile: (id: string, reason: string) => call<void>('POST', `/v1/profiles/${id}/report`, { reason }),

  /** Locked letters. A null box deletes one. */
  vaultChanges: (after: number) => call<{ items: { id: string; rev: number; box: string | null }[] | null }>('GET', `/v1/vault?after=${after}`),
  putVaultItem: (id: string, box: string | null) => call<{ rev: number }>('PUT', `/v1/vault/${id}`, { box }),

  authMode: () => call<{ mode: 'otp' | 'open'; turnstile?: string }>('GET', '/v1/auth/mode'),
  /** LAB ONLY: works only when the server runs with QPID_AUTH=open. */
  openLogin: (phone: string, platform: string) =>
    call<{ token: string; user_id: string; new_user: boolean }>('POST', '/v1/auth/open', { phone, platform }),
  startOtp: (phone: string) => call<{ sent: boolean }>('POST', '/v1/auth/otp/start', { phone }),
  verifyOtp: (phone: string, code: string, platform: string) =>
    call<{ token: string; user_id: string; new_user: boolean }>('POST', '/v1/auth/otp/verify', { phone, code, platform }),
  logout: () => call<void>('POST', '/v1/auth/logout'),

  me: () => call<Me>('GET', '/v1/me'),
  deleteAccount: () => call<void>('DELETE', '/v1/me'),

  makeWish: (p: Person) =>
    call<{ wish: ServerWish; matched: boolean; match_id?: string }>('POST', '/v1/wishes', { person_ref: p.ref, ...target(p) }),
  withdrawWish: (personRef: string) => call<void>('DELETE', `/v1/wishes/${personRef}`),
  listWishes: () => call<{ wishes: ServerWish[] }>('GET', '/v1/wishes'),

  listMatches: () => call<{ matches: ServerMatch[] }>('GET', '/v1/matches'),
  unmatch: (id: string) => call<void>('DELETE', `/v1/matches/${id}`),
  markSeen: (id: string) => call<void>('POST', `/v1/matches/${id}/seen`),

  block: (p: Person) => call<void>('POST', '/v1/blocks', target(p)),
  unblock: (p: Person) => call<void>('POST', '/v1/blocks/remove', target(p)),

  putKeys: (bottle: string, match: string) => call<void>('PUT', '/v1/keys', { bottle, match }),
  drawBottle: () => call<ServerNotebook>('POST', '/v1/bottles'),
  openMatchNotebook: (matchId: string) => call<ServerNotebook>('POST', `/v1/matches/${matchId}/notebook`),
  listNotebooks: () => call<{ notebooks: ServerNotebook[] | null }>('GET', '/v1/notebooks'),
  listEntries: (id: string, after: number) => call<{ entries: ServerEntry[] | null }>('GET', `/v1/notebooks/${id}/entries?after=${after}`),
  addEntry: (id: string, entry: NewEntry) => call<ServerNotebook>('POST', `/v1/notebooks/${id}/entries`, entry),
  markNotebookRead: (id: string, seq: number) => call<void>('POST', `/v1/notebooks/${id}/read`, { seq }),
  endNotebook: (id: string) => call<void>('POST', `/v1/notebooks/${id}/end`),
  reportNotebook: (id: string, reason: string, keys: string[]) => call<void>('POST', `/v1/notebooks/${id}/report`, { reason, keys }),

  listNotifications: () => call<{ notifications: ServerNotification[] | null }>('GET', '/v1/notifications'),
  readNotifications: () => call<void>('POST', '/v1/notifications/read'),

  putDevice: (platform: 'ios' | 'android', pushToken: string) =>
    call<void>('PUT', '/v1/devices', { platform, push_token: pushToken }),
};
