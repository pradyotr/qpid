// Only for the website. Where people can leave a tip: set when it is built (web/Dockerfile), hidden without it.
import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import qrcode from 'qrcode-generator';
import { colors, fonts, radius } from '../theme';
import { Link } from './Form';
import { HeartIcon } from './Heart';
import { Body, Card, PillButton } from './ui';

const UPI_ID = process.env.EXPO_PUBLIC_UPI_ID ?? '';
const UPI_NAME = process.env.EXPO_PUBLIC_UPI_NAME ?? '';
const WORLD = process.env.EXPO_PUBLIC_TIP_URL_WORLD ?? '';
const upi = /^[\w.-]{2,}@[a-z][a-z0-9]+$/i.test(UPI_ID) && !!UPI_NAME;
const world = WORLD.startsWith('https://');

// No amount: people choose it, and apps trust a request without one more.
const UPI_LINK = `upi://pay?pa=${encodeURIComponent(UPI_ID).replace('%40', '@')}&pn=${encodeURIComponent(UPI_NAME)}&tn=${encodeURIComponent('tip for qpid')}&cu=INR`;

export function Tips() {
  if (!upi && !world) return null;
  return (
    <Card style={styles.card}>
      <View style={{ gap: 4 }}>
        <View style={styles.title}>
          <HeartIcon size={17} color={colors.rose} />
          <Text style={styles.label}>help keep qpid afloat</Text>
        </View>
        <Body>it's free, without ads. any amount is lovely.</Body>
      </View>
      {upi && <Upi />}
      {world && <Link label={upi ? 'outside India? tip here' : 'leave a tip'} onPress={() => window.open(WORLD, '_blank', 'noopener')} />}
    </Card>
  );
}

function Upi() {
  const [copied, setCopied] = useState(false);
  const phone = /Android|iPhone|iPad/i.test(navigator.userAgent);
  const copy = () =>
    navigator.clipboard.writeText(UPI_ID).then(
      () => setCopied(true),
      () => window.prompt('the UPI ID:', UPI_ID), // no permission to copy
    );
  // On a phone the buttons come first: the QR code is there for a friend's phone.
  if (phone) {
    return (
      <View style={{ gap: 14 }}>
        <View style={styles.buttons}>
          <PillButton label="open UPI app" onPress={() => window.location.assign(UPI_LINK)} style={styles.half} />
          <PillButton kind="soft" label={copied ? 'copied ✓' : 'copy UPI ID'} onPress={copy} style={styles.half} />
        </View>
        <Text style={styles.small}>app didn't open? copy the ID and pay to it there.</Text>
        <View style={[styles.qr, { alignSelf: 'center' }]}>
          <Qr text={UPI_LINK} size={176} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.upi}>
      <View style={styles.qr}>
        <Qr text={UPI_LINK} size={148} />
      </View>
      <View style={styles.side}>
        <Body>in India, scan this with any UPI app</Body>
        <PillButton kind="soft" label={copied ? 'copied ✓' : 'copy UPI ID'} onPress={copy} style={styles.one} />
      </View>
    </View>
  );
}

/** A QR code, drawn as one shape so that it is sharp at any size. */
function Qr({ text, size }: { text: string; size: number }) {
  const { n, d } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x},${y}h1v1h-1z`;
    return { n, d };
  }, [text]);
  const quiet = 4; // scanners need this much empty space around it
  const all = n + quiet * 2;
  const px = all * Math.ceil(size / all); // whole pixels for each square, or thin lines show between them
  return (
    <View role="img" aria-label="QR code to pay by UPI">
      <Svg width={px} height={px} viewBox={`${-quiet} ${-quiet} ${all} ${all}`}>
        <Rect x={-quiet} y={-quiet} width={all} height={all} fill="#FFFFFF" />
        <Path d={d} fill={colors.ink} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  // A little warmer than the other cards.
  card: { gap: 14, backgroundColor: '#FFF4F1', borderWidth: 1.5, borderColor: colors.blush },
  title: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  label: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.ink },
  upi: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, alignItems: 'center' },
  qr: { borderRadius: radius.m, overflow: 'hidden', borderWidth: 1, borderColor: colors.blush },
  side: { flexGrow: 1, flexBasis: 170, gap: 12 },
  buttons: { flexDirection: 'row', gap: 10 },
  one: { paddingVertical: 12 },
  half: { flex: 1, paddingVertical: 12, paddingHorizontal: 8 },
  small: { fontFamily: fonts.ui, fontSize: 13, lineHeight: 18, color: '#6F6058', textAlign: 'center' },
});
