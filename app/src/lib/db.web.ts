// What the website keeps in this browser. It has the same functions as db.ts, on IndexedDB.
//
// Nothing here is encrypted: the key would have to sit next to it. Signing out deletes it all.
// Saved names and letters also go to the vault (vault.web.ts), locked, for the person's other browsers.
import * as Crypto from 'expo-crypto';
import { forgetKeys } from './boxes';
import { isLive, type MatchRow, type Note, type Notebook, type NotebookEntry, type Page, type Person, type ProfileLink, type Wish } from './types';

const STORES = {
  notebooks: { keyPath: 'id' },
  entries: { keyPath: ['notebookId', 'seq'] },
  drafts: undefined,
  persons: { keyPath: 'ref' },
  notes: { keyPath: 'id' },
  wishes: { keyPath: 'personRef' },
  matches: { keyPath: 'id' },
  pending: { keyPath: 'id' }, // changes that the vault doesn't have yet
  meta: undefined,
};
type Store = keyof typeof STORES;
const ALL = Object.keys(STORES) as Store[];

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('qpid', 2);
    r.onupgradeneeded = () => {
      for (const s of ALL) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, STORES[s]);
    };
    r.onsuccess = () => {
      // Another tab with a newer version needs to upgrade: let go, and open again at the next call.
      r.result.onversionchange = () => {
        r.result.close();
        opening = null;
      };
      resolve(r.result);
    };
    r.onerror = () => {
      opening = null;
      reject(r.error);
    };
  });
  return opening;
}

/** Runs `f` in one transaction: all of it happens, or nothing. */
async function tx<T>(stores: Store[], mode: IDBTransactionMode, f: (s: (name: Store) => IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const t = (await open()).transaction(stores, mode);
  const r = f((name) => t.objectStore(name));
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(r?.result as T);
    t.onabort = t.onerror = () => reject(t.error);
  });
}

const get = async <T>(s: Store, key: IDBValidKey): Promise<T | null> => (await tx<T | undefined>([s], 'readonly', (o) => o(s).get(key))) ?? null;
const all = <T>(s: Store, range?: IDBKeyRange): Promise<T[]> => tx<T[]>([s], 'readonly', (o) => o(s).getAll(range));
const put = (s: Store, value: unknown, key?: IDBValidKey) => tx([s], 'readwrite', (o) => void o(s).put(value, key));
const del = (s: Store, key: IDBValidKey | IDBKeyRange) => tx([s], 'readwrite', (o) => void o(s).delete(key));

export async function wipeLocal(): Promise<void> {
  await tx(ALL, 'readwrite', (o) => ALL.forEach((s) => o(s).clear()));
  await forgetKeys();
}

// ---------- what goes to the vault ----------

export type Pending = { id: string; kind: 'person' | 'note'; stamp: string };

let changed = () => {};
export function onChange(f: () => void) {
  changed = f;
}

/** Saves or deletes something together with the reminder to send it, so neither can exist without the other. */
async function save(kind: Pending['kind'], id: string, value: Person | Note | null) {
  const s = kind === 'person' ? 'persons' : 'notes';
  await tx([s, 'pending'], 'readwrite', (o) => {
    if (value) o(s).put(value);
    else o(s).delete(id);
    o('pending').put({ id, kind, stamp: Crypto.randomUUID() } satisfies Pending);
  });
  changed();
}

export const pending = () => all<Pending>('pending');
export const isPending = async (id: string) => !!(await get('pending', id));
/** Forgets a reminder, unless the thing changed again in the meantime. */
export async function sent(p: Pending) {
  if ((await get<Pending>('pending', p.id))?.stamp === p.stamp) await del('pending', p.id);
}

export async function putRemote(kind: 'person' | 'note' | 'gone', id: string, value: Person | Note | null) {
  if (kind !== 'gone') return void (await put(kind === 'person' ? 'persons' : 'notes', value));
  await tx(['persons', 'notes'], 'readwrite', (o) => {
    o('persons').delete(id);
    o('notes').delete(id);
  });
}
export const getRev = async () => (await get<number>('meta', 'rev')) ?? 0;
export const setRev = (rev: number) => put('meta', rev, 'rev');

