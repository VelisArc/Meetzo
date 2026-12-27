import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createR2Bucket } from "../src/storage/r2.js";
import { isCanonicalStorageKey, isPrivateStorageNamespace } from "../src/shared/storageKeys.js";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "meetzo-storage-"));
try {
  const bucket = createR2Bucket(root);
  const keys = ["owner/one.jpg", "owner/two.jpg", "owner/three.jpg"];
  for (const key of keys) await bucket.put(key, Buffer.from("image"), {
    httpMetadata: { contentType: "image/jpeg" }, customMetadata: { private: "true" },
  });
  await bucket.put("other/keep.jpg", Buffer.from("keep"));
  assert.equal((await bucket.head(keys[0])).customMetadata.private, "true");
  assert.equal(isCanonicalStorageKey(".meta/secrets.json"), false);
  for (const key of ["owner/stories/file.mp4", "verification-selfies/owner/file.jpg",
    "private-albums/owner/file.jpg", "time-capsules/owner/id/file.jpg"]) {
    assert.equal(isPrivateStorageNamespace(key), true);
  }
  const first = await bucket.list({ prefix: "owner/", limit: 1 });
  assert.equal(first.truncated, true);
  await bucket.delete(first.objects.map((object) => object.key));
  const second = await bucket.list({ prefix: "owner/", limit: 10, cursor: first.cursor });
  assert.equal(second.objects.length, 2);
  assert.ok(await bucket.head("other/keep.jpg"));

  // Corrupt access metadata must fail closed instead of becoming public.
  const digest = crypto.createHash("sha256").update(keys[1]).digest("hex");
  await fs.writeFile(path.join(root, ".meta", digest + ".json"), "{");
  await assert.rejects(() => bucket.head(keys[1]));
  await assert.rejects(() => bucket.get(keys[1]));
  console.log("Storage lifecycle and metadata isolation passed");
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
