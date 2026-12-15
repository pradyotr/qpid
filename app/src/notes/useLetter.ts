import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as db from '../lib/db';
import type { Page } from '../lib/types';
import { cleanPages, isBlank, newPage, type SheetPage } from './pages';

/** Puts your own pages and marks on top of what is already in the notebook. */
function merge(base: SheetPage[], own: Page[]): SheetPage[] {
  const marks = new Map(own.map((p) => [p.id, p]));
  const known = new Set(base.map((p) => p.id));
  const out: SheetPage[] = base.map((p) => {
    const m = marks.get(p.id);
    return m ? { ...p, strokes: m.strokes, stickers: m.stickers } : p;
  });
  const added = own.filter((p) => !known.has(p.id));
  return [...out, ...(added.length ? added : [newPage()])];
}

// Everything you made: new pages, and older pages with something of yours on them.
const ownPages = (pages: SheetPage[]): SheetPage[] => pages.filter((p) => !p.under || !isBlank(p));

const NOTHING: SheetPage[] = [];

/**
 * The letter you are writing. It is saved as a draft while you write, so a call, a
 * crash or a full battery can't lose it. `base` is what the notebook already holds
 * (null while it loads, or while you are not writing).
 */
export function useLetter(draftKey: string, base: SheetPage[] | null = NOTHING) {
  const [pages, setPages] = useState<SheetPage[]>([]);
  const now = useRef(pages);
  now.current = pages;
  const open = useRef(false); // false = don't save drafts (not loaded yet, or sent)

  useEffect(() => {
    if (!base) {
      open.current = false;
      setPages([]);
      return;
    }
    if (open.current) {
      // New pages arrived while you were writing. Keep yours on top.
      setPages(merge(base, ownPages(now.current)));
      return;
    }
    let gone = false;
    db.getDraft(draftKey)
      .catch(() => null)
      .then((draft) => {
        if (gone) return;
        open.current = true;
        setPages(merge(base, draft ?? []));
      });
    return () => {
      gone = true;
    };
  }, [draftKey, base]);

  const save = useCallback(async () => {
    const own = cleanPages(ownPages(now.current));
    await (own.length ? db.putDraft(draftKey, own) : db.dropDraft(draftKey));
  }, [draftKey]);

  useEffect(() => {
    if (!open.current) return;
    const t = setTimeout(() => {
      if (open.current) save().catch(() => {});
    }, 700);
    return () => clearTimeout(t);
  }, [pages, save]);

  /** The letter is sent or saved: the draft is no longer needed. */
  const finish = useCallback(async () => {
    open.current = false;
    await db.dropDraft(draftKey);
  }, [draftKey]);

  /** Asks what to do with an unfinished letter, then calls `go`. */
  const leave = (go: () => void) => {
    if (!cleanPages(ownPages(pages)).length) {
      finish().finally(go);
      return;
    }
    Alert.alert('keep this for later?', "it's not finished yet. it can wait here until you come back.", [
      { text: 'keep writing', style: 'cancel' },
      { text: 'throw it away', style: 'destructive', onPress: () => finish().finally(go) },
      {
        text: 'keep it',
        onPress: () => {
          open.current = false;
          save().finally(go);
        },
      },
    ]);
  };

  return { pages, setPages, finish, leave, empty: !cleanPages(ownPages(pages)).length };
}
