import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors } from '../theme';
import { HEART_PATH } from './Heart';

// A soft evening sea, in the same warm paper world as the rest of qpid.
export const sea = {
  skyTop: '#F9DDD9',
  skyLow: '#FDF0E3',
  far: '#CFE3E2',
  mid: '#A9CFD2',
  near: '#86B9C0',
  deep: '#5E98A3',
  sand: '#F6E7D2',
  glass: '#CDE7DC',
};

/** A corked bottle with a rolled letter inside. Drawn in a 60x110 box, standing up. */
export function BottleArt({ size = 60, letter = true, faded }: { size?: number; letter?: boolean; faded?: boolean }) {
  const body = 'M23,16 L23,33 Q23,40 16,46 Q10,51 10,60 L10,95 Q10,104 19,104 L41,104 Q50,104 50,95 L50,60 Q50,51 44,46 Q37,40 37,33 L37,16 Z';
  return (
    <Svg width={size} height={(size * 110) / 60} viewBox="0 0 60 110" opacity={faded ? 0.55 : 1}>
      <Rect x="23.5" y="4" width="13" height="16" rx="3" fill="#C99A6B" />
      <Path d="M25,9 H35 M25,13 H32" stroke="#B07A3B" strokeWidth={1} opacity={0.6} />
      <Path d={body} fill={sea.glass} fillOpacity={0.75} />
      {letter && (
        <G transform="rotate(8 30 74)">
          <Rect x="20" y="56" width="20" height="37" rx="3.5" fill={colors.paper} stroke="#E6D7C8" strokeWidth={1} />
          <Path d="M23.5,62 H36 M23.5,66 H34 M23.5,82 H36 M23.5,86 H32" stroke="#D3C2B7" strokeWidth={1.2} strokeLinecap="round" />
          <Rect x="19" y="70" width="22" height="7" fill={colors.rose} />
          <G transform="translate(18.6 62.2) scale(0.76)">
            <Path d={HEART_PATH} fill={colors.wax} />
          </G>
        </G>
      )}
      <Path d={body} fill="none" stroke="#8FBDB0" strokeWidth={1.6} strokeLinejoin="round" />
      <Rect x="21" y="18" width="18" height="4.5" rx="2.2" fill="#B5D9CC" stroke="#8FBDB0" strokeWidth={1} />
      <Path d="M15.5,62 Q15,56 19,52" stroke="#FFFFFF" strokeWidth={2.6} strokeLinecap="round" fill="none" opacity={0.9} />
      <Path d="M15.5,69 V72" stroke="#FFFFFF" strokeWidth={2.6} strokeLinecap="round" opacity={0.9} />
    </Svg>
  );
}

/** Anything that floats: it rises, sinks and tilts a little. */
export function Bob({ children, style, tilt = 0, delay = 0 }: { children: ReactNode; style?: StyleProp<ViewStyle>; tilt?: number; delay?: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 1900, easing: Easing.inOut(Easing.sin) }), -1, true));
    return () => cancelAnimation(t);
  }, [t, delay]);
  const move = useAnimatedStyle(() => ({
    transform: [{ translateY: t.value * 7 - 3.5 }, { rotate: `${tilt + t.value * 9 - 4.5}deg` }],
  }));
  return <Animated.View style={[style, move]}>{children}</Animated.View>;
}

const WAVE = 120; // length of one wave

function wavePath(width: number, height: number, lift: number): string {
  let d = `M0,${lift}`;
  for (let x = 0; x < width; x += WAVE) d += ` q${WAVE / 4},${-lift} ${WAVE / 2},0 t${WAVE / 2},0`;
  return `${d} V${height} H0 Z`;
}

function Wave({ width, height, lift, color, ms, back }: { width: number; height: number; lift: number; color: string; ms: number; back?: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => {
    // One wave length, then start over: the eye can't see the seam.
    t.value = withRepeat(withTiming(1, { duration: ms, easing: Easing.linear }), -1);
    return () => cancelAnimation(t);
  }, [t, ms]);
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: (back ? t.value - 1 : -t.value) * WAVE }] }));
  const w = Math.ceil(width / WAVE + 1) * WAVE;
  return (
    <Animated.View style={[{ position: 'absolute', bottom: 0, left: 0 }, move]} pointerEvents="none">
      <Svg width={w} height={height}>
        <Path d={wavePath(w, height, lift)} fill={color} />
      </Svg>
    </Animated.View>
  );
}

