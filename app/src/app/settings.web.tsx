import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Alert } from '../lib/alert';
import { api, ApiError, type Me } from '../lib/api';
import { useMe, useSession } from '../lib/session.web';
import { onSyncState, push, type SyncState } from '../lib/vault.web';
import { Avatar, Field, FormPage, Link, RecoveryCode } from '../components/Form';
import { Body, Card, Hand, PillButton } from '../components/ui';
import { colors, fonts, radius } from '../theme';

const words = (e: unknown) => (e instanceof ApiError ? e.message : 'something went wrong');

export default function Settings() {
  const me = useMe();
  const { signOut } = useSession();
  if (!me) return null;

  const remove = () =>
    Alert.alert(
      me.profile ? 'delete everything?' : 'leave the shore?',
      `your ${me.profile ? 'profile, letters, wishes' : 'guest account'} and all your bottles and notebooks will be deleted, for you and for the people who wrote in them. this cannot be undone.`,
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
              Alert.alert('hmm', words(e));
            }
          },
        },
      ],
    );

  return (
    <FormPage>
      <Link label="‹ back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Hand size={40}>little settings</Hand>
      {me.profile ? (
        <>
          <Profile profile={me.profile} />
          <Wishes me={me} />
          <Diary />
          <Password />
          <NewCode />
        </>
      ) : (
        <Card style={{ gap: 10 }}>
          <Text style={styles.label}>you're a guest</Text>
          <Body>your bottles stay in this browser. make a profile to keep them, and to write to people you know.</Body>
          <PillButton kind="soft" label="make a profile" onPress={() => router.push('/join')} />
          <Link label="i already have one" onPress={() => router.push('/login')} />
        </Card>
      )}
      <Card style={{ gap: 8 }}>
        <Text style={styles.label}>your privacy, in plain words</Text>
        <Body>
          {me.profile
            ? "• your letters are locked in your browser. qpid keeps a copy that it can't open.\n• nobody learns that you wrote or wished, unless you both did.\n• your profile is public, as far as you choose above.\n"
            : ''}
          • a bottle is locked in your browser. only the person who finds it can open it, not qpid.{'\n'}
          • the two of you never learn who the other is. while a bottle is open, you can see if the other one is here now.{'\n'}
          • if one of you reports a bottle, qpid can read the pages in it.
        </Body>
      </Card>
      <View style={{ flexDirection: 'row', gap: 20 }}>
        <Link label="terms" onPress={() => router.push('/terms')} />
        <Link label="privacy policy" onPress={() => router.push('/privacy')} />
      </View>
      <Tips />
      <PillButton kind="danger" label={me.profile ? 'delete my account & letters' : 'leave & delete everything'} onPress={remove} />
    </FormPage>
  );
}

const WHO = [
  ['everyone', 'everyone', 'people find you by your name or username'],
  ['link', 'only with my username', 'people must type your exact username'],
  ['hidden', 'nobody', "you don't show up at all. people who saved you before won't notice"],
] as const;

