import { create } from 'zustand';
import {
  ActiveTripSession,
  AuthSession,
  CompletedTripSummary,
  DriverLanguage,
  DriverProfile,
  GeoPoint,
  RideCategory,
  RideItem,
  RideStatus,
} from '../types/driver.types';
import { logoutDriver } from '../services/driverAuthService';
import { registerSessionExpiredHandler } from '../services/apiClient';
import { DriverPreferenceStorage, DriverTokenStorage } from '../utils/secureStorage';
import {
  startBackgroundTripTracking,
  stopBackgroundTripTracking,
} from '../services/backgroundLocationTask';
import {
  BackendRideRequestDto,
  driverRideService,
  GpsSamplePayload,
  TripTrackingDto,
} from '../services/driverRideService';
import { driverSocketClient } from '../services/driverSocketService';

let queuedGpsSamples: GpsSamplePayload[] = [];
let isFlushingGps = false;
let driverColdStartCleared = false;

function mapTrackingToActiveTrip(t: TripTrackingDto): ActiveTripSession {
  const startedAtMs = t.startedAt ? new Date(t.startedAt).getTime() : Date.now();
  return {
    rideId: t.rideId,
    startedAtMs,
    elapsedSeconds: t.durationSeconds || Math.max(0, Math.round((Date.now() - startedAtMs) / 1000)),
    distanceMeters: t.distanceMeters || 0,
    trackingQuality: t.trackingQuality || 'GOOD',
    latestLocation: t.latestLocation
      ? { latitude: t.latestLocation.latitude, longitude: t.latestLocation.longitude }
      : null,
    trail: t.trail || [],
    fareBreakdown: t.fareBreakdown || null,
    pendingSamplesCount: queuedGpsSamples.length,
  };
}

function mapBackendStatus(status: string): RideStatus {
  switch (status) {
    case 'REQUESTED':
      return 'PENDING';
    case 'DRIVER_ASSIGNED':
    case 'DRIVER_ARRIVING':
    case 'DRIVER_ARRIVED':
      return 'CONFIRMED';
    case 'TRIP_STARTED':
      return 'IN_PROGRESS';
    case 'TRIP_COMPLETED':
      return 'COMPLETED';
    case 'REJECTED':
      return 'REJECTED';
    case 'EXPIRED':
      return 'EXPIRED';
    case 'CANCELLED':
    default:
      return 'CANCELLED';
  }
}

function mapDtoToRideItem(dto: BackendRideRequestDto): RideItem {
  const created = new Date(dto.createdAt);
  const dateStr = created.toLocaleDateString();
  const timeStr = created.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return {
    id: dto.id,
    referenceCode: dto.bookingReference,
    passengerName: dto.passengerName || 'Passenger',
    passengerPhone: dto.passengerContactPhone || 'Not provided',
    passengerAvatar:
      dto.passengerAvatar ||
      `https://ui-avatars.com/api/?name=${encodeURIComponent(dto.passengerName || 'Passenger')}&background=E5E7EB&color=111111&size=96`,
    pickupLocation: dto.pickupLocation,
    destination: dto.destinationLocation || 'On-Demand Ride',
    requestedService: dto.subcityName ? `On-Demand (${dto.subcityName})` : 'On-Demand Ride',
    subcityName: dto.subcityName,
    expiresAt: dto.expiresAt,
    requestDate: dateStr,
    requestTime: timeStr,
    estimatedDistanceKm: 0,
    estimatedDurationMin: 0,
    estimatedPriceETB: 0,
    status: mapBackendStatus(dto.status),
    notes: dto.additionalInstructions || undefined,
    completedAt: dto.acceptedAt || dto.cancelledAt || dto.rejectedAt || undefined,
  };
}

function upsertRideList(existing: RideItem[], incoming: RideItem): RideItem[] {
  const idx = existing.findIndex((r) => r.id === incoming.id);
  if (idx === -1) {
    return [incoming, ...existing];
  }
  const next = [...existing];
  next[idx] = incoming;
  return next;
}

