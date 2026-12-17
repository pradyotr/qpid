// A saved person keeps a copy of their profile, so that the list works offline. This brings the copies up to date.
import { api } from './api';
import * as db from './db.web';

let last = 0;

/** Returns true if something changed. It asks the server at most every 20 seconds. */
export async function refreshProfiles(): Promise<boolean> {
  if (Date.now() - last < 20_000) return false;
  const people = (await db.allPersons()).filter((p) => p.profile);
  if (!people.length) return false;
  last = Date.now();
  let changed = false;
  const { profiles } = await api.lookProfiles(people.map((p) => p.profile!.id));
  for (const p of people) {
    const now = profiles.find((x) => x.id === p.profile!.id);
    // Someone who is gone, or who blocked you, keeps the copy you have.
    if (!now || (now.picture === p.profile!.picture && now.username === p.profile!.username)) continue;
    await db.setProfile(p.ref, { id: now.id, username: now.username, picture: now.picture });
    changed = true;
  }
  return changed;
}
