"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

// Archives are extracted only into a newly created, private staging directory.
function inspectPhotoArchive(archive) {
  const options = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  const names = execFileSync("tar", ["-tzf", archive], options).split(/\r?\n/).filter(Boolean);
  const details = execFileSync("tar", ["-tvzf", archive], options).split(/\r?\n/).filter(Boolean);
  if (!names.length || details.length !== names.length || details.some((line) => !["-", "d"].includes(line[0]))) {
    throw new Error("Photo archive must contain only regular files and directories");
  }
  const root = names[0].split("/")[0];
  if (!root || names.some((name) => name.startsWith("/") || name.includes("\\") ||
      name.split("/").some((part) => part === ".." || part === ".") || name.split("/")[0] !== root)) {
    throw new Error("Unsafe photo archive paths");
  }
  return { root, names };
}

function extractPhotoArchive(archive, staging) {
  const { root, names } = inspectPhotoArchive(archive);
  if (fs.readdirSync(staging).length) throw new Error("Photo staging directory must be empty");
  execFileSync("tar", ["-xzf", archive, "-C", staging, "--no-same-owner", "--no-same-permissions"]);
  const directory = path.join(staging, root);
  if (!fs.lstatSync(directory).isDirectory()) throw new Error("Photo archive has no root directory");
  return { directory, names, root };
}

module.exports = { inspectPhotoArchive, extractPhotoArchive };
