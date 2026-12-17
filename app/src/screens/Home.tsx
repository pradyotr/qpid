import { useCallback, useEffect, useState } from 'react';
import { AppState, FlatList, Platform, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, usePathname } from 'expo-router';
import * as db from '../lib/db';
import type { MatchRow, Person, Wish } from '../lib/types';
import { isLive } from '../lib/types';
import { wishCap } from '../lib/limits';
import { onNews } from '../lib/live';
import { syncFromServer } from '../lib/wishes';
import { isUnread, syncNotebooks } from '../lib/notebooks';
import { BOTTLES } from '../lib/variant';
import { Envelope } from '../components/Envelope';
import { Bell } from '../components/Notices';
import { Bob, BottleArt, Sea } from '../components/Sea';
import { Body, Hand, PillButton, WishHearts } from '../components/ui';
import { colors, fonts, radius, shadow } from '../theme';

type Row = { person: Person; count: number; wish: Wish | null; matched: boolean; newPages: boolean };

/** Everyone you write to. `side`: in the bar beside the other screens, on a wide website. */
export default function Home({ side }: { side?: boolean }) {
  const path = usePathname();
  const [rows, setRows] = useState<Row[]>([]);
  const [unseen, setUnseen] = useState<{ match: MatchRow; name: string }[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [bottles, setBottles] = useState({ total: 0, fresh: 0 });

  const loadLocal = useCallback(async () => {
    const [people, wishes, shared, atSea] = await Promise.all([
      db.peopleOnMyMind(), db.allWishes(), db.notebooksOf('match'), db.notebooksOf('bottle'),
    ]);
    const unreadMatches = new Set(shared.filter(isUnread).map((n) => n.matchId));
    setBottles({ total: atSea.length, fresh: atSea.filter(isUnread).length });
    const byRef = new Map(wishes.map((w) => [w.personRef, w]));
    const out: Row[] = [];
    for (const p of people) {
      const match = await db.matchForPerson(p.person.ref);
      out.push({ person: p.person, count: p.count, wish: byRef.get(p.person.ref) ?? null, matched: !!match, newPages: !!match && unreadMatches.has(match.id) });
    }
    setRows(out);
    setActiveCount(wishes.filter(isLive).length);

    const um = await db.unseenMatches();
    const named = await Promise.all(um.map(async (m) => ({ match: m, name: (await db.getPerson(m.personRef))?.name ?? 'someone' })));
    setUnseen(named);
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadLocal();
      await syncFromServer();
      await syncNotebooks();
      await loadLocal();
    } catch {
      // Offline is fine: the diary works without the server.
    } finally {
      setRefreshing(false);
    }
  }, [loadLocal]);

  // Look again when this screen comes back, or when the screen beside it changes.
  const shown = side || path === '/';
  useEffect(() => {
    if (shown) refresh();
  }, [shown, path, refresh]);
  useEffect(() => onNews(() => {
    loadLocal();
  }), [loadLocal]);

  // Without push (e.g. AltStore builds), a match appears when the app comes back to the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Hand size={46} style={{ color: colors.wax }}>qpid</Hand>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {Platform.OS === 'web' && <Bell />}
          <Pressable onPress={() => router.push('/settings')} hitSlop={12} style={styles.gear} role="button" aria-label="settings">
            <Text style={{ fontSize: 20, color: colors.inkSoft }}>⚙︎</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.wishBar}>
        <WishHearts used={activeCount} cap={wishCap()} />
        <Body soft style={{ fontSize: 13 }}>
          {activeCount === 0
            ? 'no wishes out yet'
            : wishCap() === 1 ? "your wish is in fate's hands" : `${activeCount} of ${wishCap()} wishes in fate's hands`}
        </Body>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.person.ref}
        contentContainerStyle={{ width: '100%', maxWidth: 620, alignSelf: 'center', padding: 20, paddingBottom: 140, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.rose} />}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {unseen.map(({ match, name }) => (
              <Pressable key={match.id} onPress={() => router.push(`/match/${match.id}`)} style={styles.matchBanner}>
                <Text style={{ fontSize: 24 }}>💞</Text>
                <View style={{ flex: 1 }}>
                  <Hand size={24}>you & {name}</Hand>
                  <Body soft style={{ fontSize: 13 }}>are thinking of each other. tap to see ✨</Body>
                </View>
              </Pressable>
            ))}
            {BOTTLES && <Pressable onPress={() => router.push('/shore')} style={({ pressed }) => [styles.shore, pressed && { transform: [{ scale: 0.985 }] }]}>
              <Sea height={112} level={0.5}>
                <Bob style={{ position: 'absolute', right: 34, bottom: 18 }} tilt={18}>
                  <BottleArt size={32} />
                </Bob>
              </Sea>
              <View style={styles.shoreText} pointerEvents="none">
                <Hand size={25}>{bottles.fresh > 0 ? 'something washed up!' : 'message in a bottle'}</Hand>
                <Body style={{ fontSize: 13 }}>
                  {bottles.fresh > 0
                    ? `${bottles.fresh} ${bottles.fresh === 1 ? 'bottle is' : 'bottles are'} waiting on the shore`
                    : bottles.total > 0 ? 'walk down to the shore' : 'write to a stranger across the sea'}
                </Body>
              </View>
            </Pressable>}
            {rows.length > 0 && <Hand size={22} style={{ color: colors.inkSoft, fontFamily: fonts.hand }}>on your mind</Hand>}
          </View>
        }
        ListEmptyComponent={side ? undefined :
          <View style={styles.empty}>
            <Text style={{ fontSize: 46 }}>💌</Text>
            <Hand size={30} style={{ textAlign: 'center' }}>who's been on your mind lately?</Hand>
            <Body soft style={{ textAlign: 'center' }}>
              write them a letter. they won't see it.{'\n'}but if they're thinking of you too… we'll let you both know.
            </Body>
          </View>
        }
        renderItem={({ item }) => (
          <Envelope
            person={item.person}
            wish={item.wish}
            count={item.count}
            matched={item.matched}
            newPages={item.newPages}
            open={side && path === `/person/${item.person.ref}`}
            onPress={() => router.push(`/person/${item.person.ref}`)}
          />
        )}
      />

      {!(side && !rows.length) && <View style={styles.fabWrap} pointerEvents="box-none">
        <PillButton label="✎  write to someone" onPress={() => router.push('/pick')} style={{ paddingHorizontal: 34 }} />
      </View>}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  header: { width: '100%', maxWidth: 620, alignSelf: 'center', zIndex: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingTop: 6 },
  gear: { padding: 6 },
  wishBar: { width: '100%', maxWidth: 620, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 24, marginTop: -4 },
  matchBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radius.m,
    backgroundColor: colors.blush,
    ...shadow,
  },
  shore: { borderRadius: radius.m, overflow: 'hidden', ...shadow },
  shoreText: { position: 'absolute', left: 18, top: 12 },
  empty: { alignItems: 'center', gap: 10, marginTop: 46, paddingHorizontal: 20 },
  fabWrap: { position: 'absolute', bottom: 34, left: 0, right: 0, alignItems: 'center' },
});
