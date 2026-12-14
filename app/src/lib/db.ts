// The local, encrypted diary. Notes are kept only here.
//
// The database is SQLCipher. Its 256-bit key is created on first launch and kept
// in the Keychain or Keystore as "this device only". iCloud and Google backups
// never carry it, so the notes stay on this phone, as designed for v1.
// Encrypted backup is planned for v1.1.
import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type { MatchRow, Note, Person, Stroke, Wish } from './types';

const DB_NAME = 'qpid.db';
const KEY_NAME = 'qpid.db.key';
const SCHEMA_VERSION = 1;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  dbPromise ??= open();
  return dbPromise;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function dbKey(): Promise<string> {
  let key = await SecureStore.getItemAsync(KEY_NAME);
  if (!key) {
    key = toHex(await Crypto.getRandomBytesAsync(32));
    await SecureStore.setItemAsync(KEY_NAME, key, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }
  return key;
}

async function open(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  const key = await dbKey();
  // Raw-key form: SQLCipher uses these 32 bytes directly, with no extra key derivation.
  await db.execAsync(`PRAGMA key = "x'${key}'"`);

  // Without SQLCipher, PRAGMA key does nothing and does not fail. Check that it is really there.
  const cipher = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
  if (!cipher?.cipher_version) {
    if (!__DEV__) throw new Error('qpid: SQLCipher is missing, refusing to store notes unencrypted');
    console.warn('qpid: SQLCipher not available (Expo Go?). Notes are NOT encrypted in this build.');
  }

  await migrate(db);
  return db;
}

async function migrate(db: SQLite.SQLiteDatabase) {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  if (version < 1) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS persons (
        ref TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        phones TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        blocked INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY NOT NULL,
        person_ref TEXT NOT NULL,
        style TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        strokes TEXT NOT NULL DEFAULT '[]',
        wished INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS notes_person ON notes (person_ref, created_at DESC);
      -- Copy of the server's latest wish per person.
      CREATE TABLE IF NOT EXISTS wishes (
        person_ref TEXT PRIMARY KEY NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        refreshed_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY NOT NULL,
        person_ref TEXT NOT NULL,
        matched_at TEXT NOT NULL,
        seen INTEGER NOT NULL DEFAULT 0
      );
    `);
  }
  if (version < SCHEMA_VERSION) await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

/** Deletes the diary and its key. Used when deleting the account. */
export async function wipeLocal(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    await db.closeAsync();
    dbPromise = null;
  }
  await SQLite.deleteDatabaseAsync(DB_NAME);
  await SecureStore.deleteItemAsync(KEY_NAME);
}

// ---------- persons ----------

type PersonRow = { ref: string; name: string; phones: string; created_at: number; blocked: number };
const toPerson = (r: PersonRow): Person => ({
  ref: r.ref,
  name: r.name,
  phones: JSON.parse(r.phones),
  createdAt: r.created_at,
  blocked: !!r.blocked,
});

export async function getPerson(ref: string): Promise<Person | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<PersonRow>('SELECT * FROM persons WHERE ref = ?', ref);
  return r ? toPerson(r) : null;
}

export async function allPersons(): Promise<Person[]> {
  const db = await getDb();
  return (await db.getAllAsync<PersonRow>('SELECT * FROM persons')).map(toPerson);
}

/**
 * Finds the saved person who shares a number with these phones, or saves a new one.
 * The same human keeps the same ref even if their contact card changes.
 */
export async function ensurePerson(name: string, phones: string[]): Promise<Person> {
  const db = await getDb();
  const existing = (await allPersons()).find((p) => p.phones.some((ph) => phones.includes(ph)));
  if (existing) {
    // Keep old numbers too: a wish should still reach someone who changed numbers.
    const merged = Array.from(new Set([...phones, ...existing.phones])).slice(0, 5);
    await db.runAsync('UPDATE persons SET name = ?, phones = ? WHERE ref = ?', name, JSON.stringify(merged), existing.ref);
    return { ...existing, name, phones: merged };
  }
  const person: Person = { ref: Crypto.randomUUID(), name, phones: phones.slice(0, 5), createdAt: Date.now(), blocked: false };
  await db.runAsync(
    'INSERT INTO persons (ref, name, phones, created_at, blocked) VALUES (?, ?, ?, ?, 0)',
    person.ref, person.name, JSON.stringify(person.phones), person.createdAt,
  );
  return person;
}

export async function setBlocked(ref: string, blocked: boolean) {
  const db = await getDb();
  await db.runAsync('UPDATE persons SET blocked = ? WHERE ref = ?', blocked ? 1 : 0, ref);
}

// ---------- notes ----------

type NoteRow = { id: string; person_ref: string; style: string; body: string; strokes: string; wished: number; created_at: number };
const toNote = (r: NoteRow): Note => ({
  id: r.id,
  personRef: r.person_ref,
  style: r.style,
  body: r.body,
  strokes: JSON.parse(r.strokes) as Stroke[],
  wished: !!r.wished,
  createdAt: r.created_at,
});

export async function saveNote(n: Omit<Note, 'id' | 'createdAt' | 'wished'>): Promise<Note> {
  const db = await getDb();
  const note: Note = { ...n, id: Crypto.randomUUID(), createdAt: Date.now(), wished: false };
  await db.runAsync(
    'INSERT INTO notes (id, person_ref, style, body, strokes, wished, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
    note.id, note.personRef, note.style, note.body, JSON.stringify(note.strokes), note.createdAt,
  );
  return note;
}

export async function getNote(id: string): Promise<Note | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<NoteRow>('SELECT * FROM notes WHERE id = ?', id);
  return r ? toNote(r) : null;
}

/** Edits a letter's words and doodles. It never touches the wish. */
export async function updateNote(id: string, body: string, strokes: Stroke[]) {
  const db = await getDb();
  await db.runAsync('UPDATE notes SET body = ?, strokes = ? WHERE id = ?', body, JSON.stringify(strokes), id);
}

export async function markNoteWished(id: string) {
  const db = await getDb();
  await db.runAsync('UPDATE notes SET wished = 1 WHERE id = ?', id);
}

export async function notesFor(personRef: string): Promise<Note[]> {
  const db = await getDb();
  return (await db.getAllAsync<NoteRow>(
    'SELECT * FROM notes WHERE person_ref = ? ORDER BY created_at DESC', personRef,
  )).map(toNote);
}

/** People you've written to, most recent first, with their note count. */
export async function peopleOnMyMind(): Promise<{ person: Person; lastNoteAt: number; count: number }[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<PersonRow & { last: number; n: number }>(`
    SELECT p.*, max(n.created_at) AS last, count(n.id) AS n
    FROM persons p JOIN notes n ON n.person_ref = p.ref
    GROUP BY p.ref ORDER BY last DESC`);
  return rows.map((r) => ({ person: toPerson(r), lastNoteAt: r.last, count: r.n }));
}

// ---------- wishes & matches (copies of server state) ----------

type WishRow = { person_ref: string; status: string; created_at: string; refreshed_at: string; expires_at: string };
const toWish = (r: WishRow): Wish => ({
  personRef: r.person_ref,
  status: r.status as Wish['status'],
  createdAt: r.created_at,
  refreshedAt: r.refreshed_at,
  expiresAt: r.expires_at,
});

export async function putWish(w: Wish) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO wishes (person_ref, status, created_at, refreshed_at, expires_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (person_ref) DO UPDATE SET status = excluded.status, created_at = excluded.created_at,
       refreshed_at = excluded.refreshed_at, expires_at = excluded.expires_at`,
    w.personRef, w.status, w.createdAt, w.refreshedAt, w.expiresAt,
  );
}

export async function getWish(personRef: string): Promise<Wish | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<WishRow>('SELECT * FROM wishes WHERE person_ref = ?', personRef);
  return r ? toWish(r) : null;
}

