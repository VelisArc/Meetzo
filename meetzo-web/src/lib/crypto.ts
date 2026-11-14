"use client";

const ALGORITHM = "RSA-OAEP";
const HASH = "SHA-256";
const AES_ALGORITHM = "AES-GCM";
const AES_KEY_LENGTH = 256;

export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

// `String.fromCharCode(...bytes)` passes one argument per byte. V8 throws
// RangeError above ~65k arguments, and a 20,000-character emoji message can
// produce an 80KB ciphertext, so encode in bounded chunks instead.
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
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
    publicKey: bytesToBase64(new Uint8Array(publicKeyExported)),
    privateKey: bytesToBase64(new Uint8Array(privateKeyExported)),
  };
}

function b64ToUint8(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function encryptMessage(
  plaintext: string,
  recipientPublicKeyBase64: string | string[],
  senderPublicKeyBase64?: string | string[]
): Promise<{ encryptedContent: string; encryptedKey: string; iv: string }> {
  const aesKey = await crypto.subtle.generateKey(
    { name: AES_ALGORITHM, length: AES_KEY_LENGTH },
    true,
    ["encrypt", "decrypt"]
  );

  const ivBuf = new ArrayBuffer(12);
  const iv = crypto.getRandomValues(new Uint8Array(ivBuf));
  const encoded = new TextEncoder().encode(plaintext);

  const ciphertext = await crypto.subtle.encrypt(
    { name: AES_ALGORITHM, iv },
    aesKey,
    encoded
  );

  const rawAesKey = await crypto.subtle.exportKey("raw", aesKey);

  const wrapFor = async (publicKeyBase64: string): Promise<string> => {
    const key = await crypto.subtle.importKey(
      "spki",
      b64ToUint8(publicKeyBase64),
      { name: ALGORITHM, hash: HASH },
      false,
      ["encrypt"]
    );
    const wrapped = await crypto.subtle.encrypt({ name: ALGORITHM }, key, rawAesKey);
    return bytesToBase64(new Uint8Array(wrapped));
  };

  const toList = (value: string | string[] | undefined): string[] => {
    if (!value) return [];
    return (Array.isArray(value) ? value : [value]).filter(
      (key): key is string => typeof key === "string" && key.length > 0
    );
  };

  // A profile may publish one key per signed-in device. Wrap the message key
  // for every recipient device plus every sender device, so history stays
  // readable on any device that contributed a key. Dedupe to keep the
  // envelope small when both sides used the same key.
  const recipientKeys = Array.from(new Set(toList(recipientPublicKeyBase64)));
  const senderKeys = Array.from(new Set(toList(senderPublicKeyBase64))).filter(
    (key) => !recipientKeys.includes(key)
  );
  if (recipientKeys.length === 0) {
    throw new Error("No recipient public key");
  }

  const recipientWrapped: string[] = [];
  for (const key of recipientKeys) recipientWrapped.push(await wrapFor(key));

  const senderWrapped: string[] = [];
  for (const key of senderKeys) {
    try {
      senderWrapped.push(await wrapFor(key));
    } catch {
      // Skip a corrupt sibling-device key instead of losing the message.
    }
  }

  let finalEncryptedKey: string;
  if (recipientWrapped.length === 1 && senderWrapped.length === 0) {
    finalEncryptedKey = recipientWrapped[0];
  } else if (recipientWrapped.length === 1 && senderWrapped.length === 1) {
    // Legacy shape: older clients can still decrypt the common single-device
    // conversation.
    finalEncryptedKey = JSON.stringify({ r: recipientWrapped[0], s: senderWrapped[0] });
  } else {
    finalEncryptedKey = JSON.stringify({ keys: [...recipientWrapped, ...senderWrapped] });
  }

  return {
    encryptedContent: bytesToBase64(new Uint8Array(ciphertext)),
    encryptedKey: finalEncryptedKey,
    iv: bytesToBase64(new Uint8Array(iv.buffer)),
  };
}

async function decryptAesKey(encryptedKeyBuffer: Uint8Array<ArrayBuffer>, privateKey: CryptoKey): Promise<CryptoKey> {
  const rawAesKeyBuffer = await crypto.subtle.decrypt(
    { name: ALGORITHM },
    privateKey,
    encryptedKeyBuffer
  );

  return await crypto.subtle.importKey(
    "raw",
    rawAesKeyBuffer,
    { name: AES_ALGORITHM, length: AES_KEY_LENGTH },
    false,
    ["decrypt"]
  );
}

export async function decryptMessage(
  encryptedContent: string,
  encryptedKey: string,
  iv: string,
  privateKeyBase64: string
): Promise<string> {
  const privateKeyBuffer = b64ToUint8(privateKeyBase64);
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyBuffer,
    { name: ALGORITHM, hash: HASH },
    false,
    ["decrypt"]
  );

  let candidateKeys: string[] = [];
  try {
    const parsed = JSON.parse(encryptedKey) as {
      r?: string;
      s?: string;
      keys?: unknown;
    };
    if (Array.isArray(parsed)) {
      candidateKeys = parsed.filter((v): v is string => typeof v === "string" && v.length > 0);
    } else if (parsed && Array.isArray(parsed.keys)) {
      candidateKeys = parsed.keys.filter((v): v is string => typeof v === "string" && v.length > 0);
    } else if (parsed && (parsed.r || parsed.s)) {
      if (parsed.r) candidateKeys.push(parsed.r);
      if (parsed.s) candidateKeys.push(parsed.s);
    } else {
      candidateKeys = [encryptedKey];
    }
  } catch {
    candidateKeys = [encryptedKey];
  }

  let aesKey: CryptoKey | null = null;
  let lastError: unknown = null;

  for (const candidate of candidateKeys) {
    try {
      const buffer = b64ToUint8(candidate);
      aesKey = await decryptAesKey(buffer, privateKey);
      break;
    } catch (e) {
      lastError = e;
    }
  }

  if (!aesKey) {
    throw lastError || new Error("Failed to decrypt AES key");
  }

  const ivBuffer = b64ToUint8(iv);
  const ciphertextBuffer = b64ToUint8(encryptedContent);

  const decrypted = await crypto.subtle.decrypt(
    { name: AES_ALGORITHM, iv: ivBuffer },
    aesKey,
    ciphertextBuffer
  );

  return new TextDecoder().decode(decrypted);
}

