import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { contactsPermission, loadCandidates, type Candidate } from '../lib/people';
import { countryOf, deviceCountry, pretty } from '../lib/phone';
import { useMyPhone } from '../lib/session';
import * as db from '../lib/db';
import { Body, Hand, PillButton } from '../components/ui';
import { colors, fonts, radius } from '../theme';

type State = { kind: 'loading' } | { kind: 'ask' } | { kind: 'denied' } | { kind: 'ready'; people: Candidate[] };

export default function Pick() {
  const myPhone = useMyPhone();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [q, setQ] = useState('');

  const load = async (ask: boolean) => {
    const granted = await contactsPermission(ask);
    if (!granted) {
      setState({ kind: ask ? 'denied' : 'ask' });
      return;
    }
    setState({ kind: 'loading' });
    // Numbers without a country code are read as your own country's.
    const people = await loadCandidates(countryOf(myPhone) ?? deviceCountry(), myPhone);
    setState({ kind: 'ready', people });
  };

  useEffect(() => {
    load(false);
  }, []);

  const filtered = useMemo(() => {
    if (state.kind !== 'ready') return [];
    const needle = q.trim().toLowerCase();
    if (!needle) return state.people;
    const digits = needle.replace(/\D/g, '');
    return state.people.filter(
      (p) => p.name.toLowerCase().includes(needle) || (digits.length > 2 && p.phones.some((ph) => ph.includes(digits))),
    );
  }, [state, q]);

  const choose = async (c: Candidate) => {
    const person = await db.ensurePerson(c.name, c.phones);
    router.replace(`/write/${person.ref}`);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
      <View style={styles.top}>
        <Hand size={34}>who's on your mind?</Hand>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Body soft>close</Body>
        </Pressable>
      </View>

      {state.kind === 'loading' && <ActivityIndicator color={colors.rose} style={{ marginTop: 60 }} />}

      {(state.kind === 'ask' || state.kind === 'denied') && (
        <View style={styles.ask}>
          <Text style={{ fontSize: 44 }}>📒</Text>
          <Hand size={28} style={{ textAlign: 'center' }}>let's find them in your contacts</Hand>
          <Body soft style={{ textAlign: 'center' }}>
            your contacts are read on this phone and never leave it. qpid only learns a scrambled fingerprint of the
            one person you choose.
          </Body>
          {state.kind === 'denied' ? (
            <Body style={{ textAlign: 'center', color: colors.wax }}>
              contacts access is off. you can turn it on in your phone's settings.
            </Body>
          ) : (
            <PillButton label="open my contacts" onPress={() => load(true)} />
          )}
        </View>
      )}

      {state.kind === 'ready' && (
        <>
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="search a name or number"
            placeholderTextColor={colors.inkSoft}
            style={styles.search}
            autoFocus
          />
          <FlatList
            data={filtered}
            keyExtractor={(c) => c.key}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
            ListEmptyComponent={<Body soft style={{ textAlign: 'center', marginTop: 30 }}>no one by that name 🌙</Body>}
            renderItem={({ item }) => (
              <Pressable onPress={() => choose(item)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.blush }]}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{item.name.slice(0, 1).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {pretty(item.phones[0])}
                    {item.phones.length > 1 ? `  +${item.phones.length - 1} more` : ''}
                  </Text>
                </View>
              </Pressable>
            )}
          />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingTop: 10 },
  ask: { alignItems: 'center', gap: 14, padding: 30, marginTop: 30 },
  search: {
    marginHorizontal: 20,
    marginVertical: 12,
    backgroundColor: colors.paper,
    borderRadius: radius.pill,
    paddingHorizontal: 20,
    paddingVertical: 13,
    fontFamily: fonts.ui,
    fontSize: 16,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.line,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11, paddingHorizontal: 8, borderRadius: radius.s },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.handBold, fontSize: 24, color: colors.wax },
  name: { fontFamily: fonts.uiSemi, fontSize: 16, color: colors.ink },
  sub: { fontFamily: fonts.ui, fontSize: 13, color: colors.inkSoft },
});
