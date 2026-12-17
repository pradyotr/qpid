// How many wishes this account may have out at once. The app's phone accounts have 3. The website sets its own (session.web.tsx).
let cap = 3;
export const wishCap = () => cap;
export const setWishCap = (n: number) => {
  cap = n;
};