// ---------- persons ----------

export const getPerson = (ref: string) => get<Person>('persons', ref);
export const allPersons = () => all<Person>('persons');

const nameless = (p: Person) => !p.phones.length && !p.profile;

async function add(p: Omit<Person, 'ref' | 'createdAt' | 'blocked'>): Promise<Person> {
  const person: Person = { ...p, ref: Crypto.randomUUID(), createdAt: Date.now(), blocked: false };
  await save('person', person.ref, person);
  return person;
}

export async function ensurePerson(name: string, phones: string[]): Promise<Person> {
  return (await allPersons()).find((p) => p.phones.some((ph) => phones.includes(ph))) ?? add({ name, phones });
}

/** Finds the person saved for this profile, or saves a new one. */
export async function ensureProfile(name: string, profile: ProfileLink): Promise<Person> {
  const same = await ownerOfProfile(profile.id);
  if (!same) return add({ name, phones: [], profile });
  const fresh = { ...same, profile }; // they may have a new picture
  if (JSON.stringify(fresh) !== JSON.stringify(same)) await save('person', same.ref, fresh);
  return fresh;
}

/** People saved by name only who have a letter or a draft. */
export async function namedOnly(): Promise<Person[]> {
  const [people, notes, drafts] = await Promise.all([allPersons(), all<Note>('notes'), tx<IDBValidKey[]>(['drafts'], 'readonly', (o) => o('drafts').getAllKeys())]);
  const used = new Set([...notes.map((n) => n.personRef), ...drafts.map((k) => String(k).replace(/^person:/, ''))]);
  return people.filter((p) => nameless(p) && used.has(p.ref)).sort((a, b) => a.name.localeCompare(b.name));
}

export async function ensureNamed(name: string): Promise<Person> {
  return (await allPersons()).find((p) => nameless(p) && p.name.toLowerCase() === name.toLowerCase()) ?? add({ name, phones: [] });
}

export async function ownerOf(phones: string[], exceptRef: string): Promise<Person | null> {
  return (await allPersons()).find((p) => p.ref !== exceptRef && p.phones.some((ph) => phones.includes(ph))) ?? null;
}

export async function ownerOfProfile(profileId: string): Promise<Person | null> {
  return (await allPersons()).find((p) => p.profile?.id === profileId) ?? null;
}

async function change(ref: string, what: Partial<Person>) {
  const p = await getPerson(ref);
  if (p) await save('person', ref, { ...p, ...what });
}

export const setPhones = (ref: string, phones: string[]) => change(ref, { phones: phones.slice(0, 5) });
/** Ties someone saved by name only to their profile. */
export const setProfile = (ref: string, profile: ProfileLink) => change(ref, { profile });
export const setBlocked = (ref: string, blocked: boolean) => change(ref, { blocked });

/** Moves the letters and the draft of a name-only person to someone saved earlier, then forgets the name. */
export async function mergeInto(from: string, to: string) {
  for (const n of await notesFor(from)) await save('note', n.id, { ...n, personRef: to });
  const draft = await getDraft(`person:${from}`);
  if (draft) {
    await putDraft(`person:${to}`, [...((await getDraft(`person:${to}`)) ?? []), ...draft]);
    await dropDraft(`person:${from}`);
  }
  await save('person', from, null);
}

// ---------- notes ----------

export async function saveNote(n: Omit<Note, 'id' | 'createdAt' | 'wished' | 'shared'>): Promise<Note> {
  const note: Note = { ...n, id: Crypto.randomUUID(), createdAt: Date.now(), wished: false, shared: false };
  await save('note', note.id, note);
  return note;
}

export const getNote = (id: string) => get<Note>('notes', id);

async function edit(id: string, what: Partial<Note>) {
  const n = await getNote(id);
  if (n) await save('note', id, { ...n, ...what });
}

