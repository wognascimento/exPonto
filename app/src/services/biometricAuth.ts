import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

const OFFLINE_BIOMETRIC_KEY = 'offline_biometric_device_key';

export interface OfflineBiometricResult {
  verified: boolean;
  message?: string;
}

async function ensureOfflineBiometricKey(): Promise<void> {
  const existing = await SecureStore.getItemAsync(OFFLINE_BIOMETRIC_KEY);
  if (existing) return;

  await SecureStore.setItemAsync(OFFLINE_BIOMETRIC_KEY, `${Date.now()}-${Math.random()}`, {
    requireAuthentication: true,
    authenticationPrompt: 'Cadastre a biometria do dispositivo para uso offline',
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function verifyOfflineDeviceBiometric(): Promise<OfflineBiometricResult> {
  if (Platform.OS === 'web') {
    return {
      verified: false,
      message: 'A biometria offline do dispositivo exige Android ou iOS.',
    };
  }

  const secureStoreAvailable = await SecureStore.isAvailableAsync();
  if (!secureStoreAvailable) {
    return {
      verified: false,
      message: 'Armazenamento seguro indisponivel neste dispositivo.',
    };
  }

  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    if (!hasHardware) {
      return {
        verified: false,
        message: 'Este dispositivo não possui biometria disponível.',
      };
    }

    const enrolled = await LocalAuthentication.isEnrolledAsync();
    if (!enrolled) {
      return {
        verified: false,
        message: 'Cadastre Face ID, Touch ID ou biometria Android no dispositivo antes de usar o modo offline.',
      };
    }

    const auth = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Confirme sua biometria para registrar ponto',
      cancelLabel: 'Cancelar',
      disableDeviceFallback: false,
    });

    if (!auth.success) {
      return {
        verified: false,
        message: 'Biometria não confirmada.',
      };
    }

    await ensureOfflineBiometricKey();
    const secret = await SecureStore.getItemAsync(OFFLINE_BIOMETRIC_KEY, {
      requireAuthentication: true,
      authenticationPrompt: 'Autorize o uso seguro do registro offline',
    });

    return secret
      ? { verified: true }
      : { verified: false, message: 'Biometria não confirmada.' };
  } catch {
    return {
      verified: false,
      message: 'Não foi possível validar a biometria do dispositivo.',
    };
  }
}
