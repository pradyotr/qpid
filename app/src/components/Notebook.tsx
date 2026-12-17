import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { InputAccessoryView, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { usePane } from '../lib/pane';
import { Alert } from '../lib/alert';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import type { Page } from '../lib/types';
import { isBlank, MAX_PAGES, newPage, PAGE_RATIO, type SheetPage } from '../notes/pages';
import { INKS, type NoteStyle } from '../notes/styles';
import { colors, fonts, radius, shadow } from '../theme';
import { DoodleLayer } from './DoodleLayer';
import { minPageHeight, PageInk, pageMetrics, PageView, SoakedText, tintOf } from './PageView';
import { Paper } from './Paper';
import { usePhotoCutter } from './PhotoCutter';
import { StickerLayer } from './StickerLayer';

export type EditMode = 'type' | 'draw';

const GAP = 26; // between pages: room for the page number
const THUMB = 46;

type Input = ComponentRef<typeof TextInput>;

/** The bar above the iPhone keyboard. A multiline field has no return key that closes it. */
const KEYBOARD_BAR = 'qpid-keyboard-bar';
type Undo = { page: string; strokes: Page['strokes']; stickers: Page['stickers'] };

/**
 * A letter as a scrolling notebook. The same component writes, reads and edits, so a
 * letter looks the same everywhere. While you scroll, small pages appear on the right.
 * `mode` null means reading only.
 */
export function Notebook({ pages, setPages, style, hello, mode, placeholder = 'say the thing you never got to say…', startAt, photos = true, children }: {
  pages: SheetPage[];
  setPages?: Dispatch<SetStateAction<SheetPage[]>>;
  style: NoteStyle;
  hello?: string;
  mode: EditMode | null;
  placeholder?: string;
  /** The page to scroll to when this changes. */
  startAt?: string;
  /** Can you add photos? Not in a bottle. */
  photos?: boolean;
  children?: ReactNode;
}) {
  const { width: screen } = usePane();
  const width = Math.min(520, screen - 32);
  const cutPhoto = usePhotoCutter();

  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const spots = useRef(new Map<string, { y: number; h: number }>());
  const inputs = useRef(new Map<string, Input>());
  const scrollY = useRef(0);
  const viewport = useRef(0);
  const [current, setCurrent] = useState(0);

  const [ink, setInk] = useState(INKS[0]);
  const [eraser, setEraser] = useState(false);
  const [touched, setTouched] = useState(false); // has a pen touched the paper yet?
  const [selected, setSelected] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo[]>([]);

  const editing = mode !== null;
  useEffect(() => {
    if (editing) return;
    setSelected(null);
    setUndo([]);
    setEraser(false);
    setTouched(false);
  }, [editing]);

  // ---------- moving around ----------

  const [stripOn, setStripOn] = useState(false);
  const [pinned, setPinned] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showStrip = () => {
    setStripOn(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setStripOn(false), 1600);
  };
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  const findCurrent = () => {
    const middle = scrollY.current + viewport.current * 0.4;
    let best = 0;
    pages.forEach((p, i) => {
      const s = spots.current.get(p.id);
      if (s && s.y <= middle) best = i;
    });
    setCurrent(best);
  };

  const goTo = useCallback((id: string) => {
    const s = spots.current.get(id);
    if (s) scroller.current?.scrollTo({ y: Math.max(0, s.y - 8), animated: true });
  }, []);

  // A new page has no position until it is laid out, so remember where to go.
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    if (!startAt) return;
    if (spots.current.has(startAt)) goTo(startAt);
    else wanted.current = startAt;
  }, [startAt, goTo]);

  const onPageLayout = (id: string, y: number, h: number) => {
    spots.current.set(id, { y, h });
    if (wanted.current !== id) return;
    wanted.current = null;
    // Wait until the scroll view knows about the extra height.
    setTimeout(() => goTo(id), 50);
  };

  // Drawing takes one finger, so scrolling takes two.
  const scrolling = useRef(false);
  const twoFingers = usePanGesture({
    runOnJS: true,
    enabled: mode === 'draw' && !selected,
    minPointers: 2,
    averageTouches: true,
    onActivate: () => {
      scrolling.current = true;
    },
    onUpdate: (e) => {
      scroller.current?.scrollTo({ y: Math.max(0, scrollY.current - e.changeY), animated: false });
    },
    onFinalize: () => {
      // The drawing gesture ends at the same moment. Let it see the flag first.
      setTimeout(() => {
        scrolling.current = false;
      }, 50);
    },
  });

  // A mouse has no second finger, so the wheel scrolls while you draw.
  useEffect(() => {
    if (Platform.OS !== 'web' || mode !== 'draw') return;
    const el = scroller.current?.getScrollableNode() as HTMLElement | undefined;
    const onWheel = (e: WheelEvent) => {
      if (el) el.scrollTop += e.deltaY;
    };
    el?.addEventListener('wheel', onWheel, { passive: true });
    return () => el?.removeEventListener('wheel', onWheel);
  }, [mode]);

  // ---------- changing pages ----------

  const patch = (id: string, change: Partial<Page>) =>
    setPages?.((all) => all.map((p) => (p.id === id ? { ...p, ...change } : p)));

  /** Doodles and photos can be undone here. Typing has the keyboard's own undo. */
  const patchInk = (page: SheetPage, change: Partial<Pick<Page, 'strokes' | 'stickers'>>) => {
    setUndo((u) => [...u.slice(-59), { page: page.id, strokes: page.strokes, stickers: page.stickers }]);
    patch(page.id, change);
  };

  const undoLast = () => {
    const u = undo[undo.length - 1];
    if (!u) return;
    setUndo(undo.slice(0, -1));
    patch(u.page, { strokes: u.strokes, stickers: u.stickers });
  };

  const addPage = () => {
    const last = pages[pages.length - 1];
    Haptics.selectionAsync();
    if (last && !last.under && isBlank(last)) {
      goTo(last.id);
      return;
    }
    if (pages.filter((p) => !p.under).length >= MAX_PAGES) {
      Alert.alert('this notebook is full', `a letter can have ${MAX_PAGES} pages. that's a lot of feelings 🤍`);
      return;
    }
    const p = newPage();
    wanted.current = p.id;
    setPages?.((all) => [...all, p]);
  };

  const removePage = (page: SheetPage) => {
    const go = () => {
      setUndo((u) => u.filter((x) => x.page !== page.id));
      setPages?.((all) => all.filter((p) => p.id !== page.id));
    };
    if (isBlank(page)) go();
    else
      Alert.alert('tear out this page?', "what's on it will be gone.", [
        { text: 'keep it', style: 'cancel' },
        { text: 'tear it out', style: 'destructive', onPress: go },
      ]);
  };

  const addPhoto = async () => {
    const page = pages[Math.min(current, pages.length - 1)];
    const cut = await cutPhoto();
    if (!cut) return;
    const s = spots.current.get(page.id);
    const w = cut.ratio > 1.2 ? 0.42 : 0.55;
    const half = (w * cut.ratio) / 2 + 0.05;
    // Put it in the middle of the part of the page that you can see.
    const seen = s ? (scrollY.current + viewport.current / 2 - s.y) / width : 0.7;
    const y = Math.max(half, Math.min(seen, (s ? s.h / width : PAGE_RATIO) - half));
    const sticker = { id: Crypto.randomUUID(), uri: cut.uri, ratio: cut.ratio, w, x: 0.52, y, rot: -0.05 };
    patchInk(page, { stickers: [...page.stickers, sticker] });
    setSelected(sticker.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  // ---------- typing ----------

  /** Keeps the line you type above the keyboard. `bottom` is measured from the top of the page. */
  const keepVisible = (id: string, bottom: number) => {
    const s = spots.current.get(id);
    if (!s || !viewport.current) return;
    const y = s.y + bottom + 24;
    if (y > scrollY.current + viewport.current) scroller.current?.scrollTo({ y: y - viewport.current, animated: true });
  };

  /** Text that no longer fits moves to the next page, like in a real notebook. */
  const carryOver = (page: SheetPage, rest: string, kept: string) => {
    const next = pages[pages.findIndex((p) => p.id === page.id) + 1];
    const exists = !!next && !next.under;
    const into = exists ? next : newPage();
    setPages?.((all) =>
      all.flatMap((p) => {
        if (p.id === page.id) return exists ? [{ ...p, body: kept }] : [{ ...p, body: kept }, { ...into, body: rest }];
        if (exists && p.id === into.id) return [{ ...p, body: rest + (p.body ? ` ${p.body}` : '') }];
        return [p];
      }),
    );
    if (!exists) wanted.current = into.id;
    focusNext.current = { id: into.id, at: rest.length };
    carried.current = { id: into.id, at: rest.length };
  };

  /** A key that was pressed while the text was moving. It belongs on the next page too. */
  const carried = useRef<{ id: string; at: number } | null>(null);
  const carryLate = (extra: string) => {
    const c = carried.current;
    if (!c || !extra) return;
    const at = c.at;
    c.at += extra.length;
    focusNext.current = { ...c };
    setPages?.((all) => all.map((p) => (p.id === c.id ? { ...p, body: p.body.slice(0, at) + extra + p.body.slice(at) } : p)));
  };

  // Move the cursor as soon as the next page is there, so that fast typing keeps flowing.
  const focusNext = useRef<{ id: string; at: number } | null>(null);
  useLayoutEffect(() => {
    const to = focusNext.current;
    const input = to && inputs.current.get(to.id);
    if (!input) return;
    focusNext.current = null;
    input.focus();
    if (Platform.OS === 'web') (input as unknown as HTMLTextAreaElement).setSelectionRange(to.at, to.at);
    else input.setSelection(to.at, to.at);
  }, [pages]);

  const single = pages.length === 1;
  const untouched = single && !pages[0].under && isBlank(pages[0]) && !touched;

  return (
    <View style={{ flex: 1 }}>
      {Platform.OS === 'ios' && (
        <InputAccessoryView nativeID={KEYBOARD_BAR}>
          <View style={styles.keyboardBar}>
            <Pressable onPress={() => Keyboard.dismiss()} hitSlop={10}>
              <Text style={styles.keyboardDone}>done</Text>
            </Pressable>
          </View>
        </InputAccessoryView>
      )}
      <View style={{ flex: 1 }}>
        <GestureDetector gesture={twoFingers}>
          <View style={{ flex: 1 }} collapsable={false}>
            <ScrollView
              ref={scroller}
              testID="notebook"
              scrollEnabled={mode !== 'draw' && !selected}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              showsVerticalScrollIndicator={false}
              scrollEventThrottle={32}
              onScroll={(e) => {
                const y = e.nativeEvent.contentOffset.y;
                const moved = Math.abs(y - scrollY.current) > 2;
                scrollY.current = y;
                findCurrent();
                if (moved && !single) showStrip();
              }}
              onLayout={(e) => {
                viewport.current = e.nativeEvent.layout.height;
              }}
              contentContainerStyle={{ alignItems: 'center', paddingTop: 4, paddingBottom: 20 }}
            >
              {pages.map((page, i) => (
                <View
                  key={page.id}
                  testID={`page-${i + 1}`}
                  style={{ width, marginBottom: single ? 0 : GAP }}
                  onLayout={(e) => onPageLayout(page.id, e.nativeEvent.layout.y, e.nativeEvent.layout.height)}
                >
                  {!!page.label && <Text style={styles.label}>{page.label}</Text>}
                  {mode === null ? (
                    <PageView page={page} width={width} style={style} hello={i === 0 ? hello : undefined} />
                  ) : (
                    <EditPage
                      page={page}
                      width={width}
                      style={style}
                      hello={i === 0 ? hello : undefined}
                      placeholder={untouched ? placeholder : undefined}
                      mode={mode}
                      inputRef={(r) => {
                        if (r) inputs.current.set(page.id, r);
                        else inputs.current.delete(page.id);
                      }}
                      onBody={(body) => patch(page.id, { body })}
                      onOverflow={(rest, kept) => carryOver(page, rest, kept)}
                      onLate={carryLate}
                      onCaret={(bottom) => keepVisible(page.id, bottom)}
                    >
                      <StickerLayer
                        stickers={page.stickers.filter((s) => s.id !== selected)}
                        width={width}
                        onPick={mode === 'type' ? setSelected : undefined}
                      />
                      <DoodleLayer
                        strokes={page.strokes}
                        onChange={(strokes) => patchInk(page, { strokes })}
                        onStart={() => setTouched(true)}
                        width={width}
                        style={style}
                        color={ink}
                        eraser={eraser}
                        enabled={mode === 'draw' && !selected}
                        scroll={twoFingers}
                        scrolling={scrolling}
                      />
                      {!!selected && (
                        <>
                          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSelected(null)} accessibilityLabel="put the photo down" />
                          <StickerLayer
                            stickers={page.stickers.filter((s) => s.id === selected)}
                            width={width}
                            selected={selected}
                            onPick={setSelected}
                            onChange={(s) => patchInk(page, { stickers: page.stickers.map((x) => (x.id === s.id ? s : x)) })}
                            onRemove={(id) => {
                              setSelected(null);
                              patchInk(page, { stickers: page.stickers.filter((x) => x.id !== id) });
                            }}
                          />
                        </>
                      )}
                    </EditPage>
                  )}
                  {!single && (
                    <View style={styles.foot}>
                      <Text style={styles.number}>{i + 1}</Text>
                      {editing && !page.under && (
                        <Pressable onPress={() => removePage(page)} hitSlop={10} style={styles.tear}>
                          <Text style={styles.number}>tear out</Text>
                        </Pressable>
                      )}
                    </View>
                  )}
                </View>
              ))}
            </ScrollView>
          </View>
        </GestureDetector>

        {!single && <PageStrip pages={pages} current={current} style={style} hello={hello} visible={stripOn || pinned} onPick={goTo} />}
        {!single && !editing && (
          <View style={styles.count}>
            <Tool label={`▤ ${Math.min(current + 1, pages.length)} of ${pages.length}`} onPress={() => setPinned((p) => !p)} on={pinned} />
          </View>
        )}
        {children}
      </View>

      {editing && (
        <View style={styles.toolbar}>
          {selected ? (
            <Text style={styles.hint}>drag to move · pull the corner to resize · tap outside to stick it down</Text>
          ) : (
            <>
              {mode === 'draw' && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.inks}>
                  <Pressable onPress={() => setEraser(true)} style={[styles.eraser, eraser && styles.eraserOn]} accessibilityLabel="eraser">
                    <View style={styles.eraserTip} />
                    <View style={styles.eraserBody} />
                  </Pressable>
                  {INKS.map((c) => (
                    <Pressable
                      key={c}
                      accessibilityLabel={`ink ${c}`}
                      onPress={() => {
                        setInk(c);
                        setEraser(false);
                      }}
                      style={[styles.ink, { backgroundColor: c }, !eraser && ink === c && styles.inkOn]}
                    />
                  ))}
                </ScrollView>
              )}
              <View style={styles.tools}>
                {!single && <Tool label={`▤ ${Math.min(current + 1, pages.length)}/${pages.length}`} onPress={() => setPinned((p) => !p)} on={pinned} />}
                {photos && <Tool label="🌸 photo" onPress={addPhoto} />}
                <Tool label="＋ page" onPress={addPage} />
                <Tool label="↶ undo" onPress={undoLast} disabled={undo.length === 0} />
              </View>
              {mode === 'draw' && !single && <Text style={styles.tip}>{Platform.OS === 'web' ? 'scroll with the wheel or two fingers' : 'scroll with two fingers'}</Text>}
            </>
          )}
        </View>
      )}
    </View>
  );
}

