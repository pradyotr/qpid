// A browser has no keychain. Only this website can read its own storage, and the content security
// policy (web/Caddyfile) allows no scripts from elsewhere.
export const getKept = async (key: string): Promise<string | null> => localStorage.getItem(key);
export const keep = async (key: string, value: string): Promise<void> => localStorage.setItem(key, value);
export const unkeep = async (key: string): Promise<void> => localStorage.removeItem(key);