export const updateNote = (id: string, pages: Page[]) => edit(id, { pages });
export const markNoteWished = (id: string) => edit(id, { wished: true });
export const markNoteShared = (id: string) => edit(id, { shared: true });
export const deleteNote = (id: string) => save('note', id, null);

export async function notesFor(personRef: string): Promise<Note[]> {
  return (await all<Note>('notes')).filter((n) => n.personRef === personRef).sort((a, b) => b.createdAt - a.createdAt);
}

/** People you've written to, most recent first. Someone with a live wish or a match stays on the list without letters. */
export async function peopleOnMyMind(): Promise<{ person: Person; lastNoteAt: number; count: number }[]> {
  const [people, notes, matches, wishes] = await Promise.all([allPersons(), all<Note>('notes'), allMatches(), allWishes()]);
  const tied = new Set([...matches.map((m) => m.personRef), ...wishes.filter(isLive).map((w) => w.personRef)]);
  return people
    .map((person) => {
      const own = notes.filter((n) => n.personRef === person.ref);
      return { person, count: own.length, lastNoteAt: Math.max(...own.map((n) => n.createdAt), own.length ? 0 : person.createdAt) };
    })
    .filter((x) => x.count > 0 || tied.has(x.person.ref))
    .sort((a, b) => b.lastNoteAt - a.lastNoteAt);
}

// ---------- wishes & matches (copies of server state) ----------

export const putWish = async (w: Wish) => void (await put('wishes', w));
export const getWish = (personRef: string) => get<Wish>('wishes', personRef);
export const allWishes = () => all<Wish>('wishes');

export async function putMatch(m: MatchRow) {
  const old = await getMatch(m.id);
  await put('matches', { ...m, seen: m.seen || !!old?.seen });
}
export const getMatch = (id: string) => get<MatchRow>('matches', id);
export async function allMatches(): Promise<MatchRow[]> {
  return (await all<MatchRow>('matches')).sort((a, b) => Date.parse(b.matchedAt) - Date.parse(a.matchedAt));
}
/** Forgets a match that ended. Its notebook goes with the next sync, so the letters in it are no longer shared. */
export async function dropMatch(id: string) {
  const m = await getMatch(id);
  if (!m) return;
  for (const n of await notesFor(m.personRef)) if (n.shared) await edit(n.id, { shared: false });
  await del('matches', id);
}
export const matchForPerson = async (personRef: string) => (await allMatches()).find((m) => m.personRef === personRef) ?? null;
export const unseenMatches = async () => (await allMatches()).filter((m) => !m.seen);
export async function markMatchSeenLocal(id: string) {
  const m = await getMatch(id);
  if (m) await put('matches', { ...m, seen: true });
}

// ---------- shared notebooks ----------

const ofNotebook = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);

export const putNotebook = async (n: Notebook) => void (await put('notebooks', n));
export const getNotebook = (id: string) => get<Notebook>('notebooks', id);

/** Newest activity first. */
export async function notebooksOf(kind: Notebook['kind']): Promise<Notebook[]> {
  return (await all<Notebook>('notebooks')).filter((n) => n.kind === kind).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export async function keepOnlyNotebooks(ids: string[]) {
  const keep = new Set(ids);
  for (const { id } of await all<Notebook>('notebooks')) {
    if (!keep.has(id)) {
      await tx(['entries', 'notebooks'], 'readwrite', (o) => {
        o('entries').delete(ofNotebook(id));
        o('notebooks').delete(id);
      });
    }
  }
}

export async function lastEntrySeq(notebookId: string): Promise<number> {
  const list = await entriesOf(notebookId);
  return list[list.length - 1]?.seq ?? 0;
}

export const putEntry = async (e: NotebookEntry) => void (await put('entries', e));
export const entriesOf = (notebookId: string) => all<NotebookEntry>('entries', ofNotebook(notebookId));

// ---------- drafts (they stay in this browser) ----------

export const getDraft = (key: string) => get<Page[]>('drafts', key);
export const putDraft = async (key: string, pages: Page[]) => void (await put('drafts', pages, key));
export const dropDraft = async (key: string) => void (await del('drafts', key));
