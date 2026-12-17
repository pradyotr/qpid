import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { usePane } from '../lib/pane';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import * as db from '../lib/db';
import { onNews } from '../lib/live';
import { bottleNames, isMyTurn, isUnread, openBottle, syncNotebooks } from '../lib/notebooks';
import type { Notebook } from '../lib/types';
import { Bob, BottleArt, Sea, sea } from '../components/Sea';
import { Bell } from '../components/Notices';
import { Body, Hand, PillButton } from '../components/ui';
import { isGuest } from '../lib/guest';
import { colors, fonts, radius, shadow } from '../theme';


/** Where bottles wash up. */
export default function Shore() {
  const { height } = usePane();
  const guest = isGuest();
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
      return onNews(() => {
        load();
      });
    }, [refresh, load]),
  );

  const fresh = bottles?.filter(isUnread).length ?? 0;
  const empty = bottles?.length === 0;
  const horizon = height * 0.3;
  const short = height < 560; // a phone on its side, or a small window: leave room for the list
  const seaHeight = height * (empty ? (short ? 1 : 0.8) : short ? 0.42 : 0.62);
  const open = bottles ? openBottle(bottles) : undefined;

  // One bottle at a time: an open one must drift away before the next.
  const go = () => router.push(open ? `/notebook/${open.id}` : '/bottle/new');

  return (
    <View style={{ flex: 1, backgroundColor: sea.sand }}>
      {/* The sea washes up on a beach, where the list begins. With no bottles yet, the sea
          is bigger and the words float in it. The horizon stays put, low enough to keep the
          palm clear of the title, and the moon stays high. */}
      <Sea height={seaHeight} level={1 - horizon / seaHeight} shore moonY={height * 0.144} front={empty ? 0.24 : 0.48}>
        <Bob style={{ position: 'absolute', left: '46%', top: horizon - 28 }} tilt={-22}>
          <BottleArt size={50} />
        </Bob>
        <Bob style={{ position: 'absolute', right: '9%', top: horizon + 6 }} tilt={18} delay={600}>
          <BottleArt size={30} />
        </Bob>
        {empty && <UnderWater short={short} top={horizon + (seaHeight - horizon) * 0.27} water={seaHeight - horizon} />}
      </Sea>
      <SafeAreaView edges={['top']} style={styles.top} pointerEvents="box-none">
        {/* For a guest the shore is the home page. */}
        {!guest && (
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={12} role="button">
            <Body>‹ back</Body>
          </Pressable>
        )}
        <Hand size={42}>the shore</Hand>
        {guest && (
          <View style={styles.corner}>
            <Bell />
            <Pressable onPress={() => router.push('/settings')} hitSlop={10} role="button" style={styles.gear}>
              <Body>settings</Body>
            </Pressable>
          </View>
        )}
      </SafeAreaView>

      <FlatList
        data={bottles ?? []}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ width: '100%', maxWidth: 620, alignSelf: 'center', padding: 20, gap: 12, paddingBottom: 130 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={sea.deep} />}
        ListHeaderComponent={
          bottles?.length ? (
            <Hand size={22} style={{ color: colors.inkSoft, fontFamily: fonts.hand }}>
              {fresh > 0 ? (fresh === 1 ? 'look, something washed up!' : `look, ${fresh} bottles washed up!`) : 'your bottles'}
            </Hand>
          ) : undefined
        }
        renderItem={({ item }) => <BottleRow bottle={item} onPress={() => router.push(`/notebook/${item.id}`)} />}
      />

      <View style={[styles.fab, short && { bottom: 12 }]} pointerEvents="box-none">
        <PillButton label={open ? '🍾  open your bottle' : draft ? '🍾  finish your bottle' : '🍾  throw a new bottle'} onPress={go} style={{ paddingHorizontal: 34 }} />
      </View>
    </View>
  );
}