function Tool({ label, onPress, disabled, on }: { label: string; onPress: () => void; disabled?: boolean; on?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.tool, on && { backgroundColor: colors.blush }, { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Text style={styles.toolText}>{label}</Text>
    </Pressable>
  );
}

/** A page you can write on. Dry ink from earlier entries stays under what you add. */
function EditPage({ page, width, style, hello, placeholder, mode, inputRef, onBody, onOverflow, onLate, onCaret, children }: {
  page: SheetPage;
  width: number;
  style: NoteStyle;
  hello?: string;
  placeholder?: string;
  mode: EditMode;
  inputRef: (r: Input | null) => void;
  onBody: (s: string) => void;
  onOverflow: (rest: string, kept: string) => void;
  onLate: (extra: string) => void;
  onCaret: (bottom: number) => void;
  children: ReactNode;
}) {
  const m = pageMetrics(style, width);
  const top = hello ? m.helloHeight : m.topGap;
  const minHeight = minPageHeight(page, width);
  const room = minHeight - top; // the text box fills the page, so this is also its smallest height

  const typed = useRef<{ text: string; grew: number } | null>(null);
  const moved = useRef<string | null>(null); // the whole text, just before its end moved to the next page
  const fitted = useRef(true);
  const textHeight = useRef(0);
  const focused = useRef(false);
  const caret = useRef(0);

  const follow = () => {
    // A browser keeps the cursor in view by itself, and reports the height of the box, not of the text.
    if (!focused.current || Platform.OS === 'web') return;
    const part = page.body.length ? Math.min(1, caret.current / page.body.length) : 1;
    onCaret(top + Math.max(m.text.lineHeight, textHeight.current * part));
  };

  return (
    <Paper style={style} scale={m.k} tint={tintOf(page)} containerStyle={{ width, minHeight }}>
      {hello ? <Text allowFontScaling={false} style={m.hello}>{hello}</Text> : <View style={{ height: m.topGap }} />}
      {page.soaked ? (
        <SoakedText k={m.k} />
      ) : page.under ? (
        <Text allowFontScaling={false} style={[m.text, m.body]}>{page.under[0]?.body}</Text>
      ) : (
        <TextInput
          ref={inputRef}
          inputAccessoryViewID={KEYBOARD_BAR}
          value={page.body}
          multiline
          scrollEnabled={false}
          allowFontScaling={false}
          editable={mode === 'type'}
          placeholder={placeholder}
          placeholderTextColor="#C9BCB0"
          textAlignVertical="top"
          style={[m.text, m.body, styles.input]}
          onChangeText={(text) => {
            if (moved.current !== null && text.startsWith(moved.current)) {
              onLate(text.slice(moved.current.length));
              moved.current = text;
              return;
            }
            moved.current = null;
            typed.current = { text, grew: text.startsWith(page.body) ? text.length - page.body.length : 0 };
            onBody(text);
          }}
          onSelectionChange={(e) => {
            caret.current = e.nativeEvent.selection.end;
          }}
          onFocus={() => {
            focused.current = true;
            setTimeout(follow, 350); // after the keyboard has opened
          }}
          onBlur={() => {
            focused.current = false;
            moved.current = null;
          }}
          onContentSizeChange={(e) => {
            const h = e.nativeEvent.contentSize.height;
            textHeight.current = h;
            const fits = h <= room + 2;
            const t = typed.current;
            // Only words typed at the end move on. Pasted text, or a change in the middle, makes the page longer.
            if (!fits && fitted.current && t && t.grew > 0 && t.grew <= 40) {
              const at = Math.max(t.text.lastIndexOf(' '), t.text.lastIndexOf('\n'));
              if (at > 0) {
                typed.current = null;
                moved.current = t.text;
                onOverflow(t.text.slice(at + 1), t.text.slice(0, at));
                return;
              }
            }
            fitted.current = fits;
            follow();
          }}
        />
      )}
      <PageInk page={page} width={width} style={style} own={false} />
      {children}
    </Paper>
  );
}

/** Small pages along the right edge. They show up while you scroll. Tap one to jump there. */
function PageStrip({ pages, current, style, hello, visible, onPick }: {
  pages: SheetPage[];
  current: number;
  style: NoteStyle;
  hello?: string;
  visible: boolean;
  onPick: (id: string) => void;
}) {
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const height = useRef(0);
  const shown = useSharedValue(0);
  const item = THUMB * PAGE_RATIO + 10;
  useEffect(() => {
    shown.value = withTiming(visible ? 1 : 0, { duration: visible ? 160 : 320 });
  }, [visible, shown]);
  useEffect(() => {
    strip.current?.scrollTo({ y: Math.max(0, current * item - height.current / 2 + item / 2), animated: true });
  }, [current, item]);
  const fade = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateX: (1 - shown.value) * 30 }] }));

  // The page under your finger changes many times a second. Redraw its thumbnail only when the strip is in view.
  const frozen = useRef(pages);
  if (visible) frozen.current = pages;
  const drawn = frozen.current;
  const thumbs = useMemo(
    () => new Map(drawn.map((p, i) => [p.id, <PageView key={p.id} page={p} width={THUMB} style={style} hello={i === 0 ? hello : undefined} />])),
    [drawn, style, hello],
  );

  return (
    <Animated.View style={[styles.strip, fade]} pointerEvents={visible ? 'auto' : 'none'} testID="strip">
      <ScrollView
        ref={strip}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 7, paddingBottom: 1 }}
        onLayout={(e) => {
          height.current = e.nativeEvent.layout.height;
        }}
      >
        {pages.map((p, i) => (
          <Pressable key={p.id} onPress={() => onPick(p.id)} accessibilityLabel={`go to page ${i + 1}`} style={[styles.thumb, i === current && styles.thumbOn]}>
            {thumbs.get(p.id)}
          </Pressable>
        ))}
      </ScrollView>
    </Animated.View>
  );
}

