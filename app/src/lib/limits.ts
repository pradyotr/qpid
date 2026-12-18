// How many wishes this account may have out at once. The app's phone accounts have 3. The website sets its own (session.web.tsx).
let cap = 3;
export const wishCap = () => cap;
export const setWishCap = (n: number) => {
  cap = n;
};

// Wears the crown: any number of bottles, photos in bottles, and wishes without an end. Set from /v1/me.
let crown = false;
export const hasCrown = () => crown;
export const setBadges = (badges: string[] | undefined) => {
  crown = !!badges?.includes('crown');
};

/** A wish of the crown ends in about 100 years: show it as having no end. */
export const FOREVER_DAYS = 3650;
