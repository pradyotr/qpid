import { useRef, useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture, type PanGesture } from 'react-native-gesture-handler';
import type { Stroke } from '../lib/types';
import type { NoteStyle } from '../notes/styles';
import { erase } from '../notes/strokes';
import { StrokesLayer } from './StrokesLayer';

const ERASER = 0.028; // radius, divided by the page width

/**
 * A layer you can draw on with a finger or a pencil. Points are stored divided
 * by the width, so a doodle looks the same on every screen size.
 * When `enabled` is false, touches pass through to the text underneath.
 */
export function DoodleLayer({ strokes, onChange, onStart, width, style, color, eraser, enabled, scroll, scrolling }: {
  strokes: Stroke[];
  onChange: (s: Stroke[]) => void;
  onStart?: () => void;
  width: number;
  style: NoteStyle;
  color: string;
  eraser: boolean;
  enabled: boolean;
  /** The two-finger scroll of the notebook. While it runs, nothing is drawn. */
  scroll: PanGesture;
  scrolling: RefObject<boolean>;
}) {
  const [live, setLive] = useState<Stroke | null>(null);
  const liveRef = useRef<Stroke | null>(null);
  const [rubbed, setRubbed] = useState<Stroke[] | null>(null);
  const rubbedRef = useRef<Stroke[] | null>(null);
  const last = useRef<[number, number]>([0, 0]);
  const [rubber, setRubber] = useState<[number, number] | null>(null);

  const point = (x: number, y: number, pressure?: number): [number, number, number] => [
    x / width,
    y / width,
    pressure && pressure > 0 ? pressure : 0.5,
  ];

  const rub = (x: number, y: number) => {
    const to: [number, number] = [x / width, y / width];
    const next = erase(rubbedRef.current ?? strokes, last.current, to, ERASER);
    last.current = to;
    setRubber(to);
    if (next !== (rubbedRef.current ?? strokes)) {
      rubbedRef.current = next;
      setRubbed(next);
    }
  };

  const drop = () => {
    liveRef.current = null;
    rubbedRef.current = null;
    setLive(null);
    setRubbed(null);
    setRubber(null);
  };

  const pan = usePanGesture({
    runOnJS: true,
    enabled,
    minDistance: 0,
    maxPointers: 1,
    simultaneousWith: scroll,
    onBegin: (e) => {
      if (scrolling.current) return;
      onStart?.();
      if (eraser) {
        last.current = [e.x / width, e.y / width];
        rub(e.x, e.y);
        return;
      }
      liveRef.current = { points: [point(e.x, e.y, e.stylusData?.pressure)], color, size: style.pen.size };
      setLive(liveRef.current);
    },
    onUpdate: (e) => {
      if (scrolling.current) {
        if (liveRef.current || rubbedRef.current) drop();
        return;
      }
      if (eraser) {
        rub(e.x, e.y);
        return;
      }
      const s = liveRef.current;
      if (!s) return;
      liveRef.current = { ...s, points: [...s.points, point(e.x, e.y, e.stylusData?.pressure)] };
      setLive(liveRef.current);
    },
    onFinalize: () => {
      const s = liveRef.current;
      const r = rubbedRef.current;
      const keep = !scrolling.current;
      drop();
      if (!keep) return;
      if (s && s.points.length > 0) onChange([...strokes, s]);
      else if (r) onChange(r);
    },
  });

  const size = ERASER * 2 * width;
  return (
    <GestureDetector gesture={pan}>
      <View style={StyleSheet.absoluteFill} pointerEvents={enabled ? 'auto' : 'none'}>
        <StrokesLayer strokes={rubbed ?? strokes} live={live} width={width} style={style} />
        {rubber && (
          <View
            pointerEvents="none"
            style={[styles.rubber, { width: size, height: size, borderRadius: size / 2, left: rubber[0] * width - size / 2, top: rubber[1] * width - size / 2 }]}
          />
        )}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  rubber: { position: 'absolute', backgroundColor: 'rgba(246,211,217,0.6)', borderWidth: 1.5, borderColor: '#E58A9A' },
});
