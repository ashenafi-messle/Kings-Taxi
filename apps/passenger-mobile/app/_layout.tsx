import React, { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { theme } from '../src/theme';
import { useSettingsStore, useAuthStore, useRideStore } from '../src/stores';
import { ErrorBoundary } from '../src/components';
import '../src/i18n';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 10, // 10 minutes cache garbage collection to release RAM
      refetchOnWindowFocus: false, // Prevent redundant background fetches and memory spikes
    },
  },
});

export default function RootLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const initSettings = useSettingsStore((state) => state.initSettings);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const token = useAuthStore((state) => state.token);
  const currentRideId = useRideStore((state) => state.currentRide?.id);
  const currentRideStatus = useRideStore((state) => state.currentRide?.status);
  const lastAutoNavRideRef = useRef<string | null>(null);

  useEffect(() => {
    initSettings().catch((err) => {
      console.warn('Failed to restore language settings:', err);
    });
    useAuthStore.getState().loadInitialAuth().catch(() => null);

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        const auth = useAuthStore.getState();
        if (auth.isAuthenticated && auth.token) {
          useRideStore.getState().syncRideState().catch(() => null);
        }
      }
    });
    return () => sub.remove();
  }, [initSettings]);

  // Restore active trip screen automatically if a trip is started while passenger is on another screen
  useEffect(() => {
    if (!isAuthenticated || !token) return;
    useRideStore.getState().syncRideState().catch(() => null);
  }, [isAuthenticated, token]);

  useEffect(() => {
    if (!isAuthenticated || !token || !currentRideId) return;
    const isStarted = currentRideStatus === 'TRIP_STARTED' || currentRideStatus === 'IN_PROGRESS';
    if (!isStarted) return;
    if (pathname === '/rides/active' || pathname === '/payments/checkout' || pathname === '/rides/receipt') {
      return;
    }
    const navKey = `${currentRideId}:${currentRideStatus}`;
    if (lastAutoNavRideRef.current === navKey) return;
    lastAutoNavRideRef.current = navKey;
    router.replace('/rides/active');
  }, [isAuthenticated, token, currentRideId, currentRideStatus, pathname, router]);

  // Web accessibility focus guard: prevents "Blocked aria-hidden on an element because its descendant retained focus"
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
      const handleBlurHidden = () => {
        if (document.activeElement && document.activeElement instanceof HTMLElement) {
          if (document.activeElement.closest('[aria-hidden="true"]')) {
            document.activeElement.blur();
          }
        }
      };

      window.addEventListener('popstate', handleBlurHidden);
      window.addEventListener('hashchange', handleBlurHidden);

      let observer: MutationObserver | null = null;
      try {
        observer = new MutationObserver(() => {
          handleBlurHidden();
        });
        observer.observe(document.body, {
          attributes: true,
          subtree: true,
          attributeFilter: ['aria-hidden'],
        });
      } catch {}

      return () => {
        window.removeEventListener('popstate', handleBlurHidden);
        window.removeEventListener('hashchange', handleBlurHidden);
        if (observer) observer.disconnect();
      };
    }
  }, []);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" backgroundColor={theme.colors.surface} />
        <ErrorBoundary>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { flex: 1, backgroundColor: theme.colors.background },
              animation: 'slide_from_right',
            }}
          >
            <Stack.Screen name="index" />
            <Stack.Screen
              name="onboarding"
              options={{ animation: 'fade', gestureEnabled: false }}
            />
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="rides/book"
              options={{ presentation: 'card', animation: 'slide_from_bottom' }}
            />
            <Stack.Screen
              name="rides/active"
              options={{ presentation: 'card', animation: 'fade' }}
            />
            <Stack.Screen
              name="rides/receipt"
              options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
            />
            <Stack.Screen
              name="hotels/[id]"
              options={{ presentation: 'card' }}
            />
            <Stack.Screen
              name="hotels/reserve"
              options={{ presentation: 'modal' }}
            />
            <Stack.Screen
              name="heritage/[id]"
              options={{ presentation: 'card' }}
            />
            <Stack.Screen
              name="payments/checkout"
              options={{ presentation: 'modal' }}
            />
            <Stack.Screen
              name="payments/callback"
              options={{ presentation: 'modal', animation: 'fade' }}
            />
            <Stack.Screen
              name="support/index"
              options={{ presentation: 'card' }}
            />
            <Stack.Screen
              name="support/create"
              options={{ presentation: 'card' }}
            />
            <Stack.Screen
              name="support/[id]"
              options={{ presentation: 'card' }}
            />
            <Stack.Screen
              name="legal/terms"
              options={{ presentation: 'card' }}
            />
            <Stack.Screen
              name="legal/privacy"
              options={{ presentation: 'card' }}
            />
            <Stack.Screen
              name="settings/language"
              options={{ presentation: 'card' }}
            />
            <Stack.Screen
              name="profile/about"
              options={{ presentation: 'card', animation: 'slide_from_right' }}
            />
          </Stack>
        </ErrorBoundary>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

export { ErrorBoundary };
