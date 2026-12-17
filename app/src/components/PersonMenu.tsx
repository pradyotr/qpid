import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../lib/alert';
import { api, ApiError } from '../lib/api';
import * as db from '../lib/db';
import { reachable, type Person } from '../lib/types';
import { colors, fonts, radius, shadow } from '../theme';
import { Body } from './ui';

const oops = (e: unknown) => Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');

/** The ••• next to a person: block, unmatch and report. `after` runs when something changed. */
export function PersonMenu({ person, matchId, after }: { person: Person; matchId: string | null; after: (what: 'block' | 'unmatch') => void }) {
  const [open, setOpen] = useState(false);
  const first = person.name.split(' ')[0];
  if (!reachable(person) && !matchId) return <View style={{ width: 40 }} />;

  const setBlocked = async (blocked: boolean) => {
    try {
      await (blocked ? api.block(person) : api.unblock(person));
      await db.setBlocked(person.ref, blocked);
      after('block');
    } catch (e) {
      oops(e);
    }
  };

  const block = () =>
    Alert.alert(
      `block ${first}?`,
      `${matchId ? 'nobody can write in your notebook any more, and nothing new from them reaches you. ' : 'qpid will never match you, even if you both write. '}you won't find each other in the search. ${matchId ? 'they can see that the notebook is closed, but not why.' : "they aren't told."}`,
      [
        { text: 'cancel', style: 'cancel' },
        { text: `block ${first}`, style: 'destructive', onPress: () => setBlocked(true) },
      ],
    );

  const unmatch = () =>
    Alert.alert(
      `unmatch ${first}?`,
      'your shared notebook will be deleted for both of you, with every page in it. the letters in your diary stay. you can find each other again if you both send a new wish.',
      [
        { text: 'cancel', style: 'cancel' },
        {
          text: 'unmatch',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.unmatch(matchId!);
              await db.dropMatch(matchId!);
              after('unmatch');
            } catch (e) {
              oops(e);
            }
          },
        },
      ],
    );

  const report = () => {
    const send = (reason: string) => async () => {
      try {
        await api.reportProfile(person.profile!.id, reason);
        Alert.alert('thank you', "we'll look at this profile. they won't know who told us.");
      } catch (e) {
        oops(e);
      }
    };
    Alert.alert(`what's wrong with @${person.profile!.username}?`, 'your letters stay private. we only look at the profile.', [
      { text: 'they pretend to be someone else', onPress: send('pretends to be someone else') },
      { text: 'a bad picture, name or bio', onPress: send('bad picture, name or bio') },
      { text: 'go back', style: 'cancel' },
    ]);
  };

  const item = (label: string, onPress: () => void, danger = false) => (
    <Pressable
      role="menuitem"
      onPress={() => {
        setOpen(false);
        onPress();
      }}
      style={({ pressed, hovered }: any) => [styles.item, (pressed || hovered) && { backgroundColor: colors.cream }]}
    >
      <Text style={[styles.text, danger && { color: colors.wax }]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={{ zIndex: 20 }}>
      {/* A press anywhere else closes the menu. */}
      {open && <Pressable style={styles.away} onPress={() => setOpen(false)} accessibilityLabel="close the menu" />}
      <Pressable onPress={() => setOpen(!open)} hitSlop={14} role="button" aria-label={`more about ${first}`} aria-expanded={open} style={styles.dots}>
        <Body>•••</Body>
      </Pressable>
      {open && (
        <View role="menu" style={styles.menu}>
          {!!matchId && item('unmatch', unmatch)}
          {reachable(person) && (person.blocked ? item(`unblock ${first}`, () => setBlocked(false)) : item(`block ${first}`, block, true))}
          {!!person.profile && item('report this profile', report)}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { width: 40, height: 32, alignItems: 'flex-end', justifyContent: 'center' },
  away: { position: 'absolute', top: -2000, bottom: -2000, left: -2000, right: -2000 },
  menu: { position: 'absolute', top: 36, right: 0, width: 210, backgroundColor: colors.paper, borderRadius: radius.m, paddingVertical: 6, ...shadow },
  item: { paddingHorizontal: 18, paddingVertical: 12 },
  text: { fontFamily: fonts.uiSemi, fontSize: 15.5, color: colors.ink },
});
