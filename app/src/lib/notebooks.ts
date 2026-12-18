// Notebooks that two people write in: bottles and match notebooks.
// Each turn adds one encrypted entry: new pages, plus doodles and photos added to older pages.
import * as Crypto from 'expo-crypto';
import { api, ApiError, type ServerNotebook } from './api';
import { myKeys, seal, sharedKey, toBase64, unseal } from './boxes';
import * as db from './db';
import type { Notebook, NotebookEntry, Page } from './types';
import { cleanPages, readPages, type SheetPage } from '../notes/pages';

type Payload = { v: 1; pages: Page[]; marks: Page[]; writtenAt?: number };

// The server accepts 3 MB per entry. Leave room for the encryption overhead.
const MAX_PAYLOAD = 2_900_000;

export class TooBigError extends Error {
  constructor() {
    super('that letter has too many photos to travel in one go. try taking one out.');
  }
}

const fromServer = (n: ServerNotebook): Notebook => ({
  id: n.id,
  kind: n.kind,
  matchId: n.match_id,
  entryCount: n.entry_count,
  readSeq: n.read_seq,
  lastMine: n.last_mine,
  ended: n.ended,
  thrown: !!n.thrown,
  peerKey: n.peer_key,
  peerHere: !!n.peer_here,
  updatedAt: n.updated_at,
});

export const isUnread = (n: Notebook) => !n.lastMine && n.readSeq < n.entryCount;
/** The open bottle, thrown or found. Everyone has only one at a time. */
export const openBottle = (all: Notebook[]) => all.find((n) => n.kind === 'bottle' && !n.ended && n.entryCount > 0);
export const isMyTurn = (n: Notebook) => !n.ended && (n.kind === 'match' || !n.lastMine);

let keysSent = false;
async function sendKeys(force = false) {
  if (keysSent && !force) return;
  const [bottle, match] = await Promise.all([myKeys('bottle'), myKeys('match')]);
  await api.putKeys(toBase64(bottle.publicKey), toBase64(match.publicKey));
  keysSent = true;
}

/** Call after signing in or out: the next account must register its keys again. */
export function resetNotebookSession() {
  keysSent = false;
}

let running: Promise<void> | null = null;
/** Brings the local notebooks up to date. Calls that overlap share one run. */
export function syncNotebooks(): Promise<void> {
  running ??= sync().finally(() => {
    running = null;
  });
  return running;
}

/** Waits for a sync that is running now. */
export const syncDone = () => (running ?? Promise.resolve()).catch(() => {});

/** Like syncNotebooks, but never joins a run that started before this call: that run may have missed the news. */
export async function syncAgain(): Promise<void> {
  if (running) await running.catch(() => {});
  return syncNotebooks();
}

async function sync() {
  await sendKeys();
  const { notebooks } = await api.listNotebooks();
  const list = (notebooks ?? []).map(fromServer);
  await db.keepOnlyNotebooks(list.map((n) => n.id));
  for (const n of list) {
    // Save the pages before the notebook: a notebook never claims pages that aren't here yet.
    let last = await db.lastEntrySeq(n.id);
    while (last < n.entryCount) {
      const { entries } = await api.listEntries(n.id, last);
      if (!entries?.length) break;
      for (const e of entries) {
        let payload = await unseal(e.box, n.kind, e.peer_key).catch(() => null);
        if (payload && n.kind === 'bottle') payload = markPhotos(payload, !!e.photos);
        await db.putEntry({ notebookId: n.id, seq: e.seq, mine: e.mine, createdAt: e.created_at, payload });
        last = e.seq;
      }
    }
    await db.putNotebook(n);
  }
}

// Set on a bottle page as it arrives, from the server: its writer wears the crown. The writer can't set it,
// because this overwrites whatever the page says.
const PHOTOS = '__qpidPhotos';

function markPhotos(payload: string, photos: boolean): string {
  try {
    const data = JSON.parse(payload);
    if (!data || typeof data !== 'object') return payload;
    if (!photos) {
      // Only a crown's photos are kept: the others never reach the screen.
      const strip = (v: unknown) => (Array.isArray(v) ? v.map((p) => (p && typeof p === 'object' ? { ...p, stickers: [] } : p)) : v);
      data.pages = strip(data.pages);
      data.marks = strip(data.marks);
    }
    data[PHOTOS] = photos;
    return JSON.stringify(data);
  } catch {
    return payload;
  }
}

/**
 * Turns the entries into one notebook, oldest page first. `them` is how the other person is called.
 * Bottles have no photos, so that strangers can't send pictures, except from someone who wears the crown
 * (the server says so for each page). One that arrives anyway is not shown.
 */
