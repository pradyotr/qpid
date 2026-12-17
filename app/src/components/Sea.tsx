import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { usePane } from '../lib/pane';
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

// A blob of wax, a little uneven at the edge, centred on (30, 73.5).
const SEAL_PATH = (() => {
  const r = [6.6, 6.1, 6.8, 6.3, 6.7, 6.0, 6.6, 6.2, 6.9, 6.2];
  const pt = (i: number) => {
    const a = (i / r.length) * Math.PI * 2;
    return [30 + Math.cos(a) * r[Math.floor(i) % r.length], 73.5 + Math.sin(a) * r[Math.floor(i) % r.length]];
  };
  let d = `M${pt(0).join(',')}`;
  for (let i = 1; i <= r.length; i++) {
    const [x, y] = pt(i);
    const [px, py] = pt(i - 0.5);
    d += ` Q${px.toFixed(2)},${py.toFixed(2)} ${x.toFixed(2)},${y.toFixed(2)}`;
  }
  return `${d} Z`;
})();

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
          {/* A plain wax seal, not a heart: a bottle goes to a stranger. */}
          <Path d={SEAL_PATH} fill={colors.wax} />
          <Circle cx="30" cy="73.5" r="4.3" fill="none" stroke="#A8323B" strokeWidth={1.1} />
          <Path d="M27.6,72.4 Q28.6,71 30.4,71.2" stroke="#E2707A" strokeWidth={1} strokeLinecap="round" fill="none" />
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
export function Sea({ height, level = 0.5, children, style, shore, moonY, middle = 0.8, front = 0.48 }: {
  height: number;
  /** Where the moon's centre stands, from the top. */
  moonY?: number;
  /** How high the middle row of waves reaches, as a part of the water. */
  middle?: number;
  /** How high the nearest row of waves reaches, as a part of the water. */
  front?: number;
  /** Draws a sandy beach along the bottom, where the sea meets the page. */
  shore?: boolean;
  /** How high the water stands, from 0 to 1. */
  level?: number;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { width } = usePane();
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
        <Circle cx={width * 0.8} cy={moonY ?? height * 0.24} r={Math.min(34, height * 0.13)} fill="#FFF6E6" />
        <Circle cx={width * 0.8} cy={moonY ?? height * 0.24} r={Math.min(46, height * 0.18)} fill="#FFF6E6" opacity={0.4} />
        {[[0.12, 0.16], [0.3, 0.1], [0.46, 0.22], [0.62, 0.09], [0.22, 0.3], [0.92, 0.1]].filter(([x, y]) => !shore || (height * y < height - water - 55 && !(x < 0.5 && y > 0.15))).map(([x, y], i) => (
          <G key={i} transform={`translate(${width * x} ${height * y}) scale(${i % 2 ? 0.8 : 1.15})`}>
            <Path d="M0,-5 Q0.8,-0.8 5,0 Q0.8,0.8 0,5 Q-0.8,0.8 -5,0 Q-0.8,-0.8 0,-5 Z" fill="#FFFFFF" />
          </G>
        ))}
        {shore && <FarShore width={width} horizon={height - water} />}
      </Svg>
      <Wave width={width} height={water} lift={9} color={sea.far} ms={9000} back />
      <Wave width={width} height={water * middle} lift={11} color={sea.mid} ms={7000} />
      {children}
      <Wave width={width} height={water * front} lift={10} color={sea.near} ms={5200} back />
      {shore && <Beach width={width} height={Math.min(110, height * 0.2)} />}
    </View>
  );
}

/** The beach on the other side of the sea: a small island of sand on the left, with a coconut palm. */
function FarShore({ width: w, horizon: y }: { width: number; horizon: number }) {
  const land = `M0,${y - 44} C${w * 0.14},${y - 48} ${w * 0.28},${y - 34} ${w * 0.38},${y - 20} S${w * 0.48},${y + 2} ${w * 0.6},${y + 16} V${y + 20} H0 Z`;
  return (
    <G>
      <Path d={land} fill="#EFD9BB" />
      <Palm x={w * 0.34} y={y - 26} />
    </G>
  );
}

