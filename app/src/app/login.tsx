// Only on the website: metro.config.js leaves this screen out of the apps.
import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { ApiError } from '../lib/api';
import { afterSignIn } from '../lib/invite';
import { useMe, useSession } from '../lib/session.web';
import { Field, FormPage, Link } from '../components/Form';
import { BotCheckError, useBotCheck } from '../components/BotCheck';
import { Body, Card, Hand, PillButton } from '../components/ui';
import { colors } from '../theme';

/** Sign in, or set a new password with the recovery code. */
export default function Login() {
  const { signIn, recover } = useSession();
  const me = useMe();
  const bots = useBotCheck(false);
  const [lost, setLost] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const ready = username.trim().length >= 3 && (lost ? password.length >= 10 && code.length >= 32 : !!password);

  const go = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      await (lost ? recover(username, code, password, bots.check) : signIn(username, password, bots.check));
      router.replace(afterSignIn());
    } catch (e) {
      setError(e instanceof ApiError || e instanceof BotCheckError ? e.message : 'something went wrong. try again?');
      setBusy(false);
    }
  };

  const turn = () => {
    setLost(!lost);
    setPassword('');
    setError('');
  };

  return (
    <FormPage>
      <Link label="‹ back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Hand size={40}>{lost ? 'a new password' : 'welcome back'}</Hand>
      {me && !me.profile && (
        <Card>
          <Body>you are a guest in this browser. if you sign in to another profile, your guest bottles are gone.</Body>
        </Card>
      )}
      <Field label="username" value={username} onChangeText={setUsername} autoComplete="username" maxLength={30} />
      {lost && <Field label="recovery code" value={code} onChangeText={setCode} autoComplete="off" maxLength={60} hint="the 32 letters and numbers you saved when you made your profile" />}
      <Field
        label={lost ? 'new password' : 'password'}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete={lost ? 'new-password' : 'current-password'}
        hint={lost ? 'at least 10 characters. you will be signed out everywhere else' : undefined}
        onSubmitEditing={go}
      />
      <PillButton label={busy ? 'opening your letters…' : lost ? 'set it and sign in' : 'sign in'} onPress={go} disabled={!ready || busy} />
      {!!error && <Body style={{ color: colors.wax }}>{error}</Body>}
      {bots.view}
      <View style={{ gap: 6 }}>
        <Link label={lost ? 'i remember my password' : 'i forgot my password'} onPress={turn} />
        <Link label="make a profile" onPress={() => router.replace('/join')} />
      </View>
    </FormPage>
  );
}