/** The "write / doodle" switch. */
export function ModeToggle({ mode, onChange }: { mode: EditMode; onChange: (m: EditMode) => void }) {
  return (
    <View style={styles.modes}>
      {(['type', 'draw'] as const).map((m) => (
        <Pressable key={m} onPress={() => onChange(m)} style={[styles.mode, mode === m && styles.modeOn]}>
          <Text style={[styles.modeText, mode === m && { color: colors.ink }]}>{m === 'type' ? '⌨︎ write' : '✎ doodle'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  keyboardBar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 18, paddingVertical: 9, backgroundColor: colors.cream, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  keyboardDone: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.wax },
  input: { flexGrow: 1, flexShrink: 0, ...(Platform.OS === 'web' && { outlineStyle: 'none' as any }) }, // the cursor shows where you are
  label: { fontFamily: fonts.hand, fontSize: 19, color: colors.inkSoft, marginLeft: 6, marginBottom: 4 },
  foot: { position: 'absolute', bottom: -20, left: 0, right: 0, alignItems: 'center' },
  number: { fontFamily: fonts.ui, fontSize: 11.5, color: colors.inkSoft },
  tear: { position: 'absolute', right: 6 },
  strip: {
    position: 'absolute',
    right: 4,
    top: 8,
    maxHeight: '80%',
    borderRadius: 14,
    backgroundColor: 'rgba(251,245,236,0.94)',
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow,
  },
  thumb: { width: THUMB + 4, height: THUMB * PAGE_RATIO + 4, marginBottom: 6, borderRadius: 6, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent' },
  thumbOn: { borderColor: colors.rose },
  count: { position: 'absolute', left: 14, bottom: 10 },
  toolbar: { paddingTop: 8, gap: 8 },
  hint: { fontFamily: fonts.ui, fontSize: 13, color: colors.inkSoft, textAlign: 'center', paddingVertical: 9, paddingHorizontal: 16 },
  tip: { fontFamily: fonts.ui, fontSize: 11.5, color: colors.inkSoft, textAlign: 'center', marginTop: -2 },
  inks: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 11, paddingHorizontal: 20, paddingVertical: 5 },
  ink: { width: 27, height: 27, borderRadius: 14, borderWidth: 1, borderColor: colors.line },
  inkOn: { borderWidth: 3, borderColor: colors.paper, transform: [{ scale: 1.22 }], ...shadow },
  eraser: {
    flexDirection: 'row',
    width: 44,
    height: 24,
    borderRadius: 7,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.line,
    transform: [{ rotate: '-12deg' }],
    marginRight: 2,
  },
  eraserOn: { borderWidth: 2, borderColor: colors.ink, transform: [{ rotate: '-12deg' }, { scale: 1.15 }] },
  eraserTip: { flex: 2, backgroundColor: '#F2A7B3' },
  eraserBody: { flex: 3, backgroundColor: '#7FB7D6' },
  tools: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  tool: { backgroundColor: colors.paper, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 13, paddingVertical: 7 },
  toolText: { fontFamily: fonts.uiSemi, fontSize: 13.5, color: colors.ink },
  modes: { flexDirection: 'row', backgroundColor: colors.paper, borderRadius: radius.pill, padding: 3, borderWidth: 1, borderColor: colors.line },
  mode: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill },
  modeOn: { backgroundColor: colors.blush },
  modeText: { fontFamily: fonts.uiSemi, fontSize: 13.5, color: colors.inkSoft },
});
