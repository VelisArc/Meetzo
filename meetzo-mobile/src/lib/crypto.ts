/**
 * Legacy chat recovery only.
 *
 * New chat messages are plaintext application content sent over HTTPS. These
 * helpers exist solely to read old E2EE envelopes during the one-time history
 * migration; this module intentionally has no key-generation or encryption
 * functions.
 */
const LEGACY_STORAGE_KEY = "meetzo_private_key";
const ALGORITHM = "RSA-OAEP";

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length > 16_384) {
    throw new Error("Invalid legacy key data");
  }
  const binary = atob(value);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function decryptLegacyMessage(
  encryptedContent: string,
  encryptedKey: string,
  iv: string,
  privateKeyBase64: string,
): Promise<string> {
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    fromBase64(privateKeyBase64),
    { name: ALGORITHM, hash: "SHA-256" },
    false,
    ["decrypt"],
  );

  let candidateKeys: string[];
  try {
    const parsed = JSON.parse(encryptedKey) as { r?: unknown; s?: unknown; keys?: unknown } | unknown[];
    if (Array.isArray(parsed)) candidateKeys = parsed.filter((v): v is string => typeof v === "string");
    else if (parsed && typeof parsed === "object" && Array.isArray((parsed as { keys?: unknown }).keys)) {
      candidateKeys = ((parsed as { keys: unknown[] }).keys).filter((v): v is string => typeof v === "string");
    } else if (parsed && typeof parsed === "object") {
      const wrapped = parsed as { r?: unknown; s?: unknown };
      candidateKeys = [wrapped.r, wrapped.s].filter((v): v is string => typeof v === "string");
    } else candidateKeys = [encryptedKey];
  } catch {
    candidateKeys = [encryptedKey];
  }

  let aesKey: CryptoKey | null = null;
  let lastError: unknown;
  for (const candidate of candidateKeys) {
    try {
      const rawKey = await crypto.subtle.decrypt({ name: ALGORITHM }, privateKey, fromBase64(candidate));
      aesKey = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!aesKey) throw lastError || new Error("Legacy message key is unavailable");

  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(iv) },
    aesKey,
    fromBase64(encryptedContent),
  );
  return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
}

export function getStoredPrivateKey(uid?: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return uid ? localStorage.getItem(`${LEGACY_STORAGE_KEY}_${uid}`) : localStorage.getItem(LEGACY_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storePrivateKey(key: string, uid: string): void {
  if (typeof window === "undefined" || !uid || !key) return;
  try {
    localStorage.setItem(`${LEGACY_STORAGE_KEY}_${uid}`, key);
  } catch {
    // Storage can be disabled or full; legacy recovery remains best-effort.
  }
}

export function getStoredPrivateKeys(uid: string): string[] {
  if (typeof window === "undefined" || !uid) return [];
  const values: string[] = [];
  try {
    const current = getStoredPrivateKey(uid);
    if (current) values.push(current);
    const archive = JSON.parse(localStorage.getItem(`${LEGACY_STORAGE_KEY}_archive_${uid}`) || "[]") as unknown;
    if (Array.isArray(archive)) {
      for (const key of archive) if (typeof key === "string" && key && !values.includes(key)) values.push(key);
    }
  } catch {
    // Current key can still be tried if only the archive is malformed.
  }
  return values.slice(0, 8);
}
