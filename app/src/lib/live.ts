// Live updates. The website has them (live.web.ts). The app looks for news by itself for now.

/** notebook: look at `ref` again. presence: someone came or left. vault: this person changed a letter in another browser. read: they read a notification. sync: the connection is back, look at everything. */
export type LiveEvent = { type: 'notebook' | 'match' | 'presence' | 'vault' | 'read' | 'sync' | 'badge'; ref?: string };

/** Calls you after new pages were fetched. Returns a function that stops it. */
export const onNews = (_f: (events: LiveEvent[]) => void): (() => void) => () => {};
/** Is the connection open? If not, a screen must look for news by itself. */
export const isLive = (): boolean => false;
/** Opens the connection. Returns a function that closes it. */
export const goLive = (_withLetters?: boolean): (() => void) => () => {};
