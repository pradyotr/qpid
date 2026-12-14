import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Person, Wish } from '../lib/types';
import { isLive } from '../lib/types';
import { daysLeft, lifeLeft } from '../lib/wishes';
import { colors, fonts, radius, shadow } from '../theme';
import { Moon } from './Moon';

/** One person on your mind: a little envelope, sealed with wax while a wish is alive. */
export function Envelope({ person, wish, count, matched, onPress }: {
  person: Person;
  wish: Wish | null;
  count: number;
  matched: boolean;
  onPress: () => void;
}) {
  const live = isLive(wish);
  const status = matched
    ? 'you found each other 💞'
    : live
      ? `wish alive · ${daysLeft(wish!)} ${daysLeft(wish!) === 1 ? 'day' : 'days'} left`
      : 'kept in your diary';

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.env, pressed && { transform: [{ scale: 0.985 }] }]}>
      {/* the flap */}
      <View style={styles.flapWrap} pointerEvents="none">
        <View style={styles.flap} />
      </View>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.to}>to</Text>
          <Text style={styles.name} numberOfLines={1}>{person.name}</Text>
          <Text style={styles.meta}>
            {count} {count === 1 ? 'letter' : 'letters'} · {status}
          </Text>
        </View>
        {matched ? (
          <Text style={{ fontSize: 26 }}>💞</Text>
        ) : live ? (
          <View style={{ alignItems: 'center', gap: 6 }}>
            <View style={styles.seal}><Text style={styles.sealText}>q</Text></View>
            <Moon life={lifeLeft(wish!)} size={16} />
          </View>
        ) : (
          <View style={[styles.seal, { backgroundColor: colors.sage }]}><Text style={styles.sealText}>✎</Text></View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  env: {
    backgroundColor: '#FFF8EF',
    borderRadius: radius.m,
    paddingHorizontal: 20,
    paddingTop: 26,
    paddingBottom: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow,
  },
  flapWrap: { position: 'absolute', top: -70, left: 0, right: 0, alignItems: 'center' },
  flap: {
    width: 150,
    height: 150,
    transform: [{ rotate: '45deg' }],
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: '#FFFBF5',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  to: { fontFamily: fonts.hand, fontSize: 18, color: colors.inkSoft, marginBottom: -6 },
  name: { fontFamily: fonts.handBold, fontSize: 32, color: colors.ink },
  meta: { fontFamily: fonts.ui, fontSize: 13, color: colors.inkSoft, marginTop: 2 },
  seal: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.wax,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  sealText: { fontFamily: fonts.handBold, fontSize: 22, color: '#FFE9E4', marginTop: -2 },
});
