export interface ValidLatLng {
  latitude: number;
  longitude: number;
}

export function toValidCoordinate(
  latitude: unknown,
  longitude: unknown
): ValidLatLng | null {
  if (latitude === null || latitude === undefined || longitude === null || longitude === undefined) {
    return null;
  }
  if (typeof latitude === 'string' && latitude.trim() === '') return null;
  if (typeof longitude === 'string' && longitude.trim() === '') return null;

  const lat = Number(latitude);
  const lng = Number(longitude);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return { latitude: lat, longitude: lng };
}

export function isValidCoordinate(latitude: unknown, longitude: unknown): boolean {
  return toValidCoordinate(latitude, longitude) !== null;
}

export function normalizeMapLocation(source: unknown): ValidLatLng | null {
  if (!source || typeof source !== 'object') return null;
  const location = source as Record<string, unknown>;
  return toValidCoordinate(
    location.latitude ??
      location.lat ??
      (location.location as Record<string, unknown> | undefined)?.latitude,
    location.longitude ??
      location.lng ??
      location.lon ??
      (location.location as Record<string, unknown> | undefined)?.longitude
  );
}

export interface SafeFlyToMap {
  flyTo: (
    center: [number, number],
    zoom: number,
    options?: { duration?: number }
  ) => unknown;
  getSize: () => { x: number; y: number };
}

export function safelyFlyTo(
  map: SafeFlyToMap,
  rideId: string,
  rawLocation: unknown,
  zoom: unknown
): boolean {
  const coordinate = normalizeMapLocation(rawLocation);
  const raw = rawLocation && typeof rawLocation === 'object'
    ? rawLocation as Record<string, unknown>
    : {};
  const latitude = coordinate?.latitude ?? raw.latitude ?? raw.lat ?? null;
  const longitude = coordinate?.longitude ?? raw.longitude ?? raw.lng ?? raw.lon ?? null;
  const validZoomInput =
    (typeof zoom === 'number' || typeof zoom === 'string') &&
    !(typeof zoom === 'string' && zoom.trim() === '');
  const zoomNumber = validZoomInput ? Number(zoom) : Number.NaN;
  const validZoom = Number.isFinite(zoomNumber) && zoomNumber >= 0 && zoomNumber <= 20;
  const mapSize = map.getSize();
  const validMapSize =
    Number.isFinite(mapSize.x) &&
    Number.isFinite(mapSize.y) &&
    mapSize.x > 0 &&
    mapSize.y > 0;
  const valid = coordinate !== null && validZoom && validMapSize;

  if (!valid) {
    console.debug('[LiveRideMonitor] blocked flyTo target', {
      sourceFile: 'coordinates.ts',
      sourceFunction: 'safelyFlyTo',
      caller: 'RideLiveMapInner.tsx:MapFocusController',
      rideId,
      rawLocation,
      latitude,
      longitude,
      zoom: zoomNumber,
      mapSize,
      reason: !coordinate
        ? 'invalid-coordinate'
        : !validZoom
          ? 'invalid-zoom'
          : 'map-container-has-no-size',
      valid,
    });
  }

  if (!valid || !coordinate) return false;
  console.debug('[LiveRideMonitor] flyTo input', {
    sourceFile: 'coordinates.ts',
    sourceFunction: 'safelyFlyTo',
    caller: 'RideLiveMapInner.tsx:MapFocusController',
    selectedRideId: rideId,
    dataSource: 'selectedRide.currentDriverLocation',
    rawLocation,
    latitude: coordinate.latitude,
    longitude: coordinate.longitude,
    zoom: zoomNumber,
    mapSize,
    valid,
  });
  map.flyTo([coordinate.latitude, coordinate.longitude], zoomNumber, { duration: 0.55 });
  return true;
}

