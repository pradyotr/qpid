// Small secrets kept on this device: the Keychain on iPhone, the Keystore on Android. See keep.web.ts for browsers.
import * as SecureStore from 'expo-secure-store';

const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const getKept = (key: string): Promise<string | null> => SecureStore.getItemAsync(key);
export const keep = (key: string, value: string): Promise<void> => SecureStore.setItemAsync(key, value, opts);
export const unkeep = (key: string): Promise<void> => SecureStore.deleteItemAsync(key);
