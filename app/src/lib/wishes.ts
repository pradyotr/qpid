// Connects the local diary to the server's matching.
import { api, ApiError, fromServerWish } from './api';
import * as db from './db';
import { wishCap } from './limits';
import type { Person, Wish } from './types';
import { isLive } from './types';

export type WishOutcome =
  | { kind: 'matched'; matchId: string }
  | { kind: 'wished'; wish: Wish }
  | { kind: 'diary'; reason: 'cap' | 'cooldown' | 'already_matched' | 'offline' | 'other'; message: string };

const MESSAGES: Record<string, string> = {
  cooldown: "you took back a wish for them recently. this one's kept in your diary for now.",
  already_matched: "you two already found each other 💞 this one's just for your diary.",
  offline: "couldn't reach qpid, so this letter is safe in your diary. try sending the wish again later.",
};

/** "all 3 of your wishes are in fate's hands" */
export const allWishesOut = () => (wishCap() === 1 ? "your one wish is already in fate's hands (verify your email in settings to have 3)" : `all ${wishCap()} of your wishes are in fate's hands`);

/** Sends or refreshes the wish for this person. The note itself never leaves the phone. */
export async function sendWish(person: Person): Promise<WishOutcome> {
  try {
    const res = await api.makeWish(person);
    const wish = fromServerWish(res.wish);
    await db.putWish(wish);
    if (res.matched && res.match_id) {
      await db.putMatch({ id: res.match_id, personRef: person.ref, matchedAt: wish.refreshedAt, seen: false });
      return { kind: 'matched', matchId: res.match_id };
    }
    return { kind: 'wished', wish };
  } catch (e) {
    const code = e instanceof ApiError ? e.code : 'other';
    const reason =
      code === 'wish_cap_reached' ? 'cap'
      : code === 'cooldown' ? 'cooldown'
      : code === 'already_matched' ? 'already_matched'
      : code === 'offline' ? 'offline'
      : 'other';
    const message = (code === 'wish_cap_reached' ? `${allWishesOut()}, so this one went to your diary 🤍` : MESSAGES[code]) ?? (e instanceof Error ? e.message : 'something went wrong');
    return { kind: 'diary', reason, message };
  }
}

/** Pulls wishes and matches from the server into the local copy. Returns unseen matches. */
export async function syncFromServer() {
  const [{ wishes }, { matches }] = await Promise.all([api.listWishes(), api.listMatches()]);
  // The server lists newest first. Keep the newest wish per person.
  const seen = new Set<string>();
  for (const w of wishes) {
    if (seen.has(w.person_ref)) continue;
    seen.add(w.person_ref);
    await db.putWish(fromServerWish(w));
  }
  // A match that the server no longer lists was ended by one of the two.
  const still = new Set(matches.map((m) => m.id));
  for (const m of await db.allMatches()) if (!still.has(m.id)) await db.dropMatch(m.id);
  for (const m of matches) {
    await db.putMatch({ id: m.id, personRef: m.person_ref, matchedAt: m.matched_at, seen: !!m.seen_at });
  }
  return db.unseenMatches();
}

export async function activeWishCount(): Promise<number> {
  return (await db.allWishes()).filter(isLive).length;
}

export function daysLeft(w: Wish): number {
  return Math.max(0, Math.ceil((new Date(w.expiresAt).getTime() - Date.now()) / 86_400_000));
}

/** Fraction of the wish window left, from 0 to 1. */
export function lifeLeft(w: Wish): number {
  const start = new Date(w.refreshedAt).getTime();
  const end = new Date(w.expiresAt).getTime();
  return Math.min(1, Math.max(0, (end - Date.now()) / Math.max(1, end - start)));
}
