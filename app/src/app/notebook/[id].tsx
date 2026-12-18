import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { api, ApiError } from '../../lib/api';
import * as db from '../../lib/db';
import { hasCrown } from '../../lib/limits';
import { isLive, onNews } from '../../lib/live';
import { additions, assemble, bottleNames, isMyTurn, markRead, reportBottle, sendEntry, shareLetters, syncNotebooks, takeBack, TooBigError } from '../../lib/notebooks';
import type { Note, Notebook as NotebookRow, NotebookEntry, Person } from '../../lib/types';
import { useLetter } from '../../notes/useLetter';
import { DEFAULT_STYLE, styleFor } from '../../notes/styles';
import { ModeToggle, Notebook, type EditMode } from '../../components/Notebook';
import { PageView } from '../../components/PageView';
import { PersonMenu } from '../../components/PersonMenu';
import { Bob, BottleArt, BottleToss, sea } from '../../components/Sea';
import { Body, Hand, PillButton } from '../../components/ui';
import { colors, fonts, radius, shadow } from '../../theme';

const MESSAGES: Record<string, string> = {
  not_ready: "they haven't opened the newest qpid yet. your page is safe here, try again in a while.",
  ended: 'this notebook is closed now.',
  not_your_turn: 'the bottle is already on its way to them.',
  rate_limited: "that's a lot of pages for one day. your page is safe here until tomorrow.",
};

