import { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import type { Me } from '../lib/api';
import { getKept, keep } from '../lib/keep';
import { colors, radius, shadow } from '../theme';
import { Badge } from './Badge';
import { Body, Hand, PillButton } from './ui';

const SEEN = (userId: string) => `qpid.captain.thanked.${userId}`;

/**
 * The captain's hat is given by hand after a tip. This says thank you once, so that the badge doesn't
 * appear next to their name without a word. The notifications also keep a line about it.
 */
export function CaptainThanks({ me }: { me: Me }) {
  const captain = !!me.badges?.includes('captain');
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!captain) return;
    let live = true;
    getKept(SEEN(me.user_id)).then((seen) => live && setShow(!seen));
    return () => {
      live = false;
    };
  }, [captain, me.user_id]);

  if (!show) return null;
  const close = () => {
    setShow(false);
    keep(SEEN(me.user_id), '1');
  };
  return (
    <Animated.View entering={FadeIn.duration(250)} style={styles.shade}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} aria-label="close" />
      <Animated.View entering={ZoomIn.springify().damping(14)} style={styles.card} role="dialog" aria-label="thank you, captain">
        <Badge kind="captain" size={88} />
        <Hand size={38} style={{ textAlign: 'center' }}>thank you, captain!</Hand>
        <Body style={{ textAlign: 'center' }}>
          your tip keeps qpid afloat, free and without ads. as a thank-you, the captain's hat now sits next to your name, for
          everyone who finds your profile.
        </Body>
        <PillButton label="aye aye ⚓" onPress={close} style={{ alignSelf: 'stretch' }} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  shade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(20, 24, 40, 0.45)', alignItems: 'center', justifyContent: 'center', padding: 24, zIndex: 100 },
  card: { width: '100%', maxWidth: 380, backgroundColor: colors.paper, borderRadius: radius.l, padding: 28, gap: 14, alignItems: 'center', ...shadow },
});
