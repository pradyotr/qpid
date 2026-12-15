// A letter is a small notebook: a list of pages. Every position on a page is
// divided by the page width, so a page looks the same on every phone.
import * as Crypto from 'expo-crypto';
import type { Page, Sticker, Stroke } from '../lib/types';

/** A page is at least this tall, as a multiple of its width. Long text makes it taller. */
export const PAGE_RATIO = 1.5;
/** Font sizes and margins are designed for a page this wide, and scale from there. */
export const PAGE_WIDTH = 360;
export const MAX_PAGES = 30;

/**
 * A page on screen. `under` is ink that is already dry: pages from earlier entries of a
 * shared notebook. You can doodle and stick photos on top of it, but not change it.
 */
export type SheetPage = Page & { under?: Page[]; mine?: boolean; label?: string; soaked?: boolean };

export const newPage = (): SheetPage => ({ id: Crypto.randomUUID(), body: '', strokes: [], stickers: [] });

export function isBlank(p: Page): boolean {
  return p.body.trim() === '' && p.strokes.length === 0 && p.stickers.length === 0;
}

/** Drops blank pages and everything that isn't part of the letter. */
export function cleanPages(pages: Page[]): Page[] {
  return pages.filter((p) => !isBlank(p)).map(({ id, body, strokes, stickers }) => ({ id, body: body.trimEnd(), strokes, stickers }));
}

/** The lowest doodle or photo on a page, divided by the width. */
export function lowestInk(layers: Page[]): number {
  let low = 0;
  for (const l of layers) {
    for (const s of l.strokes) for (const p of s.points) if (p[1] > low) low = p[1];
    for (const s of l.stickers) low = Math.max(low, s.y + (s.w * s.ratio) / 2);
  }
  return low;
}

// ---------- pages from other people ----------

const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null;

function readStroke(v: any): Stroke | null {
  const size = num(v?.size, 0.0005, 0.2);
  if (size === null || !/^#[0-9a-f]{6}$/i.test(v?.color) || !Array.isArray(v?.points)) return null;
  const points: Stroke['points'] = [];
  for (const p of v.points.slice(0, 5000)) {
    const x = num(p?.[0], -2, 3), y = num(p?.[1], -2, 20), pr = num(p?.[2], 0, 1);
    if (x !== null && y !== null && pr !== null) points.push([x, y, pr]);
  }
  return points.length ? { points, color: v.color, size } : null;
}

function readSticker(v: any): Sticker | null {
  const x = num(v?.x, -1, 2), y = num(v?.y, -1, 20), w = num(v?.w, 0.02, 3), ratio = num(v?.ratio, 0.05, 20), rot = num(v?.rot, -1000, 1000);
  // Only pictures inside the letter itself. A web address would tell its owner who is reading.
  if (typeof v?.uri !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v.uri)) return null;
  if (x === null || y === null || w === null || ratio === null || rot === null) return null;
  return { id: String(v.id ?? '').slice(0, 64) || Crypto.randomUUID(), uri: v.uri, x, y, w, ratio, rot };
}

const list = <T,>(v: unknown, max: number, read: (x: any) => T | null): T[] =>
  Array.isArray(v) ? v.slice(0, max).map(read).filter((x): x is T => x !== null) : [];

/** Reads a page that came from outside this phone. Anything malformed is left out. */
export function readPage(v: any): Page | null {
  if (typeof v?.id !== 'string' || v.id.length > 64) return null;
  return {
    id: v.id,
    body: typeof v.body === 'string' ? v.body.slice(0, 20_000) : '',
    strokes: list(v.strokes, 3000, readStroke),
    stickers: list(v.stickers, 40, readSticker),
  };
}

export const readPages = (v: unknown): Page[] => list(v, MAX_PAGES, readPage);
