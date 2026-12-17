// What the website keeps in this browser: copies of the bottles, and drafts. It has the functions
// of db.ts that the website's screens use. Letters come later, with encrypted sync.
//
// Nothing here is encrypted: the key would have to sit next to it.
import { forgetKeys } from './boxes';
import type { MatchRow, Note, Notebook, NotebookEntry, Page, Person } from './types';

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('qpid', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('notebooks', { keyPath: 'id' });
      r.result.createObjectStore('entries', { keyPath: ['notebookId', 'seq'] });
      r.result.createObjectStore('drafts');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return opening;
}

type Store = 'notebooks' | 'entries' | 'drafts';

async function run<T>(store: Store, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open()).transaction(store, mode);
  const r = f(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(r.result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? r.error);
  });
}

const ofNotebook = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);

export async function wipeLocal(): Promise<void> {
  for (const s of ['notebooks', 'entries', 'drafts'] as const) await run(s, 'readwrite', (x) => x.clear());
  await forgetKeys();
}

export async function putNotebook(n: Notebook) {
  await run('notebooks', 'readwrite', (s) => s.put(n));
}

export async function getNotebook(id: string): Promise<Notebook | null> {
  return (await run<Notebook | undefined>('notebooks', 'readonly', (s) => s.get(id))) ?? null;
}

/** Newest activity first. */
export async function notebooksOf(kind: Notebook['kind']): Promise<Notebook[]> {
  const all = await run<Notebook[]>('notebooks', 'readonly', (s) => s.getAll());
  return all.filter((n) => n.kind === kind).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export async function keepOnlyNotebooks(ids: string[]) {
  const keep = new Set(ids);
  for (const id of await run('notebooks', 'readonly', (s) => s.getAllKeys())) {
    if (keep.has(id as string)) continue;
    await run('entries', 'readwrite', (s) => s.delete(ofNotebook(id as string)));
    await run('notebooks', 'readwrite', (s) => s.delete(id));
  }
}

export async function lastEntrySeq(notebookId: string): Promise<number> {
  const list = await entriesOf(notebookId);
  return list[list.length - 1]?.seq ?? 0;
}

export async function putEntry(e: NotebookEntry) {
  await run('entries', 'readwrite', (s) => s.put(e));
}

export function entriesOf(notebookId: string): Promise<NotebookEntry[]> {
  return run<NotebookEntry[]>('entries', 'readonly', (s) => s.getAll(ofNotebook(notebookId)));
}

export async function getDraft(key: string): Promise<Page[] | null> {
  return (await run<Page[] | undefined>('drafts', 'readonly', (s) => s.get(key))) ?? null;
}

export async function putDraft(key: string, pages: Page[]) {
  await run('drafts', 'readwrite', (s) => s.put(pages, key));
}

export async function dropDraft(key: string) {
  await run('drafts', 'readwrite', (s) => s.delete(key));
}

// Matches and letters are not on the website yet.
export const getMatch = async (_id: string): Promise<MatchRow | null> => null;
export const getPerson = async (_ref: string): Promise<Person | null> => null;
export const notesFor = async (_ref: string): Promise<Note[]> => [];
