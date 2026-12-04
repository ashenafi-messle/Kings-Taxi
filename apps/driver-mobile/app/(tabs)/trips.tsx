import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Car,
  CheckCircle2,
  Clock,
  Navigation,
  Phone,
  Radio,
  ShieldAlert,
  Square,
} from 'lucide-react-native';
import { CardShadow, Colors, Radius, Spacing } from '../../src/theme/tokens';
import { useDriverStore } from '../../src/store/useDriverStore';
import { ActiveTripMap } from '../../src/components/ActiveTripMap';
import { StatusPill } from '../../src/components/StatusPill';
import { ConfirmModal } from '../../src/components/ConfirmModal';
import { useForegroundGps } from '../../src/hooks/useForegroundGps';

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function ActiveTripScreen() {
  const router = useRouter();
  const activeTrip = useDriverStore((s) => s.activeTrip);
  const lastCompletedTripSummary = useDriverStore((s) => s.lastCompletedTripSummary);
  const rides = useDriverStore((s) => s.rides);
  const isSocketConnected = useDriverStore((s) => s.isSocketConnected);
  const submitGpsSample = useDriverStore((s) => s.submitGpsSample);
  const syncActiveTrip = useDriverStore((s) => s.syncActiveTrip);
  const fetchActiveTripRoute = useDriverStore((s) => s.fetchActiveTripRoute);
  const endActiveTrip = useDriverStore((s) => s.endActiveTrip);
  const clearCompletedTripSummary = useDriverStore((s) => s.clearCompletedTripSummary);
  const setSelectedRideTab = useDriverStore((s) => s.setSelectedRideTab);

  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [isEnding, setIsEnding] = useState(false);
  const [tripError, setTripError] = useState('');
  const [displaySeconds, setDisplaySeconds] = useState(0);

  const gps = useForegroundGps(Boolean(activeTrip));
  const lastSentRef = useRef<{ lat: number; lon: number; ts: number } | null>(null);
  const lastRouteFetchRef = useRef<{ lat: number; lon: number; ts: number } | null>(null);

  const activeRide = activeTrip
    ? rides.find((r) => r.id === activeTrip.rideId)
    : undefined;

  // Real-time wall-clock elapsed duration from server startedAtMs
  useEffect(() => {
    if (!activeTrip) return;
    const updateClock = () => {
      setDisplaySeconds(Math.max(0, Math.round((Date.now() - activeTrip.startedAtMs) / 1000)));
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, [activeTrip?.rideId, activeTrip?.startedAtMs]);

  // Foreground sync on AppState active
  useEffect(() => {
    if (!activeTrip?.rideId) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void syncActiveTrip(activeTrip.rideId);
      }
    });
    return () => sub.remove();
  }, [activeTrip?.rideId, syncActiveTrip]);

  // Transmit validated real device GPS samples to backend (throttled by distance >= 8m or >= 10s)
  useEffect(() => {
    if (!activeTrip || gps.status !== 'ready' || !gps.coords) return;
    const { latitude, longitude, accuracy, heading } = gps.coords;
    if (accuracy !== null && accuracy > 35) return;

    const now = Date.now();
    const prev = lastSentRef.current;
    const dist = prev ? haversineMeters(prev.lat, prev.lon, latitude, longitude) : Infinity;
    const dt = prev ? now - prev.ts : Infinity;

    if (dist < 8 && dt < 10_000) return;

    lastSentRef.current = { lat: latitude, lon: longitude, ts: now };
    void submitGpsSample(activeTrip.rideId, {
      latitude,
      longitude,
      accuracy: accuracy ?? 10,
      heading: heading ?? null,
      deviceTimestamp: new Date(now).toISOString(),
    });

    // Controlled route refresh: only when destination exists and moved >= 150m & >= 45s elapsed
    if (activeRide?.destinationCoords) {
      const prevRoute = lastRouteFetchRef.current;
      const routeDist = prevRoute ? haversineMeters(prevRoute.lat, prevRoute.lon, latitude, longitude) : Infinity;
      const routeDt = prevRoute ? now - prevRoute.ts : Infinity;
      if (routeDist >= 150 && routeDt >= 45_000) {
        lastRouteFetchRef.current = { lat: latitude, lon: longitude, ts: now };
        void fetchActiveTripRoute(activeTrip.rideId, {
          startLatitude: latitude,
          startLongitude: longitude,
          endLatitude: activeRide.destinationCoords.latitude,
          endLongitude: activeRide.destinationCoords.longitude,
        });
      }
    }
  }, [activeTrip?.rideId, gps.status, gps.coords, submitGpsSample, fetchActiveTripRoute, activeRide?.destinationCoords]);

  const handleConfirmEndTrip = async () => {
    if (isEnding) return;
    setConfirmEndOpen(false);
    setTripError('');
    setIsEnding(true);
    try {
      const finalCoords =
        gps.status === 'ready' && gps.coords
          ? {
              latitude: gps.coords.latitude,
              longitude: gps.coords.longitude,
              accuracy: gps.coords.accuracy ?? undefined,
            }
          : undefined;
      const res = await endActiveTrip(finalCoords);
      if (!res.ok) {
        setTripError(res.error || 'Unable to end trip.');
      }
    } finally {
      setIsEnding(false);
    }
  };

  if (!activeTrip && lastCompletedTripSummary) {
    const fb = lastCompletedTripSummary.fareBreakdown;
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.summaryCard}>
            <View style={styles.summaryBadge}>
              <CheckCircle2 size={22} color="#15803D" />
              <Text style={styles.summaryBadgeText}>Trip Completed</Text>
            </View>
            <Text style={styles.summaryTitle}>
              {lastCompletedTripSummary.referenceCode || 'Kings Taxi Trip'}
            </Text>
            <Text style={styles.summarySub}>
              Passenger: {lastCompletedTripSummary.passengerName || 'Passenger'}
            </Text>

            <View style={styles.telemetryRow}>
              <View style={styles.telemetryCard}>
                <Navigation size={18} color={Colors.primaryBlack} />
                <Text style={styles.telemetryValue}>{fb.distanceKm.toFixed(2)} km</Text>
                <Text style={styles.telemetryLabel}>Distance</Text>
              </View>
              <View style={styles.telemetryCard}>
                <Clock size={18} color={Colors.primaryBlack} />
                <Text style={styles.telemetryValue}>{formatElapsed(lastCompletedTripSummary.durationSeconds)}</Text>
                <Text style={styles.telemetryLabel}>Duration</Text>
              </View>
            </View>

            <View style={styles.fareSummaryBox}>
              <View style={styles.fareLine}>
                <Text style={styles.fareLineLabel}>Base Fare</Text>
                <Text style={styles.fareLineValue}>{fb.currency} {fb.baseFare.toFixed(2)}</Text>
              </View>
              <View style={styles.fareLine}>
                <Text style={styles.fareLineLabel}>Distance Fare ({fb.distanceKm.toFixed(2)} km)</Text>
                <Text style={styles.fareLineValue}>{fb.currency} {fb.distanceFare.toFixed(2)}</Text>
              </View>
              <View style={styles.fareLine}>
                <Text style={styles.fareLineLabel}>Time Fare ({fb.durationMinutes} min)</Text>
                <Text style={styles.fareLineValue}>{fb.currency} {fb.timeFare.toFixed(2)}</Text>
              </View>
              <View style={styles.fareTotalRow}>
                <Text style={styles.fareTotalLabel}>Total Final Fare</Text>
                <Text style={styles.fareTotalValue}>{fb.currency} {fb.totalFare.toFixed(2)}</Text>
              </View>
            </View>

            <Pressable
              onPress={() => {
                clearCompletedTripSummary();
                router.replace('/(tabs)');
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Done • Return to Home</Text>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (!activeTrip) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.title}>Active Trip</Text>
          <Text style={styles.subtitle}>Real-time GPS tracking &amp; trip monitor</Text>
        </View>
        <View style={styles.emptyContainer}>
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <Car size={30} color={Colors.primaryBlack} />
            </View>
            <Text style={styles.emptyTitle}>No Active Trip</Text>
            <Text style={styles.emptyDesc}>
              Accept a passenger ride request and tap Start Trip to begin live GPS tracking.
            </Text>
            <Pressable
              onPress={() => {
                setSelectedRideTab('CONFIRMED');
                router.push('/(tabs)/rides');
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>View Rides</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const distanceKm = (activeTrip.distanceMeters / 1000).toFixed(2);
  const currentFare = activeTrip.fareBreakdown?.totalFare;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.topHeader}>
          <View>
            <Text style={styles.title}>Active Trip</Text>
            <Text style={styles.subtitle}>
              Ref: {activeRide?.referenceCode || activeTrip.rideId.slice(0, 8)} •{' '}
              {isSocketConnected ? 'Live Sync' : 'Reconnecting'}
            </Text>
          </View>
          <StatusPill status="IN_PROGRESS" />
        </View>

        <View style={styles.gpsStatusBar}>
          <Radio size={14} color={gps.status === 'ready' ? '#15803D' : Colors.error} />
          <Text style={styles.gpsStatusText}>
            {gps.status === 'ready'
              ? `Device GPS Ready${gps.coords?.accuracy ? ` (±${Math.round(gps.coords.accuracy)}m)` : ''}`
              : gps.errorMessage || 'Acquiring foreground GPS...'}
          </Text>
          {activeTrip.pendingSamplesCount > 0 ? (
            <Text style={styles.queuedText}>• {activeTrip.pendingSamplesCount} queued</Text>
          ) : null}
        </View>

        <ActiveTripMap
          pickupLocation={activeRide?.pickupLocation || 'Pickup'}
          destination={activeRide?.destination || 'On-Demand Ride'}
          pickupCoords={activeRide?.pickupCoords}
          destinationCoords={activeRide?.destinationCoords}
          trail={activeTrip.trail}
          plannedRoute={activeTrip.plannedRoute?.coordinates}
        />

        {activeTrip.plannedRoute ? (
          <View style={styles.gpsStatusBar}>
            <Navigation size={14} color="#2563EB" />
            <Text style={styles.gpsStatusText}>
              Planned Road Route: {(activeTrip.plannedRoute.plannedDistanceMeters / 1000).toFixed(2)} km
              {activeTrip.plannedRoute.estimatedDurationSeconds > 0
                ? ` (~${Math.max(1, Math.round(activeTrip.plannedRoute.estimatedDurationSeconds / 60))} min est.)`
                : ''}
            </Text>
          </View>
        ) : null}

        {/* Real Telemetry Row */}
        <View style={styles.telemetryRow}>
          <View style={styles.telemetryCard}>
            <Clock size={18} color={Colors.primaryBlack} />
            <Text style={styles.telemetryValue}>{formatElapsed(displaySeconds)}</Text>
            <Text style={styles.telemetryLabel}>Elapsed Time</Text>
          </View>
          <View style={styles.telemetryCard}>
            <Navigation size={18} color={Colors.primaryBlack} />
            <Text style={styles.telemetryValue}>{distanceKm} km</Text>
            <Text style={styles.telemetryLabel}>GPS Distance</Text>
          </View>
        </View>

        {currentFare !== undefined ? (
          <View style={styles.liveFareCard}>
            <Text style={styles.liveFareLabel}>Estimated Metered Fare</Text>
            <Text style={styles.liveFareValue}>
              {activeTrip.fareBreakdown?.currency || 'ETB'} {currentFare.toFixed(2)}
            </Text>
          </View>
        ) : null}

        {/* Passenger Card */}
        {activeRide ? (
          <View style={styles.card}>
            <Text style={styles.cardHeading}>Passenger Information</Text>
            <View style={styles.passengerRow}>
              <Image source={{ uri: activeRide.passengerAvatar }} style={styles.avatar} />
              <View style={{ flex: 1 }}>
                <Text style={styles.passengerName}>{activeRide.passengerName}</Text>
                <View style={styles.phoneRow}>
                  <Phone size={13} color={Colors.secondaryText} />
                  <Text style={styles.phoneText}>{activeRide.passengerPhone}</Text>
                </View>
              </View>
            </View>
            {activeRide.notes ? (
              <View style={styles.notesBox}>
                <Text style={styles.notesText}>Note: {activeRide.notes}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {tripError ? (
          <View style={styles.errorBox}>
            <ShieldAlert size={16} color={Colors.error} />
            <Text style={styles.errorText}>{tripError}</Text>
            <Pressable onPress={handleConfirmEndTrip} disabled={isEnding}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: Colors.error }}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {/* End Trip Button */}
        <Pressable
          disabled={isEnding}
          onPress={() => setConfirmEndOpen(true)}
          style={({ pressed }) => [styles.endTripBtn, pressed && { opacity: 0.9 }]}
        >
          {isEnding ? (
            <ActivityIndicator size="small" color={Colors.cardWhite} />
          ) : (
            <>
              <Square size={16} color={Colors.cardWhite} fill={Colors.cardWhite} />
              <Text style={styles.endTripText}>End Trip &amp; Finalize Fare</Text>
            </>
          )}
        </Pressable>
      </ScrollView>

      <ConfirmModal
        visible={confirmEndOpen}
        title="End Active Trip?"
        message="Ending this trip stops GPS tracking, finalizes the distance and duration, and calculates the official fare."
        confirmLabel="End Trip"
        onConfirm={handleConfirmEndTrip}
        onCancel={() => setConfirmEndOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.screenBg },
  header: {
    backgroundColor: Colors.cardWhite,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  content: { padding: Spacing.lg, paddingBottom: 32, gap: Spacing.md },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  title: { fontSize: 21, fontWeight: '800', color: Colors.primaryBlack },
  subtitle: { fontSize: 13, color: Colors.secondaryText, marginTop: 2 },
  gpsStatusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  gpsStatusText: { fontSize: 12, fontWeight: '600', color: Colors.primaryBlack, flex: 1 },
  queuedText: { fontSize: 12, fontWeight: '700', color: '#B45309' },
  telemetryRow: { flexDirection: 'row', gap: 12 },
  telemetryCard: {
    flex: 1,
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: 6,
    ...CardShadow,
  },
  telemetryValue: { fontSize: 22, fontWeight: '800', color: Colors.primaryBlack },
  telemetryLabel: { fontSize: 12, color: Colors.secondaryText, fontWeight: '600' },
  liveFareCard: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    ...CardShadow,
  },
  liveFareLabel: { fontSize: 13, fontWeight: '600', color: Colors.secondaryText },
  liveFareValue: { fontSize: 18, fontWeight: '800', color: Colors.primaryBlack },
  card: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    ...CardShadow,
  },
  cardHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.secondaryText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: Spacing.md,
  },
  passengerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: Colors.lightSilver },
  passengerName: { fontSize: 16, fontWeight: '700', color: Colors.primaryBlack },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  phoneText: { fontSize: 13, color: Colors.secondaryText, fontWeight: '500' },
  notesBox: {
    marginTop: Spacing.md,
    backgroundColor: Colors.lightSilver,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  notesText: { fontSize: 13, color: Colors.secondaryText },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.errorBg,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  errorText: { fontSize: 13, color: Colors.error, fontWeight: '600', flex: 1 },
  endTripBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: Colors.primaryBlack,
    borderRadius: Radius.md,
    paddingVertical: 15,
  },
  endTripText: { fontSize: 15, fontWeight: '700', color: Colors.cardWhite },
  emptyContainer: { flex: 1, justifyContent: 'center', padding: Spacing.lg },
  emptyCard: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xxl,
    alignItems: 'center',
    gap: 12,
    ...CardShadow,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.lightSilver,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: Colors.primaryBlack },
  emptyDesc: { fontSize: 13, color: Colors.secondaryText, textAlign: 'center', lineHeight: 20 },
  primaryBtn: {
    backgroundColor: Colors.primaryBlack,
    borderRadius: Radius.md,
    paddingVertical: 13,
    paddingHorizontal: 22,
    alignItems: 'center',
    marginTop: 6,
  },
  primaryBtnText: { color: Colors.cardWhite, fontSize: 14, fontWeight: '700' },
  summaryCard: {
    backgroundColor: Colors.cardWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    gap: 14,
    ...CardShadow,
  },
  summaryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  summaryBadgeText: { fontSize: 12, fontWeight: '700', color: '#15803D' },
  summaryTitle: { fontSize: 20, fontWeight: '800', color: Colors.primaryBlack },
  summarySub: { fontSize: 13, color: Colors.secondaryText },
  fareSummaryBox: {
    backgroundColor: Colors.lightSilver,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: 8,
  },
  fareLine: { flexDirection: 'row', justifyContent: 'space-between' },
  fareLineLabel: { fontSize: 13, color: Colors.secondaryText },
  fareLineValue: { fontSize: 13, fontWeight: '600', color: Colors.primaryBlack },
  fareTotalRow: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 8,
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  fareTotalLabel: { fontSize: 15, fontWeight: '800', color: Colors.primaryBlack },
  fareTotalValue: { fontSize: 17, fontWeight: '800', color: Colors.primaryBlack },
});
