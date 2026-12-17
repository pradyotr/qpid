// Only on the website: metro.config.js leaves this screen out of the apps.
import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { api, ApiError } from '../lib/api';
import { useMe, useSession } from '../lib/session.web';
import { Check, Field, FormPage, Link, RecoveryCode } from '../components/Form';
import { BotCheckError, useBotCheck } from '../components/BotCheck';
import { Body, Hand, PillButton } from '../components/ui';
import { colors } from '../theme';

const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Join() {
  const { signUp, setMe } = useSession();
  const me = useMe();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');

  const guest = !!me && !me.profile;
  const bots = useBotCheck(!guest);
  const ready = name.trim() && username.trim().length >= 3 && password.length >= 10 && (adult || guest);

  const go = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      setCode(await signUp(username, name, password, bots.check));
    } catch (e) {
      setError(e instanceof ApiError || e instanceof BotCheckError ? e.message : 'something went wrong. try again?');
      setBusy(false);
    }
  };

  if (code) {
    const done = async () => {
      setMe(await api.me());
      router.replace('/');
    };
    return (
      <FormPage>
        <Hand size={40}>keep this somewhere safe</Hand>
        <Body>
          your password locks your letters, so qpid can't read them, and can't reset it for you. if you forget it, this recovery code
          is the only way back in.
        </Body>
        <RecoveryCode code={code} />
        <Body soft>if you lose the code, you can make a new one in settings. if you lose both the password and the code, your letters are gone for good.</Body>
        <PillButton label="i saved it" onPress={() => done().catch(() => setError("couldn't reach qpid. try again?"))} />
        {!!error && <Body style={{ color: colors.wax }}>{error}</Body>}
      </FormPage>
    );
  }

  return (
    <FormPage>
      <Link label="‹ back" onPress={back} />
      <Hand size={40}>make a profile</Hand>
      <Body>{guest ? 'your bottles come with you. ' : ''}people who know you can find it and write to you. you only find out if you write to them too.</Body>
      <Field label="your name" value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" autoComplete="name" hint="use the name your friends know" />
      <Field label="username" value={username} onChangeText={(t) => setUsername(t.toLowerCase().replace(/[^a-z0-9._]/g, ''))} maxLength={24} autoComplete="username" hint="letters, numbers, dots and underscores. you can't change it later" />
      <Field label="password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" hint="at least 10 characters. it also locks your letters" onSubmitEditing={go} />
      {!guest && <Check on={adult} onChange={setAdult} label="i'm 18 or older" />}
      <PillButton label={busy ? 'making your profile…' : 'make my profile'} onPress={go} disabled={!ready || busy} />
      {!!error && <Body style={{ color: colors.wax }}>{error}</Body>}
      {bots.view}
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Body soft>already have one?</Body>
        <Link label="sign in" onPress={() => router.replace('/login')} />
      </View>
    </FormPage>
  );
}
