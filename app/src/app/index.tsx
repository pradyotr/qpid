import { useCallback, useEffect, useState } from 'react';
import { AppState, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import * as db from '../lib/db';
import type { MatchRow, Person, Wish } from '../lib/types';
import { isLive } from '../lib/types';
import { syncFromServer } from '../lib/wishes';
import { Envelope } from '../components/Envelope';
import { Body, Hand, PillButton, WishHearts } from '../components/ui';
import { colors, fonts, radius, shadow } from '../theme';

const WISH_CAP = 3;

type Row = { person: Person; count: number; wish: Wish | null; matched: boolean };

export default function Home() {
  const [rows, setRows] = useState<Row[]>([]);
  const [unseen, setUnseen] = useState<{ match: MatchRow; name: string }[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const loadLocal = useCallback(async () => {
    const [people, wishes] = await Promise.all([db.peopleOnMyMind(), db.allWishes()]);
    const byRef = new Map(wishes.map((w) => [w.personRef, w]));
    const out: Row[] = [];
    for (const p of people) {
      const match = await db.matchForPerson(p.person.ref);
      out.push({ person: p.person, count: p.count, wish: byRef.get(p.person.ref) ?? null, matched: !!match });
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
      await loadLocal();
    } catch {
      // Offline is fine: the diary works without the server.
    } finally {
      setRefreshing(false);
    }
  }, [loadLocal]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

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
        <Pressable onPress={() => router.push('/settings')} hitSlop={12} style={styles.gear}>
          <Text style={{ fontSize: 20, color: colors.inkSoft }}>⚙︎</Text>
        </Pressable>
      </View>

      <View style={styles.wishBar}>
        <WishHearts used={activeCount} cap={WISH_CAP} />
        <Body soft style={{ fontSize: 13 }}>
          {activeCount === 0
            ? 'no wishes out yet'
            : `${activeCount} of ${WISH_CAP} wishes out in the world`}
        </Body>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.person.ref}
        contentContainerStyle={{ padding: 20, paddingBottom: 140, gap: 14 }}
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
            {rows.length > 0 && <Hand size={22} style={{ color: colors.inkSoft, fontFamily: fonts.hand }}>on your mind</Hand>}
          </View>
        }
        ListEmptyComponent={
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
            onPress={() => router.push(`/person/${item.person.ref}`)}
          />
        )}
      />

      <View style={styles.fabWrap} pointerEvents="box-none">
        <PillButton label="✎  write to someone" onPress={() => router.push('/pick')} style={{ paddingHorizontal: 34 }} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingTop: 6 },
  gear: { padding: 6 },
  wishBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 24, marginTop: -4 },
  matchBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radius.m,
    backgroundColor: colors.blush,
    ...shadow,
  },
  empty: { alignItems: 'center', gap: 10, marginTop: 70, paddingHorizontal: 20 },
  fabWrap: { position: 'absolute', bottom: 34, left: 0, right: 0, alignItems: 'center' },
});
