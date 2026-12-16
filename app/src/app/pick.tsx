import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { contactsPermission, loadCandidates, type Candidate } from '../lib/people';
import { countryOf, deviceCountry, normalize, pretty } from '../lib/phone';
import { useMyPhone } from '../lib/session';
import * as db from '../lib/db';
import type { Person } from '../lib/types';
import { Body, Hand, PillButton } from '../components/ui';
import { colors, fonts, radius } from '../theme';

type State = { kind: 'loading' } | { kind: 'ask' } | { kind: 'denied' } | { kind: 'ready'; people: Candidate[] };

type Row = { key: string; name: string; sub: string; icon?: string; onPress: () => void };

/**
 * Choose who to write to: a contact, or just a name.
 * With `addTo` (the ref of someone saved by name only), choose the number that is theirs.
 */
export default function Pick() {
  const { addTo } = useLocalSearchParams<{ addTo?: string }>();
  const myPhone = useMyPhone();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [q, setQ] = useState('');
  const [named, setNamed] = useState<Person[]>([]);
  const [target, setTarget] = useState<Person | null>(null);
  const search = useRef<ComponentRef<typeof TextInput>>(null);
  // Numbers without a country code are read as your own country's.
  const country = countryOf(myPhone) ?? deviceCountry();

  const load = async (ask: boolean) => {
    const granted = await contactsPermission(ask);
    if (!granted) {
      setState({ kind: ask ? 'denied' : 'ask' });
      return;
    }
    setState({ kind: 'loading' });
    const people = await loadCandidates(country, myPhone);
    setState({ kind: 'ready', people });
    search.current?.focus();
  };

  useEffect(() => {
    load(false);
    if (addTo) db.getPerson(addTo).then(setTarget);
    else db.namedOnly().then(setNamed);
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

  const chooseName = async (name: string) => {
    const person = await db.ensureNamed(name);
    router.replace(`/write/${person.ref}`);
  };

  const addNumber = async (phones: string[]) => {
    if (!target) return;
    const owner = await db.ownerOf(phones, target.ref);
    if (!owner) {
      await db.setPhones(target.ref, phones);
      router.back();
      return;
    }
    Alert.alert(
      `is ${target.name} the same person as ${owner.name}?`,
      `you already write to ${owner.name} at this number. your letters to ${target.name} will move there. this can't be undone.`,
      [
        { text: 'cancel', style: 'cancel' },
        {
          text: 'yes, put them together',
          onPress: async () => {
            await db.mergeInto(target.ref, owner.ref);
            router.dismissAll(); // the old page has no person any more
            router.push(`/person/${owner.ref}`);
          },
        },
      ],
    );
  };

  const typed = q.trim();
  const rows: Row[] = [];
  if (addTo) {
    const number = normalize(typed, country);
    if (number && number !== myPhone) {
      rows.push({ key: 'typed', name: pretty(number), sub: 'use this number', icon: '✎', onPress: () => addNumber([number]) });
    }
  } else {
    const needle = typed.toLowerCase();
    const isNumber = /^[\d\s+().-]*$/.test(typed);
    if (!isNumber && !named.some((p) => p.name.toLowerCase() === needle)) {
      rows.push({ key: 'typed', name: typed, sub: 'write to just this name, no number needed', icon: '✎', onPress: () => chooseName(typed) });
    }
    for (const p of named) {
      if (p.name.toLowerCase().includes(needle)) {
        rows.push({ key: p.ref, name: p.name, sub: 'just a name, no number yet', onPress: () => router.replace(`/write/${p.ref}`) });
      }
    }
  }
  for (const c of filtered) {
    rows.push({
      key: c.key,
      name: c.name,
      sub: pretty(c.phones[0]) + (c.phones.length > 1 ? `  +${c.phones.length - 1} more` : ''),
      onPress: () => (addTo ? addNumber(c.phones) : choose(c)),
    });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
      <View style={styles.top}>
        <Hand size={34} style={{ flex: 1 }}>{addTo ? `what's ${target ? `${target.name}'s` : 'their'} number?` : "who's on your mind?"}</Hand>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Body soft>close</Body>
        </Pressable>
      </View>

      <TextInput
        ref={search}
        value={q}
        onChangeText={setQ}
        placeholder={addTo ? 'search your contacts, or type a number' : 'search, or type any name'}
        placeholderTextColor={colors.inkSoft}
        maxLength={60}
        autoCorrect={false}
        style={styles.search}
      />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
        renderItem={({ item }) => (
          <Pressable onPress={item.onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.blush }]}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{item.icon ?? item.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.sub} numberOfLines={1}>{item.sub}</Text>
            </View>
          </Pressable>
        )}
        ListFooterComponent={
          state.kind === 'loading' ? (
            <ActivityIndicator color={colors.rose} style={{ marginTop: 60 }} />
          ) : state.kind === 'ready' ? (
            rows.length ? undefined : <Body soft style={{ textAlign: 'center', marginTop: 30 }}>no one by that name 🌙</Body>
          ) : (
            <View style={styles.ask}>
              <Text style={{ fontSize: 44 }}>📒</Text>
              <Hand size={28} style={{ textAlign: 'center' }}>{addTo ? 'or find them in your contacts' : "let's find them in your contacts"}</Hand>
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
          )
        }
      />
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
  // Caveat leans right past its own box: padding on both sides keeps it centred and whole.
  avatarText: { fontFamily: fonts.handBold, fontSize: 24, color: colors.wax, paddingHorizontal: 5, textAlign: 'center' },
  name: { fontFamily: fonts.uiSemi, fontSize: 16, color: colors.ink },
  sub: { fontFamily: fonts.ui, fontSize: 13, color: colors.inkSoft },
});
