import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import type { NoteStyle } from '../notes/styles';
import { radius, shadow } from '../theme';

/** A sheet of letter paper, with ruled lines and a soft pink margin. */
export function Paper({ style, children, containerStyle, compact }: {
  style: NoteStyle;
  children?: ReactNode;
  containerStyle?: ViewStyle;
  compact?: boolean;
}) {
  const [h, setH] = useState(0);
  const gap = compact ? style.ruleGap * 0.6 : style.ruleGap;
  const lines = style.ruleColor && h > 0 ? Math.floor((h - gap) / gap) : 0;

  return (
    <View
      style={[styles.sheet, { backgroundColor: style.paper }, containerStyle]}
      onLayout={(e: LayoutChangeEvent) => setH(e.nativeEvent.layout.height)}
    >
      {Array.from({ length: lines }, (_, i) => (
        <View key={i} style={[styles.rule, { top: gap * (i + 1) + (compact ? 6 : 18), backgroundColor: style.ruleColor! }]} />
      ))}
      {style.marginColor && <View style={[styles.margin, { left: compact ? 16 : 30, backgroundColor: style.marginColor }]} />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { borderRadius: radius.m, overflow: 'hidden', ...shadow },
  rule: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth * 2 },
  margin: { position: 'absolute', top: 0, bottom: 0, width: 1.5, opacity: 0.8 },
});
