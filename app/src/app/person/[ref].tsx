import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { api, ApiError } from '../../lib/api';
import * as db from '../../lib/db';
import type { Note, Person, Wish } from '../../lib/types';
import { isLive } from '../../lib/types';
import { daysLeft, lifeLeft } from '../../lib/wishes';
import { styleFor } from '../../notes/styles';
import { Paper } from '../../components/Paper';
import { StrokesLayer } from '../../components/StrokesLayer';
import { Moon } from '../../components/Moon';
import { Body, Card, Hand, PillButton } from '../../components/ui';
import { colors, fonts } from '../../theme';

export default function PersonScreen() {
  const { ref } = useLocalSearchParams<{ ref: string }>();
  const [person, setPerson] = useState<Person | null>(null);
  const [wish, setWish] = useState<Wish | null>(null);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);

  const load = useCallback(async () => {
    const [p, w, m, n] = await Promise.all([db.getPerson(ref), db.getWish(ref), db.matchForPerson(ref), db.notesFor(ref)]);
    setPerson(p);
    setWish(w);
    setMatchId(m?.id ?? null);
    setNotes(n);
  }, [ref]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!person) return <View style={{ flex: 1, backgroundColor: colors.cream }} />;
  const live = isLive(wish);

  const withdraw = () =>
    Alert.alert('take back your wish?', "your letters stay in your diary. you can wish again after a week.", [
      { text: 'keep it', style: 'cancel' },
      {
        text: 'take it back',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.withdrawWish(person.ref);
            await db.putWish({ ...wish!, status: 'withdrawn' });
            load();
          } catch (e) {
            Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');
          }
        },
      },
    ]);

  const toggleBlock = () => {
    const next = !person.blocked;
    Alert.alert(
      next ? `never match with ${person.name}?` : `allow matching with ${person.name}?`,
      next ? "qpid will never tell either of you, even if you both write. they won't know." : 'matching will work as usual again.',
      [
        { text: 'cancel', style: 'cancel' },
        {
          text: next ? 'never match' : 'allow',
          style: next ? 'destructive' : 'default',
          onPress: async () => {
            try {
              await (next ? api.block(person.phones) : api.unblock(person.phones));
              await db.setBlocked(person.ref, next);
              load();
            } catch (e) {
              Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');
            }
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }} edges={['top']}>
      <FlatList
        data={notes}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 120 }}
        ListHeaderComponent={
          <View style={{ gap: 16, marginBottom: 4 }}>
            <Pressable onPress={() => router.back()} hitSlop={12}>
              <Body soft>‹ back</Body>
            </Pressable>
            <View>
              <Text style={styles.to}>letters to</Text>
              <Hand size={44}>{person.name}</Hand>
            </View>

            <Card style={{ gap: 10 }}>
              {matchId ? (
                <Pressable onPress={() => router.push(`/match/${matchId}`)}>
                  <Hand size={24}>💞 you found each other</Hand>
                  <Body soft>tap to say hi</Body>
                </Pressable>
              ) : live ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Moon life={lifeLeft(wish!)} size={26} />
                    <View style={{ flex: 1 }}>
                      <Hand size={24}>your wish is out in the world</Hand>
                      <Body soft>{daysLeft(wish!)} days left. each new letter keeps it glowing.</Body>
                    </View>
                  </View>
                  <Pressable onPress={withdraw}><Body soft style={{ fontSize: 13 }}>take back my wish</Body></Pressable>
                </>
              ) : (
                <>
                  <Hand size={24}>{person.blocked ? 'just for your diary 🔒' : 'just for your diary 🤍'}</Hand>
                  <Body soft>
                    {person.blocked
                      ? "you chose never to match with them."
                      : wish?.status === 'expired'
                        ? 'your last wish drifted away quietly. write again to send a new one.'
                        : 'write a letter and send a wish whenever you feel ready.'}
                  </Body>
                </>
              )}
            </Card>
          </View>
        }
        renderItem={({ item }) => <NotePreview note={item} />}
        ListFooterComponent={
          <Pressable onPress={toggleBlock} style={{ alignItems: 'center', marginTop: 20 }}>
            <Body soft style={{ fontSize: 13 }}>
              {person.blocked ? 'allow matching with them again' : 'never match me with them'}
            </Body>
          </Pressable>
        }
      />
      <View style={styles.fab} pointerEvents="box-none">
        <PillButton label="✎  write another letter" onPress={() => router.push(`/write/${person.ref}`)} />
      </View>
    </SafeAreaView>
  );
}

function NotePreview({ note }: { note: Note }) {
  const style = styleFor(note.style);
  const { width: screen } = useWindowDimensions();
  const width = screen - 40;
  const date = new Date(note.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <Paper style={style} compact containerStyle={{ minHeight: 150 }}>
      <View style={{ padding: 16, paddingLeft: 30, gap: 4 }}>
        <Text style={styles.date}>{date}{note.wished ? '  ·  ✨ wished' : ''}</Text>
        {!!note.body && (
          <Text style={{ fontFamily: style.font, fontSize: 22, color: style.ink, lineHeight: 26 }}>{note.body}</Text>
        )}
      </View>
      {note.strokes.length > 0 && <StrokesLayer strokes={note.strokes} width={width} style={style} />}
    </Paper>
  );
}

const styles = StyleSheet.create({
  to: { fontFamily: fonts.hand, fontSize: 20, color: colors.inkSoft, marginBottom: -8 },
  date: { fontFamily: fonts.ui, fontSize: 12, color: colors.inkSoft },
  fab: { position: 'absolute', bottom: 34, left: 0, right: 0, alignItems: 'center' },
});
