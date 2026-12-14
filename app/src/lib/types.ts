// A person you know. They live only on this phone. `ref` is a random UUID.
// The server sees the ref, but it means nothing without this phone.
export type Person = {
  ref: string;
  name: string;
  phones: string[]; // E.164
  createdAt: number;
  blocked: boolean;
};

// One pen stroke. Points are [x, y, pressure], with x and y divided by the canvas
// width. A note then looks the same at any size.
export type Stroke = {
  points: [number, number, number][];
  color: string;
  size: number; // relative to canvas width
};

export type Note = {
  id: string;
  personRef: string;
  style: string;
  body: string;
  strokes: Stroke[];
  wished: boolean; // did writing this note send or refresh a wish?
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

export function isLive(w: Wish | null | undefined): boolean {
  return !!w && w.status === 'active' && new Date(w.expiresAt).getTime() > Date.now();
}
