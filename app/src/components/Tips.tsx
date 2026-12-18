// Only for the website. Where people can leave a tip: set when it is built (web/Dockerfile), hidden without it.
import { useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import qrcode from 'qrcode-generator';
import { colors, fonts, radius } from '../theme';
import { Link } from './Form';
import { Badge } from './Badge';
import { HeartIcon } from './Heart';
import { Body, Card, PillButton } from './ui';

const UPI_ID = process.env.EXPO_PUBLIC_UPI_ID ?? '';
const UPI_NAME = process.env.EXPO_PUBLIC_UPI_NAME ?? '';
const WORLD = process.env.EXPO_PUBLIC_TIP_URL_WORLD ?? '';
const upi = /^[\w.-]{2,}@[a-z][a-z0-9]+$/i.test(UPI_ID) && !!UPI_NAME;
const world = WORLD.startsWith('https://');

// No amount: people choose it, and apps trust a request without one more.
// The note carries the username, so that the tip can be thanked with the captain's hat.
const payFor = (username?: string) =>
  `pay?pa=${encodeURIComponent(UPI_ID).replace('%40', '@')}&pn=${encodeURIComponent(UPI_NAME)}&tn=${encodeURIComponent(username ? `tip for qpid from @${username}` : 'tip for qpid')}&cu=INR`;

// A plain upi:// link lets the phone choose the app, and an iPhone doesn't ask: it may open WhatsApp.
// So people pick their app, and we open that one. The iPhone links are not published by the apps
// (except Google Pay's), so test them on a phone after changing them. BHIM and Google Pay worked on 2026-12-17.
// The icons are the apps' own, from the Play Store. They belong to those companies.
const APPS = [
  { name: 'BHIM', icon: require('../../assets/upi/bhim.png'), ios: 'bhim://upi/', android: 'in.org.npci.upiapp' },
  { name: 'Google Pay', icon: require('../../assets/upi/gpay.png'), ios: 'gpay://upi/', android: 'com.google.android.apps.nbu.paisa.user' },
  { name: 'PhonePe', icon: require('../../assets/upi/phonepe.png'), ios: 'phonepe://', android: 'com.phonepe.app' },
  { name: 'Paytm', icon: require('../../assets/upi/paytm.png'), ios: 'paytmmp://', android: 'net.one97.paytm' },
];
const ANDROID = /Android/i.test(navigator.userAgent);

/** Opens one app. On Android, without `app`, the phone shows its own list. */
function openApp(pay: string, app?: (typeof APPS)[number]) {
  if (!ANDROID) return window.location.assign(app!.ios + pay);
  const back = encodeURIComponent(window.location.href); // when the app is not installed, stay here
  window.location.assign(`intent://${pay}#Intent;scheme=upi;${app ? `package=${app.android};` : ''}S.browser_fallback_url=${back};end`);
}

/** `username`, if they have a profile, goes into the note of a UPI tip. */
export function Tips({ username }: { username?: string }) {
  if (!upi && !world) return null;
  return (
    <Card style={styles.card}>
      <View style={{ gap: 4 }}>
        <View style={styles.title}>
          <HeartIcon size={17} color={colors.rose} />
          <Text style={styles.label}>help keep qpid afloat</Text>
        </View>
        <Body>it's free, without ads.</Body>
        {!!username && (
          <View style={styles.title}>
            <Badge kind="captain" size={20} />
            <Body soft style={{ flex: 1 }}>tip, and a captain's hat appears next to your name within a day, as a thank-you.</Body>
          </View>
        )}
      </View>
      {upi && <Upi pay={payFor(username)} />}
      {world && <Link label={upi ? 'outside India? tip here' : 'leave a tip'} onPress={() => window.open(WORLD, '_blank', 'noopener')} />}
    </Card>
  );
}

function Upi({ pay }: { pay: string }) {
  const [copied, setCopied] = useState(false);
  const [choosing, setChoosing] = useState(false);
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
          <PillButton label="open UPI app" onPress={() => setChoosing(!choosing)} style={styles.half} />
          <PillButton kind="soft" label={copied ? 'copied ✓' : 'copy UPI ID'} onPress={copy} style={styles.half} />
        </View>
        {choosing && (
          <View style={styles.apps}>
            {APPS.map((a) => (
              <AppButton key={a.name} name={a.name} icon={a.icon} onPress={() => openApp(pay, a)} />
            ))}
            {ANDROID && <AppButton name="more" onPress={() => openApp(pay)} />}
          </View>
        )}
        <Text style={styles.small}>{choosing ? "didn't open? copy the UPI ID" : 'or scan this from another phone'}</Text>
        <View style={[styles.qr, { alignSelf: 'center' }]}>
          <Qr text={`upi://${pay}`} size={176} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.upi}>
      <View style={styles.qr}>
        <Qr text={`upi://${pay}`} size={148} />
      </View>
      <View style={styles.side}>
        <Body>in India, scan this with any UPI app</Body>
        <PillButton kind="soft" label={copied ? 'copied ✓' : 'copy UPI ID'} onPress={copy} style={styles.one} />
      </View>
    </View>
  );
}

/** An app's icon with its name below, like on a home screen. Without an icon: three dots. */
function AppButton({ name, icon, onPress }: { name: string; icon?: ImageSourcePropType; onPress: () => void }) {
  return (
    <Pressable role="button" aria-label={icon ? `pay with ${name}` : 'pay with another app'} onPress={onPress} style={({ pressed }) => [styles.app, pressed && { opacity: 0.6 }]}>
      {icon ? (
        <Image source={icon} style={styles.icon} alt="" />
      ) : (
        <View style={[styles.icon, styles.more]}>
          <Text style={styles.dots}>•••</Text>
        </View>
      )}
      <Text style={styles.appText} numberOfLines={1}>{name}</Text>
    </Pressable>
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
  apps: { flexDirection: 'row', justifyContent: 'space-around' },
  app: { alignItems: 'center', gap: 5, width: 62 },
  icon: { width: 46, height: 46, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.line },
  more: { backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' },
  dots: { fontFamily: fonts.uiBold, fontSize: 13, color: colors.inkSoft },
  appText: { fontFamily: fonts.ui, fontSize: 12, color: '#6F6058' },
  small: { fontFamily: fonts.ui, fontSize: 13, lineHeight: 18, color: '#6F6058', textAlign: 'center' },
});
