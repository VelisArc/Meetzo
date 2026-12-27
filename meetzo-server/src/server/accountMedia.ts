import { getDB, getPhotos, type R2BucketAdapter } from "./env.js";

const PAGE_SIZE = 1000;
const DELETE_BATCH_SIZE = 500;

/**
 * All object namespaces written by the API on behalf of a member.
 * Add new per-member upload namespaces here so both deletion paths stay whole.
 */
export function accountMediaPrefixes(uid: string): string[] {
  return [
    `${uid}/`,
    `chat/${uid}/`,
    `private-albums/${uid}/`,
    `voice-intros/${uid}/`,
    `time-capsules/${uid}/`,
    `verification-selfies/${uid}/`,
  ];
}

/**
 * Remove every object owned by a member, following every storage page. A
 * failed or non-advancing listing must fail the operation so the caller can
 * leave the account intact and safely retry; silently succeeding would leave
 * private media behind after the profile and its references were erased.
 */
export async function deleteAccountMediaFromBucket(
  bucket: Pick<R2BucketAdapter, "list" | "delete">,
  uid: string,
): Promise<number> {
  if (!uid) throw new Error("Cannot purge account media without a uid");

  let deleted = 0;
  for (const prefix of accountMediaPrefixes(uid)) {
    let cursor: string | undefined;
    const visitedCursors = new Set<string>();

    while (true) {
      const page = await bucket.list({
        prefix,
        limit: PAGE_SIZE,
        ...(cursor ? { cursor } : {}),
      });
      if (!page || !Array.isArray(page.objects) || typeof page.truncated !== "boolean") {
        throw new Error("Object storage returned an invalid listing page");
      }

      const keys = [...new Set(page.objects
        .map((object) => object && typeof object.key === "string" ? object.key : "")
        .filter((key) => key.startsWith(prefix)))];

      for (let start = 0; start < keys.length; start += DELETE_BATCH_SIZE) {
        const batch = keys.slice(start, start + DELETE_BATCH_SIZE);
        await bucket.delete(batch);
        deleted += batch.length;
      }

      if (!page.truncated) break;

      const nextCursor = page.cursor;
      if (!nextCursor || visitedCursors.has(nextCursor)) {
        throw new Error("Object storage listing did not provide a forward cursor");
      }
      visitedCursors.add(nextCursor);
      cursor = nextCursor;
    }
  }

  return deleted;
}

export async function deleteAccountMedia(uid: string): Promise<number> {
  const bucket = getPhotos();
  const photos = await getDB().prepare(`
    SELECT DISTINCT photo_url FROM couple_memories
    WHERE photo_url GLOB 'couple-memories/*' AND (created_by_uid = ?
      OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?))
  `).bind(uid, uid).all<{ photo_url: string }>();
  // Deleting either participant also removes their shared capsule row. Its
  // media is stored under the sender's namespace, which may belong to the
  // other participant.
  const capsules = await getDB().prepare(`
    SELECT id, sender_uid, media_key FROM time_capsules
    WHERE media_key IS NOT NULL AND (sender_uid = ? OR recipient_uid = ?)
  `).bind(uid, uid).all<{ id: string; sender_uid: string; media_key: string }>();
  const keys = [...new Set([
    ...(photos.results ?? []).map((row) => row.photo_url),
    ...(capsules.results ?? []).filter((row) =>
      row.media_key.startsWith(`time-capsules/${row.sender_uid}/${row.id}/`)).map((row) => row.media_key),
  ])];
  for (let start = 0; start < keys.length; start += DELETE_BATCH_SIZE) {
    await bucket.delete(keys.slice(start, start + DELETE_BATCH_SIZE));
  }
  return keys.length + await deleteAccountMediaFromBucket(bucket, uid);
}
