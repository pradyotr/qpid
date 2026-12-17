import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { api, type ServerNotification } from '../lib/api';
import * as db from '../lib/db';
import { onNews } from '../lib/live';
import { isUnread, strangerName } from '../lib/notebooks';
import type { Notebook } from '../lib/types';
import { colors, fonts, radius, shadow } from '../theme';
import { Body, Hand } from './ui';

/** What happened, in words. The server knows only that there is a new page. */
function words(n: Notebook): string {
  if (n.entryCount <= 1) return 'a bottle washed up on your shore';
  return `the ${strangerName(n.id)} wrote back`;
}

function ago(iso: string): string {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

type Row = ServerNotification & { text: string; gone: boolean };

/** The bell, with everything that happened while you were away. */
export function Bell() {
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const { notifications } = await api.listNotifications();
    setRows(
      await Promise.all(
        (notifications ?? []).map(async (x) => {
          const n = x.ref ? await db.getNotebook(x.ref) : null;
          return { ...x, text: n ? words(n) : 'a bottle that has drifted away', gone: !n };
        }),
      ),
    );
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
            ListEmptyComponent={<Body soft style={{ padding: 16 }}>nothing yet. the sea is calm.</Body>}
            renderItem={({ item }) => (
              <Pressable
                disabled={item.gone}
                onPress={() => {
                  setOpen(false);
                  router.push(`/notebook/${item.ref}`);
                }}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.cream }]}
              >
                <View style={[styles.dot, item.read && { backgroundColor: 'transparent' }]} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.text, !item.read && { fontFamily: fonts.uiBold }]}>{item.text}</Text>
                  <Text style={styles.when}>{ago(item.created_at)}</Text>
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
  const [toast, setToast] = useState<Notebook | null>(null);

  useEffect(
    () =>
      onNews(async (events) => {
        for (const e of events) {
          if (e.type !== 'notebook' || !e.ref || path === '/shore' || path === `/notebook/${e.ref}`) continue;
          const n = await db.getNotebook(e.ref);
          if (n && !n.ended && isUnread(n)) setToast(n);
        }
      }),
    [path],
  );
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast || path === '/shore' || path === `/notebook/${toast.id}`) return null;
  return (
    <Animated.View key={toast.updatedAt} entering={FadeInUp.duration(260)} exiting={FadeOutUp.duration(200)} style={styles.toastBox} pointerEvents="box-none" role="status">
      <Pressable
        style={styles.toast}
        onPress={() => {
          setToast(null);
          router.push(`/notebook/${toast.id}`);
        }}
      >
        <Text style={styles.toastText}>{words(toast)}</Text>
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
