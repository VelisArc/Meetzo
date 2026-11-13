/**
 * Validate a post-auth `?returnUrl=` value.
 *
 * A same-site path is the only thing we ever accept: a crafted link must not be
 * able to bounce a freshly signed-in user to another origin. A plain
 * `startsWith("/") && !startsWith("//")` check is not enough — browsers
 * normalise backslashes and strip control characters while parsing, so
 * `/\evil.com` and `/<TAB>/evil.com` both resolve to `https://evil.com`.
 * Resolving the value against a fixed base and comparing origins catches every
 * one of those variants without guessing which characters to allow.
 *
 * Returns the resolved same-site path (path + query + hash) or null.
 */
export function safeReturnUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  // Only a root-relative path is a candidate. Reject protocol-relative (`//`)
  // and anything that is already an absolute URL.
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  // Browsers strip these while parsing, which can turn `/␉/evil.com` into
  // `//evil.com`; refuse them outright instead of relying on the parser.
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  // A literal or percent-encoded backslash is treated as a path separator by
  // the URL parser (and by some servers), so it is never part of a safe path.
  if (value.includes("\\") || /%5c/i.test(value)) return null;
  try {
    const base = "https://meetzo.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
