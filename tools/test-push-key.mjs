import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { decodeVapidPublicKey, isDifferentApplicationKey } from "../meetzo-web/src/lib/pushKey.ts";
function publicPoint() {
  const {publicKey} = generateKeyPairSync("ec", {namedCurve:"prime256v1"});
  const jwk = publicKey.export({format:"jwk"});
  return Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,"base64url"),Buffer.from(jwk.y,"base64url")]);
}
const a=publicPoint(), b=publicPoint();
const parsed=decodeVapidPublicKey(a.toString("base64url"));
assert.deepEqual([...parsed],[...a]);
const current=Uint8Array.from(a).buffer;
assert.equal(isDifferentApplicationKey(current,parsed),false);
assert.equal(isDifferentApplicationKey(current,decodeVapidPublicKey(b.toString("base64url"))),true);
assert.equal(isDifferentApplicationKey(null,parsed),false);
assert.throws(()=>decodeVapidPublicKey("invalid"));
assert.throws(()=>decodeVapidPublicKey(Buffer.alloc(65).toString("base64url")));
await crypto.subtle.importKey("raw",parsed,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
console.log("VAPID key validation and replacement detection checks passed");
