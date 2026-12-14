import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Canvas, Path } from '@shopify/react-native-skia';
import type { Stroke } from '../lib/types';
import type { NoteStyle } from '../notes/styles';
import { strokePath } from '../notes/strokes';

/** Draws saved strokes. It doesn't handle touches. The same note renders at any width. */
export function StrokesLayer({ strokes, width, style, live }: {
  strokes: Stroke[];
  width: number;
  style: NoteStyle;
  live?: Stroke | null;
}) {
  const paths = useMemo(
    () => strokes.map((s) => ({ color: s.color, path: strokePath(s, width, style) })),
    [strokes, width, style],
  );
  const livePath = live ? strokePath(live, width, style, true) : null;

  if (width <= 0) return null;
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      {paths.map((p, i) => (p.path ? <Path key={i} path={p.path} color={p.color} /> : null))}
      {livePath && live && <Path path={livePath} color={live.color} />}
    </Canvas>
  );
}
