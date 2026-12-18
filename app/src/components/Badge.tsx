// The badges next to a profile, for the apps. Badge.web.tsx draws the same shapes in the browser, where the
// crown also shines. Keep the two alike.
import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

export type BadgeKind = 'crown' | 'captain';

const LABEL: Record<BadgeKind, string> = { crown: 'golden crown', captain: "captain's hat" };

/** The badges in a row, after a name. Unknown ones are left out, so that an older app keeps working. */
export function Badges({ list, size = 18 }: { list?: string[] | null; size?: number }) {
  const known = (list ?? []).filter((b): b is BadgeKind => b === 'crown' || b === 'captain');
  if (!known.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginLeft: 4 }}>
      {known.map((b) => (
        <Badge key={b} kind={b} size={size} />
      ))}
    </View>
  );
}

export function Badge({ kind, size = 18 }: { kind: BadgeKind; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityLabel={LABEL[kind]}>
      <Defs>
        <LinearGradient id="g" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#ffe9a3" />
          <Stop offset=".35" stopColor="#e8b830" />
          <Stop offset=".7" stopColor="#c8921a" />
          <Stop offset="1" stopColor="#a06a08" />
        </LinearGradient>
        <LinearGradient id="r" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#fff0b0" />
          <Stop offset=".45" stopColor="#d9a520" />
          <Stop offset=".7" stopColor="#f6d468" />
          <Stop offset="1" stopColor="#9a6506" />
        </LinearGradient>
        <RadialGradient id="n" cx=".35" cy=".3" r=".8">
          <Stop offset="0" stopColor="#2c4a7a" />
          <Stop offset="1" stopColor="#0b1a33" />
        </RadialGradient>
        <LinearGradient id="k" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#4a4a4a" />
          <Stop offset="1" stopColor="#050505" />
        </LinearGradient>
      </Defs>
      {kind === 'crown' ? (
        <G fill="none" stroke="url(#g)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M5.2 15.6 C5 12 5.3 9 5.6 5.6 C7 8.6 8.2 11.2 9.4 13.2 C10.2 10.2 11.2 7 12.2 3.8 C13 7.2 13.8 10.2 14.7 13 C16 10.6 17.2 8.2 18.6 5.8 C18.9 9.2 19 12.4 18.8 15.6" />
          <Path d="M3.6 19.4 C8 19 15 18.8 20.4 19.3 C20.6 18.6 20.6 17.9 20.3 17.2" />
          <Circle cx="3.5" cy="16.5" r=".95" fill="url(#g)" stroke="none" />
        </G>
      ) : (
        <>
          <Circle cx="12" cy="12" r="11.2" fill="url(#n)" />
          <Circle cx="12" cy="12" r="11.2" fill="none" stroke="url(#r)" strokeWidth={1.4} />
          <G transform="translate(12 12.4) rotate(-16) scale(.84) translate(-12 -12)">
            <Path d="M2.4 8.6 C3 11 4.6 12.4 5.8 12.8 H18.2 C19.4 12.4 21 11 21.6 8.6 Z" fill="#d6d6d6" />
            <Ellipse cx="12" cy="8.2" rx="9.8" ry="3.7" fill="#f4f4f4" />
            <Path d="M5.6 12.4 H18.4 V15.6 H5.6 Z" fill="url(#k)" />
            <Path d="M5.8 13.5 Q12 14.6 18.2 13.5" fill="none" stroke="url(#g)" strokeWidth={1.1} strokeLinecap="round" />
            <Path d="M4.8 15.3 Q12 17.3 19.2 15.3 Q18 19.9 12 20 Q6 19.9 4.8 15.3 Z" fill="url(#k)" />
            <Circle cx="12" cy="11" r="2.1" fill="url(#g)" />
            <G stroke="#2a1d00" strokeWidth={0.5} fill="none" strokeLinecap="round">
              <Path d="M12 9.8 V12.2" />
              <Path d="M11.2 10.3 H12.8" />
              <Path d="M11 11.4 C11.2 12 11.6 12.25 12 12.25 C12.4 12.25 12.8 12 13 11.4" />
            </G>
          </G>
        </>
      )}
    </Svg>
  );
}
