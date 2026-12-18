import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert } from '../lib/alert';
import { api, ApiError, type FoundProfile } from '../lib/api';
import * as db from '../lib/db.web';
import type { Person } from '../lib/types';
import { Badges } from '../components/Badge';
import { Avatar, Link } from '../components/Form';
import { Body, Hand } from '../components/ui';
import { colors, fonts, radius } from '../theme';

type Row = { key: string; name: string; sub: string; picture?: string | null; icon?: string; badges?: string[]; onPress: () => void };

const link = (p: FoundProfile) => ({ id: p.id, username: p.username, picture: p.picture });

/**
 * Choose who to write to: a profile, or just a name.
 * With `addTo` (the ref of someone saved by name only), choose the profile that is theirs.
 */
export default function Pick() {
  const { addTo } = useLocalSearchParams<{ addTo?: string }>();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ q: string; list: FoundProfile[]; error?: string }>({ q: '', list: [] });
  const [saved, setSaved] = useState<Person[]>([]);
  const [target, setTarget] = useState<Person | null>(null);
  const typed = q.trim();

  useEffect(() => {
    if (addTo) db.getPerson(addTo).then(setTarget);
    else db.peopleOnMyMind().then(async (people) => setSaved([...people.map((p) => p.person), ...(await db.namedOnly())]));
  }, [addTo]);

  // The saved copy of a profile has no badges: ask for them as they are now.
  const [badges, setBadges] = useState<Record<string, string[]>>({});
  useEffect(() => {
    const ids = saved.flatMap((p) => (p.profile ? [p.profile.id] : []));
    if (!ids.length) return;
    api.lookProfiles(ids).then(({ profiles }) => setBadges(Object.fromEntries(profiles.map((x) => [x.id, x.badges ?? []]))), () => {});
  }, [saved]);

  const newest = useRef('');
  useEffect(() => {
    newest.current = typed;
    if (typed.replace(/^@/, '').length < 2) {
      setFound({ q: typed, list: [] });
      return;
    }
    const t = setTimeout(async () => {
      try {
        const { profiles } = await api.searchProfiles(typed);
        if (newest.current === typed) setFound({ q: typed, list: profiles });
      } catch (e) {
        if (newest.current === typed) setFound({ q: typed, list: [], error: e instanceof ApiError ? e.message : 'the search failed' });
      }
    }, 250);
    return () => clearTimeout(t);
  }, [typed]);

  const write = (p: Person) => router.replace(`/write/${p.ref}`);

  const tie = async (p: FoundProfile) => {
    if (!target) return;
    const owner = await db.ownerOfProfile(p.id);
    if (!owner) {
      await db.setProfile(target.ref, link(p));
      router.replace(`/person/${target.ref}`);
      return;
    }
    Alert.alert(
      `is ${target.name} the same person as ${owner.name}?`,
      `you already write to ${owner.name} at this profile. your letters to ${target.name} will move there. this can't be undone.`,
      [
        { text: 'cancel', style: 'cancel' },
        {
          text: 'yes, put them together',
          onPress: async () => {
            await db.mergeInto(target.ref, owner.ref);
            router.replace(`/person/${owner.ref}`);
          },
        },
      ],
    );
  };

  const needle = typed.toLowerCase().replace(/^@/, '');
  const rows: Row[] = [];
  if (!addTo) {
    const people = saved.filter((p, i) => saved.findIndex((x) => x.ref === p.ref) === i);
    for (const p of people) {
      if (!p.name.toLowerCase().includes(needle) && !p.profile?.username.includes(needle)) continue;
      rows.push({
        key: p.ref,
        name: p.name,
        sub: p.profile ? `@${p.profile.username} · you write to them` : 'just a name',
        picture: p.profile?.picture,
        badges: p.profile && badges[p.profile.id],
        onPress: () => write(p),
      });
    }
  }
  const known = new Set(addTo ? [] : saved.map((p) => p.profile?.id));
  for (const p of found.list) {
    if (known.has(p.id)) continue;
    rows.push({
      key: p.id,
      name: p.display_name,
      sub: `@${p.username}${p.bio ? ` · ${p.bio}` : ''}`,
      picture: p.picture,
      badges: p.badges,
      onPress: () => (addTo ? tie(p) : db.ensureProfile(p.display_name, link(p)).then(write)),
    });
  }
  if (!addTo && needle && !typed.startsWith('@') && !saved.some((p) => !p.profile && p.name.toLowerCase() === needle)) {
    rows.push({ key: 'typed', name: typed, sub: 'not here? write to just this name', icon: '✎', onPress: () => db.ensureNamed(typed).then(write) });
  }
  const searching = needle.length >= 2 && found.q !== typed;

  return (
    <View style={styles.page}>
      <View style={styles.top}>
        <Hand size={36} style={{ flex: 1 }}>{addTo ? `find ${target?.name ?? 'their'}${target ? "'s" : ''} profile` : "who's on your mind?"}</Hand>
        <Link label="close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
      <TextInput
        autoFocus
        value={q}
        onChangeText={setQ}
        placeholder={addTo ? 'search a name or username' : 'search, or type any name'}
        aria-label="search people"
        placeholderTextColor="#75665E"
        maxLength={40}
        autoCorrect={false}
        style={styles.search}
      />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 40 }}
        renderItem={({ item }) => (
          <Pressable role="button" onPress={item.onPress} style={({ pressed, hovered }: any) => [styles.row, (pressed || hovered) && { backgroundColor: colors.blush }]}>
            <Avatar name={item.icon ?? item.name} picture={item.picture} />
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[styles.name, { flexShrink: 1 }]} numberOfLines={1}>{item.name}</Text>
                <Badges list={item.badges} />
              </View>
              <Text style={styles.sub} numberOfLines={1}>{item.sub}</Text>
            </View>
          </Pressable>
        )}
        ListFooterComponent={
          <Body soft style={{ textAlign: 'center', marginTop: 24, paddingHorizontal: 20 }}>
            {found.error ??
              (searching
                ? 'looking…'
                : needle.length < 2
                  ? "they won't know that you looked for them, or that you wrote."
                  : !found.list.length
                    ? addTo ? 'no profile by that name yet 🌙' : "no new profiles by that name. you can still write, and find them later."
                    : '')}
          </Body>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, width: '100%', maxWidth: 620, alignSelf: 'center', backgroundColor: colors.cream },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingTop: 18 },
  search: {
    marginHorizontal: 20,
    marginVertical: 14,
    backgroundColor: colors.paper,
    borderRadius: radius.pill,
    paddingHorizontal: 20,
    paddingVertical: 13,
    fontFamily: fonts.ui,
    fontSize: 16,
    color: colors.ink,
    borderWidth: 1,
    borderColor: '#CDBFB2',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11, paddingHorizontal: 12, borderRadius: radius.s },
  name: { fontFamily: fonts.uiSemi, fontSize: 16, color: colors.ink },
  sub: { fontFamily: fonts.ui, fontSize: 13.5, color: '#6F6058' },
});
