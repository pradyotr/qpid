import { useEffect } from 'react';
import Svg, { G, Path } from 'react-native-svg';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { colors } from '../theme';

// A heart in a 30x30 box, point down, centered on (15, 15).
export const HEART_PATH =
  'M15,12.4 C15,9.3 9,8.8 9,13.3 C9,16.7 12.6,18.8 15,21.6 C17.4,18.8 21,16.7 21,13.3 C21,8.8 15,9.3 15,12.4 Z';

export function HeartIcon({ size = 22, color = colors.wax }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="6 6 18 18">
      <Path d={HEART_PATH} fill={color} />
    </Svg>
  );
}

/** Two hearts for a match. Drawn, not an emoji: an emoji is a small picture, and gets blurry when it grows. */
export function MatchHearts({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      {/* The paper edge keeps them clear of the envelopes behind. */}
      <G transform="translate(39 59) rotate(-14) scale(4.5) translate(-15 -14.9)">
        <Path d={HEART_PATH} fill={colors.wax} stroke="#FFF8EF" strokeWidth={1.5} strokeLinejoin="round" />
        <Path d={HEART_PATH} fill={colors.wax} />
        <Path d="M10.4,13.6 C10.4,11.9 11.4,11.2 12.4,11.2" fill="none" stroke="#F2A7AC" strokeWidth={0.8} strokeLinecap="round" />
      </G>
      <G transform="translate(72 30) rotate(16) scale(2.9) translate(-15 -14.9)">
        <Path d={HEART_PATH} fill={colors.rose} stroke="#FFF8EF" strokeWidth={2} strokeLinejoin="round" />
        <Path d={HEART_PATH} fill={colors.rose} />
        <Path d="M10.4,13.6 C10.4,11.9 11.4,11.2 12.4,11.2" fill="none" stroke="#FBDCE0" strokeWidth={0.9} strokeLinecap="round" />
      </G>
    </Svg>
  );
}

/** A soft "lub-dub" pulse, repeated with a rest in between, like a calm heartbeat. */
export function useHeartbeat(active: boolean) {
  const scale = useSharedValue(1);
  useEffect(() => {
    if (!active) {
      cancelAnimation(scale);
      scale.value = 1;
      return;
    }
    const ease = Easing.out(Easing.quad);
    scale.value = withRepeat(
      withSequence(
        withTiming(1.16, { duration: 130, easing: ease }),
        withTiming(1, { duration: 140, easing: ease }),
        withTiming(1.1, { duration: 120, easing: ease }),
        withTiming(1, { duration: 650, easing: ease }),
      ),
      -1,
    );
    return () => cancelAnimation(scale);
  }, [active, scale]);
  return useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
}

/** A heart that beats. Used wherever a wish is alive. */
export function BeatingHeart({ size = 22, color = colors.wax }: { size?: number; color?: string }) {
  const style = useHeartbeat(true);
  return (
    <Animated.View style={style}>
      <HeartIcon size={size} color={color} />
    </Animated.View>
  );
}
