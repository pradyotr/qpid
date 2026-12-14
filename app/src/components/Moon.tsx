import { Canvas, Circle, Group, Skia } from '@shopify/react-native-skia';
import { colors } from '../theme';

/**
 * A tiny moon that wanes as a wish's window runs out.
 * life = 1 is a fresh wish (full moon). life = 0 is expired (new moon).
 */
export function Moon({ life, size = 22 }: { life: number; size?: number }) {
  const r = size / 2;
  const clip = Skia.Path.Circle(r, r, r);
  // A shadow disc slides off the moon as life grows.
  const shadowX = r + life * size;
  return (
    <Canvas style={{ width: size, height: size }}>
      <Group clip={clip}>
        <Circle cx={r} cy={r} r={r} color={colors.moon} />
        <Circle cx={shadowX} cy={r} r={r} color="#E9DFD3" />
      </Group>
    </Canvas>
  );
}
