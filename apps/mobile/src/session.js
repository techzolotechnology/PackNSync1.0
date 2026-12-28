import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// Only the refresh token is stored (Android Keystore-backed), so a restart
// signs the person back in. The short-lived access token stays in memory.
const KEY = 'pickandsync.refreshToken';
const supported = Platform.OS !== 'web';

let writeQueue = Promise.resolve();
export function saveRefreshToken(token) {
  if (!supported) return Promise.resolve();
  // Serialise writes so an older refresh cannot finish after a newer logout.
  writeQueue = writeQueue.catch(() => {}).then(async () => {
    if (token) await SecureStore.setItemAsync(KEY, token);
    else await SecureStore.deleteItemAsync(KEY);
  }).catch(() => {});
  return writeQueue;
}

export async function loadRefreshToken() {
  if (!supported) return null;
  try {
    await writeQueue;
    return await SecureStore.getItemAsync(KEY);
  } catch {
    return null;
  }
}
