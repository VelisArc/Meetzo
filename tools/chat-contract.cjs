#!/usr/bin/env node
"use strict";

// Protect plaintext chat delivery from accidental encryption regressions and
// ensure the durable outbox is committed before any network send.
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const failures = [];
const clients = [
  "meetzo-mobile/src/components/ChatWindow.tsx",
  "meetzo-web/src/components/ChatWindow.tsx",
];

for (const file of clients) {
  const source = read(file);
  const sendStart = source.indexOf("const sendPayload = useCallback");
  const sendEnd = source.indexOf("const flushOutbox = useCallback", sendStart + 1);
  const sendPath = sendStart >= 0 ? source.slice(sendStart, sendEnd < 0 ? undefined : sendEnd) : "";
  const saveAt = sendPath.indexOf("await savePendingChatDelivery(");
  const networkAt = sendPath.indexOf(".sendMessage(");
  if (saveAt < 0 || networkAt < 0 || saveAt >= networkAt) {
    failures.push(`${file}: persist the plaintext message in the durable outbox before sending it`);
  }
  if (/encryptMessage|encryptChatMessage|generateChatKey|publishChatKey|e2eeEncrypted|lockedOnThisDevice/i.test(source)) {
    failures.push(`${file}: active chat UI must not add message encryption or a locked-message state`);
  }
}

const server = read("meetzo-server/src/server/chat.ts");
const handlerStart = server.indexOf('if (event === "send_message")');
const handlerEnd = server.indexOf('\n    if (event === "', handlerStart + 1);
const handler = handlerStart >= 0 ? server.slice(handlerStart, handlerEnd < 0 ? undefined : handlerEnd) : "";
const commitAt = handler.indexOf("await persistNewMessage(");
const broadcastAt = handler.indexOf("sendToUid(");
if (commitAt < 0 || broadcastAt < 0 || commitAt >= broadcastAt) {
  failures.push("meetzo-server/src/server/chat.ts: commit each new message before websocket delivery");
}

if (failures.length) {
  console.error("Plaintext chat contract failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log("Plaintext chat contract OK: durable client outbox and database-first server delivery are wired.");
}
