import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import * as db from '../../lib/db';
import type { Person, Wish } from '../../lib/types';
import { isLive, reachable } from '../../lib/types';
import { wishCap } from '../../lib/limits';
import { activeWishCount, allWishesOut, sendWish } from '../../lib/wishes';
import { cleanPages } from '../../notes/pages';
import { useLetter } from '../../notes/useLetter';
import { DEFAULT_STYLE, styleFor } from '../../notes/styles';
import { ModeToggle, Notebook, type EditMode } from '../../components/Notebook';
import { HeartIcon } from '../../components/Heart';
import { ShareNudge, useCanShare } from '../../components/ShareNudge';
import { Body, Hand, PillButton } from '../../components/ui';
import { colors, fonts } from '../../theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Write() {
  const { ref } = useLocalSearchParams<{ ref: string }>();
  const style = styleFor(DEFAULT_STYLE);

  const [person, setPerson] = useState<Person | null>(null);
  const [wish, setWish] = useState<Wish | null>(null);
  const [matched, setMatched] = useState(false);
  const [capFull, setCapFull] = useState(false);

  const [mode, setMode] = useState<EditMode>('type');
  const letter = useLetter(`person:${ref}`);

  const [sendWishToo, setSendWishToo] = useState(true);
  const [phase, setPhase] = useState<'writing' | 'sealing' | 'done'>('writing');
  const [doneText, setDoneText] = useState('');
  const [nudge, setNudge] = useState(false); // after a wish, ask for the profile link to be shared
  const canShare = useCanShare();

  useEffect(() => {
    (async () => {
      const [p, w, m, active] = await Promise.all([db.getPerson(ref), db.getWish(ref), db.matchForPerson(ref), activeWishCount()]);
      setPerson(p);
      setWish(w);
      setMatched(!!m);
      const full = !isLive(w) && active >= wishCap();
      setCapFull(full);
      setSendWishToo(!m && !p?.blocked && !full);
    })();
  }, [ref]);

  const canReach = !!person && reachable(person);
  const canWish = canReach && !matched && !person.blocked && !capFull;
  const { empty } = letter;

  // The wax seal stamps down.
  const sealScale = useSharedValue(0);
  const sealStyle = useAnimatedStyle(() => ({ transform: [{ scale: sealScale.value }], opacity: sealScale.value > 0 ? 1 : 0 }));

  const seal = async () => {
    if (!person || empty) return;
    setPhase('sealing');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    sealScale.value = withSequence(withTiming(1.35, { duration: 180 }), withSpring(1, { damping: 7 }));

    const note = await db.saveNote({ personRef: person.ref, style: style.id, pages: cleanPages(letter.pages) });
    await letter.finish();

    if (!(sendWishToo && canWish)) {
      finish('tucked into your diary 🤍');
      return;
    }
    const outcome = await sendWish(person);
    if (outcome.kind === 'matched') {
      await db.markNoteWished(note.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(`/match/${outcome.matchId}`);
      return;
    }
    if (outcome.kind === 'wished') {
      await db.markNoteWished(note.id);
      finish(isLive(wish) ? "sealed. your wish is still in fate's hands ✨" : "sealed & left in fate's hands ✨", canShare);
      return;
    }
    finish(outcome.message);
  };

  const finish = (text: string, share = false) => {
    setDoneText(text);
    setPhase('done');
    if (share) setNudge(true);
    else setTimeout(goBack, 1900);
  };

  if (!person || !letter.pages.length) return <View style={{ flex: 1, backgroundColor: colors.cream }} />;

  const wishHint = !canReach
    ? `this one's for your diary. ${Platform.OS === 'web' ? 'find their profile' : 'add their number'} on their page to send wishes.`
    : matched
    ? "you two already found each other. this one's just for your diary."
    : person.blocked
      ? "you blocked them. this one's just for your diary."
      : capFull
        ? `${allWishesOut()}. this one goes to your diary.`
        : isLive(wish)
          ? 'your wish is alive. it stays until you take it back.'
          : "if they're thinking of you too, you'll both find out.";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={styles.top}>
          <Pressable onPress={() => letter.leave(goBack)} hitSlop={12} disabled={phase !== 'writing'}>
            <Body soft>cancel</Body>
          </Pressable>
          <ModeToggle mode={mode} onChange={setMode} />
        </View>

        <Notebook
          pages={letter.pages}
          setPages={letter.setPages}
          style={style}
          hello={`dear ${person.name.split(' ')[0]},`}
          mode={phase === 'writing' ? mode : null}
        >
          <Animated.View style={[styles.seal, sealStyle]} pointerEvents="none">
            <HeartIcon size={34} color="#FFE5E1" />
          </Animated.View>
        </Notebook>

        {phase === 'done' ? (
          <View style={styles.bottom}>
            <Hand size={26} style={{ textAlign: 'center' }}>{doneText}</Hand>
            {nudge && (
              <>
                <ShareNudge compact />
                <PillButton kind="soft" label="done" onPress={goBack} />
              </>
            )}
          </View>
        ) : (
          <View style={styles.bottom}>
            {/* The switch is here only when it changes something. A wish that is out stays, and the letter refreshes its numbers. */}
            {!canWish || isLive(wish) ? (
              <Body soft style={{ textAlign: 'center', fontSize: 13.5 }}>{wishHint}</Body>
            ) : (
            <View style={styles.wishRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.wishTitle}>leave a wish to fate ✨</Text>
                <Body soft style={{ fontSize: 12.5, lineHeight: 17 }}>{wishHint}</Body>
              </View>
              <Switch
                value={sendWishToo}
                onValueChange={setSendWishToo}
                trackColor={{ true: colors.rose, false: colors.line }}
                thumbColor={colors.paper}
                {...(Platform.OS === 'web' && { activeThumbColor: colors.wax })}
              />
            </View>
            )}
            <PillButton label={phase === 'sealing' ? 'sealing…' : 'seal it 💌'} onPress={seal} disabled={empty || phase !== 'writing'} />
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { width: '100%', maxWidth: 620, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingVertical: 10 },
  seal: {
    position: 'absolute',
    right: 34,
    bottom: 22,
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.wax,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  bottom: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, gap: 12 },
  wishRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  wishTitle: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.ink },
});
