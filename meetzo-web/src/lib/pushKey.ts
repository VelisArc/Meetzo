/** Decode an uncompressed P-256 VAPID public key, never a private key. */
export function decodeVapidPublicKey(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(value)) throw new Error("Invalid VAPID public key");
  const padded = value.replace(/=/g, "");
  const base64 = (padded + "=".repeat((4 - padded.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const decoded = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  if (decoded.length !== 65 || decoded[0] !== 4) throw new Error("Invalid VAPID public key");
  return decoded;
}

/** Unknown browser subscription key does not justify destructive replacement. */
export function isDifferentApplicationKey(current: ArrayBuffer | null, expected: Uint8Array): boolean {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length !== expected.length || bytes.some((value, index) => value !== expected[index]);
}
