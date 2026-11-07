/**
 * PayU Hosted Checkout signature contract: `npm run test:payu`.
 *
 * A wrong request hash makes PayU reject every checkout; a wrong reverse hash
 * makes the API ignore captured payments. Both are pure functions, so they are
 * pinned here against canonical strings and fixed digests — no database, no
 * network, no .env.
 */
import crypto from "node:crypto";
import {
  payUHash,
  payURequestHash,
  payUSafeEqualHex,
  payUSafeField,
  verifyPayUResponseHash,
} from "../src/shared/payuSignature.js";

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string): void {
  if (ok) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const SALT = "eCwWELxi";
const KEY = "gtKFFx";
const fields: Record<string, string> = {
  key: KEY,
  txnid: "MZ20261107abc",
  amount: "89.00",
  productinfo: "Meetzo premium_weekly",
  firstname: "member",
  email: "member@example.com",
  udf1: "uid-1",
  udf2: "premium_weekly",
  udf3: "en",
  udf4: "",
  udf5: "",
};

// The canonical request string is spelled out here instead of being read from
// the helper, so a reordered field list fails this test immediately.
const canonicalRequest = [
  "gtKFFx", "MZ20261107abc", "89.00", "Meetzo premium_weekly", "member",
  "member@example.com", "uid-1", "premium_weekly", "en", "", "",
  "", "", "", "", "", SALT,
].join("|");
const expectedRequestHash = "24decc7cab7f3df9dda82fd16cc1c63839cee661a6f549ab85a38b5818aa908433ef99a71a9ae298194d5042c0af99b01317312942078887a538732b3daecf11";

check("request hash matches the canonical field order", payUHash(canonicalRequest) === expectedRequestHash);
check("payURequestHash produces the canonical digest", payURequestHash(fields, SALT) === expectedRequestHash);

const reordered = payURequestHash({ ...fields, amount: "89.01" }, SALT);
check("a changed amount changes the digest", reordered !== expectedRequestHash);
check("a missing udf still occupies its slot", payURequestHash({ ...fields, udf1: "" }, SALT) !== expectedRequestHash);

const response: Record<string, string> = {
  status: "success",
  udf1: "uid-1",
  udf2: "premium_weekly",
  udf3: "en",
  udf4: "",
  udf5: "",
  email: "member@example.com",
  firstname: "member",
  productinfo: "Meetzo premium_weekly",
  amount: "89.00",
  txnid: "MZ20261107abc",
  key: KEY,
};
const canonicalResponse = [
  SALT, "success", "", "", "", "", "", "", "", "en", "premium_weekly",
  "uid-1", "member@example.com", "member", "Meetzo premium_weekly", "89.00",
  "MZ20261107abc", KEY,
].join("|");
response.hash = payUHash(canonicalResponse);

check("reverse hash matches the canonical field order", response.hash === "850266b94770a1f308fccc0a0b4c6dfada96c90b37a19bfbff1211204ba89011d2485c0e67e0ded5b07ba3f89f168b6142d6519b48e60adca7c2644ef16bedce");
check("a valid PayU response is accepted", verifyPayUResponseHash(response, SALT));
check("a tampered amount is rejected", !verifyPayUResponseHash({ ...response, amount: "1.00" }, SALT));
check("a tampered status is rejected", !verifyPayUResponseHash({ ...response, status: "failed" }, SALT));
check("a tampered txnid is rejected", !verifyPayUResponseHash({ ...response, txnid: "MZOTHER" }, SALT));
check("a different salt is rejected", !verifyPayUResponseHash(response, "wrong-salt"));
check("an empty hash is rejected", !verifyPayUResponseHash({ ...response, hash: "" }, SALT));
check("a malformed hash is rejected", !verifyPayUResponseHash({ ...response, hash: "abc" }, SALT));

const additionalCharges = "12.50";
const charged = {
  ...response,
  additionalCharges,
  hash: payUHash(["12.50", SALT, "success", "", "", "", "", "", "", "", "en", "premium_weekly",
    "uid-1", "member@example.com", "member", "Meetzo premium_weekly", "89.00",
    "MZ20261107abc", KEY].join("|")),
};
check("the additionalCharges variant is accepted", verifyPayUResponseHash(charged, SALT));
check("the additionalCharges variant is pinned", charged.hash === "4646216770436f43fc47052e3dee322c976e5e0e60670a74e3692077f95ff3fc1d8af21706b840c8ce2604bd3552ccf6500012b4d800d4bf0ffa4dc04c64a649");

check("pipe characters cannot shift fields", payUSafeField("a|b\r\nc") === "a b  c");
check("free-text fields are bounded", payUSafeField("x".repeat(500), 20).length === 20);
check("timing-safe compare accepts a real digest", payUSafeEqualHex(expectedRequestHash, expectedRequestHash));
check("timing-safe compare rejects a short value", !payUSafeEqualHex(expectedRequestHash, "abc"));
check("timing-safe compare rejects non-hex", !payUSafeEqualHex(expectedRequestHash, "z".repeat(128)));
check("SHA-512 output is 128 hex characters", /^[a-f0-9]{128}$/.test(expectedRequestHash));

// Independent digest sanity check: if node's crypto ever changes encoding the
// pinned vectors above would fail, but this keeps the reason obvious.
check(
  "the pinned digest is a real SHA-512 of the canonical string",
  crypto.createHash("sha512").update(canonicalRequest, "utf8").digest("hex") === expectedRequestHash,
);

console.log(`\npayu-signature: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
