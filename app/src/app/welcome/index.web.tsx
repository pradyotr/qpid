import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ApiError } from '../../lib/api';
import { useSession } from '../../lib/session.web';
import { Bob, BottleArt, Sea, sea } from '../../components/Sea';
import { Body, Hand, PillButton } from '../../components/ui';
import { colors, fonts } from '../../theme';

/** The front page of the website. */
export default function Welcome() {
  const { enterAsGuest } = useSession();
  const { width, height } = useWindowDimensions();
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const enter = async () => {
    setBusy(true);
    setError('');
    try {
      await enterAsGuest();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'something went wrong. try again?');
      setBusy(false);
    }
  };

  const wide = width >= 700;
  const seaHeight = Math.max(230, Math.min(560, height * (wide ? 0.48 : 0.39)));
  return (
    <ScrollView style={{ flex: 1, backgroundColor: sea.sand }} contentContainerStyle={{ flexGrow: 1 }}>
      <Sea height={seaHeight} level={0.46} shore moonY={seaHeight * 0.2}>
        <Bob style={{ position: 'absolute', left: wide ? '56%' : '62%', top: seaHeight * 0.5 }} tilt={-20}>
          <BottleArt size={wide ? 62 : 50} />
        </Bob>
        <View style={[styles.title, wide ? { left: '9%', top: seaHeight * 0.1 } : { left: 24, top: 2 }]}>
          <Hand size={wide ? 88 : 52}>qpid</Hand>
        </View>
      </Sea>
      <View style={styles.body}>
        <Hand size={wide ? 44 : 36} style={{ lineHeight: wide ? 50 : 42 }}>write to a stranger across the sea</Hand>
        <Body style={{ fontSize: 17, lineHeight: 26 }}>
          put a letter in a bottle, typed or doodled. it reaches one random person. if they write back, the two of you share the
          bottle, page by page. no names, not yours and not theirs.
        </Body>
        <Pressable role="checkbox" aria-checked={adult} onPress={() => setAdult(!adult)} style={styles.check}>
          <View style={[styles.box, adult && styles.boxOn]}>{adult && <Text style={styles.tick}>✓</Text>}</View>
          <Body>i'm 18 or older</Body>
        </Pressable>
        <PillButton
          label={busy ? 'opening…' : 'walk down to the shore'}
          onPress={enter}
          disabled={!adult || busy}
          style={{ alignSelf: wide ? 'flex-start' : 'stretch', paddingHorizontal: 38 }}
        />
        {!!error && <Body style={{ color: colors.wax }}>{error}</Body>}
        <Body style={styles.small}>
          you don't need an account. you are a guest, and your bottles stay in this browser: if you clear its data, they are gone.
          only the two of you can read a bottle. if one of you reports it, qpid can read that one too.
        </Body>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { position: 'absolute' },
  body: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 26, paddingTop: 14, paddingBottom: 44, gap: 16 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, alignSelf: 'flex-start' },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper },
  boxOn: { backgroundColor: colors.ink },
  tick: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.paper },
  small: { fontSize: 14, lineHeight: 21, color: '#6F6058' },
});
