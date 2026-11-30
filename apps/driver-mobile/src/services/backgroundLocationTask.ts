import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { DRIVER_API_ENDPOINTS, resolveApiBaseUrl } from '../config/api';
import { DriverPreferenceStorage, DriverTokenStorage } from '../utils/secureStorage';

export const DRIVER_BG_LOCATION_TASK = 'KINGS_TAXI_DRIVER_BG_LOCATION';

if (Platform.OS !== 'web') {
  TaskManager.defineTask(DRIVER_BG_LOCATION_TASK, async ({ data, error }) => {
    if (error || !data) return;

    const { locations } = data as { locations?: Location.LocationObject[] };
    if (!locations || locations.length === 0) return;

    const [rideId, accessToken] = await Promise.all([
      DriverPreferenceStorage.getActiveBgRideId().catch(() => null),
      DriverTokenStorage.getAccessToken().catch(() => null),
    ]);

    if (!rideId || !accessToken) return;

    const validSamples = locations
      .filter((loc) => {
        const acc = loc.coords.accuracy;
        return acc === null || acc === undefined || acc <= 45;
      })
      .map((loc) => ({
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        accuracy: loc.coords.accuracy ?? 12,
        heading: loc.coords.heading ?? null,
        speed: loc.coords.speed ?? null,
        deviceTimestamp: new Date(loc.timestamp || Date.now()).toISOString(),
      }));

    if (validSamples.length === 0) return;

    try {
      const base = resolveApiBaseUrl().replace(/\/+$/, '');
      const url = `${base}${DRIVER_API_ENDPOINTS.sendTripLocation(rideId)}`;
      await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ samples: validSamples }),
      });
    } catch {
      // Network interruption during background update; foreground queue/sync will reconcile
    }
  });
}

export async function startBackgroundTripTracking(rideId: string): Promise<boolean> {
  if (Platform.OS === 'web' || !rideId) return false;

  try {
    await DriverPreferenceStorage.setActiveBgRideId(rideId);

    const fg = await Location.getForegroundPermissionsAsync();
    if (fg.status !== 'granted') return false;

    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.status !== 'granted') return false;

    const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(DRIVER_BG_LOCATION_TASK);
    if (alreadyStarted) {
      return true;
    }

    await Location.startLocationUpdatesAsync(DRIVER_BG_LOCATION_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 10_000,
      distanceInterval: 10,
      deferredUpdatesInterval: 10_000,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'Kings Taxi • Active Trip',
        notificationBody: 'Live GPS tracking is active for your current journey.',
        notificationColor: '#111214',
        killServiceOnDestroy: false,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function stopBackgroundTripTracking(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await DriverPreferenceStorage.setActiveBgRideId(null).catch(() => null);
    const started = await Location.hasStartedLocationUpdatesAsync(DRIVER_BG_LOCATION_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(DRIVER_BG_LOCATION_TASK);
    }
  } catch {
    // Non-fatal cleanup
  }
}