const STORAGE_KEY = "meetzo_private_key";

export function storePrivateKey(key: string, uid?: string): void {
  if (typeof window !== "undefined") {
    // Never overwrite the unscoped legacy slot with another account's key:
    // on a shared device that would make the first user's history unreadable.
    if (uid) {
      const previous = localStorage.getItem(`${STORAGE_KEY}_${uid}`);
      if (previous && previous !== key) {
        const archiveName = `${STORAGE_KEY}_archive_${uid}`;
        let archive: string[] = [];
        try { archive = JSON.parse(localStorage.getItem(archiveName) || "[]"); } catch { /* repair malformed archive */ }
        if (!Array.isArray(archive)) archive = [];
        localStorage.setItem(archiveName, JSON.stringify(Array.from(new Set([...archive.filter((value) => typeof value === "string"), previous]))));
      }
      localStorage.setItem(`${STORAGE_KEY}_${uid}`, key);
    } else {
      localStorage.setItem(STORAGE_KEY, key);
    }
  }
}

export function getStoredPrivateKey(uid?: string): string | null {
  if (typeof window !== "undefined") {
    // Scoped lookup only. Falling back to the global slot handed account B
    // account A's private key on shared devices (placeholder decryption and a
    // later overwrite of A's legacy key).
    if (uid) return localStorage.getItem(`${STORAGE_KEY}_${uid}`);
    return localStorage.getItem(STORAGE_KEY);
  }
  return null;
}

export function clearStoredPrivateKey(uid?: string): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem(STORAGE_KEY);
    if (uid) {
      localStorage.removeItem(`${STORAGE_KEY}_${uid}`);
      localStorage.removeItem(`${STORAGE_KEY}_archive_${uid}`);
    }
  }
}

/** Recover the public half without rotating an existing private key. */
export async function publicKeyFromPrivate(privateKey: string): Promise<string> {
  const key = await crypto.subtle.importKey("pkcs8", b64ToUint8(privateKey), { name: ALGORITHM, hash: HASH }, true, ["decrypt"]);
  const jwk = await crypto.subtle.exportKey("jwk", key);
  const publicKey = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RSA-OAEP-256", ext: true, key_ops: ["encrypt"] }, { name: ALGORITHM, hash: HASH }, true, ["encrypt"]);
  return bytesToBase64(new Uint8Array(await crypto.subtle.exportKey("spki", publicKey)));
}

/** Scoped historical keys are retained when restoring another device's backup. */
export function getStoredPrivateKeys(uid: string): string[] {
  const current = getStoredPrivateKey(uid);
  let archived: unknown = [];
  try { archived = JSON.parse(localStorage.getItem(`${STORAGE_KEY}_archive_${uid}`) || "[]"); } catch { /* no archive */ }
  return Array.from(new Set([current, ...(Array.isArray(archived) ? archived : [])].filter((key): key is string => typeof key === "string" && key.length > 0)));
}
