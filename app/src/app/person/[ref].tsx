import { useCallback, useEffect, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alert';
import { usePane } from '../../lib/pane';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { api, ApiError } from '../../lib/api';
import * as db from '../../lib/db';
import type { Note, Person, Wish } from '../../lib/types';
import { isLive, reachable } from '../../lib/types';
import { onNews } from '../../lib/live';
import { FOREVER_DAYS } from '../../lib/limits';
import { daysLeft, lifeLeft } from '../../lib/wishes';
import { matchNotebookId } from '../../lib/notebooks';
import { confirmDelete } from '../../notes/deleteLetter';
import { styleFor } from '../../notes/styles';
import { PageView } from '../../components/PageView';
import { BeatingHeart } from '../../components/Heart';
import { Badges } from '../../components/Badge';
import { Avatar } from '../../components/Form';
import { PersonMenu } from '../../components/PersonMenu';
import { Body, Card, Hand, PillButton } from '../../components/ui';
import { colors, fonts, radius, shadow } from '../../theme';

const WEB = Platform.OS === 'web';
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function PersonScreen() {
  const { ref } = useLocalSearchParams<{ ref: string }>();
  const [person, setPerson] = useState<Person | null>(null);
  const [wish, setWish] = useState<Wish | null>(null);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [badges, setBadges] = useState<string[]>([]);

  const load = useCallback(async () => {
    const [p, w, m, n] = await Promise.all([db.getPerson(ref), db.getWish(ref), db.matchForPerson(ref), db.notesFor(ref)]);
    setPerson(p);
    setWish(w);
    setMatchId(m?.id ?? null);
    setNotes(n);
  }, [ref]);

  useFocusEffect(useCallback(() => {
    load();
    return onNews(() => {
      load();
    });
  }, [load]));

  // The saved copy of a profile has no badges: ask for them as they are now.
  const profileId = person?.profile?.id;
  useEffect(() => {
    setBadges([]);
    if (!profileId) return;
    let live = true;
    api.lookProfiles([profileId]).then(({ profiles }) => live && setBadges(profiles[0]?.badges ?? []), () => {});
    return () => {
      live = false;
    };
  }, [profileId]);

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

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }} edges={['top']}>
      <FlatList
        data={notes}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ width: '100%', maxWidth: 600, alignSelf: 'center', padding: 20, gap: 16, paddingBottom: 120 }}
        ListHeaderComponentStyle={{ zIndex: 10 }} // the menu opens over the letters
        ListHeaderComponent={
          <View style={{ gap: 16, marginBottom: 4 }}>
            <View style={styles.top}>
              <Pressable onPress={goBack} hitSlop={12} role="button">
                <Body soft>‹ back</Body>
              </Pressable>
              <PersonMenu person={person} matchId={matchId} after={load} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              {person.profile && <Avatar name={person.name} picture={person.profile.picture} size={68} />}
              <View style={{ flex: 1 }}>
                <Text style={styles.to}>letters to</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Hand size={44} style={{ flexShrink: 1 }}>{person.name}</Hand>
                  <Badges list={badges} size={26} />
                </View>
                {person.profile && <Body soft>@{person.profile.username}</Body>}
              </View>
            </View>

            <Card style={{ gap: 10 }}>
              {person.blocked ? (
                <>
                  <Hand size={24}>you blocked {person.name.split(' ')[0]} 🔒</Hand>
                  <Body soft>
                    {matchId
                      ? 'nothing new from them reaches you. you can still read your notebook, and write letters for your diary.'
                      : 'qpid will never match you. your letters are just for your diary.'}
                  </Body>
                  {matchId && <PillButton kind="soft" label="📖  read your notebook" onPress={openNotebook} />}
                </>
              ) : matchId ? (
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
                      <Body soft>
                        {daysLeft(wish!) > FOREVER_DAYS
                          ? 'your crown keeps it alive for as long as it takes.'
                          : `${daysLeft(wish!)} ${daysLeft(wish!) === 1 ? 'day' : 'days'} left. each new letter gives fate a little longer.`}
                      </Body>
                    </View>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.max(4, lifeLeft(wish!) * 100)}%` }]} />
                  </View>
                  <Pressable onPress={withdraw}><Body soft style={{ fontSize: 13 }}>take back my wish</Body></Pressable>
                </>
              ) : !reachable(person) ? (
                <>
                  <Hand size={24}>just for your diary 🤍</Hand>
                  <Body soft>
                    {WEB
                      ? "you only have a name here. find their profile if you'd like to send a wish one day."
                      : "you only have a name here. add their number if you'd like to send a wish one day."}
                  </Body>
                  <PillButton kind="soft" label={WEB ? 'find their profile' : 'add their number'} onPress={() => router.push({ pathname: '/pick', params: { addTo: person.ref } })} />
                </>
              ) : (
                <>
                  <Hand size={24}>just for your diary 🤍</Hand>
                  <Body soft>
                    {wish?.status === 'expired'
                      ? 'your last wish drifted away quietly. write again to send a new one.'
                      : 'write a letter and send a wish whenever you feel ready.'}
                  </Body>
                </>
              )}
            </Card>
          </View>
        }
        renderItem={({ item }) => <NotePreview note={item} name={person.name} onPress={() => router.push(`/note/${item.id}`)} onHold={() => confirmDelete(item, load)} />}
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
  const { width: screen } = usePane();
  const width = Math.min(600, screen) - 40;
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
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 10 },
  to: { fontFamily: fonts.hand, fontSize: 20, color: colors.inkSoft, marginBottom: -8 },
  date: { fontFamily: fonts.ui, fontSize: 12, color: colors.inkSoft, marginBottom: 6, marginLeft: 4 },
  peek: { height: 190, overflow: 'hidden', borderRadius: radius.m, ...shadow },
  fab: { position: 'absolute', bottom: 34, left: 0, right: 0, alignItems: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.blush, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.wax },
  readTag: { position: 'absolute', right: 12, bottom: 10, backgroundColor: colors.paper, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  readText: { fontFamily: fonts.uiBold, fontSize: 12, color: colors.wax },
});
