import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Link as RouteLink, router, type Href } from 'expo-router';
import { isDraft, UPDATED } from '../lib/operator';
import { colors, fonts, radius } from '../theme';
import { FormPage, Link } from './Form';
import { Hand } from './ui';

export type Section = { title: string; body: (string | string[])[] };

/** A legal text. A string is a paragraph, a list of strings is a list. */
export function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: Section[] }) {
  return (
    <FormPage wide>
      <Link label="‹ back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Hand size={44}>{title}</Hand>
      {isDraft && (
        <View style={styles.draft}>
          <Text style={styles.strong}>Draft. The name, contact and hosting are not filled in yet, so this page is not ready to publish.</Text>
        </View>
      )}
      <Text style={styles.small}>Last changed on {UPDATED}</Text>
      <Text style={styles.text}>{intro}</Text>
      {sections.map((s) => (
        <View key={s.title} style={{ gap: 10, marginTop: 10 }}>
          <Text role="heading" aria-level={2} style={styles.heading}>{s.title}</Text>
          {s.body.map((b, i) =>
            typeof b === 'string' ? (
              <Text key={i} style={styles.text}>{b}</Text>
            ) : (
              <View key={i} role="list" style={{ gap: 8 }}>
                {b.map((x, j) => (
                  <View key={j} role="listitem" style={styles.item}>
                    <Text style={styles.text}>•</Text>
                    <Text style={[styles.text, { flex: 1 }]}>{x}</Text>
                  </View>
                ))}
              </View>
            ),
          )}
        </View>
      ))}
    </FormPage>
  );
}

const Inline = ({ href, children }: { href: string; children: ReactNode }) => (
  <RouteLink href={href as Href} style={styles.inline}>{children}</RouteLink>
);

/** Goes under every button that makes an account. */
export function Agree({ center }: { center?: boolean }) {
  return (
    <Text style={[styles.small, center && { textAlign: 'center' }]}>
      by continuing you agree to the <Inline href="/terms">terms</Inline> and the <Inline href="/privacy">privacy policy</Inline>
    </Text>
  );
}

const styles = StyleSheet.create({
  heading: { fontFamily: fonts.uiBold, fontSize: 19, color: colors.ink },
  text: { fontFamily: fonts.ui, fontSize: 16, lineHeight: 25, color: colors.ink },
  strong: { fontFamily: fonts.uiBold, fontSize: 15, lineHeight: 22, color: colors.ink },
  small: { fontFamily: fonts.ui, fontSize: 13.5, lineHeight: 20, color: '#6F6058' },
  inline: { textDecorationLine: 'underline', color: colors.ink },
  item: { flexDirection: 'row', gap: 10 },
  draft: { borderWidth: 2, borderColor: colors.wax, borderRadius: radius.m, padding: 14, backgroundColor: colors.paper },
});