function Profile({ profile }: { profile: NonNullable<Me['profile']> }) {
  const { setMe } = useSession();
  const [name, setName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio);
  const [busy, setBusy] = useState(false);

  const run = async (f: () => Promise<Me>) => {
    setBusy(true);
    try {
      setMe(await f());
    } catch (e) {
      Alert.alert('hmm', words(e));
    } finally {
      setBusy(false);
    }
  };
  const choose = async () => {
    const file = await askForPicture();
    if (file) await run(() => api.putPicture(file));
  };
  const changed = name.trim() !== profile.display_name || bio.trim() !== profile.bio;

  return (
    <Card style={{ gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Avatar name={profile.display_name} picture={profile.picture} size={72} />
        <View style={{ flex: 1 }}>
          <Hand size={28}>{profile.display_name}</Hand>
          <Body soft>@{profile.username}</Body>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 18 }}>
        <Link label={profile.picture ? 'change picture' : 'add a picture'} onPress={choose} />
        {!!profile.picture && <Link label="remove it" onPress={() => run(api.removePicture)} />}
      </View>
      <Field label="name" value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" />
      <Field label="a few words about you" value={bio} onChangeText={setBio} maxLength={160} placeholder="optional" placeholderTextColor="#75665E" />
      {changed && <PillButton kind="soft" label="save" disabled={busy || !name.trim()} onPress={() => run(() => api.patchMe({ display_name: name, bio }))} />}
      <Text style={styles.label}>who can find me?</Text>
      <View role="radiogroup" style={{ gap: 8 }}>
        {WHO.map(([value, label, hint]) => {
          const on = profile.visibility === value;
          return (
            <Pressable key={value} role="radio" aria-checked={on} disabled={busy} onPress={() => run(() => api.patchMe({ visibility: value }))} style={[styles.choice, on && styles.choiceOn]}>
              <Text style={styles.label}>{label}</Text>
              <Text style={styles.hint}>{hint}</Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

/** How many wishes this profile has, and how to get more. */
function Wishes({ me }: { me: Me }) {
  const { setMe } = useSession();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await f();
    } catch (e) {
      setError(words(e));
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    run(async () => {
      await api.startEmail(email.trim());
      setSent(email.trim());
      setCode('');
    });
  const verify = () =>
    run(async () => {
      setMe(await api.verifyEmail(code.trim()));
    });

  if (me.level === 'verified') {
    return (
      <Card style={{ gap: 8 }}>
        <Text style={styles.label}>your wishes</Text>
        <Body>you can have {me.wish_cap} wishes out at a time, for {me.match_window_days} days each. your email is verified ✓</Body>
      </Card>
    );
  }
  return (
    <Card style={{ gap: 14 }}>
      <Text style={styles.label}>your wishes</Text>
      <Body>
        you can have 1 wish out at a time, for {me.match_window_days} days. verify your email, and you can have 3, for 30 days each.
      </Body>
      {sent ? (
        <>
          <Field
            label={`the code we sent to ${sent}`}
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
            maxLength={6}
            inputMode="numeric"
            autoComplete="one-time-code"
            hint="it works for 15 minutes. look in your spam folder too"
            onSubmitEditing={verify}
          />
          <PillButton label={busy ? 'checking…' : 'verify'} onPress={verify} disabled={busy || code.length !== 6} />
          <Link label="use another email, or send it again" onPress={() => setSent('')} />
        </>
      ) : (
        <>
          <Field
            label="email"
            value={email}
            onChangeText={setEmail}
            inputMode="email"
            autoComplete="email"
            hint="only for this code. qpid doesn't keep your address"
            onSubmitEditing={send}
          />
          <PillButton kind="soft" label={busy ? 'sending…' : 'send me a code'} onPress={send} disabled={busy || !email.includes('@')} />
        </>
      )}
      {!!error && <Body style={{ color: colors.wax }}>{error}</Body>}
    </Card>
  );
}

// Pages where people can leave a tip. They are set when the website is built, and the card is hidden without them.
const TIPS = [
  { label: 'tip with UPI (India)', url: process.env.EXPO_PUBLIC_TIP_URL_INDIA },
  { label: 'tip from anywhere else', url: process.env.EXPO_PUBLIC_TIP_URL_WORLD },
].filter((t) => t.url?.startsWith('https://'));

function Tips() {
  if (!TIPS.length) return null;
  return (
    <Card style={{ gap: 10 }}>
      <Text style={styles.label}>keep qpid afloat</Text>
      <Body>qpid is free, without ads. if it brought you something good, you can help to pay for the server.</Body>
      {TIPS.map((t) => (
        <Link key={t.label} label={t.label} onPress={() => window.open(t.url, '_blank', 'noopener')} />
      ))}
    </Card>
  );
}

/** Are the letters safe on the server too? Also the place to sign out, because that empties this browser. */
function Diary() {
  const { signOut } = useSession();
  const [sync, setSync] = useState<SyncState>({ waiting: 0, problem: null });
  useEffect(() => onSyncState(setSync), []);

  const leave = async () => {
    await push().catch(() => {});
    const go = async () => {
      await api.logout().catch(() => {});
      await signOut();
    };
    let left = 0;
    onSyncState((s) => (left = s.waiting))();
    if (!left) return go();
    Alert.alert('some letters are only here', `${left} ${left === 1 ? 'change has' : 'changes have'} not been saved to your account yet. if you sign out now, they are gone.`, [
      { text: 'stay', style: 'cancel' },
      { text: 'sign out anyway', style: 'destructive', onPress: go },
    ]);
  };

  return (
    <Card style={{ gap: 10 }}>
      <Text style={styles.label}>your letters</Text>
      <Body>
        {sync.waiting
          ? `${sync.waiting} ${sync.waiting === 1 ? 'change is' : 'changes are'} still on the way.${sync.problem ? ` ${sync.problem}` : ''}`
          : 'all saved and locked. sign in on another device to read them there.'}
      </Body>
      <PillButton kind="soft" label="sign out of this browser" onPress={leave} />
    </Card>
  );
}

function Password() {
  const { changePassword } = useSession();
  const [open, setOpen] = useState(false);
  const [old, setOld] = useState('');
  const [fresh, setFresh] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    try {
      await changePassword(old, fresh);
      setOpen(false);
      Alert.alert('done', 'your new password works now. you are signed out everywhere else, and your recovery code is the same.');
    } catch (e) {
      Alert.alert('hmm', words(e));
    } finally {
      setBusy(false);
      setOld('');
      setFresh('');
    }
  };
  if (!open) return <Link label="change my password" onPress={() => setOpen(true)} />;
  return (
    <Card style={{ gap: 14 }}>
      <Field label="password now" value={old} onChangeText={setOld} secureTextEntry autoComplete="current-password" />
      <Field label="new password" value={fresh} onChangeText={setFresh} secureTextEntry autoComplete="new-password" hint="at least 10 characters" />
      <PillButton label={busy ? 'changing…' : 'change it'} onPress={go} disabled={busy || !old || fresh.length < 10} />
    </Card>
  );
}

/** For someone who lost the recovery code but still knows the password. */
function NewCode() {
  const { newCode } = useSession();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    try {
      setCode(await newCode(password));
    } catch (e) {
      Alert.alert('hmm', words(e));
    } finally {
      setBusy(false);
      setPassword('');
    }
  };
  if (!open) return <Link label="make a new recovery code" onPress={() => setOpen(true)} />;
  return (
    <Card style={{ gap: 14 }}>
      {code ? (
        <>
          <Body>keep this somewhere safe. the old code no longer works, and you are signed out everywhere else.</Body>
          <RecoveryCode code={code} />
        </>
      ) : (
        <>
          <Field label="your password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" onSubmitEditing={go} />
          <PillButton label={busy ? 'making it…' : 'make a new code'} onPress={go} disabled={busy || !password} />
        </>
      )}
    </Card>
  );
}

/** Lets you choose a photo, and cuts a square out of its middle. Only that small copy leaves the browser. */
function askForPicture(): Promise<Blob | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.oncancel = () => resolve(null);
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        const img = await createImageBitmap(file);
        const side = Math.min(img.width, img.height);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 512;
        const c = canvas.getContext('2d')!;
        c.fillStyle = colors.paper;
        c.fillRect(0, 0, 512, 512);
        c.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 512, 512);
        canvas.toBlob(resolve, 'image/jpeg', 0.9);
      } catch {
        Alert.alert('hmm', "that picture couldn't be opened. try another one?");
        resolve(null);
      }
    };
    input.click();
  });
}

const styles = StyleSheet.create({
  label: { fontFamily: fonts.uiBold, fontSize: 15, color: colors.ink },
  hint: { fontFamily: fonts.ui, fontSize: 13, lineHeight: 18, color: '#6F6058' },
  choice: { borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.m, paddingHorizontal: 14, paddingVertical: 10 },
  choiceOn: { borderColor: colors.wax, backgroundColor: '#FFF5F3' },
});
