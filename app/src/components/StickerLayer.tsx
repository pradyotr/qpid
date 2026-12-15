import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useRotationGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import type { Sticker } from '../lib/types';
import { colors, shadow } from '../theme';

const MIN_W = 0.1;
const MAX_W = 1.4;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const place = (s: Sticker, width: number) => ({
  position: 'absolute' as const,
  width: s.w * width,
  height: s.w * s.ratio * width,
  left: (s.x - s.w / 2) * width,
  top: (s.y - (s.w * s.ratio) / 2) * width,
  transform: [{ rotate: `${s.rot}rad` }],
});

/** The photos on a page. `selected` is the one being moved; `onPick` makes them tappable. */
export function StickerLayer({ stickers, width, selected, onPick, onChange, onRemove }: {
  stickers: Sticker[];
  width: number;
  selected?: string | null;
  onPick?: (id: string) => void;
  onChange?: (s: Sticker) => void;
  onRemove?: (id: string) => void;
}) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={onPick ? 'box-none' : 'none'}>
      {stickers.map((s) =>
        s.id === selected && onChange && onRemove ? (
          <MovingSticker key={s.id} sticker={s} width={width} onChange={onChange} onRemove={() => onRemove(s.id)} />
        ) : (
          <Pressable key={s.id} style={place(s, width)} onPress={() => onPick?.(s.id)} disabled={!onPick} accessibilityLabel="photo">
            <Image source={{ uri: s.uri }} style={styles.fill} resizeMode="contain" />
          </Pressable>
        ),
      )}
    </View>
  );
}

/** Drag to move, pinch and twist with two fingers, or pull the corner with one. */
function MovingSticker({ sticker, width, onChange, onRemove }: {
  sticker: Sticker;
  width: number;
  onChange: (s: Sticker) => void;
  onRemove: () => void;
}) {
  const [now, setNow] = useState(sticker);
  const ref = useRef(sticker); // the newest position
  const grab = useRef(sticker); // the position when the corner was grabbed
  useEffect(() => {
    ref.current = sticker;
    setNow(sticker);
  }, [sticker]);

  const move = (patch: Partial<Sticker>) => {
    ref.current = { ...ref.current, ...patch };
    setNow(ref.current);
  };
  const commit = () => {
    if (ref.current !== sticker) onChange(ref.current);
  };

  // The gestures sit on a view that doesn't rotate, so "right" is always right.
  const pan = usePanGesture({
    runOnJS: true,
    averageTouches: true,
    minDistance: 2,
    onUpdate: (e) => move({ x: clamp(ref.current.x + e.changeX / width, 0, 1), y: Math.max(0, ref.current.y + e.changeY / width) }),
    onFinalize: commit,
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onUpdate: (e) => move({ w: clamp(ref.current.w * e.scaleChange, MIN_W, MAX_W) }),
    onFinalize: commit,
  });
  const twist = useRotationGesture({
    runOnJS: true,
    onUpdate: (e) => move({ rot: ref.current.rot + e.rotationChange }),
    onFinalize: commit,
  });
  const all = useSimultaneousGestures(pan, pinch, twist);

  const corner = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    onBegin: () => {
      grab.current = ref.current;
    },
    onUpdate: (e) => {
      const g = grab.current;
      // Where the corner was, seen from the center, and where the finger has pulled it.
      const hw = (g.w * width) / 2, hh = hw * g.ratio;
      const cx = hw * Math.cos(g.rot) - hh * Math.sin(g.rot), cy = hw * Math.sin(g.rot) + hh * Math.cos(g.rot);
      const nx = cx + e.translationX, ny = cy + e.translationY;
      move({
        w: clamp((g.w * Math.hypot(nx, ny)) / Math.hypot(cx, cy), MIN_W, MAX_W),
        rot: g.rot + Math.atan2(ny, nx) - Math.atan2(cy, cx),
      });
    },
    onFinalize: commit,
  });

  const hw = (now.w * width) / 2, hh = hw * now.ratio;
  const spin = (x: number, y: number) => ({
    left: now.x * width + x * Math.cos(now.rot) - y * Math.sin(now.rot) - 17,
    top: now.y * width + x * Math.sin(now.rot) + y * Math.cos(now.rot) - 17,
  });

  return (
    <>
      <GestureDetector gesture={all}>
        <View style={{ position: 'absolute', left: now.x * width - hw - 12, top: now.y * width - hh - 12, width: hw * 2 + 24, height: hh * 2 + 24 }}>
          <View style={[styles.frame, { left: 6, top: 6, right: 6, bottom: 6, transform: [{ rotate: `${now.rot}rad` }] }]}>
            <Image source={{ uri: now.uri }} style={styles.fill} resizeMode="contain" />
          </View>
        </View>
      </GestureDetector>
      <GestureDetector gesture={corner}>
        <View style={[styles.knob, spin(hw, hh)]} accessibilityLabel="resize and turn the photo">
          <Text style={styles.knobText}>⤡</Text>
        </View>
      </GestureDetector>
      <Pressable style={[styles.knob, spin(-hw, -hh)]} onPress={onRemove} hitSlop={8} accessibilityLabel="remove photo">
        <Text style={[styles.knobText, { color: colors.wax }]}>✕</Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
  frame: { position: 'absolute', borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.rose, borderRadius: 8, padding: 4.5 },
  knob: { position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center', ...shadow },
  knobText: { fontSize: 16, color: colors.ink, fontWeight: '700' },
});
