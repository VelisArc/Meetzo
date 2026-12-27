/** Storage keys have one spelling so authorization checks and filesystem
 * resolution always refer to the same object. */
export function isCanonicalStorageKey(key: string): boolean {
  return Boolean(key) && !key.includes("\\") && !key.includes("\0") && !key.includes("..") &&
    key.split("/").every((segment) => segment.length > 0 && !segment.startsWith(".") && !segment.includes(":"));
}

/** These objects are served only through their respective authorization routes. */
export function isPrivateStorageNamespace(key: string): boolean {
  return /^(?:verification-selfies|private-albums|time-capsules|couple-memories)\//i.test(key) ||
    /^[^/]+\/stories\//i.test(key);
}
