"use client";

/**
 * Chat-key backup.
 *
 * The device's E2EE private key lives in localStorage, which a reinstall or a
 * phone switch deletes — and every message wrapped for the old key is then
 * permanently unreadable on that device. This module wraps the private key with
 * an AES key derived from the account password so the server can hold something
 * it cannot open.
 *
 * The password is only ever held in memory for the length of a call, never
 * written to storage and never sent anywhere: what goes to the API is the
 * PBKDF2 salt, the IV and the ciphertext. Losing the password therefore loses
 * the backup, which is the intended trade — a server-side "forgot password"
 * reset cannot hand over chat history it never had the ability to read.
 */

import { getStoredPrivateKey, storePrivateKey } from "./crypto";
import { getKeyBackup, putKeyBackup } from "./database";

/**
 * The session password, kept in memory only. `loadUserProfileImpl` is a module
 * function in the web provider, so the value it protects has to live outside
 * the component tree rather than be threaded through eight parameters. It is
 * cleared on sign-out and never written to any storage.
 */
let sessionPassword: string | null = null;

export function setSessionPassword(password: string | null): void {
  sessionPassword = password;
}

export function hasSessionPassword(): boolean {
  return Boolean(sessionPassword);
}

/**
 * Restore on a device that has lost its key; otherwise make sure the server
 * holds a copy wrapped with the password this session supplied. Runs silently:
 * chat works either way, only recovery is at risk.
 */
export async function syncChatKeyBackup(uid: string): Promise<void> {
  const password = sessionPassword;
  if (!password || !uid) return;
  try {
    const remote = await getKeyBackup();
    // Recover before creating/uploading a new key. Never overwrite an existing
    // backup with a newly generated key after reinstall or device migration.
    if (remote) {
      await restorePrivateKeyFromBackup(uid, remote, password);
      return;
    }
    if (!getStoredPrivateKey(uid)) return;
    const mine = await wrapPrivateKeyWithPassword(uid, password);
    if (!mine) return;
    if (remote && backupFingerprint(mine) === backupFingerprint(remote)) return;
    await putKeyBackup(mine);
  } catch (err) {
    console.warn("[chat-key] backup sync failed:", err instanceof Error ? err.message : err);
  }
}

const ITERATIONS = 210_000;
const KEY_LENGTH = 256;

export interface KeyBackupEnvelope {
  v: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  ct: string;
  pub?: string;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function deriveAesKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as unknown as BufferSource, iterations: ITERATIONS, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: KEY_LENGTH },
    false,
    ["encrypt", "decrypt"]
  );
}

/** Wraps the device's stored private key. Returns null when there is nothing to back up. */
export async function wrapPrivateKeyWithPassword(uid: string, password: string): Promise<KeyBackupEnvelope | null> {
  const privateKey = getStoredPrivateKey(uid);
  if (!privateKey || !password || !uid) return null;
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(password, salt);
    const ct = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as unknown as BufferSource },
      key,
      new TextEncoder().encode(privateKey)
    );
    return {
      v: 1,
      kdf: "PBKDF2-SHA256",
      iterations: ITERATIONS,
      salt: toBase64(salt.buffer),
      iv: toBase64(iv.buffer),
      ct: toBase64(ct),
    };
  } catch {
    return null;
  }
}

/**
 * Opens a backup and installs the key it protects. Throws when the password is
 * wrong — AES-GCM authentication makes that a definite answer, not a guess.
 */
export async function restorePrivateKeyFromBackup(uid: string, backup: KeyBackupEnvelope, password: string): Promise<void> {
  if (!backup || backup.v !== 1 || backup.kdf !== "PBKDF2-SHA256") {
    throw new Error("This backup is not in a format this app can read.");
  }
  const key = await deriveAesKey(password, fromBase64(backup.salt));
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(backup.iv) as unknown as BufferSource },
    key,
    fromBase64(backup.ct) as unknown as BufferSource
  );
  const privateKey = new TextDecoder().decode(plain);
  if (!privateKey || privateKey.length < 100) throw new Error("The restored key looks incomplete.");
  storePrivateKey(privateKey, uid);
}

/** Canonical form, so "is this worth uploading?" is a string compare. */
export function backupFingerprint(envelope: KeyBackupEnvelope): string {
  const raw = envelope as unknown as Record<string, unknown>;
  return JSON.stringify([raw.v, raw.kdf, raw.iterations, raw.salt, raw.iv, raw.ct, raw.pub ?? null]);
}
