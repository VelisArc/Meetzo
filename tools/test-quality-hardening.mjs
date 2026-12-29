import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProfileSessionCache, purgeLegacyProfiles } from "../meetzo-web/src/lib/profileSessionCache.ts";
import { scanMediaStorage, getMediaStorageMetrics } from "../meetzo-server/src/server/storageMetrics.ts";

let clock = 100;
const cache = new ProfileSessionCache(30, () => clock);
cache.set("alice", { private: "secret" });
assert.equal(cache.get("alice"), undefined, "anonymous sessions cannot seed owner cache");
cache.setOwner("alice");
const a = cache.snapshot();
cache.set("bob", { private: "other" });
assert.equal(cache.get("bob"), undefined, "other profiles cannot enter owner cache");
cache.set("alice", { private: "secret" }, a);
assert.deepEqual(cache.get("alice"), { private: "secret" });
clock += 31;
assert.equal(cache.get("alice"), undefined, "cached data expires");
cache.set("alice", { private: "secret" });
cache.setOwner("bob");
assert.equal(cache.get("alice"), undefined, "account transitions clear private cache");
cache.set("bob", { private: "stale" }, a);
assert.equal(cache.get("bob"), undefined, "stale in-flight data cannot repopulate the new cache");
cache.set("bob", { private: "fresh" });
cache.delete("bob");
assert.equal(cache.get("bob"), undefined, "authorization failure or deletion invalidates cached profile");
cache.set("bob", { private: "new" });
cache.setOwner(null);
assert.equal(cache.get("bob"), undefined, "logout clears owner cache");

const old = new Map([["meetzo.profile.alice", "private"], ["meetzo.profile.bob", "private"], ["theme", "dark"]]);
purgeLegacyProfiles({
  get length() { return old.size; },
  key: (index) => [...old.keys()][index] ?? null,
  removeItem: (key) => { old.delete(key); },
});
assert.deepEqual([...old], [["theme", "dark"]]);

const root = await mkdtemp(join(tmpdir(), "meetzo-storage-test-"));
try {
  await mkdir(join(root, "first"));
  await mkdir(join(root, "second"));
  await mkdir(join(root, ".meta"));
  await writeFile(join(root, "first", "one"), "a");
  await writeFile(join(root, "second", "two"), "bc");
  await writeFile(join(root, ".meta", "ignore"), "metadata");
  await symlink(join(root, "second"), join(root, "link"));
  const complete = await scanMediaStorage(root);
  assert.equal(complete.complete, true);
  assert.equal(complete.objects, 2);
  assert.equal(complete.bytes, 3);
  assert.equal((await scanMediaStorage(root, 1)).complete, false, "global bound returns partial result");
  const concurrent = await Promise.all([getMediaStorageMetrics(root), getMediaStorageMetrics(root)]);
  assert.strictEqual(concurrent[0], concurrent[1], "concurrent requests share one scan");
  await writeFile(join(root, "three"), "d");
  assert.equal((await getMediaStorageMetrics(root)).objects, 2, "recent metrics are cached");
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("profile session cache and storage scan regression tests passed");
