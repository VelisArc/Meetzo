import { countries } from "@/lib/countries";
import type { UserProfile } from "@/types/profile";

const COUNTRY_BY_KEY = new Map(
  countries.map((country) => [country.normalize("NFKC").trim().toLocaleLowerCase("en-US"), country]),
);

function canonicalCountry(value: string): string {
  const key = value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
  return COUNTRY_BY_KEY.get(key) || "";
}

function cityFrom(value: string): string {
  const parts = value.normalize("NFKC").split(",").map((part) => part.trim().replace(/\s+/g, " ")).filter(Boolean);
  if (parts.length > 1 && canonicalCountry(parts[parts.length - 1])) parts.pop();

  const uniqueParts: string[] = [];
  for (const part of parts) {
    const previous = uniqueParts[uniqueParts.length - 1];
    if (!previous || previous.toLocaleLowerCase("en-US") !== part.toLocaleLowerCase("en-US")) uniqueParts.push(part);
  }
  if (uniqueParts.length === 1 && canonicalCountry(uniqueParts[0])) return "";
  return uniqueParts.join(", ");
}

function countryFrom(value: string): string {
  const raw = value.normalize("NFKC").trim();
  if (!raw) return "";
  const tail = raw.includes(",") ? raw.slice(raw.lastIndexOf(",") + 1) : raw;
  return canonicalCountry(tail);
}

/** Format a privacy-safe, normalized city/country label from profile fields. */
export function formatProfileLocation(profile: Pick<UserProfile, "location" | "city" | "country"> | null | undefined): string {
  if (!profile) return "";
  const city = typeof profile.city === "string" ? profile.city.trim() : "";
  const location = typeof profile.location === "string" ? profile.location.trim() : "";
  const suppliedCountry = typeof profile.country === "string" ? profile.country.trim() : "";
  const country = canonicalCountry(suppliedCountry) || countryFrom(location);
  const place = [city, location].map(cityFrom).find(Boolean) || "";

  const labels = [place, country].filter((value, index, all) =>
    Boolean(value) && all.findIndex((candidate) => candidate.toLocaleLowerCase("en-US") === value.toLocaleLowerCase("en-US")) === index,
  );
  return labels.join(", ");
}
