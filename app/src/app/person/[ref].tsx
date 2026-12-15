import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { api, ApiError } from '../../lib/api';
import * as db from '../../lib/db';
import type { Note, Person, Wish } from '../../lib/types';
import { isLive } from '../../lib/types';
import { daysLeft, lifeLeft } from '../../lib/wishes';
import { matchNotebookId } from '../../lib/notebooks';
import { confirmDelete } from '../../notes/deleteLetter';
import { styleFor } from '../../notes/styles';
import { PageView } from '../../components/PageView';
import { BeatingHeart } from '../../components/Heart';
import { Body, Card, Hand, PillButton } from '../../components/ui';
import { colors, fonts, radius, shadow } from '../../theme';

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

  const openNotebook = async () => {
    try {
      router.push(`/notebook/${await matchNotebookId(matchId!)}`);
    } catch (e) {
      Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');
    }
  };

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
                <>
                  <Pressable onPress={() => router.push(`/match/${matchId}`)}>
                    <Hand size={24}>💞 you found each other</Hand>
                    <Body soft>tap to say hi</Body>
                  </Pressable>
                  <PillButton kind="soft" label="📖  open your notebook" onPress={openNotebook} />
                </>
              ) : live ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <BeatingHeart size={30} />
                    <View style={{ flex: 1 }}>
                      <Hand size={24}>your wish is in fate's hands</Hand>
                      <Body soft>{daysLeft(wish!)} {daysLeft(wish!) === 1 ? 'day' : 'days'} left. each new letter gives fate a little longer.</Body>
                    </View>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.max(4, lifeLeft(wish!) * 100)}%` }]} />
                  </View>
                  <Pressable onPress={withdraw}><Body soft style={{ fontSize: 13 }}>take back my wish</Body></Pressable>
                </>
              ) : !person.phones.length ? (
                <>
                  <Hand size={24}>just for your diary 🤍</Hand>
                  <Body soft>you only have a name here. add their number if you'd like to send a wish one day.</Body>
                  <PillButton kind="soft" label="add their number" onPress={() => router.push({ pathname: '/pick', params: { addTo: person.ref } })} />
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
        renderItem={({ item }) => <NotePreview note={item} name={person.name} onPress={() => router.push(`/note/${item.id}`)} onHold={() => confirmDelete(item, load)} />}
        ListFooterComponent={!person.phones.length ? undefined : (
          <Pressable onPress={toggleBlock} style={{ alignItems: 'center', marginTop: 20 }}>
            <Body soft style={{ fontSize: 13 }}>
              {person.blocked ? 'allow matching with them again' : 'never match me with them'}
            </Body>
          </Pressable>
        )}
      />
      <View style={styles.fab} pointerEvents="box-none">
        <PillButton label="✎  write another letter" onPress={() => router.push(`/write/${person.ref}`)} />
      </View>
    </SafeAreaView>
  );
}

/** A small preview of one letter. Tap it to read or edit the letter. Hold it to delete it. */
function NotePreview({ note, name, onPress, onHold }: { note: Note; name: string; onPress: () => void; onHold: () => void }) {
  const style = styleFor(note.style);
  const { width: screen } = useWindowDimensions();
  const width = screen - 40;
  const date = new Date(note.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <Pressable onPress={onPress} onLongPress={onHold} style={({ pressed }) => pressed && { transform: [{ scale: 0.985 }] }}>
      <Text style={styles.date}>
        {date}
        {note.shared ? '  ·  💌 shared' : note.wished ? '  ·  ✨ carried your wish' : ''}
      </Text>
      <View style={styles.peek}>
        <PageView page={note.pages[0]} width={width} style={style} hello={`dear ${name.split(' ')[0]},`} />
        <View style={styles.readTag} pointerEvents="none">
          <Text style={styles.readText}>{note.pages.length > 1 ? `${note.pages.length} pages ›` : 'read ›'}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  to: { fontFamily: fonts.hand, fontSize: 20, color: colors.inkSoft, marginBottom: -8 },
  date: { fontFamily: fonts.ui, fontSize: 12, color: colors.inkSoft, marginBottom: 6, marginLeft: 4 },
  peek: { height: 190, overflow: 'hidden', borderRadius: radius.m, ...shadow },
  fab: { position: 'absolute', bottom: 34, left: 0, right: 0, alignItems: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.blush, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.wax },
  readTag: { position: 'absolute', right: 12, bottom: 10, backgroundColor: colors.paper, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  readText: { fontFamily: fonts.uiBold, fontSize: 12, color: colors.wax },
});
