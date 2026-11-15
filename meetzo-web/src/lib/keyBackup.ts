"use client";

/** Password-wrapped backups are read-only legacy recovery data. */
import { getStoredPrivateKey, storePrivateKey } from "./crypto";
import { getKeyBackup } from "./database";

let sessionPassword: string | null = null;

export function setSessionPassword(password: string | null): void {
  sessionPassword = password;
}

export interface KeyBackupEnvelope {
  v: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  ct: string;
  pub?: string;
}

function fromBase64(value: string, maxLength: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== "string" || value.length > maxLength || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error("Invalid legacy backup data");
  }
  const binary = atob(value);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveAesKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
}

async function restorePrivateKey(uid: string, backup: KeyBackupEnvelope, password: string): Promise<void> {
  if (!backup || backup.v !== 1 || backup.kdf !== "PBKDF2-SHA256"
      || !Number.isInteger(backup.iterations) || backup.iterations < 100_000 || backup.iterations > 2_000_000) {
    throw new Error("Legacy chat recovery data is not supported.");
  }
  const salt = fromBase64(backup.salt, 128);
  const iv = fromBase64(backup.iv, 32);
  const ciphertext = fromBase64(backup.ct, 8192);
  if (salt.byteLength < 16 || iv.byteLength !== 12 || ciphertext.byteLength < 100) {
    throw new Error("Legacy chat recovery data is incomplete.");
  }
  const key = await deriveAesKey(password, salt, backup.iterations);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  const privateKey = new TextDecoder("utf-8", { fatal: true }).decode(plain);
  if (privateKey.length < 100) throw new Error("Legacy chat recovery key is incomplete.");
  storePrivateKey(privateKey, uid);
}

/** Restores an old key only when this account lacks a local copy. */
export async function restoreLegacyChatKey(uid: string): Promise<boolean> {
  if (!uid) return false;
  if (getStoredPrivateKey(uid)) return true;
  const password = sessionPassword;
  if (!password) return false;
  try {
    const backup = await getKeyBackup();
    if (!backup) return false;
    await restorePrivateKey(uid, backup, password);
    return Boolean(getStoredPrivateKey(uid));
  } catch (error) {
    console.info("Legacy chat history recovery was unavailable on this device.", error instanceof Error ? error.message : "");
    return false;
  }
}
