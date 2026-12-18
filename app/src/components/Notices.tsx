import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { api, type ServerNotification } from '../lib/api';
import * as db from '../lib/db';
import { onNews } from '../lib/live';
import { bottleNames, isUnread } from '../lib/notebooks';
import { isLive } from '../lib/types';
import { daysLeft } from '../lib/wishes';
import { colors, fonts, radius, shadow } from '../theme';
import { Body, Hand } from './ui';

/** What happened, in words, and where it leads. The server knows only that something happened. */
async function describe(x: Pick<ServerNotification, 'kind' | 'ref' | 'created_at'>): Promise<{ text: string; href: string | null }> {
  const nameOf = async (personRef?: string) => (personRef && (await db.getPerson(personRef))?.name) || 'someone';
  if (x.kind === 'match') {
    const m = x.ref ? await db.getMatch(x.ref) : null;
    if (!m) return { text: 'you matched with someone', href: null };
    return { text: `you & ${await nameOf(m.personRef)} are thinking of each other`, href: `/match/${m.id}` };
  }
  if (x.kind === 'captain') return { text: "thank you, captain! your tip keeps qpid afloat. the captain's hat ⚓ is now next to your name", href: '/settings' };
  const n = x.ref ? await db.getNotebook(x.ref) : null;
  if (!n) return { text: 'a bottle that has drifted away', href: null };
  const href = `/notebook/${n.id}`;
  if (n.matchId) return { text: `${await nameOf((await db.getMatch(n.matchId))?.personRef)} wrote in your notebook`, href };
  if (n.entryCount <= 1) return { text: 'a bottle washed up on your shore', href };
  return { text: `the ${bottleNames(n).them} wrote back`, href };
}

/** Wishes that end soon. Only this browser knows who they are for. */
async function endingWishes(): Promise<Row[]> {
  const soon = (await db.allWishes()).filter((w) => isLive(w) && daysLeft(w) <= 2);
  return Promise.all(
    soon.map(async (w, i) => ({
      id: -1 - i, kind: 'match' as const, ref: null, created_at: '', read: true,
      text: `your wish for ${(await db.getPerson(w.personRef))?.name ?? 'someone'} ends ${daysLeft(w) <= 1 ? 'within a day' : 'in 2 days'}. a new letter keeps it alive`,
      href: `/person/${w.personRef}`,
    })),
  );
}

function ago(iso: string): string {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

type Row = ServerNotification & { text: string; href: string | null };

/** The bell, with everything that happened while you were away. */
export function Bell() {
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const { notifications } = await api.listNotifications();
    setRows([...(await endingWishes()), ...(await Promise.all((notifications ?? []).map(async (x) => ({ ...x, ...(await describe(x)) }))))]);
  }, []);

  useEffect(() => {
    load().catch(() => {});
    return onNews(() => {
      load().catch(() => {});
    });
  }, [load]);

  const fresh = rows.filter((r) => !r.read).length;
  const toggle = () => {
    setOpen(!open);
    if (open && fresh) api.readNotifications().then(load).catch(() => {});
  };

  return (
    <View style={{ zIndex: 20 }}>
      <Pressable onPress={toggle} hitSlop={10} style={styles.bell} role="button" aria-label={fresh ? `notifications, ${fresh} new` : 'notifications'} aria-expanded={open}>
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Path d="M12 3.2c-3.4 0-5.6 2.5-5.6 5.8 0 4.6-1.9 5.8-1.9 7.3h15c0-1.5-1.9-2.7-1.9-7.3 0-3.3-2.2-5.8-5.6-5.8Z" fill={colors.paper} stroke={colors.ink} strokeWidth={1.7} strokeLinejoin="round" />
          <Path d="M9.8 19.2a2.3 2.3 0 0 0 4.4 0" fill="none" stroke={colors.ink} strokeWidth={1.7} strokeLinecap="round" />
        </Svg>
        {fresh > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{fresh}</Text>
          </View>
        )}
      </Pressable>
      {open && (
        <View style={styles.list}>
          <Hand size={26} style={{ paddingHorizontal: 16, paddingTop: 12 }}>what you missed</Hand>
          <FlatList
            data={rows}
            keyExtractor={(r) => String(r.id)}
            ListEmptyComponent={<Body soft style={{ padding: 16 }}>nothing yet. all is calm.</Body>}
            renderItem={({ item }) => (
              <Pressable
                disabled={!item.href}
                onPress={() => {
                  setOpen(false);
                  router.push(item.href!);
                }}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.cream }]}
              >
                <View style={[styles.dot, item.read && { backgroundColor: 'transparent' }]} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.text, !item.read && { fontFamily: fonts.uiBold }]}>{item.text}</Text>
                  {!!item.created_at && <Text style={styles.when}>{ago(item.created_at)}</Text>}
                </View>
              </Pressable>
            )}
          />
        </View>
      )}
    </View>
  );
}

/** A small pop-up for a page that arrives while you are somewhere else. The shore shows it in its own list. */
export function Toasts() {
  const path = usePathname();
  const [toast, setToast] = useState<{ text: string; href: string } | null>(null);

  useEffect(
    () =>
      onNews(async (events) => {
        for (const e of events) {
          // While you write or look at a match, that screen tells you by itself.
          if (e.type === 'match' && !/^\/(write|match)\//.test(path)) {
            const m = e.ref ? await db.getMatch(e.ref) : null; // without a ref, a match ended
            if (!m || m.seen) continue;
            const { text, href } = await describe({ kind: 'match', ref: m.id, created_at: '' });
            if (href) setToast({ text, href });
          }
          if (e.type !== 'notebook' || !e.ref || path === `/notebook/${e.ref}`) continue;
          const n = await db.getNotebook(e.ref);
          if (!n || n.ended || !isUnread(n) || (n.kind === 'bottle' && path === '/shore')) continue;
          const { text, href } = await describe({ kind: 'notebook', ref: e.ref, created_at: '' });
          if (href) setToast({ text, href });
        }
      }),
    [path],
  );
  useEffect(() => {
    if (!toast) return;
    if (path === toast.href) return setToast(null);
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast, path]);

  if (!toast || path === toast.href) return null;
  return (
    <Animated.View key={toast.text} entering={FadeInUp.duration(260)} exiting={FadeOutUp.duration(200)} style={styles.toastBox} pointerEvents="box-none" role="status">
      <Pressable
        style={styles.toast}
        onPress={() => {
          setToast(null);
          router.push(toast.href);
        }}
      >
        <Text style={styles.toastText}>{toast.text}</Text>
        <Text style={styles.toastOpen}>open</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bell: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 3, right: 1, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.wax, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { fontFamily: fonts.uiBold, fontSize: 11, color: '#FFFFFF' },
  list: { position: 'absolute', top: 48, right: 0, width: 300, maxHeight: 380, backgroundColor: colors.paper, borderRadius: radius.m, overflow: 'hidden', ...shadow },
  row: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'flex-start' },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7, backgroundColor: colors.wax },
  text: { fontFamily: fonts.ui, fontSize: 15, color: colors.ink },
  when: { fontFamily: fonts.ui, fontSize: 12.5, color: '#75665E' },
  toastBox: { position: 'absolute', top: 16, left: 16, right: 16, alignItems: 'center', zIndex: 50 },
  toast: { flexDirection: 'row', gap: 16, alignItems: 'center', backgroundColor: colors.ink, borderRadius: radius.pill, paddingVertical: 13, paddingHorizontal: 22, ...shadow },
  toastText: { fontFamily: fonts.uiSemi, fontSize: 15, color: colors.paper, flexShrink: 1 },
  toastOpen: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.blush },
});
