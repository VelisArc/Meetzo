#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const projectDir = path.resolve(__dirname, "..", "meetzo-kotlin-android");
const isWindows = process.platform === "win32";
const wrapper = path.join(projectDir, isWindows ? "gradlew.bat" : "gradlew");
const result = spawnSync(wrapper, process.argv.slice(2), {
  cwd: projectDir,
  stdio: "inherit",
  shell: isWindows,
});

if (result.error) {
  console.error(`Unable to start the Gradle wrapper: ${result.error.message}`);
  process.exitCode = 1;
} else if (result.signal) {
  console.error(`Gradle stopped after signal ${result.signal}`);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