/** After this long without an answer, you may throw the same letter to someone else. */
const PATIENCE = 10 * 60_000;

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** A notebook that two people write in: a bottle that goes back and forth, or the one you share with a match. */
export default function SharedNotebook() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const style = styleFor(DEFAULT_STYLE);

  const [book, setBook] = useState<NotebookRow | null>(null);
  const [entries, setEntries] = useState<NotebookEntry[]>([]);
  const [person, setPerson] = useState<Person | null>(null);
  const [writing, setWriting] = useState(false);
  const [mode, setMode] = useState<EditMode>('type');
  const [sending, setSending] = useState(false);
  const [tossed, setTossed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const clientId = useRef(Crypto.randomUUID());
  const count = useRef(-1);

  const load = useCallback(async () => {
    const n = await db.getNotebook(id);
    if (!n) {
      // It was open here, and now it is gone. (The server doesn't list a notebook without pages.)
      if (count.current > 0) goBack();
      return;
    }
    const list = await db.entriesOf(id);
    if (list.length !== count.current) {
      count.current = list.length;
      setEntries(list);
    }
    if (n.matchId) {
      const m = await db.getMatch(n.matchId);
      if (m) setPerson(await db.getPerson(m.personRef));
    }
    setBook(n);
    if (AppState.currentState === 'active') await markRead(n);
  }, [id]);

  const refresh = useCallback(async () => {
    await load();
    await syncNotebooks().catch(() => {});
    await load();
  }, [load]);

  // Look for new pages while the notebook is open. With a live connection this is only a backup, so every 2 minutes is enough.
  useEffect(() => {
    refresh();
    let tick = 0;
    const timer = setInterval(() => {
      if (isLive() && ++tick % 8) return;
      if (AppState.currentState === 'active') refresh();
    }, 15_000);
    const stop = onNews(() => {
      load();
    });
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [refresh, load]);

  const bottle = book?.kind === 'bottle';
  const first = person?.name.split(' ')[0] ?? 'them';
  const names = bottle ? bottleNames(book) : null;
  const them = names ? `the ${names.them}` : first;
  const base = useMemo(() => assemble(entries, them, !bottle), [entries, them, bottle]);
  const letter = useLetter(`notebook:${id}`, writing ? base : null);

  if (!book) return <View style={{ flex: 1, backgroundColor: colors.cream }} />;

  const pages = writing && letter.pages.length ? letter.pages : base;
  const newest = [...pages].reverse().find((p) => p.label);
  const startAt = writing ? pages[pages.length - 1]?.id : newest?.id;

  const send = async () => {
    setSending(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await sendEntry(book, additions(letter.pages), clientId.current);
      clientId.current = Crypto.randomUUID();
      await letter.finish();
      setWriting(false);
      // If they are here, stay: their answer appears on this screen.
      if (bottle && !book.peerHere) setTossed(true);
      else Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await load();
    } catch (e) {
      const text = e instanceof TooBigError ? e.message : e instanceof ApiError ? (MESSAGES[e.code] ?? e.message) : 'something went wrong';
      Alert.alert("it didn't go through", text);
    } finally {
      setSending(false);
    }
  };

  const goodbye = () =>
    Alert.alert('let this bottle go?', `you and ${them} won't be able to write in it any more.`, [
      { text: 'keep it', style: 'cancel' },
      { text: 'let it drift away', onPress: () => close(() => api.endNotebook(id)) },
      {
        text: 'something felt wrong (report)',
        style: 'destructive',
        onPress: () => askWhy(),
      },
    ]);

  const askWhy = () => {
    const report = (reason: string) => () =>
      close(() => reportBottle(id, reason), "thank you for telling us. you won't meet them in a bottle again.");
    Alert.alert('what was wrong?', 'the bottle drifts away, and qpid gets the key to read the pages in it. nobody else does.', [
      { text: 'mean, threatening or sexual', onPress: report('mean, threatening or sexual') },
      { text: 'something else', onPress: report('something else') },
      { text: 'go back', style: 'cancel' },
    ]);
  };

  const throwAgain = async () => {
    try {
      await takeBack(book);
      router.replace('/bottle/new');
    } catch (e) {
      Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');
    }
  };

  const close = async (call: () => Promise<void>, after?: string) => {
    try {
      await call();
      await db.putNotebook({ ...book, ended: true });
      if (after) Alert.alert('done', after);
      goBack();
    } catch (e) {
      Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');
    }
  };

  if (tossed) {
    return (
      <View style={{ flex: 1 }}>
        <BottleToss onDone={() => setTossed(false)} />
        <View style={styles.away} pointerEvents="none">
          <Hand size={36} style={{ textAlign: 'center' }}>back to {them}…</Hand>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bottle ? '#F3F4EC' : colors.cream }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={styles.top}>
          {writing ? (
            <>
              <Pressable onPress={() => letter.leave(() => setWriting(false))} hitSlop={12} disabled={sending}>
                <Body soft>cancel</Body>
              </Pressable>
              <ModeToggle mode={mode} onChange={setMode} />
            </>
          ) : (
            <>
              <Pressable onPress={goBack} hitSlop={12}>
                <Body soft>‹ back</Body>
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={styles.title} numberOfLines={1}>{bottle ? them : `you & ${first}`}</Text>
                {names && (
                  <View style={styles.here}>
                    {book.peerHere && <View style={styles.hereDot} />}
                    {book.peerHere && <Text style={styles.hereText}>here now ·</Text>}
                    <Text style={styles.me} numberOfLines={1}>you're the {names.me}</Text>
                  </View>
                )}
              </View>
              {bottle && !book.ended ? (
                <Pressable onPress={goodbye} hitSlop={14} accessibilityLabel="let this bottle go">
                  <Body soft>•••</Body>
                </Pressable>
              ) : person ? (
                <PersonMenu
                  person={person}
                  matchId={book.matchId}
                  after={(what) => (what === 'unmatch' ? router.replace(`/person/${person.ref}`) : refresh())}
                />
              ) : (
                <View style={{ width: 40 }} />
              )}
            </>
          )}
        </View>

        {pages.length > 0 ? (
          <Notebook
            pages={pages}
            setPages={letter.setPages}
            style={style}
            mode={writing && !sending ? mode : null}
            startAt={startAt}
            photos={!bottle || hasCrown()}
            placeholder={bottle ? 'write back to the sea…' : `write something for ${first}…`}
          />
        ) : (
          <View style={styles.empty}>
            <Text style={{ fontSize: 46 }}>📖</Text>
            <Hand size={30} style={{ textAlign: 'center' }}>a notebook for you & {first}</Hand>
            <Body soft style={{ textAlign: 'center' }}>
              you can both write, doodle and stick photos in it, whenever you like. only the two of you can open it.
            </Body>
          </View>
        )}

        <View style={styles.bottom}>
          {writing ? (
            <PillButton
              label={sending ? 'sending…' : bottle ? 'send the bottle back 🌊' : `add it for ${first} 💌`}
              onPress={send}
              disabled={letter.empty || sending}
            />
          ) : book.ended ? (
            <Body soft style={{ textAlign: 'center' }}>
              {bottle
                ? 'this bottle has drifted away. you can still read it.'
                : person?.blocked
                  ? `you blocked ${first}. you can still read your notebook.`
                  : 'this notebook is closed. you can still read it.'}
            </Body>
          ) : isMyTurn(book) ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {!bottle && person && <PillButton kind="soft" label="share your letters" onPress={() => setSharing(true)} style={{ flex: 1, paddingHorizontal: 10 }} />}
              <PillButton label={bottle ? '✎  write back' : '✎  add a page'} onPress={() => setWriting(true)} style={{ flex: 1, paddingHorizontal: 10 }} />
            </View>
          ) : (
            <View style={styles.waiting}>
              <Bob tilt={20}><BottleArt size={20} /></Bob>
              <Body soft>
                {book.peerHere
                  ? "they're here now. if they write back, it appears on this page"
                  : book.entryCount > 1 ? "it's floating back to them" : "it's out at sea, looking for its person"}
              </Body>
            </View>
          )}
          {bottle && !book.ended && book.thrown && book.entryCount === 1 && !book.peerHere && Date.now() - Date.parse(book.updatedAt) > PATIENCE && (
            <PillButton kind="ghost" label="no answer yet? throw it to someone else" onPress={throwAgain} style={{ paddingVertical: 8 }} />
          )}
          {bottle && !writing && !book.ended && book.entryCount === 1 && (
            <Text style={styles.tip}>nobody knows names here, so qpid made some up</Text>
          )}
          {writing && pages.some((p) => p.under) && mode === 'draw' && (
            <Text style={styles.tip}>you can doodle on the older pages too</Text>
          )}
        </View>
      </KeyboardAvoidingView>

      {sharing && person && (
        <ShareSheet
          person={person}
          onClose={() => setSharing(false)}
          onShare={async (ids) => {
            await shareLetters(book, ids);
            await load();
          }}
        />
      )}
    </SafeAreaView>
  );
}

