import { useId, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, fonts, radius } from '../theme';
import { Body, Card, PillButton } from './ui';

/** A labelled text box. */
export function Field({ label, hint, style, ...input }: TextInputProps & { label: string; hint?: string }) {
  const id = useId();
  return (
    <View style={{ gap: 6 }}>
      <Text nativeID={id} style={styles.label}>{label}</Text>
      <TextInput aria-labelledby={id} autoCapitalize="none" autoCorrect={false} {...input} style={[styles.input, style]} />
      {!!hint && <Text style={styles.hint}>{hint}</Text>}
    </View>
  );
}

export function Check({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <Pressable role="checkbox" aria-checked={on} onPress={() => onChange(!on)} style={styles.check}>
      <View style={[styles.box, on && styles.boxOn]}>{on && <Text style={styles.tick}>✓</Text>}</View>
      <Body>{label}</Body>
    </Pressable>
  );
}

/** Text that does something. */
export function Link({ label, onPress, color = colors.ink }: { label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable role="button" onPress={onPress} hitSlop={8} style={({ pressed }) => [{ alignSelf: 'flex-start', paddingVertical: 4 }, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.link, { color }]}>{label}</Text>
    </Pressable>
  );
}

/** A narrow page for a form, centred on a wide screen. */
export function FormPage({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.cream }} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function RecoveryCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(code).then(
      () => setCopied(true),
      () => {}, // the code can be selected by hand
    );
  return (
    <Card style={{ gap: 14 }}>
      <Text selectable style={styles.code}>{code}</Text>
      <PillButton kind="soft" label={copied ? 'copied ✓' : 'copy the code'} onPress={copy} />
    </Card>
  );
}

/** A profile picture, or the first letter of the name. */
export function Avatar({ name, picture, size = 42 }: { name: string; picture?: string | null; size?: number }) {
  const [lost, setLost] = useState<string | null>(null); // a picture that was replaced or removed
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (picture && picture !== lost) return <Image source={{ uri: `/v1/pictures/${picture}` }} onError={() => setLost(picture)} style={[round, { backgroundColor: colors.blush }]} alt="" />;
  return (
    <View style={[styles.avatar, round]}>
      <Text style={[styles.letter, { fontSize: size * 0.57 }]}>{Array.from(name)[0]?.toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 480, alignSelf: 'center', padding: 24, paddingBottom: 60, gap: 18 },
  label: { fontFamily: fonts.uiBold, fontSize: 14.5, color: colors.ink },
  hint: { fontFamily: fonts.ui, fontSize: 13, lineHeight: 18, color: '#6F6058' },
  input: {
    backgroundColor: colors.paper,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: '#CDBFB2',
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontFamily: fonts.ui,
    fontSize: 16,
    color: colors.ink,
  },
  code: { fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: 20, lineHeight: 32, color: colors.ink, textAlign: 'center', letterSpacing: 1 },
  link: { fontFamily: fonts.uiBold, fontSize: 15, textDecorationLine: 'underline' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4, alignSelf: 'flex-start' },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper },
  boxOn: { backgroundColor: colors.ink },
  tick: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.paper },
  avatar: { backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  // Caveat leans right past its own box: padding on both sides keeps it centred and whole.
  letter: { fontFamily: fonts.handBold, color: colors.wax, paddingHorizontal: 5, textAlign: 'center' },
});
