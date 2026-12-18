import { useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { ApiError } from '../../lib/api';
import { useSession } from '../../lib/session.web';
import { Agree } from '../../components/Legal';
import { BotCheckError, useBotCheck } from '../../components/BotCheck';
import { Bob, BottleArt, Bubbles, Sea, sea, Sway } from '../../components/Sea';
import { Link } from '../../components/Form';
import { Body, Hand, PillButton } from '../../components/ui';
import { colors, radius } from '../../theme';

/** The front page of the website. */
export default function Welcome() {
  const { enterAsGuest } = useSession();
  const { width, height } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bots = useBotCheck(false); // nothing loads from Cloudflare before someone wants to come in

  const enter = async () => {
    setBusy(true);
    setError('');
    try {
      await enterAsGuest(bots.check);
    } catch (e) {
      setError(e instanceof ApiError || e instanceof BotCheckError ? e.message : 'something went wrong. try again?');
      setBusy(false);
    }
  };

  const wide = width >= 700;
  const horizon = Math.max(wide ? 190 : 150, height * (wide ? 0.27 : 0.24));
  // The words are under water. The sea is as deep as they need, and at least as deep as the window.
  const [words, setWords] = useState(0);
  const top = horizon + (wide ? 60 : 56);
  const seaHeight = Math.max(height - SAND, top + words + BEACH);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: sea.sand }} contentContainerStyle={{ flexGrow: 1 }}>
      <View style={{ height: seaHeight }}>
        <Sea height={seaHeight} level={1 - horizon / seaHeight} shore moonY={horizon * 0.46} middle={1 - 34 / (seaHeight - horizon)} front={0.2}>
          <Bob style={{ position: 'absolute', left: wide ? '57%' : '64%', top: horizon - 34 }} tilt={-20}>
            <BottleArt size={wide ? 50 : 42} />
          </Bob>
        </Sea>
        <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
          <Bubbles top={horizon} water={seaHeight - horizon} />
        </View>
        <View style={[styles.title, wide ? { left: '9%', top: horizon * 0.12 } : { left: 24, top: 2 }]}>
          <Hand size={wide ? 84 : 52}>qpid</Hand>
        </View>

        <View style={[styles.words, { top }]} onLayout={(e) => setWords(e.nativeEvent.layout.height)}>
          <Sway style={styles.part}>
            <Hand size={wide ? 46 : 36} style={{ ...styles.heading, lineHeight: wide ? 50 : 39 }}>write to someone you've drifted from</Hand>
            <Body style={{ ...styles.text, fontSize: wide ? 17.5 : 16.5, lineHeight: 25 }}>
              they won't see it. but if they ever write to you too, qpid tells you both: you're thinking of each other.
            </Body>
          </Sway>
          <View style={styles.buttons}>
            <PillButton label="make a profile" onPress={() => router.push('/join')} style={{ paddingHorizontal: 32 }} />
            <PillButton kind="soft" label="sign in" onPress={() => router.push('/login')} style={{ paddingHorizontal: 32 }} />
          </View>
          <View>
            <Link label="how it works" color="#17434D" onPress={() => router.push('/how')} />
          </View>

          <Sway style={[styles.part, { marginTop: wide ? 34 : 26 }]}>
            <Hand size={30} style={styles.heading}>or write to a stranger</Hand>
            <Body style={styles.text}>put a letter in a bottle, and the sea gives it to one random person. no account, and no names.</Body>
          </Sway>
          <PillButton kind="soft" label={busy ? 'opening…' : 'go in as a guest'} onPress={enter} disabled={busy} style={{ paddingHorizontal: 32 }} />
          {!!error && <Body style={styles.error}>{error}</Body>}
          {bots.view}
        </View>
      </View>
      <View style={styles.sand}>
        <Agree center />
      </View>
    </ScrollView>
  );
}

const BEACH = 96; // room for the beach below the words
const SAND = 52; // and for the line about the terms, on dry sand

const styles = StyleSheet.create({
  title: { position: 'absolute' },
  words: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 14, paddingHorizontal: 26 },
  part: { alignItems: 'center', gap: 6 },
  heading: { color: '#17434D', textAlign: 'center' },
  text: { color: '#17434D', textAlign: 'center', maxWidth: 540 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  error: { color: colors.ink, backgroundColor: colors.paper, borderRadius: radius.m, paddingHorizontal: 16, paddingVertical: 10, textAlign: 'center', maxWidth: 420 },
  sand: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 24, paddingBottom: 18, paddingTop: 2 },
});
