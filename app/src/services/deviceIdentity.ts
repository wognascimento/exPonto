import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const DEVICE_ID_KEY = 'device_identity';
const LEGACY_DEVICE_ID_KEY = '@device_identity';

function newDeviceId(): string {
  return `device-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function getDeviceId(): Promise<string> {
  if (Platform.OS === 'web') {
    const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;

    const legacy = await AsyncStorage.getItem(LEGACY_DEVICE_ID_KEY);
    if (legacy) {
      await AsyncStorage.setItem(DEVICE_ID_KEY, legacy);
      await AsyncStorage.removeItem(LEGACY_DEVICE_ID_KEY);
      return legacy;
    }

    const created = newDeviceId();
    await AsyncStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  }

  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  if (existing) return existing;

  const created = newDeviceId();
  await SecureStore.setItemAsync(DEVICE_ID_KEY, created, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  return created;
}
