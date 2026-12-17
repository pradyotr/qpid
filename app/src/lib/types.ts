// A person you know. They live only on this phone. `ref` is a random UUID.
// The server sees the ref, but it means nothing without this phone.
export type Person = {
  ref: string;
  name: string;
  phones: string[]; // E.164. Empty for someone you only know by name: no wishes until you add a number
  createdAt: number;
  blocked: boolean;
  /** Their profile, if you chose one. Only on the website for now. */
  profile?: ProfileLink;
};

export type ProfileLink = { id: string; username: string; picture: string | null };

/** Can a wish reach them? Not if you only have a name. */
export const reachable = (p: Person) => p.phones.length > 0 || !!p.profile;

// One pen stroke. Points are [x, y, pressure], with x and y divided by the canvas
// width. A note then looks the same at any size.
export type Stroke = {
  points: [number, number, number][];
  color: string;
  size: number; // relative to canvas width
};

// A photo, cut out and stuck on a page. x and y are its center; every length is divided by the page width.
export type Sticker = {
  id: string;
  uri: string; // the picture itself, as a data: URI
  x: number;
  y: number;
  w: number;
  ratio: number; // height / width
  rot: number; // radians
};

export type Page = {
  id: string;
  body: string;
  strokes: Stroke[];
  stickers: Sticker[];
};

export type Note = {
  id: string;
  personRef: string;
  style: string;
  pages: Page[];
  wished: boolean; // did writing this note send or refresh a wish?
  shared: boolean; // did you put it in the notebook you share with this person?
  createdAt: number;
};

export type WishStatus = 'active' | 'expired' | 'matched' | 'withdrawn';

export type Wish = {
  personRef: string;
  status: WishStatus;
  createdAt: string;
  refreshedAt: string;
  expiresAt: string;
};

export type MatchRow = {
  id: string;
  personRef: string;
  matchedAt: string;
  seen: boolean;
};

// A notebook two people write in. Its pages are end-to-end encrypted on the way.
export type Notebook = {
  id: string;
  kind: 'bottle' | 'match';
  matchId: string | null;
  entryCount: number;
  readSeq: number;
  lastMine: boolean;
  ended: boolean;
  /** A bottle that I threw, not one that washed up for me. Missing on copies saved before it existed. */
  thrown?: boolean;
  peerKey: string | null;
  /** Only for open bottles: the other person has qpid open now. */
  peerHere?: boolean;
  updatedAt: string;
};

export type NotebookEntry = {
  notebookId: string;
  seq: number;
  mine: boolean;
  createdAt: string;
  payload: string | null; // decrypted JSON; null if this phone can't open it
};

export function isLive(w: Wish | null | undefined): boolean {
  return !!w && w.status === 'active' && new Date(w.expiresAt).getTime() > Date.now();
}
