// Only on the website: metro.config.js leaves this screen out of the apps.
import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { api, ApiError, type FoundProfile } from '../lib/api';
import * as db from '../lib/db.web';
import { comeBackTo, usernameIn } from '../lib/invite';
import { useMe } from '../lib/session.web';
import { EnvelopeArt } from '../components/EnvelopeArt';
import { Badges } from '../components/Badge';
import { Avatar, FormPage, Link } from '../components/Form';
import { ShareButtons } from '../components/ShareLink';
import { Body, Hand, PillButton } from '../components/ui';

const home = () => router.replace('/');
const centre = { textAlign: 'center' } as const;
const Centred = (p: ComponentProps<typeof Link>) => <View><Link {...p} /></View>; // a Link alone keeps to the left

/** The page behind a shared link: /@username. It also gets every other address that doesn't exist. */
export default function Handle() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const username = usernameIn(handle);
  const me = useMe();
  return (
    <FormPage>
      <View style={{ alignItems: 'center', gap: 16, paddingTop: 36 }}>
        {!username ? (
          <>
            <Hand size={40} style={centre}>there is nothing here</Hand>
            <PillButton label="go to qpid" onPress={home} />
          </>
        ) : !me?.profile ? (
          <Invitation username={username} guest={!!me} />
        ) : me.profile.username === username ? (
          <>
            <Hand size={40} style={centre}>this is your link</Hand>
            {me.profile.visibility === 'hidden' ? (
              <Body style={centre}>nobody can find you now, so it doesn't work. you can change that in settings.</Body>
            ) : (
              <>
                <Body style={centre}>put it in your bio, or send it to friends. whoever opens it can write to you. you only find out if you write to them too.</Body>
                <ShareButtons username={username} />
              </>
            )}
            <Centred label="go to my letters" onPress={home} />
          </>
        ) : (
          <Found key={username} username={username} />
        )}
      </View>
    </FormPage>
  );
}

/**
 * For someone without a profile. It shows only what the address says, and never asks the server: a page that
 * shows more while signed out would tell people that they are blocked, and let anyone collect profiles.
 */
function Invitation({ username, guest }: { username: string; guest: boolean }) {
  const go = (to: '/join' | '/login') => {
    comeBackTo(username);
    router.push(to);
  };
  return (
    <>
      <EnvelopeArt state="diary" width={150} />
      <Hand size={40} style={centre}>{`write to @${username}`}</Hand>
      <Body style={centre}>they won't see it. but if they ever write to you too, qpid tells you both: you're thinking of each other.</Body>
      <PillButton label="make a profile to write" onPress={() => go('/join')} />
      <Centred label="i already have one" onPress={() => go('/login')} />
      <Centred label="how qpid works" onPress={() => router.push('/how')} />
      {guest && <Centred label="back to the shore" onPress={home} />}
    </>
  );
}

function Found({ username }: { username: string }) {
  const [profile, setProfile] = useState<FoundProfile | null>();
  const [error, setError] = useState('');

  const look = useCallback(async () => {
    setError('');
    try {
      const { profiles } = await api.searchProfiles(`@${username}`);
      setProfile(profiles.find((p) => p.username === username) ?? null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "couldn't reach qpid. try again?");
    }
  }, [username]);
  useEffect(() => {
    look();
  }, [look]);

  if (error) {
    return (
      <>
        <Body style={centre}>{error}</Body>
        <PillButton kind="soft" label="try again" onPress={look} />
      </>
    );
  }
  if (profile === undefined) return <Body soft>looking…</Body>;
  if (!profile) {
    return (
      <>
        <Hand size={40} style={centre}>{`no @${username} here`}</Hand>
        <Body style={centre}>you can still write to just a name, and find their profile later.</Body>
        <PillButton label="write to someone" onPress={() => router.replace('/pick')} />
        <Centred label="go to my letters" onPress={home} />
      </>
    );
  }
  const write = async () => {
    const person = await db.ensureProfile(profile.display_name, { id: profile.id, username, picture: profile.picture });
    router.replace(`/write/${person.ref}`);
  };
  return (
    <>
      <Avatar name={profile.display_name} picture={profile.picture} size={104} />
      <View style={{ alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
          <Hand size={40} style={centre}>{profile.display_name}</Hand>
          <Badges list={profile.badges} size={26} />
        </View>
        <Body soft>@{username}</Body>
      </View>
      {!!profile.bio && <Body style={centre}>{profile.bio}</Body>}
      <PillButton label="✎  write a letter" onPress={write} />
      <Body soft style={centre}>they won't know that you opened this page, or that you wrote.</Body>
      <Centred label="go to my letters" onPress={home} />
    </>
  );
}
