/**
 * Durable, account-scoped queue for messages that have not received a server
 * acknowledgement yet. IndexedDB is the primary store; localStorage is only a
 * constrained fallback for WebViews where IndexedDB cannot be opened.
 *
 * Message bodies are plaintext by product design. Entries are kept on this
 * device only until the server acknowledges them or the user deletes them.
 */
export interface PendingChatDelivery {
  uid: string;
  matchId: string;
  targetUid: string;
  messageId: string;
  content: string;
  replyTo: string | null;
  createdAt: number;
  lastAttemptAt: number;
}

const DB_NAME = "meetzo-chat-outbox-v1";
const STORE_NAME = "messages";
const FALLBACK_KEY = "meetzo.chat.outbox.v1";
const PURGE_KEY = "meetzo.chat.outbox.purge.v1";
const MAX_FALLBACK_ROWS = 250;
const MAX_CONTENT_LENGTH = 32_000;

function keyOf(uid: string, messageId: string): string {
  return `${uid}\u0000${messageId}`;
}

function validRow(value: unknown): value is PendingChatDelivery {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<PendingChatDelivery>;
  return typeof row.uid === "string" && row.uid.length > 0
    && typeof row.matchId === "string" && row.matchId.length > 0
    && typeof row.targetUid === "string" && row.targetUid.length > 0
    && typeof row.messageId === "string" && row.messageId.length > 0
    && typeof row.content === "string" && row.content.length > 0 && row.content.length <= MAX_CONTENT_LENGTH
    && (row.replyTo === null || typeof row.replyTo === "string")
    && Number.isFinite(row.createdAt) && Number.isFinite(row.lastAttemptAt);
}

function pendingPurges(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(PURGE_KEY) || "[]");
    return Array.isArray(value) ? value.filter((uid): uid is string => typeof uid === "string" && uid.length > 0) : [];
  } catch { return []; }
}

/** Finish account-deletion cleanup if IndexedDB was unavailable at deletion time. */
async function purgeMarkedUsers(db: IDBDatabase): Promise<void> {
  const users = pendingPurges();
  if (!users.length) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const index = tx.objectStore(STORE_NAME).index("by_user");
    for (const uid of users) {
      const request = index.openCursor(IDBKeyRange.only(uid));
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) { cursor.delete(); cursor.continue(); }
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error("Message cleanup failed"));
  });
  // Preserve markers added by another tab while this transaction was running.
  writeFallback(readFallback());
  window.localStorage.setItem(PURGE_KEY, JSON.stringify(pendingPurges().filter((uid) => !users.includes(uid))));
}

function openOutbox(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB unavailable"));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
        store.createIndex("by_user_match", ["uid", "matchId"], { unique: false });
        store.createIndex("by_user", "uid", { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      void purgeMarkedUsers(db).then(() => resolve(db), (error) => { db.close(); reject(error); });
    };
    request.onerror = () => reject(request.error || new Error("Could not open message outbox"));
    request.onblocked = () => reject(new Error("Message outbox upgrade is blocked"));
  });
}

function runTransaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openOutbox().then((db) => new Promise<T>((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(STORE_NAME, mode);
      const request = operation(transaction.objectStore(STORE_NAME));
      let result: T;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error || new Error("Message outbox request failed"));
      transaction.oncomplete = () => { db.close(); resolve(result!); };
      transaction.onerror = () => { db.close(); reject(transaction.error || new Error("Message outbox transaction failed")); };
      transaction.onabort = () => { db.close(); reject(transaction.error || new Error("Message outbox transaction was aborted")); };
    } catch (error) {
      db.close();
      reject(error);
    }
  }));
}

function readFallback(): PendingChatDelivery[] {
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    const rows: unknown = raw ? JSON.parse(raw) : [];
    const purged = new Set(pendingPurges());
    return Array.isArray(rows) ? rows.filter(validRow).filter((row) => !purged.has(row.uid)) : [];
  } catch {
    return [];
  }
}

function writeFallback(rows: PendingChatDelivery[]): void {
  if (rows.length > MAX_FALLBACK_ROWS) {
    throw new Error("The local message queue is full. Reconnect and retry pending messages first.");
  }
  try {
    window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(rows));
  } catch {
    throw new Error("This device could not save the message for retry.");
  }
}

