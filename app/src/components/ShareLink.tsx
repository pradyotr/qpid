import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { linkTo } from '../lib/invite';
import { colors } from '../theme';

const COPY = 'M9 9h10v11H9z M15 9V5H5v11h4';
const DONE = 'M5 12.5l4.5 4.5L19 7.5';
const SHARE = 'M12 15V4 M8 7.5L12 3.5l4 4 M6 11.5H5V20h14v-8.5h-1';

/** What goes with the link. It must stay true for everyone who reads it, so it never says that you wrote to them. */
export const INVITE = "write me a letter on qpid. i can't see it. but if we're ever thinking of each other, qpid tells us both.";

function Round({ label, icon, onPress }: { label: string; icon: string; onPress: () => void }) {
  return (
    <Pressable role="button" aria-label={label} onPress={onPress} hitSlop={4} style={({ pressed }) => [styles.round, pressed && { opacity: 0.6 }]}>
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Path d={icon} fill="none" stroke={colors.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Pressable>
  );
}

/** Copy or share your own link. Never show how often it was opened: that would hint at a wish that is not mutual. */
export function ShareButtons({ username }: { username: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(t);
  }, [copied]);
  const url = linkTo(username);
  const copy = () => navigator.clipboard.writeText(url).then(() => setCopied(true), () => {});
  // Closing the share sheet is an error too, and needs no words.
  const share = () => navigator.share({ text: INVITE, url }).catch(() => {});
  return (
    <View style={styles.row}>
      <Round label={copied ? 'copied' : 'copy my link'} icon={copied ? DONE : COPY} onPress={copy} />
      {'share' in navigator && <Round label="share my profile" icon={SHARE} onPress={share} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6 },
  round: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' },
});
