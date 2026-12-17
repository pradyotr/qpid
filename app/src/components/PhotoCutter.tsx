import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, PixelRatio, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../lib/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Svg, { ClipPath, Defs, G, Image as SvgImage, Path } from 'react-native-svg';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Haptics from 'expo-haptics';
import { colors, fonts, radius, shadow } from '../theme';
import { Body, Hand, PillButton } from './ui';

export type Cutout = { uri: string; ratio: number };
type Photo = { uri: string; width: number; height: number };
type Pt = [number, number];

const PHOTO_MAX = 1400; // px, the photo while you cut
const STICKER_MAX = 600; // px, the finished sticker: small enough to travel, sharp enough to look at

const Ctx = createContext<() => Promise<Cutout | null>>(async () => null);
/** Returns a function that lets you choose a photo and cut it. It gives null if you change your mind. */
export const usePhotoCutter = () => useContext(Ctx);

export function PhotoCutterProvider({ children }: { children: ReactNode }) {
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [loading, setLoading] = useState(false);
  const done = useRef<((c: Cutout | null) => void) | null>(null);

  const start = useCallback(async (): Promise<Cutout | null> => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (res.canceled) return null;
      setLoading(true);
      const small = await shrink(res.assets[0]);
      return await new Promise<Cutout | null>((resolve) => {
        done.current = resolve;
        setPhoto(small);
      });
    } catch (e) {
      console.warn('qpid: photo failed', e);
      Alert.alert('hmm', "that photo couldn't be opened. try another one?");
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const finish = (c: Cutout | null) => {
    setLoading(false);
    setPhoto(null);
    done.current?.(c);
    done.current = null;
  };

  return (
    <Ctx.Provider value={start}>
      {children}
      {photo ? (
        <Cutter photo={photo} onDone={finish} />
      ) : (
        loading && (
          <View style={[StyleSheet.absoluteFill, styles.loading]}>
            <ActivityIndicator color={colors.rose} />
          </View>
        )
      )}
    </Ctx.Provider>
  );
}

/** A smaller, upright copy. This also drops the location and the other hidden details in the photo file. */
async function shrink(a: { uri: string; width: number; height: number }): Promise<Photo> {
  const job = ImageManipulator.manipulate(a.uri);
  if (Math.max(a.width, a.height) > PHOTO_MAX) job.resize(a.width >= a.height ? { width: PHOTO_MAX } : { height: PHOTO_MAX });
  const out = await (await job.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
  return { uri: out.uri, width: out.width, height: out.height };
}

const boxPath = ([x1, y1]: Pt, [x2, y2]: Pt) => `M${x1},${y1} L${x2},${y1} L${x2},${y2} L${x1},${y2} Z`;

/** A closed, rounded path through the points you drew. */
function lassoPath(pts: Pt[]): string {
  const mid = (a: Pt, b: Pt) => `${((a[0] + b[0]) / 2).toFixed(1)},${((a[1] + b[1]) / 2).toFixed(1)}`;
  let d = `M${mid(pts[pts.length - 1], pts[0])}`;
  pts.forEach((p, i) => {
    d += ` Q${p[0].toFixed(1)},${p[1].toFixed(1)} ${mid(p, pts[(i + 1) % pts.length])}`;
  });
  return d + ' Z';
}

type Cut = { d: string; x: number; y: number; w: number; h: number }; // in photo pixels

function Cutter({ photo, onDone }: { photo: Photo; onDone: (c: Cutout | null) => void }) {
  const [tool, setTool] = useState<'free' | 'box'>('free');
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [pts, setPts] = useState<Pt[]>([]);
  const ptsRef = useRef<Pt[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [box, setBox] = useState<[Pt, Pt]>([
    [photo.width * 0.12, photo.height * 0.12],
    [photo.width * 0.88, photo.height * 0.88],
  ]);
  const grab = useRef<{ x: 0 | 1 | null; y: 0 | 1 | null; from: [Pt, Pt] } | null>(null);
  const [cut, setCut] = useState<Cut | null>(null);

  const fit = Math.min(area.w / photo.width, area.h / photo.height) || 0;
  const w = photo.width * fit;
  const h = photo.height * fit;
  const toPhoto = (x: number, y: number): Pt => [
    Math.min(photo.width, Math.max(0, x / fit)),
    Math.min(photo.height, Math.max(0, y / fit)),
  ];

  const lasso = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      ptsRef.current = [toPhoto(e.x, e.y)];
      setDrawing(true);
      setPts(ptsRef.current);
    },
    onUpdate: (e) => {
      const p = toPhoto(e.x, e.y);
      const q = ptsRef.current[ptsRef.current.length - 1];
      if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) < 4 / fit) return;
      ptsRef.current = [...ptsRef.current, p];
      setPts(ptsRef.current);
    },
    onFinalize: () => {
      setDrawing(false);
      if (ptsRef.current.length < 8) setPts([]); // a tap, not a shape
      else Haptics.selectionAsync();
    },
  });

  const crop = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      const near = (v: number, edges: [number, number]): 0 | 1 | null => {
        const d = edges.map((x) => Math.abs(x * fit - v));
        const i = d[0] <= d[1] ? 0 : 1;
        return d[i] < 36 ? i : null;
      };
      grab.current = { x: near(e.x, [box[0][0], box[1][0]]), y: near(e.y, [box[0][1], box[1][1]]), from: box };
    },
    onUpdate: (e) => {
      const g = grab.current;
      if (!g) return;
      const min = 60 / fit;
      const next: [Pt, Pt] = [[...g.from[0]], [...g.from[1]]];
      const slide = (axis: 0 | 1, edge: 0 | 1 | null, d: number, max: number) => {
        const lo = g.from[0][axis];
        const hi = g.from[1][axis];
        if (edge === 0) next[0][axis] = Math.min(hi - min, Math.max(0, lo + d));
        else if (edge === 1) next[1][axis] = Math.max(lo + min, Math.min(max, hi + d));
        else if (g.x === null && g.y === null) {
          const s = Math.min(max - hi, Math.max(-lo, d)); // inside the frame: move all of it
          next[0][axis] = lo + s;
          next[1][axis] = hi + s;
        }
      };
      slide(0, g.x, e.translationX / fit, photo.width);
      slide(1, g.y, e.translationY / fit, photo.height);
      setBox(next);
    },
  });

  const shape = tool === 'box' ? boxPath(...box) : pts.length > 2 ? lassoPath(pts) : '';
  const ready = tool === 'box' || (pts.length >= 8 && !drawing);

  const next = () => {
    const corners = tool === 'box' ? box : pts;
    const xs = corners.map((p) => p[0]);
    const ys = corners.map((p) => p[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    setCut({ d: shape, x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y) });
  };

  return (
    <SafeAreaView style={[StyleSheet.absoluteFill, styles.screen]}>
      <View style={styles.top}>
        <Pressable onPress={() => (cut ? setCut(null) : onDone(null))} hitSlop={12}>
          <Body soft>{cut ? '‹ cut again' : 'cancel'}</Body>
        </Pressable>
        {!cut && (
          <View style={styles.tools}>
            {(['free', 'box'] as const).map((t) => (
              <Pressable key={t} onPress={() => setTool(t)} style={[styles.tool, tool === t && styles.toolOn]}>
                <Text style={[styles.toolText, tool === t && { color: colors.ink }]}>{t === 'free' ? '✂︎ cut out' : '▢ crop'}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      {cut ? (
        <Finished photo={photo} cut={cut} border={tool === 'free'} onDone={onDone} />
      ) : (
        <>
          <View style={styles.stage} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
            {fit > 0 && (
              <GestureDetector key={tool} gesture={tool === 'free' ? lasso : crop}>
                <View style={{ width: w, height: h }} collapsable={false} testID="cutter">
                  <Svg width={w} height={h} viewBox={`0 0 ${photo.width} ${photo.height}`} pointerEvents="none">
                    <SvgImage href={{ uri: photo.uri }} x={0} y={0} width={photo.width} height={photo.height} preserveAspectRatio="none" />
                    {!!shape && (
                      <>
                        {!drawing && (
                          <Path d={`${boxPath([0, 0], [photo.width, photo.height])} ${shape}`} fillRule="evenodd" fill="rgba(58,46,42,0.5)" />
                        )}
                        <Path d={shape} fill="none" stroke={colors.paper} strokeWidth={5 / fit} strokeLinejoin="round" />
                        <Path d={shape} fill="none" stroke={colors.wax} strokeWidth={2 / fit} strokeDasharray={[8 / fit, 6 / fit]} strokeLinejoin="round" />
                      </>
                    )}
                  </Svg>
                  {tool === 'box' &&
                    ([0, 1] as const).flatMap((i) =>
                      ([0, 1] as const).map((j) => (
                        <View key={`${i}${j}`} pointerEvents="none" style={[styles.corner, { left: box[i][0] * fit - 11, top: box[j][1] * fit - 11 }]} />
                      )),
                    )}
                </View>
              </GestureDetector>
            )}
          </View>
          <View style={styles.bottom}>
            <Hand size={23} style={{ textAlign: 'center' }}>
              {tool === 'box' ? 'pull the corners, or drag the whole frame' : ready ? 'lovely. draw again to change it' : 'draw around the part you love'}
            </Hand>
            <PillButton label="snip snip ✂︎" onPress={next} disabled={!ready} />
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

/** Shows the finished sticker. Saving it takes a picture of exactly this drawing, so nothing you cut away is kept. */
function Finished({ photo, cut, border, onDone }: { photo: Photo; cut: Cut; border: boolean; onDone: (c: Cutout | null) => void }) {
  const svg = useRef<Svg>(null);
  const [busy, setBusy] = useState(false);
  const edge = border ? Math.max(cut.w, cut.h) * 0.022 : 0; // the white edge of a paper sticker
  const vw = cut.w + edge * 2;
  const vh = cut.h + edge * 2;
  // Laid out so that the picture is at most STICKER_MAX px long on any screen density.
  const px = Math.min(STICKER_MAX, Math.max(vw, vh)) / PixelRatio.get() / Math.max(vw, vh);

  const keep = async () => {
    setBusy(true);
    try {
      if (Platform.OS === 'web') {
        onDone({ uri: await cutInBrowser(photo, cut, edge), ratio: vh / vw });
        return;
      }
      const png = await new Promise<string>((resolve) => svg.current!.toDataURL(resolve));
      const uri = `data:image/png;base64,${png.replace(/\s/g, '')}`;
      onDone({ uri: await toWebp(uri), ratio: vh / vw });
    } catch (e) {
      console.warn('qpid: cutting failed', e);
      Alert.alert('hmm', 'the scissors slipped. try once more?');
      setBusy(false);
    }
  };

  return (
    <>
      <View style={styles.stage}>
        <View style={styles.sticker}>
          <Svg ref={svg} width={vw * px} height={vh * px} viewBox={`${cut.x - edge} ${cut.y - edge} ${vw} ${vh}`}>
            <Defs>
              <ClipPath id="cut">
                <Path d={cut.d} />
              </ClipPath>
            </Defs>
            {border && <Path d={cut.d} fill="#FFFFFF" stroke="#FFFFFF" strokeWidth={edge * 1.9} strokeLinejoin="round" />}
            <G clipPath="url(#cut)">
              <SvgImage href={{ uri: photo.uri }} x={0} y={0} width={photo.width} height={photo.height} preserveAspectRatio="none" />
            </G>
          </Svg>
        </View>
      </View>
      <View style={styles.bottom}>
        <Hand size={23} style={{ textAlign: 'center' }}>your sticker's ready</Hand>
        <PillButton label={busy ? 'peeling…' : 'stick it in 🌸'} onPress={keep} disabled={busy} />
      </View>
    </>
  );
}

/** The same sticker, drawn on a canvas. A browser leaves the photo out when it turns an SVG into a picture. */
async function cutInBrowser(photo: Photo, cut: Cut, edge: number): Promise<string> {
  const img = new window.Image();
  img.src = photo.uri;
  await img.decode();
  const vw = cut.w + edge * 2;
  const vh = cut.h + edge * 2;
  const k = Math.min(1, STICKER_MAX / Math.max(vw, vh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vw * k));
  canvas.height = Math.max(1, Math.round(vh * k));
  const c = canvas.getContext('2d')!;
  c.scale(k, k);
  c.translate(edge - cut.x, edge - cut.y);
  const shape = new Path2D(cut.d);
  if (edge) {
    c.fillStyle = c.strokeStyle = '#FFFFFF';
    c.lineWidth = edge * 1.9;
    c.lineJoin = 'round';
    c.fill(shape);
    c.stroke(shape);
  }
  c.clip(shape);
  c.drawImage(img, 0, 0, photo.width, photo.height);
  return canvas.toDataURL('image/webp', 0.85); // Safari gives a PNG instead, which works too
}

/** WebP keeps the see-through edges and is far smaller than PNG. If this fails, the PNG is used. */
async function toWebp(png: string): Promise<string> {
  try {
    const img = await ImageManipulator.manipulate(png).renderAsync();
    const out = await img.saveAsync({ format: SaveFormat.WEBP, compress: 0.85, base64: true });
    const data = out.base64?.replace(/^data:[^,]*,/, '').replace(/\s/g, '');
    // "UklGR" is how every WebP file starts. A browser may hand back another format.
    return data?.startsWith('UklGR') ? `data:image/webp;base64,${data}` : png;
  } catch {
    return png;
  }
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(251,245,236,0.7)' },
  screen: { backgroundColor: colors.cream },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingVertical: 10, minHeight: 56 },
  tools: { flexDirection: 'row', backgroundColor: colors.paper, borderRadius: radius.pill, padding: 3, borderWidth: 1, borderColor: colors.line },
  tool: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill },
  toolOn: { backgroundColor: colors.blush },
  toolText: { fontFamily: fonts.uiSemi, fontSize: 13.5, color: colors.inkSoft },
  stage: { flex: 1, margin: 16, alignItems: 'center', justifyContent: 'center' },
  corner: { position: 'absolute', width: 22, height: 22, borderRadius: 11, backgroundColor: colors.paper, borderWidth: 3, borderColor: colors.wax },
  sticker: { padding: 26, borderRadius: radius.l, backgroundColor: '#F3E6D8', transform: [{ rotate: '-3deg' }], ...shadow },
  bottom: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 16, gap: 12 },
});
