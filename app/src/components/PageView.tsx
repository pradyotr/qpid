import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NoteStyle } from '../notes/styles';
import { lowestInk, PAGE_RATIO, PAGE_WIDTH, type SheetPage } from '../notes/pages';
import { colors, fonts } from '../theme';
import { Paper } from './Paper';
import { StickerLayer } from './StickerLayer';
import { StrokesLayer } from './StrokesLayer';

/** Their pages in a shared notebook are on slightly rosier paper. */
export const THEIR_PAPER = '#FFF5F3';
export const tintOf = (p: SheetPage) => (p.mine === false ? THEIR_PAPER : undefined);

/** Sizes of everything on a page that is `width` wide. */
export function pageMetrics(style: NoteStyle, width: number) {
  const k = width / PAGE_WIDTH;
  return {
    k,
    text: { fontFamily: style.font, fontSize: style.fontSize * k, lineHeight: style.ruleGap * k, color: style.ink },
    body: { paddingLeft: 44 * k, paddingRight: 18 * k, paddingTop: 4 * k, paddingBottom: 0, margin: 0 },
    hello: { fontFamily: style.font, fontSize: 30 * k, lineHeight: 38 * k, color: colors.ink, paddingLeft: 44 * k, paddingRight: 18 * k, paddingTop: 14 * k },
    helloHeight: 52 * k,
    topGap: 18 * k, // above the text on a page with no greeting
  };
}

export function minPageHeight(page: SheetPage, width: number): number {
  return width * Math.max(PAGE_RATIO, lowestInk([page, ...(page.under ?? [])]) + 0.05);
}

/** One page to look at, at any size: in a letter, in a card or in the preview strip. */
export const PageView = memo(function PageView({ page, width, style, hello }: {
  page: SheetPage;
  width: number;
  style: NoteStyle;
  hello?: string;
}) {
  const m = pageMetrics(style, width);
  const body = page.under?.[0]?.body || page.body;
  return (
    <Paper style={style} scale={m.k} tint={tintOf(page)} containerStyle={{ width, minHeight: minPageHeight(page, width) }}>
      {hello ? <Text allowFontScaling={false} style={m.hello}>{hello}</Text> : <View style={{ height: m.topGap }} />}
      {page.soaked ? (
        <SoakedText k={m.k} />
      ) : (
        !!body && <Text allowFontScaling={false} style={[m.text, m.body]}>{body}</Text>
      )}
      <PageInk page={page} width={width} style={style} />
    </Paper>
  );
});

/** The photos and doodles of a page, without gestures. */
export function PageInk({ page, width, style, own = true }: { page: SheetPage; width: number; style: NoteStyle; own?: boolean }) {
  const layers = own ? [...(page.under ?? []), page] : (page.under ?? []);
  return (
    <>
      {layers.map((l, i) => (
        <View key={i} style={StyleSheet.absoluteFill} pointerEvents="none">
          {l.stickers.length > 0 && <StickerLayer stickers={l.stickers} width={width} />}
          {l.strokes.length > 0 && <StrokesLayer strokes={l.strokes} width={width} style={style} />}
        </View>
      ))}
    </>
  );
}

export function SoakedText({ k }: { k: number }) {
  return (
    <Text allowFontScaling={false} style={{ fontFamily: fonts.hand, fontSize: 22 * k, color: colors.inkSoft, paddingLeft: 44 * k, paddingRight: 18 * k, paddingTop: 40 * k }}>
      the sea got to this page 💧 it was written before qpid was set up again on one of your phones, so it can't be opened here.
    </Text>
  );
}
