import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn } from 'react-native-reanimated';
import { ApiError } from '../../lib/api';
import { hasCrown } from '../../lib/limits';
import { throwBottle, TooBigError, type Throw } from '../../lib/notebooks';
import { useLetter } from '../../notes/useLetter';
import { DEFAULT_STYLE, styleFor } from '../../notes/styles';
import { ModeToggle, Notebook, type EditMode } from '../../components/Notebook';
import { BottleToss } from '../../components/Sea';
import { Body, Hand, PillButton } from '../../components/ui';
import { colors, fonts } from '../../theme';

/** Write a letter to nobody in particular, and let the tide choose. */
export default function NewBottle() {
  const style = styleFor(DEFAULT_STYLE);
  const letter = useLetter('bottle');
  const [mode, setMode] = useState<EditMode>('type');
  const [phase, setPhase] = useState<'writing' | 'corking' | 'thrown'>('writing');
  const [bottle, setBottle] = useState('');
  const attempt = useRef<Throw>({ clientId: Crypto.randomUUID() });

  const send = async () => {
    setPhase('corking');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      setBottle(await throwBottle(letter.pages, attempt.current));
      await letter.finish();
      setPhase('thrown');
      setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy), 1480);
    } catch (e) {
      setPhase('writing');
      const code = e instanceof ApiError ? e.code : '';
      if (code === 'empty_sea') {
        Alert.alert('the sea is very quiet tonight', "nobody by the water is free right now. your letter is safe here. try again in a little while.");
      } else if (code === 'bottle_at_sea') {
        Alert.alert('you already have a bottle', 'you can have one bottle at a time, thrown or found. let that one drift away first. your letter is safe here.');
      } else if (code === 'rate_limited') {
        Alert.alert('your arm needs a rest', "that's a lot of bottles for one day. your letter is safe here until tomorrow.");
      } else if (e instanceof TooBigError) {
        Alert.alert("the cork won't fit", e.message);
      } else {
        Alert.alert('the wave brought it back', `${e instanceof ApiError ? e.message : 'something went wrong'}. your letter is safe, try again.`);
      }
    }
  };

  if (phase === 'thrown') {
    return (
      <View style={{ flex: 1 }}>
        <BottleToss onDone={() => router.replace(`/notebook/${bottle}`)} />
        <Animated.View entering={FadeIn.delay(1900).duration(700)} style={styles.away} pointerEvents="none">
          <Hand size={38} style={{ textAlign: 'center' }}>off it goes…</Hand>
          <Body style={{ textAlign: 'center' }}>the tide will carry it to someone, somewhere.</Body>
        </Animated.View>
      </View>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={styles.top}>
          <Pressable onPress={() => letter.leave(() => (router.canGoBack() ? router.back() : router.replace('/shore')))} hitSlop={12} disabled={phase !== 'writing'}>
            <Body soft>cancel</Body>
          </Pressable>
          <ModeToggle mode={mode} onChange={setMode} />
        </View>

        {letter.pages.length > 0 && (
          <Notebook
            pages={letter.pages}
            setPages={letter.setPages}
            style={style}
            hello="dear stranger,"
            placeholder="tell the sea something. a secret, a wish, the song in your head…"
            mode={phase === 'writing' ? mode : null}
            photos={hasCrown()}
          />
        )}

        <View style={styles.bottom}>
          <Text style={styles.note}>one random person finds this. they won't know it's you, and you won't know it's them.</Text>
          <PillButton
            label={phase === 'corking' ? 'corking the bottle…' : 'throw it into the sea 🌊'}
            onPress={send}
            disabled={letter.empty || phase !== 'writing'}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { width: '100%', maxWidth: 620, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingVertical: 10 },
  bottom: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14, gap: 10 },
  note: { fontFamily: fonts.ui, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft, textAlign: 'center' },
  away: { position: 'absolute', top: '17%', left: 30, right: 30, gap: 6 },
});
