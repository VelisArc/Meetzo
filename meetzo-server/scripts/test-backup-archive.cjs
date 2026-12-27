"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { execFileSync } = require("node:child_process");
const { inspectPhotoArchive, extractPhotoArchive } = require("./backup-archive.cjs");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meetzo-archive-test-"));
try {
  fs.mkdirSync(path.join(dir, "photos"));
  fs.writeFileSync(path.join(dir, "photos", "sample.jpg"), "sample");
  const archive = path.join(dir, "photos.tar.gz");
  execFileSync("tar", ["-czf", archive, "-C", dir, "photos"]);
  const staging = path.join(dir, "stage");
  fs.mkdirSync(staging);
  const extracted = extractPhotoArchive(archive, staging);
  assert.equal(fs.readFileSync(path.join(extracted.directory, "sample.jpg"), "utf8"), "sample");
  assert.throws(() => extractPhotoArchive(archive, staging), /empty/);

  // A tar symlink must be rejected before extraction.
  const header = Buffer.alloc(512);
  header.write("photos/link", 0);
  header.write("0000777\0", 100);
  header.write("00000000000\0", 124);
  header.fill(32, 148, 156);
  header.write("2", 156);
  header.write("../../outside", 157);
  header.write("ustar\0", 257);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148);
  const unsafe = path.join(dir, "unsafe.tar.gz");
  fs.writeFileSync(unsafe, zlib.gzipSync(Buffer.concat([header, Buffer.alloc(1024)])));
  assert.throws(() => inspectPhotoArchive(unsafe), /regular files and directories/);
  console.log("Backup archive validation passed");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
