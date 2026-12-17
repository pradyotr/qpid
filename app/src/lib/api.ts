// A thin client for the qpid server. Phone numbers are sent only when needed:
// at sign-in, and as the targets of a wish or a block. The server hashes them
// with a secret key and never stores them.
import { Platform } from 'react-native';
import { getKept, keep } from './keep';
import type { Wish } from './types';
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
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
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
export type ServerEntry = { seq: number; mine: boolean; peer_key: string; my_key: string; box: string; created_at: string };
type NewEntry = { client_id: string; sender_key: string; recipient_key: string; box: string };

export type Me = { user_id: string; match_window_days: number; wish_cap: number; active_wishes: number };
export type ServerMatch = { id: string; person_ref: string; matched_at: string; seen_at: string | null };

export type ServerNotification = { id: number; kind: 'match' | 'bottle' | 'notebook'; ref: string | null; created_at: string; read: boolean };

export const api = {
  /** An anonymous account, for the website. The session comes as a cookie. Ask for the age first. */
  guest: () => call<{ user_id: string }>('POST', '/v1/auth/guest', { adult: true, platform: 'web' }),
  authMode: () => call<{ mode: 'otp' | 'open' }>('GET', '/v1/auth/mode'),
  /** LAB ONLY: works only when the server runs with QPID_AUTH=open. */
  openLogin: (phone: string, platform: string) =>
    call<{ token: string; user_id: string; new_user: boolean }>('POST', '/v1/auth/open', { phone, platform }),
  startOtp: (phone: string) => call<{ sent: boolean }>('POST', '/v1/auth/otp/start', { phone }),
  verifyOtp: (phone: string, code: string, platform: string) =>
    call<{ token: string; user_id: string; new_user: boolean }>('POST', '/v1/auth/otp/verify', { phone, code, platform }),
  logout: () => call<void>('POST', '/v1/auth/logout'),

  me: () => call<Me>('GET', '/v1/me'),
  deleteAccount: () => call<void>('DELETE', '/v1/me'),

  makeWish: (personRef: string, phones: string[]) =>
    call<{ wish: ServerWish; matched: boolean; match_id?: string }>('POST', '/v1/wishes', { person_ref: personRef, phones }),
  withdrawWish: (personRef: string) => call<void>('DELETE', `/v1/wishes/${personRef}`),
  listWishes: () => call<{ wishes: ServerWish[] }>('GET', '/v1/wishes'),

  listMatches: () => call<{ matches: ServerMatch[] }>('GET', '/v1/matches'),
  markSeen: (id: string) => call<void>('POST', `/v1/matches/${id}/seen`),

  block: (phones: string[]) => call<void>('POST', '/v1/blocks', { phones }),
  unblock: (phones: string[]) => call<void>('POST', '/v1/blocks/remove', { phones }),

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
