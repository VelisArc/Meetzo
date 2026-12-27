/** Great-circle distance in kilometres. Invalid or absent coordinates have no distance. */
export function geographicDistanceKm(lat: unknown, lng: unknown, otherLat: unknown, otherLng: unknown): number | null {
  if (typeof lat !== "number" || typeof lng !== "number" || typeof otherLat !== "number" || typeof otherLng !== "number" ||
      ![lat, lng, otherLat, otherLng].every(Number.isFinite) ||
      Math.abs(lat) > 90 || Math.abs(otherLat) > 90 || Math.abs(lng) > 180 || Math.abs(otherLng) > 180) return null;
  const radians = (value: number) => value * Math.PI / 180;
  const a = Math.sin(radians(otherLat - lat) / 2) ** 2 +
    Math.cos(radians(lat)) * Math.cos(radians(otherLat)) * Math.sin(radians(otherLng - lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a))));
}