/** Choose which of your letters to this person you want them to read. */
function ShareSheet({ person, onClose, onShare }: { person: Person; onClose: () => void; onShare: (ids: string[]) => Promise<void> }) {
  const first = person.name.split(' ')[0];
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => db.notesFor(person.ref).then(setNotes), [person.ref]);
  useEffect(() => {
    load();
  }, [load]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const share = async () => {
    setBusy(true);
    try {
      await onShare(picked);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onClose();
    } catch (e) {
      const text = e instanceof TooBigError ? e.message : e instanceof ApiError ? (MESSAGES[e.code] ?? e.message) : 'something went wrong';
      Alert.alert("some letters didn't go through", text);
      setPicked([]);
      load(); // the ones that did go through are marked now
    } finally {
      setBusy(false);
    }
  };

  const n = picked.length;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(58,46,42,0.28)' }]} onPress={busy ? undefined : onClose} accessibilityLabel="close" />
      <SafeAreaView edges={['bottom']} style={styles.sheet}>
        <Hand size={30}>share your letters</Hand>
        <Body soft style={{ marginBottom: 10 }}>the ones you pick go into the notebook, for {first} to keep. the others stay only yours.</Body>
        <FlatList
          data={notes ?? []}
          keyExtractor={(x) => x.id}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ gap: 10, paddingBottom: 12 }}
          ListEmptyComponent={notes ? <Body soft style={{ textAlign: 'center', paddingVertical: 20 }}>no letters to {first} in your diary yet.</Body> : undefined}
          renderItem={({ item }) => {
            const on = picked.includes(item.id);
            const words = item.pages.map((p) => p.body.trim()).filter(Boolean).join(' ');
            return (
              <Pressable onPress={() => toggle(item.id)} disabled={item.shared || busy} style={[styles.letter, on && styles.letterOn, item.shared && { opacity: 0.5 }]}>
                <View style={styles.mini}>
                  <PageView page={item.pages[0]} width={48} style={styleFor(item.style)} hello={`dear ${first},`} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.date}>
                    {new Date(item.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
                  </Text>
                  <Text style={styles.words} numberOfLines={2}>{words || 'a doodle'}</Text>
                </View>
                <Text style={{ fontSize: 20 }}>{item.shared ? '💌' : on ? '❤️' : '🤍'}</Text>
              </Pressable>
            );
          }}
        />
        <PillButton label={busy ? 'sharing…' : n === 0 ? 'pick a letter' : `share ${n} ${n === 1 ? 'letter' : 'letters'} with ${first}`} onPress={share} disabled={n === 0 || busy} />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { zIndex: 10, width: '100%', maxWidth: 620, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 22, paddingVertical: 10, minHeight: 56 },
  here: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: -2 },
  hereDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#5E9B6B' },
  hereText: { fontFamily: fonts.uiSemi, fontSize: 12.5, color: '#4C7F58' },
  me: { fontFamily: fonts.ui, fontSize: 12.5, color: '#75665E', flexShrink: 1 },
  title: { textAlign: 'center', fontFamily: fonts.handBold, fontSize: 26, color: colors.ink },
  bottom: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14, gap: 8, minHeight: 64, justifyContent: 'center' },
  waiting: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 },
  tip: { fontFamily: fonts.ui, fontSize: 12, color: colors.inkSoft, textAlign: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 34 },
  away: { position: 'absolute', top: '19%', left: 30, right: 30 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '78%', backgroundColor: colors.cream, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, padding: 22, borderColor: sea.sand },
  letter: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.paper, borderRadius: radius.m, padding: 12, borderWidth: 1.5, borderColor: 'transparent', ...shadow },
  letterOn: { borderColor: colors.rose },
  mini: { width: 48, height: 66, overflow: 'hidden', borderRadius: 4 },
  date: { fontFamily: fonts.ui, fontSize: 12, color: colors.inkSoft },
  words: { fontFamily: fonts.hand, fontSize: 20, lineHeight: 23, color: colors.ink },
});
