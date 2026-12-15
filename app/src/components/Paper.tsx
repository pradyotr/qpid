import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import type { NoteStyle } from '../notes/styles';
import { radius, shadow } from '../theme';

/** A sheet of letter paper, with ruled lines and a soft pink margin. `scale` is 1 for a full-size page. */
export function Paper({ style, children, containerStyle, scale = 1, tint }: {
  style: NoteStyle;
  children?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  scale?: number;
  tint?: string;
}) {
  const [h, setH] = useState(0);
  const gap = style.ruleGap * scale;
  const lines = style.ruleColor && h > 0 ? Math.floor((h - gap) / gap) : 0;

  return (
    <View
      style={[styles.sheet, { backgroundColor: tint ?? style.paper, borderRadius: radius.m * scale }, containerStyle]}
      onLayout={(e: LayoutChangeEvent) => setH(e.nativeEvent.layout.height)}
    >
      {Array.from({ length: lines }, (_, i) => (
        <View key={i} style={[styles.rule, { top: gap * (i + 1) + 18 * scale, backgroundColor: style.ruleColor!, opacity: scale < 0.5 ? 0.45 : 1 }]} />
      ))}
      {style.marginColor && <View style={[styles.margin, { left: 30 * scale, backgroundColor: style.marginColor }]} />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { overflow: 'hidden', ...shadow },
  rule: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth * 2 },
  margin: { position: 'absolute', top: 0, bottom: 0, width: 1.5, opacity: 0.8 },
});
