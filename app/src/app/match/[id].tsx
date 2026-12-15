import { useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { api, ApiError } from '../../lib/api';
import { matchNotebookId } from '../../lib/notebooks';
import * as db from '../../lib/db';
import type { Person } from '../../lib/types';
import { Body, Hand, PillButton } from '../../components/ui';
import { colors, fonts, radius, shadow } from '../../theme';

/** The moment: two envelopes drift together, a heart blooms. What you wrote stays yours, unless you share it. */
export default function MatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [person, setPerson] = useState<Person | null>(null);

  const drift = useSharedValue(0); // 0 = apart, 1 = touching
  const heart = useSharedValue(0);
  const text = useSharedValue(0);

  useEffect(() => {
    (async () => {
      const m = await db.getMatch(id);
      if (!m) return;
      setPerson(await db.getPerson(m.personRef));
      await db.markMatchSeenLocal(id);
      api.markSeen(id).catch(() => {});
    })();
    drift.value = withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.cubic) });
    heart.value = withDelay(1250, withSequence(withSpring(1.4, { damping: 6 }), withSpring(1)));
    text.value = withDelay(1700, withTiming(1, { duration: 700 }));
    const t = setTimeout(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), 1300);
    return () => clearTimeout(t);
  }, [id]);

  const left = useAnimatedStyle(() => ({
    transform: [{ translateX: -110 + drift.value * 78 }, { rotate: `${-14 + drift.value * 8}deg` }],
  }));
  const right = useAnimatedStyle(() => ({
    transform: [{ translateX: 110 - drift.value * 78 }, { rotate: `${14 - drift.value * 8}deg` }],
  }));
  const heartStyle = useAnimatedStyle(() => ({ transform: [{ scale: heart.value }], opacity: heart.value > 0 ? 1 : 0 }));
  const textStyle = useAnimatedStyle(() => ({ opacity: text.value, transform: [{ translateY: (1 - text.value) * 12 }] }));

  const openNotebook = async () => {
    try {
      router.replace(`/notebook/${await matchNotebookId(id)}`);
    } catch (e) {
      Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');
    }
  };

  const first = person?.name.split(' ')[0] ?? 'them';
  const digits = person?.phones[0]?.replace('+', '') ?? '';

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.stage}>
        <Animated.View style={[styles.env, left]}><Text style={styles.envText}>you</Text></Animated.View>
        <Animated.View style={[styles.env, right]}><Text style={styles.envText}>{first}</Text></Animated.View>
        <Animated.Text style={[styles.heart, heartStyle]}>💞</Animated.Text>
      </View>

      <Animated.View style={[{ alignItems: 'center', gap: 10, paddingHorizontal: 30 }, textStyle]}>
        <Hand size={40} style={{ textAlign: 'center' }}>you & {first} are thinking of each other</Hand>
        <Body soft style={{ textAlign: 'center' }}>
          your letters are still only yours. but now you have a notebook together, if you'd like to write in it. maybe it's a sign? 🌙
        </Body>
      </Animated.View>

      <Animated.View style={[{ gap: 10, padding: 22 }, textStyle]}>
        <PillButton label="📖  open your notebook" onPress={openNotebook} />
        {!!digits && (
          <>
            <PillButton kind="soft" label="say hi on WhatsApp" onPress={() => Linking.openURL(`https://wa.me/${digits}`)} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PillButton kind="soft" label="message" style={{ flex: 1 }} onPress={() => Linking.openURL(`sms:${person!.phones[0]}`)} />
              <PillButton kind="soft" label="call" style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${person!.phones[0]}`)} />
            </View>
          </>
        )}
        <PillButton kind="ghost" label="maybe later" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.blush, justifyContent: 'space-between' },
  stage: { height: 260, alignItems: 'center', justifyContent: 'center', marginTop: 30 },
  env: {
    position: 'absolute',
    width: 120,
    height: 82,
    borderRadius: radius.s,
    backgroundColor: '#FFF8EF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow,
  },
  envText: { fontFamily: fonts.handBold, fontSize: 24, color: colors.ink },
  heart: { position: 'absolute', top: 40, fontSize: 54 },
});
