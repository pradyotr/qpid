import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { getLocales } from 'expo-localization';

/** Converts a number to E.164 (+919876543210). Returns null if it isn't a valid number. */
export function normalize(raw: string, defaultCountry?: CountryCode): string | null {
  const p = parsePhoneNumberFromString(raw, defaultCountry);
  return p && p.isValid() ? p.number : null;
}

export function countryOf(e164: string | null | undefined): CountryCode | undefined {
  if (!e164) return undefined;
  return parsePhoneNumberFromString(e164)?.country;
}

export function pretty(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}

/** The device's region. It is only a guess, used to read numbers typed without a country code. */
export function deviceCountry(): CountryCode | undefined {
  const code = getLocales()[0]?.regionCode;
  return (code ?? undefined) as CountryCode | undefined;
}