interface DriverStoreState {
  auth: AuthSession;
  isRestoringSession: boolean;
  profile: DriverProfile | null;
  isOnline: boolean;
  isAvailabilityLoading: boolean;
  availabilityError: string | null;
  isSocketConnected: boolean;
  isSyncingRides: boolean;
  ridesError: string | null;
  selectedRideTab: RideCategory;
  rides: RideItem[];
  activeTrip: ActiveTripSession | null;
  lastCompletedTripSummary: CompletedTripSummary | null;
  earningsInvalidationVersion: number;
  rememberedIdentifier: string;
  isRemembered: boolean;
  language: DriverLanguage;
  pushAlertsEnabled: boolean;
  soundAlertsEnabled: boolean;

  restoreSession: () => Promise<void>;
  setRememberedIdentifier: (identifier: string, remember: boolean) => Promise<void>;
  loginSuccess: (profile: DriverProfile, identifierUsed: string) => void;
  updateProfileAvatar: (avatarUrl: string | null) => void;
  logout: () => Promise<void>;
  toggleAvailability: () => Promise<void>;
  syncDriverState: () => Promise<void>;
  connectRealtime: () => Promise<void>;
  disconnectRealtime: () => void;
  setSelectedRideTab: (tab: RideCategory) => void;
  acceptRideRequest: (rideId: string) => Promise<{ ok: boolean; error?: string }>;
  rejectRideRequest: (rideId: string, reason?: string) => Promise<{ ok: boolean; error?: string }>;
  startTrip: (
    rideId: string,
    coords: { latitude: number; longitude: number; accuracy?: number }
  ) => Promise<{ ok: boolean; error?: string }>;
  submitGpsSample: (rideId: string, sample: GpsSamplePayload) => Promise<void>;
  syncActiveTrip: (rideId: string) => Promise<void>;
  fetchActiveTripRoute: (
    rideId: string,
    coords?: { startLatitude?: number; startLongitude?: number; endLatitude?: number; endLongitude?: number }
  ) => Promise<void>;
  endActiveTrip: (
    finalCoords?: { latitude: number; longitude: number; accuracy?: number }
  ) => Promise<{ ok: boolean; rideId?: string; error?: string }>;
  clearCompletedTripSummary: () => void;
  invalidateEarnings: () => void;
  submitRidePayment: (rideId: string, institutionName: string, transactionReference: string) => void;
  completeCheckout: (rideId: string) => void;
  setLanguage: (lang: DriverLanguage) => void;
  togglePushAlerts: () => void;
  toggleSoundAlerts: () => void;
}

