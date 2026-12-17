// End-to-end encryption for shared notebooks (NaCl box: X25519 + XSalsa20-Poly1305).
// The secret keys stay in this phone's Keychain or Keystore. The server gets only the
// public keys and passes on boxes that it can't open.
import * as Crypto from 'expo-crypto';
import { alone, getKept, keep, unkeep } from './keep';
import nacl from 'tweetnacl';

/** Bottles and matches use different keys, so a match can't recognise you in a bottle. */
export type Purpose = 'bottle' | 'match';

nacl.setPRNG((x, n) => {
  x.set(Crypto.getRandomBytes(n));
});

const keyName = (p: Purpose) => `qpid.box.${p}`;
const cache = new Map<Purpose, nacl.BoxKeyPair>();

export async function myKeys(p: Purpose): Promise<nacl.BoxKeyPair> {
  let pair = cache.get(p);
  if (!pair) {
    // Two tabs that start together must not each make a pair: only one could be kept.
    pair = await alone(keyName(p), async () => {
      const saved = await getKept(keyName(p));
      if (saved) return nacl.box.keyPair.fromSecretKey(fromBase64(saved));
      const fresh = nacl.box.keyPair();
      await keep(keyName(p), toBase64(fresh.secretKey));
      return fresh;
    });
    cache.set(p, pair);
  }
  return pair;
}

/** The secret keys, to carry them to another browser of the same person. Lock them before they leave. */
export async function exportKeys(): Promise<{ bottle: string; match: string }> {
  return { bottle: toBase64((await myKeys('bottle')).secretKey), match: toBase64((await myKeys('match')).secretKey) };
}

export async function importKeys(keys: { bottle: string; match: string }) {
  cache.clear();
  await keep(keyName('bottle'), keys.bottle);
  await keep(keyName('match'), keys.match);
}

export async function forgetKeys() {
  cache.clear();
  await unkeep(keyName('bottle'));
  await unkeep(keyName('match'));
}

export async function seal(text: string, p: Purpose, peerKey: string): Promise<{ box: string; myKey: string }> {
  const me = await myKeys(p);
  const nonce = nacl.randomBytes(nacl.box.nonceLength);
  const sealed = nacl.box(new TextEncoder().encode(text), nonce, fromBase64(peerKey), me.secretKey);
  const out = new Uint8Array(nonce.length + sealed.length);
  out.set(nonce);
  out.set(sealed, nonce.length);
  return { box: toBase64(out), myKey: toBase64(me.publicKey) };
}

/** Returns null if the box was made for another key, for example from before a reinstall. */
export async function unseal(box: string, p: Purpose, peerKey: string): Promise<string | null> {
  const me = await myKeys(p);
  const bytes = fromBase64(box);
  const n = nacl.box.nonceLength;
  const open = nacl.box.open(bytes.subarray(n), bytes.subarray(0, n), fromBase64(peerKey), me.secretKey);
  return open && new TextDecoder().decode(open);
}

/** The key that opens the pages between me and one other person. For a report: it opens nobody else's pages. */
export async function sharedKey(p: Purpose, peerKey: string): Promise<string> {
  return toBase64(nacl.box.before(fromBase64(peerKey), (await myKeys(p)).secretKey));
}

export function toBase64(b: Uint8Array): string {
  const parts: string[] = [];
  const step = 0x6000; // a multiple of 3, so the pieces join without padding
  for (let i = 0; i < b.length; i += step) {
    parts.push(btoa(String.fromCharCode.apply(null, b.subarray(i, i + step) as unknown as number[])));
  }
  return parts.join('');
}

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
