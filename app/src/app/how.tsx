// Only on the website: metro.config.js leaves this screen out of the apps.
// Every sentence here must stay true. Change it when the levels in server/internal/account change.
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useMe } from '../lib/session.web';
import { EnvelopeArt } from '../components/EnvelopeArt';
import { FormPage, Link } from '../components/Form';
import { Card, Hand, PillButton } from '../components/ui';
import { colors, fonts } from '../theme';

const STEPS = [
  {
    title: 'write to someone',
    text: "an old friend, a cousin, someone you lost touch with. type it or doodle it. the letter stays in your diary, locked with your password. qpid can't read it.",
  },
  {
    title: 'leave a wish',
    text: "if you like, qpid keeps a quiet wish for them, until you take it back. a profile has 1 wish at a time, and 3 once you add an email. they don't see it, and nobody learns about it. to wish for someone, find their profile by username, or open their link.",
  },
  {
    title: 'if they wish for you too',
    text: "if both of you wish at the same time, qpid tells you both: you're thinking of each other. you get a notebook to write in together, and you choose which letters to share.",
  },
  {
    title: "if they don't",
    text: 'nothing happens. no "seen", no counts, no hints. maybe they just haven\'t found qpid yet. your link helps with that.',
  },
];

const NEVER = [
  'read your letters. your password locks them, and it never leaves your browser.',
  "tell anyone about a wish that isn't mutual.",
  'show who opened your link, or how often.',
  'show ads, or sell anything about you.',
];

/** How qpid works, in a minute. */
export default function How() {
  const me = useMe();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <FormPage wide>
      <Link label="‹ back" onPress={back} />
      <View style={{ alignItems: 'center', gap: 8 }}>
        <EnvelopeArt state="diary" width={120} />
        <Hand size={44} style={{ textAlign: 'center' }}>how qpid works</Hand>
      </View>

      {STEPS.map((s, i) => (
        <Card key={s.title} style={styles.step}>
          <Text style={styles.number}>{i + 1}</Text>
          <View style={{ flex: 1, gap: 4 }}>
            <Text role="heading" aria-level={2} style={styles.heading}>{s.title}</Text>
            <Text style={styles.text}>{s.text}</Text>
          </View>
        </Card>
      ))}

      <View style={{ gap: 6, marginTop: 12 }}>
        <Hand size={32}>or write to a stranger</Hand>
        <Text style={styles.text}>
          put a letter in a bottle, and the sea gives it to one random person. you take turns writing in one notebook. neither of you learns who the other is,
          and either one can let the bottle drift away. you don't need an account for this.
        </Text>
      </View>

      <View style={{ gap: 6, marginTop: 12 }}>
        <Hand size={32}>what qpid never does</Hand>
        <View role="list" style={{ gap: 6 }}>
          {NEVER.map((x) => (
            <View key={x} role="listitem" style={{ flexDirection: 'row', gap: 10 }}>
              <Text style={styles.text}>•</Text>
              <Text style={[styles.text, { flex: 1 }]}>{x}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={{ alignItems: 'center', gap: 10, marginTop: 18 }}>
        {me?.profile ? (
          <PillButton label="✎  write to someone" onPress={() => router.replace('/pick')} style={{ paddingHorizontal: 32 }} />
        ) : me ? (
          <PillButton label="make a profile" onPress={() => router.push('/join')} style={{ paddingHorizontal: 32 }} />
        ) : (
          <>
            <PillButton label="make a profile" onPress={() => router.push('/join')} style={{ paddingHorizontal: 32 }} />
            <PillButton kind="soft" label="back to the front page" onPress={() => router.replace('/')} style={{ paddingHorizontal: 32 }} />
          </>
        )}
      </View>
    </FormPage>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  number: { fontFamily: fonts.handBold, fontSize: 34, lineHeight: 36, color: colors.wax, width: 22, textAlign: 'center' },
  heading: { fontFamily: fonts.uiBold, fontSize: 17, color: colors.ink },
  text: { fontFamily: fonts.ui, fontSize: 16, lineHeight: 25, color: colors.ink },
});
