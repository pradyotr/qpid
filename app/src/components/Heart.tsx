import { useEffect } from 'react';
import Svg, { Path } from 'react-native-svg';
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
