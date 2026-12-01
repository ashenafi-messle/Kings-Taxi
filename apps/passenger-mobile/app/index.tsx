import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../src/stores';
import { colors } from '../src/theme/colors';
import { hasCompletedOnboarding } from '../src/utils/onboardingStorage';

/**
 * Root Application Entrypoint
 *
 * Checks both the local device onboarding flag and persisted auth session
 * before navigating, preventing any login/onboarding flicker.
 */
export default function IndexScreen() {
  const router = useRouter();
  const { loadInitialAuth, isSessionReady, isAuthenticated, token, user } = useAuthStore();
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState(true);

  useEffect(() => {
    let active = true;
    loadInitialAuth();
    hasCompletedOnboarding()
      .then((completed) => {
        if (active) {
          setHasSeenOnboarding(completed);
          setOnboardingChecked(true);
        }
      })
      .catch(() => {
        if (active) {
          setHasSeenOnboarding(true);
          setOnboardingChecked(true);
        }
      });
    return () => {
      active = false;
    };
  }, [loadInitialAuth]);

  useEffect(() => {
    if (!isSessionReady || !onboardingChecked) return;

    if (!hasSeenOnboarding) {
      router.replace('/onboarding');
      return;
    }

    if (isAuthenticated && token && user) {
      router.replace('/(tabs)');
    } else {
      router.replace('/(auth)/login');
    }
  }, [isSessionReady, onboardingChecked, hasSeenOnboarding, isAuthenticated, token, user, router]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={colors.primaryGold} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
