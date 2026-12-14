import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { colors, fonts, radius, shadow } from '../theme';
import { HeartIcon } from './Heart';

export function PillButton({ label, onPress, kind = 'primary', disabled, style }: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'soft' | 'ghost' | 'danger';
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const bg = { primary: colors.ink, soft: colors.blush, ghost: 'transparent', danger: 'transparent' }[kind];
  const fg = { primary: colors.paper, soft: colors.ink, ghost: colors.inkSoft, danger: colors.wax }[kind];
  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        kind === 'primary' && shadow,
        style,
      ]}
    >
      <Text style={[styles.pillText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Hand({ children, size = 30, style }: { children: ReactNode; size?: number; style?: TextStyle }) {
  // Caveat leans right, so its last letter overhangs the text box and gets clipped.
  // A little right padding, scaled with the size, gives the overhang room.
  return (
    <Text style={[{ fontFamily: fonts.handBold, fontSize: size, color: colors.ink, paddingRight: Math.ceil(size * 0.14) }, style]}>
      {children}
    </Text>
  );
}

export function Body({ children, style, soft }: { children: ReactNode; style?: TextStyle; soft?: boolean }) {
  return <Text style={[styles.body, soft && { color: colors.inkSoft }, style]}>{children}</Text>;
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** Three little hearts: how many wishes are in fate's hands. */
export function WishHearts({ used, cap }: { used: number; cap: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {Array.from({ length: cap }, (_, i) => (
        <HeartIcon key={i} size={17} color={i < used ? colors.wax : colors.line} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { paddingVertical: 15, paddingHorizontal: 26, borderRadius: radius.pill, alignItems: 'center' },
  pillText: { fontFamily: fonts.uiBold, fontSize: 16, letterSpacing: 0.2 },
  body: { fontFamily: fonts.ui, fontSize: 15.5, color: colors.ink, lineHeight: 22 },
  card: { backgroundColor: colors.paper, borderRadius: radius.m, padding: 18, ...shadow },
});