export async function savePendingChatDelivery(
  input: Omit<PendingChatDelivery, "createdAt" | "lastAttemptAt"> & { createdAt?: number },
): Promise<void> {
  if (typeof window === "undefined" || !validRow({
    ...input,
    createdAt: input.createdAt ?? Date.now(),
    lastAttemptAt: Date.now(),
  })) throw new Error("Invalid pending chat message");

  const rows = readFallback();
  const previous = rows.find((row) => row.uid === input.uid && row.messageId === input.messageId);
  const row: PendingChatDelivery = {
    ...input,
    replyTo: input.replyTo ?? null,
    createdAt: input.createdAt ?? previous?.createdAt ?? Date.now(),
    lastAttemptAt: Date.now(),
  };
  try {
    await runTransaction("readwrite", (store) => store.put({ ...row, key: keyOf(row.uid, row.messageId) }));
    // Keep fallback entries only for items not known to IndexedDB. This lets a
    // later upgrade recover a row written during a temporary IDB outage.
    try {
      writeFallback(rows.filter((item) => item.uid !== row.uid || item.messageId !== row.messageId));
    } catch {
      // The IndexedDB commit is already durable; localStorage cleanup is best effort.
    }
  } catch {
    writeFallback([...rows.filter((item) => item.uid !== row.uid || item.messageId !== row.messageId), row]);
  }
}

export async function listPendingChatDeliveries(uid: string, matchId: string): Promise<PendingChatDelivery[]> {
  if (typeof window === "undefined" || !uid || !matchId) return [];
  return listDeliveries(uid, matchId);
}

/** Read the entire account queue so closed conversations can also recover. */
export async function listAccountPendingChatDeliveries(uid: string): Promise<PendingChatDelivery[]> {
  return listDeliveries(uid);
}

async function listDeliveries(uid: string, matchId?: string): Promise<PendingChatDelivery[]> {
  if (typeof window === "undefined" || !uid) return [];
  const merged = new Map<string, PendingChatDelivery>();
  try {
    const rows = await runTransaction<unknown[]>("readonly", (store) => matchId
      ? store.index("by_user_match").getAll([uid, matchId])
      : store.index("by_user").getAll(uid));
    for (const value of rows) {
      if (validRow(value)) merged.set(keyOf(value.uid, value.messageId), value);
    }
  } catch {
    // The local fallback below remains usable when IndexedDB is disabled.
  }
  for (const row of readFallback()) {
    if (row.uid === uid && (!matchId || row.matchId === matchId) && !merged.has(keyOf(uid, row.messageId))) {
      merged.set(keyOf(uid, row.messageId), row);
    }
  }
  return [...merged.values()].sort((a, b) => a.createdAt - b.createdAt);
}

export async function removePendingChatDelivery(uid: string, messageId: string): Promise<void> {
  if (typeof window === "undefined" || !uid || !messageId) return;
  const fallback = readFallback();
  try {
    await runTransaction("readwrite", (store) => store.delete(keyOf(uid, messageId)));
  } catch {
    // A message stored in IndexedDB may still exist. Do not report a successful
    // removal unless this message was actually stored in the fallback.
    if (!fallback.some((row) => row.uid === uid && row.messageId === messageId)) {
      throw new Error("Could not remove the pending message from this device.");
    }
  }
  const current = readFallback();
  const remaining = current.filter((row) => row.uid !== uid || row.messageId !== messageId);
  if (remaining.length !== current.length) writeFallback(remaining);
}

export async function clearPendingChatDeliveries(uid: string): Promise<void> {
  if (typeof window === "undefined" || !uid) return;
  // Persist the cleanup request before opening IndexedDB. A temporary database
  // failure must not leave a deleted account's messages indefinitely on this device.
  try { window.localStorage.setItem(PURGE_KEY, JSON.stringify([...new Set([...pendingPurges(), uid])])); } catch { /* storage unavailable */ }
  try {
    const db = await openOutbox();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const request = transaction.objectStore(STORE_NAME).index("by_user").openCursor(IDBKeyRange.only(uid));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        cursor.delete();
        cursor.continue();
      };
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => { db.close(); reject(transaction.error); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    });
  } catch {
    // local fallback is still cleared below.
  }
  writeFallback(readFallback().filter((row) => row.uid !== uid));
}
