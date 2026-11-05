/**
 * Offline checks for the chat-key backup validator: `npm run test:e2ee-backup`.
 *
 * The endpoint's whole job is to accept an opaque, bounded envelope and reject
 * anything else, so these tests are about the boundaries — no database, no
 * network, no password. Run it after touching e2eeBackup.ts.
 */
import { validateKeyBackup, MAX_BACKUP_JSON_LENGTH } from "../src/server/e2eeBackup.js";

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const b64 = (bytes: number) => "A".repeat(Math.ceil((bytes * 4) / 3));

const valid = {
  v: 1,
  kdf: "PBKDF2-SHA256",
  iterations: 210_000,
  salt: b64(16),
  iv: b64(12),
  ct: b64(1218),
  pub: b64(294),
};

const shape = validateKeyBackup(valid);
check("a real envelope is accepted", Boolean(shape.json), shape.error);

const parsed = JSON.parse(shape.json || "{}");
check(
  "stored JSON keeps exactly the expected fields",
  JSON.stringify(Object.keys(parsed).sort()) ===
    JSON.stringify(["ct", "iterations", "iv", "kdf", "pub", "salt", "v"]),
  Object.keys(parsed).join(",")
);
check("the stored blob is bounded", (shape.json || "").length <= MAX_BACKUP_JSON_LENGTH);

check("a non-object is rejected", Boolean(validateKeyBackup("nope").error));
check("an array is rejected", Boolean(validateKeyBackup([1, 2]).error));
check("a missing version is rejected", Boolean(validateKeyBackup({ ...valid, v: undefined }).error));
check("version 2 is refused rather than guessed", Boolean(validateKeyBackup({ ...valid, v: 2 }).error));
check("an unknown KDF is rejected", Boolean(validateKeyBackup({ ...valid, kdf: "scrypt" }).error));
check("a weak iteration count is rejected", Boolean(validateKeyBackup({ ...valid, iterations: 1000 }).error));
check("an absurd iteration count is rejected", Boolean(validateKeyBackup({ ...valid, iterations: 99_000_000 }).error));
check("a non-integer iteration count is rejected", Boolean(validateKeyBackup({ ...valid, iterations: 210_000.5 }).error));
check("a non-base64 salt is rejected", Boolean(validateKeyBackup({ ...valid, salt: "not base64!!" }).error));
check("a short IV is rejected", Boolean(validateKeyBackup({ ...valid, iv: "AAAA" }).error));
check("an oversized ciphertext is rejected", Boolean(validateKeyBackup({ ...valid, ct: b64(200_000) }).error));
check("a malformed pub is rejected", Boolean(validateKeyBackup({ ...valid, pub: "%%%" }).error));

// pub is optional: a client that has not published its public key yet must still
// be able to back up.
const noPub = validateKeyBackup({ ...valid, pub: undefined });
check("a backup without the public key is accepted", Boolean(noPub.json), noPub.error);
check("the omitted pub is not stored as undefined", !String(noPub.json).includes("pub"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
