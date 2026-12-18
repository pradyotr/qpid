import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Person, Wish } from '../lib/types';
import { isLive } from '../lib/types';
import { FOREVER_DAYS } from '../lib/limits';
import { daysLeft } from '../lib/wishes';
import { colors, fonts, radius, shadow } from '../theme';
import { EnvelopeArt, type EnvelopeState } from './EnvelopeArt';

/** One person on your mind: a little envelope and who it's for. */
export function Envelope({ person, wish, count, matched, newPages, open, onPress }: {
  person: Person;
  wish: Wish | null;
  count: number;
  matched: boolean;
  newPages?: boolean;
  /** Is this person on the screen beside the list? */
  open?: boolean;
  onPress: () => void;
}) {
  const live = isLive(wish);
  const state: EnvelopeState = matched ? 'matched' : live ? 'alive' : wish?.status === 'expired' ? 'expired' : 'diary';
  const days = live ? daysLeft(wish!) : 0;

  const status = {
    matched: person.blocked ? 'blocked' : newPages ? 'they wrote in your notebook 💌' : 'you found each other',
    alive: days > FOREVER_DAYS ? "in fate's hands · no end" : `in fate's hands · ${days} ${days === 1 ? 'day' : 'days'} left`,
    expired: 'the wish drifted away quietly',
    diary: person.blocked ? 'blocked' : 'kept in your diary',
  }[state];

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, open && { borderColor: colors.rose }, pressed && { transform: [{ scale: 0.985 }] }]}>
      <EnvelopeArt state={state} width={88} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.to}>to</Text>
        <Text style={styles.name} numberOfLines={1}>{person.name}</Text>
        <Text style={[styles.status, state === 'alive' && { color: colors.wax }, state === 'matched' && !person.blocked && { color: '#B23E5A' }]}>
          {status}
        </Text>
        <Text style={styles.meta}>
          {count === 0 ? 'no letters yet' : `${count} ${count === 1 ? 'letter' : 'letters'}`}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1.5,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: colors.paper,
    borderRadius: radius.m,
    paddingVertical: 14,
    paddingLeft: 14,
    paddingRight: 18,
    ...shadow,
  },
  to: { fontFamily: fonts.hand, fontSize: 18, color: colors.inkSoft, marginBottom: -8 },
  name: { fontFamily: fonts.handBold, fontSize: 30, color: colors.ink, paddingRight: 4 },
  status: { fontFamily: fonts.uiSemi, fontSize: 13, color: colors.inkSoft },
  meta: { fontFamily: fonts.ui, fontSize: 12.5, color: colors.inkSoft },
});
