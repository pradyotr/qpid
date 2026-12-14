import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { api, ApiError } from '../../lib/api';
import { pretty } from '../../lib/phone';
import { registerForPush } from '../../lib/push';
import { useSession } from '../../lib/session';
import { Body, Hand, PillButton } from '../../components/ui';
import { colors, fonts } from '../../theme';

export default function Verify() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { signIn } = useSession();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const verify = async (value = code) => {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.verifyOtp(phone, value, Platform.OS);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await signIn(phone, res.token);
      registerForPush().catch(() => {});
      router.replace('/');
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(e instanceof ApiError ? e.message : 'something went wrong');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  // Without a number there is nothing to verify. Never render an empty screen here:
  // show a way back, so the user is never stuck on a blank page.
  if (!phone) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream, justifyContent: 'center', padding: 26, gap: 16 }}>
        <Hand size={36} style={{ textAlign: 'center' }}>let's start with your number</Hand>
        <PillButton label="okay" onPress={() => router.replace('/welcome')} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.wrap}>
        <View style={{ gap: 8, marginTop: 40 }}>
          <Hand size={40}>a tiny code is on its way</Hand>
          <Body soft>sent to {phone ? pretty(phone) : 'your phone'}</Body>
        </View>

        <TextInput
          value={code}
          onChangeText={(t) => {
            const v = t.replace(/\D/g, '').slice(0, 6);
            setCode(v);
            if (v.length === 6) verify(v);
          }}
          keyboardType="number-pad"
          autoComplete="sms-otp"
          textContentType="oneTimeCode"
          autoFocus
          maxLength={6}
          style={styles.code}
          placeholder="••••••"
          placeholderTextColor={colors.line}
        />
        {!!error && <Body style={{ color: colors.wax, textAlign: 'center' }}>{error}</Body>}

        <View style={{ gap: 6 }}>
          <PillButton label={busy ? 'checking…' : "that's me"} onPress={() => verify()} disabled={busy || code.length !== 6} />
          <Pressable onPress={() => router.replace('/welcome')} style={{ padding: 12, alignItems: 'center' }}>
            <Body soft>use a different number</Body>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, paddingHorizontal: 26, paddingBottom: 18, justifyContent: 'space-between' },
  code: {
    fontFamily: fonts.uiBold,
    fontSize: 40,
    letterSpacing: 14,
    textAlign: 'center',
    color: colors.ink,
    paddingVertical: 10,
  },
});