/** Sky, moon, stars and three rows of waves. `children` float between the waves. */
export function Sea({ height, level = 0.5, children, style }: {
  height: number;
  /** How high the water stands, from 0 to 1. */
  level?: number;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { width } = useWindowDimensions();
  const water = height * level;
  return (
    <View style={[{ height, overflow: 'hidden', backgroundColor: sea.skyLow }, style]}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={sea.skyTop} />
            <Stop offset="1" stopColor={sea.skyLow} />
          </LinearGradient>
        </Defs>
        <Rect width={width} height={height} fill="url(#sky)" />
        <Circle cx={width * 0.8} cy={height * 0.24} r={Math.min(34, height * 0.13)} fill="#FFF6E6" />
        <Circle cx={width * 0.8} cy={height * 0.24} r={Math.min(46, height * 0.18)} fill="#FFF6E6" opacity={0.4} />
        {[[0.12, 0.16], [0.3, 0.1], [0.46, 0.22], [0.62, 0.09], [0.22, 0.3], [0.92, 0.1]].map(([x, y], i) => (
          <G key={i} transform={`translate(${width * x} ${height * y}) scale(${i % 2 ? 0.8 : 1.15})`}>
            <Path d="M0,-5 Q0.8,-0.8 5,0 Q0.8,0.8 0,5 Q-0.8,0.8 -5,0 Q-0.8,-0.8 0,-5 Z" fill="#FFFFFF" />
          </G>
        ))}
      </Svg>
      <Wave width={width} height={water} lift={9} color={sea.far} ms={9000} back />
      <Wave width={width} height={water * 0.8} lift={11} color={sea.mid} ms={7000} />
      {children}
      <Wave width={width} height={water * 0.48} lift={10} color={sea.near} ms={5200} back />
    </View>
  );
}

/** The whole screen: a bottle flies in an arc, splashes and drifts away. */
export function BottleToss({ onDone }: { onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const fly = useSharedValue(0);
  const splash = useSharedValue(0);
  const drift = useSharedValue(0);
  useEffect(() => {
    fly.value = withDelay(350, withTiming(1, { duration: 1150, easing: Easing.linear }));
    splash.value = withDelay(1480, withTiming(1, { duration: 800, easing: Easing.out(Easing.quad) }));
    drift.value = withDelay(1500, withSequence(withTiming(0.08, { duration: 500 }), withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.quad) })));
    const t = setTimeout(onDone, 4700);
    return () => clearTimeout(t);
    // Runs once: the toss must not start over when the parent draws again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const surface = height * 0.6;
  const bottle = useAnimatedStyle(() => {
    const f = fly.value;
    const x = width * (0.16 + 0.32 * f) + drift.value * width * 0.42;
    const y = height * 0.78 * (1 - f) + surface * f - Math.sin(f * Math.PI) * height * 0.42;
    const bob = f === 1 ? Math.sin(drift.value * 22) * 5 + 12 : 0;
    return {
      transform: [
        { translateX: x - 35 },
        { translateY: y - 64 + bob },
        { rotate: `${-30 + f * 385 + (f === 1 ? Math.sin(drift.value * 18) * 7 : 0)}deg` },
        { scale: 1.1 - drift.value * 0.6 },
      ],
      opacity: drift.value < 0.8 ? 1 : (1 - drift.value) * 5,
    };
  });
  const ring = useAnimatedStyle(() => ({
    opacity: splash.value === 0 ? 0 : 1 - splash.value,
    transform: [{ scaleX: 0.3 + splash.value * 1.5 }, { scaleY: (0.3 + splash.value * 1.5) * 0.34 }],
  }));

  return (
    <View style={StyleSheet.absoluteFill}>
      <Sea height={height} level={0.46}>
        <Animated.View style={[styles.ring, { left: width * 0.48 - 60, top: surface - 46 }, ring]} />
        <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, bottle]}>
          <BottleArt size={70} />
        </Animated.View>
      </Sea>
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { position: 'absolute', width: 120, height: 120, borderRadius: 60, borderWidth: 7, borderColor: '#FFFFFF' },
});
