'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Radio,
  User,
  Gauge,
  RefreshCw,
  Wifi,
  WifiOff,
  Crosshair,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import { PageHeader } from '../../../components/common/PageHeader';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { RideLiveMap } from '../../../components/maps/RideLiveMap';
import { TripService, computeLiveLocationFreshness } from '../../../services/tripService';
import { liveRideSocket } from '../../../services/liveRideSocket';
import {
  applyLiveRideLocationUpdate,
  getFreshnessBadgeMeta,
  reconcileLiveRidesSnapshot,
  removeTerminalLiveRide,
  upsertLiveRideFromStartEvent,
} from '../../../services/liveRideState';
import { Ride } from '../../../types';
import { formatETB } from '../../../utils/formatters';

type SocketStatus = 'connecting' | 'connected' | 'disconnected';

function formatShortTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export default function RideMonitoringPage() {
  const [activeRides, setActiveRides] = useState<Ride[]>([]);
  const [selectedRideId, setSelectedRideId] = useState<string | null>(null);
  const [focusTrigger, setFocusTrigger] = useState<number>(0);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('connecting');
  const [socketError, setSocketError] = useState<string | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'map' | 'rides' | 'telemetry'>('map');

  const terminalRideIdsRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);

  const fetchSnapshot = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsRefreshing(true);
    try {
      const res = await TripService.getLiveRides({ limit: 100 });
      if (!isMountedRef.current) return;

      setSnapshotError(null);
      setLastSyncedAt(res.syncedAt);
      setActiveRides((prev) => {
        const merged = reconcileLiveRidesSnapshot(
          res.rides,
          prev,
          terminalRideIdsRef.current
        );
        return merged;
      });
      setSelectedRideId((prevSelected) => {
        if (prevSelected && res.rides.some((r) => r.id === prevSelected)) {
          return prevSelected;
        }
        return res.rides[0]?.id || null;
      });
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setSnapshotError(err?.message || 'Unable to load active live rides.');
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    setSocketStatus('connecting');

    const disconnect = liveRideSocket.connect({
      onConnect: () => {
        if (!isMountedRef.current) return;
        setSocketStatus('connected');
        setSocketError(null);
      },
      onRoomJoined: (ack) => {
        if (!isMountedRef.current) return;
        if (ack?.ok) {
          setSocketStatus('connected');
          setSocketError(null);
          void fetchSnapshot(false);
        } else {
          setSocketError(ack?.error || 'Unable to join live monitoring channel.');
        }
      },
      onDisconnect: () => {
        if (!isMountedRef.current) return;
        setSocketStatus('disconnected');
      },
      onError: (msg) => {
        if (!isMountedRef.current) return;
        setSocketStatus('disconnected');
        setSocketError(msg);
      },
      onLiveRideStarted: (payload) => {
        if (!isMountedRef.current) return;
        const rideId = payload?.rideId || payload?.id;
        if (rideId) {
          terminalRideIdsRef.current.delete(rideId);
        }
        setActiveRides((prev) => upsertLiveRideFromStartEvent(prev, payload));
        setSelectedRideId((prev) => prev || rideId || null);
      },
      onLiveRideLocationUpdated: (payload) => {
        if (!isMountedRef.current) return;
        const rideId = payload?.rideId;
        if (rideId && terminalRideIdsRef.current.has(rideId)) return;
        setActiveRides((prev) => applyLiveRideLocationUpdate(prev, payload));
      },
      onLiveRideCompleted: (payload) => {
        if (!isMountedRef.current) return;
        const rideId = payload?.rideId || payload?.id;
        if (rideId) {
          terminalRideIdsRef.current.add(rideId);
        }
        setActiveRides((prev) => {
          const next = removeTerminalLiveRide(prev, payload);
          setSelectedRideId((cur) => (cur === rideId ? next[0]?.id || null : cur));
          return next;
        });
      },
      onLiveRideCancelled: (payload) => {
        if (!isMountedRef.current) return;
        const rideId = payload?.rideId || payload?.id;
        if (rideId) {
          terminalRideIdsRef.current.add(rideId);
        }
        setActiveRides((prev) => {
          const next = removeTerminalLiveRide(prev, payload);
          setSelectedRideId((cur) => (cur === rideId ? next[0]?.id || null : cur));
          return next;
        });
      },
      onLiveRideStatusChanged: (payload) => {
        if (!isMountedRef.current) return;
        const st = String(payload?.status || '').toUpperCase();
        if (st === 'TRIP_COMPLETED' || st === 'COMPLETED' || st === 'CANCELLED') {
          const rideId = payload?.rideId || payload?.id;
          if (rideId) terminalRideIdsRef.current.add(rideId);
          setActiveRides((prev) => removeTerminalLiveRide(prev, payload));
        }
      },
    });

    // Initial snapshot load immediately (socket room join also reconciles on connect)
    void fetchSnapshot(false);

    // Lightweight UI-only freshness recalculation every 5s (no API polling)
    const freshnessTimer = setInterval(() => {
      if (!isMountedRef.current) return;
      setActiveRides((prev) =>
        prev.map((r) => {
          const hasCoord = Boolean(r.currentDriverLocation);
          const nextFreshness = computeLiveLocationFreshness(
            r.lastGpsUpdate,
            r.trackingQuality,
            hasCoord
          );
          if (nextFreshness === r.locationFreshness) return r;
          return { ...r, locationFreshness: nextFreshness };
        })
      );
    }, 5000);

    return () => {
      isMountedRef.current = false;
      clearInterval(freshnessTimer);
      disconnect();
    };
  }, [fetchSnapshot]);

  const selectedRide = activeRides.find((r) => r.id === selectedRideId) || null;

  return (
    <div>
      <PageHeader
        title="Live GPS Ride Monitoring"
        description="Real-time vehicle telemetry, driver positions, and active passenger trips across Gondar"
        breadcrumbs={[
          { label: 'Dashboard', href: '/' },
          { label: 'Live Ride Monitor' },
        ]}
        actions={
          <div className="d-flex flex-wrap align-items-center gap-2">
            <span
              className="badge d-inline-flex align-items-center gap-1.5 px-2.5 py-2"
              style={{
                backgroundColor:
                  socketStatus === 'connected'
                    ? '#EAF7EE'
                    : socketStatus === 'connecting'
                      ? '#FEF3C7'
                      : '#FEE2E2',
                color:
                  socketStatus === 'connected'
                    ? '#15803D'
                    : socketStatus === 'connecting'
                      ? '#B45309'
                      : '#B91C1C',
              }}
            >
              {socketStatus === 'connected' ? <Wifi size={13} /> : <WifiOff size={13} />}
              <span>
                {socketStatus === 'connected'
                  ? 'Live Stream Connected'
                  : socketStatus === 'connecting'
                    ? 'Connecting Stream...'
                    : 'Stream Disconnected'}
              </span>
            </span>

            {selectedRide && (
              <button
                type="button"
                className="btn btn-sm btn-gold d-flex align-items-center gap-1.5"
                onClick={() => setFocusTrigger((c) => c + 1)}
                title="Center map on selected driver"
              >
                <Crosshair size={14} />
                <span>Focus Driver</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-sm d-flex align-items-center gap-1.5"
              style={{ backgroundColor: '#F2E9D5', color: '#252525', borderColor: '#E8E3D8' }}
              onClick={() => void fetchSnapshot(true)}
              disabled={isRefreshing}
              title="Refresh live rides snapshot"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
              <span>Sync</span>
            </button>
          </div>
        }
      />

      {(socketStatus === 'disconnected' || socketError || snapshotError) && (
        <div
          className="alert d-flex align-items-center justify-content-between mb-3 py-2.5 px-3 rounded-3"
          style={{
            backgroundColor: '#FEF3C7',
            borderColor: '#FDE68A',
            color: '#92400E',
          }}
        >
          <div className="d-flex align-items-center gap-2 small fw-semibold">
            <AlertTriangle size={16} />
            <span>
              {snapshotError ||
                (socketStatus === 'disconnected'
                  ? 'Real-time Socket.IO connection interrupted. Reconnecting and syncing snapshot...'
                  : socketError)}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm fw-bold"
            style={{ backgroundColor: '#FFFDF7', color: '#92400E', borderColor: '#F59E0B' }}
            onClick={() => void fetchSnapshot(true)}
          >
            Retry Sync
          </button>
        </div>
      )}

      {/* Mobile / Tablet View Switcher (< 992px) */}
      <div
        className="d-flex d-lg-none mb-3 p-1 rounded-3 border"
        style={{ backgroundColor: '#F2E9D5', borderColor: '#E8E3D8' }}
      >
        <button
          type="button"
          className="btn btn-sm flex-grow-1 fw-bold rounded-2 py-1.5 transition-all"
          style={{
            backgroundColor: mobileTab === 'map' ? '#E9B83F' : 'transparent',
            color: '#252525',
          }}
          onClick={() => setMobileTab('map')}
        >
          Map View
        </button>
        <button
          type="button"
          className="btn btn-sm flex-grow-1 fw-bold rounded-2 py-1.5 transition-all"
          style={{
            backgroundColor: mobileTab === 'rides' ? '#E9B83F' : 'transparent',
            color: '#252525',
          }}
          onClick={() => setMobileTab('rides')}
        >
          Active Rides ({activeRides.length})
        </button>
        <button
          type="button"
          className="btn btn-sm flex-grow-1 fw-bold rounded-2 py-1.5 transition-all"
          style={{
            backgroundColor: mobileTab === 'telemetry' ? '#E9B83F' : 'transparent',
            color: '#252525',
          }}
          onClick={() => setMobileTab('telemetry')}
        >
          Telemetry
        </button>
      </div>

      <div className="row g-3">
        {/* 1. Left Column: Active Rides List */}
        <div className={`col-12 col-lg-4 col-xl-3 ${mobileTab !== 'rides' ? 'd-none d-lg-block' : ''}`}>
          <div
            className="card rounded-3 mb-3"
            style={{ backgroundColor: '#FFFDF7', borderColor: '#E8E3D8', boxShadow: 'var(--shadow-sm)' }}
          >
            <div
              className="card-header border-bottom p-3 d-flex align-items-center justify-content-between"
              style={{ backgroundColor: '#FFFDF7', borderColor: '#E8E3D8' }}
            >
              <div className="d-flex align-items-center gap-2">
                <Radio size={16} className="text-gold" />
                <h3 className="h6 fw-bold mb-0 text-obsidian">Active Rides ({activeRides.length})</h3>
              </div>
              {lastSyncedAt && (
                <span className="small text-muted" style={{ fontSize: '0.7rem' }}>
                  {formatShortTime(lastSyncedAt)}
                </span>
              )}
            </div>

            <div className="card-body p-2 overflow-y-auto" style={{ maxHeight: '640px' }}>
              {isLoading ? (
                <div className="text-center py-4 text-muted small">Loading active rides...</div>
              ) : activeRides.length === 0 ? (
                <div className="text-center py-4 px-2 text-muted small">
                  No active trips in progress. Trips appear automatically when drivers start a ride.
                </div>
              ) : (
                <div className="d-flex flex-column gap-2">
                  {activeRides.map((ride) => {
                    const isSelected = ride.id === selectedRideId;
                    const freshnessMeta = getFreshnessBadgeMeta(ride.locationFreshness);
                    return (
                      <div
                        key={ride.id}
                        className="p-3 rounded-3 cursor-pointer border transition-all"
                        style={{
                          backgroundColor: isSelected ? 'rgba(233, 184, 63, 0.22)' : '#F8F5EB',
                          borderColor: isSelected ? '#E9B83F' : '#E8E3D8',
                          boxShadow: isSelected ? 'var(--shadow-sm)' : 'none',
                        }}
                        onClick={() => {
                          setSelectedRideId(ride.id);
                          setFocusTrigger((c) => c + 1);
                          if (typeof window !== 'undefined' && window.innerWidth < 992) {
                            setMobileTab('map');
                          }
                        }}
                        role="button"
                      >
                        <div className="d-flex align-items-center justify-content-between mb-1.5">
                          <span className="fw-bold font-monospace text-obsidian text-sm">
                            {ride.rideReference}
                          </span>
                          <span
                            className="badge fw-semibold"
                            style={{
                              backgroundColor: freshnessMeta.bg,
                              color: freshnessMeta.color,
                              fontSize: '0.68rem',
                            }}
                          >
                            {freshnessMeta.label}
                          </span>
                        </div>

                        <div className="d-flex align-items-center gap-2 mb-2">
                          {ride.driverAvatar ? (
                            <img
                              src={ride.driverAvatar}
                              alt={ride.driverName}
                              className="rounded-circle object-fit-cover"
                              style={{ width: 28, height: 28, flexShrink: 0 }}
                            />
                          ) : (
                            <div
                              className="rounded-circle d-flex align-items-center justify-content-center fw-bold"
                              style={{
                                width: 28,
                                height: 28,
                                backgroundColor: '#E9B83F',
                                color: '#252525',
                                fontSize: '0.75rem',
                                flexShrink: 0,
                              }}
                            >
                              {ride.driverName.charAt(0)}
                            </div>
                          )}
                          <div className="overflow-hidden">
                            <div className="text-sm fw-bold text-obsidian text-truncate">
                              {ride.driverName}
                            </div>
                            <div
                              className="small font-monospace text-truncate"
                              style={{ color: '#77736A', fontSize: '0.73rem' }}
                            >
                              {ride.vehiclePlate} • {ride.vehicleModel}
                            </div>
                          </div>
                        </div>

                        <div className="border-top pt-2 text-xs" style={{ borderColor: '#E8E3D8' }}>
                          <div
                            className="d-flex align-items-center gap-1.5 text-truncate mb-1"
                            style={{ color: '#77736A' }}
                          >
                            <span className="fw-bold" style={{ color: '#15803D' }}>
                              •
                            </span>
                            <span className="text-truncate">
                              {ride.pickupLocation.title || ride.pickupLocation.address}
                            </span>
                          </div>
                          <div
                            className="d-flex align-items-center gap-1.5 text-truncate mb-1"
                            style={{ color: '#77736A' }}
                          >
                            <span className="fw-bold" style={{ color: '#B91C1C' }}>
                              •
                            </span>
                            <span className="text-truncate">
                              {ride.destinationLocation.title || ride.destinationLocation.address}
                            </span>
                          </div>
                          <div
                            className="d-flex align-items-center justify-content-between pt-1"
                            style={{ color: '#77736A', fontSize: '0.7rem' }}
                          >
                            <span>Started {formatShortTime(ride.startTime)}</span>
                            <span>GPS {formatShortTime(ride.lastGpsUpdate)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 2. Center: Live Interactive Leaflet GPS Map */}
        <div className={`col-12 col-lg-8 col-xl-6 ${mobileTab !== 'map' ? 'd-none d-lg-block' : ''}`}>
          <div
            className="card rounded-3 overflow-hidden"
            style={{ backgroundColor: '#FFFDF7', borderColor: '#E8E3D8', boxShadow: 'var(--shadow-sm)' }}
          >
            <div className="d-block d-lg-none">
              <RideLiveMap
                rides={activeRides}
                selectedRideId={selectedRideId}
                focusTrigger={focusTrigger}
                onSelectRide={(r) => setSelectedRideId(r.id)}
                height="420px"
              />
            </div>
            <div className="d-none d-lg-block">
              <RideLiveMap
                rides={activeRides}
                selectedRideId={selectedRideId}
                focusTrigger={focusTrigger}
                onSelectRide={(r) => setSelectedRideId(r.id)}
                height="675px"
              />
            </div>

            {selectedRide && (
              <div
                className="p-3 border-top d-flex d-lg-none align-items-center justify-content-between"
                style={{ backgroundColor: '#F2E9D5', borderColor: '#E8E3D8' }}
              >
                <div>
                  <span className="fw-bold text-obsidian small">{selectedRide.rideReference}</span>
                  <div className="small" style={{ color: '#77736A', fontSize: '0.75rem' }}>
                    {selectedRide.driverName} • {selectedRide.currentSpeedKmh ?? 0} km/h
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-gold btn-sm px-3 fw-bold"
                  onClick={() => setMobileTab('telemetry')}
                >
                  View Telemetry
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 3. Right Column: Selected Ride Telemetry */}
        <div className={`col-12 col-xl-3 ${mobileTab !== 'telemetry' ? 'd-none d-xl-block' : ''}`}>
          {selectedRide ? (
            <div
              className="card rounded-3 h-100"
              style={{ backgroundColor: '#FFFDF7', borderColor: '#E8E3D8', boxShadow: 'var(--shadow-sm)' }}
            >
              <div
                className="card-header border-bottom p-3"
                style={{ backgroundColor: '#FFFDF7', borderColor: '#E8E3D8' }}
              >
                <div className="d-flex align-items-center justify-content-between">
                  <span className="small fw-semibold" style={{ color: '#77736A' }}>
                    Live Telemetry
                  </span>
                  <StatusBadge status={selectedRide.status} size="sm" />
                </div>
                <h3 className="h6 fw-bold text-obsidian mt-1 mb-0">{selectedRide.rideReference}</h3>
              </div>

              <div className="card-body p-3">
                <div
                  className="p-3 rounded-3 mb-3 text-center border"
                  style={{ backgroundColor: '#F2E9D5', borderColor: '#E8E3D8' }}
                >
                  <div className="d-flex align-items-center justify-content-center gap-2 mb-1">
                    <Gauge size={20} className="text-gold" />
                    <span className="h3 fw-bold text-obsidian mb-0">
                      {selectedRide.currentSpeedKmh ?? 0}
                    </span>
                    <span className="small fw-semibold text-muted">km/h</span>
                  </div>
                  <div className="small" style={{ color: '#77736A', fontSize: '0.78125rem' }}>
                    {selectedRide.distanceKm.toFixed(2)} km • {selectedRide.durationMinutes} min elapsed
                  </div>
                  <div
                    className="d-inline-flex align-items-center gap-1 mt-2 px-2 py-0.5 rounded-pill small fw-semibold"
                    style={{
                      backgroundColor: getFreshnessBadgeMeta(selectedRide.locationFreshness).bg,
                      color: getFreshnessBadgeMeta(selectedRide.locationFreshness).color,
                      fontSize: '0.7rem',
                    }}
                  >
                    <Clock size={11} />
                    <span>
                      {getFreshnessBadgeMeta(selectedRide.locationFreshness).label} •{' '}
                      {formatShortTime(selectedRide.lastGpsUpdate)}
                    </span>
                  </div>
                </div>

                {/* Driver Profile */}
                <div className="mb-3">
                  <div
                    className="small fw-bold text-uppercase mb-2"
                    style={{ color: '#77736A', fontSize: '0.7rem' }}
                  >
                    Assigned Driver
                  </div>
                  <div
                    className="p-2.5 rounded-3 d-flex align-items-center gap-2.5 border"
                    style={{ backgroundColor: '#F8F5EB', borderColor: '#E8E3D8' }}
                  >
                    {selectedRide.driverAvatar ? (
                      <img
                        src={selectedRide.driverAvatar}
                        alt={selectedRide.driverName}
                        className="rounded-circle object-fit-cover"
                        style={{ width: 36, height: 36, flexShrink: 0 }}
                      />
                    ) : (
                      <div
                        className="rounded-circle d-flex align-items-center justify-content-center fw-bold shadow-xs"
                        style={{
                          width: 36,
                          height: 36,
                          backgroundColor: '#E9B83F',
                          color: '#252525',
                          flexShrink: 0,
                        }}
                      >
                        {selectedRide.driverName.charAt(0)}
                      </div>
                    )}
                    <div className="overflow-hidden flex-grow-1">
                      <div className="fw-bold text-obsidian text-sm text-truncate">
                        {selectedRide.driverName}
                      </div>
                      <div className="small text-truncate" style={{ color: '#77736A', fontSize: '0.75rem' }}>
                        {selectedRide.driverPhone || 'Phone unavailable'}
                      </div>
                    </div>
                    <span
                      className="badge fw-bold"
                      style={{ backgroundColor: 'rgba(233, 184, 63, 0.25)', color: '#D99B19' }}
                    >
                      ★ {selectedRide.driverRating.toFixed(1)}
                    </span>
                  </div>
                </div>

                {/* Passenger Profile */}
                <div className="mb-3">
                  <div
                    className="small fw-bold text-uppercase mb-2"
                    style={{ color: '#77736A', fontSize: '0.7rem' }}
                  >
                    Passenger
                  </div>
                  <div
                    className="p-2.5 rounded-3 d-flex align-items-center gap-2.5 border"
                    style={{ backgroundColor: '#F8F5EB', borderColor: '#E8E3D8' }}
                  >
                    <div
                      className="rounded-circle d-flex align-items-center justify-content-center text-muted border shadow-xs"
                      style={{
                        width: 36,
                        height: 36,
                        backgroundColor: '#FFFDF7',
                        borderColor: '#E8E3D8',
                        flexShrink: 0,
                      }}
                    >
                      <User size={18} />
                    </div>
                    <div className="overflow-hidden flex-grow-1">
                      <div className="fw-bold text-obsidian text-sm text-truncate">
                        {selectedRide.passengerName}
                      </div>
                      <div className="small text-truncate" style={{ color: '#77736A', fontSize: '0.75rem' }}>
                        {selectedRide.passengerPhone || 'Contact hidden'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Vehicle Specs */}
                <div className="mb-3">
                  <div
                    className="small fw-bold text-uppercase mb-2"
                    style={{ color: '#77736A', fontSize: '0.7rem' }}
                  >
                    Dispatched Vehicle
                  </div>
                  <div
                    className="p-2.5 rounded-3 border"
                    style={{ backgroundColor: '#F8F5EB', borderColor: '#E8E3D8', fontSize: '0.8125rem' }}
                  >
                    <div className="d-flex justify-content-between mb-1">
                      <span style={{ color: '#77736A' }}>Model:</span>
                      <span className="fw-semibold text-obsidian">{selectedRide.vehicleModel}</span>
                    </div>
                    <div className="d-flex justify-content-between mb-1">
                      <span style={{ color: '#77736A' }}>Plate:</span>
                      <span className="fw-bold font-monospace text-obsidian">
                        {selectedRide.vehiclePlate}
                      </span>
                    </div>
                    <div className="d-flex justify-content-between">
                      <span style={{ color: '#77736A' }}>Category:</span>
                      <span className="fw-semibold text-obsidian">{selectedRide.vehicleCategory}</span>
                    </div>
                  </div>
                </div>

                {/* Financial Summary */}
                <div
                  className="p-3 rounded-3 border mb-3"
                  style={{ backgroundColor: '#F2E9D5', borderColor: '#E8E3D8' }}
                >
                  <div className="d-flex justify-content-between mb-1 text-sm">
                    <span style={{ color: '#77736A' }}>Live Metered Fare:</span>
                    <span className="fw-bold text-gold">
                      {formatETB(selectedRide.finalFareETB || selectedRide.estimatedFareETB)}
                    </span>
                  </div>
                  <div className="d-flex justify-content-between text-xs">
                    <span style={{ color: '#77736A' }}>Started At:</span>
                    <span className="fw-semibold text-obsidian">
                      {formatShortTime(selectedRide.startTime)}
                    </span>
                  </div>
                </div>

                <div className="d-grid gap-2">
                  <Link
                    href={`/ride-history/${selectedRide.id}`}
                    className="btn btn-outline-gold btn-sm py-2 fw-semibold text-center"
                  >
                    View Ride Route Audit
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div
              className="card rounded-3 p-4 text-center"
              style={{ backgroundColor: '#FFFDF7', borderColor: '#E8E3D8' }}
            >
              <div className="text-muted small">Select an active ride to inspect live telemetry.</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
