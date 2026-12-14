import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import * as db from '../../lib/db';
import type { Person, Stroke, Wish } from '../../lib/types';
import { isLive } from '../../lib/types';
import { activeWishCount, sendWish } from '../../lib/wishes';
import { DEFAULT_STYLE, INKS, styleFor } from '../../notes/styles';
import { Paper } from '../../components/Paper';
import { DoodleLayer } from '../../components/DoodleLayer';
import { Body, Hand, PillButton } from '../../components/ui';
import { colors, fonts, radius } from '../../theme';

const WISH_CAP = 3;

export default function Write() {
  const { ref } = useLocalSearchParams<{ ref: string }>();
  const style = styleFor(DEFAULT_STYLE);

  const [person, setPerson] = useState<Person | null>(null);
  const [wish, setWish] = useState<Wish | null>(null);
  const [matched, setMatched] = useState(false);
  const [capFull, setCapFull] = useState(false);

  const [mode, setMode] = useState<'type' | 'draw'>('type');
  const [body, setBody] = useState('');
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [ink, setInk] = useState(INKS[0]);
  const [width, setWidth] = useState(0);

  const [sendWishToo, setSendWishToo] = useState(true);
  const [phase, setPhase] = useState<'writing' | 'sealing' | 'done'>('writing');
  const [doneText, setDoneText] = useState('');

  useEffect(() => {
    (async () => {
      const [p, w, m, active] = await Promise.all([db.getPerson(ref), db.getWish(ref), db.matchForPerson(ref), activeWishCount()]);
      setPerson(p);
      setWish(w);
      setMatched(!!m);
      const full = !isLive(w) && active >= WISH_CAP;
      setCapFull(full);
      setSendWishToo(!m && !p?.blocked && !full);
    })();
  }, [ref]);

  const canWish = !!person && !matched && !person.blocked && !capFull;
  const empty = body.trim() === '' && strokes.length === 0;

  // The wax seal stamps down.
  const sealScale = useSharedValue(0);
  const sealStyle = useAnimatedStyle(() => ({ transform: [{ scale: sealScale.value }], opacity: sealScale.value > 0 ? 1 : 0 }));

  const seal = async () => {
    if (!person || empty) return;
    setPhase('sealing');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    sealScale.value = withSequence(withTiming(1.35, { duration: 180 }), withSpring(1, { damping: 7 }));

    const note = await db.saveNote({ personRef: person.ref, style: style.id, body: body.trim(), strokes });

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
      finish(isLive(wish) ? 'sealed. your wish glows a little longer ✨' : 'sealed & sent into the world ✨');
      return;
    }
    finish(outcome.message);
  };

  const finish = (text: string) => {
    setDoneText(text);
    setPhase('done');
    setTimeout(() => router.back(), 1900);
  };

  if (!person) return <View style={{ flex: 1, backgroundColor: colors.cream }} />;

  const wishHint = matched
    ? "you two already found each other. this one's for your diary."
    : person.blocked
      ? "you chose to never match with them. this one's for your diary."
      : capFull
        ? 'all 3 wishes are out in the world. this one goes to your diary.'
        : isLive(wish)
          ? 'your wish is alive. this keeps it glowing a while longer.'
          : "if they're thinking of you too, you'll both find out.";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={styles.top}>
          <Pressable onPress={() => router.back()} hitSlop={12} disabled={phase !== 'writing'}>
            <Body soft>cancel</Body>
          </Pressable>
          <View style={styles.modes}>
            {(['type', 'draw'] as const).map((m) => (
              <Pressable key={m} onPress={() => setMode(m)} style={[styles.mode, mode === m && styles.modeOn]}>
                <Text style={[styles.modeText, mode === m && { color: colors.ink }]}>{m === 'type' ? '⌨︎ write' : '✎ doodle'}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={{ flex: 1, paddingHorizontal: 16 }}>
          <Paper style={style} containerStyle={{ flex: 1 }}>
            <View style={{ flex: 1 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
              <Text style={[styles.to, { fontFamily: style.font }]}>dear {person.name.split(' ')[0]},</Text>
              <TextInput
                value={body}
                onChangeText={setBody}
                multiline
                editable={mode === 'type' && phase === 'writing'}
                placeholder="say the thing you never got to say…"
                placeholderTextColor="#C9BCB0"
                style={[styles.body, { fontFamily: style.font, fontSize: style.fontSize, lineHeight: style.ruleGap, color: style.ink }]}
                textAlignVertical="top"
              />
              <DoodleLayer
                strokes={strokes}
                onAddStroke={(s) => setStrokes((prev) => [...prev, s])}
                width={width}
                style={style}
                color={ink}
                enabled={mode === 'draw' && phase === 'writing'}
              />
            </View>
            <Animated.View style={[styles.seal, sealStyle]} pointerEvents="none">
              <Text style={styles.sealText}>q</Text>
            </Animated.View>
          </Paper>
        </View>

        {phase === 'done' ? (
          <View style={styles.bottom}>
            <Hand size={26} style={{ textAlign: 'center' }}>{doneText}</Hand>
          </View>
        ) : (
          <View style={styles.bottom}>
            {mode === 'draw' && (
              <View style={styles.inkRow}>
                {INKS.map((c) => (
                  <Pressable key={c} onPress={() => setInk(c)} style={[styles.inkDot, { backgroundColor: c }, ink === c && styles.inkOn]} />
                ))}
                <Pressable onPress={() => setStrokes((s) => s.slice(0, -1))} disabled={!strokes.length} hitSlop={8}>
                  <Body soft style={{ opacity: strokes.length ? 1 : 0.4 }}>↶ undo</Body>
                </Pressable>
              </View>
            )}
            <View style={styles.wishRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.wishTitle}>{isLive(wish) ? 'keep my wish alive ✨' : 'send a wish too ✨'}</Text>
                <Body soft style={{ fontSize: 12.5, lineHeight: 17 }}>{wishHint}</Body>
              </View>
              <Switch
                value={sendWishToo && canWish}
                onValueChange={setSendWishToo}
                disabled={!canWish}
                trackColor={{ true: colors.rose, false: colors.line }}
                thumbColor={colors.paper}
              />
            </View>
            <PillButton label={phase === 'sealing' ? 'sealing…' : 'seal it 💌'} onPress={seal} disabled={empty || phase !== 'writing'} />
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingVertical: 10 },
  modes: { flexDirection: 'row', backgroundColor: colors.paper, borderRadius: radius.pill, padding: 3, borderWidth: 1, borderColor: colors.line },
  mode: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill },
  modeOn: { backgroundColor: colors.blush },
  modeText: { fontFamily: fonts.uiSemi, fontSize: 13.5, color: colors.inkSoft },
  to: { fontSize: 30, color: colors.ink, paddingLeft: 44, paddingTop: 14 },
  body: { flex: 1, paddingLeft: 44, paddingRight: 18, paddingTop: 4 },
  seal: {
    position: 'absolute',
    right: 22,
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
  sealText: { fontFamily: fonts.handBold, fontSize: 38, color: '#FFE9E4', marginTop: -4 },
  bottom: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, gap: 12 },
  inkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'center' },
  inkDot: { width: 24, height: 24, borderRadius: 12 },
  inkOn: { borderWidth: 3, borderColor: colors.paper, transform: [{ scale: 1.2 }] },
  wishRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  wishTitle: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.ink },
});