export async function allWishes(): Promise<Wish[]> {
  const db = await getDb();
  return (await db.getAllAsync<WishRow>('SELECT * FROM wishes')).map(toWish);
}

type MatchDbRow = { id: string; person_ref: string; matched_at: string; seen: number };
const toMatch = (r: MatchDbRow): MatchRow => ({ id: r.id, personRef: r.person_ref, matchedAt: r.matched_at, seen: !!r.seen });

export async function putMatch(m: MatchRow) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO matches (id, person_ref, matched_at, seen) VALUES (?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET seen = max(matches.seen, excluded.seen)`,
    m.id, m.personRef, m.matchedAt, m.seen ? 1 : 0,
  );
}

export async function getMatch(id: string): Promise<MatchRow | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<MatchDbRow>('SELECT * FROM matches WHERE id = ?', id);
  return r ? toMatch(r) : null;
}

export async function matchForPerson(personRef: string): Promise<MatchRow | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<MatchDbRow>('SELECT * FROM matches WHERE person_ref = ? ORDER BY matched_at DESC', personRef);
  return r ? toMatch(r) : null;
}

export async function unseenMatches(): Promise<MatchRow[]> {
  const db = await getDb();
  return (await db.getAllAsync<MatchDbRow>('SELECT * FROM matches WHERE seen = 0 ORDER BY matched_at DESC')).map(toMatch);
}

export async function markMatchSeenLocal(id: string) {
  const db = await getDb();
  await db.runAsync('UPDATE matches SET seen = 1 WHERE id = ?', id);
}
