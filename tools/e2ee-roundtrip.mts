import { generateKeyPair, encryptMessage, decryptMessage } from "../meetzo/src/lib/crypto.ts";

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
  console.log("ok:", msg);
}

const a1 = await generateKeyPair();
const a2 = await generateKeyPair();
const b1 = await generateKeyPair();
const b2 = await generateKeyPair();

// Two recipient devices, two sender devices.
{
  const { encryptedContent, encryptedKey, iv } = await encryptMessage(
    "hello multi-device 🎉",
    [b1.publicKey, b2.publicKey],
    [a1.publicKey, a2.publicKey]
  );
  assert(encryptedKey.includes('"keys"'), "multi-device envelope uses keys array");
  for (const device of [b1, b2, a1, a2]) {
    const plain = await decryptMessage(encryptedContent, encryptedKey, iv, device.privateKey);
    assert(plain === "hello multi-device 🎉", "decrypts on each device key");
  }
}

// Single recipient legacy string.
{
  const { encryptedContent, encryptedKey, iv } = await encryptMessage("single", b1.publicKey);
  assert(!encryptedKey.startsWith("{"), "single recipient keeps flat string key");
  assert((await decryptMessage(encryptedContent, encryptedKey, iv, b1.privateKey)) === "single", "single recipient decrypts");
}

// Legacy {r,s} shape stays readable and is produced when both sides have one key.
{
  const { encryptedContent, encryptedKey, iv } = await encryptMessage("pair", b1.publicKey, a1.publicKey);
  assert(encryptedKey.includes('"r"'), "one-to-one keeps legacy {r,s} envelope");
  assert((await decryptMessage(encryptedContent, encryptedKey, iv, b1.privateKey)) === "pair", "recipient decrypts {r,s}");
  assert((await decryptMessage(encryptedContent, encryptedKey, iv, a1.privateKey)) === "pair", "sender decrypts {r,s}");
}

// JSON array `k` (defensive) also works.
{
  const { encryptedContent, encryptedKey, iv } = await encryptMessage("array", [b1.publicKey, b2.publicKey], [a1.publicKey]);
  const parsed = JSON.parse(encryptedKey) as { keys?: string[] };
  assert(Array.isArray(parsed.keys) && parsed.keys.length === 3, "keys array has every wrap");
  const wrapped = JSON.stringify({ keys: parsed.keys });
  assert((await decryptMessage(encryptedContent, wrapped, iv, b2.privateKey)) === "array", "second recipient decrypts keys array");
  const outsider = await generateKeyPair();
  assert((await decryptMessage(encryptedContent, wrapped, iv, outsider.privateKey).catch(() => "")) === "", "unrelated key cannot decrypt");
}
console.log("ALL CRYPTO TESTS PASSED");
