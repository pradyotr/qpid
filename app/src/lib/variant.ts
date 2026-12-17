// Which of the two apps this is. See app.config.js.
// Write process.env.EXPO_PUBLIC_VARIANT in full: Expo replaces exactly that text at build time.

/** The testing app. False in the published app. */
export const LAB = process.env.EXPO_PUBLIC_VARIANT !== 'store';

// Features that are not approved for the published app yet. To publish one, set it to true here,
// and allow it on the production server and in metro.config.js too.

/** Messages in a bottle. They need moderation first. */
export const BOTTLES = LAB;
