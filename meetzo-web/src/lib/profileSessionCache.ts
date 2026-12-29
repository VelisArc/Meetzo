/** A memory-only cache for the current account's own profile. */
export class ProfileSessionCache<T> {
  private owner: string | null = null;
  private epoch = 0;
  private entry: { value: T; expires: number } | null = null;

  private readonly ttlMs: number;
  private readonly now: () => number;
  constructor(ttlMs = 30_000, now: () => number = Date.now) {
    this.ttlMs = ttlMs;
    this.now = now;
  }

  setOwner(uid: string | null): boolean {
    if (uid === this.owner) return false;
    this.owner = uid;
    this.clear();
    return true;
  }

  owns(uid: string): boolean { return this.owner !== null && uid === this.owner; }

  snapshot(): number { return this.epoch; }
  isCurrent(snapshot: number): boolean { return snapshot === this.epoch; }

  clear(): void {
    this.epoch++;
    this.entry = null;
  }

  set(uid: string, value: T, snapshot = this.epoch): void {
    if (!this.owner || uid !== this.owner || !this.isCurrent(snapshot)) return;
    this.entry = { value, expires: this.now() + this.ttlMs };
  }

  get(uid: string): T | undefined {
    if (!this.owner || uid !== this.owner || !this.entry) return undefined;
    if (this.entry.expires <= this.now()) {
      this.entry = null;
      return undefined;
    }
    return this.entry.value;
  }

  has(uid: string): boolean { return this.get(uid) !== undefined; }
  delete(uid: string): void {
    if (uid === this.owner) this.clear();
  }
}

/** Purge the old, unsafe persisted profile copies after upgrade or logout. */
export function purgeLegacyProfiles(storage: Pick<Storage, "length" | "key" | "removeItem">): void {
  for (let index = storage.length - 1; index >= 0; index--) {
    const key = storage.key(index);
    if (key?.startsWith("meetzo.profile.")) storage.removeItem(key);
  }
}
