import { getStroke } from 'perfect-freehand';
import type { Stroke } from '../lib/types';
import type { NoteStyle } from './styles';

/** Turns a stored stroke (normalized points) into a filled SVG path at this width. */
export function strokePath(stroke: Stroke, width: number, style: NoteStyle, live = false): string | null {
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
  return svgPathFromOutline(outline);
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

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Rubs out the ink within `r` of the line a→b (all divided by the page width). A stroke that is
 * rubbed in the middle becomes two strokes. Returns the same array if nothing was touched.
 */
export function erase(strokes: Stroke[], a: [number, number], b: [number, number], r: number): Stroke[] {
  const [ax, ay] = a;
  const dx = b[0] - ax, dy = b[1] - ay;
  const len2 = dx * dx + dy * dy;
  const near = (x: number, y: number, reach: number) => {
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2));
    return Math.hypot(x - ax - t * dx, y - ay - t * dy) < reach;
  };

  let touched = false;
  const out: Stroke[] = [];
  for (const s of strokes) {
    const reach = r + s.size / 2;
    // Fast strokes have points far apart. Fill the gaps, so the eraser can't slip between two points.
    const dense: Stroke['points'] = [];
    s.points.forEach((p, i) => {
      const q = s.points[i - 1];
      if (q) {
        const n = Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / (reach / 2));
        for (let k = 1; k < n; k++) dense.push([lerp(q[0], p[0], k / n), lerp(q[1], p[1], k / n), lerp(q[2], p[2], k / n)]);
      }
      dense.push(p);
    });
    if (!dense.some((p) => near(p[0], p[1], reach))) {
      out.push(s);
      continue;
    }
    touched = true;
    let piece: Stroke['points'] = [];
    for (const p of dense) {
      if (!near(p[0], p[1], reach)) {
        piece.push(p);
        continue;
      }
      if (piece.length > 1) out.push({ ...s, points: piece });
      piece = [];
    }
    if (piece.length > 1) out.push({ ...s, points: piece });
  }
  return touched ? out : strokes;
}
