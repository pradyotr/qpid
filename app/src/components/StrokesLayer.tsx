import { memo, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { Stroke } from '../lib/types';
import type { NoteStyle } from '../notes/styles';
import { strokePath } from '../notes/strokes';

type Props = { strokes: Stroke[]; width: number; style: NoteStyle; live?: Stroke | null };

/** Draws saved strokes. It doesn't handle touches. The same note renders at any width. */
export function StrokesLayer({ strokes, width, style, live }: Props) {
  if (width <= 0) return null;
  const livePath = live ? strokePath(live, width, style, true) : null;
  return (
    <>
      <SavedStrokes strokes={strokes} width={width} style={style} />
      {livePath && live && (
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path d={livePath} fill={live.color} />
        </Svg>
      )}
    </>
  );
}

// An <Svg> redraws all its paths when one changes. Saved strokes get their own,
// so that a finger move redraws only the stroke being drawn.
const SavedStrokes = memo(function SavedStrokes({ strokes, width, style }: Omit<Props, 'live'>) {
  const paths = useMemo(
    () => strokes.map((s) => ({ color: s.color, d: strokePath(s, width, style) })),
    [strokes, width, style],
  );
  return (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
      {paths.map((p, i) => (p.d ? <Path key={i} d={p.d} fill={p.color} /> : null))}
    </Svg>
  );
});
