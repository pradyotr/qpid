// Who runs this website. Set when it is built (web/Dockerfile). The legal pages show a warning until all are there.
export const OPERATOR = process.env.EXPO_PUBLIC_OPERATOR || '[name of the operator]';
export const CONTACT = process.env.EXPO_PUBLIC_CONTACT_EMAIL || '[contact email]';
export const HOSTING = process.env.EXPO_PUBLIC_HOSTING || '[hosting company and country]';
export const COUNTRY = 'India'; // whose law applies
export const UPDATED = '18 December 2026'; // change it with every change of the texts

export const isDraft = [OPERATOR, CONTACT, HOSTING].some((x) => x.startsWith('['));
