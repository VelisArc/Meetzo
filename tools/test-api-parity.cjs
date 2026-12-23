const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const result = spawnSync(process.execPath, [path.join(__dirname, "api-parity.cjs")], {
  cwd: root,
  encoding: "utf8",
  timeout: 30_000,
});

assert.equal(result.error, undefined, result.error?.message);
assert.equal(result.status, 0, `${result.stdout || ""}\n${result.stderr || ""}`);
assert.match(result.stdout, /No missing endpoints\./);
assert.match(result.stdout, /No method mismatches\./);

const deadSection = result.stdout.split("UNCONSUMED SERVER ROUTES — no client can reach these:")[1] || "";
for (const route of [
  "/api/group-chats/*/bans",
  "/api/group-chats/*/calls",
  "/api/group-chats/*/calls/*/join",
  "/api/group-chats/*/reports",
  "/api/group-chats/*/reports/*/action",
  "/api/group-chats/*/members/*/role",
]) {
  assert.ok(!deadSection.includes(route), `a live group-chat client consumer was misclassified as unconsumed: ${route}`);
}

for (const route of [
  "/api/relationship/couples",
  "/api/relationship/couple-invitations",
  "/api/relationship/couple-invitations/*/respond",
  "/api/relationship/couple-invitations/*/cancel",
  "/api/relationship/couple/*/health",
  "/api/relationship/health-assessment",
  "/api/relationship/couple/*/goals",
  "/api/relationship/goals",
  "/api/couple/spaces/*/pulse",
  "/api/couple/pulse/actions/*",
]) {
  assert.ok(!deadSection.includes(route), `a live relationship client consumer was misclassified as unconsumed: ${route}`);
}

console.log("api parity: composable URL helpers and named API wrappers resolve methods and consumers");
