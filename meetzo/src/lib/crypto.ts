"use client";

const ALGORITHM = "RSA-OAEP";
const HASH = "SHA-256";
const AES_ALGORITHM = "AES-GCM";
const AES_KEY_LENGTH = 256;

export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

export async function generateKeyPair(): Promise<KeyPair> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: ALGORITHM,
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: HASH,
    },
    true,
    ["encrypt", "decrypt"]
  );

  const publicKeyExported = await crypto.subtle.exportKey("spki", keyPair.publicKey);
  const privateKeyExported = await crypto.subtle.exportKey("pkcs8", keyPair.privateKey);

  return {
    publicKey: btoa(String.fromCharCode(...new Uint8Array(publicKeyExported))),
    privateKey: btoa(String.fromCharCode(...new Uint8Array(privateKeyExported))),
  };
}

export async function encryptMessage(plaintext: string, recipientPublicKeyBase64: string): Promise<{ encryptedContent: string; encryptedKey: string; iv: string }> {
  const aesKey = await crypto.subtle.generateKey(
    { name: AES_ALGORITHM, length: AES_KEY_LENGTH },
    true,
    ["encrypt", "decrypt"]
  );

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);

  const ciphertext = await crypto.subtle.encrypt(
    { name: AES_ALGORITHM, iv },
    aesKey,
    encoded
  );

  const rawAesKey = await crypto.subtle.exportKey("raw", aesKey);

  const publicKeyBuffer = Uint8Array.from(atob(recipientPublicKeyBase64), (c) => c.charCodeAt(0));
  const publicKey = await crypto.subtle.importKey(
    "spki",
    publicKeyBuffer,
    { name: ALGORITHM, hash: HASH },
    false,
    ["encrypt"]
  );

  const encryptedKey = await crypto.subtle.encrypt(
    { name: ALGORITHM },
    publicKey,
    rawAesKey
  );

  return {
    encryptedContent: btoa(String.fromCharCode(...new Uint8Array(ciphertext))),
    encryptedKey: btoa(String.fromCharCode(...new Uint8Array(encryptedKey))),
    iv: btoa(String.fromCharCode(...iv)),
  };
}

export async function decryptMessage(
  encryptedContent: string,
  encryptedKey: string,
  iv: string,
  privateKeyBase64: string
): Promise<string> {
  const privateKeyBuffer = Uint8Array.from(atob(privateKeyBase64), (c) => c.charCodeAt(0));
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyBuffer,
    { name: ALGORITHM, hash: HASH },
    false,
    ["decrypt"]
  );

  const encryptedKeyBuffer = Uint8Array.from(atob(encryptedKey), (c) => c.charCodeAt(0));
  const rawAesKeyBuffer = await crypto.subtle.decrypt(
    { name: ALGORITHM },
    privateKey,
    encryptedKeyBuffer
  );

  const aesKey = await crypto.subtle.importKey(
    "raw",
    rawAesKeyBuffer,
    { name: AES_ALGORITHM, length: AES_KEY_LENGTH },
    false,
    ["decrypt"]
  );

  const ivBuffer = Uint8Array.from(atob(iv), (c) => c.charCodeAt(0));
  const ciphertextBuffer = Uint8Array.from(atob(encryptedContent), (c) => c.charCodeAt(0));

  const decrypted = await crypto.subtle.decrypt(
    { name: AES_ALGORITHM, iv: ivBuffer },
    aesKey,
    ciphertextBuffer
  );

  return new TextDecoder().decode(decrypted);
}

const STORAGE_KEY = "meetzo_private_key";

export function storePrivateKey(key: string): void {
  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, key);
  }
}

export function getStoredPrivateKey(): string | null {
  if (typeof window !== "undefined") {
    return localStorage.getItem(STORAGE_KEY);
  }
  return null;
}

export function clearStoredPrivateKey(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem(STORAGE_KEY);
  }
}
