import assert from "node:assert/strict";
import { accountMediaPrefixes, deleteAccountMediaFromBucket } from "../src/server/accountMedia.js";

type StoragePage = { objects: Array<{ key: string }>; truncated: boolean; cursor?: string };

class MemoryBucket {
  readonly objects: Set<string>;
  readonly deletedBatches: string[][] = [];
  readonly snapshots = new Map<string, string[]>();
  pageSize = 2;
  failListing = false;
  failDeletion = false;

  constructor(keys: string[]) {
    this.objects = new Set(keys);
  }

  async list(options?: unknown): Promise<StoragePage> {
    if (this.failListing) throw new Error("listing unavailable");
    const { prefix = "", cursor, limit = 1000 } = (options || {}) as {
      prefix?: string;
      cursor?: string;
      limit?: number;
    };
    if (!this.snapshots.has(prefix)) {
      this.snapshots.set(prefix, [...this.objects].filter((key) => key.startsWith(prefix)));
    }
    const keys = this.snapshots.get(prefix)!;
    const offset = cursor ? Number(cursor) : 0;
    const pageSize = Math.min(this.pageSize, limit);
    const page = keys.slice(offset, offset + pageSize);
    const nextOffset = offset + page.length;
    const truncated = nextOffset < keys.length;
    return {
      objects: page.map((key) => ({ key })),
      truncated,
      ...(truncated ? { cursor: String(nextOffset) } : {}),
    };
  }

  async delete(keys: string | string[]): Promise<void> {
    if (this.failDeletion) throw new Error("deletion unavailable");
    const batch = typeof keys === "string" ? [keys] : keys;
    this.deletedBatches.push(batch);
    for (const key of batch) this.objects.delete(key);
  }
}

async function main(): Promise<void> {
  assert.deepEqual(accountMediaPrefixes("member-a"), [
    "member-a/",
    "chat/member-a/",
    "private-albums/member-a/",
    "voice-intros/member-a/",
    "time-capsules/member-a/",
    "verification-selfies/member-a/",
  ]);

  const bucket = new MemoryBucket([
    "member-a/profile/1.jpg",
    "member-a/profile/2.jpg",
    "chat/member-a/message/1.jpg",
    "private-albums/member-a/album/1.jpg",
    "voice-intros/member-a/intro.webm",
    "time-capsules/member-a/capsule/secret.jpg",
    "time-capsules/member-b/capsule/keep.jpg",
    "member-a-other/profile/keep.jpg",
    "chat/member-b/message/keep.jpg",
  ]);
  bucket.pageSize = 1;

  const removed = await deleteAccountMediaFromBucket(bucket, "member-a");
  assert.equal(removed, 6, "all owner media should be removed across every page and namespace");
  assert.deepEqual([...bucket.objects].sort(), [
    "chat/member-b/message/keep.jpg",
    "member-a-other/profile/keep.jpg",
    "time-capsules/member-b/capsule/keep.jpg",
  ]);
  assert.ok(bucket.deletedBatches.every((batch) => batch.length <= 500));

  const missingCursor = {
    list: async () => ({ objects: [], truncated: true }),
    delete: async () => {},
  };
  await assert.rejects(
    () => deleteAccountMediaFromBucket(missingCursor, "member-a"),
    /forward cursor/,
  );

  const repeatedCursor = {
    list: async () => ({ objects: [], truncated: true, cursor: "same" }),
    delete: async () => {},
  };
  await assert.rejects(
    () => deleteAccountMediaFromBucket(repeatedCursor, "member-a"),
    /forward cursor/,
  );

  const failedDelete = new MemoryBucket(["member-a/profile/1.jpg"]);
  failedDelete.failDeletion = true;
  await assert.rejects(
    () => deleteAccountMediaFromBucket(failedDelete, "member-a"),
    /deletion unavailable/,
  );

  console.log("account-media: all namespaces, pagination, bounds and failure paths passed");
}

void main();
