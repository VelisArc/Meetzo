"use client";

// End-to-end encryption helpers for 1:1 chat.
//
// Model: every account owns an RSA-OAEP key pair. The public key is published
// on the profile; the private key never leaves this device (localStorage).
// Each message gets a fresh AES-GCM-256 content key, wrapped once for the
// recipient and once for the sender (so the sender can re-read history on the
// same device).
//
// Messages that are not encrypted (legacy rows, Telegram-bridged messages)
// pass through unchanged, so the rollout is backwards compatible.

import {
  decryptMessage,
  encryptMessage,
  generateKeyPair,
  getStoredPrivateKey,
  storePrivateKey,
} from "./crypto";
import { updateProfile } from "./database";

const PUBLIC_KEY_PREFIX = "meetzo_public_key";
export const ENCRYPTED_MESSAGE_PLACEHOLDER = "🔒 Encrypted message";

interface EncryptedEnvelope {
  e2ee: 1;
  c: string;
  k: string;
  iv: string;
}

function publicKeyName(uid: string): string {
  return `${PUBLIC_KEY_PREFIX}_${uid}`;
}

export function getStoredPublicKey(uid?: string): string | null {
  if (typeof window === "undefined" || !uid) return null;
  try {
    return localStorage.getItem(publicKeyName(uid));
  } catch {
    return null;
  }
}

/**
 * Makes sure this device has a key pair and that the profile advertises the
 * matching public key. Runs once per login; safe to call repeatedly.
 *
 * A second device without a local key generates and publishes a new pair
 * (its old messages stay decryptable only on the original device — that is
 * the trade-off of never uploading private keys).
 */
export async function ensureE2EEKeys(uid: string, serverPublicKey?: string | null): Promise<void> {
  if (typeof window === "undefined" || !uid) return;
  try {
    const existingPrivate = getStoredPrivateKey(uid);
    const existingPublic = getStoredPublicKey(uid);

    if (existingPrivate && existingPublic) {
      // Never overwrite a key another device already published; doing so
      // would ping-pong keys and make both devices undecryptable.
      if (!serverPublicKey) {
        await updateProfile(uid, { publicKey: existingPublic });
      }
      return;
    }

    const keyPair = await generateKeyPair();
    storePrivateKey(keyPair.privateKey, uid);
    try {
      localStorage.setItem(publicKeyName(uid), keyPair.publicKey);
    } catch {
      return;
    }
    await updateProfile(uid, { publicKey: keyPair.publicKey });
  } catch (err) {
    // E2EE is best-effort at rollout: never block login if Web Crypto or the
    // profile sync fails. Messages then fall back to transport encryption.
    console.warn("[e2ee] key setup failed:", err instanceof Error ? err.message : err);
  }
}

export function isEncryptedContent(raw?: string | null): boolean {
  if (!raw || raw.charCodeAt(0) !== 123 /* { */) return false;
  try {
    const parsed = JSON.parse(raw) as Partial<EncryptedEnvelope>;
    return parsed?.e2ee === 1 && typeof parsed.c === "string" && typeof parsed.k === "string" && typeof parsed.iv === "string";
  } catch {
    return false;
  }
}

/** Encrypts a plaintext/structured payload for one partner. */
export async function encryptMessageContent(
  plaintext: string,
  partnerPublicKey: string | null | undefined,
  uid: string
): Promise<string> {
  if (!partnerPublicKey || !uid) return plaintext;
  try {
    // Make sure a sender key exists so this device can decrypt its own copy
    // of the message after a history reload.
    if (!getStoredPublicKey(uid)) {
      await ensureE2EEKeys(uid);
    }
    const myPublicKey = getStoredPublicKey(uid) || undefined;
    const { encryptedContent, encryptedKey, iv } = await encryptMessage(
      plaintext,
      partnerPublicKey,
      myPublicKey
    );
    const envelope: EncryptedEnvelope = { e2ee: 1, c: encryptedContent, k: encryptedKey, iv };
    return JSON.stringify(envelope);
  } catch {
    // Do not lose the user's message if Web Crypto fails mid-send.
    return plaintext;
  }
}

/** Decrypts a stored message; plaintext rows pass through unchanged. */
export async function decryptMessageContent(raw: string, uid: string): Promise<string> {
  if (!isEncryptedContent(raw)) return raw;
  try {
    const envelope = JSON.parse(raw) as EncryptedEnvelope;
    const privateKey = getStoredPrivateKey(uid);
    if (!privateKey) return ENCRYPTED_MESSAGE_PLACEHOLDER;
    return await decryptMessage(envelope.c, envelope.k, envelope.iv, privateKey);
  } catch {
    return ENCRYPTED_MESSAGE_PLACEHOLDER;
  }
}