export function assemble(entries: NotebookEntry[], them: string, photos: boolean): SheetPage[] {
  const pages: SheetPage[] = [];
  const byId = new Map<string, SheetPage>();
  for (const e of entries) {
    const day = new Date(e.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const who = e.mine ? 'you' : them;
    let data: any = null;
    try {
      data = e.payload ? JSON.parse(e.payload) : null;
    } catch {
      // Treated like a page that can't be opened.
    }
    if (!data) {
      pages.push({ id: `soaked-${e.seq}`, body: '', strokes: [], stickers: [], under: [], mine: e.mine, label: `${who} · ${day}`, soaked: true });
      continue;
    }
    const allowed = photos || data[PHOTOS] === true;
    const read = (v: unknown) => readPages(v).map((p) => (allowed ? p : { ...p, stickers: [] }));
    const letter = typeof data.writtenAt === 'number' ? new Date(data.writtenAt) : null;
    const label = letter
      ? `${who} · a letter from ${letter.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
      : `${who} · ${day}`;
    read(data.pages).forEach((p, i) => {
      if (byId.has(p.id)) return;
      const sheet: SheetPage = { id: p.id, body: '', strokes: [], stickers: [], under: [p], mine: e.mine, label: i === 0 ? label : undefined };
      byId.set(p.id, sheet);
      pages.push(sheet);
    });
    for (const m of read(data.marks)) byId.get(m.id)?.under!.push({ ...m, body: '' });
  }
  return pages;
}

/** What you added in this turn. */
export function additions(pages: SheetPage[]): Payload {
  return {
    v: 1,
    pages: cleanPages(pages.filter((p) => !p.under)),
    marks: cleanPages(pages.filter((p) => p.under).map((p) => ({ ...p, body: '' }))),
  };
}

export const hasAdditions = (pages: SheetPage[]) => {
  const a = additions(pages);
  return a.pages.length + a.marks.length > 0;
};

async function add(n: Notebook, payload: Payload, clientId: string): Promise<Notebook> {
  if (!n.peerKey) throw new ApiError(409, 'not_ready', 'they need to open the newest qpid first');
  const text = JSON.stringify(payload);
  if (text.length > MAX_PAYLOAD) throw new TooBigError();
  const { box, myKey } = await seal(text, n.kind, n.peerKey);
  return fromServer(await api.addEntry(n.id, { client_id: clientId, sender_key: myKey, recipient_key: n.peerKey, box }));
}

/** Adds to a notebook. If either phone got new keys since the last sync, it encrypts again for the new ones. */
export async function sendEntry(n: Notebook, payload: Payload, clientId: string): Promise<void> {
  await sendKeys();
  try {
    await add(n, payload, clientId);
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'key_changed') throw e;
    await sendKeys(true);
    const { notebooks } = await api.listNotebooks();
    const fresh = n.matchId ? await api.openMatchNotebook(n.matchId) : (notebooks ?? []).find((x) => x.id === n.id);
    if (!fresh) throw e;
    await add(fromServer(fresh), payload, clientId);
  }
  // The pages are on their way. A failed sync here must not look like a failed send.
  await syncNotebooks().catch(() => {});
}

/** Takes back a bottle that nobody answered. The letter becomes a draft again, ready for another reader. */
export async function takeBack(n: Notebook): Promise<void> {
  const [first] = await db.entriesOf(n.id);
  const pages = first?.payload ? readPages(JSON.parse(first.payload).pages) : [];
  if (pages.length) await db.putDraft('bottle', pages);
  await api.endNotebook(n.id);
  await syncAgain().catch(() => {});
}

/** Reports a bottle, with the keys that let a moderator read it. */
export async function reportBottle(id: string, reason: string): Promise<void> {
  const mine = toBase64((await myKeys('bottle')).publicKey);
  const peers = new Set<string>();
  for (let last = 0; peers.size < 10; ) {
    const { entries } = await api.listEntries(id, last);
    if (!entries?.length) break;
    for (const e of entries) {
      if (e.my_key === mine) peers.add(e.peer_key);
      last = e.seq;
    }
  }
  await api.reportNotebook(id, reason, await Promise.all([...peers].slice(0, 10).map((k) => sharedKey('bottle', k))));
}

/** A bottle that is being thrown. Keep it between tries, so a retry can't throw a second one. */
export type Throw = { clientId: string; drawn?: Notebook };

export async function throwBottle(pages: SheetPage[], t: Throw): Promise<string> {
  await sendKeys();
  const payload = additions(pages);
  if (JSON.stringify(payload).length > MAX_PAYLOAD) throw new TooBigError();
  t.drawn ??= fromServer(await api.drawBottle());
  try {
    await add(t.drawn, payload, t.clientId);
  } catch (e) {
    // That reader is gone or has a new phone: let the tide pick again.
    if (!(e instanceof ApiError) || !['key_changed', 'not_ready', 'not_found'].includes(e.code)) throw e;
    await sendKeys(true);
    t.drawn = fromServer(await api.drawBottle());
    await add(t.drawn, payload, t.clientId);
  }
  await syncNotebooks().catch(() => {});
  return t.drawn.id;
}

/** The notebook of a match. It is created the first time either person opens it. */
export async function openMatchNotebook(matchId: string): Promise<Notebook> {
  await sendKeys();
  const n = fromServer(await api.openMatchNotebook(matchId));
  await syncNotebooks();
  await db.putNotebook(n);
  return n;
}

/** The id of a match's notebook. Works offline once the notebook has pages. */
export async function matchNotebookId(matchId: string): Promise<string> {
  const here = (await db.notebooksOf('match')).find((n) => n.matchId === matchId);
  return (here ?? (await openMatchNotebook(matchId))).id;
}

/** Copies letters from your diary into the shared notebook, oldest first. */
export async function shareLetters(n: Notebook, noteIds: string[]): Promise<void> {
  const notes = (await Promise.all(noteIds.map(db.getNote))).filter((x) => x !== null).sort((a, b) => a.createdAt - b.createdAt);
  for (const note of notes) {
    const pages = cleanPages(note.pages).map((p) => ({ ...p, id: Crypto.randomUUID() }));
    // The letter's own id makes a retry safe: the server keeps one copy per id.
    await sendEntry(n, { v: 1, pages, marks: [], writtenAt: note.createdAt }, note.id);
    await db.markNoteShared(note.id);
  }
}

export async function markRead(n: Notebook) {
  if (n.readSeq >= n.entryCount) return;
  await db.putNotebook({ ...n, readSeq: n.entryCount });
  api.markNotebookRead(n.id, n.entryCount).catch(() => {});
}

// ---------- names for strangers ----------

// 64 of each: 4096 names. Changing a list renames every bottle.
const MOODS = [
  'sleepy', 'moonlit', 'gentle', 'drifting', 'curious', 'starry', 'shy', 'golden',
  'dreamy', 'misty', 'merry', 'quiet', 'wandering', 'cozy', 'brave', 'sunny',
  'breezy', 'bright', 'calm', 'cheerful', 'clever', 'dancing', 'dazzling', 'dewy',
  'early', 'fluffy', 'friendly', 'giggly', 'glowing', 'happy', 'hopeful', 'humming',
  'jolly', 'kind', 'lively', 'lucky', 'mellow', 'nimble', 'patient', 'peaceful',
  'playful', 'polite', 'pearly', 'rosy', 'shiny', 'silver', 'singing', 'smiling',
  'snowy', 'snug', 'soft', 'sparkly', 'splashy', 'steady', 'sunlit', 'tender',
  'thoughtful', 'tiny', 'twinkly', 'velvet', 'warm', 'whistling', 'winking', 'witty',
];
const FRIENDS = [
  'otter', 'seahorse', 'gull', 'turtle', 'starfish', 'puffin', 'jellyfish', 'pelican',
  'seal', 'crab', 'dolphin', 'narwhal', 'octopus', 'penguin', 'clownfish', 'beluga',
  'manatee', 'heron', 'sandpiper', 'tern', 'cormorant', 'albatross', 'kingfisher', 'flamingo',
  'swan', 'duckling', 'goose', 'lobster', 'shrimp', 'prawn', 'cuttlefish', 'squid',
  'nautilus', 'urchin', 'anemone', 'coral', 'oyster', 'scallop', 'cockle', 'limpet',
  'periwinkle', 'conch', 'clam', 'mussel', 'barnacle', 'angelfish', 'butterflyfish', 'pufferfish',
  'seabream', 'sardine', 'minnow', 'goby', 'guppy', 'koi', 'tetra', 'marlin',
  'tuna', 'salmon', 'trout', 'stingray', 'dugong', 'walrus', 'plover', 'egret',
];

/**
 * Nicknames for the two people in a bottle, made from the bottle's random id. They say nothing
 * about the people. Each side has its own, and both see the same two: what you are called here
 * is what the other one reads.
 */
export function bottleNames(n: Pick<Notebook, 'id' | 'thrown'>): { them: string; me: string } {
  const at = (i: number) => parseInt(n.id.slice(i * 2, i * 2 + 2), 16) % 64; // the first 4 bytes of the id are random
  const name = (mood: number, friend: number) => `${MOODS[mood]} ${FRIENDS[friend]}`;
  const thrower = name(at(0), at(1));
  const finder = name(at(2), at(1) === at(3) ? (at(3) + 1) % 64 : at(3)); // never the same animal twice
  return n.thrown ? { them: finder, me: thrower } : { them: thrower, me: finder };
}
