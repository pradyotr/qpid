import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { router } from 'expo-router';
import { Alert } from '../lib/alert';
import { api, ApiError } from '../lib/api';
import { useSession } from '../lib/session';
import { Body, Card, Hand, PillButton } from '../components/ui';
import { colors, fonts } from '../theme';

export default function Settings() {
  const { signOut } = useSession();

  const leave = () =>
    Alert.alert(
      'leave the shore?',
      'your guest account and all your bottles will be deleted, for you and for the people who wrote in them. this cannot be undone.',
      [
        { text: 'stay', style: 'cancel' },
        {
          text: 'delete everything',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.deleteAccount();
              await signOut();
            } catch (e) {
              Alert.alert('hmm', e instanceof ApiError ? e.message : 'something went wrong');
            }
          },
        },
      ],
    );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.cream }} contentContainerStyle={styles.page}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/shore'))} hitSlop={12} role="button">
        <Body soft>‹ back</Body>
      </Pressable>
      <Hand size={40}>little settings</Hand>
      <Card style={{ gap: 8 }}>
        <Text style={styles.label}>you're a guest</Text>
        <Body>your bottles stay in this browser. if you clear its data or use another one, you can't open them again.</Body>
      </Card>
      <Card style={{ gap: 8 }}>
        <Text style={styles.label}>your privacy, in plain words</Text>
        <Body>
          • a bottle is locked in your browser. only the person who finds it can open it, not qpid.{'\n'}
          • neither of you ever learns who the other is. while a bottle is open, you can see if the other one is here now.{'\n'}
          • if one of you reports a bottle, qpid can read the pages in it.
        </Body>
      </Card>
      <PillButton kind="danger" label="leave & delete everything" onPress={leave} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 620, alignSelf: 'center', padding: 22, gap: 18 },
  label: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.ink },
});
