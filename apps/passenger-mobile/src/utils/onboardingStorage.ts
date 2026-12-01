import AsyncStorage from '@react-native-async-storage/async-storage';

export const ONBOARDING_COMPLETED_STORAGE_KEY = 'kings_taxi_passenger_onboarding_completed_v1';

/**
 * Checks whether first-install onboarding has already been completed on this device.
 * Independent of user authentication state so logout/login never re-triggers onboarding.
 */
export async function hasCompletedOnboarding(): Promise<boolean> {
  try {
    const value = await AsyncStorage.getItem(ONBOARDING_COMPLETED_STORAGE_KEY);
    return value === 'true';
  } catch {
    return false;
  }
}

/**
 * Permanently marks first-install onboarding as completed on this device.
 */
export async function markOnboardingCompleted(): Promise<void> {
  try {
    await AsyncStorage.setItem(ONBOARDING_COMPLETED_STORAGE_KEY, 'true');
  } catch {
    // Non-fatal storage error; navigation still proceeds
  }
}

export async function resetOnboardingStatus(): Promise<void> {
  try {
    await AsyncStorage.removeItem(ONBOARDING_COMPLETED_STORAGE_KEY);
  } catch {
    // Non-fatal
  }
}
