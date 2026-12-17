// Keeps the letters, the saved names and the notebook keys the same in every browser of one person.
// Each item is locked with the vault key before it leaves. The server can't open any of them.
import { api, ApiError } from './api';
import { exportKeys, fromBase64, importKeys, toBase64 } from './boxes';
import * as db from './db.web';
import { getKept, keep, unkeep } from './keep';
import { resetNotebookSession } from './notebooks';
import { lock, unlock } from './secrets.web';
import type { Note, Person } from './types';

const KEY = 'qpid.vault';
/** Every account has one item with this id: the secret keys of its notebooks. */
const KEYS_ITEM = '00000000-0000-4000-8000-000000000001';

type Item = { v: 1; t: 'person'; d: Person } | { v: 1; t: 'note'; d: Note } | { v: 1; t: 'keys'; d: { bottle: string; match: string } };

let key: Uint8Array | null = null;

export async function openVault(k?: Uint8Array): Promise<boolean> {
  if (k) {
    key = k;
    await keep(KEY, toBase64(k));
  } else {
    const saved = await getKept(KEY);
    key = saved ? fromBase64(saved) : null;
  }
  return !!key;
}

export async function closeVault() {
  key = null;
  await unkeep(KEY);
}

export const vaultKey = () => key;

const seal = (x: Item) => lock(new TextEncoder().encode(JSON.stringify(x)), key!);

/** A new account: save this browser's notebook keys, so that other browsers get the same ones. */
export async function saveKeys() {
  await api.putVaultItem(KEYS_ITEM, seal({ v: 1, t: 'keys', d: await exportKeys() }));
}

/** Gets everything that changed elsewhere. */
export async function pull() {
  if (!key) return;
  for (;;) {
    const { items } = await api.vaultChanges(await db.getRev());
    if (!items?.length) return;
    for (const { id, rev, box } of items) {
      await read(id, box);
      await db.setRev(rev);
    }
  }
}

async function read(id: string, box: string | null) {
  if (await db.isPending(id)) return; // changed here too, and not sent yet: ours is newer
  if (!box) {
    await db.putRemote('gone', id, null);
    return;
  }
  const bytes = unlock(box, key!);
  if (!bytes) {
    console.warn('qpid: an item in the vault could not be opened');
    return;
  }
  const x = JSON.parse(new TextDecoder().decode(bytes)) as Item;
  if (x.t === 'keys') {
    await importKeys(x.d);
    resetNotebookSession();
  } else await db.putRemote(x.t, id, x.d);
}

export type SyncState = { waiting: number; problem: string | null };
let state: SyncState = { waiting: 0, problem: null };
const listeners = new Set<(s: SyncState) => void>();
export function onSyncState(f: (s: SyncState) => void): () => void {
  listeners.add(f);
  f(state);
  return () => {
    listeners.delete(f);
  };
}
async function tell(problem: string | null) {
  state = { waiting: (await db.pending()).length, problem };
  listeners.forEach((f) => f(state));
}

let running: Promise<void> | null = null;
let again = false;
let retry: ReturnType<typeof setTimeout> | undefined;

/** Sends what changed here. Changes made while it runs are sent too. */
export function push(): Promise<void> {
  again = true;
  running ??= (async () => {
    while (again) {
      again = false;
      await send();
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

async function send() {
  if (!key) return;
  clearTimeout(retry);
  let problem: string | null = null;
  for (const p of await db.pending()) {
    const d = p.kind === 'person' ? await db.getPerson(p.id) : await db.getNote(p.id);
    try {
      await api.putVaultItem(p.id, d ? seal({ v: 1, t: p.kind, d } as Item) : null);
      await db.sent(p);
    } catch (e) {
      problem = e instanceof ApiError ? e.message : 'something went wrong';
      if (e instanceof ApiError && e.status === 0) break; // offline: the others would fail too
    }
  }
  await tell(problem);
  if (problem) retry = setTimeout(push, 20_000);
}

db.onChange(() => {
  push().catch(() => {});
});

/** Both ways. */
export async function syncVault() {
  if (!key) return;
  await pull();
  await push();
}
