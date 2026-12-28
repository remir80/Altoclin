import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

const KEYS = {
  ACCESS_TOKEN: 'conectaclin_access_token_v1',
  DEVICE_ID: 'conectaclin_device_id_v1',
  DEVICE_IDENTIFIER: 'conectaclin_device_identifier_v1',
  BIOMETRIC_LOCK: 'conectaclin_biometric_lock_v1',
  API_BASE_URL: 'conectaclin_api_base_url_v1',
} as const;

// Política de Segurança:
// NUNCA persistir prontuários, textos clínicos, transcrições de voz ou PDFs sensíveis em texto claro no dispositivo.
// Apenas credenciais cifradas no Keychain (iOS) / Keystore (Android) e identificador do aparelho.

export async function getOrCreateDeviceIdentifier(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEYS.DEVICE_IDENTIFIER);
  if (existing) return existing;
  const generated = `cc-${Platform.OS}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  await SecureStore.setItemAsync(KEYS.DEVICE_IDENTIFIER, generated);
  return generated;
}

export async function saveSecureToken(accessToken: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.ACCESS_TOKEN, accessToken, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function getSecureToken(): Promise<string | null> {
  return SecureStore.getItemAsync(KEYS.ACCESS_TOKEN);
}

export async function saveRegisteredDeviceId(deviceId: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.DEVICE_ID, deviceId);
}

export async function getRegisteredDeviceId(): Promise<string | null> {
  return SecureStore.getItemAsync(KEYS.DEVICE_ID);
}

export async function setBiometricLockPreference(enabled: boolean): Promise<void> {
  await SecureStore.setItemAsync(KEYS.BIOMETRIC_LOCK, enabled ? '1' : '0');
}

export async function getBiometricLockPreference(): Promise<boolean> {
  const raw = await SecureStore.getItemAsync(KEYS.BIOMETRIC_LOCK);
  return raw === '1';
}

export async function saveCustomApiUrl(url: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.API_BASE_URL, url.trim());
}

export async function getCustomApiUrl(): Promise<string | null> {
  return SecureStore.getItemAsync(KEYS.API_BASE_URL);
}

export async function checkBiometricAvailability(): Promise<{
  supported: boolean;
  enrolled: boolean;
}> {
  try {
    const supported = await LocalAuthentication.hasHardwareAsync();
    const enrolled = supported ? await LocalAuthentication.isEnrolledAsync() : false;
    return { supported, enrolled };
  } catch {
    return { supported: false, enrolled: false };
  }
}

export async function authenticateWithBiometrics(promptMessage: string): Promise<boolean> {
  const { supported, enrolled } = await checkBiometricAvailability();
  if (!supported || !enrolled) {
    return true;
  }
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: 'Cancelar',
    fallbackLabel: 'Usar código do aparelho',
    disableDeviceFallback: false,
  });
  return result.success;
}

export async function wipeLocalSessionOnRemoteRevocation(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEYS.ACCESS_TOKEN),
    SecureStore.deleteItemAsync(KEYS.DEVICE_ID),
  ]);
}
