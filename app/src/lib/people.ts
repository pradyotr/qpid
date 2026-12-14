// Builds one list of "people" from the address book, entirely on this phone.
//
// One human often has several contact cards (WhatsApp import, an old SIM, a
// work entry...). Cards that share any phone number are merged with union-find,
// so each human appears once. The address book is never uploaded.
import { Contact, ContactField, getPermissionsAsync, requestPermissionsAsync } from 'expo-contacts';
import type { CountryCode } from 'libphonenumber-js';
import { normalize } from './phone';

export type Candidate = {
  key: string; // stable within one load: the sorted numbers
  name: string;
  phones: string[]; // E.164, deduped
};

export async function contactsPermission(ask: boolean): Promise<boolean> {
  const res = ask ? await requestPermissionsAsync() : await getPermissionsAsync();
  return res.granted;
}

export async function loadCandidates(defaultCountry: CountryCode | undefined, myPhone: string): Promise<Candidate[]> {
  const details = await Contact.getAllDetails([ContactField.FULL_NAME, ContactField.PHONES] as const);

  const cards = details
    .map((c) => ({
      name: (c.fullName ?? '').trim(),
      phones: Array.from(
        new Set(
          (c.phones ?? [])
            .map((p) => (p.number ? normalize(p.number, defaultCountry) : null))
            .filter((p): p is string => !!p && p !== myPhone),
        ),
      ),
    }))
    .filter((c) => c.phones.length > 0);

  return mergeCards(cards);
}

/** Merges cards that share a phone number. Exported for tests. */
export function mergeCards(cards: { name: string; phones: string[] }[]): Candidate[] {
  const parent = cards.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const owner = new Map<string, number>();

  cards.forEach((c, i) => {
    for (const ph of c.phones) {
      const j = owner.get(ph);
      if (j === undefined) owner.set(ph, i);
      else parent[find(i)] = find(j);
    }
  });

  const groups = new Map<number, { names: string[]; phones: Set<string> }>();
  cards.forEach((c, i) => {
    const root = find(i);
    const g = groups.get(root) ?? { names: [], phones: new Set<string>() };
    if (c.name) g.names.push(c.name);
    c.phones.forEach((p) => g.phones.add(p));
    groups.set(root, g);
  });

  return Array.from(groups.values())
    .map((g) => {
      const phones = Array.from(g.phones).sort();
      // Prefer the longest name ("Riya Sharma" beats "Riya").
      const name = g.names.sort((a, b) => b.length - a.length)[0] ?? phones[0];
      return { key: phones.join('|'), name, phones };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
