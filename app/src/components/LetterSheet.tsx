import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Stroke } from '../lib/types';
import { INKS, type NoteStyle } from '../notes/styles';
import { colors, fonts, radius } from '../theme';
import { DoodleLayer } from './DoodleLayer';
import { Paper } from './Paper';
import { StrokesLayer } from './StrokesLayer';
import { Body } from './ui';

export type SheetMode = 'type' | 'draw' | 'read';

/**
 * A full letter: "dear …", the words and the doodles, on one sheet of paper.
 * The same component writes, reads and edits a letter, so a letter looks
 * the same in every place. Doodles are stored relative to the sheet's width.
 */
export function LetterSheet({ style, toName, body, onChangeBody, strokes, onAddStroke, mode, ink, children }: {
  style: NoteStyle;
  toName: string;
  body: string;
  onChangeBody?: (s: string) => void;
  strokes: Stroke[];
  onAddStroke?: (s: Stroke) => void;
  mode: SheetMode;
  ink?: string;
  children?: ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const textStyle = { fontFamily: style.font, fontSize: style.fontSize, lineHeight: style.ruleGap, color: style.ink };

  return (
    <Paper style={style} containerStyle={{ flex: 1 }}>
      <View style={{ flex: 1 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <Text style={[styles.to, { fontFamily: style.font }]}>dear {toName.split(' ')[0]},</Text>
        {mode === 'read' ? (
          <Text style={[styles.body, textStyle]}>{body}</Text>
        ) : (
          <TextInput
            value={body}
            onChangeText={onChangeBody}
            multiline
            editable={mode === 'type'}
            placeholder="say the thing you never got to say…"
            placeholderTextColor="#C9BCB0"
            style={[styles.body, textStyle]}
            textAlignVertical="top"
          />
        )}
        {mode === 'read' ? (
          strokes.length > 0 && width > 0 && <StrokesLayer strokes={strokes} width={width} style={style} />
        ) : (
          <DoodleLayer
            strokes={strokes}
            onAddStroke={(s) => onAddStroke?.(s)}
            width={width}
            style={style}
            color={ink ?? style.ink}
            enabled={mode === 'draw'}
          />
        )}
      </View>
      {children}
    </Paper>
  );
}

/** The "write / doodle" switch. */
export function ModeToggle({ mode, onChange }: { mode: 'type' | 'draw'; onChange: (m: 'type' | 'draw') => void }) {
  return (
    <View style={styles.modes}>
      {(['type', 'draw'] as const).map((m) => (
        <Pressable key={m} onPress={() => onChange(m)} style={[styles.mode, mode === m && styles.modeOn]}>
          <Text style={[styles.modeText, mode === m && { color: colors.ink }]}>{m === 'type' ? '⌨︎ write' : '✎ doodle'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Ink colours and undo, shown while doodling. */
export function InkRow({ ink, onInk, canUndo, onUndo }: { ink: string; onInk: (c: string) => void; canUndo: boolean; onUndo: () => void }) {
  return (
    <View style={styles.inkRow}>
      {INKS.map((c) => (
        <Pressable key={c} onPress={() => onInk(c)} style={[styles.inkDot, { backgroundColor: c }, ink === c && styles.inkOn]} />
      ))}
      <Pressable onPress={onUndo} disabled={!canUndo} hitSlop={8}>
        <Body soft style={{ opacity: canUndo ? 1 : 0.4 }}>↶ undo</Body>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  to: { fontSize: 30, color: colors.ink, paddingLeft: 44, paddingTop: 14 },
  body: { flex: 1, paddingLeft: 44, paddingRight: 18, paddingTop: 4 },
  modes: { flexDirection: 'row', backgroundColor: colors.paper, borderRadius: radius.pill, padding: 3, borderWidth: 1, borderColor: colors.line },
  mode: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill },
  modeOn: { backgroundColor: colors.blush },
  modeText: { fontFamily: fonts.uiSemi, fontSize: 13.5, color: colors.inkSoft },
  inkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'center' },
  inkDot: { width: 24, height: 24, borderRadius: 12 },
  inkOn: { borderWidth: 3, borderColor: colors.paper, transform: [{ scale: 1.2 }] },
});
