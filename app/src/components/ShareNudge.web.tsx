import { View } from 'react-native';
import { useMe } from '../lib/session.web';
import { ShareButtons } from './ShareLink';
import { Body } from './ui';

/** Whether ShareNudge shows anything: only for a profile that people can find. */
export function useCanShare() {
  const profile = useMe()?.profile;
  return !!profile && profile.visibility !== 'hidden';
}

/**
 * A match needs the other person on qpid, so ask the writer to put their link where people who know them look.
 * It asks for a bio or a story, not a message to the person: that would tell them about the wish.
 */
export function ShareNudge({ compact }: { compact?: boolean }) {
  const profile = useMe()?.profile;
  if (!profile || profile.visibility === 'hidden') return null;
  return (
    <View style={{ alignItems: 'center', gap: 8 }}>
      <Body soft style={{ textAlign: 'center', fontSize: compact ? 13.5 : 15, lineHeight: compact ? 19 : 22, maxWidth: 420 }}>
        {compact
          ? 'they might not have found qpid yet. put your link in your bio or story.'
          : "they might not have found qpid yet. put your link in your bio or story, so the people who think of you can find you. nobody learns who it's for."}
      </Body>
      <ShareButtons username={profile.username} />
    </View>
  );
}
