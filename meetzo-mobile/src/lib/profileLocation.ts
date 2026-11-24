import type { UserProfile } from "@/types/profile";

/** Build one privacy-aware label from the API's city, location and country fields. */
export function formatProfileLocation(profile: Pick<UserProfile, "location" | "city" | "country"> | null | undefined): string {
  if (!profile) return "";
  const city = typeof profile.city === "string" ? profile.city.trim() : "";
  const location = typeof profile.location === "string" ? profile.location.trim() : "";
  const country = typeof profile.country === "string" ? profile.country.trim() : "";
  let place = city || location;

  // Older profile rows may store "City, Country" in location while city is empty.
  if (!city && country && place.includes(",")) {
    const parts = place.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length > 1 && parts[parts.length - 1].toLocaleLowerCase() === country.toLocaleLowerCase()) {
      place = parts.slice(0, -1).join(", ");
    }
  }

  const labels = [place, country].filter((value, index, all) =>
    Boolean(value) && all.findIndex((candidate) => candidate.toLocaleLowerCase() === value.toLocaleLowerCase()) === index
  );
  return labels.join(", ");
}
