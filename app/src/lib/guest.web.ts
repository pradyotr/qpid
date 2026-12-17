import { useMe } from './session.web';

/** Is this an anonymous account? Call it like a hook. */
export const isGuest = () => !useMe()?.profile;