/** A small, leafy coconut palm, its trunk leaning a little. (x, y) is where it stands in the sand. */
function Palm({ x, y }: { x: number; y: number }) {
  const [tx, ty] = [9, -44]; // the crown, relative to the foot of the trunk
  const leaf = (dx: number, dy: number, bend: number) => {
    const mx = tx + dx / 2, my = ty + dy / 2 - bend;
    // Out along one curve, back along a lower one, so each leaf droops.
    return `M${tx},${ty} Q${mx},${my} ${tx + dx},${ty + dy} Q${mx - dy * 0.12},${my + bend * 0.5 + 10} ${tx},${ty} Z`;
  };
  // Back leaves are darker, front ones lighter: that gives the crown some depth.
  const leaves: [number, number, number, string][] = [
    [-26, 16, 11, '#6E9F7E'], [27, 17, 11, '#6E9F7E'], [-8, 20, 6, '#6E9F7E'],
    [-27, 3, 10, '#7FAF8E'], [28, 4, 10, '#7FAF8E'], [12, 19, 7, '#7FAF8E'],
    [-21, -9, 8, '#8FBE9C'], [22, -8, 8, '#8FBE9C'],
    [-9, -16, 6, '#A3CDAF'], [10, -16, 6, '#A3CDAF'], [1, -19, 4, '#B2D6BC'],
  ];
  return (
    <G transform={`translate(${x} ${y})`}>
      <Path d={`M0,0 Q2,-24 ${tx},${ty}`} fill="none" stroke="#B88D63" strokeWidth={4} strokeLinecap="round" />
      {[0.3, 0.55, 0.8].map((t) => (
        <Path key={t} d={`M${tx * t * t - 2.5},${ty * t} h5`} stroke="#9C7350" strokeWidth={1} strokeLinecap="round" />
      ))}
      {leaves.map(([dx, dy, bend, fill], i) => <Path key={i} d={leaf(dx, dy, bend)} fill={fill} />)}
      <Circle cx={tx - 2.5} cy={ty + 3.5} r={2.4} fill="#8A6444" />
      <Circle cx={tx + 2.5} cy={ty + 4} r={2.4} fill="#9C7350" />
      <Circle cx={tx} cy={ty + 6} r={2.2} fill="#7A5638" />
    </G>
  );
}

/** Wet sand where the waves run up, with a line of foam. It ends in the page's own sand colour. */
function Beach({ width, height }: { width: number; height: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 3200, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(t);
  }, [t]);
  // The foam slides up the sand and back, like a wave washing in.
  const wash = useAnimatedStyle(() => ({ transform: [{ translateY: -t.value * 7 }] }));
  const foam = useAnimatedStyle(() => ({ opacity: 0.5 + t.value * 0.45 }));
  const w = width, h = height;
  const edge = `M0,${h * 0.62} C${w * 0.3},${h * 0.2} ${w * 0.62},${h * 0.5} ${w},${h * 0.12}`;
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: h }} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, wash]}>
        <Svg width={w} height={h + 8} style={StyleSheet.absoluteFill}>
          <Path d={`${edge} V${h + 8} H0 Z`} fill="#EBD5B8" />
        </Svg>
        <Animated.View style={[StyleSheet.absoluteFill, foam]}>
          <Svg width={w} height={h + 8}>
            <Path d={edge} fill="none" stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" />
          </Svg>
        </Animated.View>
      </Animated.View>
      <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
        <Path
          d={`M0,${h * 0.74} C${w * 0.3},${h * 0.34} ${w * 0.62},${h * 0.62} ${w},${h * 0.26} V${h} H0 Z`}
          fill={sea.sand}
        />
        {[[0.18, 0.86], [0.34, 0.72], [0.55, 0.8], [0.71, 0.6], [0.86, 0.7], [0.44, 0.92]].map(([x, y], i) => (
          <Circle key={i} cx={w * x} cy={h * y} r={i % 2 ? 1.6 : 2.2} fill="#D9BF9C" />
        ))}
      </Svg>
    </View>
  );
}

/** Words under water: they sway a little. */
export function Sway({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 3400, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(t);
  }, [t]);
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: t.value * 4 - 2 }] }));
  return <Animated.View style={[style, move]}>{children}</Animated.View>;
}

/** Bubbles that rise in the water. `top` is where the water begins, `water` how deep it is. */
export function Bubbles({ top, water }: { top: number; water: number }) {
  return (
    <>
      {BUBBLES.map(([x, y, r, delay], i) => (
        <Bubble key={i} left={`${x * 100}%`} top={top + water * y} size={r} delay={delay} />
      ))}
    </>
  );
}

// [left, top as a part of the water, size, delay in ms]
const BUBBLES: [number, number, number, number][] = [[0.12, 0.8, 9, 0], [0.86, 0.7, 6, 1400], [0.09, 0.55, 5, 2600], [0.92, 0.9, 8, 3300], [0.8, 0.45, 4, 700]];

function Bubble({ left, top, size, delay }: { left: `${number}%`; top: number; size: number; delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 5000, easing: Easing.linear }), -1));
    return () => cancelAnimation(t);
  }, [t, delay]);
  const rise = useAnimatedStyle(() => ({
    opacity: t.value < 0.15 ? (t.value / 0.15) * 0.8 : 0.8 * (1 - (t.value - 0.15) / 0.85),
    transform: [{ translateY: -t.value * 150 }],
  }));
  return <Animated.View pointerEvents="none" style={[styles.bubble, { left, top, width: size, height: size, borderRadius: size / 2 }, rise]} />;
}

/** The whole screen: a bottle flies in an arc, splashes and drifts away. */
export function BottleToss({ onDone }: { onDone: () => void }) {
  const { width, height } = usePane();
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
  bubble: { position: 'absolute', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)' },
  ring: { position: 'absolute', width: 120, height: 120, borderRadius: 60, borderWidth: 7, borderColor: '#FFFFFF' },
});
