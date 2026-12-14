import { getStroke } from 'perfect-freehand';
import { Skia, type SkPath } from '@shopify/react-native-skia';
import type { Stroke } from '../lib/types';
import type { NoteStyle } from './styles';

/** Turns a stored stroke (normalized points) into a filled Skia path at this width. */
export function strokePath(stroke: Stroke, width: number, style: NoteStyle, live = false): SkPath | null {
  if (stroke.points.length === 0) return null;
  const pts = stroke.points.map(([x, y, p]) => [x * width, y * width, p]);
  const hasPressure = stroke.points.some(([, , p]) => p > 0 && p !== 0.5);
  const outline = getStroke(pts, {
    size: stroke.size * width,
    thinning: style.pen.thinning,
    smoothing: style.pen.smoothing,
    streamline: style.pen.streamline,
    simulatePressure: !hasPressure,
    last: !live,
  });
  if (outline.length < 2) return null;
  return Skia.Path.MakeFromSVGString(svgPathFromOutline(outline));
}

// The standard perfect-freehand outline to SVG path conversion (quadratic smoothing).
function svgPathFromOutline(points: number[][]): string {
  const avg = (a: number, b: number) => (a + b) / 2;
  const len = points.length;
  if (len < 4) {
    const [a] = points;
    return `M${a[0]},${a[1]} ` + points.slice(1).map(([x, y]) => `L${x},${y}`).join(' ') + ' Z';
  }
  let a = points[0];
  let b = points[1];
  const c = points[2];
  let d = `M${a[0].toFixed(2)},${a[1].toFixed(2)} Q${b[0].toFixed(2)},${b[1].toFixed(2)} ${avg(b[0], c[0]).toFixed(2)},${avg(b[1], c[1]).toFixed(2)} T`;
  for (let i = 2; i < len - 1; i++) {
    a = points[i];
    b = points[i + 1];
    d += `${avg(a[0], b[0]).toFixed(2)},${avg(a[1], b[1]).toFixed(2)} `;
  }
  return d + 'Z';
}
