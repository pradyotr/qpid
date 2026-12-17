import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { api, ApiError, currentServer, setServer } from '../../lib/api';
import { registerForPush } from '../../lib/push';
import { useSession } from '../../lib/session';
import { LAB } from '../../lib/variant';
import { deviceCountry, normalize } from '../../lib/phone';
import { Body, Hand, PillButton } from '../../components/ui';
import { colors, fonts, radius } from '../../theme';

const STEPS = [
  ['✉️', 'write a little letter to someone you miss'],
  ['🤫', 'they never see it, unless you choose to share it one day.'],
  ['💞', "if they ever write one to you too, we'll tell you both"],
];

export default function Welcome() {
  const [raw, setRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { signIn } = useSession();
  const [server, setServerText] = useState(currentServer());
  const [showServer, setShowServer] = useState(false);

  const send = async () => {
    const phone = normalize(raw, deviceCountry());
    if (!phone) {
      setError("that number doesn't look quite right");
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (LAB && server !== currentServer()) await setServer(server);
      if (LAB && (await api.authMode()).mode === 'open') {
        // LAB ONLY: the server trusts the number without a code.
        const res = await api.openLogin(phone, Platform.OS);
        await signIn(phone, res.token);
        registerForPush().catch(() => {});
        router.replace('/');
        return;
      }
      await api.startOtp(phone);
      router.push({ pathname: '/welcome/code', params: { phone } });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.wrap}>
        <View style={{ alignItems: 'center', marginTop: 40 }}>
          <Hand size={76} style={{ color: colors.wax }}>qpid</Hand>
          <Body soft style={{ textAlign: 'center', marginTop: -6 }}>
            for the people you miss,{'\n'}but can't quite text first.
          </Body>
        </View>

        <View style={styles.steps}>
          {STEPS.map(([icon, text]) => (
            <View key={text} style={styles.step}>
              <Text style={{ fontSize: 22 }}>{icon}</Text>
              <Hand size={23} style={{ flex: 1, fontFamily: fonts.hand }}>{text}</Hand>
            </View>
          ))}
        </View>

        <View style={{ gap: 12 }}>
          <TextInput
            value={raw}
            onChangeText={setRaw}
            placeholder="your phone number"
            placeholderTextColor={colors.inkSoft}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            style={styles.input}
          />
          {!!error && <Body style={{ color: colors.wax, textAlign: 'center' }}>{error}</Body>}
          <PillButton label={busy ? 'sending…' : 'send me a code'} onPress={send} disabled={busy || raw.length < 6} />
          <Body soft style={{ textAlign: 'center', fontSize: 12.5 }}>
            your number is how friends already know you. qpid keeps only a scrambled fingerprint of it.
          </Body>
          {!LAB ? null : showServer ? (
            <TextInput
              value={server}
              onChangeText={setServerText}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={[styles.input, { fontSize: 14, paddingVertical: 10 }]}
            />
          ) : (
            <Pressable onPress={() => setShowServer(true)} hitSlop={10}>
              <Body soft style={{ textAlign: 'center', fontSize: 11.5 }}>server: {server.replace(/^(https?:\/\/[^/]+).*$/, '$1')}</Body>
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  wrap: { flex: 1, paddingHorizontal: 26, paddingBottom: 18, justifyContent: 'space-between' },
  steps: { gap: 14, paddingHorizontal: 6 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  input: {
    backgroundColor: colors.paper,
    borderRadius: radius.pill,
    paddingHorizontal: 22,
    paddingVertical: 16,
    fontFamily: fonts.uiSemi,
    fontSize: 18,
    color: colors.ink,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: colors.line,
  },
});
