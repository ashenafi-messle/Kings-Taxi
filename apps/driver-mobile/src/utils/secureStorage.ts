import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const ACCESS_TOKEN_KEY = 'kt_driver_access_token';
const REFRESH_TOKEN_KEY = 'kt_driver_refresh_token';

// In-memory fallback for environments where browser storage is unavailable
const memoryStore = new Map<string, string>();

async function setSecureItem(key: string, value: string): Promise<void> {
  if (Platform.OS !== 'web') {
    await SecureStore.setItemAsync(key, value);
    return;
  }
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.setItem(key, value);
  } else {
    memoryStore.set(key, value);
  }
}

async function getSecureItem(key: string): Promise<string | null> {
  if (Platform.OS !== 'web') {
    return SecureStore.getItemAsync(key);
  }
  if (typeof sessionStorage !== 'undefined') {
    return sessionStorage.getItem(key);
  }
  return memoryStore.get(key) ?? null;
}

async function deleteSecureItem(key: string): Promise<void> {
  if (Platform.OS !== 'web') {
    await SecureStore.deleteItemAsync(key);
    return;
  }
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem(key);
  }
  memoryStore.delete(key);
}

export const DriverTokenStorage = {
  async saveTokens(accessToken: string, refreshToken: string): Promise<void> {
    await Promise.all([
      setSecureItem(ACCESS_TOKEN_KEY, accessToken),
      setSecureItem(REFRESH_TOKEN_KEY, refreshToken),
    ]);
  },

  async getAccessToken(): Promise<string | null> {
    return getSecureItem(ACCESS_TOKEN_KEY);
  },

  async getRefreshToken(): Promise<string | null> {
    return getSecureItem(REFRESH_TOKEN_KEY);
  },

  async clearTokens(): Promise<void> {
    await Promise.all([
      deleteSecureItem(ACCESS_TOKEN_KEY).catch(() => undefined),
      deleteSecureItem(REFRESH_TOKEN_KEY).catch(() => undefined),
    ]);
  },
};

const REMEMBERED_EMAIL_KEY = 'kt_driver_remembered_email';
const ACTIVE_BG_RIDE_ID_KEY = 'kt_driver_active_bg_ride_id';

export const DriverPreferenceStorage = {
  async getRememberedEmail(): Promise<string> {
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      return localStorage.getItem(REMEMBERED_EMAIL_KEY) || '';
    }
    return (await getSecureItem(REMEMBERED_EMAIL_KEY)) || '';
  },
  async setRememberedEmail(email: string | null): Promise<void> {
    const trimmed = email?.trim() || '';
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      if (trimmed) localStorage.setItem(REMEMBERED_EMAIL_KEY, trimmed);
      else localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      return;
    }
    if (trimmed) await setSecureItem(REMEMBERED_EMAIL_KEY, trimmed);
    else await deleteSecureItem(REMEMBERED_EMAIL_KEY);
  },
  async getActiveBgRideId(): Promise<string | null> {
    return getSecureItem(ACTIVE_BG_RIDE_ID_KEY);
  },
  async setActiveBgRideId(rideId: string | null): Promise<void> {
    if (rideId) await setSecureItem(ACTIVE_BG_RIDE_ID_KEY, rideId);
    else await deleteSecureItem(ACTIVE_BG_RIDE_ID_KEY);
  },
};
