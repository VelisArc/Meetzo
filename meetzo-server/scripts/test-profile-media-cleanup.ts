import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const dir = mkdtempSync(join(tmpdir(), "meetzo-voice-cleanup-"));
process.env.DB_PATH = join(dir, "test.sqlite");
process.env.PHOTOS_DIR = join(dir, "photos");
const { getDB, getPhotos, closeDB } = await import("../src/server/env.js");
try {
  const { runMigrations } = await import("../src/migrate.js");
  const { handleVoiceIntro, handlePhoto, handlePhotoServe, handleProfile, handleVerificationPhoto } = await import("../src/server/api.js");
  const { runSingleEcosystemWorker } = await import("../src/server/ecosystemWorkers.js");
  runMigrations(process.env.DB_PATH);
  const db = getDB().raw;
  const stamp = new Date().toISOString();
  db.prepare("INSERT INTO profiles(uid,email,full_name,created_at,updated_at) VALUES(?,?,?,?,?)")
    .run("member", "member@example.com", "Member", stamp, stamp);
  const app = new Hono<{ Variables: AppVariables }>();
  app.use("*", async (c, next) => { c.set("user", { uid: c.req.header("x-test-uid") || "member" }); await next(); });
  app.post("/voice", handleVoiceIntro);
  app.delete("/voice", handleVoiceIntro);
  app.post("/photo", handlePhoto);
  app.delete("/photo", handlePhoto);
  app.post("/profile", handleProfile);
  app.post("/verification", handleVerificationPhoto);
  app.get("/verification", handleVerificationPhoto);
  app.get("/photos/*", handlePhotoServe);
  app.get("/photo", handlePhoto);
  const upload = async () => {
    const form = new FormData();
    form.append("file", new Blob([Buffer.alloc(2048)], { type: "audio/webm" }), "intro.webm");
    const response = await app.request("/voice", { method: "POST", body: form });
    assert.equal(response.status, 201);
    return (await response.json() as { url: string }).url.split("/photos/")[1];
  };
  const first = await upload();
  const second = await upload();
  assert.equal((await runSingleEcosystemWorker("media_delete")).status, "ok");
  assert.equal(await getPhotos().head(first), null);
  assert.ok(await getPhotos().head(second));
  assert.equal((await app.request("/voice", { method: "DELETE" })).status, 200);
  assert.equal((await runSingleEcosystemWorker("media_delete")).status, "ok");
  assert.equal(await getPhotos().head(second), null);
  const uploadPhoto = async () => {
    const response = await app.request("/photo", { method: "POST", headers: { "content-type": "image/png" },
      body: new Uint8Array([137,80,78,71,13,10,26,10, ...Array(32).fill(0)]) });
    assert.equal(response.status, 200);
    return await response.json() as { key: string; url: string };
  };
  const photo = await uploadPhoto();
  const save = (photos: string[]) => app.request("/profile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ photos }) });
  assert.equal((await save([photo.url])).status, 200);
  assert.equal((await app.request(`/photo?key=${encodeURIComponent(photo.key)}`, { method: "DELETE" })).status, 409);
  await runSingleEcosystemWorker("media_delete");
  assert.ok(await getPhotos().head(photo.key));
  assert.equal((await save([])).status, 200);
  await runSingleEcosystemWorker("media_delete");
  assert.equal(await getPhotos().head(photo.key), null);
  db.prepare("UPDATE profiles SET age=25,gender='other',location='Pune',photos='[\"https://example.com/photo.jpg\"]' WHERE uid='member'").run();
  const uploadSelfie = () => app.request("/verification", { method: "POST", headers: { "content-type": "image/png" },
    body: new Uint8Array([137,80,78,71,13,10,26,10, ...Array(32).fill(0)]) });
  assert.equal((await uploadSelfie()).status, 201);
  const selfie = String((db.prepare("SELECT verified_photo_url FROM profiles WHERE uid='member'").get() as { verified_photo_url: string }).verified_photo_url);
  assert.equal((await app.request(`/photos/${selfie}`)).status, 404);
  assert.equal((await app.request(`/photo?key=${encodeURIComponent(selfie)}`)).status, 404);
  assert.equal((await app.request("/verification?uid=member")).status, 200);
  assert.equal((await app.request("/verification?uid=member", { headers: { "x-test-uid": "stranger" } })).status, 403);
  assert.equal((await uploadSelfie()).status, 201);
  await runSingleEcosystemWorker("media_delete");
  assert.equal(await getPhotos().head(selfie), null);
  const legacy = await uploadPhoto();
  db.prepare("UPDATE profiles SET verified_photo_url=? WHERE uid='member'").run(legacy.url);
  assert.equal((await app.request(`/photos/${legacy.key}`)).status, 404);
  assert.equal((await app.request(`/photo?key=${encodeURIComponent(legacy.key)}`)).status, 404);
  for (const alias of [legacy.key.replace("/", "//"), legacy.key.replace("/", "/./"), legacy.key.replace("/", "\\")]) {
    assert.equal((await app.request(`/photo?key=${encodeURIComponent(alias)}`)).status, 400);
  }
  assert.equal((await app.request("/verification?uid=member")).status, 200);
  const migrated = (db.prepare("SELECT verified_photo_url FROM profiles WHERE uid='member'").get() as { verified_photo_url: string }).verified_photo_url;
  assert.ok(migrated.startsWith("verification-selfies/member/"));
  await runSingleEcosystemWorker("media_delete");
  assert.equal(await getPhotos().head(legacy.key), null);
  assert.ok(await getPhotos().head(migrated));
  const { reconcileVerificationMedia } = await import("../src/server/verificationMediaReconciliation.js");
  const orphan = "verification-selfies/member/orphan.png";
  await getPhotos().put(orphan, Buffer.from("orphan"), { customMetadata: { private: "true" } });
  db.prepare("DELETE FROM media_reconciliation_state").run();
  assert.equal(await reconcileVerificationMedia(Date.now()), 0);
  db.prepare("DELETE FROM media_reconciliation_state").run();
  assert.ok(await reconcileVerificationMedia(Date.now() + 3 * 24 * 60 * 60_000) >= 1);
  assert.ok(db.prepare("SELECT id FROM durable_jobs WHERE id=?").get(`verification-orphan:${orphan}`));
  assert.equal((db.prepare("SELECT count(*) AS n FROM durable_jobs WHERE id=?").get(`verification-orphan:${migrated}`) as { n: number }).n, 0);
  db.prepare("UPDATE durable_jobs SET run_at=? WHERE id=?").run(stamp, `verification-orphan:${orphan}`);
  db.prepare(`INSERT INTO legal_holds(id,name,hold_type,scope_json,issued_by,effective_from,created_at,updated_at)
    VALUES('test-hold','Test','investigation','{"uids":["member"]}','admin',?,?,?)`).run(stamp, stamp, stamp);
  await runSingleEcosystemWorker("media_delete");
  assert.ok(await getPhotos().head(orphan));
  assert.equal((db.prepare("SELECT last_error FROM durable_jobs WHERE id=?").get(`verification-orphan:${orphan}`) as { last_error: string }).last_error, "legal_hold");
  db.prepare("UPDATE legal_holds SET status='lifted' WHERE id='test-hold'").run();
  db.prepare("UPDATE durable_jobs SET run_at=? WHERE id=?").run(stamp, `verification-orphan:${orphan}`);
  await runSingleEcosystemWorker("media_delete");
  assert.equal(await getPhotos().head(orphan), null);
  assert.ok(await getPhotos().head(migrated));
  console.log("profile media cleanup ok");
} finally {
  closeDB();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
