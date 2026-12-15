import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import * as db from '../lib/db';
import { isMyTurn, isUnread, strangerName, syncNotebooks } from '../lib/notebooks';
import type { Notebook } from '../lib/types';
import { Bob, BottleArt, Sea, sea } from '../components/Sea';
import { Body, Hand, PillButton } from '../components/ui';
import { colors, fonts, radius, shadow } from '../theme';

/** Where bottles wash up. */
export default function Shore() {
  const { height } = useWindowDimensions();
  const [bottles, setBottles] = useState<Notebook[] | null>(null);
  const [draft, setDraft] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const all = await db.notebooksOf('bottle');
    // New ones first, then the ones that wait for you, then the ones at sea, then the old ones.
    const rank = (n: Notebook) => (n.ended ? 3 : isUnread(n) ? 0 : isMyTurn(n) ? 1 : 2);
    setBottles(all.sort((a, b) => rank(a) - rank(b)));
    setDraft(!!(await db.getDraft('bottle')));
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
      await syncNotebooks();
      await load();
    } catch {
      // Offline: show the bottles that are already here.
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const fresh = bottles?.filter(isUnread).length ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: sea.sand }}>
      {/* The sea takes most of the page and washes up on a beach, where the list begins. */}
      <Sea height={height * 0.6} level={0.62} shore>
        <Bob style={{ position: 'absolute', left: '20%', bottom: height * 0.6 * 0.62 * 0.5 }} tilt={-22}>
          <BottleArt size={58} />
        </Bob>
        <Bob style={{ position: 'absolute', right: '16%', bottom: height * 0.6 * 0.62 * 0.7 }} tilt={18} delay={600}>
          <BottleArt size={34} />
        </Bob>
      </Sea>
      <SafeAreaView edges={['top']} style={styles.top} pointerEvents="box-none">
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Body>‹ back</Body>
        </Pressable>
        <Hand size={42}>the shore</Hand>
      </SafeAreaView>

      <FlatList
        data={bottles ?? []}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 130 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={sea.deep} />}
        ListHeaderComponent={
          bottles?.length ? (
            <Hand size={22} style={{ color: colors.inkSoft, fontFamily: fonts.hand }}>
              {fresh > 0 ? (fresh === 1 ? 'look, something washed up!' : `look, ${fresh} bottles washed up!`) : 'your bottles'}
            </Hand>
          ) : undefined
        }
        ListEmptyComponent={
          bottles ? (
            <View style={styles.empty}>
              <Hand size={30} style={{ textAlign: 'center' }}>put a letter in a bottle</Hand>
              <Body soft style={{ textAlign: 'center' }}>
                throw it in, and the sea gives it to one random person, anywhere in the world. if they write back, the same
                bottle returns to you.{'\n\n'}no names. not yours, not theirs.
              </Body>
            </View>
          ) : undefined
        }
        renderItem={({ item }) => <BottleRow bottle={item} onPress={() => router.push(`/notebook/${item.id}`)} />}
      />

      <View style={styles.fab} pointerEvents="box-none">
        <PillButton label={draft ? '🍾  finish your bottle' : '🍾  throw a new bottle'} onPress={() => router.push('/bottle/new')} style={{ paddingHorizontal: 34 }} />
      </View>
    </View>
  );
}

function BottleRow({ bottle, onPress }: { bottle: Notebook; onPress: () => void }) {
  const unread = isUnread(bottle);
  const mine = isMyTurn(bottle);
  const name = strangerName(bottle.id);
  const replied = bottle.entryCount > 1;

  const title = !replied && bottle.lastMine ? 'a bottle at sea' : `the ${name}`;
  const status = bottle.ended
    ? 'drifted away'
    : unread
      ? replied ? 'your bottle came back! open it' : 'washed up just for you. open it'
      : mine
        ? 'in your hands. write back?'
        : replied ? 'floating back to them…' : 'looking for its person…';

  const art = <BottleArt size={30} faded={bottle.ended} />;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, unread && styles.rowNew, pressed && { transform: [{ scale: 0.985 }] }]}>
      <View style={styles.art}>
        {unread || (!mine && !bottle.ended) ? <Bob tilt={14}>{art}</Bob> : <View style={{ transform: [{ rotate: '14deg' }] }}>{art}</View>}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>{title}</Text>
        <Text style={[styles.status, unread && { color: colors.wax }]}>{status}</Text>
        <Text style={styles.meta}>{bottle.entryCount} {bottle.entryCount === 1 ? 'letter' : 'letters'} inside</Text>
      </View>
      {unread && <View style={styles.dot} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 22, top: 8, gap: 2 },
  empty: { alignItems: 'center', gap: 10, marginTop: 24, paddingHorizontal: 14 },
  fab: { position: 'absolute', bottom: 34, left: 0, right: 0, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.paper, borderRadius: radius.m, padding: 14, ...shadow },
  rowNew: { backgroundColor: '#FFF1EE', borderWidth: 1.5, borderColor: colors.blush },
  art: { width: 54, alignItems: 'center' },
  name: { fontFamily: fonts.handBold, fontSize: 27, color: colors.ink, paddingRight: 4 },
  status: { fontFamily: fonts.uiSemi, fontSize: 13.5, color: colors.inkSoft },
  meta: { fontFamily: fonts.ui, fontSize: 12.5, color: colors.inkSoft },
  dot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.wax },
});
