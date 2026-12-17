// Only the website uses this: the link that people share, such as https://<site>/@priya.

/** The address of a profile. */
export const linkTo = (username: string) => `${window.location.origin}/@${username}`;

/** The username in the last part of an address ("@Priya" → "priya"), or null. The server's rule is in account.go. */
export function usernameIn(handle: string | undefined): string | null {
  const m = /^@([a-z0-9][a-z0-9._]{1,22}[a-z0-9])$/.exec((handle ?? '').toLowerCase());
  return m && m[1];
}

// Whose link brought this person here, while they sign in or make a profile. It stays out of the address of
// those pages, because the bot check runs there and must not learn who someone wants to write to.
let wanted: string | null = null;

export function comeBackTo(username: string) {
  wanted = username;
}

/** Where to go after signing in. */
export function afterSignIn(): '/' | `/@${string}` {
  const to = wanted;
  wanted = null;
  return to ? `/@${to}` : '/';
}
