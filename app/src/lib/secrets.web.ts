// What the browser makes from a password or a recovery code. The password itself never leaves this file's callers.
//
//   Argon2id(password, salt) = 64 bytes: the first half signs in, the second half opens the vault key.
//   SHA-512(recovery code)   = 64 bytes: the same two halves. The code is 160 random bits, so it needs no slow hash.
//
// The vault key is random and never changes. A new password only locks it again.
import { argon2id } from 'hash-wasm';
import nacl from 'tweetnacl';
import { fromBase64, toBase64 } from './boxes';

export type Halves = { auth: string; wrap: Uint8Array };

const split = (b: Uint8Array): Halves => ({ auth: toBase64(b.slice(0, 32)), wrap: b.slice(32, 64) });

/** Takes part of a second on purpose: it makes guessing a stolen password slow. Changing a number locks everyone out. */
export async function fromPassword(password: string, salt: Uint8Array): Promise<Halves> {
  const hash = await argon2id({
    password: password.normalize('NFKC'), salt, iterations: 3, memorySize: 64 * 1024, parallelism: 1, hashLength: 64, outputType: 'binary',
  });
  return split(hash);
}

const LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789'; // no I, L, O or U: they look like others, or spell things

export function newRecoveryCode(): string {
  const b = nacl.randomBytes(32);
  return Array.from(b, (x) => LETTERS[x % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
}

export function fromRecoveryCode(code: string): Halves {
  const clean = code.toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0').replace(/[^A-Z0-9]/g, '');
  return split(nacl.hash(new TextEncoder().encode(`qpid recovery:${clean}`)));
}

/** nonce + box */
export function lock(data: Uint8Array, key: Uint8Array): string {
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const box = nacl.secretbox(data, nonce, key);
  const out = new Uint8Array(nonce.length + box.length);
  out.set(nonce);
  out.set(box, nonce.length);
  return toBase64(out);
}

export function unlock(box: string, key: Uint8Array): Uint8Array | null {
  const b = fromBase64(box);
  const n = nacl.secretbox.nonceLength;
  return nacl.secretbox.open(b.subarray(n), b.subarray(0, n), key);
}

export const randomBytes = (n: number) => nacl.randomBytes(n);
