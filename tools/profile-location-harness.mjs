#!/usr/bin/env node
import assert from "node:assert/strict";
import { formatProfileLocation } from "../meetzo-web/src/lib/profileLocation.ts";

const cases = [
  {
    name: "admin profile shows the distinct country from the API",
    profile: { city: "Jhalida", location: "Jhalida", country: "India" },
    expected: "Jhalida, India",
  },
  {
    name: "legacy duplicate city/country renders only once",
    profile: { city: "Jhalida", location: "Jhalida", country: "Jhalida" },
    expected: "Jhalida",
  },
  {
    name: "legacy combined location keeps a distinct country",
    profile: { city: "", location: "Jhalida, India", country: "India" },
    expected: "Jhalida, India",
  },
  {
    name: "case-insensitive duplicate fields render once",
    profile: { city: "Jhalida", location: "Jhalida", country: "jhalida" },
    expected: "Jhalida",
  },
  {
    name: "missing location stays empty",
    profile: null,
    expected: "",
  },
];

for (const testCase of cases) {
  assert.equal(formatProfileLocation(testCase.profile), testCase.expected, testCase.name);
}

console.log(`profile-location: ${cases.length} passed, 0 failed`);
