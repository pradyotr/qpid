import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { api, ApiError, currentServer } from '../lib/api';
import { wipeLocal } from '../lib/db';
import { pretty } from '../lib/phone';
import { useMyPhone, useSession } from '../lib/session';
import { BOTTLES, LAB } from '../lib/variant';
import { Body, Card, Hand, PillButton } from '../components/ui';
import { colors, fonts, radius } from '../theme';

const WINDOWS = [7, 14, 30, 60, 90];

export default function Settings() {
  const phone = useMyPhone();
  const { signOut } = useSession();
  const [days, setDays] = useState<number | null>(null);

  useEffect(() => {
    api.me().then((m) => setDays(m.match_window_days)).catch(() => {});
  }, []);

  const pickWindow = async (d: number) => {
    const prev = days;
    setDays(d);
    try {
      await api.setWindow(d);
    } catch (e) {
      setDays(prev);
      Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');
    }
  };

  const logout = () =>
    Alert.alert('sign out?', 'your letters stay safe on this phone.', [
      { text: 'stay', style: 'cancel' },
      {
        text: 'sign out',
        onPress: async () => {
          await api.logout().catch(() => {});
          await signOut();
        },
      },
    ]);

  const deleteAll = () =>
    Alert.alert(
      'delete everything?',
      'this deletes your account, every wish and match, and every letter on this phone. it cannot be undone.',
      [
        { text: 'keep everything', style: 'cancel' },
        {
          text: 'delete forever',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.deleteAccount();
              await wipeLocal();
              await signOut();
            } catch (e) {
              Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');
            }
          },
        },
      ],
    );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Body soft>‹ back</Body>
        </Pressable>
        <Hand size={40}>little settings</Hand>

        <Card style={{ gap: 12 }}>
          <Text style={styles.label}>how long a wish stays in fate's hands</Text>
          <View style={styles.chips}>
            {WINDOWS.map((d) => (
              <Pressable key={d} onPress={() => pickWindow(d)} style={[styles.chip, days === d && styles.chipOn]}>
                <Text style={[styles.chipText, days === d && { color: colors.ink }]}>{d} days</Text>
              </Pressable>
            ))}
          </View>
          <Body soft style={{ fontSize: 13 }}>applies to wishes you send or refresh from now on.</Body>
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={styles.label}>your privacy, in plain words</Text>
          <Body soft style={{ fontSize: 14 }}>
            • your letters stay on this phone, encrypted, unless you share one{BOTTLES ? ' or put it in a bottle' : ''}.{'\n'}
            • shared notebooks{BOTTLES ? ' and bottles' : ''} are locked on your phone. only the other person can open them, not qpid.{'\n'}
            • your contacts never leave this phone.{'\n'}
            • qpid's server only sees scrambled fingerprints of numbers, never names.{'\n'}
            • a match only tells you both that you're thinking of each other. nothing else.
          </Body>
        </Card>

        <Card style={{ gap: 4 }}>
          <Text style={styles.label}>signed in as</Text>
          <Body>{phone ? pretty(phone) : ''}</Body>
          {LAB && <Body soft style={{ fontSize: 12 }}>server: {currentServer().replace(/^(https?:\/\/[^/]+).*$/, '$1')}</Body>}
        </Card>

        <PillButton kind="soft" label="sign out" onPress={logout} />
        <PillButton kind="danger" label="delete my account & letters" onPress={deleteAll} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.blush, borderColor: colors.blush },
  chipText: { fontFamily: fonts.uiSemi, fontSize: 13.5, color: colors.inkSoft },
});
