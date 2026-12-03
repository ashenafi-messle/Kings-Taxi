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

