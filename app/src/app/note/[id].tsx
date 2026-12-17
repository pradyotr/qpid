import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as db from '../../lib/db';
import type { Note, Person } from '../../lib/types';
import { cleanPages, type SheetPage } from '../../notes/pages';
import { confirmDelete } from '../../notes/deleteLetter';
import { styleFor } from '../../notes/styles';
import { ModeToggle, Notebook, type EditMode } from '../../components/Notebook';
import { Body, PillButton } from '../../components/ui';
import { colors, fonts } from '../../theme';

const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** Read a letter you sealed. You can also edit it: it's your diary. The wish is unchanged. */
export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [note, setNote] = useState<Note | null>(null);
  const [person, setPerson] = useState<Person | null>(null);

  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState<EditMode>('type');
  const [pages, setPages] = useState<SheetPage[]>([]);

  useEffect(() => {
    (async () => {
      const n = await db.getNote(id);
      setNote(n);
      if (n) {
        setPages(n.pages);
        setPerson(await db.getPerson(n.personRef));
      }
    })();
  }, [id]);

  if (!note || !person) return <View style={{ flex: 1, backgroundColor: colors.cream }} />;
  const style = styleFor(note.style);

  const date = new Date(note.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const changed = pages !== note.pages;
  const empty = cleanPages(pages).length === 0;

  const cancel = () => {
    const stop = () => {
      setPages(note.pages);
      setMode('type');
      setEditing(false);
    };
    if (!changed) stop();
    else
      Alert.alert('leave it as it was?', 'your changes to this letter will be gone.', [
        { text: 'keep editing', style: 'cancel' },
        { text: 'undo my changes', style: 'destructive', onPress: stop },
      ]);
  };

  const save = async () => {
    const clean = cleanPages(pages);
    await db.updateNote(note.id, clean);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setNote({ ...note, pages: clean });
    setPages(clean);
    setMode('type');
    setEditing(false);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.cream }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={styles.top}>
          {editing ? (
            <>
              <Pressable onPress={cancel} hitSlop={12}>
                <Body soft>cancel</Body>
              </Pressable>
              <ModeToggle mode={mode} onChange={setMode} />
            </>
          ) : (
            <>
              <Pressable onPress={goBack} hitSlop={12}>
                <Body soft>‹ back</Body>
              </Pressable>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
                <Pressable onPress={() => confirmDelete(note, goBack)} hitSlop={12}>
                  <Body style={{ color: colors.wax }}>delete</Body>
                </Pressable>
                <Pressable onPress={() => setEditing(true)} hitSlop={12} style={styles.editBtn}>
                  <Text style={styles.editText}>✎ edit</Text>
                </Pressable>
              </View>
            </>
          )}
        </View>

        <Notebook
          pages={pages}
          setPages={setPages}
          style={style}
          hello={`dear ${person.name.split(' ')[0]},`}
          mode={editing ? mode : null}
        />

        <View style={styles.bottom}>
          {editing ? (
            <PillButton label="save changes" onPress={save} disabled={!changed || empty} />
          ) : (
            <Body soft style={{ textAlign: 'center', fontSize: 13 }}>
              written {date}
              {note.shared ? '  ·  💌 in your shared notebook' : note.wished ? "  ·  ✨ carried your wish to fate" : '  ·  kept in your diary'}
            </Body>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { width: '100%', maxWidth: 620, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingVertical: 10 },
  editBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.blush },
  editText: { fontFamily: fonts.uiBold, fontSize: 14, color: colors.ink },
  bottom: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, gap: 12, minHeight: 56, justifyContent: 'center' },
});
