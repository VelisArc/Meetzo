#!/usr/bin/env node
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meetzo-copy-baseline-"));

try {
  const project = path.join(tempRoot, "fixture");
  const messagesDir = path.join(project, "messages");
  const baselinePath = path.join(tempRoot, "baseline.json");
  const english = "This is a fixture phrase for regression";
  fs.mkdirSync(messagesDir, { recursive: true });
  fs.writeFileSync(
    path.join(messagesDir, "en.json"),
    JSON.stringify({ feature: { title: english }, legal: { refund: "This legal fixture stays in English" } }),
  );
  fs.writeFileSync(
    path.join(messagesDir, "fr.json"),
    JSON.stringify({ feature: { title: english }, legal: { refund: "This legal fixture stays in English" } }),
  );

  const auditPath = path.join(__dirname, "untranslated-copy.cjs");
  const runAudit = () =>
    spawnSync(process.execPath, [auditPath, `--baseline=${baselinePath}`, project], {
      encoding: "utf8",
    });

  fs.writeFileSync(baselinePath, "{}\n");
  const unapproved = runAudit();
  assert.equal(unapproved.status, 1, "new untranslated copy must fail the baseline check");
  assert.match(unapproved.stderr, /New or changed untranslated product strings/);
  assert.ok(unapproved.stderr.includes(`${project}/fr/feature.title`));

  const key = `${project}/fr/feature.title`;
  const sourceHash = createHash("sha256").update(english).digest("hex");
  fs.writeFileSync(baselinePath, `${JSON.stringify({ [key]: sourceHash })}\n`);
  const approved = runAudit();
  assert.equal(approved.status, 0, "known backlog entries and legal strings must pass");
  assert.match(approved.stdout, /copy baseline: 1 known, 0 new\/changed, 0 resolved/);

  fs.writeFileSync(baselinePath, `${JSON.stringify({ [key]: "0".repeat(64) })}\n`);
  const changed = runAudit();
  assert.equal(changed.status, 1, "changed English source text must require a new translation");
  assert.ok(changed.stderr.includes(`${project}/fr/feature.title`));

  console.log("copy-audit baseline: new and changed untranslated strings fail; approved backlog and legal strings pass");
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