export const useDriverStore = create<DriverStoreState>((set, get) => ({
  auth: {
    isAuthenticated: false,
    driverId: null,
    identifierUsed: null,
    authenticatedAt: null,
  },
  isRestoringSession: true,
  profile: null,
  isOnline: false,
  isAvailabilityLoading: false,
  availabilityError: null,
  isSocketConnected: false,
  isSyncingRides: false,
  ridesError: null,
  selectedRideTab: 'PENDING',
  rides: [],
  activeTrip: null,
  lastCompletedTripSummary: null,
  earningsInvalidationVersion: 0,
  rememberedIdentifier: '',
  isRemembered: false,
  language: 'en',
  pushAlertsEnabled: true,
  soundAlertsEnabled: true,

  restoreSession: async () => {
    registerSessionExpiredHandler(() => {
      driverSocketClient.disconnect();
      void DriverPreferenceStorage.setActiveBgRideId(null).catch(() => null);
      set({
        auth: {
          isAuthenticated: false,
          driverId: null,
          identifierUsed: null,
          authenticatedAt: null,
        },
        profile: null,
        isOnline: false,
        isSocketConnected: false,
        rides: [],
        activeTrip: null,
      });
    });

    set({ isRestoringSession: true });
    try {
      const remembered = await DriverPreferenceStorage.getRememberedEmail().catch(() => '');

      // Enforce fresh login on cold process start (swipe-away / OS termination).
      // While the process remains alive in background, keep the in-memory session.
      if (!driverColdStartCleared) {
        driverColdStartCleared = true;
        await DriverTokenStorage.clearTokens().catch(() => null);
        await DriverPreferenceStorage.setActiveBgRideId(null).catch(() => null);
        set({
          auth: {
            isAuthenticated: false,
            driverId: null,
            identifierUsed: null,
            authenticatedAt: null,
          },
          profile: null,
          isOnline: false,
          rides: [],
          activeTrip: null,
          rememberedIdentifier: remembered,
          isRemembered: Boolean(remembered),
          isRestoringSession: false,
        });
        return;
      }

      const current = get();
      set({
        rememberedIdentifier: remembered,
        isRemembered: Boolean(remembered),
        isRestoringSession: false,
        auth: current.auth,
      });
    } catch {
      set({
        auth: {
          isAuthenticated: false,
          driverId: null,
          identifierUsed: null,
          authenticatedAt: null,
        },
        profile: null,
        isRestoringSession: false,
      });
    }
  },

  updateProfileAvatar: (avatarUrl) => {
    set((state) => ({
      profile: state.profile
        ? { ...state.profile, avatarUrl: avatarUrl || '' }
        : null,
    }));
  },

  setRememberedIdentifier: async (identifier, remember) => {
    const clean = remember ? identifier.trim() : '';
    await DriverPreferenceStorage.setRememberedEmail(clean || null).catch(() => null);
    set({
      rememberedIdentifier: clean,
      isRemembered: Boolean(clean),
    });
  },

  loginSuccess: (profile, identifierUsed) =>
    set({
      auth: {
        isAuthenticated: true,
        driverId: profile.id,
        identifierUsed,
        authenticatedAt: new Date().toISOString(),
      },
      profile,
      isRestoringSession: false,
      availabilityError: null,
      ridesError: null,
    }),

  logout: async () => {
    driverSocketClient.disconnect();
    await stopBackgroundTripTracking();
    await logoutDriver();
    set({
      auth: {
        isAuthenticated: false,
        driverId: null,
        identifierUsed: null,
        authenticatedAt: null,
      },
      profile: null,
      isOnline: false,
      isSocketConnected: false,
      rides: [],
      activeTrip: null,
    });
  },

  toggleAvailability: async () => {
    const state = get();
    if (state.isAvailabilityLoading) return;
    const targetOnline = !state.isOnline;

    set({ isAvailabilityLoading: true, availabilityError: null });
    try {
      const res = targetOnline
        ? await driverRideService.goOnline()
        : await driverRideService.goOffline();
      const onlineNow =
        res.availabilityStatus === 'AVAILABLE' || res.availabilityStatus === 'ONLINE';
      set({ isOnline: onlineNow, isAvailabilityLoading: false });
    } catch (err: any) {
      set({
        isAvailabilityLoading: false,
        availabilityError: err?.message || 'Unable to update driver availability.',
      });
    }
  },

  syncDriverState: async () => {
    if (!get().auth.isAuthenticated) return;
    set({ isSyncingRides: true, ridesError: null });
    try {
      const [avail, pending, current, history] = await Promise.all([
        driverRideService.getMyAvailability(),
        driverRideService.getPendingRequests(),
        driverRideService.getCurrentRequest(),
        driverRideService.getRequestHistory(1, 20),
      ]);

      const mergedMap = new Map<string, RideItem>();
      for (const dto of [...pending, ...(current ? [current] : []), ...(history.items || [])]) {
        mergedMap.set(dto.id, mapDtoToRideItem(dto));
      }

      let restoredActiveTrip: ActiveTripSession | null = null;
      if (current && current.status === 'TRIP_STARTED') {
        try {
          const tracking = await driverRideService.getTripTracking(current.id);
          restoredActiveTrip = mapTrackingToActiveTrip(tracking);
          void startBackgroundTripTracking(current.id);
        } catch {
          restoredActiveTrip = get().activeTrip;
        }
      } else {
        void stopBackgroundTripTracking();
      }

      set({
        isOnline: avail.isOnline,
        rides: Array.from(mergedMap.values()),
        activeTrip: restoredActiveTrip,
        isSyncingRides: false,
      });
    } catch (err: any) {
      set({
        isSyncingRides: false,
        ridesError: err?.message || 'Unable to synchronize ride requests.',
      });
    }
  },

  connectRealtime: async () => {
    await driverSocketClient.connect({
      onConnectionChange: (connected) => {
        set({ isSocketConnected: connected });
      },
      onReconnectedSync: (payload) => {
        const online =
          payload.availabilityStatus === 'AVAILABLE' ||
          payload.availabilityStatus === 'ONLINE';
        set((s) => ({
          isOnline: online,
          earningsInvalidationVersion: s.earningsInvalidationVersion + 1,
        }));
        void get().syncDriverState();
      },
      onEarningsUpdated: () => {
        set((s) => ({
          earningsInvalidationVersion: s.earningsInvalidationVersion + 1,
        }));
      },
      onAvailabilityChanged: (payload) => {
        const currentDriverId = get().auth.driverId;
        if (currentDriverId && payload.driverId === currentDriverId) {
          set({
            isOnline:
              payload.availabilityStatus === 'AVAILABLE' ||
              payload.availabilityStatus === 'ONLINE',
          });
        }
      },
      onNewRequest: (dto) => {
        const mapped = mapDtoToRideItem(dto);
        set((s) => ({
          rides: upsertRideList(s.rides, mapped),
          selectedRideTab: 'PENDING',
        }));
      },
      onRequestAccepted: (dto) => {
        const mapped = mapDtoToRideItem(dto);
        set((s) => ({ rides: upsertRideList(s.rides, mapped) }));
      },
      onRequestRejected: (dto) => {
        const mapped = mapDtoToRideItem(dto);
        set((s) => ({ rides: upsertRideList(s.rides, mapped) }));
      },
      onRequestCancelled: (dto) => {
        const mapped = mapDtoToRideItem(dto);
        set((s) => ({ rides: upsertRideList(s.rides, mapped) }));
      },
      onRequestExpired: (payload) => {
        set((s) => ({
          rides: s.rides.map((r) =>
            r.id === payload.id ? { ...r, status: 'EXPIRED' } : r
          ),
        }));
      },
    });
  },

  disconnectRealtime: () => {
    driverSocketClient.disconnect();
    set({ isSocketConnected: false });
  },

  setSelectedRideTab: (tab) => set({ selectedRideTab: tab }),

  acceptRideRequest: async (rideId) => {
    try {
      const updated = await driverRideService.acceptRequest(rideId);
      const mapped = mapDtoToRideItem(updated);
      set((s) => ({
        rides: upsertRideList(s.rides, mapped),
        isOnline: false, // Driver is BUSY once accepted
        selectedRideTab: 'CONFIRMED',
      }));
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Unable to accept ride request.' };
    }
  },

  rejectRideRequest: async (rideId, reason) => {
    try {
      const updated = await driverRideService.rejectRequest(rideId, reason);
      const mapped = mapDtoToRideItem(updated);
      set((s) => ({
        rides: upsertRideList(s.rides, mapped),
      }));
      void get().syncDriverState();
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Unable to reject ride request.' };
    }
  },

  startTrip: async (rideId, coords) => {
    const state = get();
    if (state.activeTrip && state.activeTrip.rideId !== rideId) {
      return {
        ok: false,
        error: 'An active trip is already in progress. End the current trip before starting another.',
      };
    }

    try {
      const started = await driverRideService.startTrip(rideId, coords);
      driverSocketClient.joinRideRoom(rideId);
      void startBackgroundTripTracking(rideId);
      const startedAtMs = started?.startedAt ? new Date(started.startedAt).getTime() : Date.now();
      const startPt: GeoPoint = { latitude: coords.latitude, longitude: coords.longitude };
      queuedGpsSamples = [];

      set((s) => ({
        isOnline: false,
        lastCompletedTripSummary: null,
        rides: s.rides.map((r) =>
          r.id === rideId ? { ...r, status: 'IN_PROGRESS' } : r
        ),
        activeTrip: {
          rideId,
          startedAtMs,
          elapsedSeconds: 0,
          distanceMeters: 0,
          trackingQuality: 'GOOD',
          latestLocation: startPt,
          trail: [startPt],
          fareBreakdown: null,
          pendingSamplesCount: 0,
        },
      }));
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Unable to start trip.' };
    }
  },

  submitGpsSample: async (rideId, sample) => {
    const active = get().activeTrip;
    if (!active || active.rideId !== rideId) return;

    queuedGpsSamples.push(sample);
    const point: GeoPoint = { latitude: sample.latitude, longitude: sample.longitude };
    set((s) => {
      if (!s.activeTrip || s.activeTrip.rideId !== rideId) return s;
      const lastTrail = s.activeTrip.trail[s.activeTrip.trail.length - 1];
      const nextTrail =
        lastTrail &&
          lastTrail.latitude === point.latitude &&
          lastTrail.longitude === point.longitude
          ? s.activeTrip.trail
          : [...s.activeTrip.trail.slice(-120), point];
      return {
        activeTrip: {
          ...s.activeTrip,
          latestLocation: point,
          trail: nextTrail,
          pendingSamplesCount: queuedGpsSamples.length,
        },
      };
    });

    if (isFlushingGps) return;
    isFlushingGps = true;
    try {
      while (queuedGpsSamples.length > 0) {
        const batch = queuedGpsSamples.slice(0, 20);
        const res = await driverRideService.sendTripLocation(rideId, batch);
        queuedGpsSamples = queuedGpsSamples.slice(batch.length);
        set((s) => {
          if (!s.activeTrip || s.activeTrip.rideId !== rideId) return s;
          return {
            activeTrip: {
              ...s.activeTrip,
              distanceMeters: res.totalOfficialDistanceMeters,
              elapsedSeconds: res.durationSeconds,
              trackingQuality: res.trackingQuality,
              fareBreakdown: res.fareBreakdown || s.activeTrip.fareBreakdown,
              pendingSamplesCount: queuedGpsSamples.length,
            },
          };
        });
      }
    } catch {
      // Keep unsent samples in queuedGpsSamples for automatic retry on next fix
    } finally {
      isFlushingGps = false;
    }
  },

  syncActiveTrip: async (rideId) => {
    try {
      const tracking = await driverRideService.getTripTracking(rideId);
      if (tracking.status === 'TRIP_STARTED') {
        set((s) => ({
          activeTrip: {
            ...mapTrackingToActiveTrip(tracking),
            plannedRoute: s.activeTrip?.plannedRoute || null,
          },
        }));
      } else if (tracking.status === 'TRIP_COMPLETED') {
        set({ activeTrip: null });
      }
    } catch {
      // Non-fatal
    }
  },

  fetchActiveTripRoute: async (rideId, coords) => {
    try {
      const route = await driverRideService.getTripRoute(rideId, coords);
      set((s) => {
        if (!s.activeTrip || s.activeTrip.rideId !== rideId) return s;
        return {
          activeTrip: {
            ...s.activeTrip,
            plannedRoute: {
              coordinates: route.coordinates,
              plannedDistanceMeters: route.plannedDistanceMeters,
              estimatedDurationSeconds: route.estimatedDurationSeconds,
            },
          },
        };
      });
    } catch {
      // Non-fatal: GPS tracking & fare calculation remain independent of road routing
    }
  },

  endActiveTrip: async (finalCoords) => {
    const state = get();
    if (!state.activeTrip) return { ok: false, error: 'No active trip in progress.' };
    const rideId = state.activeTrip.rideId;
    const ride = state.rides.find((r) => r.id === rideId);

    const finalizeLocalState = (res: {
      distanceMeters: number;
      durationSeconds: number;
      completedAt: string;
      fareBreakdown: any;
    }) => {
      queuedGpsSamples = [];
      void stopBackgroundTripTracking();
      const fb = res.fareBreakdown || {
        baseFare: 0,
        distanceFare: 0,
        timeFare: 0,
        totalFare: 0,
        distanceKm: Number(((res.distanceMeters || 0) / 1000).toFixed(2)),
        durationMinutes: Math.max(1, Math.round((res.durationSeconds || 0) / 60)),
        currency: 'ETB',
      };
      const summary: CompletedTripSummary = {
        rideId,
        referenceCode: ride?.referenceCode,
        passengerName: ride?.passengerName,
        distanceMeters: res.distanceMeters ?? 0,
        durationSeconds: res.durationSeconds ?? 0,
        completedAt: res.completedAt || new Date().toISOString(),
        fareBreakdown: fb,
      };

      set((s) => ({
        activeTrip: null,
        lastCompletedTripSummary: summary,
        isOnline: true,
        earningsInvalidationVersion: s.earningsInvalidationVersion + 1,
        rides: s.rides.map((r) =>
          r.id === rideId
            ? {
                ...r,
                status: 'COMPLETED',
                actualDistanceKm: fb.distanceKm,
                actualDurationMin: fb.durationMinutes,
                finalFareETB: fb.totalFare,
                completedAt: summary.completedAt,
              }
            : r
        ),
      }));

      void get().syncDriverState();
    };

    try {
      const res = await driverRideService.completeTrip(rideId, finalCoords);
      finalizeLocalState(res);
      return { ok: true, rideId };
    } catch (err: any) {
      // Recovery: if the backend already committed completion before a network timeout,
      // reconcile from authoritative tracking state instead of trapping the driver.
      try {
        const tracking = await driverRideService.getTripTracking(rideId);
        if (tracking?.status === 'TRIP_COMPLETED') {
          finalizeLocalState({
            distanceMeters: tracking.distanceMeters ?? 0,
            durationSeconds: tracking.durationSeconds ?? 0,
            completedAt: tracking.completedAt || new Date().toISOString(),
            fareBreakdown: tracking.fareBreakdown,
          });
          return { ok: true, rideId };
        }
      } catch {
        // Backend unreachable or still active; preserve activeTrip so driver can retry
      }
      return { ok: false, error: err?.message || 'Unable to finalize trip. Please retry.' };
    }
  },

  clearCompletedTripSummary: () => set({ lastCompletedTripSummary: null }),
  invalidateEarnings: () =>
    set((s) => ({ earningsInvalidationVersion: s.earningsInvalidationVersion + 1 })),

  submitRidePayment: (rideId, institutionName, transactionReference) =>
    set((state) => ({
      rides: state.rides.map((r) =>
        r.id === rideId
          ? {
            ...r,
            status: 'PAYMENT_PENDING_VERIFICATION',
            paymentInstitution: institutionName,
            paymentReference: transactionReference.trim(),
            paymentVerificationStatus: 'PENDING_VERIFICATION',
          }
          : r
      ),
    })),

  completeCheckout: (rideId) =>
    set((state) => ({
      selectedRideTab: 'HISTORY',
      rides: state.rides.map((r) =>
        r.id === rideId
          ? {
            ...r,
            status: 'COMPLETED',
            completedAt: 'Just now',
          }
          : r
      ),
    })),

  setLanguage: (language) => set({ language }),
  togglePushAlerts: () => set((s) => ({ pushAlertsEnabled: !s.pushAlertsEnabled })),
  toggleSoundAlerts: () => set((s) => ({ soundAlertsEnabled: !s.soundAlertsEnabled })),
}));
