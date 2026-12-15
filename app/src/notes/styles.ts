// Note styles are data, not code. To add one (fountain pen, Japanese
// calligraphy, sharpie, Kashmiri mashq, Kalam...), add an entry here: a
// font, paper colors, ruling and pen settings. Later, styles can ship as
// over-the-air updates with no store release.
import { colors, fonts } from '../theme';

export type NoteStyle = {
  id: string;
  name: string;
  paper: string;
  ruleColor: string | null;
  ruleGap: number; // px between ruled lines
  marginColor: string | null;
  ink: string;
  font: string;
  fontSize: number;
  pen: {
    size: number; // relative to canvas width
    thinning: number;
    smoothing: number;
    streamline: number;
  };
};

export const STYLES: Record<string, NoteStyle> = {
  doodle: {
    id: 'doodle',
    name: 'doodle',
    paper: colors.paper,
    ruleColor: '#EFE6DA',
    ruleGap: 34,
    marginColor: '#F3C9CF',
    ink: colors.ink,
    font: fonts.hand,
    fontSize: 27,
    pen: { size: 0.012, thinning: 0.55, smoothing: 0.6, streamline: 0.5 },
  },
  // Coming soon: 'fountain', 'sumi' (Japanese calligraphy), 'sharpie', 'mashq', 'kalam'
};

export const DEFAULT_STYLE = 'doodle';

export function styleFor(id: string): NoteStyle {
  return STYLES[id] ?? STYLES[DEFAULT_STYLE];
}

/** Ink colors for doodling. Soft, never neon. */
export const INKS = [
  colors.ink, '#8A7A72', colors.wax, '#E58A9A', '#E8825A', '#E9B44C', '#B07A3B',
  '#5E8C61', '#8FBF9F', '#3F8F95', '#7FB7D6', '#4A6FA5', '#7A6BB0', '#B58AC6', '#FFFFFF',
];
