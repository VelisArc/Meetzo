import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createR2Bucket } from "../src/storage/r2.js";
import { isCanonicalStorageKey, isPrivateStorageNamespace } from "../src/shared/storageKeys.js";

const dir = mkdtempSync(join(tmpdir(), "meetzo-storage-keys-"));
try {
  const bucket = createR2Bucket(dir);
  await bucket.put("member/photo.jpg", Buffer.from("photo"));
  for (const key of ["member//photo.jpg", "member/./photo.jpg", "member\\photo.jpg", "/member/photo.jpg", "member/../photo.jpg", ".meta/key", "member/.hidden"]) {
    assert.equal(isCanonicalStorageKey(key), false);
    await assert.rejects(() => bucket.get(key));
    await assert.rejects(() => bucket.delete(key));
  }
  for (const key of ["Verification-Selfies/member/a.jpg", "private-albums/member/a.jpg", "member/stories/a.jpg", "time-capsules/member/a.jpg", "couple-memories/a.jpg"]) {
    assert.equal(isPrivateStorageNamespace(key), true);
  }
  assert.equal(isPrivateStorageNamespace("member/photo.jpg"), false);
  assert.equal(await bucket.get("MEMBER/PHOTO.JPG"), null);
  await bucket.delete("MEMBER/PHOTO.JPG");
  assert.ok(await bucket.get("member/photo.jpg"));
  console.log("storage key normalization ok");
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
