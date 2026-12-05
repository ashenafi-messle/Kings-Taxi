# Kings Taxi — Real Map, Routing & Live GPS Tracking Guide

## 1. Architecture Overview

Kings Taxi separates map rendering, road routing, and live fare/distance metering into distinct layers:

1. **Map Tiles & Style (OpenFreeMap + MapLibre React Native)**
   - Package: `@maplibre/maplibre-react-native` (`^10.0.0`) configured in both `apps/passenger-mobile` and `apps/driver-mobile`.
   - Style URL: `https://tiles.openfreemap.org/styles/liberty`, served dynamically from the backend via `GET /api/v1/maps/config` (with fallback to the same public OpenFreeMap style URL).
   - Native implementation lives in `.native.tsx` (`InteractiveMap.native.tsx` in passenger-mobile, `ActiveTripMap.native.tsx` in driver-mobile), while `.tsx` provides web-safe fallbacks so Expo web exports remain unblocked.

2. **Road Routing (OpenRouteService / HeiGIT — Backend Only)**
   - Implemented in `backend/src/modules/routing/orsRouting.service.ts` calling `POST ${ORS_BASE_URL}/directions/driving-car/geojson`.
   - `ORS_API_KEY` is strictly server-side (`Authorization` header without `Bearer` prefix). It is never sent to mobile apps, `EXPO_PUBLIC_*` env vars, API responses, Socket.IO payloads, or logs.
   - Planned routes are cached in memory (5-minute TTL) and never invoked on high-frequency GPS updates.

3. **Live GPS Tracking & Fare Calculation (Backend Authoritative)**
   - Driver mobile streams real device coordinates via `expo-location` (`watchPositionAsync`) to `POST /api/v1/trips/:rideId/location`.
   - Backend validates ride state (`IN_PROGRESS`), filters jitter/jumps, accumulates `officialDistanceMeters` in `TripTrackingSession`, persists `TripLocationPoint` points, computes live fare via `FareService`, and broadcasts updates over Socket.IO.
   - **Planned ORS distance/duration** (`plannedDistanceMeters`, `estimatedDurationSeconds`) is strictly separated from **actual GPS distance/duration/fare** (`actualDistanceMeters`, `actualDurationSeconds`, `finalFare`).

---

## 2. Backend Environment Configuration

Add the following variables to `backend/.env` (and Render Environment Variables in production):

```env
ORS_API_KEY=your_heigit_ors_api_key
ORS_BASE_URL=https://api.heigit.org/openrouteservice/v2
MAP_STYLE_URL=https://tiles.openfreemap.org/styles/liberty
```

> **Security**: Never commit `backend/.env` or place `ORS_API_KEY` into `apps/*/app.json` or `EXPO_PUBLIC_*`.

---

## 3. Backend API Endpoints

### Public / Shared Map Configuration
- `GET /api/v1/maps/config`
  - Returns `{ success: true, data: { mapStyleUrl, attribution } }`.

### Pre-Ride Route & Fare Preview
- `POST /api/v1/trips/route/calculate` (authenticated)
  - Body: `{ startLatitude, startLongitude, endLatitude, endLongitude, vehicleType? }`
  - Returns `{ provider: 'openrouteservice', coordinates, plannedDistanceMeters, estimatedDurationSeconds, estimatedFareBreakdown, fallbackUsed }`.

### Active Trip Routing & Tracking
- `POST /api/v1/trips/:rideId/route` (ride passenger, assigned driver, or admin)
  - Computes/refreshes ORS road polyline from current GPS (or pickup) to destination, returning both ORS planned metrics and actual GPS metrics.
- `GET /api/v1/trips/:rideId/tracking` (ride passenger, assigned driver, or admin)
  - Returns complete trip snapshot: status, pickup/destination, driver location, `actualDistanceMeters`, `actualDurationSeconds`, `liveFare`, `trail`, and `plannedRoute`.
- `POST /api/v1/trips/:rideId/start` (assigned driver) — transitions `ACCEPTED` → `IN_PROGRESS`.
- `POST /api/v1/trips/:rideId/location` (assigned driver) — ingests GPS sample, updates `officialDistanceMeters`, emits live Socket.IO events.
- `POST /api/v1/trips/:rideId/complete` (assigned driver) — finalizes trip (`COMPLETED`), calculates final fare, and updates driver/vehicle operational availability.

---

## 4. Real-Time Socket.IO Events

Room subscription: `ride:join` (`{ rideId }`).

Events emitted by backend:
- `trip:started` — ride moved to `IN_PROGRESS`
- `trip:location:update` — latest driver coordinate (`latitude`, `longitude`, `heading`, `speedKmh`, `actualDistanceMeters`, `elapsedSeconds`)
- `trip:fare:updated` — updated live fare estimate (`totalFare`, `distanceKm`, `durationMinutes`)
- `trip:completed` — final trip summary (`finalDistanceMeters`, `finalDurationSeconds`, `finalFare`)
- `trip:tracking:sync` — state recovery payload on reconnect

---

## 5. Expo Native Build & Real Android Device Testing

`@maplibre/maplibre-react-native` includes native Android/iOS SDK bindings (`app.plugin.js`) and **cannot run inside standard Expo Go**.

### Building Preview / Development APKs with EAS
From `apps/passenger-mobile` or `apps/driver-mobile`:

```bash
eas build --platform android --profile preview
```

Or for a local development client:

```bash
npx expo prebuild --platform android
npx expo run:android
```

### Testing Checklist on Physical Android Devices
1. Install the EAS preview/development APK on two Android devices (one Passenger, one Driver) with GPS enabled.
2. Verify OpenFreeMap tiles render with attribution `© OpenFreeMap • OpenStreetMap` on Passenger Booking (`apps/passenger-mobile/app/rides/book.tsx`), Passenger Live Tracking (`apps/passenger-mobile/app/rides/[id].tsx`), and Driver Active Trip (`apps/driver-mobile/app/rides/[id].tsx`).
3. On Passenger Booking, select a destination and confirm the ORS blue dashed route polyline, planned distance, estimated duration, and estimated fare render without exposing `ORS_API_KEY`.
4. Dispatch/accept a ride, start the trip on the Driver device, walk or drive outdoors, and confirm:
   - Driver GPS trail (`#111111`) updates smoothly on both Driver and Passenger maps.
   - `actualDistanceMeters`, `elapsedSeconds`, and `liveFare` increment in real time on the Passenger screen via Socket.IO.
   - Completing the trip locks the final fare and returns the driver/vehicle to available status.
