// Small secrets kept on this device: the Keychain on iPhone, the Keystore on Android. See keep.web.ts for browsers.
import * as SecureStore from 'expo-secure-store';

const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const getKept = (key: string): Promise<string | null> => SecureStore.getItemAsync(key);
export const keep = (key: string, value: string): Promise<void> => SecureStore.setItemAsync(key, value, opts);
/** Runs `f` alone. A phone has only one copy of the app, so there is nothing to wait for. See keep.web.ts. */
export const alone = <T>(_name: string, f: () => Promise<T>): Promise<T> => f();
export const unkeep = (key: string): Promise<void> => SecureStore.deleteItemAsync(key);
