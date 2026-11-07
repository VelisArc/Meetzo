import crypto from "node:crypto";

/**
 * PayU Hosted Checkout signature helpers.
 *
 * These live in `shared/` instead of inside the billing route so the payment
 * boundary can be tested without opening a database, reading .env or importing
 * the Razorpay SDK. PayU's two hashes are easy to get subtly wrong (field order,
 * the five empty udf10…udf6 slots, the optional additionalCharges prefix), and
 * a wrong request hash means the checkout page rejects every payment while a
 * wrong response hash means a captured payment is never fulfilled.
 */

/** SHA-512 hex digest, the only digest PayU accepts. */
export function payUHash(value: string): string {
  return crypto.createHash("sha512").update(value, "utf8").digest("hex");
}

/** Timing-safe comparison that refuses anything that is not a SHA-512 hex string. */
export function payUSafeEqualHex(expected: string, provided: string): boolean {
  if (!/^[a-f0-9]{128}$/i.test(expected) || !/^[a-f0-9]{128}$/i.test(provided)) return false;
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(provided, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * PayU fields are pipe-delimited, so a pipe (or a newline that the form encoder
 * would turn into one) inside a member's name must not be able to shift every
 * following field in the hash.
 */
export function payUSafeField(value: string, max = 100): string {
  return value.replace(/[|\r\n]/g, " ").trim().slice(0, max);
}

/**
 * Request hash: key|txnid|amount|productinfo|firstname|email|udf1..udf10|SALT.
 * `payUSafeField` has already been applied to every free-text field by the
 * caller before this runs.
 */
export function payURequestHash(fields: Record<string, string>, salt: string): string {
  const ordered = [
    fields.key, fields.txnid, fields.amount, fields.productinfo, fields.firstname,
    fields.email, fields.udf1 || "", fields.udf2 || "", fields.udf3 || "",
    fields.udf4 || "", fields.udf5 || "", "", "", "", "", "", salt,
  ];
  return payUHash(ordered.join("|"));
}

/**
 * Reverse hash PayU posts back (return URL and webhook):
 * SALT|status|udf10..udf6|udf5..udf1|email|firstname|productinfo|amount|txnid|key
 * — or, when PayU adds charges, additionalCharges|SALT|status|splitInfo|…
 */
export function verifyPayUResponseHash(fields: Record<string, string>, salt: string): boolean {
  const received = fields.hash || "";
  const status = fields.status || "";
  const udf = [fields.udf5 || "", fields.udf4 || "", fields.udf3 || "", fields.udf2 || "", fields.udf1 || ""];
  const splitInfo = fields.splitInfo || fields.splitinfo || "";
  const base = [status, ...(splitInfo ? [splitInfo] : []), "", "", "", "", "", ...udf,
    fields.email || "", fields.firstname || "", fields.productinfo || "", fields.amount || "",
    fields.txnid || "", fields.key || ""].join("|");
  const candidates = [payUHash(`${salt}|${base}`)];
  const additionalCharges = fields.additionalCharges || fields.additional_charges || "";
  if (additionalCharges) candidates.push(payUHash(`${additionalCharges}|${salt}|${base}`));
  return candidates.some((candidate) => payUSafeEqualHex(candidate, received));
}