/** The words for an empty shore, under the water: they sway a little, and bubbles rise past them. */
function UnderWater({ top, water, short }: { top: number; water: number; short: boolean }) {
  const sway = useSharedValue(0);
  useEffect(() => {
    sway.value = withRepeat(withTiming(1, { duration: 3400, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(sway);
  }, [sway]);
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: sway.value * 4 - 2 }] }));
  return (
    <>
      <Animated.View style={[styles.under, { top }, move]} pointerEvents="none">
        <Text style={styles.underTitle}>put a letter in a bottle</Text>
        <Text style={styles.underBody}>
          throw it in, and the sea gives it to one random person, anywhere in the world. if they write back, the same bottle
          returns to you.
        </Text>
        {!short && <Text style={[styles.underBody, { marginTop: 12 }]}>no names. not yours, not theirs.</Text>}
      </Animated.View>
      {BUBBLES.map(([x, y, r, delay], i) => (
        <Bubble key={i} left={`${x * 100}%`} top={top - water * 0.27 + water * y} size={r} delay={delay} />
      ))}
    </>
  );
}

// [left, top as a part of the water, size, delay in ms]
const BUBBLES: [number, number, number, number][] = [[0.12, 0.8, 9, 0], [0.86, 0.7, 6, 1400], [0.09, 0.55, 5, 2600], [0.92, 0.9, 8, 3300], [0.8, 0.45, 4, 700]];

function Bubble({ left, top, size, delay }: { left: `${number}%`; top: number; size: number; delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 5000, easing: Easing.linear }), -1));
    return () => cancelAnimation(t);
  }, [t, delay]);
  const rise = useAnimatedStyle(() => ({
    opacity: t.value < 0.15 ? (t.value / 0.15) * 0.8 : 0.8 * (1 - (t.value - 0.15) / 0.85),
    transform: [{ translateY: -t.value * 150 }],
  }));
  return <Animated.View pointerEvents="none" style={[styles.bubble, { left, top, width: size, height: size, borderRadius: size / 2 }, rise]} />;
}

function BottleRow({ bottle, onPress }: { bottle: Notebook; onPress: () => void }) {
  const unread = isUnread(bottle);
  const mine = isMyTurn(bottle);
  const name = bottleNames(bottle).them;
  const replied = bottle.entryCount > 1;

  const title = !replied && bottle.lastMine ? 'a bottle at sea' : `the ${name}`;
  const status = bottle.ended
    ? 'drifted away'
    : unread
      ? replied ? 'your bottle came back! open it' : 'washed up just for you. open it'
      : mine
        ? 'in your hands. write back?'
        : bottle.peerHere ? "in their hands. they're here now" : replied ? 'floating back to them…' : 'looking for its person…';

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
  top: { position: 'absolute', left: 22, right: 22, top: 8, gap: 2, zIndex: 10 },
  corner: { position: 'absolute', right: 0, top: 4, flexDirection: 'row', alignItems: 'center', gap: 8 },
  gear: { paddingVertical: 10 },
  under: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 34, alignItems: 'center' },
  underTitle: { fontFamily: fonts.handBold, fontSize: 34, color: '#1F4D57', paddingRight: 5, marginBottom: 6, textAlign: 'center' },
  underBody: { fontFamily: fonts.uiSemi, fontSize: 15, lineHeight: 22, color: '#24545E', textAlign: 'center', maxWidth: 480 },
  bubble: { position: 'absolute', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)' },
  fab: { position: 'absolute', bottom: 34, left: 0, right: 0, alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.paper, borderRadius: radius.m, padding: 14, ...shadow },
  rowNew: { backgroundColor: '#FFF1EE', borderWidth: 1.5, borderColor: colors.blush },
  art: { width: 54, alignItems: 'center' },
  name: { fontFamily: fonts.handBold, fontSize: 27, color: colors.ink, paddingRight: 4 },
  status: { fontFamily: fonts.uiSemi, fontSize: 13.5, color: colors.inkSoft },
  meta: { fontFamily: fonts.ui, fontSize: 12.5, color: colors.inkSoft },
  dot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.wax },
});
