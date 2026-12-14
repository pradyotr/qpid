import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import type { Stroke } from '../lib/types';
import type { NoteStyle } from '../notes/styles';
import { StrokesLayer } from './StrokesLayer';

/**
 * A layer you can draw on with a finger or a pencil. Points are stored divided
 * by the width, so a doodle looks the same on every screen size.
 * When `enabled` is false, touches pass through to the text underneath.
 */
export function DoodleLayer({ strokes, onAddStroke, width, style, color, enabled }: {
  strokes: Stroke[];
  onAddStroke: (s: Stroke) => void;
  width: number;
  style: NoteStyle;
  color: string;
  enabled: boolean;
}) {
  const [live, setLive] = useState<Stroke | null>(null);
  const liveRef = useRef<Stroke | null>(null);

  const point = (x: number, y: number, pressure?: number): [number, number, number] => [
    x / width,
    y / width,
    pressure && pressure > 0 ? pressure : 0.5,
  ];

  const pan = usePanGesture({
    runOnJS: true,
    enabled,
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      liveRef.current = { points: [point(e.x, e.y, e.stylusData?.pressure)], color, size: style.pen.size };
      setLive(liveRef.current);
    },
    onUpdate: (e) => {
      const s = liveRef.current;
      if (!s) return;
      liveRef.current = { ...s, points: [...s.points, point(e.x, e.y, e.stylusData?.pressure)] };
      setLive(liveRef.current);
    },
    onFinalize: () => {
      const s = liveRef.current;
      liveRef.current = null;
      setLive(null);
      if (s && s.points.length > 0) onAddStroke(s);
    },
  });

  return (
    <GestureDetector gesture={pan}>
      <View style={StyleSheet.absoluteFill} pointerEvents={enabled ? 'auto' : 'none'}>
        <StrokesLayer strokes={strokes} live={live} width={width} style={style} />
      </View>
    </GestureDetector>
  );
}
