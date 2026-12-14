import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as db from '../../lib/db';
import type { Note, Person, Stroke } from '../../lib/types';
import { INKS, styleFor } from '../../notes/styles';
import { InkRow, LetterSheet, ModeToggle } from '../../components/LetterSheet';
import { Body, PillButton } from '../../components/ui';
import { colors, fonts } from '../../theme';

/** Read a letter you sealed. You can also edit it: it's your diary. The wish is unchanged. */
export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [note, setNote] = useState<Note | null>(null);
  const [person, setPerson] = useState<Person | null>(null);

  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState<'type' | 'draw'>('type');
  const [body, setBody] = useState('');
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [ink, setInk] = useState(INKS[0]);

  useEffect(() => {
    (async () => {
      const n = await db.getNote(id);
      setNote(n);
      if (n) {
        setBody(n.body);
        setStrokes(n.strokes);
        setPerson(await db.getPerson(n.personRef));
      }
    })();
  }, [id]);

  if (!note || !person) return <View style={{ flex: 1, backgroundColor: colors.cream }} />;
  const style = styleFor(note.style);

  const date = new Date(note.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const changed = body.trim() !== note.body || strokes !== note.strokes;
  const empty = body.trim() === '' && strokes.length === 0;

  const cancel = () => {
    setBody(note.body);
    setStrokes(note.strokes);
    setMode('type');
    setEditing(false);
  };

  const save = async () => {
    await db.updateNote(note.id, body.trim(), strokes);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setNote({ ...note, body: body.trim(), strokes });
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
              <Pressable onPress={() => router.back()} hitSlop={12}>
                <Body soft>‹ back</Body>
              </Pressable>
              <Pressable onPress={() => setEditing(true)} hitSlop={12} style={styles.editBtn}>
                <Text style={styles.editText}>✎ edit</Text>
              </Pressable>
            </>
          )}
        </View>

        <View style={{ flex: 1, paddingHorizontal: 16 }}>
          <LetterSheet
            style={style}
            toName={person.name}
            body={body}
            onChangeBody={setBody}
            strokes={strokes}
            onAddStroke={(s) => setStrokes((prev) => [...prev, s])}
            mode={editing ? mode : 'read'}
            ink={ink}
          />
        </View>

        <View style={styles.bottom}>
          {editing ? (
            <>
              {mode === 'draw' && (
                <InkRow ink={ink} onInk={setInk} canUndo={strokes.length > 0} onUndo={() => setStrokes((s) => s.slice(0, -1))} />
              )}
              <PillButton label="save changes" onPress={save} disabled={!changed || empty} />
            </>
          ) : (
            <Body soft style={{ textAlign: 'center', fontSize: 13 }}>
              written {date}
              {note.wished ? "  ·  ✨ carried your wish to fate" : '  ·  kept in your diary'}
            </Body>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingVertical: 10 },
  editBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.blush },
  editText: { fontFamily: fonts.uiBold, fontSize: 14, color: colors.ink },
  bottom: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, gap: 12, minHeight: 56, justifyContent: 'center' },
});
