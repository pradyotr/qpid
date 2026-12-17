import { useEffect, useState } from 'react';
import { StyleSheet, View, type AlertButton } from 'react-native';
import { Body, Hand, PillButton } from '../components/ui';
import { colors, radius, shadow } from '../theme';

type Question = { title: string; message?: string; buttons: AlertButton[] };

let show: ((q: Question) => void) | null = null;

/** The same call as the Alert of React Native, which does nothing in a browser. */
export const Alert = {
  alert: (title: string, message?: string, buttons?: AlertButton[]) =>
    show?.({ title, message, buttons: buttons?.length ? buttons : [{ text: 'ok' }] }),
};

/** Draws the alerts. Put it once, above everything else. */
export function AlertHost() {
  const [queue, setQueue] = useState<Question[]>([]);
  const q = queue[0];

  useEffect(() => {
    show = (x) => setQueue((all) => [...all, x]);
    return () => {
      show = null;
    };
  }, []);

  const answer = (b?: AlertButton) => {
    setQueue((all) => all.slice(1));
    b?.onPress?.();
  };

  useEffect(() => {
    if (!q) return;
    const before = document.activeElement as HTMLElement | null;
    document.querySelector<HTMLElement>('[role="alertdialog"] button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') answer(q.buttons.find((b) => b.style === 'cancel') ?? (q.buttons.length === 1 ? q.buttons[0] : undefined));
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [q]);

  if (!q) return null;
  // The way out comes last, under the other choices.
  const buttons = [...q.buttons].sort((a, b) => Number(a.style === 'cancel') - Number(b.style === 'cancel'));
  return (
    <View style={styles.back}>
      <View style={styles.box} role="alertdialog" aria-modal aria-label={q.title}>
        <Hand size={30} style={{ textAlign: 'center' }}>{q.title}</Hand>
        {!!q.message && <Body soft style={{ textAlign: 'center', marginBottom: 8 }}>{q.message}</Body>}
        {buttons.map((b, i) => (
          <PillButton
            key={i}
            label={b.text ?? 'ok'}
            kind={b.style === 'destructive' ? 'danger' : b.style === 'cancel' ? 'ghost' : 'soft'}
            onPress={() => answer(b)}
            style={{ paddingVertical: 12 }}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  back: { ...StyleSheet.absoluteFill, zIndex: 100, backgroundColor: 'rgba(58,46,42,0.32)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  box: { width: '100%', maxWidth: 380, backgroundColor: colors.paper, borderRadius: radius.l, padding: 24, gap: 8, ...shadow },
});
